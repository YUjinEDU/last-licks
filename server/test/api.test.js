import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as bot from '../../js/bot.js';
import { SPOTS } from '../../js/field.js';
import { next as turn, start, tire, walkOff } from '../../js/match.js';
import { createRng } from '../../js/rng.js';
import { pitch, place, stand } from '../../js/rules.js';
import { createApp } from '../src/app.js';
import { createAuth } from '../src/auth.js';
import { createStore } from '../src/store.js';

async function startTestServer() {
  const auth = await createAuth({ mode: 'dev', secret: 'test-secret' });
  const store = await createStore({ mode: 'memory' });
  const server = http.createServer(createApp({ auth, store }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function req(base, path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

function simulateBatInputs(seed, { robotic = false } = {}) {
  const rand = createRng(seed);
  const HOME = structuredClone(SPOTS);
  let g = start('bat');
  const salt = rand() * 1000;
  const inputs = [];
  let idx = 0, lastBatPitch = null;
  while (!g.end) {
    const spots = stand(HOME, g.half.batter, salt + g.inning * 40);
    const thrown = bot.quicker(g.half.batter, g.half, rand, lastBatPitch);
    lastBatPitch = thrown;
    const p = place(thrown);
    const off = robotic ? 0.0 : ((idx % 7) - 3) * 0.014;
    const swung = thrown.ball ? null : { off, x: p.x, y: p.y };
    inputs.push(swung);
    const r = pitch(g.half, swung, thrown, spots, {});
    g = tire(walkOff({ ...g, half: r.half }), (bot.ALL_KINDS[thrown.kind] ?? bot.KINDS.fast).cost);
    g = turn(g);
    idx++;
  }
  return { inputs, score: g.half.runs };
}

test('full Phase 1 API flow: health, auth, profile, records sync, challenge replay, leaderboard, delete', async () => {
  const srv = await startTestServer();
  try {
    // 1. Health
    const h = await req(srv.base, '/api/health');
    assert.equal(h.status, 200);
    assert.equal(h.data.ok, true);
    assert.equal(h.data.authMode, 'dev');

    // 2. Unauthorized check
    const unauth = await req(srv.base, '/api/me');
    assert.equal(unauth.status, 401);

    // 3. Dev login (simulating Google user)
    const login = await req(srv.base, '/api/auth/dev-login', {
      method: 'POST',
      body: { uid: 'u_alice', nickname: '슬러거앨리스', isGuest: false },
    });
    assert.equal(login.status, 200);
    const token = login.data.token;
    assert.equal(login.data.user.nickname, '슬러거앨리스');

    // 4. Nickname filter rejects profanity / short names
    const badNick = await req(srv.base, '/api/me', { method: 'PATCH', token, body: { nickname: 'a' } });
    assert.equal(badNick.status, 400);
    const profanity = await req(srv.base, '/api/me', { method: 'PATCH', token, body: { nickname: '운영자123' } });
    assert.equal(profanity.status, 400);

    // 5. Sync local records
    const synced = await req(srv.base, '/api/records/sync', {
      method: 'POST',
      token,
      body: { records: { games: 3, wins: 2, points: 120, beaten: ['seoul-red', 'gwangju'] } },
    });
    assert.equal(synced.status, 200);
    assert.equal(synced.data.user.records.points, 120);
    assert.deepEqual(synced.data.user.records.beaten.sort(), ['gwangju', 'seoul-red']);

    // 5b. Server-authoritative records sync: blocks ranked MMR forgery & deducts shop unlock cost properly
    const forged = await req(srv.base, '/api/records/sync', {
      method: 'POST',
      token,
      body: {
        records: {
          points: 0,
          unlockedSkills: ['hawk', 'steel', 'longbat'], // costs 120P, user has 120P
          ranked: { mmr: 4999, wins: 99, losses: 0 },
        },
      },
    });
    assert.equal(forged.status, 200);
    assert.equal(forged.data.user.records.ranked.mmr, 1000); // MMR tamper rejected
    assert.equal(forged.data.user.records.ranked.wins, 0);
    assert.equal(forged.data.user.records.points, 0); // 120P legitimately deducted for longbat (not refunded!)
    assert.ok(forged.data.user.records.unlockedSkills.includes('longbat'));

    // Unaffordable unlock (fireball = 160P when user has 0P and 0 new games) is rejected
    const unaffordable = await req(srv.base, '/api/records/sync', {
      method: 'POST',
      token,
      body: { records: { points: 0, unlockedSkills: ['hawk', 'steel', 'longbat', 'fireball'] } },
    });
    assert.equal(unaffordable.status, 200);
    assert.equal(unaffordable.data.user.records.unlockedSkills.includes('fireball'), false);

    // Invalid sessionId format returns 400 instead of 500
    const badSess = await req(srv.base, '/api/challenge/submit', {
      method: 'POST',
      token,
      body: { sessionId: 'a/b', inputs: [] },
    });
    assert.equal(badSess.status, 400);

    // Invalid leaderboard period (Firestore path injection) returns 400
    const badPeriod = await req(srv.base, '/api/leaderboard?mode=bat&period=a/b');
    assert.equal(badPeriod.status, 400);

    // Non-integer limit is floored safely (no Firestore float error)
    const floatLimit = await req(srv.base, '/api/leaderboard?mode=bat&period=week&limit=1.5');
    assert.equal(floatLimit.status, 200);

    // Malformed profile UID encoding returns 400 instead of 500
    const badProf = await req(srv.base, '/api/profile/%ZZ');
    assert.equal(badProf.status, 400);

    // Non-object JSON body returns 400 instead of 500
    const nullBody = await req(srv.base, '/api/me', { method: 'PATCH', token, body: null });
    assert.equal(nullBody.status, 400);

    // Zero-width Unicode bypass in nickname filter returns 400
    const zwNick = await req(srv.base, '/api/me', { method: 'PATCH', token, body: { nickname: 'a\u200Bdmin' } });
    assert.equal(zwNick.status, 400);

    // 6. Challenge start -> deterministic replay submit -> leaderboard
    const started = await req(srv.base, '/api/challenge/start', {
      method: 'POST',
      token,
      body: { mode: 'bat' },
    });
    assert.equal(started.status, 200);
    assert.ok(started.data.sessionId && started.data.seed);

    const { inputs, score } = simulateBatInputs(started.data.seed);
    const submitted = await req(srv.base, '/api/challenge/submit', {
      method: 'POST',
      token,
      body: { sessionId: started.data.sessionId, inputs },
    });
    assert.equal(submitted.status, 200);
    assert.equal(submitted.data.ok, true);
    assert.equal(submitted.data.score, score);
    assert.equal(submitted.data.ranked, true);
    assert.equal(submitted.data.flagged, false);

    // Replay protection: re-submitting same sessionId fails
    const replay = await req(srv.base, '/api/challenge/submit', {
      method: 'POST',
      token,
      body: { sessionId: started.data.sessionId, inputs },
    });
    assert.equal(replay.status, 404);

    // Leaderboard contains Alice
    const board = await req(srv.base, '/api/leaderboard?mode=bat&period=week');
    assert.equal(board.status, 200);
    assert.equal(board.data.entries.length, 1);
    assert.equal(board.data.entries[0].nickname, '슬러거앨리스');
    assert.equal(board.data.entries[0].score, score);

    // 7. Guest user cannot post to leaderboard even with valid replay
    const guestLogin = await req(srv.base, '/api/auth/dev-login', {
      method: 'POST',
      body: { uid: 'u_guest', isGuest: true },
    });
    const gStart = await req(srv.base, '/api/challenge/start', {
      method: 'POST',
      token: guestLogin.data.token,
      body: { mode: 'bat' },
    });
    const gSim = simulateBatInputs(gStart.data.seed);
    const gSub = await req(srv.base, '/api/challenge/submit', {
      method: 'POST',
      token: guestLogin.data.token,
      body: { sessionId: gStart.data.sessionId, inputs: gSim.inputs },
    });
    assert.equal(gSub.status, 200);
    assert.equal(gSub.data.ranked, false);

    // 8. Delete account removes user and leaderboard entries
    const del = await req(srv.base, '/api/me', { method: 'DELETE', token });
    assert.equal(del.status, 200);
    const boardAfter = await req(srv.base, '/api/leaderboard?mode=bat&period=week');
    assert.equal(boardAfter.data.entries.length, 0);
  } finally {
    await srv.close();
  }
});
