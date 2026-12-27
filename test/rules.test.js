import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMERAS, SPOTS } from '../js/field.js';
import { direct } from '../js/direct.js';
import { fresh } from '../js/match.js';
import { IN_A_ROW, RUNS, atLeast, sum } from '../js/real.js';
import { GOOD, MARKS, seems, thrownAt } from '../js/bot.js';
import { meet, pitch, stand } from '../js/rules.js';
import { Scene } from '../js/scene.js';
import { W } from '../js/words.js';

const BASES = Array.from({ length: 8 }, (_, i) => [1, 2, 4].map((b) => !!(i & b)));
const on = (bases) => bases.filter(Boolean).length;

const CELLS = [[-1, 1], [1, 1], [-1, -1], [1, -1], [0, 0]].map(([x, y]) => ({ x, y })), MIDDLE = CELLS[4], swing = (off, cell) => ({ off, ...cell });

test('every swing at every cell, with every set of runners: the play can be read, nobody gets lost, and it can be acted out', () => {
  const seen = new Set();
  for (const bases of BASES) for (const outs of [0, 1, 2]) for (const thrown of CELLS) for (const bat of CELLS) for (let off = -.14; off <= .14; off += .004) {
    const before = { ...fresh(bases), outs }, { half, play, short, ball } = pitch(before, swing(off, bat), thrown, SPOTS);
    if (!play) { assert.ok(['miss', 'foul'].includes(ball.type)); assert.equal(half.strikes, 1); continue; }
    const where = `${short} ${JSON.stringify({ before, thrown, bat, off })}`; seen.add(short.replace(/\d-.*-\d/, 'DP').replace(/^([FLP]|\d-)\d?/, '$1'));
    assert.ok(half.outs <= 3, where);
    assert.equal(1 + on(bases), on(half.bases) + half.runs + half.outs - outs, where);   // the batter and the runners: on base, home, or out
    if (half.outs === 3) assert.equal(half.runs, 0, where);
    if (Math.round(off * 1000) % 20 === 0 && bat.x === thrown.x) { const s = direct(play, 'wide'); assert.ok(s.end < 12 && s.frame(s.end).every((x) => !/NaN/.test(x.d)), where); }
  }
  for (const k of ['HR', '1B', '2B', '3B', 'DP', 'F', 'L', 'P']) assert.ok([...seen].some((x) => x.startsWith(k)), k + ' never happens: ' + [...seen]);
});

test('the right cell can be a home run, the middle and a wrong cell never, the opposite cell is a miss', () => {
  const best = (bat, thrown) => { const kinds = new Set(); for (let off = -.1; off <= .1; off += .001) kinds.add(meet(off, bat, thrown).type); return kinds; };
  for (const thrown of CELLS.slice(0, 4)) for (const bat of CELLS) {
    const kinds = best(bat, thrown), same = bat.x === thrown.x && bat.y === thrown.y, opposite = bat.x === -thrown.x && bat.y === -thrown.y;
    assert.equal(kinds.has('homer'), same, JSON.stringify({ bat, thrown })); assert.equal([...kinds].join() === 'miss', opposite && !!bat.x);
  }
  assert.ok(best(MIDDLE, MIDDLE).has('homer'));                              // a pitch in the middle is a gift
});

test('three strikes are out, a foul is never the third', () => {
  let h = fresh(); for (let i = 0; i < 5; i++) h = pitch(h, swing(.095, CELLS[1]), CELLS[1], SPOTS).half;
  assert.deepEqual([h.strikes, h.outs], [2, 0]); h = pitch(h, null, MIDDLE, SPOTS).half; assert.deepEqual([h.strikes, h.outs, h.book], [0, 1, ['K']]);
});

test('better gloves catch more, and the fielders stand where they should for the first two batters', () => {
  const outs = (glove) => { let n = 0; for (let off = -.09; off < .09; off += .001) for (let b = 1; b < 30; b++) n += pitch(fresh(), swing(off, MIDDLE), MIDDLE, stand(SPOTS, b, 5), { glove }).half.outs; return n; };
  assert.ok(outs(.92) < outs(1) && outs(1) < outs(1.08)); assert.deepEqual(stand(SPOTS, 2, 9), Object.fromEntries(Object.entries(SPOTS)));
});

