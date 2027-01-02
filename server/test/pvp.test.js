import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { createAuth } from '../src/auth.js';
import { createStore } from '../src/store.js';
import { attachPvpWs } from '../src/ws.js';

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (waiters.length) waiters.shift()(msg);
      else queue.push(msg);
    });
    ws.on('open', () => resolve({
      ws,
      send: (m) => ws.send(JSON.stringify(m)),
      next: (predicate = () => true, label = 'msg', timeoutMs = 2500) => new Promise((res, rej) => {
        const idx = queue.findIndex(predicate);
        if (idx >= 0) return res(queue.splice(idx, 1)[0]);
        const timer = setTimeout(() => rej(new Error(`ws_timeout:${label}:queued=${queue.map((q) => q.type).join(',')}`)), timeoutMs);
        const pump = (msg) => {
          if (predicate(msg)) { clearTimeout(timer); res(msg); }
          else { queue.push(msg); waiters.push(pump); }
        };
        waiters.push(pump);
      }),
      close: () => new Promise((res) => {
        if (ws.readyState === WebSocket.CLOSED) return res();
        ws.once('close', res);
        ws.terminate();
      }),
    }));
    ws.on('error', reject);
  });
}

async function readyBothToMatch(c1, c2, rulesPatch = null) {
  await Promise.all([
    c1.next((m) => m.type === 'prep_start', 'prep_start_1'),
    c2.next((m) => m.type === 'prep_start', 'prep_start_2'),
  ]);
  if (rulesPatch) {
    c1.send({ type: 'prep_rules', ...rulesPatch });
    await Promise.all([
      c1.next((m) => m.type === 'prep_update', 'prep_update_1'),
      c2.next((m) => m.type === 'prep_update', 'prep_update_2'),
    ]);
  }
  c1.send({ type: 'prep_ready', ready: true });
  c2.send({ type: 'prep_ready', ready: true });
  return Promise.all([
    c1.next((m) => m.type === 'match_start', 'match_start_1'),
    c2.next((m) => m.type === 'match_start', 'match_start_2'),
  ]);
}

