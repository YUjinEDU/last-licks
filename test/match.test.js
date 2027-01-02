import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as bot from '../js/bot.js';
import { next, retired, start, tire, total, walkOff } from '../js/match.js';
import { place } from '../js/rules.js';
import { TEAMS } from '../js/teams.js';
import { PEOPLE, play } from '../tools/balance.mjs';

let seed = 1; const rand = Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;             // the same games every time
const with_ = (g, half) => next({ ...g, half: { ...g.half, ...half } });

test('one inning each: they bat, I bat, and it ends as soon as I am ahead', () => {
  let g = start('match', {}); assert.equal(g.top, true); assert.equal(with_(g, { outs: 2, runs: 1 }).top, true);
  g = with_(g, { outs: 3, runs: 1, batter: 6, bases: [true, false, false] }); assert.deepEqual([g.top, g.them, g.seen, g.half.bases, g.half.outs], [false, 1, 5, [false, false, false], 0]);
  assert.equal(with_(g, { runs: 1 }).end, undefined); assert.equal(with_(g, { runs: 2 }).end, 'win'); assert.equal(with_(g, { runs: 0, outs: 3 }).end, 'lose');
  const x = with_(g, { runs: 1, outs: 3 }); assert.deepEqual([x.end, x.inning, x.top, x.half.bases, total(x)], [undefined, 2, true, [false, true, false], { them: 1, me: 1 }]);
  const y = with_(x, { outs: 3, runs: 2, batter: 5 }); assert.deepEqual([y.top, y.them, y.seen, y.half.bases], [false, 3, 9, [false, true, false]]); assert.equal(with_(y, { runs: 3 }).end, 'win');
  assert.equal(with_(start('match', {}), { runs: 9 }).end, undefined); assert.deepEqual([with_(start('match', {}), { runs: 10 }).end, with_({ ...y, me: 0, them: 8 }, { runs: 0 }).end], ['lose', undefined], 'ten runs behind is the end');
});

test('27 in a row', () => {
  let g = start('pitch'); assert.equal(with_(g, { bases: [true, false, false] }).end, 'over'); assert.equal(with_(g, { runs: 1 }).end, 'over');
  for (let i = 1; i < 9; i++) { g = with_(g, { outs: 3 }); assert.deepEqual([g.inning, g.end, retired(g), g.seen], [i + 1, undefined, i * 3, i * 3]); }
  g = with_(g, { outs: 3 }); assert.equal(g.end, 'perfect'); assert.equal(retired(g), 27);
});

test('a hit that wins the last at-bat counts one run more than they have, a home run all of them', () => {
  const g = (runs, book, them = 0) => ({ ...start('match', {}), top: false, them, half: { ...start('bat').half, runs, book } });
  assert.equal(walkOff(g(2, ['1B'])).half.runs, 1); assert.equal(walkOff(g(4, ['HR'])).half.runs, 4); assert.equal(walkOff(g(3, ['2B'], 2)).half.runs, 3); assert.equal(walkOff(g(1, ['1B'], 1)).half.runs, 1); assert.equal(walkOff({ ...g(5, ['1B']), mode: 'bat' }).half.runs, 5);
});

const many = (n, f) => { let k = 0; for (let i = 0; i < n; i++) k += f(); return k / n; };
const [fast, curve, fork] = [[{ x: -1, y: 1 }, 0], [{ x: 1, y: -1 }, 1], [{ x: 1, y: -1 }, 2]].map(([c, i]) => bot.thrownAt(c, bot.MARKS[i]));

test('a pitch he waits for is hit, another one fools him, and he learns', () => {
  const b = bot.batter(TEAMS[0], 3), good = (thrown, want) => many(500, () => { const s = bot.swing(b, thrown, want, 2, [], rand); return Math.abs(s.off) < .036 && Math.abs(s.x - place(thrown).x) < .6 && Math.abs(s.y - place(thrown).y) < .5; });
  assert.ok(good(fast, fast) > .55 && good(curve, curve) > .55, 'waited for: ' + good(fast, fast)); assert.ok(good(fast, curve) < .3 && good(curve, fast) < .3, 'not waited for');
  const past = [fast, curve, fast, curve, fast], seen = many(400, () => { const w = bot.guess({ contact: 5 }, 0, past, rand); return w.kind === 'curve' && w.x === 1 && w.y === -1; }); assert.ok(seen > .6, 'he knows that a curve always comes after a fast one: ' + seen);
});

test('a ball off the zone: some chase it, better batters less often, and nobody for long', () => {
  const takes = (contact, thrown, past = [], strikes = 0) => many(800, () => !bot.swing({ contact }, thrown, fast, strikes, past, rand)), wild = bot.thrownAt({ x: 1, y: -1 }, .5);
  assert.ok(takes(1, wild) < takes(5, wild) && takes(5, fork) < takes(5, wild), 'a fork seems a strike'); assert.ok(takes(3, fork, [], 2) < takes(3, fork)); assert.ok(takes(1, fork, Array(6).fill(fork)) > .9);
  assert.equal(many(200, () => !bot.swing({ contact: 3 }, bot.thrownAt({ x: 1, y: 1 }, bot.FULL), fast, 0, [], rand)), 0, 'nobody lets a gift go');
});

