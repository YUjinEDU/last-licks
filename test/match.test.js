import test from 'node:test';
import assert from 'node:assert/strict';
import * as bot from '../js/bot.js';
import { next, retired, start, total, walkOff } from '../js/match.js';
import { TEAMS } from '../js/teams.js';
import { PEOPLE, play } from '../tools/balance.mjs';

const with_ = (g, half) => next({ ...g, half: { ...g.half, ...half } });

test('one inning each: they bat, I bat, and it ends as soon as I am ahead', () => {
  let g = start('match', {}); assert.equal(g.top, true); assert.equal(with_(g, { outs: 2, runs: 1 }).top, true);
  g = with_(g, { outs: 3, runs: 1, batter: 6, bases: [true, false, false] }); assert.deepEqual([g.top, g.them, g.seen, g.half.bases, g.half.outs], [false, 1, 5, [false, false, false], 0]);
  assert.equal(with_(g, { runs: 1 }).end, undefined); assert.equal(with_(g, { runs: 2 }).end, 'win'); assert.equal(with_(g, { runs: 0, outs: 3 }).end, 'lose');
  const x = with_(g, { runs: 1, outs: 3 }); assert.deepEqual([x.end, x.inning, x.top, x.half.bases, total(x)], [undefined, 2, true, [false, true, false], { them: 1, me: 1 }]);
  const y = with_(x, { outs: 3, runs: 2, batter: 5 }); assert.deepEqual([y.top, y.them, y.seen, y.half.bases], [false, 3, 9, [false, true, false]]); assert.equal(with_(y, { runs: 3 }).end, 'win');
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

test('a pitch he waits for is hit, another one fools him, and he learns', () => {
  const b = bot.batter(TEAMS[0], 3), fast = bot.thrownAt({ x: -1, y: 1 }, bot.MARKS[0]), curve = bot.thrownAt({ x: 1, y: -1 }, bot.MARKS[1]); let seed = 1; const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const good = (thrown, want) => { let n = 0; for (let i = 0; i < 500; i++) { const s = bot.swing(b, thrown, want, 2, rand); n += Math.abs(s.off) < .036 && s.x === thrown.x && s.y === thrown.y; } return n / 500; };
  assert.ok(good(fast, fast) > .55 && good(curve, curve) > .55, 'waited for: ' + good(fast, fast)); assert.ok(good(fast, curve) < .3 && good(curve, fast) < .3, 'not waited for');
  const past = [fast, curve, fast, curve, fast]; let seen = 0; for (let i = 0; i < 400; i++) { const w = bot.guess({ contact: 5 }, 0, past, rand); seen += w.breaks && w.x === 1 && w.y === -1; } assert.ok(seen > 240, 'he knows that a curve always comes after a fast one: ' + seen);
});

test('40 teams, each with a name, a colour and four marks', () => {
  assert.deepEqual(['KBO', 'MLB'].map((l) => TEAMS.filter((t) => t.league === l).length), [10, 30]); assert.equal(new Set(TEAMS.map((t) => t.id)).size, 40);
  for (const t of TEAMS) { assert.match(t.color, /^#[0-9A-F]{6}$/i); for (const k of ['power', 'contact', 'arm', 'glove', 'strength']) assert.ok(t[k] >= 1 && t[k] <= 5, t.id + k); }
});

test('the teams get harder with their strength, and none is hopeless or a gift (tools/balance.mjs)', () => {
  const wins = (who, k) => { let w = 0, n = 0; for (const t of TEAMS) if (t.strength === k) for (let i = 0; i < 150; i++, n++) w += play('match', t, PEOPLE[who]).g.end === 'win'; return w / n; };
  const steps = [1, 2, 3, 4, 5].map((k) => wins('beginner', k)); assert.ok(steps[0] > .55 && steps[4] < .5 && steps[4] > .25 && steps[0] > steps[2] && steps[2] > steps[4], steps.join(' '));
  const good = wins('good', 5); assert.ok(good > .6 && good < .92, good);
});

test('whoever reads the batter does better than whoever throws the same pitch again and again, and the middle is not the best place for the bat', () => {
  const strong = TEAMS.filter((t) => t.strength === 5), wins = (how) => { let w = 0; for (let i = 0; i < 900; i++) w += play('match', strong[i % strong.length], { ...PEOPLE.good, ...how }).g.end === 'win'; return w / 900; }, reads = wins({});
  for (const how of [{ pitches: 'same fast' }, { pitches: 'same curve' }, { pitches: 'two in turn' }, { bats: 'middle' }, { bats: 'one cell' }]) assert.ok(wins(how) < reads - .05, JSON.stringify(how));
});