test('Phase 3 & 4+ WebSocket PvP: online users, profiles, direct challenge, prep room custom rules, ranked ELO & leaderboard', async () => {
  const auth = await createAuth({ mode: 'dev', secret: 'pvp-test-secret' });
  const store = await createStore({ mode: 'memory' });
  let wsSrv;
  const server = http.createServer(createApp({
    auth,
    store,
    issueWsTicket: (id) => wsSrv.issueWsTicket(id),
  }));
  wsSrv = attachPvpWs(server, { auth, store, timers: { pitchTimeoutMs: 5000, swingTimeoutMs: 5000, graceMs: 500 } });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const baseHttp = `http://127.0.0.1:${port}`;
  const baseWs = `ws://127.0.0.1:${port}/ws`;

  const login = async (uid, nickname) => {
    const res = await fetch(`${baseHttp}/api/auth/dev-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, nickname, isGuest: false }),
    });
    return res.json();
  };

  try {
    const u1 = await login('pvp_alice', '앨리스');
    const u2 = await login('pvp_bob', '슬러거밥');

    // 0a. Single-use WS ticket auth works and rejects ticket reuse
    const tktRes = await fetch(`${baseHttp}/api/ws-ticket`, { method: 'POST', headers: { Authorization: `Bearer ${u1.token}` } });
    assert.equal(tktRes.status, 200);
    const { ticket } = await tktRes.json();
    assert.ok(ticket && ticket.length >= 16);
    const c1 = await connectWs(`${baseWs}?ticket=${encodeURIComponent(ticket)}`);
    const c2 = await connectWs(`${baseWs}?token=${encodeURIComponent(u2.token)}`);
    await c1.next((m) => m.type === 'hello');
    await c2.next((m) => m.type === 'hello');
    await assert.rejects(() => connectWs(`${baseWs}?ticket=${encodeURIComponent(ticket)}`));

    // 0. Online users list & profile lookup (WS + REST)
    c1.send({ type: 'online_list' });
    const onlineMsg = await c1.next((m) => m.type === 'online_users' && m.users.length === 2, 'online_users');
    assert.equal(onlineMsg.users.length, 2);

    c1.send({ type: 'profile_get', uid: 'pvp_bob' });
    const profMsg = await c1.next((m) => m.type === 'profile_data', 'profile_data');
    assert.equal(profMsg.profile.nickname, '슬러거밥');
    assert.equal(profMsg.profile.status, 'lobby');

    const restProf = await (await fetch(`${baseHttp}/api/profile/pvp_bob`)).json();
    assert.equal(restProf.profile.nickname, '슬러거밥');

    // 1. Direct challenge -> accept -> Prep room -> Custom rules (1 inning, host bats 1st, skills OFF, mercy 5)
    c1.send({ type: 'challenge_send', toUid: 'pvp_bob' });
    const [sent, recv] = await Promise.all([
      c1.next((m) => m.type === 'challenge_sent', 'chal_sent'),
      c2.next((m) => m.type === 'challenge_received', 'chal_recv'),
    ]);
    assert.equal(sent.inviteId, recv.inviteId);
    assert.equal(recv.from.nickname, '앨리스');

    c2.send({ type: 'challenge_respond', inviteId: recv.inviteId, accept: true });
    const [s1, s2] = await readyBothToMatch(c1, c2, { innings: 1, firstBat: 'host', skills: false, mercy: 5, pitchSec: 10 });
    assert.equal(s1.state.mode, 'friendly');
    assert.equal(s1.state.innings, 1);
    assert.equal(s1.state.rules.skills, false);
    assert.equal(s1.state.rules.mercy, 5);
    assert.equal(s1.state.skillsLeft[0].bat, 0);
    // Host (Alice) chose 'host' firstBat -> Alice is index 0 (batter Top 1st), Bob is index 1 (pitcher Top 1st)
    assert.equal(s1.state.players[0].uid, 'pvp_alice');
    assert.equal(s2.state.pitcherIndex, s2.state.meIndex);

    // Pitcher (Bob) throws, Batter (Alice) swings for HR
    c2.send({ type: 'pvp_pitch', x: 0, y: 0, hold: 0.33, useSkill: false });
    await Promise.all([
      c1.next((m) => m.type === 'pitch_thrown'),
      c2.next((m) => m.type === 'pitch_thrown'),
    ]);

    c1.send({ type: 'pvp_swing', swing: { off: 0, x: 0, y: 0 }, useSkill: false });
    const res1 = await c1.next((m) => m.type === 'pitch_result');
    assert.equal(res1.event.ball.type, 'homer');
    assert.deepEqual(res1.state.scores, [1, 0]);

    // End friendly room via forfeit
    c2.send({ type: 'pvp_forfeit' });
    const endFriendly = await c1.next((m) => m.type === 'match_end');
    assert.equal(endFriendly.state.winnerIndex, 0);
    assert.equal(endFriendly.elo, null); // friendly does not change ELO

    // 2. Ranked Matchmaking Queue -> locked prep room -> match -> forfeit -> ELO & Season Leaderboard update
    c1.send({ type: 'queue_join' });
    c2.send({ type: 'queue_join' });
    const [rStart1, rStart2] = await readyBothToMatch(c1, c2);
    assert.equal(rStart1.state.mode, 'ranked');
    assert.equal(rStart2.state.mode, 'ranked');
    assert.equal(rStart1.state.innings, 3);

    // Throw 1 pitch (from whoever drew pitcher) so the ranked match is not voided as a 0-pitch dodge, then Bob forfeits -> Alice wins +20 MMR
    const rPitcher = rStart1.state.pitcherIndex === rStart1.state.meIndex ? c1 : c2;
    rPitcher.send({ type: 'pvp_pitch', x: 0, y: 0, hold: 0.33, useSkill: false });
    await Promise.all([
      c1.next((m) => m.type === 'pitch_thrown', 'ranked_pitch_1'),
      c2.next((m) => m.type === 'pitch_thrown', 'ranked_pitch_2'),
    ]);
    c2.send({ type: 'pvp_forfeit' });
    const rEnd = await c1.next((m) => m.type === 'match_end');
    assert.ok(rEnd.elo);
    assert.equal(rEnd.elo.winnerUid, 'pvp_alice');
    assert.ok(rEnd.elo.winnerMmr > 1000);
    assert.ok(rEnd.elo.loserMmr < 1000);

    // 1-click rematch reopens prep room and allows fair selection of ANY of the 8 skills (even unowned)
    c1.send({ type: 'rematch_request' });
    await c1.next((m) => m.type === 'rematch_waiting', 'rematch_wait');
    await c2.next((m) => m.type === 'rematch_requested', 'rematch_req');
    c2.send({ type: 'rematch_request' });
    await Promise.all([
      c1.next((m) => m.type === 'prep_start', 'rematch_prep_1'),
      c2.next((m) => m.type === 'prep_start', 'rematch_prep_2'),
    ]);
    c1.send({ type: 'prep_loadout', bat: 'speed', pitch: 'fireball' });
    const fairUpd = await c1.next((m) => m.type === 'prep_update' && m.prep.mode === 'ranked' && m.prep.players.some((p) => p.uid === 'pvp_alice' && p.loadout.bat === 'speed'), 'fair_loadout_upd');
    const alicePrep = fairUpd.prep.players.find((p) => p.uid === 'pvp_alice');
    assert.equal(alicePrep.loadout.bat, 'speed');
    assert.equal(alicePrep.loadout.pitch, 'fireball');
    c1.send({ type: 'prep_ready', ready: true });
    c2.send({ type: 'prep_ready', ready: true });
    await Promise.all([
      c1.next((m) => m.type === 'match_start', 'rematch_start_1'),
      c2.next((m) => m.type === 'match_start', 'rematch_start_2'),
    ]);
    // 0-pitch ranked forfeit voids ELO (no win/loss/MMR change)
    c2.send({ type: 'pvp_forfeit' });
    const voidEnd = await c1.next((m) => m.type === 'match_end');
    assert.equal(voidEnd.elo, null);
    assert.equal(voidEnd.voided, true);

    // Verify Season Ranked Leaderboard API returns Cache-Control header & Match History API
    const lbRes = await fetch(`${baseHttp}/api/leaderboard?mode=ranked&period=season`);
    assert.match(lbRes.headers.get('cache-control') || '', /public,\s*max-age=30/);
    const lb = await lbRes.json();
    assert.equal(lb.entries.length, 2);
    assert.equal(lb.entries[0].uid, 'pvp_alice');
    assert.equal(lb.entries[0].wins, 1);

    const histRes = await fetch(`${baseHttp}/api/history`, { headers: { Authorization: `Bearer ${u1.token}` } });
    const hist = await histRes.json();
    assert.equal(hist.items.length, 2);
    assert.equal(hist.items[0].mode, 'ranked');

    await c1.close();
    await c2.close();
  } finally {
    wsSrv.close();
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
});

test('PvP edge cases: room join -> prep -> timeouts, pvp_sync recovery, mid-pitch reconnect with pendingPitch, and forfeit scores', async () => {
  const auth = await createAuth({ mode: 'dev', secret: 'pvp-edge-secret' });
  const store = await createStore({ mode: 'memory' });
  let wsSrv;
  const server = http.createServer(createApp({
    auth,
    store,
    issueWsTicket: (id) => wsSrv.issueWsTicket(id),
  }));
  wsSrv = attachPvpWs(server, { auth, store, timers: { pitchTimeoutMs: 250, swingTimeoutMs: 250, graceMs: 1500 } });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const baseHttp = `http://127.0.0.1:${port}`;
  const baseWs = `ws://127.0.0.1:${port}/ws`;

  const login = async (uid, nickname) => {
    const res = await fetch(`${baseHttp}/api/auth/dev-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, nickname, isGuest: false }),
    });
    return res.json();
  };

  try {
    const u1 = await login('edge_p1', '테스터1');
    const u2 = await login('edge_p2', '테스터2');
    // 0a. Single-use WS ticket auth works and rejects ticket reuse
    const tktRes = await fetch(`${baseHttp}/api/ws-ticket`, { method: 'POST', headers: { Authorization: `Bearer ${u1.token}` } });
    assert.equal(tktRes.status, 200);
    const { ticket } = await tktRes.json();
    assert.ok(ticket && ticket.length >= 16);
    const c1 = await connectWs(`${baseWs}?ticket=${encodeURIComponent(ticket)}`);
    const c2 = await connectWs(`${baseWs}?token=${encodeURIComponent(u2.token)}`);
    await c1.next((m) => m.type === 'hello');
    await c2.next((m) => m.type === 'hello');
    await assert.rejects(() => connectWs(`${baseWs}?ticket=${encodeURIComponent(ticket)}`));

    c1.send({ type: 'room_create' });
    const { code } = await c1.next((m) => m.type === 'room_created');
    c2.send({ type: 'room_join', code });
    const [st1] = await readyBothToMatch(c1, c2, { firstBat: 'host' });
    assert.ok(st1.turnRemainingMs > 0 && st1.turnRemainingMs <= 250);

    // 1. Auto-pitch timeout fires -> both receive pitch_thrown with auto=true
    const [autoP1, autoP2] = await Promise.all([
      c1.next((m) => m.type === 'pitch_thrown', 'auto_pitch_1'),
      c2.next((m) => m.type === 'pitch_thrown', 'auto_pitch_2'),
    ]);
    assert.equal(autoP1.auto, true);
    assert.equal(autoP2.auto, true);
    assert.equal(autoP1.state.phase, 'batter_swing');

    // 2. Out-of-phase pvp_pitch from pitcher triggers pvp_sync recovery
    c2.send({ type: 'pvp_pitch', x: 0, y: 0, hold: 0.33 });
    const syncMsg = await c2.next((m) => m.type === 'pvp_sync', 'pvp_sync');
    assert.equal(syncMsg.state.phase, 'batter_swing');
    assert.ok(syncMsg.thrown);

    // 3. Auto-swing timeout fires -> both receive pitch_result with auto=true
    const [autoS1] = await Promise.all([
      c1.next((m) => m.type === 'pitch_result', 'auto_swing_1'),
      c2.next((m) => m.type === 'pitch_result', 'auto_swing_2'),
    ]);
    assert.equal(autoS1.auto, true);
    assert.equal(autoS1.state.phase, 'pitch_select');

    // 4. Pitcher throws, batter disconnects mid-pitch and reconnects -> match_rejoin includes pendingPitch
    c2.send({ type: 'pvp_pitch', x: 0, y: 0, hold: 0.33 });
    await Promise.all([
      c1.next((m) => m.type === 'pitch_thrown', 'pre_dc_1'),
      c2.next((m) => m.type === 'pitch_thrown', 'pre_dc_2'),
    ]);
    await c1.close();
    await c2.next((m) => m.type === 'opponent_disconnected', 'opp_dc');
    const c1Re = await connectWs(`${baseWs}?token=${encodeURIComponent(u1.token)}`);
    await c1Re.next((m) => m.type === 'hello');
    const rejoin = await c1Re.next((m) => m.type === 'match_rejoin', 'rejoin');
    await c2.next((m) => m.type === 'opponent_reconnected', 'opp_re');
    assert.equal(rejoin.state.matchId, st1.state.matchId);
    assert.ok(rejoin.turnDurationMs > 0);
    if (rejoin.state.phase === 'batter_swing') assert.ok(rejoin.thrown);

    // Verify client-supplied auto:true cannot bypass enforceTiming
    const tAuth = await createAuth({ mode: 'dev', secret: 'pvp-ac-secret' });
    const tStore = await createStore({ mode: 'memory' });
    const tServer = http.createServer(createApp({ auth: tAuth, store: tStore }));
    const tWs = attachPvpWs(tServer, { auth: tAuth, store: tStore, timers: { pitchTimeoutMs: 5000, swingTimeoutMs: 5000, enforceTiming: true } });
    await new Promise((r) => tServer.listen(0, '127.0.0.1', r));
    const tPort = tServer.address().port;
    const tLogin = async (uid, nickname) => (await fetch(`http://127.0.0.1:${tPort}/api/auth/dev-login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uid, nickname }),
    })).json();
    try {
      const tu1 = await tLogin('ac_a', '치터테스트A');
      const tu2 = await tLogin('ac_b', '치터테스트B');
      const tc1 = await connectWs(`ws://127.0.0.1:${tPort}/ws?token=${encodeURIComponent(tu1.token)}`);
      const tc2 = await connectWs(`ws://127.0.0.1:${tPort}/ws?token=${encodeURIComponent(tu2.token)}`);
      await tc1.next((m) => m.type === 'hello');
      await tc2.next((m) => m.type === 'hello');
      tc1.send({ type: 'room_create' });
      const { code: acCode } = await tc1.next((m) => m.type === 'room_created');
      tc2.send({ type: 'room_join', code: acCode });
      await readyBothToMatch(tc1, tc2, { firstBat: 'host' });
      tc2.send({ type: 'pvp_pitch', x: 0, y: 0, hold: 0.33 });
      await Promise.all([tc1.next((m) => m.type === 'pitch_thrown'), tc2.next((m) => m.type === 'pitch_thrown')]);
      // Immediately send off=0 with forged auto:true -> server must strip auto and enforceTiming!
      tc1.send({ type: 'pvp_swing', swing: { off: 0, x: 0, y: 0 }, auto: true });
      const acRes = await tc1.next((m) => m.type === 'pitch_result');
      assert.notEqual(acRes.event.swing.off, 0);
      assert.equal(acRes.auto, false);
      await tc1.close();
      await tc2.close();
    } finally {
      tWs.close();
      tServer.closeAllConnections?.();
      await new Promise((r) => tServer.close(r));
    }

    // 5. Score a run then forfeit mid-inning -> final score preserves the run without double-counting
    if (rejoin.state.phase === 'batter_swing') {
      c1Re.send({ type: 'pvp_swing', swing: { off: 0, x: 0, y: 0 } });
      await Promise.all([
        c1Re.next((m) => m.type === 'pitch_result'),
        c2.next((m) => m.type === 'pitch_result'),
      ]);
    } else {
      c2.send({ type: 'pvp_pitch', x: 0, y: 0, hold: 0.33 });
      await Promise.all([
        c1Re.next((m) => m.type === 'pitch_thrown'),
        c2.next((m) => m.type === 'pitch_thrown'),
      ]);
      c1Re.send({ type: 'pvp_swing', swing: { off: 0, x: 0, y: 0 } });
      await Promise.all([
        c1Re.next((m) => m.type === 'pitch_result'),
        c2.next((m) => m.type === 'pitch_result'),
      ]);
    }
    c2.send({ type: 'pvp_forfeit' });
    const endMsg = await c1Re.next((m) => m.type === 'match_end');
    assert.deepEqual(endMsg.state.scores, [1, 0]);

    await c1Re.close();
    await c2.close();
  } finally {
    wsSrv.close();
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
});