test('the gauge: at its two marks the ball goes where it was sent, between them and at the end it slips to the middle', () => {
  const [fast, slow] = MARKS.map((h) => thrownAt(CELLS[2], h)); assert.deepEqual([fast.x, fast.y, fast.breaks, slow.x, slow.y, slow.breaks], [-1, -1, false, -1, -1, true]); assert.ok(slow.travel > fast.travel);
  for (const h of [0, (MARKS[0] + MARKS[1]) / 2, 1]) assert.deepEqual([!!thrownAt(CELLS[2], h).slip, thrownAt(CELLS[2], h).x], [true, 0], h);
  assert.deepEqual([MARKS[0] - GOOD - .01, MARKS[0] - GOOD + .01, MARKS[1] + GOOD - .01, MARKS[1] + GOOD + .01].map((h) => thrownAt(CELLS[2], h).slip), ['early', undefined, undefined, 'late'], 'the green on the gauge is what counts');
});

test('a breaking ball comes from the next cell and ends in its own', () => {
  assert.deepEqual(seems({ x: 1, y: -1, breaks: true }), { x: 1, y: 1 }); assert.deepEqual(seems({ x: 1, y: 1, breaks: true }), { x: -1, y: 1 }); assert.deepEqual(seems({ x: 1, y: -1 }), { x: 1, y: -1 });
  const s = new Scene('wide'), at = (bend, u) => { s.ball.length = 1; s.fly(0, 1, [0, 2], { bend, trail: false }); return s.ballAt(u).xy; };
  for (const u of [0, .999999]) assert.deepEqual(at([0, 50], u).map(Math.round), at(undefined, u).map(Math.round)); assert.ok(at([0, 50], .6)[1] < at(undefined, .6)[1] - 20);
});

test('the words say what happened', () => {
  const curve = { x: 1, y: -1, breaks: true };
  assert.match(W.why(curve, { off: 0, x: 1, y: 1 }), /커브.*아래/); assert.match(W.why(curve, { off: .05, x: 1, y: -1 }), /커브.*늦었/); assert.match(W.why({ x: -1, y: 1, breaks: true }, { off: 0, x: 1, y: 1 }), /슬라이더.*왼쪽/); assert.match(W.why({ x: 1, y: 1 }, null, true), /직구.*꼼짝/);
});

test('the bat goes round from the catcher over the plate to the pitcher, and never back', () => {
  const play = pitch(fresh(), swing(0, MIDDLE), MIDDLE, SPOTS).play, s = direct(play, 'wide'), b = s.bats[0], side = (t) => { const { hand, tip } = s.batAt(b, t); return [tip[0] - hand[0], hand[1] - tip[1]]; };
  assert.equal(CAMERAS.wide, s.cam); const at = [.09, .14, .2].map((u) => side(b.swing + u));
  assert.ok(at[0][1] < 0, 'still on the catcher\'s side'); assert.ok(at[1][0] > 0 && Math.abs(at[1][1]) < 1, 'over the plate when it meets the ball'); assert.ok(at[2][1] > 0, 'on the pitcher\'s side afterwards');
  const back = direct(play, 'wide', { to: [-4, 1.6], high: 6, reach: .5, step: -5 }); assert.equal(back.players.B.drawn(back.bats[0].swing + .1).extra.flip, 1, 'he steps back without turning round');
});

test('the real numbers', () => { assert.equal(sum(RUNS), 236770); assert.equal(atLeast(RUNS, 13), 1); assert.equal(sum(IN_A_ROW), 2 * 13214); assert.equal(IN_A_ROW.length, 28); assert.equal(atLeast(IN_A_ROW, 27), 9); });   // nine perfect games: Barker, Browning, Wells, Cone, Braden, Halladay, Humber, Cain, Hernandez