test('the slow clock of a pitch: it never jumps or goes back, runs slowly between two moments and normally before and after', () => {
  for (const slow of [.35, .55, 1]) for (const [from, to] of [[1.1, 1.4], [1.3, 1.75]]) {
    const at = (s) => bot.slowed(s, from, to, slow), speed = (s) => (at(s + 1e-5) - at(s)) / 1e-5; let past = 0; for (let s = 0; s < 4; s += .001) { const v = at(s) - past; assert.ok(v > -1e-9 && v < .0010001, `${slow} ${s} ${v}`); past = at(s); }
    assert.equal(at(1), 1); let s = from; while (at(s) < to - .02) s += .001; assert.ok(Math.abs(speed(s) - slow) < 1e-6); assert.ok(Math.abs(speed(s + .2) - 1) < 1e-6); assert.ok(at(from + .06) >= from + .06 * slow, 'it slows down gently');
  }
  const none = { balls: 0, strikes: 0 }, slow = (team) => bot.throws(team, 1, none, rand).slow, by = [...TEAMS].sort((a, b) => bot.mark(a, 'arm') - bot.mark(b, 'arm')); assert.ok(slow(by[0]) < slow(by.at(-1)) && slow(by.at(-1)) < .6); assert.ok(bot.quicker(1, none, rand).slow < .4 && bot.quicker(20, none, rand).slow === 1);
});

test('pitchers tire: mine loses green, theirs misses more, and a new inning gives a little back', () => {
  let g = start('match', TEAMS[0]); for (let i = 0; i < 9; i++) g = tire(g, 1); assert.ok(Math.abs(g.left.me - .5) < 1e-9 && g.left.them === 1); for (let i = 0; i < 99; i++) g = tire(g, 1); assert.equal(g.left.me, 0);
  g = with_({ ...g, top: false, them: 0, left: { me: .1, them: .95 } }, { outs: 3 }); assert.deepEqual(g.left, { me: .4, them: 1 }); assert.equal(tire({ ...g, top: false }, 1).left.me, .4);
  const none = { balls: 0, strikes: 0 }, balls = (left, count = none) => many(4000, () => !!bot.throws(TEAMS[0], left, count, rand).missed); assert.ok(balls(1) < balls(0) - .15 && balls(1) < balls(1, { balls: 3, strikes: 0 }) && balls(1) > balls(1, { balls: 0, strikes: 2 })); assert.ok(balls(1) < .25);
});

test('40 teams, each with a name, a colour and four marks', () => {
  assert.deepEqual(['KBO', 'MLB'].map((l) => TEAMS.filter((t) => t.league === l).length), [10, 30]); assert.equal(new Set(TEAMS.map((t) => t.id)).size, 40);
  for (const t of TEAMS) { assert.match(t.color, /^#[0-9A-F]{6}$/i); for (const k of ['power', 'contact', 'arm', 'glove', 'strength']) assert.ok(t[k] >= 1 && t[k] <= 5, t.id + k); }
});

test('the teams get harder with their strength, and none is hopeless or a gift (tools/balance.mjs)', () => {
  const wins = (who, k) => { let w = 0, n = 0; for (const t of TEAMS) if (t.strength === k) for (let i = 0; i < 150; i++, n++) w += play('match', t, PEOPLE[who]).g.end === 'win'; return w / n; };
  const steps = [1, 2, 3, 4, 5].map((k) => wins('beginner', k)); assert.ok(steps[0] > .6 && steps[4] < .65 && steps[4] > .3 && steps[0] > steps[2] && steps[2] > steps[4], steps.join(' '));
  const good = wins('good', 5); assert.ok(good > .6 && good < .96, String(good));
});

test('whoever reads the batter does better than whoever throws the same pitch again and again, and neither the middle nor no swing at all is the best for the bat', () => {
  const strong = TEAMS.filter((t) => t.strength === 5), wins = (how) => { let w = 0; for (let i = 0; i < 900; i++) w += play('match', strong[i % strong.length], { ...PEOPLE.good, ...how }).g.end === 'win'; return w / 900; }, reads = wins({});
  for (const how of [{ pitches: 'same fast' }, { pitches: 'all curves' }, { pitches: 'all changeups' }, { pitches: 'all forks' }, { pitches: 'all off' }, { pitches: 'two in turn' }, { bats: 'middle' }, { bats: 'one cell' }, { bats: 'never' }]) assert.ok(wins(how) < reads - .05, JSON.stringify(how));
});

test('every Korean letter on the page is in the font (if not: uv run tools/font.py)', () => {
  const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), font = read('fonts/Jua.txt');
  assert.deepEqual([...new Set(['index.html', 'js/words.js', 'js/teams.js', 'js/main.js'].map(read).join('').match(/[ㄱ-ㅣ가-힣]/g))].filter((c) => !font.includes(c)), []);
});
