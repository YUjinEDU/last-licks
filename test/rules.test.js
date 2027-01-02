import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMERAS, SPOTS } from '../js/field.js';
import { direct } from '../js/direct.js';
import { fresh } from '../js/match.js';
import { IN_A_ROW, RUNS, atLeast, sum } from '../js/real.js';
import { CHOICE, FULL, KINDS, MARKS, TURNS, green, seems, thrownAt } from '../js/bot.js';
import { HOMER, PATH, meet, pitch, place, stand, wrong } from '../js/rules.js';
import { Scene } from '../js/scene.js';
import { words } from '../js/words.js';

const BASES = Array.from({ length: 8 }, (_, i) => [1, 2, 4].map((b) => !!(i & b)));
const on = (bases) => bases.filter(Boolean).length;

const CELLS = [1, 0, -1].flatMap((y) => [-1, 0, 1].map((x) => ({ x, y }))), MIDDLE = CELLS[4], LOW = CELLS[8], swing = (off, cell) => ({ off, ...cell });

test('every swing at every cell, with every set of runners: the play can be read, nobody gets lost, and it can be acted out', () => {
  const seen = new Set();
  for (const bases of BASES) for (const outs of [0, 1, 2]) for (const thrown of CELLS) for (const bat of [...CELLS, { x: thrown.x, y: thrown.y + 0.35 }, { x: thrown.x, y: thrown.y - 0.5 }, { x: thrown.x, y: thrown.y - 0.8 }]) for (let off = -.14; off <= .14; off += .007) {
    const before = { ...fresh(bases), outs }, { half, play, short, ball } = pitch(before, swing(off, bat), thrown, SPOTS);
    if (!play) { assert.ok(['miss', 'foul'].includes(ball.type)); assert.equal(half.strikes, 1); continue; }
    const where = `${short} ${JSON.stringify({ before, thrown, bat, off })}`; seen.add(short.replace(/\d-.*-\d/, 'DP').replace(/^([FLP]|\d-)\d?/, '$1'));
    assert.ok(half.outs <= 3, where);
    assert.equal(1 + on(bases), on(half.bases) + half.runs + half.outs - outs, where);   // the batter and the runners: on base, home, or out
    if (half.outs === 3) assert.equal(half.runs, 0, where);
    if (Math.round(off * 1000) % 28 === 0 && bat.x === thrown.x) { const s = direct(play, 'wide'); assert.ok(s.end < 12 && s.frame(s.end).every((x) => !/NaN/.test(x.d)), where); }
  }
  for (const k of ['HR', '1B', '2B', '3B', 'DP', 'F', 'L', 'P']) assert.ok([...seen].some((x) => x.startsWith(k)), k + ' never happens: ' + [...seen]);
});

const kinds = (bat, thrown, homer) => { const all = new Set(); for (let off = -.1; off <= .1; off += .001) all.add(meet(off, bat, thrown, homer).type); return all; };
test('the way of the bat has to touch the ball: right on it can be a home run, a graze or the handle never, past the end is a miss', () => {
  const { half, end, ball } = PATH;
  for (const c of CELLS) {
    const at = (x, y) => kinds({ x: c.x + x, y: c.y + y }, c); assert.ok(at(0, 0).has('homer') && at(.3, -.3).has('homer'), JSON.stringify(c));
    for (const y of [half + .1, -half - .1]) assert.ok(!at(0, y).has('homer') && at(0, y).has(y > 0 ? 'ground' : 'fly') && !at(0, y).has(y > 0 ? 'fly' : 'ground'), 'grazed ' + y);
    for (const [x, y] of [[0, half + ball + .01], [0, -half - ball - .01], [-end - ball - .01, 0]]) assert.deepEqual([...at(x, y)], ['miss']);
    assert.ok(!at(2, 0).has('homer') && !at(2, 0).has('line') && at(2, 0).has('ground'), 'jammed');
  }
});

test('the further off, in time or in place, the weaker, and a swing on the ball is best in the middle of the zone, too', () => {
  const far = (x, y) => { let n = 0; for (let off = -.1; off <= .1; off += .001) n += ['homer', 'line'].includes(meet(off, { x, y }, MIDDLE).type); return n; };
  assert.ok(far(0, 0) >= far(.7, .3) && far(.7, .3) > far(1, 0) && far(0, 0) > far(0, .6)); assert.equal(meet(HOMER - .001, MIDDLE, MIDDLE).type, 'homer'); assert.notEqual(meet(HOMER + .001, MIDDLE, MIDDLE).type, 'homer');
  assert.deepEqual([wrong({ x: 0, y: 1 }, LOW), wrong({ x: 1, y: 0 }, CELLS[0]), wrong(LOW, LOW)], [{ x: 1, y: -1 }, { x: -1, y: 1 }, { x: 0, y: 0 }]);
});

