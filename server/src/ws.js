// Phase 3 & 4: Realtime 1v1 PvP WebSocket server (friendly rooms, ranked matchmaking, turn timers, reconnect).
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import {
  PVP_DISCONNECT_GRACE_MS,
  PVP_INNINGS,
  PVP_PITCH_TIMEOUT_MS,
  PVP_SWING_TIMEOUT_MS,
  batterIndex,
  createPvpMatch,
  pitcherIndex,
  pvpSnapshot,
  submitPvpPitch,
  submitPvpSwing,
} from '../../js/pvp.js';
import { START_MMR, seasonKey, tierFor, updateElo } from '../../js/rank.js';
import { COSMETICS } from '../../js/skills.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeRoomCode() {
  let out = '';
  for (let i = 0; i < 6; i++) out += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
  return out;
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

export function attachPvpWs(httpServer, { auth, store, timers = {} } = {}) {
  const pitchTimeoutMs = timers.pitchTimeoutMs ?? PVP_PITCH_TIMEOUT_MS;
  const swingTimeoutMs = timers.swingTimeoutMs ?? PVP_SWING_TIMEOUT_MS;
  const graceMs = timers.graceMs ?? PVP_DISCONNECT_GRACE_MS;

  const wss = new WebSocketServer({ noServer: true });
  const clients = new Map(); // uid -> { ws, uid, isGuest, roomCode, matchId }
  const waitingRooms = new Map(); // code -> { code, hostUid, createdAt }
  const rankedQueue = new Map(); // uid -> { uid, mmr, joinedAt }
  const matches = new Map(); // matchId -> { match, turnTimer, graceTimers: Map<uid, Timeout> }

  function clearTurnTimer(entry) {
    if (entry.turnTimer) {
      clearTimeout(entry.turnTimer);
      entry.turnTimer = null;
    }
  }

  function clearGraceTimers(entry) {
    for (const t of entry.graceTimers.values()) clearTimeout(t);
    entry.graceTimers.clear();
  }

  function broadcastMatch(match, type, extra = {}) {
    for (const p of match.players) {
      const c = clients.get(p.uid);
      if (c) send(c.ws, { type, state: pvpSnapshot(match, p.uid), ...extra });
    }
  }

  async function finalizeMatch(entry) {
    clearTurnTimer(entry);
    clearGraceTimers(entry);
    const { match } = entry;
    matches.delete(match.matchId);

    for (const p of match.players) {
      const c = clients.get(p.uid);
      if (c && c.matchId === match.matchId) c.matchId = null;
    }

    const wIdx = match.winnerIndex;
    const lIdx = wIdx === 0 ? 1 : 0;
    const winner = match.players[wIdx];
    const loser = match.players[lIdx];
    let eloResult = null;

    if (winner && loser) {
      const wUser = await store.getOrCreateUser(winner.uid);
      const lUser = await store.getOrCreateUser(loser.uid);
      const curSeason = seasonKey();

      // Award PvP points
      const wRec = { ...wUser.records, points: (wUser.records.points || 0) + 30 };
      const lRec = { ...lUser.records, points: (lUser.records.points || 0) + 10 };

      if (match.mode === 'ranked') {
        const wRk = wRec.ranked?.season === curSeason ? wRec.ranked : { mmr: START_MMR, wins: 0, losses: 0, season: curSeason };
        const lRk = lRec.ranked?.season === curSeason ? lRec.ranked : { mmr: START_MMR, wins: 0, losses: 0, season: curSeason };
        const upd = updateElo(wRk.mmr, lRk.mmr, wRk.wins + wRk.losses, lRk.wins + lRk.losses);

        wRec.ranked = { mmr: upd.winner, wins: wRk.wins + 1, losses: wRk.losses, season: curSeason };
        lRec.ranked = { mmr: upd.loser, wins: lRk.wins, losses: lRk.losses + 1, season: curSeason };

        eloResult = {
          winnerUid: winner.uid,
          loserUid: loser.uid,
          winnerMmr: upd.winner,
          loserMmr: upd.loser,
          gain: upd.gain,
          loss: upd.loss,
          winnerTier: tierFor(upd.winner).id,
          loserTier: tierFor(upd.loser).id,
        };

        await store.recordRankedStanding({
          season: curSeason,
          entry: {
            uid: wUser.uid,
            nickname: wUser.nickname,
            mmr: wRec.ranked.mmr,
            tier: tierFor(wRec.ranked.mmr).id,
            wins: wRec.ranked.wins,
            losses: wRec.ranked.losses,
            updatedAt: Date.now(),
          },
        });
        await store.recordRankedStanding({
          season: curSeason,
          entry: {
            uid: lUser.uid,
            nickname: lUser.nickname,
            mmr: lRec.ranked.mmr,
            tier: tierFor(lRec.ranked.mmr).id,
            wins: lRec.ranked.wins,
            losses: lRec.ranked.losses,
            updatedAt: Date.now(),
          },
        });
      }

      await store.updateUser(winner.uid, { records: wRec });
      await store.updateUser(loser.uid, { records: lRec });

      await store.recordMatchHistory({
        matchId: match.matchId,
        mode: match.mode,
        uids: [match.players[0].uid, match.players[1].uid],
        players: [
          { uid: match.players[0].uid, nickname: match.players[0].nickname, score: match.scores[0] },
          { uid: match.players[1].uid, nickname: match.players[1].nickname, score: match.scores[1] },
        ],
        winnerUid: winner.uid,
        endReason: match.endReason,
        elo: eloResult,
        endedAt: Date.now(),
      }).catch(() => {});
    }

    broadcastMatch(match, 'match_end', { elo: eloResult });
  }

  function armTurnTimer(entry) {
    clearTurnTimer(entry);
    const { match } = entry;
    if (match.phase === 'finished') return;
    if (match.phase === 'pitch_select') {
      entry.turnTimer = setTimeout(() => {
        const pUid = match.players[pitcherIndex(match)].uid;
        handlePitch(entry, pUid, { x: 0, y: 0, hold: 0.33, useSkill: false, auto: true });
      }, pitchTimeoutMs);
    } else if (match.phase === 'batter_swing') {
      entry.turnTimer = setTimeout(() => {
        const bUid = match.players[batterIndex(match)].uid;
        handleSwing(entry, bUid, { swing: null, useSkill: false, auto: true });
      }, swingTimeoutMs);
    }
  }

  function handlePitch(entry, uid, payload) {
    const { match } = entry;
    const res = submitPvpPitch(match, uid, payload);
    if (!res.ok) return;
    broadcastMatch(match, 'pitch_thrown', {
      thrown: res.thrown,
      pitcherSkill: res.pitcherSkill,
      auto: !!payload.auto,
      turnDeadline: Date.now() + swingTimeoutMs,
      turnDurationMs: swingTimeoutMs,
    });
    armTurnTimer(entry);
  }

  function handleSwing(entry, uid, payload) {
    const { match } = entry;
    const res = submitPvpSwing(match, uid, payload);
    if (!res.ok) return;
    clearTurnTimer(entry);
    broadcastMatch(match, 'pitch_result', {
      event: res.event,
      auto: !!payload.auto,
      turnDeadline: match.phase === 'finished' ? null : Date.now() + pitchTimeoutMs,
      turnDurationMs: pitchTimeoutMs,
    });
    if (match.phase === 'finished') {
      finalizeMatch(entry).catch((e) => console.error('[ws finalize]', e));
    } else {
      armTurnTimer(entry);
    }
  }

  async function launchMatch(uidA, uidB, mode) {
    const [uA, uB] = await Promise.all([store.getOrCreateUser(uidA), store.getOrCreateUser(uidB)]);
    const toPlayer = (u) => ({
      uid: u.uid,
      nickname: u.nickname,
      mmr: u.records?.ranked?.mmr ?? START_MMR,
      loadout: u.records?.loadout ?? { bat: 'hawk', pitch: 'steel' },
      batColor: COSMETICS[u.records?.batTheme]?.color ?? null,
    });
    const matchId = crypto.randomUUID();
    const match = createPvpMatch({
      matchId,
      mode,
      innings: PVP_INNINGS,
      players: [toPlayer(uA), toPlayer(uB)],
    });
    const entry = { match, turnTimer: null, graceTimers: new Map() };
    matches.set(matchId, entry);

    for (const uid of [uidA, uidB]) {
      rankedQueue.delete(uid);
      const c = clients.get(uid);
      if (c) {
        c.roomCode = null;
        c.matchId = matchId;
      }
    }

    broadcastMatch(match, 'match_start', {
      pitchTimeoutMs,
      swingTimeoutMs,
      turnDeadline: Date.now() + pitchTimeoutMs,
      turnDurationMs: pitchTimeoutMs,
    });
    armTurnTimer(entry);
    return match;
  }

  function tryMatchmake() {
    if (rankedQueue.size < 2) return;
    const now = Date.now();
    const list = [...rankedQueue.values()].sort((a, b) => a.mmr - b.mmr);
    const matched = new Set();

    for (let i = 0; i < list.length - 1; i++) {
      if (matched.has(list[i].uid)) continue;
      for (let j = i + 1; j < list.length; j++) {
        if (matched.has(list[j].uid)) continue;
        const waitSec = Math.max(now - list[i].joinedAt, now - list[j].joinedAt) / 1000;
        const maxGap = 150 + Math.floor(waitSec / 10) * 100;
        if (Math.abs(list[i].mmr - list[j].mmr) <= maxGap) {
          matched.add(list[i].uid);
          matched.add(list[j].uid);
          rankedQueue.delete(list[i].uid);
          rankedQueue.delete(list[j].uid);
          launchMatch(list[i].uid, list[j].uid, 'ranked').catch((e) => console.error('[ws matchmake]', e));
          break;
        }
      }
    }
  }

  const queueInterval = setInterval(tryMatchmake, 1500);
  queueInterval.unref?.();

  httpServer.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const token = url.searchParams.get('token');
    const identity = await auth.verifyToken(token);
    if (!identity) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, identity);
    });
  });

  wss.on('connection', (ws, identity) => {
    const { uid, isGuest } = identity;
    const prev = clients.get(uid);
    if (prev && prev.ws !== ws) {
      try { prev.ws.close(4000, 'replaced'); } catch {}
    }

    const client = { ws, uid, isGuest, roomCode: null, matchId: prev?.matchId ?? null };
    clients.set(uid, client);

    store.getOrCreateUser(uid, { isGuest }).then((user) => {
      send(ws, {
        type: 'hello',
        uid,
        nickname: user.nickname,
        isGuest,
        mmr: user.records?.ranked?.mmr ?? START_MMR,
        tier: tierFor(user.records?.ranked?.mmr ?? START_MMR).id,
      });

      // Automatic reconnect to active match if within grace window
      if (client.matchId && matches.has(client.matchId)) {
        const entry = matches.get(client.matchId);
        const gt = entry.graceTimers.get(uid);
        if (gt) {
          clearTimeout(gt);
          entry.graceTimers.delete(uid);
        }
        send(ws, { type: 'match_rejoin', state: pvpSnapshot(entry.match, uid) });
        for (const p of entry.match.players) {
          if (p.uid !== uid) send(clients.get(p.uid)?.ws, { type: 'opponent_reconnected' });
        }
      }
    }).catch((e) => console.error('[ws hello]', e));

    ws.on('message', async (raw) => {
      let msg;
      try { msg = JSON.parse(String(raw)); } catch { return; }

      if (msg.type === 'ping') return send(ws, { type: 'pong', t: Date.now() });

      if (msg.type === 'room_create') {
        if (client.matchId) return send(ws, { type: 'error', code: 'already_in_match' });
        if (client.roomCode) waitingRooms.delete(client.roomCode);
        rankedQueue.delete(uid);
        let code = makeRoomCode();
        while (waitingRooms.has(code)) code = makeRoomCode();
        waitingRooms.set(code, { code, hostUid: uid, createdAt: Date.now() });
        client.roomCode = code;
        return send(ws, { type: 'room_created', code });
      }

      if (msg.type === 'room_leave') {
        if (client.roomCode) {
          waitingRooms.delete(client.roomCode);
          client.roomCode = null;
        }
        return send(ws, { type: 'room_left' });
      }

      if (msg.type === 'room_join') {
        if (client.matchId) return send(ws, { type: 'error', code: 'already_in_match' });
        const code = String(msg.code || '').trim().toUpperCase();
        const room = waitingRooms.get(code);
        if (!room || room.hostUid === uid) return send(ws, { type: 'error', code: 'room_not_found' });
        waitingRooms.delete(code);
        await launchMatch(room.hostUid, uid, 'friendly');
        return;
      }

      if (msg.type === 'queue_join') {
        if (isGuest) return send(ws, { type: 'error', code: 'login_required' });
        if (client.matchId) return send(ws, { type: 'error', code: 'already_in_match' });
        if (client.roomCode) { waitingRooms.delete(client.roomCode); client.roomCode = null; }
        const freshUser = await store.getOrCreateUser(uid);
        rankedQueue.set(uid, { uid, mmr: freshUser.records?.ranked?.mmr ?? START_MMR, joinedAt: Date.now() });
        send(ws, { type: 'queue_joined', size: rankedQueue.size });
        tryMatchmake();
        return;
      }

      if (msg.type === 'queue_leave') {
        rankedQueue.delete(uid);
        return send(ws, { type: 'queue_left' });
      }

      if (msg.type === 'pvp_pitch' && client.matchId) {
        const entry = matches.get(client.matchId);
        if (entry) handlePitch(entry, uid, msg);
        return;
      }

      if (msg.type === 'pvp_swing' && client.matchId) {
        const entry = matches.get(client.matchId);
        if (entry) handleSwing(entry, uid, msg);
        return;
      }

      if (msg.type === 'pvp_emote' && client.matchId) {
        const entry = matches.get(client.matchId);
        if (!entry || !['nice', 'wow', 'fire', 'gg'].includes(msg.id)) return;
        const nowMs = Date.now();
        if (nowMs - (client.lastEmoteAt ?? 0) < 1200) return;
        client.lastEmoteAt = nowMs;
        broadcastMatch(entry.match, 'pvp_emote', { fromUid: uid, id: msg.id });
        return;
      }

      if (msg.type === 'pvp_forfeit' && client.matchId) {
        const entry = matches.get(client.matchId);
        if (!entry || entry.match.phase === 'finished') return;
        const idx = entry.match.players.findIndex((p) => p.uid === uid);
        if (idx >= 0) {
          entry.match.winnerIndex = idx === 0 ? 1 : 0;
          entry.match.endReason = 'forfeit';
          entry.match.phase = 'finished';
          await finalizeMatch(entry);
        }
      }
    });

    ws.on('close', () => {
      if (clients.get(uid)?.ws !== ws) return;
      rankedQueue.delete(uid);
      if (client.roomCode) {
        waitingRooms.delete(client.roomCode);
        client.roomCode = null;
      }
      const matchId = client.matchId;
      if (matchId && matches.has(matchId)) {
        const entry = matches.get(matchId);
        if (entry.match.phase !== 'finished') {
          for (const p of entry.match.players) {
            if (p.uid !== uid) send(clients.get(p.uid)?.ws, { type: 'opponent_disconnected', graceMs });
          }
          const gt = setTimeout(() => {
            if (entry.match.phase === 'finished') return;
            const idx = entry.match.players.findIndex((p) => p.uid === uid);
            if (idx >= 0) {
              entry.match.winnerIndex = idx === 0 ? 1 : 0;
              entry.match.endReason = 'forfeit';
              entry.match.phase = 'finished';
              finalizeMatch(entry).catch((e) => console.error('[ws forfeit]', e));
            }
          }, graceMs);
          entry.graceTimers.set(uid, gt);
        }
      } else {
        clients.delete(uid);
      }
    });
  });

  return {
    wss,
    close() {
      clearInterval(queueInterval);
      for (const entry of matches.values()) {
        clearTurnTimer(entry);
        clearGraceTimers(entry);
      }
      for (const ws of wss.clients) {
        try { ws.terminate(); } catch {}
      }
      wss.close();
    },
  };
}
