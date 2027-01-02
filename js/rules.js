// What a swing does. Where the pitch is, where the bat is and the moment of the swing decide everything: there is no chance in here.
// The strike zone has nine cells, each 1 wide and 1 high. x: -1 inside, 1 outside. y: 1 high, -1 low. 0 and 0 is the very middle; an edge of the zone is at 1.5.
// A pitch belongs to a cell, x and y, and crosses the plate there, unless it has a place of its own, `at`: a pitch with ball: true ends off the zone.
// A bat comes round level, from the side of the batter to a little beyond x, at the height y. Its x and y can be anything between the cells.
// Angles are degrees from straightaway center, minus is left field. Feet as in field.js, times in seconds.
import { readEvent } from './play.js';
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mix = (a, b, u) => a + (b - a) * Math.min(1, Math.max(0, u));

const MISS = 0.118, TURN = 420, PULL = 20;        // balanced 1x real-time swing window (no slow-motion)
const FAIR = 0.076;                               // how far from the best moment for off-center vertical contact
export const HOMER = 0.020;                       // ~±20ms (> 1 frame at 60Hz) for crisp 1x real-time batting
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
  if (Math.abs(turn) > 45) {
    const style = Math.abs(y) > 0.4 ? 'back' : Math.abs(turn) > 62 ? 'slice' : 'tip';
    return { type: 'foul', turn, style, ev: Math.round(100 + Math.max(0, 1 - by / (MISS * 1.2)) * 55) };
  }
  // Physics-based contact model: timing `off` controls spray angle & quality symmetrically; vertical offset `y` drives launch angle; horizontal offset `x` & pitch speed scale exit velocity.
  const q = Math.max(0, Math.min(1, 1 - by / (MISS * 1.15)));
  const effQ = q * (w.x ? 0.65 : 1) * (thrown.ball ? 0.8 : 1);
  const pitchBonus = ((thrown.kmh ?? 145) - 145) * 0.25;
  const hard = q >= 0.48 && !w.x && !thrown.ball;
  const rawLa = 15 + y * 44 + off * 35;
  const la = Math.round(rawLa);
  const ev = Math.round(Math.max(92, Math.min(192, 108 + effQ * 68 + pitchBonus)));
  // Barrel reward: dead-center contact on time guarantees a home run with dynamic distance (368..458 ft).
  if (!w.x && !w.y && by <= homer) {
    const hrLa = Math.max(22, Math.min(34, la + 12));
    const hrEv = Math.round(Math.max(162, Math.min(194, 168 + q * 18 + pitchBonus)));
    const distU = Math.max(0, Math.min(1, 0.5 * q + 0.5 * (1 - Math.abs(hrLa - 28) / 14)));
    return { type: 'homer', style: hrEv >= 178 ? 'bomb' : 'barrel', turn, feet: Math.round(mix(368, 458, distU)), la: hrLa, ev: hrEv };
  }
  // Jammed contact (near the handle, w.x < 0 or x <= -0.85) cannot produce clean line drives.
  if ((w.x < 0 || x <= -0.85) && rawLa < 24) {
    return { type: 'ground', style: rawLa < -5 ? 'chopper' : 'roller', turn, hard: false, la: Math.min(8, la), ev };
  }
  // Chasing balls outside the zone tends to produce weak grounders/pops on late/early swings.
  if (thrown.ball && Math.abs(off) > 0.032) {
    return off < 0
      ? { type: 'ground', style: 'chopper', turn, hard: false, la: Math.min(8, la), ev }
      : { type: 'pop', style: 'infield', turn, feet: mix(105, 145, effQ), la: Math.max(50, la), ev };
  }
  if (rawLa < 9) {
    const style = hard ? 'worm' : rawLa < -6 ? 'chopper' : 'roller';
    return { type: 'ground', style, turn, hard, la, ev };
  }
  if (rawLa < 24) {
    const feet = mix(175, 315, effQ);
    return { type: 'line', style: hard ? 'rocket' : 'flare', turn, feet, hard, la, ev };
  }
  if (rawLa < 48) {
    const feet = mix(200, 355, effQ);
    if (!thrown.ball && !w.x && feet >= 348 && rawLa <= 36) {
      return { type: 'homer', style: 'wall', turn, feet: Math.round(mix(368, 430, (feet - 348) / 12)), la, ev: Math.max(160, ev) };
    }
    const style = feet >= 318 ? 'wall' : feet >= 265 ? 'gapper' : 'lazy';
    return { type: 'fly', style, turn, feet, hard, la, ev };
  }
  const feet = mix(105, 165, effQ);
  return { type: 'pop', style: feet >= 150 ? 'bloop' : 'infield', turn, feet, la, ev };
}

