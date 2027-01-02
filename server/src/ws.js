// Phase 3 & 4+: Realtime 1v1 PvP WebSocket server
// Supports online user presence, player profiles, direct challenges, pre-match prep rooms (custom rules & first-bat),
// friendly rooms, ranked matchmaking, turn timers, and automatic reconnect.
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import {
  DEFAULT_PVP_RULES,
  PVP_DISCONNECT_GRACE_MS,
  PVP_INNINGS,
  PVP_PITCH_TIMEOUT_MS,
  PVP_SWING_TIMEOUT_MS,
  batterIndex,
  createPvpMatch,
  liveScores,
  pitcherIndex,
  pvpSnapshot,
  sanitizePvpRules,
  submitPvpPitch,
  submitPvpSwing,
} from '../../js/pvp.js';
import { battingAvg } from '../../js/records.js';
import { START_MMR, seasonKey, tierFor, updateElo } from '../../js/rank.js';
import { COSMETICS, SKILLS } from '../../js/skills.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeRoomCode() {
  let out = '';
  for (let i = 0; i < 6; i++) out += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
  return out;
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(msg)); } catch {}
  }
}

const MAX_WS_CONNECTIONS = 1000;

export function attachPvpWs(httpServer, { auth, store, timers = {}, onMatchFinalized = null } = {}) {
  const defaultPitchTimeoutMs = timers.pitchTimeoutMs ?? PVP_PITCH_TIMEOUT_MS;
  const hasFixedPitchTimer = timers.pitchTimeoutMs !== undefined;
  const swingTimeoutMs = timers.swingTimeoutMs ?? PVP_SWING_TIMEOUT_MS;
  const graceMs = timers.graceMs ?? PVP_DISCONNECT_GRACE_MS;
  const prepAutoStartMs = timers.prepAutoStartMs ?? 12000;
  const challengeTimeoutMs = timers.challengeTimeoutMs ?? 30000;
  const enforceTiming = timers.enforceTiming ?? (process.env.NODE_ENV === 'production');

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const clients = new Map(); // uid -> { ws, uid, isGuest, roomCode, matchId, prepId, nickname, title, mmr, tier, wins, losses }
  const waitingRooms = new Map(); // code -> { code, hostUid, createdAt }
  const rankedQueue = new Map(); // uid -> { uid, mmr, joinedAt }
  const prepRooms = new Map(); // prepId -> { prepId, mode, hostUid, guestUid, players, rules, ready, autoTimer, autoDeadline }
  const pendingChallenges = new Map(); // inviteId -> { inviteId, fromUid, toUid, timer, createdAt }
  const matches = new Map(); // matchId -> { match, pitchTimeoutMs, turnTimer, turnDeadline, turnDurationMs, graceTimers }
  const launching = new Set(); // uids currently awaiting match/prep creation
  const wsTickets = new Map(); // ticket -> { uid, isGuest, expiresAt }
  const lastMatchByUid = new Map(); // uid -> { opponentUid, mode, rules, expiresAt }
  const rematchWant = new Map(); // uid -> opponentUid

  let onlineBroadcastTimer = null;
  let lastBroadcastPayload = '';

  function issueWsTicket(identity) {
    const now = Date.now();
    if (wsTickets.size > 500) {
      for (const [k, v] of wsTickets.entries()) if (now >= v.expiresAt) wsTickets.delete(k);
    }
    const ticket = crypto.randomBytes(24).toString('base64url');
    wsTickets.set(ticket, { uid: identity.uid, isGuest: !!identity.isGuest, expiresAt: now + 30_000 });
    return { ticket, expiresInMs: 30_000 };
  }

  const seasonRankedOf = (user) => {
    const cur = seasonKey();
    const rk = user?.records?.ranked;
    return rk && rk.season === cur ? rk : { mmr: START_MMR, wins: 0, losses: 0, season: cur };
  };
  const seasonMmrOf = (user) => seasonRankedOf(user).mmr;

  function applyUserMeta(client, user) {
    if (!client || !user) return;
    const rk = seasonRankedOf(user);
    client.nickname = user.nickname;
    client.title = user.records?.title || 'rookie';
    client.mmr = rk.mmr;
    client.tier = tierFor(rk.mmr).id;
    client.wins = rk.wins ?? 0;
    client.losses = rk.losses ?? 0;
  }

  function clientStatus(c) {
    if (!c) return 'offline';
    if (c.matchId && matches.has(c.matchId)) return 'playing';
    if (c.prepId && prepRooms.has(c.prepId)) return 'prep';
    if (rankedQueue.has(c.uid)) return 'queue';
    if (c.roomCode && waitingRooms.has(c.roomCode)) return 'room';
    return 'lobby';
  }

  function publicSummary(c) {
    return {
      uid: c.uid,
      nickname: c.nickname || 'Player',
      title: c.title || 'rookie',
      mmr: c.mmr ?? START_MMR,
      tier: c.tier || tierFor(c.mmr ?? START_MMR).id,
      wins: c.wins ?? 0,
      losses: c.losses ?? 0,
      status: clientStatus(c),
      isGuest: !!c.isGuest,
    };
  }

  const STATUS_ORDER = { lobby: 0, room: 1, queue: 2, prep: 3, playing: 4 };
  function onlineUsersList() {
    const list = [];
    for (const c of clients.values()) {
      if (c.ws?.readyState !== 1 || !c.nickname) continue;
      list.push(publicSummary(c));
    }
    list.sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || (b.mmr - a.mmr));
    return list.slice(0, 60);
  }

  function scheduleOnlineBroadcast() {
    if (onlineBroadcastTimer) return;
    onlineBroadcastTimer = setTimeout(() => {
      onlineBroadcastTimer = null;
      const users = onlineUsersList();
      const payload = JSON.stringify({ type: 'online_users', users });
      if (payload === lastBroadcastPayload) return;
      lastBroadcastPayload = payload;
      for (const c of clients.values()) {
        if (c.ws?.readyState === 1 && clientStatus(c) !== 'playing') {
          try { c.ws.send(payload); } catch {}
        }
      }
    }, 500);
    onlineBroadcastTimer.unref?.();
  }

  function cancelChallengesInvolving(uid, notifyReason = 'cancelled') {
    for (const [inviteId, inv] of pendingChallenges.entries()) {
      if (inv.fromUid !== uid && inv.toUid !== uid) continue;
      clearTimeout(inv.timer);
      pendingChallenges.delete(inviteId);
      const otherUid = inv.fromUid === uid ? inv.toUid : inv.fromUid;
      send(clients.get(otherUid)?.ws, { type: 'challenge_cancelled', inviteId, reason: notifyReason });
      send(clients.get(uid)?.ws, { type: 'challenge_cancelled', inviteId, reason: notifyReason });
    }
  }

  function clearTurnTimer(entry) {
    if (entry.turnTimer) {
      clearTimeout(entry.turnTimer);
      entry.turnTimer = null;
    }
    entry.turnDeadline = null;
  }

  function timerFields(entry) {
    if (!entry.turnDeadline || entry.match.phase === 'finished') {
      return { turnDeadline: null, turnRemainingMs: 0, turnDurationMs: 0 };
    }
    return {
      turnDeadline: entry.turnDeadline,
      turnRemainingMs: Math.max(0, entry.turnDeadline - Date.now()),
      turnDurationMs: entry.turnDurationMs || entry.pitchTimeoutMs || defaultPitchTimeoutMs,
    };
  }

  function syncPlayer(entry, uid) {
    const c = clients.get(uid);
    if (!c) return;
    send(c.ws, {
      type: 'pvp_sync',
      state: pvpSnapshot(entry.match, uid),
      thrown: entry.match.pendingPitch?.thrown ?? null,
      pitcherSkill: entry.match.pendingPitch?.pitcherSkill ?? null,
      ...timerFields(entry),
    });
  }

  function startGraceTimer(entry, uid) {
    if (entry.match.phase === 'finished' || entry.graceTimers.has(uid)) return;
    for (const p of entry.match.players) {
      if (p.uid !== uid) send(clients.get(p.uid)?.ws, { type: 'opponent_disconnected', graceMs });
    }
    const gt = setTimeout(() => {
      if (entry.match.phase === 'finished') return;
      const idx = entry.match.players.findIndex((p) => p.uid === uid);
      if (idx >= 0) {
        entry.match.scores = liveScores(entry.match);
        entry.match.winnerIndex = idx === 0 ? 1 : 0;
        entry.match.endReason = 'forfeit';
        entry.match.phase = 'finished';
        finalizeMatch(entry).catch((e) => console.error('[ws forfeit]', e));
      }
    }, graceMs);
    entry.graceTimers.set(uid, gt);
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

  function prepSnapshot(prep, viewerUid) {
    return {
      prepId: prep.prepId,
      mode: prep.mode,
      locked: prep.mode === 'ranked',
      hostUid: prep.hostUid,
      meUid: viewerUid,
      isHost: viewerUid === prep.hostUid,
      players: prep.players.map((p) => ({
        uid: p.uid,
        nickname: p.nickname,
        title: p.title,
        mmr: p.mmr,
        tier: p.tier,
        wins: p.wins,
        losses: p.losses,
        loadout: { ...p.loadout },
        pitcherHand: p.pitcherHand === 'L' ? 'L' : 'R',
        pitcherSlot: ['over', 'three', 'side'].includes(p.pitcherSlot) ? p.pitcherSlot : 'three',
        ready: !!prep.ready[p.uid],
        isHost: p.uid === prep.hostUid,
      })),
      rules: { ...prep.rules },
      autoRemainingMs: prep.autoDeadline ? Math.max(0, prep.autoDeadline - Date.now()) : null,
      autoDurationMs: prep.mode === 'ranked' ? prepAutoStartMs : null,
    };
  }

  function broadcastPrep(prep, type) {
    for (const p of prep.players) {
      const c = clients.get(p.uid);
      if (c) send(c.ws, { type, prep: prepSnapshot(prep, p.uid) });
    }
  }

  function cancelPrepRoom(prepId, { leavingUid = null, reason = 'opponent_left' } = {}) {
    const prep = prepRooms.get(prepId);
    if (!prep) return;
    if (prep.autoTimer) clearTimeout(prep.autoTimer);
    prepRooms.delete(prepId);
    for (const p of prep.players) {
      const c = clients.get(p.uid);
      if (c && c.prepId === prepId) c.prepId = null;
      if (c && p.uid !== leavingUid) {
        send(c.ws, { type: 'prep_cancelled', prepId, reason });
      }
    }
    scheduleOnlineBroadcast();
  }

  async function startFromPrep(prep) {
    if (!prepRooms.has(prep.prepId)) return;
    if (prep.autoTimer) { clearTimeout(prep.autoTimer); prep.autoTimer = null; }
    prepRooms.delete(prep.prepId);
    for (const p of prep.players) {
      const c = clients.get(p.uid);
      if (c && c.prepId === prep.prepId) c.prepId = null;
    }
    const { firstBat } = prep.rules;
    let batFirstUid, pitchFirstUid;
    if (firstBat === 'host') {
      [batFirstUid, pitchFirstUid] = [prep.hostUid, prep.guestUid];
    } else if (firstBat === 'guest') {
      [batFirstUid, pitchFirstUid] = [prep.guestUid, prep.hostUid];
    } else {
      const coin = crypto.randomInt(2);
      [batFirstUid, pitchFirstUid] = coin === 0 ? [prep.hostUid, prep.guestUid] : [prep.guestUid, prep.hostUid];
    }
    const loadoutOverrides = Object.fromEntries(prep.players.map((p) => [p.uid, p.loadout]));
    const match = await launchMatch(batFirstUid, pitchFirstUid, prep.mode, prep.rules, { cachedUsers: prep.playerDocs, loadoutOverrides });
    if (!match) {
      for (const p of prep.players) {
        const c = clients.get(p.uid);
        if (c && c.ws.readyState === 1) send(c.ws, { type: 'prep_cancelled', prepId: prep.prepId, reason: 'opponent_left' });
      }
      scheduleOnlineBroadcast();
    }
  }

  async function openPrepRoom(hostUid, guestUid, mode) {
    if (launching.has(hostUid) || launching.has(guestUid)) return null;
    launching.add(hostUid);
    launching.add(guestUid);
    try {
      const [uHost, uGuest] = await Promise.all([store.getOrCreateUser(hostUid), store.getOrCreateUser(guestUid)]);
      const cHost = clients.get(hostUid);
      const cGuest = clients.get(guestUid);
      if (!cHost || cHost.ws.readyState !== 1 || !cGuest || cGuest.ws.readyState !== 1) return null;
      if ((cHost.matchId && matches.has(cHost.matchId)) || (cGuest.matchId && matches.has(cGuest.matchId))) return null;
      if ((cHost.prepId && prepRooms.has(cHost.prepId)) || (cGuest.prepId && prepRooms.has(cGuest.prepId))) return null;

      applyUserMeta(cHost, uHost);
      applyUserMeta(cGuest, uGuest);
      cancelChallengesInvolving(hostUid, 'busy');
      cancelChallengesInvolving(guestUid, 'busy');

      const toPrepPlayer = (u) => {
        const rk = seasonRankedOf(u);
        return {
          uid: u.uid,
          nickname: u.nickname,
          title: u.records?.title || 'rookie',
          mmr: rk.mmr,
          tier: tierFor(rk.mmr).id,
          wins: rk.wins ?? 0,
          losses: rk.losses ?? 0,
          loadout: u.records?.loadout ?? { bat: 'hawk', pitch: 'steel' },
          pitcherHand: u.records?.pitcherHand === 'L' ? 'L' : 'R',
          pitcherSlot: ['over', 'three', 'side'].includes(u.records?.pitcherSlot) ? u.records.pitcherSlot : 'three',
        };
      };

      const prepId = crypto.randomUUID();
      const locked = mode === 'ranked';
      const prep = {
        prepId,
        mode,
        hostUid,
        guestUid,
        players: [toPrepPlayer(uHost), toPrepPlayer(uGuest)],
        playerDocs: { [hostUid]: uHost, [guestUid]: uGuest },
        rules: sanitizePvpRules(DEFAULT_PVP_RULES, { locked }),
        ready: { [hostUid]: false, [guestUid]: false },
        autoTimer: null,
        autoDeadline: locked ? Date.now() + prepAutoStartMs : null,
      };
      prepRooms.set(prepId, prep);

      for (const uid of [hostUid, guestUid]) {
        rankedQueue.delete(uid);
        const c = clients.get(uid);
        if (c) {
          if (c.roomCode) { waitingRooms.delete(c.roomCode); c.roomCode = null; }
          c.prepId = prepId;
        }
      }

      if (locked) {
        prep.autoTimer = setTimeout(() => {
          startFromPrep(prep).catch((e) => console.error('[ws prep autoStart]', e));
        }, prepAutoStartMs);
      }

      broadcastPrep(prep, 'prep_start');
      scheduleOnlineBroadcast();
      return prep;
    } finally {
      launching.delete(hostUid);
      launching.delete(guestUid);
    }
  }

  async function finalizeMatch(entry) {
    const { match } = entry;
    if (!matches.has(match.matchId)) return;
    clearTurnTimer(entry);
    clearGraceTimers(entry);
    matches.delete(match.matchId);

    const wIdx = match.winnerIndex;
    const lIdx = wIdx === 0 ? 1 : 0;
    const winner = match.players[wIdx];
    const loser = match.players[lIdx];
    const uids = match.players.map((p) => p.uid);
    for (const uid of uids) launching.add(uid);
    let eloResult = null;

    try {
      for (const p of match.players) {
        const c = clients.get(p.uid);
        if (c && c.matchId === match.matchId) {
          c.matchId = null;
          c.lastQueueAt = 0;
          if (c.ws.readyState !== 1) clients.delete(p.uid);
        }
      }

      if (winner && loser && match.pitchNum > 0) {
        const exp = Date.now() + 90_000;
        lastMatchByUid.set(winner.uid, { opponentUid: loser.uid, mode: match.mode, rules: match.rules, expiresAt: exp });
        lastMatchByUid.set(loser.uid, { opponentUid: winner.uid, mode: match.mode, rules: match.rules, expiresAt: exp });
        try {
          const curSeason = seasonKey();
          const wBonus = 30;
          const lBonus = 10;
          const historyItem = {
            matchId: match.matchId,
            mode: match.mode,
            uids: [match.players[0].uid, match.players[1].uid],
            players: [
              { uid: match.players[0].uid, nickname: match.players[0].nickname, score: match.scores[0] },
              { uid: match.players[1].uid, nickname: match.players[1].nickname, score: match.scores[1] },
            ],
            winnerUid: winner.uid,
            endReason: match.endReason,
            endedAt: Date.now(),
          };

          let savedW, savedL;
          if (match.mode === 'ranked') {
            const committed = await store.commitRankedMatch({
              season: curSeason,
              winnerUid: winner.uid,
              loserUid: loser.uid,
              winnerBonus: wBonus,
              loserBonus: lBonus,
              historyItem,
            });
            savedW = committed.savedW;
            savedL = committed.savedL;
            eloResult = committed.eloResult;
          } else {
            [savedW, savedL] = await Promise.all([
              store.updateUser(winner.uid, (ex) => ({ records: { ...ex.records, points: (ex.records.points || 0) + wBonus } })),
              store.updateUser(loser.uid, (ex) => ({ records: { ...ex.records, points: (ex.records.points || 0) + lBonus } })),
            ]);
            await store.recordMatchHistory({ ...historyItem, elo: null }).catch(() => {});
          }
          applyUserMeta(clients.get(winner.uid), savedW);
          applyUserMeta(clients.get(loser.uid), savedL);
          try { onMatchFinalized?.(); } catch {}
        } catch (e) {
          console.error('[ws finalize store]', e);
        }
      }
    } finally {
      for (const uid of uids) launching.delete(uid);
    }

    broadcastMatch(match, 'match_end', { elo: eloResult, voided: match.pitchNum === 0 });
    scheduleOnlineBroadcast();
  }

  function armTurnTimer(entry) {
    clearTurnTimer(entry);
    const { match } = entry;
    if (match.phase === 'finished') return;
    const pTimeout = entry.pitchTimeoutMs || defaultPitchTimeoutMs;
    if (match.phase === 'pitch_select') {
      entry.turnDurationMs = pTimeout;
      entry.turnDeadline = Date.now() + pTimeout;
      entry.turnTimer = setTimeout(() => {
        const pObj = match.players[pitcherIndex(match)];
        handlePitch(entry, pObj.uid, { x: 0, y: 0, hold: 0.33, useSkill: false, auto: true, hand: pObj.pitcherHand, slot: pObj.pitcherSlot });
      }, pTimeout);
    } else if (match.phase === 'batter_swing') {
      entry.turnDurationMs = swingTimeoutMs;
      entry.turnDeadline = Date.now() + swingTimeoutMs;
      entry.turnTimer = setTimeout(() => {
        const bUid = match.players[batterIndex(match)].uid;
        handleSwing(entry, bUid, { swing: null, useSkill: false, auto: true });
      }, swingTimeoutMs);
    }
  }

  function handlePitch(entry, uid, payload) {
    const { match } = entry;
    const res = submitPvpPitch(match, uid, payload);
    if (!res.ok) {
      if (!payload.auto) syncPlayer(entry, uid);
      return;
    }
    armTurnTimer(entry);
    broadcastMatch(match, 'pitch_thrown', {
      thrown: res.thrown,
      pitcherSkill: res.pitcherSkill,
      auto: !!payload.auto,
      ...timerFields(entry),
    });
  }

  function handleSwing(entry, uid, payload) {
    const { match } = entry;
    const res = submitPvpSwing(match, uid, { ...payload, enforceTiming: enforceTiming && !payload.auto });
    if (!res.ok) {
      if (!payload.auto) syncPlayer(entry, uid);
      return;
    }
    clearTurnTimer(entry);
    if (match.phase !== 'finished') armTurnTimer(entry);
    broadcastMatch(match, 'pitch_result', {
      event: res.event,
      auto: !!payload.auto,
      ...timerFields(entry),
    });
    if (match.phase === 'finished') {
      finalizeMatch(entry).catch((e) => console.error('[ws finalize]', e));
    }
  }

  async function launchMatch(uidA, uidB, mode, rules = null, { cachedUsers = null, loadoutOverrides = null } = {}) {
    if (launching.has(uidA) || launching.has(uidB)) return null;
    launching.add(uidA);
    launching.add(uidB);
    try {
      const [uA, uB] = await Promise.all([
        cachedUsers?.[uidA] ?? store.getOrCreateUser(uidA),
        cachedUsers?.[uidB] ?? store.getOrCreateUser(uidB),
      ]);
      // If either player disconnected during async user load, abort cleanly instead of creating an orphaned match
      const cA = clients.get(uidA);
      const cB = clients.get(uidB);
      if (!cA || cA.ws.readyState !== 1 || !cB || cB.ws.readyState !== 1) {
        if (cA && cA.ws.readyState === 1) send(cA.ws, { type: 'prep_cancelled', reason: 'opponent_left' });
        if (cB && cB.ws.readyState === 1) send(cB.ws, { type: 'prep_cancelled', reason: 'opponent_left' });
        if (cA && cA.ws.readyState !== 1 && !cA.matchId) clients.delete(uidA);
        if (cB && cB.ws.readyState !== 1 && !cB.matchId) clients.delete(uidB);
        scheduleOnlineBroadcast();
        return null;
      }
      const toPlayer = (u) => ({
        uid: u.uid,
        nickname: u.nickname,
        mmr: seasonMmrOf(u),
        loadout: loadoutOverrides?.[u.uid] ?? u.records?.loadout ?? { bat: 'hawk', pitch: 'steel' },
        batColor: COSMETICS[u.records?.batTheme]?.color ?? null,
      });
      const cleanRules = sanitizePvpRules(rules || DEFAULT_PVP_RULES, { locked: mode === 'ranked' });
      const matchId = crypto.randomUUID();
      const match = createPvpMatch({
        matchId,
        mode,
        innings: cleanRules.innings,
        rules: cleanRules,
        players: [toPlayer(uA), toPlayer(uB)],
      });
      const matchPitchTimeoutMs = hasFixedPitchTimer ? defaultPitchTimeoutMs : cleanRules.pitchSec * 1000;
      const entry = {
        match,
        pitchTimeoutMs: matchPitchTimeoutMs,
        turnTimer: null,
        turnDeadline: null,
        turnDurationMs: matchPitchTimeoutMs,
        graceTimers: new Map(),
      };
      matches.set(matchId, entry);

      for (const uid of [uidA, uidB]) {
        rankedQueue.delete(uid);
        cancelChallengesInvolving(uid, 'busy');
        const c = clients.get(uid);
        if (c) {
          if (c.roomCode) { waitingRooms.delete(c.roomCode); c.roomCode = null; }
          c.prepId = null;
          c.matchId = matchId;
        }
      }

      armTurnTimer(entry);
      broadcastMatch(match, 'match_start', {
        pitchTimeoutMs: matchPitchTimeoutMs,
        swingTimeoutMs,
        ...timerFields(entry),
      });
      scheduleOnlineBroadcast();

      // If either player dropped during async user load, arm their reconnect grace timer immediately.
      for (const uid of [uidA, uidB]) {
        const c = clients.get(uid);
        if (!c || c.ws.readyState !== 1) startGraceTimer(entry, uid);
      }
      return match;
    } finally {
      launching.delete(uidA);
      launching.delete(uidB);
    }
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
          const entryA = list[i], entryB = list[j];
          if (launching.has(entryA.uid) || launching.has(entryB.uid)) continue;
          const cA = clients.get(entryA.uid), cB = clients.get(entryB.uid);
          if (!cA || cA.ws.readyState !== 1) { rankedQueue.delete(entryA.uid); continue; }
          if (!cB || cB.ws.readyState !== 1) { rankedQueue.delete(entryB.uid); continue; }
          matched.add(entryA.uid);
          matched.add(entryB.uid);
          rankedQueue.delete(entryA.uid);
          rankedQueue.delete(entryB.uid);
          const requeueIfStillWaiting = () => {
            for (const q of [entryA, entryB]) {
              const c = clients.get(q.uid);
              if (c && c.ws.readyState === 1 && clientStatus(c) === 'lobby' && c.queueGen === q.gen) {
                rankedQueue.set(q.uid, q);
                send(c.ws, { type: 'queue_joined', size: rankedQueue.size });
              }
            }
            scheduleOnlineBroadcast();
          };
          openPrepRoom(entryA.uid, entryB.uid, 'ranked').then((prep) => {
            if (!prep) requeueIfStillWaiting();
          }).catch((e) => {
            console.error('[ws matchmake]', e);
            requeueIfStillWaiting();
          });
          break;
        }
      }
    }
  }

  const queueInterval = setInterval(tryMatchmake, 1500);
  queueInterval.unref?.();

  // Keepalive ping/pong & stale room pruning
  const heartbeatInterval = setInterval(() => {
    const nowMs = Date.now();
    for (const [k, v] of wsTickets.entries()) if (nowMs >= v.expiresAt) wsTickets.delete(k);
    for (const [k, v] of lastMatchByUid.entries()) if (nowMs >= v.expiresAt) { lastMatchByUid.delete(k); rematchWant.delete(k); }
    let prunedRoom = false;
    for (const [code, room] of waitingRooms.entries()) {
      if (nowMs - room.createdAt > 30 * 60 * 1000) {
        waitingRooms.delete(code);
        const host = clients.get(room.hostUid);
        if (host && host.roomCode === code) {
          host.roomCode = null;
          send(host.ws, { type: 'room_left' });
        }
        prunedRoom = true;
      }
    }
    if (prunedRoom) scheduleOnlineBroadcast();
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        try { ws.terminate(); } catch {}
        continue;
      }
      ws.isAlive = false;
      try { ws.ping(); } catch {}
    }
  }, 25000);
  heartbeatInterval.unref?.();

  httpServer.on('upgrade', async (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      if (wss.clients.size >= MAX_WS_CONNECTIONS) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
        socket.destroy();
        return;
      }
      const ticket = url.searchParams.get('ticket');
      let identity = null;
      if (ticket) {
        const rec = wsTickets.get(ticket);
        wsTickets.delete(ticket);
        if (rec && Date.now() < rec.expiresAt) {
          identity = { uid: rec.uid, isGuest: rec.isGuest };
        }
      } else {
        const token = url.searchParams.get('token');
        identity = await auth.verifyToken(token, { checkRevoked: false });
      }
      if (!identity) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, identity);
      });
    } catch (e) {
      console.error('[ws upgrade]', e);
      try { socket.destroy(); } catch {}
    }
  });

  wss.on('connection', (ws, identity) => {
    const { uid, isGuest } = identity;
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('error', () => {});
    const prev = clients.get(uid);
    if (prev && prev.ws !== ws) {
      rankedQueue.delete(uid);
      if (prev.roomCode) { waitingRooms.delete(prev.roomCode); prev.roomCode = null; }
      try { prev.ws.close(4000, 'replaced'); } catch {}
    }

    const client = {
      ws,
      uid,
      isGuest,
      roomCode: null,
      matchId: prev?.matchId ?? null,
      prepId: prev?.prepId ?? null,
      nickname: prev?.nickname ?? null,
      title: prev?.title ?? 'rookie',
      mmr: prev?.mmr ?? START_MMR,
      tier: prev?.tier ?? tierFor(START_MMR).id,
      wins: prev?.wins ?? 0,
      losses: prev?.losses ?? 0,
    };
    clients.set(uid, client);

    // Clear disconnect grace timer synchronously on authenticated reconnect so slow Firestore cannot trigger forfeit.
    if (client.matchId && matches.has(client.matchId)) {
      const entry = matches.get(client.matchId);
      const gt = entry.graceTimers.get(uid);
      if (gt) {
        clearTimeout(gt);
        entry.graceTimers.delete(uid);
      }
    }

    store.getOrCreateUser(uid, { isGuest }).then((user) => {
      if (clients.get(uid)?.ws !== ws) return;
      applyUserMeta(client, user);
      send(ws, {
        type: 'hello',
        uid,
        nickname: user.nickname,
        isGuest,
        mmr: client.mmr,
        tier: client.tier,
      });
      send(ws, { type: 'online_users', users: onlineUsersList() });
      scheduleOnlineBroadcast();

      // Automatic reconnect to active prep room
      if (client.prepId && prepRooms.has(client.prepId)) {
        send(ws, { type: 'prep_start', prep: prepSnapshot(prepRooms.get(client.prepId), uid) });
      }

      // Automatic reconnect to active match if within grace window
      if (client.matchId && matches.has(client.matchId)) {
        const entry = matches.get(client.matchId);
        const gt = entry.graceTimers.get(uid);
        if (gt) {
          clearTimeout(gt);
          entry.graceTimers.delete(uid);
        }
        send(ws, {
          type: 'match_rejoin',
          state: pvpSnapshot(entry.match, uid),
          thrown: entry.match.pendingPitch?.thrown ?? null,
          pitcherSkill: entry.match.pendingPitch?.pitcherSkill ?? null,
          pitchTimeoutMs: entry.pitchTimeoutMs || defaultPitchTimeoutMs,
          swingTimeoutMs,
          ...timerFields(entry),
        });
        for (const p of entry.match.players) {
          if (p.uid !== uid) send(clients.get(p.uid)?.ws, { type: 'opponent_reconnected' });
        }
      }
    }).catch((e) => {
      console.error('[ws hello]', e);
      if (clients.get(uid)?.ws === ws) {
        try { ws.close(1011, 'server_error'); } catch {}
      }
    });

    ws.on('message', async (raw) => {
      ws.isAlive = true;
      const nowTick = Date.now();
      if (!client.msgWinStart || nowTick - client.msgWinStart >= 1000) {
        client.msgWinStart = nowTick;
        client.msgWinCount = 0;
      }
      if (++client.msgWinCount > 30) return;
      let msg;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      if (!msg || typeof msg !== 'object') return;

      try {
        if (msg.type === 'ping') return send(ws, { type: 'pong', t: Date.now() });

        if (msg.type === 'online_list') {
          const nowMs = Date.now();
          if (nowMs - (client.lastOnlineListAt ?? 0) < 500) return;
          client.lastOnlineListAt = nowMs;
          return send(ws, { type: 'online_users', users: onlineUsersList() });
        }

        if (msg.type === 'profile_refresh') {
          const nowMs = Date.now();
          if (nowMs - (client.lastProfRefreshAt ?? 0) < 1500) return;
          client.lastProfRefreshAt = nowMs;
          const fresh = await store.getOrCreateUser(uid, { isGuest });
          applyUserMeta(client, fresh);
          scheduleOnlineBroadcast();
          return;
        }

        if (msg.type === 'profile_get') {
          const nowMs = Date.now();
          if (nowMs - (client.lastProfGetAt ?? 0) < 400) return;
          client.lastProfGetAt = nowMs;
          const targetUid = String(msg.uid || '').trim();
          if (!targetUid || targetUid.length > 128 || !/^[a-zA-Z0-9:_-]+$/.test(targetUid) || /^__.*__$/.test(targetUid)) {
            return send(ws, { type: 'error', code: 'not_found' });
          }
          const target = await store.getUser(targetUid);
          if (!target) return send(ws, { type: 'error', code: 'not_found' });
          const rec = target.records || {};
          const rk = seasonRankedOf(target);
          const history = await store.getMatchHistory(targetUid, 5).catch(() => []);
          const liveClient = clients.get(targetUid);
          const onlineStatus = liveClient && liveClient.ws.readyState === 1 ? clientStatus(liveClient) : 'offline';
          return send(ws, {
            type: 'profile_data',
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
              status: onlineStatus,
              history,
            },
          });
        }

        if (msg.type === 'challenge_send') {
          const nowMs = Date.now();
          if (nowMs - (client.lastChallengeAt ?? 0) < 1500) return;
          client.lastChallengeAt = nowMs;
          const toUid = String(msg.toUid || '').trim();
          if (!toUid || toUid === uid) return send(ws, { type: 'error', code: 'invalid_target' });
          if (launching.has(uid) || clientStatus(client) !== 'lobby') {
            return send(ws, { type: 'error', code: 'already_in_match' });
          }
          const target = clients.get(toUid);
          if (!target || target.ws.readyState !== 1) return send(ws, { type: 'error', code: 'player_offline' });
          if (launching.has(toUid) || clientStatus(target) !== 'lobby') {
            return send(ws, { type: 'error', code: 'player_busy' });
          }
          // Cancel any prior challenge sent by this user
          cancelChallengesInvolving(uid, 'replaced');
          const inviteId = crypto.randomUUID();
          const timer = setTimeout(() => {
            const inv = pendingChallenges.get(inviteId);
            if (!inv) return;
            pendingChallenges.delete(inviteId);
            send(clients.get(inv.fromUid)?.ws, { type: 'challenge_declined', inviteId, reason: 'timeout', by: clients.get(inv.toUid)?.nickname || '' });
            send(clients.get(inv.toUid)?.ws, { type: 'challenge_cancelled', inviteId, reason: 'timeout' });
          }, challengeTimeoutMs);
          pendingChallenges.set(inviteId, { inviteId, fromUid: uid, toUid, timer, createdAt: Date.now() });
          send(ws, { type: 'challenge_sent', inviteId, to: publicSummary(target), expiresInMs: challengeTimeoutMs });
          send(target.ws, { type: 'challenge_received', inviteId, from: publicSummary(client), expiresInMs: challengeTimeoutMs });
          return;
        }

        if (msg.type === 'challenge_cancel') {
          const inv = pendingChallenges.get(msg.inviteId);
          if (!inv || inv.fromUid !== uid) return;
          clearTimeout(inv.timer);
          pendingChallenges.delete(inv.inviteId);
          send(clients.get(inv.toUid)?.ws, { type: 'challenge_cancelled', inviteId: inv.inviteId, reason: 'cancelled' });
          send(ws, { type: 'challenge_cancelled', inviteId: inv.inviteId, reason: 'cancelled' });
          return;
        }

        if (msg.type === 'challenge_respond') {
          const inv = pendingChallenges.get(msg.inviteId);
          if (!inv || inv.toUid !== uid) return send(ws, { type: 'error', code: 'invite_expired' });
          clearTimeout(inv.timer);
          pendingChallenges.delete(inv.inviteId);
          const challenger = clients.get(inv.fromUid);
          if (!msg.accept) {
            send(challenger?.ws, { type: 'challenge_declined', inviteId: inv.inviteId, reason: 'declined', by: client.nickname || '' });
            send(ws, { type: 'challenge_cancelled', inviteId: inv.inviteId, reason: 'declined' });
            return;
          }
          if (!challenger || challenger.ws.readyState !== 1 || launching.has(inv.fromUid) || launching.has(uid) || clientStatus(challenger) !== 'lobby' || clientStatus(client) !== 'lobby') {
            send(challenger?.ws, { type: 'challenge_cancelled', inviteId: inv.inviteId, reason: 'busy' });
            send(ws, { type: 'error', code: 'player_busy' });
            return;
          }
          const prep = await openPrepRoom(inv.fromUid, uid, 'friendly');
          if (!prep) {
            send(challenger?.ws, { type: 'challenge_cancelled', inviteId: inv.inviteId, reason: 'busy' });
            send(ws, { type: 'error', code: 'player_busy' });
          }
          return;
        }

        if (msg.type === 'prep_rules' && client.prepId) {
          const prep = prepRooms.get(client.prepId);
          if (!prep || prep.mode !== 'friendly' || prep.hostUid !== uid) return;
          prep.rules = sanitizePvpRules({ ...prep.rules, ...msg }, { locked: false });
          prep.ready[prep.hostUid] = false;
          prep.ready[prep.guestUid] = false;
          broadcastPrep(prep, 'prep_update');
          return;
        }

        if (msg.type === 'prep_loadout' && client.prepId) {
          const prep = prepRooms.get(client.prepId);
          if (!prep) return;
          const p = prep.players.find((pl) => pl.uid === uid);
          if (!p) return;
          if (msg.hand === 'L' || msg.hand === 'R') p.pitcherHand = msg.hand;
          if (['over', 'three', 'side'].includes(msg.slot)) p.pitcherSlot = msg.slot;
          // Fair Ranked/PvP: ANY valid skill in SKILLS is selectable regardless of solo point unlocks!
          if ((prep.mode === 'ranked' || prep.rules.skills) && (msg.bat || msg.pitch)) {
            const next = { ...p.loadout };
            if (typeof msg.bat === 'string' && Object.hasOwn(SKILLS, msg.bat) && SKILLS[msg.bat].role === 'bat') next.bat = msg.bat;
            if (typeof msg.pitch === 'string' && Object.hasOwn(SKILLS, msg.pitch) && SKILLS[msg.pitch].role === 'pitch') next.pitch = msg.pitch;
            p.loadout = next;
          }
          broadcastPrep(prep, 'prep_update');
          return;
        }

        if (msg.type === 'rematch_request') {
          const last = lastMatchByUid.get(uid);
          if (!last || Date.now() >= last.expiresAt) return send(ws, { type: 'error', code: 'player_offline' });
          const oppUid = last.opponentUid;
          const opp = clients.get(oppUid);
          if (!opp || opp.ws.readyState !== 1) return send(ws, { type: 'error', code: 'player_offline' });
          if (launching.has(uid) || launching.has(oppUid) || clientStatus(client) !== 'lobby' || clientStatus(opp) !== 'lobby') {
            return send(ws, { type: 'error', code: 'player_busy' });
          }
          if (rematchWant.get(oppUid) === uid) {
            rematchWant.delete(uid);
            rematchWant.delete(oppUid);
            lastMatchByUid.delete(uid);
            lastMatchByUid.delete(oppUid);
            await openPrepRoom(oppUid, uid, last.mode);
          } else {
            rematchWant.set(uid, oppUid);
            send(ws, { type: 'rematch_waiting' });
            send(opp.ws, { type: 'rematch_requested', fromUid: uid, nickname: client.nickname || 'Player' });
          }
          return;
        }

        if (msg.type === 'prep_ready' && client.prepId) {
          const prep = prepRooms.get(client.prepId);
          if (!prep) return;
          prep.ready[uid] = msg.ready === undefined ? !prep.ready[uid] : !!msg.ready;
          if (prep.ready[prep.hostUid] && prep.ready[prep.guestUid]) {
            await startFromPrep(prep);
          } else {
            broadcastPrep(prep, 'prep_update');
          }
          return;
        }

        if (msg.type === 'prep_leave' && client.prepId) {
          cancelPrepRoom(client.prepId, { leavingUid: uid, reason: 'opponent_left' });
          return send(ws, { type: 'prep_left' });
        }

        if (msg.type === 'room_create') {
          const nowMs = Date.now();
          if (nowMs - (client.lastRoomAt ?? 0) < 800) return;
          client.lastRoomAt = nowMs;
          if (launching.has(uid) || (client.matchId && matches.has(client.matchId)) || (client.prepId && prepRooms.has(client.prepId))) {
            return send(ws, { type: 'error', code: 'already_in_match' });
          }
          client.matchId = null;
          client.prepId = null;
          cancelChallengesInvolving(uid, 'busy');
          if (client.roomCode) waitingRooms.delete(client.roomCode);
          rankedQueue.delete(uid);
          let code = makeRoomCode();
          while (waitingRooms.has(code)) code = makeRoomCode();
          waitingRooms.set(code, { code, hostUid: uid, createdAt: Date.now() });
          client.roomCode = code;
          scheduleOnlineBroadcast();
          return send(ws, { type: 'room_created', code });
        }

        if (msg.type === 'room_leave') {
          if (client.roomCode) {
            waitingRooms.delete(client.roomCode);
            client.roomCode = null;
            scheduleOnlineBroadcast();
          }
          return send(ws, { type: 'room_left' });
        }

        if (msg.type === 'room_join') {
          if (launching.has(uid) || (client.matchId && matches.has(client.matchId)) || (client.prepId && prepRooms.has(client.prepId))) {
            return send(ws, { type: 'error', code: 'already_in_match' });
          }
          client.matchId = null;
          client.prepId = null;
          const code = String(msg.code || '').trim().toUpperCase();
          const room = waitingRooms.get(code);
          const hostClient = room ? clients.get(room.hostUid) : null;
          const hostBusy = !hostClient || hostClient.ws.readyState !== 1 || launching.has(room.hostUid)
            || (hostClient.matchId && matches.has(hostClient.matchId))
            || (hostClient.prepId && prepRooms.has(hostClient.prepId));
          if (!room || room.hostUid === uid || hostBusy) {
            if (room && hostBusy) waitingRooms.delete(code);
            return send(ws, { type: 'error', code: 'room_not_found' });
          }
          waitingRooms.delete(code);
          cancelChallengesInvolving(uid, 'busy');
          if (client.roomCode) { waitingRooms.delete(client.roomCode); client.roomCode = null; }
          const prep = await openPrepRoom(room.hostUid, uid, 'friendly').catch((e) => { console.error('[ws room_join]', e); return null; });
          if (!prep) {
            // Restore host room if host is still free in lobby
            const hNow = clients.get(room.hostUid);
            if (hNow && hNow.ws.readyState === 1 && hNow.roomCode === code && !hNow.prepId && !hNow.matchId) {
              waitingRooms.set(code, room);
            }
            send(ws, { type: 'error', code: 'room_not_found' });
          }
          return;
        }

        if (msg.type === 'queue_join') {
          if (isGuest) return send(ws, { type: 'error', code: 'login_required' });
          const nowMs = Date.now();
          if (nowMs - (client.lastQueueAt ?? 0) < 350) return;
          client.lastQueueAt = nowMs;
          if (launching.has(uid) || (client.matchId && matches.has(client.matchId)) || (client.prepId && prepRooms.has(client.prepId))) {
            return send(ws, { type: 'error', code: 'already_in_match' });
          }
          client.matchId = null;
          client.prepId = null;
          cancelChallengesInvolving(uid, 'busy');
          if (client.roomCode) { waitingRooms.delete(client.roomCode); client.roomCode = null; }
          const gen = (client.queueGen = (client.queueGen ?? 0) + 1);
          const freshUser = await store.getOrCreateUser(uid);
          if (clients.get(uid)?.ws !== ws || ws.readyState !== 1 || client.queueGen !== gen || launching.has(uid) || clientStatus(client) !== 'lobby') return;
          cancelChallengesInvolving(uid, 'busy');
          applyUserMeta(client, freshUser);
          rankedQueue.set(uid, { uid, mmr: seasonMmrOf(freshUser), joinedAt: Date.now(), gen });
          send(ws, { type: 'queue_joined', size: rankedQueue.size });
          scheduleOnlineBroadcast();
          tryMatchmake();
          return;
        }

        if (msg.type === 'queue_leave') {
          client.queueGen = (client.queueGen ?? 0) + 1;
          rankedQueue.delete(uid);
          scheduleOnlineBroadcast();
          return send(ws, { type: 'queue_left' });
        }

        if (msg.type === 'pvp_pitch' && client.matchId) {
          const entry = matches.get(client.matchId);
          if (entry) {
            handlePitch(entry, uid, {
              x: msg.x,
              y: msg.y,
              hold: msg.hold,
              useSkill: !!msg.useSkill,
              kind: msg.kind ?? null,
              hand: msg.hand === 'L' ? 'L' : 'R',
              slot: ['over', 'three', 'side'].includes(msg.slot) ? msg.slot : 'three',
            });
          }
          return;
        }

        if (msg.type === 'pvp_swing' && client.matchId) {
          const entry = matches.get(client.matchId);
          if (entry) {
            handleSwing(entry, uid, {
              swing: msg.swing ?? null,
              useSkill: !!msg.useSkill,
            });
          }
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
            entry.match.scores = liveScores(entry.match);
            entry.match.winnerIndex = idx === 0 ? 1 : 0;
            entry.match.endReason = 'forfeit';
            entry.match.phase = 'finished';
            await finalizeMatch(entry);
          }
        }
      } catch (e) {
        console.error('[ws message]', msg?.type, e);
        send(ws, { type: 'error', code: 'internal_error' });
      }
    });

    ws.on('close', () => {
      if (clients.get(uid)?.ws !== ws) return;
      rankedQueue.delete(uid);
      cancelChallengesInvolving(uid, 'disconnected');
      if (client.roomCode) {
        waitingRooms.delete(client.roomCode);
        client.roomCode = null;
      }
      if (client.prepId && prepRooms.has(client.prepId)) {
        cancelPrepRoom(client.prepId, { leavingUid: uid, reason: 'opponent_left' });
      }
      const matchId = client.matchId;
      if (matchId && matches.has(matchId)) {
        const entry = matches.get(matchId);
        if (entry.match.phase !== 'finished') {
          startGraceTimer(entry, uid);
        }
      } else if (!launching.has(uid)) {
        clients.delete(uid);
      }
      scheduleOnlineBroadcast();
    });
  });

  return {
    wss,
    issueWsTicket,
    purgeUser(uid) {
      rankedQueue.delete(uid);
      cancelChallengesInvolving(uid, 'disconnected');
      const client = clients.get(uid);
      if (client) {
        if (client.roomCode) { waitingRooms.delete(client.roomCode); client.roomCode = null; }
        if (client.prepId && prepRooms.has(client.prepId)) {
          cancelPrepRoom(client.prepId, { leavingUid: uid, reason: 'opponent_left' });
        }
        if (client.matchId && matches.has(client.matchId)) {
          const entry = matches.get(client.matchId);
          if (entry.match.phase !== 'finished') {
            const idx = entry.match.players.findIndex((p) => p.uid === uid);
            if (idx >= 0) {
              entry.match.scores = liveScores(entry.match);
              entry.match.winnerIndex = idx === 0 ? 1 : 0;
              entry.match.endReason = 'forfeit';
              entry.match.phase = 'finished';
              finalizeMatch(entry).catch((e) => console.error('[ws purge]', e));
            }
          }
        }
        clients.delete(uid);
        try { client.ws.close(4001, 'account_deleted'); } catch {}
      }
      scheduleOnlineBroadcast();
    },
    close() {
      clearInterval(queueInterval);
      clearInterval(heartbeatInterval);
      if (onlineBroadcastTimer) { clearTimeout(onlineBroadcastTimer); onlineBroadcastTimer = null; }
      for (const inv of pendingChallenges.values()) clearTimeout(inv.timer);
      pendingChallenges.clear();
      for (const prep of prepRooms.values()) if (prep.autoTimer) clearTimeout(prep.autoTimer);
      prepRooms.clear();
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
