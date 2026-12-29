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
      next: (predicate = () => true, label = 'msg', timeoutMs = 2000) => new Promise((res, rej) => {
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

test('Phase 3 & 4 WebSocket PvP: friendly room, ranked matchmaking, pitch/swing sync, forfeit ELO & season leaderboard', async () => {
  const auth = await createAuth({ mode: 'dev', secret: 'pvp-test-secret' });
  const store = await createStore({ mode: 'memory' });
  const server = http.createServer(createApp({ auth, store }));
  const wsSrv = attachPvpWs(server, { auth, store, timers: { pitchTimeoutMs: 5000, swingTimeoutMs: 5000, graceMs: 500 } });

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

    const c1 = await connectWs(`${baseWs}?token=${encodeURIComponent(u1.token)}`);
    const c2 = await connectWs(`${baseWs}?token=${encodeURIComponent(u2.token)}`);
    await c1.next((m) => m.type === 'hello');
    await c2.next((m) => m.type === 'hello');

    // 1. Friendly Room create & join
    c1.send({ type: 'room_create' });
    const created = await c1.next((m) => m.type === 'room_created');
    assert.equal(created.code.length, 6);

    c2.send({ type: 'room_join', code: created.code });
    const [s1, s2] = await Promise.all([
      c1.next((m) => m.type === 'match_start'),
      c2.next((m) => m.type === 'match_start'),
    ]);
    assert.equal(s1.state.mode, 'friendly');
    assert.equal(s1.state.innings, 3);

    // Pitcher (index 1 = Bob) throws, Batter (index 0 = Alice) swings for HR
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

    // 2. Ranked Matchmaking Queue -> match -> forfeit -> ELO & Season Leaderboard update
    c1.send({ type: 'queue_join' });
    c2.send({ type: 'queue_join' });
    const [rStart1, rStart2] = await Promise.all([
      c1.next((m) => m.type === 'match_start'),
      c2.next((m) => m.type === 'match_start'),
    ]);
    assert.equal(rStart1.state.mode, 'ranked');
    assert.equal(rStart2.state.mode, 'ranked');

    // Bob forfeits ranked match -> Alice wins +20 MMR
    c2.send({ type: 'pvp_forfeit' });
    const rEnd = await c1.next((m) => m.type === 'match_end');
    assert.ok(rEnd.elo);
    assert.equal(rEnd.elo.winnerUid, 'pvp_alice');
    assert.ok(rEnd.elo.winnerMmr > 1000);
    assert.ok(rEnd.elo.loserMmr < 1000);

    // Verify Season Ranked Leaderboard API & Match History API
    const lbRes = await fetch(`${baseHttp}/api/leaderboard?mode=ranked&period=season`);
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
