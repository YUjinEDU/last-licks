// What a swing does. Where the pitch is, where the bat is and the moment of the swing decide everything: there is no chance in here.
// The strike zone has nine cells, each 1 wide and 1 high. x: -1 inside, 1 outside. y: 1 high, -1 low. 0 and 0 is the very middle; an edge of the zone is at 1.5.
// A pitch belongs to a cell, x and y, and crosses the plate there, unless it has a place of its own, `at`: a pitch with ball: true ends off the zone.
// A bat comes round level, from the side of the batter to a little beyond x, at the height y. Its x and y can be anything between the cells.
// Angles are degrees from straightaway center, minus is left field. Feet as in field.js, times in seconds.
import { readEvent } from './play.js';
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mix = (a, b, u) => a + (b - a) * Math.min(1, Math.max(0, u));

const MISS = 0.1, TURN = 420, PULL = 20;          // a swing further off than this misses; degrees for each second early or late; degrees an inside pitch goes to the left
const SOLID = 0.038, FAIR = 0.066;                // how far from the best moment
export const HOMER = 0.012;                       // the same for a home run by the player; the other teams have less room
/** The way of the bat in cells: half its height, how far it goes beyond its best spot, and how large the ball is. They touch in the picture whenever they touch here. */
export const PATH = { half: 0.5, end: 0.5, ball: 0.4 };
const FREE = { x: 0.6, y: 0.5 }, COST = 0.03;     // cells off the best spot that cost nothing; what each cell more costs, as if the swing were so many s further off

/** Where a pitch crosses the plate. */
export const place = (thrown) => thrown.at ?? thrown;
const from = (bat, thrown) => { const p = place(thrown); return { x: p.x - bat.x, y: p.y - bat.y }; };
/** What is wrong with the way of the bat. y: 1 the ball is above it, -1 below. x: 1 the ball is out at the end, -1 in at the handle. */
export const wrong = (bat, thrown, scale = 1) => { const { x, y } = from(bat, thrown); return { x: x > PATH.end * scale ? 1 : x < -1 ? -1 : 0, y: Math.abs(y) > PATH.half * scale ? Math.sign(y) : 0 }; };

/** What the bat does to the ball. off: seconds late (+) or early (-) against the ball crossing the plate. bat: { x, y }. */
export function meet(off, bat, thrown, homer = HOMER, batScale = 1) {
  if (thrown.ball) homer = -1;                    // nobody hits a ball off the zone out of the park
  const p = place(thrown);
  const { x, y } = from(bat, thrown), w = wrong(bat, thrown, batScale), turn = off * TURN + p.x * PULL, more = (d, free) => COST * Math.max(0, Math.abs(d) - free), by = Math.abs(off) + more(x, FREE.x * batScale) + more(y, FREE.y * batScale) + (thrown.ball ? 0.03 : 0);
  if (x > PATH.end * batScale + PATH.ball || Math.abs(y) > PATH.half * batScale + PATH.ball || Math.abs(off) > (thrown.ball ? MISS / 2 : w.y ? FAIR : MISS)) return { type: 'miss' };
  if (Math.abs(turn) > 45) return { type: 'foul', turn };
  if (w.y < 0) return { type: 'ground', turn, hard: by <= homer };                                      // over the ball
  if (w.y > 0) return by <= homer ? { type: 'fly', turn, feet: 250 } : { type: 'pop', turn, feet: 120 };   // under it
  if (w.x) return by <= homer ? { type: 'line', turn, feet: 215 } : off < 0 ? { type: 'ground', turn, hard: false } : { type: 'pop', turn, feet: 120 };         // off the end or the handle
  if (by <= homer) return { type: 'homer', turn, feet: 440 };
  const h = Math.max(0, homer), solidSpan = Math.max(1e-4, SOLID - h);
  // Too early: on top of the ball, it stays low. Too late: under it, it goes up.
  if (by <= SOLID) return off < 0 ? { type: 'line', turn, feet: mix(290, 215, (by - h) / solidSpan) } : { type: 'fly', turn, feet: mix(345, 285, (by - h) / solidSpan) };
  if (by <= FAIR) return off < 0 ? { type: 'ground', turn, hard: true } : { type: 'fly', turn, feet: mix(270, 185, (by - SOLID) / (FAIR - SOLID)) };
  return off < 0 ? { type: 'ground', turn, hard: false } : { type: 'pop', turn, feet: 120 };
}

const at = (turn, feet) => [Math.sin(turn * Math.PI / 180) * feet, Math.cos(turn * Math.PI / 180) * feet];
const nearest = (spots, names, p) => names.map((n) => [n, far(spots[n], p)]).sort((a, b) => a[1] - b[1])[0];

/** Who gets the ball: { who, spot, caught } and, for a hit, how many bases. glove: how far these fielders reach, 1 is ordinary. */
export function field(ball, spots, glove = 1) {
  const way = at(ball.turn, 1), along = (n) => spots[n][0] * way[0] + spots[n][1] * way[1], aside = (n) => Math.abs(spots[n][0] * way[1] - spots[n][1] * way[0]);
  if (ball.type === 'ground' || ball.type === 'line') {
    const reach = (ball.type === 'line' ? 9 : ball.hard ? 15 : 27) * glove;
    const who = [1, 3, 4, 5, 6].filter((n) => aside(n) < (n === 1 ? 6 : reach)).sort((a, b) => along(a) - along(b))[0];
    if (who) return { who, spot: at(ball.turn, along(who)), caught: ball.type === 'line' };
  }
  const spot = at(ball.turn, ball.feet ?? 240);
  if (ball.type === 'pop') { const [who] = nearest(spots, [1, 3, 4, 5, 6], spot); return { who, spot, caught: true }; }
  const [who, gap] = nearest(spots, [7, 8, 9], spot);
  if (ball.type !== 'ground' && gap < (ball.type === 'line' ? 24 : 58) * glove) return { who, spot, caught: true };
  const corner = Math.abs(ball.turn) > 38;
  if (ball.type === 'ground') {
    return { who, spot, caught: false, bases: corner && ball.hard ? 2 : 1 };
  }
  const feet = ball.feet ?? 240;
  const bases = (feet >= 315 && gap >= 90) || (corner && feet >= 295 && gap >= 78)
    ? 3
    : (feet >= 275 && gap >= 76) || (corner && feet >= 250) || gap >= 92
      ? 2
      : 1;
  return { who, spot, caught: false, bases };
}