test('three strikes are out, a foul is never the third', () => {
  let h = fresh(); for (let i = 0; i < 5; i++) h = pitch(h, swing(.095, LOW), LOW, SPOTS).half;
  assert.deepEqual([h.strikes, h.outs], [2, 0]); h = pitch(h, null, MIDDLE, SPOTS).half; assert.deepEqual([h.strikes, h.outs, h.book], [0, 1, ['K']]);
});

test('four balls are a walk: only the runners who have to move do, and it can be acted out', () => {
  const low = thrownAt(LOW, MARKS[2]);
  for (const bases of BASES) {
    let h = { ...fresh(bases), strikes: 2 }, r; for (let i = 0; i < 4; i++) { assert.equal(h.balls, i); r = pitch(h, null, low, SPOTS); h = r.half; }
    const [a, b, c] = bases, full = a && b && c; assert.deepEqual([h.bases, h.runs, h.outs, h.balls, h.strikes, h.batter, h.book], [[true, a || b, a && b || c], +full, 0, 0, 0, 2, ['BB']], bases.join());
    const s = direct(r.play, 'wide'); assert.ok(r.walk && s.end < 12 && s.frame(s.end).every((x) => !/NaN/.test(x.d)));
  }
  let h = { ...fresh(), balls: 3 }; assert.equal(pitch(h, null, CELLS[0], SPOTS).half.balls, 3); h = pitch({ ...h, strikes: 2 }, null, CELLS[0], SPOTS).half; assert.deepEqual([h.balls, h.outs], [0, 1]); assert.equal(pitch({ ...fresh(), balls: 3 }, swing(0, CELLS[0]), CELLS[0], SPOTS).half.balls, 0);
});

test('a ball off the zone can be reached, but is never a home run, not even with a bigger room for one', () => {
  for (const c of CELLS) for (const t of [.2, .5, .83]) for (const homer of [.02, undefined]) { const wild = thrownAt(c, t), all = kinds(place(wild), wild, homer); assert.ok(wild.ball && !all.has('homer') && all.has('miss') && all.size > 2, JSON.stringify(wild)); }
});

test('better gloves catch more, and the fielders stand where they should for the first two batters', () => {
  const outs = (glove) => { let n = 0; for (let off = -.09; off < .09; off += .001) for (let b = 1; b < 30; b++) n += pitch(fresh(), swing(off, MIDDLE), MIDDLE, stand(SPOTS, b, 5), { glove }).half.outs; return n; };
  assert.ok(outs(.92) < outs(1) && outs(1) < outs(1.08)); assert.deepEqual(stand(SPOTS, 2, 9), Object.fromEntries(Object.entries(SPOTS)));
});

const inside = (p) => Math.abs(place(p).x) < 1.5 && Math.abs(place(p).y) < 1.5;
test('the gauge: at its three marks the ball goes where it was sent, between them it misses the zone, at the end it hangs in the middle', () => {
  for (const c of CELLS) for (const [i, m] of MARKS.entries()) { const t = thrownAt(c, m), kind = CHOICE[c.y][i]; assert.deepEqual([t.x, t.y, t.kind, !!t.ball, !!t.missed, inside(t)], [c.x, c.y, kind, kind === 'fork', false, kind !== 'fork']); assert.equal(t.travel, KINDS[kind].travel); }
  for (const c of CELLS) for (const left of [1, .5, 0]) {
    const g = green(left), off = (h) => !!thrownAt(c, h, left).missed, [a, b, d] = MARKS; assert.deepEqual([a - g - .01, a - g + .01, a + g - .01, a + g + .01, b - g - .01, b - g + .01, d - g + .01, d + g - .01].map(off), [true, false, false, true, true, false, false, false], 'the green on the gauge is what counts');
    const late = thrownAt(c, d + g + .01, left); assert.deepEqual([late.slip, late.x, late.y], [true, 0, 0]); assert.ok(d + g < FULL);
    for (const h of [0, .2, .5, .83]) { const t = thrownAt(c, h, left), at = place(t); assert.ok(t.ball && !inside(t), 'outside'); assert.ok(at.x > -1.5, 'never on the side of the batter, who stands there'); assert.ok(Math.max(Math.abs(at.x), Math.abs(at.y)) - PATH.ball >= 1.5, 'the ring does not touch the zone'); }
  }
  assert.ok(green(0) < green(1)); assert.deepEqual(Object.keys(KINDS).sort(), [...new Set(Object.values(CHOICE).flat())].sort());
});

