import test from 'node:test';
import assert from 'node:assert/strict';
import * as bot from '../js/bot.js';
import { createPvpMatch, liveScores, pvpSnapshot, submitPvpPitch, submitPvpSwing } from '../js/pvp.js';
import { claimDailyMission, emptyRecords, unlockedTitles } from '../js/records.js';
import { START_MMR, seasonKey, tierFor, updateElo } from '../js/rank.js';
import { HOMER, meet, pitch, stand } from '../js/rules.js';
import { SPOTS } from '../js/field.js';
import { SKILLS, batHomerScale, batSizeScale, isTakeConsumable, pitchCostScale, pitchGreenScale, pitchHealAmount, throwWithSkill, viewPitchWithSkill } from '../js/skills.js';

test('Phase 2 skills: steel widens green & saves stamina, magic bends late, hawk reveals early, longbat widens bat', () => {
  assert.ok(pitchGreenScale('steel') > 1);
  assert.equal(pitchCostScale('steel'), 0);
  assert.ok(batSizeScale('longbat') > 1);

  // Steel allows a slightly wider hold to stay a strike
  const edgeHold = bot.MARKS[0] + bot.green(1) + 0.015;
  const normal = bot.thrownAt({ x: 1, y: 1 }, edgeHold, 1);
  const steel = throwWithSkill({ x: 1, y: 1 }, edgeHold, 1, 'steel');
  assert.equal(!!normal.missed, true);
  assert.equal(!!steel.missed, false);

  // Magic delays reveal & speeds up slightly
  const magic = throwWithSkill({ x: 1, y: -1 }, bot.MARKS[1], 1, 'magic');
  assert.equal(magic.magic, true);
  assert.ok(magic.turns > bot.TURNS);

  // Hawk reveals immediately and slows more
  const seen = viewPitchWithSkill({ x: 0, y: 0, kind: 'curve', shows: 0.4, slow: 0.44 }, 'hawk');
  assert.equal(seen.shows, 0);
  assert.ok(seen.slow < 0.44);

  // Longbat turns a near-miss edge swing into contact
  const nearMiss = meet(0, { x: 0, y: 1.08 }, { x: 0, y: 0 }, HOMER, 1);
  const withLong = meet(0, { x: 0, y: 1.08 }, { x: 0, y: 0 }, HOMER, batSizeScale('longbat'));
  assert.equal(nearMiss.type, 'miss');
  assert.notEqual(withLong.type, 'miss');
});

test('Phase 3 PvP state machine: 3-inning match, fair skills, walk-off & extra-inning runner on 2nd', () => {
  const m = createPvpMatch({
    matchId: 'm1',
    mode: 'ranked',
    innings: 3,
    players: [
      { uid: 'p0', nickname: 'Alice', mmr: 1000, loadout: { bat: 'longbat', pitch: 'steel' } },
      { uid: 'p1', nickname: 'Bob', mmr: 1000, loadout: { bat: 'hawk', pitch: 'magic' } },
    ],
    salt: 42,
  });

  // Top 1: p1 pitches with 'magic' skill, p0 bats with 'longbat' skill
  const pRes = submitPvpPitch(m, 'p1', { x: 0, y: 0, hold: bot.MARKS[0], useSkill: true });
  assert.equal(pRes.ok, true);
  assert.equal(pRes.pitcherSkill, 'magic');
  assert.equal(m.skillsLeft[1].pitch, 0);

  const sRes = submitPvpSwing(m, 'p0', { swing: { off: 0, x: 0, y: 0 }, useSkill: true });
  assert.equal(sRes.ok, true);
  assert.equal(sRes.event.batterSkill, 'longbat');
  assert.equal(m.skillsLeft[0].bat, 0);
  assert.equal(sRes.event.ball.type, 'homer');
  assert.equal(sRes.event.runsDelta, 1);
  assert.deepEqual(liveScores(m), [1, 0]);

  // Prototype-key bypass ('toString') must be ignored in submitPvpPitch (no NaN travel/stamina)
  const protoMatch = createPvpMatch({
    matchId: 'm3',
    players: [{ uid: 'p0', nickname: 'A' }, { uid: 'p1', nickname: 'B' }],
    salt: 9,
  });
  const protoPitch = submitPvpPitch(protoMatch, 'p1', { x: 0, y: 0, hold: 0.5, kind: 'toString' });
  assert.equal(protoPitch.ok, true);
  assert.ok(Number.isFinite(protoPitch.thrown.travel));
  assert.notEqual(protoPitch.thrown.kind, 'toString');

  // Walk-off win in bottom of 3rd must not double-count half.runs in pvpSnapshot
  const w = createPvpMatch({
    matchId: 'm2',
    innings: 3,
    players: [
      { uid: 'p0', nickname: 'Alice' },
      { uid: 'p1', nickname: 'Bob' },
    ],
    salt: 7,
  });
  w.inning = 3;
  w.top = false;
  w.scores = [2, 2];
  submitPvpPitch(w, 'p0', { x: 0, y: 0, hold: bot.MARKS[0] });
  submitPvpSwing(w, 'p1', { swing: { off: 0, x: 0, y: 0 } });
  assert.equal(w.phase, 'finished');
  assert.equal(w.winnerIndex, 1);
  assert.deepEqual(pvpSnapshot(w, 'p1').scores, [2, 3]);
});

