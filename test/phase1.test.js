import test from 'node:test';
import assert from 'node:assert/strict';
import * as bot from '../js/bot.js';
import { SPOTS } from '../js/field.js';
import { next as turn, start, tire, walkOff } from '../js/match.js';
import { applyGame, battingAvg, emptyRecords, mergeRecords, sanitizeRecords } from '../js/records.js';
import { RULES_VERSION, verifyChallenge } from '../js/replay.js';
import { createRng, normalizeSeed } from '../js/rng.js';
import { pitch, place, stand } from '../js/rules.js';
import { TEAMS } from '../js/teams.js';

test('createRng produces identical deterministic sequences for the same seed', () => {
  const a = createRng(123456);
  const b = createRng(123456);
  const c = createRng(654321);
  const seqA = Array.from({ length: 20 }, () => a());
  const seqB = Array.from({ length: 20 }, () => b());
  const seqC = Array.from({ length: 20 }, () => c());
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  assert.ok(seqA.every((v) => v >= 0 && v < 1));
  assert.equal(normalizeSeed('abc'), normalizeSeed('abc'));
});

test('records: applyGame tallies stats, points, first-beat bonus, and mergeRecords preserves maxes', () => {
  let g = start('match', TEAMS[0]);
  g = { ...g, top: false, them: 1, me: 0, books: [['K', 'F8', '6-3']], half: { ...g.half, runs: 2, book: ['1B', 'HR'] }, end: 'win' };
  const { next: r1, summary: s1 } = applyGame(emptyRecords(), g, { now: 1000 });
  assert.equal(r1.games, 1);
  assert.equal(r1.wins, 1);
  assert.equal(r1.hits, 2);
  assert.equal(r1.homers, 1);
  assert.equal(r1.strikeouts, 1);
  assert.equal(r1.atBats, 2);
  assert.equal(battingAvg(r1), '1.000');
  assert.deepEqual(r1.beaten, [TEAMS[0].id]);
  // First beat = strength * 10 * 2 + HR(3) + K(1)
  assert.equal(s1.earned, TEAMS[0].strength * 20 + 4);

  // Second win against same team does not get 2x firstBeat bonus
  const { summary: s2 } = applyGame(r1, g, { now: 2000 });
  assert.equal(s2.earned, TEAMS[0].strength * 10 + 4);

  // Merge local and remote records without losing progress
  const remote = sanitizeRecords({ games: 5, wins: 3, batBest: 11, pitchBest: 15, pitchBestCount: 42, points: 300, beaten: [TEAMS[1].id] });
  const merged = mergeRecords(r1, remote);
  assert.equal(merged.games, 5);
  assert.equal(merged.batBest, 11);
  assert.equal(merged.pitchBest, 15);
  assert.equal(merged.pitchBestCount, 42);
  assert.equal(merged.points, 300);
  assert.deepEqual(merged.beaten.sort(), [TEAMS[0].id, TEAMS[1].id].sort());
});

test('verifyChallenge deterministically replays bat challenge and detects robotic timing', () => {
  const seed = 987654321;
  const rand = createRng(seed);
  const HOME = structuredClone(SPOTS);
  let g = start('bat');
  const salt = rand() * 1000;
  const inputs = [];

  // Play a realistic bat challenge with human-like slight jitter
  let idx = 0, lastBatPitch = null;
  while (!g.end) {
    const spots = stand(HOME, g.half.batter, salt + g.inning * 40);
    const thrown = bot.quicker(g.half.batter, g.half, rand, lastBatPitch);
    lastBatPitch = thrown;
    const p = place(thrown);
    const swung = thrown.ball ? null : { off: ((idx % 7) - 3) * 0.015, x: p.x, y: p.y };
    inputs.push(swung);
    const r = pitch(g.half, swung, thrown, spots, {});
    g = tire(walkOff({ ...g, half: r.half }), (bot.ALL_KINDS[thrown.kind] ?? bot.KINDS.fast).cost);
    g = turn(g);
    idx++;
  }

  const res = verifyChallenge({ mode: 'bat', seed, inputs });
  assert.equal(res.ok, true);
  assert.equal(res.rulesVersion, RULES_VERSION);
  assert.equal(res.end, 'over');
  assert.equal(res.score, g.half.runs);
  assert.equal(res.pitches, inputs.length);
  assert.equal(res.flagged, false);

  // Reject incomplete games
  assert.equal(verifyChallenge({ mode: 'bat', seed, inputs: inputs.slice(0, -1) }).ok, false);
  // Reject invalid swing coords
  assert.equal(verifyChallenge({ mode: 'bat', seed, inputs: [{ off: 0, x: 99, y: 0 }] }).ok, false);
});

test('verifyChallenge deterministically replays pitch challenge', () => {
  const seed = 424242;
  const rand = createRng(seed);
  const HOME = structuredClone(SPOTS);
  let g = start('pitch');
  const salt = rand() * 1000;
  const past = [];
  const inputs = [];

  let i = 0;
  while (!g.end) {
    const spots = stand(HOME, g.half.batter, salt + g.inning * 40);
    const k = g.seen + g.half.batter - 1;
    const who = bot.lineup(k);
    const want = { ...bot.guess(who, g.half.strikes, past, rand), who };
    const x = want.x > 0 ? -1 : 1;
    const y = want.y > 0 ? -1 : 1;
    const hold = bot.MARKS[i % 3] + ((i % 5) - 2) * 0.012;
    inputs.push({ x, y, hold });
    const thrown = bot.thrownAt({ x, y }, hold, g.left.me);
    const swung = bot.swing(want.who, thrown, want, g.half.strikes, past, rand);
    const strikesBefore = g.half.strikes;
    const r = pitch(g.half, swung, thrown, spots, { homer: thrown.slip ? 0.02 : bot.room(want.who) });
    g = tire(walkOff({ ...g, half: r.half }), (bot.ALL_KINDS[thrown.kind] ?? bot.KINDS.fast).cost);
    past.push(bot.remember(thrown, want, strikesBefore));
    g = turn(g);
    i++;
  }

  const res = verifyChallenge({ mode: 'pitch', seed, inputs });
  assert.equal(res.ok, true);
  assert.ok(['over', 'perfect'].includes(res.end));
  assert.equal(res.pitches, inputs.length);
  assert.equal(res.flagged, false);
});