const at = (turn, feet) => [Math.sin(turn * Math.PI / 180) * feet, Math.cos(turn * Math.PI / 180) * feet];
const nearest = (spots, names, p) => names.map((n) => [n, far(spots[n], p)]).sort((a, b) => a[1] - b[1])[0];

/** Who gets the ball: { who, spot, caught } and, for a hit, how many bases. glove: how far these fielders reach, 1 is ordinary. */
export function field(ball, spots, glove = 1) {
  const way = at(ball.turn, 1), along = (n) => spots[n][0] * way[0] + spots[n][1] * way[1], aside = (n) => Math.abs(spots[n][0] * way[1] - spots[n][1] * way[0]);
  if (ball.type === 'ground') {
    const reach = (ball.hard ? 19 : 30) * glove;
    const who = [1, 3, 4, 5, 6].filter((n) => aside(n) < (n === 1 ? 6 : reach)).sort((a, b) => along(a) - along(b))[0];
    if (who) return { who, spot: at(ball.turn, along(who)), caught: false };
  }
  if (ball.type === 'line') {
    const reach = (ball.hard ? 5 : 8) * glove;
    const who = [1, 3, 4, 5, 6].filter((n) => aside(n) < (n === 1 ? 4 : reach)).sort((a, b) => along(a) - along(b))[0];
    if (who) return { who, spot: at(ball.turn, along(who)), caught: true };
  }
  const feet = ball.feet ?? 240, spot = at(ball.turn, feet);
  if (ball.type === 'pop') {
    const [who, gap] = nearest(spots, [1, 3, 4, 5, 6, 7, 8, 9], spot);
    if (gap < 60 * glove || feet < 150) return { who, spot, caught: true };
    return { who, spot, caught: false, bases: 1 };
  }
  const corner = Math.abs(ball.turn) > 38;
  if (ball.type === 'fly') {
    // Shallow flies draw both middle infielders & outfielders; deeper drives shrink reach so well-struck shots are rewarded.
    const pool = feet < 235 ? [4, 6, 7, 8, 9] : [7, 8, 9];
    const [who, gap] = nearest(spots, pool, spot);
    const reach = (feet < 235 ? 82 : feet < 318 ? 74 : 50) * glove;
    if (gap < reach) return { who, spot, caught: true };
    const bases = (feet >= 295 && gap >= 72) || (corner && feet >= 275 && gap >= 65)
      ? 3
      : (feet >= 265 && gap >= 70) || (corner && feet >= 245) || gap >= 86
        ? 2
        : 1;
    return { who, spot, caught: false, bases };
  }
  const [who, gap] = nearest(spots, [7, 8, 9], spot);
  if (ball.type === 'line' && gap < 18 * glove) return { who, spot, caught: true };
  if (ball.type === 'ground') {
    return { who, spot, caught: false, bases: corner && ball.hard ? 2 : 1 };
  }
  const bases = (feet >= 290 && gap >= 70) || (corner && feet >= 270 && gap >= 62)
    ? 3
    : (feet >= 262 && gap >= 65) || (corner && feet >= 240) || gap >= 82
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
  return { ball, code, short, play: { ...play, spot: got.spot, meta: { type: ball.type, style: ball.style, ev: ball.ev, la: ball.la, hard: ball.hard, feet: ball.feet }, needs: [1, 2, 3].filter((b) => half.bases[b - 1]) }, half: { ...after(half, play), batter: half.batter + 1, book: [...half.book, short] } };
}

const ROOM = [[7, 34, 26], [8, 38, 20], [9, 34, 26], [4, 13, 8], [6, 13, 8], [3, 7, 7], [5, 7, 7]];
/** Where the fielders stand for batter n. From the third batter on they move a little each time, so that the gaps do too. */
export function stand(home, n, salt) {
  const r = (k) => { const x = Math.sin((n + salt) * 12.9898 + k * 78.233) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; }, spots = Object.fromEntries(Object.entries(home).map(([k, p]) => [k, [...p]]));
  if (n > 2) for (const [k, dx, dy] of ROOM) spots[k] = [home[k][0] + r(k) * dx, home[k][1] + r(k + 9) * dy];
  return spots;
}