test('a breaking ball comes from another place, at least a cell and a half away and never through the batter, and ends in its own', () => {
  for (const c of CELLS) for (const m of MARKS) { const p = thrownAt(c, m), a = seems(p), b = place(p), way = Math.hypot(a.x - b.x, a.y - b.y); assert.ok(['fast', 'change'].includes(p.kind) ? way === 0 : way >= 1.5, p.kind + way); assert.ok(a.x > -1.5); }
  const low = thrownAt(LOW, MARKS[1]); assert.deepEqual([low.kind, seems(low).x < .5, seems(low).y > .5], ['curve', true, true]); const high = thrownAt(CELLS[2], MARKS[1]); assert.deepEqual([high.kind, seems(high)], ['slider', { x: -1, y: 1 }]);
  const fork = thrownAt(LOW, MARKS[2]); assert.ok(Math.abs(seems(fork).y) < 1.5 && place(fork).y < -1.5, 'a fork seems a strike'); const wild = thrownAt(LOW, .5); assert.deepEqual(seems(wild), place(wild)); assert.ok(TURNS < .8);
  const s = new Scene('wide'), at = (bend, u) => { s.ball.length = 1; s.fly(0, 1, [0, 2], { bend, trail: false }); return s.ballAt(u).xy; };
  for (const u of [0, .999999]) assert.deepEqual(at([0, 50], u).map(Math.round), at(undefined, u).map(Math.round)); assert.ok(at([0, 50], .6)[1] < at(undefined, .6)[1] - 12);
});

test('the words say what happened', () => {
  const { why } = words.ko, curve = { x: 1, y: -1, kind: 'curve' };
  assert.match(why(curve, { off: 0, x: 1, y: 1 }), /커브.*아래/); assert.match(why({ x: 1, y: 0, kind: 'fast' }, { off: 0, x: 0, y: 0 }), /직구.*배트 끝/); assert.match(why(curve, { off: .05, x: 1, y: -1 }), /커브.*늦었/); assert.match(why({ x: -1, y: 1, kind: 'slider' }, { off: 0, x: 1, y: 1 }), /슬라이더.*손잡이/); assert.match(why({ x: 1, y: 1, kind: 'fast' }, null, true), /직구.*꼼짝/);
  assert.match(why(thrownAt(LOW, MARKS[2]), { off: 0, x: 1, y: -1 }), /포크볼.*떨어지는 볼/); assert.match(words.en.why({ ...curve, ball: true, missed: true }, null), /Curve.*Good eye/);
});

test('both languages say the same things, and no word of one is in the other', () => {
  const shape = (v) => typeof v === 'function' ? 'function' : Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v;
  assert.deepEqual(shape(words.en), shape(words.ko)); assert.doesNotMatch(words.en + JSON.stringify(words.en) + Object.values(words.en).filter((f) => typeof f === 'function'), /[가-힣]/);
  const { en } = words; assert.deepEqual([en.score(0), en.score(1), en.score(2), en.scored(1), en.runs(1), en.count(1, 2, 0)], ['0 runs', '1 run', '2 runs', '1 run!', 'run', '1 ball, 2 strikes, 0 outs']);
  for (const W of Object.values(words)) for (const r of [0, 1, 5, 12, 13, 14, 27]) for (const said of [W.batSaid(r, atLeast(RUNS, r), sum(RUNS)), W.pitchSaid(r, atLeast(IN_A_ROW, r), sum(IN_A_ROW))]) assert.doesNotMatch(said, /undefined|NaN/);
});

test('the bat goes round from the catcher over the plate to the pitcher, and never back', () => {
  const play = pitch(fresh(), swing(0, MIDDLE), MIDDLE, SPOTS).play, s = direct(play, 'wide'), b = s.bats[0], side = (t) => { const { hand, tip } = s.batAt(b, t); return [tip[0] - hand[0], hand[1] - tip[1]]; };
  assert.equal(CAMERAS.wide, s.cam); const at = [.09, .14, .2].map((u) => side(b.swing + u));
  assert.ok(at[0][1] < 0, 'still on the catcher\'s side'); assert.ok(at[1][0] > 0 && Math.abs(at[1][1]) < 1, 'over the plate when it meets the ball'); assert.ok(at[2][1] > 0, 'on the pitcher\'s side afterwards');
  const back = direct(play, 'wide', { to: [-4, 1.6], high: 6, reach: .5, step: -5 }); assert.equal(back.players.B.drawn(back.bats[0].swing + .1).extra.flip, 1, 'he steps back without turning round');
});

test('the real numbers', () => { assert.equal(sum(RUNS), 236770); assert.equal(atLeast(RUNS, 13), 1); assert.equal(sum(IN_A_ROW), 2 * 13214); assert.equal(IN_A_ROW.length, 28); assert.equal(atLeast(IN_A_ROW, 27), 9); });   // nine perfect games: Barker, Browning, Wells, Cone, Braden, Halladay, Humber, Cain, Hernandez