test('Phase 4 rank & ELO: tiers, seasonKey, and rating updates', () => {
  assert.equal(tierFor(850).id, 'bronze');
  assert.equal(tierFor(START_MMR).id, 'silver');
  assert.equal(tierFor(1150).id, 'gold');
  assert.equal(tierFor(1350).id, 'platinum');
  assert.equal(tierFor(1550).id, 'diamond');
  assert.equal(tierFor(1800).id, 'master');
  assert.match(seasonKey(new Date('2026-12-29T00:00:00Z')), /^2026-S4$/);

  const upd = updateElo(1000, 1000, 0, 0);
  assert.equal(upd.gain, 20);
  assert.equal(upd.winner, 1020);
  assert.equal(upd.loser, 980);
});

test('New pitch types, power velocity, reliever/fireball/clutch skills, daily missions & titles', () => {
  // Power velocity: longer hold -> faster km/h & higher stamina costScale
  const soft = bot.thrownPower({ x: 0, y: 0 }, 'twoSeam', 0.3, 1, () => 0.99);
  const hard = bot.thrownPower({ x: 0, y: 0 }, 'twoSeam', 1.0, 1, () => 0.99);
  assert.ok(hard.kmh > soft.kmh);
  assert.ok(hard.costScale > soft.costScale);
  assert.equal(bot.ALL_KINDS.knuckle.kmh[0], 97);

  // Forkball always drops downward (never floats upward) and all 8 pitches have color/arrow
  const forkHigh = bot.thrownPower({ x: 0, y: 1 }, 'fork', 0.8, 1, () => 0.99);
  assert.equal(forkHigh.y, 0);
  assert.ok(!forkHigh.ball);
  const forkLow = bot.thrownPower({ x: 0, y: -1 }, 'fork', 0.8, 1, () => 0.99);
  assert.equal(forkLow.at.y, -2);
  assert.equal(forkLow.ball, true);
  for (const k of Object.keys(bot.ALL_KINDS)) {
    assert.ok(bot.ALL_KINDS[k].color && bot.ALL_KINDS[k].arrow);
  }

  // Fireball, Reliever, Clutch
  const fb = throwWithSkill({ x: 0, y: 0 }, 0.5, 0.5, 'fireball');
  assert.equal(fb.kmh, 165);
  assert.equal(pitchHealAmount('reliever'), 1.0);
  assert.ok(batHomerScale('clutch', { outs: 2, bases: [false, false, false] }) > 1.5);

  // bot.guess() must never return undefined y after throwing twoSeam / cutter / knuckle
  const rng = (() => { let s = 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  const pastSpecial = ['twoSeam', 'cutter', 'knuckle'].map((k) => ({ x: 0, y: 0, kind: k }));
  for (let i = 0; i < 40; i++) {
    const g = bot.guess({ contact: 3, power: 3 }, 1, pastSpecial, rng);
    assert.ok([-1, 0, 1].includes(g.x) && [-1, 0, 1].includes(g.y), `invalid guess coords: ${JSON.stringify(g)}`);
  }

  // Daily mission claim & titles
  const rec = { ...emptyRecords(), homers: 6, strikeouts: 18, daily: { ...emptyRecords().daily, games: 2 } };
  const claimed = claimDailyMission(rec, 'play2');
  assert.equal(claimed.ok, true);
  assert.equal(claimed.next.points, 40);
  const titles = unlockedTitles(rec);
  assert.ok(titles.includes('slugger') && titles.includes('drk'));
});

test('Speedster skill (4:4 roster), take-conservation, magic fast/change break, and PvP timing/loadout guards', () => {
  // 4 batter + 4 pitcher = 8 skills
  const batSkills = Object.values(SKILLS).filter((s) => s.role === 'bat');
  const pitchSkills = Object.values(SKILLS).filter((s) => s.role === 'pitch');
  assert.equal(batSkills.length, 4);
  assert.equal(pitchSkills.length, 4);
  assert.equal(isTakeConsumable('hawk'), true);
  assert.equal(isTakeConsumable('speed'), false);
  assert.equal(isTakeConsumable('longbat'), false);
  assert.equal(isTakeConsumable('clutch'), false);

  // Magic on fastball still produces visible break in bot.seems()
  const magicFast = throwWithSkill({ x: 0, y: 0 }, bot.MARKS[0], 1, 'magic');
  const startPos = bot.seems(magicFast);
  assert.notEqual(startPos.x, magicFast.x);

  // Gauge-mode forkball drops downward
  const forkLow = bot.thrownAt({ x: 0, y: -1 }, bot.MARKS[2], 1);
  assert.equal(forkLow.ball, true);
  assert.equal(forkLow.at.y, -2);
  const forkHigh = bot.thrownAt({ x: 0, y: 1 }, bot.MARKS[2], 1);
  assert.ok(forkHigh.y <= 1);

  // Speedster upgrades a single hit to a double (or groundout to infield 1B)
  const spots = stand(SPOTS, 1, 1);
  const baseRes = pitch({ outs: 0, bases: [false, false, false], runs: 0, strikes: 0, balls: 0, batter: 1, book: [] }, { off: -0.055, x: 0, y: 0 }, { x: 0, y: 0, kind: 'fast', travel: 0.6 }, spots, { homer: HOMER, glove: 1 });
  const spdRes = pitch({ outs: 0, bases: [false, false, false], runs: 0, strikes: 0, balls: 0, batter: 1, book: [] }, { off: -0.055, x: 0, y: 0 }, { x: 0, y: 0, kind: 'fast', travel: 0.6 }, spots, { homer: HOMER, glove: 1, speedBoost: true });
  assert.ok(['1B', '2B', '3B'].includes(spdRes.short));
  if (baseRes.short === '1B') assert.equal(spdRes.short, '2B');
  else if (!['1B', '2B', '3B', 'HR'].includes(baseRes.short)) assert.equal(spdRes.short, '1B');

  // Taking a ball with speed/longbat/clutch does NOT consume the batter skill in PvP
  const m = createPvpMatch({
    matchId: 'm_take',
    mode: 'ranked',
    players: [
      { uid: 'p0', nickname: 'A', loadout: { bat: 'speed', pitch: 'bad_skill' } },
      { uid: 'p1', nickname: 'B', loadout: { bat: 'fireball', pitch: 'reliever' } },
    ],
  });
  assert.equal(m.players[0].loadout.pitch, 'steel'); // role/existence validation
  assert.equal(m.players[1].loadout.bat, 'hawk');
  submitPvpPitch(m, 'p1', { x: 0, y: 0, hold: bot.MARKS[0] });
  const takeRes = submitPvpSwing(m, 'p0', { swing: null, useSkill: true });
  assert.equal(takeRes.event.batterSkill, null);
  assert.equal(m.skillsLeft[0].bat, 1);

  // enforceTiming rejects delayed { off: 0 } after maxContactMs
  submitPvpPitch(m, 'p1', { x: 0, y: 0, hold: bot.MARKS[0] });
  m.pendingPitch.sentAt = performance.now() - 4000;
  const lateCheat = submitPvpSwing(m, 'p0', { swing: { off: 0, x: 0, y: 0 }, enforceTiming: true });
  assert.notEqual(lateCheat.event.swing.off, 0);
});