/** The play in the scorer's own code, and the short way a fan writes it. bases: [first, second, third], true where a runner stands. */
export function score(ball, got, { outs, bases }) {
  const [one, two, three] = bases, go = (...moves) => { const m = moves.filter(Boolean); return m.length ? '.' + m.join(';') : ''; };
  if (ball.type === 'homer') return ['HR/F' + go(three && '3-H', two && '2-H', one && '1-H'), 'HR'];
  const { who, caught } = got, kind = { line: 'L', fly: 'F', pop: 'P', ground: 'G' }[ball.type];
  if (caught) return [`${who}/${kind}` + (kind === 'F' && three && outs < 2 && ball.feet > 230 ? '.3-H' : ''), kind + who];
  if (got.bases) {
    const n = got.bases;
    return ['SDT'[n - 1] + who + '/' + kind + go(three && '3-H', two && '2-H', one && (n === 3 ? '1-H' : n === 2 || who === 9 ? '1-3' : '1-2')), n + 'B'];
  }
  const second = who > 4 ? 4 : 6;                    // who takes the throw at second base
  if (one && outs < 2 && ball.hard) return [`${who}${second}(1)3/GDP/G` + (outs === 0 ? go(three && '3-H', two && '2-3') : ''), `${who}-${second}-3`];
  return [(who === 3 ? '3' : who + '3') + '/G' + (outs < 2 ? go(three && '3-H', two && '2-3', one && '1-2') : ''), who === 3 ? '3U' : who + '-3'];
}

/** The half-inning after a play. */
export function after({ outs, bases, runs, ...rest }, play) {
  const next = [...bases];
  for (const { runner } of play.outs) if (runner !== 'B') next[runner - 1] = false;
  for (const { from } of play.moves) if (from !== 'B') next[from - 1] = false;
  for (const { to } of play.moves) if (to === 'H') runs++; else next[to - 1] = true;
  return { ...rest, outs: outs + play.outs.length, bases: next, runs, strikes: 0, balls: 0 };
}

/** One pitch: the half-inning before, the swing { off, x, y } (null: none), where the pitch was, where the fielders stand. */
export function pitch(half, swing, thrown, spots, { homer, glove, batScale = 1, speedBoost = false } = {}) {
  const ball = swing ? meet(swing.off, swing, thrown, homer, batScale) : { type: thrown.ball ? 'ball' : 'looked' };
  if (ball.type === 'ball') {
    if (half.balls < 3) return { ball, half: { ...half, balls: half.balls + 1 } };
    const [one, two, three] = half.bases, forced = [one && two && three && '3-H', one && two && '2-3', one && '1-2'].filter(Boolean).join(';'), code = 'W' + (forced && '.' + forced), play = readEvent(code);
    return { ball, code, short: 'BB', walk: true, play: { ...play, needs: [1, 2, 3].filter((b) => half.bases[b - 1]) }, half: { ...after(half, play), batter: half.batter + 1, book: [...half.book, 'BB'] } };
  }
  if (['looked', 'miss', 'foul'].includes(ball.type)) {
    const strikes = ball.type === 'foul' ? Math.min(2, half.strikes + 1) : half.strikes + 1;
    if (strikes < 3) return { ball, half: { ...half, strikes } };
    return { ball, half: { ...half, strikes: 0, balls: 0, outs: half.outs + 1, batter: half.batter + 1, book: [...half.book, 'K'] }, out: true };
  }
  let got = ball.type === 'homer' ? { spot: at(ball.turn, 300) } : field(ball, spots, glove);
  // Speedster skill: beats out grounders for an infield single and takes an extra base on hits (1B->2B, 2B->3B).
  if (speedBoost && ball.type !== 'homer') {
    if (got.bases) got = { ...got, bases: Math.min(3, got.bases + 1) };
    else if (ball.type === 'ground' && !got.caught) got = { ...got, bases: 1 };
  }
  const [code, short] = score(ball, got, half), play = readEvent(code);
  if (!play.ok) throw new Error(code);
  return { ball, code, short, play: { ...play, spot: got.spot, needs: [1, 2, 3].filter((b) => half.bases[b - 1]) }, half: { ...after(half, play), batter: half.batter + 1, book: [...half.book, short] } };
}

const ROOM = [[7, 34, 26], [8, 38, 20], [9, 34, 26], [4, 13, 8], [6, 13, 8], [3, 7, 7], [5, 7, 7]];
/** Where the fielders stand for batter n. From the third batter on they move a little each time, so that the gaps do too. */
export function stand(home, n, salt) {
  const r = (k) => { const x = Math.sin((n + salt) * 12.9898 + k * 78.233) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; }, spots = Object.fromEntries(Object.entries(home).map(([k, p]) => [k, [...p]]));
  if (n > 2) for (const [k, dx, dy] of ROOM) spots[k] = [home[k][0] + r(k) * dx, home[k][1] + r(k + 9) * dy];
  return spots;
}
