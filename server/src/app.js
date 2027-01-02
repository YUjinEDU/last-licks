// HTTP API handler for Last Licks backend (Cloud Run / local Node.js).
import crypto from 'node:crypto';
import { applyGame, battingAvg, mergeRecords } from '../../js/records.js';
import { START_MMR, seasonKey, tierFor } from '../../js/rank.js';
import { RULES_VERSION, verifyChallenge } from '../../js/replay.js';
import { dailySeed, randomSeed, utcDayKey } from '../../js/rng.js';
import { validateNickname } from './nickname.js';
import { weekKey } from './store.js';

const MAX_BODY_BYTES = 256 * 1024;
const SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UID_RE = /^[a-zA-Z0-9:_-]{1,128}$/;
const WEEK_PERIOD_RE = /^\d{4}-W\d{2}$/;
const DAILY_PERIOD_RE = /^daily:\d{4}-\d{2}-\d{2}$/;
const SEASON_PERIOD_RE = /^\d{4}-S[1-4]$/;

function createRateLimiter() {
  const buckets = new Map();
  let lastPrune = Date.now();
  return function check(key, max, windowMs) {
    const now = Date.now();
    if (now - lastPrune > 60_000) {
      lastPrune = now;
      for (const [k, v] of buckets.entries()) {
        if (now - v.resetAt >= 0) buckets.delete(k);
      }
    }
    let b = buckets.get(key);
    if (!b || now >= b.resetAt) {
      b = { count: 0, resetAt: now + windowMs };
      buckets.set(key, b);
    }
    b.count++;
    return b.count <= max;
  };
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function resolveCorsOrigin(req, corsOrigin) {
  if (!corsOrigin || corsOrigin === '*') return '*';
  const reqOrigin = req.headers.origin;
  const list = corsOrigin.split(',').map((s) => s.trim()).filter(Boolean);
  // Always permit Capacitor Android/iOS local WebView origin alongside configured web origins
  if (!list.includes('https://localhost')) list.push('https://localhost');
  if (!list.includes('capacitor://localhost')) list.push('capacitor://localhost');
  if (reqOrigin && list.includes(reqOrigin)) return reqOrigin;
  return list[0] || '*';
}

function sendJson(res, status, data, originHeader, cacheControl = 'no-store') {
  const body = JSON.stringify(data);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': originHeader,
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  };
  if (originHeader !== '*') headers.Vary = 'Origin';
  res.writeHead(status, headers);
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw Object.assign(new Error('payload_too_large'), { status: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('invalid_json'), { status: 400 });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Object.assign(new Error('invalid_json'), { status: 400 });
  }
  return parsed;
}

