// HTTP API handler for Last Licks backend (Cloud Run / local Node.js).
import crypto from 'node:crypto';
import { applyGame, mergeRecords } from '../../js/records.js';
import { seasonKey } from '../../js/rank.js';
import { RULES_VERSION, verifyChallenge } from '../../js/replay.js';
import { dailySeed, randomSeed, utcDayKey } from '../../js/rng.js';
import { validateNickname } from './nickname.js';
import { weekKey } from './store.js';

const MAX_BODY_BYTES = 256 * 1024;
const SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour

function sendJson(res, status, data, corsOrigin) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Cache-Control': 'no-store',
  });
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
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('invalid_json'), { status: 400 });
  }
}

function bearerToken(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

export function createApp({ auth, store, corsOrigin = '*' }) {
  return async function handle(req, res) {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const { pathname, searchParams } = url;
    const method = req.method || 'GET';

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': corsOrigin,
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization',
      });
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
        }, corsOrigin);
      }

      // -------------------------------------------------------------- Dev Login (dev mode only)
      if (method === 'POST' && pathname === '/api/auth/dev-login') {
        if (auth.mode !== 'dev' || !auth.issueDevToken) {
          return sendJson(res, 404, { error: 'not_found' }, corsOrigin);
        }
        const body = await readJson(req);
        const uid = typeof body.uid === 'string' && body.uid.trim()
          ? body.uid.trim().slice(0, 64)
          : `dev_${crypto.randomBytes(6).toString('hex')}`;
        const isGuest = !!body.isGuest;
        let user = await store.getOrCreateUser(uid, { isGuest });
        if (typeof body.nickname === 'string' && body.nickname.trim()) {
          const v = validateNickname(body.nickname);
          if (!v.ok) return sendJson(res, 400, { error: v.reason }, corsOrigin);
          user = await store.updateUser(uid, { nickname: v.nickname, isGuest });
        }
        const token = auth.issueDevToken({ uid, isGuest });
        return sendJson(res, 200, { token, user }, corsOrigin);
      }

      // -------------------------------------------------------------- Public Leaderboard
      if (method === 'GET' && pathname === '/api/leaderboard') {
        const mode = searchParams.get('mode');
        if (mode !== 'bat' && mode !== 'pitch' && mode !== 'ranked') {
          return sendJson(res, 400, { error: 'invalid_mode' }, corsOrigin);
        }
        const rawPeriod = searchParams.get('period') || (mode === 'ranked' ? 'season' : 'week');
        const period = mode === 'ranked'
          ? (rawPeriod === 'season' ? seasonKey() : rawPeriod)
          : (rawPeriod === 'all' ? 'all' : rawPeriod === 'daily' ? `daily:${utcDayKey()}` : rawPeriod === 'week' ? weekKey() : rawPeriod);
        const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit')) || 50));
        const entries = await store.getLeaderboard({ mode, period, limit });
        return sendJson(res, 200, {
          mode,
          period: mode === 'ranked' ? 'season' : (['all', 'daily'].includes(rawPeriod) ? rawPeriod : 'week'),
          periodKey: period,
          rulesVersion: RULES_VERSION,
          entries,
        }, corsOrigin);
      }

      // -------------------------------------------------------------- Authenticated Routes
      const identity = await auth.verifyToken(bearerToken(req));
      if (!identity) {
        return sendJson(res, 401, { error: 'unauthorized' }, corsOrigin);
      }

      if (method === 'GET' && pathname === '/api/me') {
        const user = await store.getOrCreateUser(identity.uid, { isGuest: identity.isGuest });
        return sendJson(res, 200, { user }, corsOrigin);
      }

      if (method === 'GET' && pathname === '/api/history') {
        const limit = Math.min(20, Math.max(1, Number(searchParams.get('limit')) || 10));
        const items = await store.getMatchHistory(identity.uid, limit);
        return sendJson(res, 200, { items }, corsOrigin);
      }

      if (method === 'PATCH' && pathname === '/api/me') {
        const body = await readJson(req);
        const v = validateNickname(body.nickname);
        if (!v.ok) return sendJson(res, 400, { error: v.reason }, corsOrigin);
        const user = await store.updateUser(identity.uid, { nickname: v.nickname, isGuest: identity.isGuest });
        return sendJson(res, 200, { user }, corsOrigin);
      }

      if (method === 'DELETE' && pathname === '/api/me') {
        await store.deleteUser(identity.uid);
        return sendJson(res, 200, { ok: true, deleted: identity.uid }, corsOrigin);
      }

      if (method === 'POST' && pathname === '/api/records/sync') {
        const body = await readJson(req);
        const existing = await store.getOrCreateUser(identity.uid, { isGuest: identity.isGuest });
        const merged = mergeRecords(body.records, existing.records);
        const user = await store.updateUser(identity.uid, { records: merged, isGuest: identity.isGuest });
        return sendJson(res, 200, { user }, corsOrigin);
      }

      if (method === 'POST' && pathname === '/api/challenge/start') {
        const body = await readJson(req);
        if (body.mode !== 'bat' && body.mode !== 'pitch') {
          return sendJson(res, 400, { error: 'invalid_mode' }, corsOrigin);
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
        }, corsOrigin);
      }

      if (method === 'POST' && pathname === '/api/challenge/submit') {
        const body = await readJson(req);
        if (typeof body.sessionId !== 'string' || !Array.isArray(body.inputs)) {
          return sendJson(res, 400, { error: 'invalid_payload' }, corsOrigin);
        }
        const session = await store.consumeSession(body.sessionId, identity.uid);
        if (!session) {
          return sendJson(res, 404, { error: 'session_not_found' }, corsOrigin);
        }
        if (Date.now() - session.issuedAt > SESSION_TTL_MS) {
          return sendJson(res, 410, { error: 'session_expired' }, corsOrigin);
        }

        const verified = verifyChallenge({
          mode: session.mode,
          seed: session.seed,
          inputs: body.inputs,
        });
        if (!verified.ok) {
          return sendJson(res, 422, { error: verified.reason, at: verified.at }, corsOrigin);
        }

        const user = await store.getOrCreateUser(identity.uid, { isGuest: identity.isGuest });
        const { next: nextRecords, summary } = applyGame(user.records, verified.game, {
          pitchCount: verified.pitches,
        });
        const updatedUser = await store.updateUser(identity.uid, {
          records: nextRecords,
          isGuest: identity.isGuest,
        });

        let ranked = false;
        let improved = { week: false, all: false };
        if (!identity.isGuest && !verified.flagged) {
          const entry = {
            uid: updatedUser.uid,
            nickname: updatedUser.nickname,
            score: verified.score,
            pitches: verified.pitches,
            end: verified.end,
            rulesVersion: verified.rulesVersion,
            achievedAt: Date.now(),
          };
          const w = await store.recordScore({ mode: session.mode, period: weekKey(), entry });
          const a = await store.recordScore({ mode: session.mode, period: 'all', entry });
          if (session.daily && session.day) {
            await store.recordScore({ mode: session.mode, period: `daily:${session.day}`, entry });
          }
          ranked = true;
          improved = { week: w.improved, all: a.improved };
        }

        return sendJson(res, 200, {
          ok: true,
          mode: session.mode,
          score: verified.score,
          pitches: verified.pitches,
          end: verified.end,
          earned: summary.earned,
          ranked,
          flagged: verified.flagged,
          improved,
          user: updatedUser,
        }, corsOrigin);
      }

      return sendJson(res, 404, { error: 'not_found' }, corsOrigin);
    } catch (err) {
      const status = err?.status || 500;
      const code = status < 500 ? err.message : 'internal_error';
      if (status >= 500) console.error('[server]', err);
      return sendJson(res, status, { error: code }, corsOrigin);
    }
  };
}