function bearerToken(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

export function createApp({ auth, store, corsOrigin = '*', onUserDeleted = null, issueWsTicket = null }) {
  const rateLimit = createRateLimiter();
  const lbCache = new Map(); // key -> { exp, data }
  const profileCache = new Map(); // uid -> { exp, data }
  const cacheGet = (map, key) => {
    const hit = map.get(key);
    if (!hit) return null;
    if (Date.now() >= hit.exp) { map.delete(key); return null; }
    return hit.data;
  };
  const cacheSet = (map, key, data, ttlMs) => {
    if (map.size > 300) {
      const now = Date.now();
      for (const [k, v] of map.entries()) if (now >= v.exp) map.delete(k);
    }
    map.set(key, { exp: Date.now() + ttlMs, data });
  };
  const invalidateLeaderboardCache = () => lbCache.clear();
  const handle = async function handle(req, res) {
    const originHeader = resolveCorsOrigin(req, corsOrigin);
    const ip = clientIp(req);
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      return sendJson(res, 400, { error: 'invalid_url' }, originHeader);
    }
    const { pathname, searchParams } = url;
    const method = req.method || 'GET';

    if (method === 'OPTIONS') {
      const headers = {
        'Access-Control-Allow-Origin': originHeader,
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization',
      };
      if (originHeader !== '*') headers.Vary = 'Origin';
      res.writeHead(204, headers);
      return res.end();
    }

    try {
      // -------------------------------------------------------------- Health
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          rulesVersion: RULES_VERSION,
          authMode: auth.mode,
          storageMode: store.mode,
          week: weekKey(),
        }, originHeader);
      }

      // -------------------------------------------------------------- Dev Login (dev mode only)
      if (method === 'POST' && pathname === '/api/auth/dev-login') {
        if (auth.mode !== 'dev' || !auth.issueDevToken) {
          return sendJson(res, 404, { error: 'not_found' }, originHeader);
        }
        if (!rateLimit(`devlogin:${ip}`, 30, 60_000)) {
          return sendJson(res, 429, { error: 'rate_limited' }, originHeader);
        }
        const body = await readJson(req);
        const rawUid = typeof body.uid === 'string' && body.uid.trim() ? body.uid.trim().slice(0, 64) : null;
        if (rawUid && (!UID_RE.test(rawUid) || /^__.*__$/.test(rawUid))) {
          return sendJson(res, 400, { error: 'invalid_uid' }, originHeader);
        }
        const uid = rawUid || `dev_${crypto.randomBytes(6).toString('hex')}`;
        const isGuest = !!body.isGuest;
        let user = await store.getOrCreateUser(uid, { isGuest });
        if (typeof body.nickname === 'string' && body.nickname.trim()) {
          const v = validateNickname(body.nickname);
          if (!v.ok) return sendJson(res, 400, { error: v.reason }, originHeader);
          user = await store.updateUser(uid, { nickname: v.nickname, isGuest });
        }
        const token = auth.issueDevToken({ uid, isGuest });
        return sendJson(res, 200, { token, user }, originHeader);
      }

      // -------------------------------------------------------------- Public Leaderboard
      if (method === 'GET' && pathname === '/api/leaderboard') {
        if (!rateLimit(`lb:${ip}`, 60, 60_000)) {
          return sendJson(res, 429, { error: 'rate_limited' }, originHeader);
        }
        const mode = searchParams.get('mode');
        if (mode !== 'bat' && mode !== 'pitch' && mode !== 'ranked') {
          return sendJson(res, 400, { error: 'invalid_mode' }, originHeader);
        }
        const rawPeriod = searchParams.get('period') || (mode === 'ranked' ? 'season' : 'week');
        let period;
        let periodLabel;
        if (mode === 'ranked') {
          if (rawPeriod === 'season') { period = seasonKey(); periodLabel = 'season'; }
          else if (SEASON_PERIOD_RE.test(rawPeriod)) { period = rawPeriod; periodLabel = 'season'; }
          else return sendJson(res, 400, { error: 'invalid_period' }, originHeader);
        } else {
          if (rawPeriod === 'all') { period = 'all'; periodLabel = 'all'; }
          else if (rawPeriod === 'daily') { period = `daily:${utcDayKey()}`; periodLabel = 'daily'; }
          else if (rawPeriod === 'week') { period = weekKey(); periodLabel = 'week'; }
          else if (WEEK_PERIOD_RE.test(rawPeriod)) { period = rawPeriod; periodLabel = 'week'; }
          else if (DAILY_PERIOD_RE.test(rawPeriod)) { period = rawPeriod; periodLabel = 'daily'; }
          else return sendJson(res, 400, { error: 'invalid_period' }, originHeader);
        }
        const limit = Math.min(100, Math.max(1, Math.floor(Number(searchParams.get('limit')) || 50)));
        const cacheKey = `${mode}:${period}:${limit}`;
        let payload = cacheGet(lbCache, cacheKey);
        if (!payload) {
          const entries = await store.getLeaderboard({ mode, period, limit });
          payload = {
            mode,
            period: periodLabel,
            periodKey: period,
            rulesVersion: RULES_VERSION,
            entries,
          };
          cacheSet(lbCache, cacheKey, payload, 15_000);
        }
        return sendJson(res, 200, payload, originHeader, 'public, max-age=30, s-maxage=60');
      }

      // -------------------------------------------------------------- Public Player Profile
      if (method === 'GET' && pathname.startsWith('/api/profile/')) {
        if (!rateLimit(`prof:${ip}`, 60, 60_000)) {
          return sendJson(res, 429, { error: 'rate_limited' }, originHeader);
        }
        let targetUid;
        try { targetUid = decodeURIComponent(pathname.slice('/api/profile/'.length)).trim(); }
        catch { return sendJson(res, 400, { error: 'invalid_uid' }, originHeader); }
        if (!targetUid || !UID_RE.test(targetUid) || /^__.*__$/.test(targetUid)) {
          return sendJson(res, 400, { error: 'invalid_uid' }, originHeader);
        }
        let profPayload = cacheGet(profileCache, targetUid);
        if (!profPayload) {
          const target = await store.getUser(targetUid);
          if (!target) return sendJson(res, 404, { error: 'not_found' }, originHeader);
          const rec = target.records || {};
          const curSeason = seasonKey();
          const rk = rec.ranked?.season === curSeason ? rec.ranked : { mmr: START_MMR, wins: 0, losses: 0, season: curSeason };
          const history = await store.getMatchHistory(targetUid, 5).catch(() => []);
          profPayload = {
            profile: {
              uid: target.uid,
              nickname: target.nickname,
              title: rec.title || 'rookie',
              mmr: rk.mmr,
              tier: tierFor(rk.mmr).id,
              rankedWins: rk.wins,
              rankedLosses: rk.losses,
              games: rec.games ?? 0,
              wins: rec.wins ?? 0,
              losses: rec.losses ?? 0,
              avg: battingAvg(rec),
              homers: rec.homers ?? 0,
              strikeouts: rec.strikeouts ?? 0,
              walks: rec.walks ?? 0,
              batBest: rec.batBest ?? 0,
              pitchBest: rec.pitchBest ?? 0,
              beatenCount: rec.beaten?.length ?? 0,
              loadout: rec.loadout ?? { bat: 'hawk', pitch: 'steel' },
              history,
            },
          };
          cacheSet(profileCache, targetUid, profPayload, 15_000);
        }
        return sendJson(res, 200, profPayload, originHeader, 'public, max-age=15, s-maxage=30');
      }

      // -------------------------------------------------------------- Authenticated Routes
      const checkRevoked = method === 'DELETE' && pathname === '/api/me';
      const identity = await auth.verifyToken(bearerToken(req), { checkRevoked });
      if (!identity) {
        return sendJson(res, 401, { error: 'unauthorized' }, originHeader);
      }

      if (method === 'POST' && pathname === '/api/ws-ticket') {
        if (!rateLimit(`wst:${identity.uid}`, 30, 60_000)) {
          return sendJson(res, 429, { error: 'rate_limited' }, originHeader);
        }
        if (typeof issueWsTicket !== 'function') {
          return sendJson(res, 404, { error: 'not_found' }, originHeader);
        }
        const issued = issueWsTicket(identity);
        return sendJson(res, 200, issued, originHeader);
      }

      if (method === 'GET' && pathname === '/api/me') {
        const user = await store.getOrCreateUser(identity.uid, { isGuest: identity.isGuest });
        return sendJson(res, 200, { user }, originHeader);
      }

      if (method === 'GET' && pathname === '/api/history') {
        if (!rateLimit(`hist:${identity.uid}`, 30, 60_000)) {
          return sendJson(res, 429, { error: 'rate_limited' }, originHeader);
        }
        const limit = Math.min(20, Math.max(1, Math.floor(Number(searchParams.get('limit')) || 10)));
        const items = await store.getMatchHistory(identity.uid, limit);
        return sendJson(res, 200, { items }, originHeader);
      }

      if (method === 'PATCH' && pathname === '/api/me') {
        if (!rateLimit(`nick:${identity.uid}`, 10, 60_000)) {
          return sendJson(res, 429, { error: 'rate_limited' }, originHeader);
        }
        const body = await readJson(req);
        const v = validateNickname(body.nickname);
        if (!v.ok) return sendJson(res, 400, { error: v.reason }, originHeader);
        const user = await store.updateUser(identity.uid, { nickname: v.nickname, isGuest: identity.isGuest });
        profileCache.delete(identity.uid);
        lbCache.clear();
        return sendJson(res, 200, { user }, originHeader);
      }

      if (method === 'DELETE' && pathname === '/api/me') {
        if (!rateLimit(`del:${identity.uid}`, 5, 60_000)) {
          return sendJson(res, 429, { error: 'rate_limited' }, originHeader);
        }
        if (typeof onUserDeleted === 'function') {
          try { onUserDeleted(identity.uid); } catch {}
        }
        await store.deleteUser(identity.uid);
        profileCache.delete(identity.uid);
        lbCache.clear();
        return sendJson(res, 200, { ok: true, deleted: identity.uid }, originHeader);
      }

      if (method === 'POST' && pathname === '/api/records/sync') {
        if (!rateLimit(`sync:${identity.uid}`, 15, 60_000)) {
          return sendJson(res, 429, { error: 'rate_limited' }, originHeader);
        }
        const body = await readJson(req);
        const user = await store.updateUser(identity.uid, (existing) => ({
          records: mergeRecords(body.records, existing.records, { serverAuthoritative: true }),
          isGuest: identity.isGuest,
        }));
        return sendJson(res, 200, { user }, originHeader);
      }

      if (method === 'POST' && pathname === '/api/challenge/start') {
        if (!rateLimit(`cstart:${identity.uid}`, 20, 60_000)) {
          return sendJson(res, 429, { error: 'rate_limited' }, originHeader);
        }
        const body = await readJson(req);
        if (body.mode !== 'bat' && body.mode !== 'pitch') {
          return sendJson(res, 400, { error: 'invalid_mode' }, originHeader);
        }
        const daily = !!body.daily;
        const day = daily ? utcDayKey() : null;
        const session = {
          sessionId: crypto.randomUUID(),
          uid: identity.uid,
          mode: body.mode,
          daily,
          day,
          seed: daily ? dailySeed(body.mode, day) : randomSeed(),
          rulesVersion: RULES_VERSION,
          issuedAt: Date.now(),
        };
        await store.createSession(session);
        return sendJson(res, 200, {
          sessionId: session.sessionId,
          mode: session.mode,
          daily: session.daily,
          day: session.day,
          seed: session.seed,
          rulesVersion: session.rulesVersion,
          issuedAt: session.issuedAt,
        }, originHeader);
      }

      if (method === 'POST' && pathname === '/api/challenge/submit') {
        if (!rateLimit(`csub:${identity.uid}`, 20, 60_000)) {
          return sendJson(res, 429, { error: 'rate_limited' }, originHeader);
        }
        const body = await readJson(req);
        if (typeof body.sessionId !== 'string' || !UUID_RE.test(body.sessionId) || !Array.isArray(body.inputs)) {
          return sendJson(res, 400, { error: 'invalid_payload' }, originHeader);
        }
        const session = await store.consumeSession(body.sessionId, identity.uid);
        if (!session) {
          return sendJson(res, 404, { error: 'session_not_found' }, originHeader);
        }
        if (Date.now() - session.issuedAt > SESSION_TTL_MS) {
          return sendJson(res, 410, { error: 'session_expired' }, originHeader);
        }

        const verified = verifyChallenge({
          mode: session.mode,
          seed: session.seed,
          inputs: body.inputs,
        });
        if (!verified.ok) {
          return sendJson(res, 422, { error: verified.reason, at: verified.at }, originHeader);
        }
        // In production, flag implausibly fast pre-computed bot submissions (< 420ms per pitch)
        const elapsedMs = Date.now() - (session.issuedAt ?? 0);
        const tooFast = process.env.NODE_ENV === 'production' && elapsedMs < body.inputs.length * 420;
        const flagged = verified.flagged || tooFast;

        let updatedUser;
        let earned = 0;
        if (!flagged) {
          updatedUser = await store.updateUser(identity.uid, (existing) => {
            const { next: nextRecords, summary } = applyGame(existing.records, verified.game, {
              pitchCount: verified.pitches,
            });
            earned = summary.earned;
            return { records: nextRecords, isGuest: identity.isGuest };
          });
        } else {
          updatedUser = await store.getOrCreateUser(identity.uid, { isGuest: identity.isGuest });
        }

        let ranked = false;
        let improved = { week: false, all: false };
        if (!identity.isGuest && !flagged) {
          const entry = {
            uid: updatedUser.uid,
            nickname: updatedUser.nickname,
            score: verified.score,
            pitches: verified.pitches,
            end: verified.end,
            rulesVersion: verified.rulesVersion,
            achievedAt: Date.now(),
          };
          const tasks = [
            store.recordScore({ mode: session.mode, period: weekKey(), entry }),
            store.recordScore({ mode: session.mode, period: 'all', entry }),
          ];
          if (session.daily && session.day) {
            tasks.push(store.recordScore({ mode: session.mode, period: `daily:${session.day}`, entry }));
          }
          const [w, a] = await Promise.all(tasks);
          lbCache.clear();
          profileCache.delete(identity.uid);
          ranked = true;
          improved = { week: w.improved, all: a.improved };
        }

        return sendJson(res, 200, {
          ok: true,
          mode: session.mode,
          score: verified.score,
          pitches: verified.pitches,
          end: verified.end,
          earned,
          ranked,
          flagged,
          improved,
          user: updatedUser,
        }, originHeader);
      }

      return sendJson(res, 404, { error: 'not_found' }, originHeader);
    } catch (err) {
      const status = err?.status || 500;
      const code = status < 500 ? err.message : 'internal_error';
      if (status >= 500) console.error('[server]', err);
      return sendJson(res, status, { error: code }, originHeader);
    }
  };
  handle.invalidateCache = () => { lbCache.clear(); profileCache.clear(); };
  return handle;
}
