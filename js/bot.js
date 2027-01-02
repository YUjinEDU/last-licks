// The other team. It knows four things about itself, each from 1 to 5: contact, power, arm, glove. All its luck comes in through rand().
import { place } from './rules.js';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, u) => a + (b - a) * u;
const bell = (rand) => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const SLOT = [0.2, 0.3, 0.6, 1, 0.6, 0.1, -0.3, -0.6, -0.8];     // the fourth batter is better than the ninth

/** What a team can do: half of it is what it is good at, half how strong it is, so that a team with a better record really is harder to beat. */
export const mark = (team, what) => (team[what] + (team.strength ?? team[what])) / 2;
/** The batter with this number in the order, from 0. */
export const batter = (team, n) => ({ contact: mark(team, 'contact') + SLOT[n % 9], power: mark(team, 'power') + SLOT[n % 9] });
/** The batters of the pitching challenge get better each time through the order. */
export const lineup = (n) => ({ contact: 0.4 + 0.6 * Math.floor(n / 9), power: 1 });
export const room = (b) => Math.max(0.001, 0.0005 + 0.0012 * b.power);          // his room for a home run, s
export const reach = (team) => 0.88 + 0.04 * mark(team, 'glove');

// ------------------------------------------------------------------ a pitch: { x, y, kind, travel, at, ball, missed }
// x, y: its cell. ball: it ends off the zone, at `at`. missed: nobody wanted it there, and it shows from the start.
// travel: s from the player's hand to the plate. cost: how much it tires. bends: how many cells beside and above its end it seems to go at first. A changeup is only slow.
export const KINDS = {
  fast: { travel: 0.79, cost: 1, kmh: [147, 165], arc: 0.3, exp: 2.0, hb: 0.20, ivb: -0.26, color: '#16233f', arrow: '↑' },
  slider: { travel: 0.94, cost: 1.3, bends: [2, 0], kmh: [127, 145], arc: 0.85, exp: 3.6, hb: -1.35, ivb: 0.48, color: '#2563eb', arrow: '→' },
  change: { travel: 1.13, cost: 1, kmh: [113, 131], arc: 2.2, exp: 3.1, hb: 0.85, ivb: 0.92, color: '#d97706', arrow: '↓' },
  curve: { travel: 1.09, cost: 1.3, bends: [1.6, 2.8], kmh: [111, 129], arc: 5.2, exp: 1.9, hb: -0.68, ivb: 1.35, color: '#16a34a', arrow: '↷' },
  fork: { travel: 0.89, cost: 1.35, bends: [0, 2.6], kmh: [131, 149], arc: 0.4, exp: 4.8, hb: 0.08, ivb: 1.55, color: '#dc2626', arrow: '⤓' },
};
export const ALL_KINDS = {
  ...KINDS,
  twoSeam: { travel: 0.83, cost: 1.05, bends: [-1.9, 1.4], kmh: [141, 159], arc: 0.55, exp: 2.2, hb: 0.78, ivb: 0.48, color: '#ea580c', arrow: '↙' },
  cutter: { travel: 0.85, cost: 1.15, bends: [2.0, 0.5], kmh: [139, 156], arc: 0.45, exp: 4.4, hb: -0.72, ivb: 0.24, color: '#0284c7', arrow: '↘' },
  knuckle: { travel: 1.22, cost: 1.1, bends: [1.7, 1.7], kmh: [97, 113], arc: 3.0, exp: 2.0, hb: 0, ivb: 0, wobble: true, color: '#9333ea', arrow: '〰' },
};
export const PITCH_LIST = ['fast', 'twoSeam', 'cutter', 'slider', 'curve', 'change', 'fork', 'knuckle'];
/** What can be thrown to a high cell, one in the middle and a low one, in the order of the gauge. */
export const CHOICE = { 1: ['fast', 'slider', 'change'], 0: ['fast', 'slider', 'curve'], [-1]: ['fast', 'curve', 'fork'] };
/** Off the zone, as near to a cell as can be, but never on the side of the batter, who stands there. other: the second way out. */
const beyond = (x, y, other) => ({ ball: true, at: x > 0 && (other || !y) ? { x: 2, y } : { x, y: 2 * (y || (other ? -1 : 1)) } });
/** Where it seems to go until it breaks. It comes from the inside to the outer cells and from the outside to the others, so never through the batter. */
export function seems(p) {
  const { x, y } = place(p), raw = (ALL_KINDS[p.kind] ?? KINDS.fast).bends;
  if (p.missed || p.slip) return { x, y };
  const [dx, dy] = raw ?? (p.magic ? [1.4, 0.8] : [0, 0]);
  // Never start a breaking pitch inside the batter's body (x <= -1.6)
  const startX = dx < 0 ? (x < 0 ? x - dx : x + dx) : (x > 0 ? x - dx : x + dx);
  return { x: Math.max(-1.4, startX), y: y + dy };
}
export const TURNS = 0.62;                                     // how much of the way it has come when everybody can see that
/** When the player bats, the whole game slows down as the ball comes near: how much of the way it has come by then, and s of the game after s real seconds.
    slow: how fast it runs, compared with 1, between two moments of the game. It eases into that for EASES s. */
export const NEAR = 0.72; const EASES = 0.12;
export function slowed(s, from, to, slow) {
  const v = s - from, lost = (1 - slow) * EASES / 2; if (v <= 0) return s;
  return Math.max(Math.min(to, from + (v < EASES ? v - lost * (v / EASES) ** 2 : v * slow + lost)), to + v - (to - from - lost) / slow);
}

// ------------------------------------------------------------------ the player pitches
export const FULL = 1.2, MARKS = [0.33, 0.66, 0.99], TAP = 0.15; // s until the gauge is full; s to hold for the three pitches; whoever holds shorter than a TAP throws nothing
/** How far from a mark, s, the pitch still goes where it should. left: the strength of the pitcher, from 1 to 0. */
export const green = (left) => 0.055 + 0.045 * left;
/** The pitch that comes of holding for t s. Too short or between two marks it misses the zone, too long it hangs in the middle. */
export function thrownAt({ x, y }, t, left = 1) {
  const i = MARKS.reduce((best, m, k) => Math.abs(t - m) < Math.abs(t - MARKS[best]) ? k : best, 0), kind = CHOICE[y][i], { travel, kmh } = KINDS[kind];
  const speed = kmh ? Math.round(kmh[0] + (kmh[1] - kmh[0]) * (0.45 + 0.45 * left)) : 145;
  if (t > MARKS[2] + green(left)) return { x: 0, y: 0, kind: 'fast', slip: true, travel: 0.96, kmh: 133 };
  if (Math.abs(t - MARKS[i]) > green(left)) return { x, y, kind, travel, kmh: speed - 4, missed: true, ...beyond(x, y, t > MARKS[0]) };
  if (kind === 'fork') {
    if (y === -1) return { x, y, kind, travel, kmh: speed, ball: true, at: { x, y: -2 } };
    return { x, y: y - 1, kind, travel, kmh: speed };
  }
  return { x, y, kind, travel, kmh: speed };
}
/**
 * Power-pitch mode: player selects the pitch `kind` first, then holds to charge velocity.
 * Longer hold -> faster km/h & shorter travel, higher stamina cost; low stamina (`left`) degrades control.
 */
export function thrownPower({ x, y }, kind, t, left = 1, rand = Math.random, controlBonus = 0) {
  const spec = ALL_KINDS[kind] ?? KINDS.fast;
  const power = clamp((t - TAP) / (FULL - TAP), 0, 1);
  // Over-holding past 95% hangs in the middle (slip)
  const slipLine = 0.93 + 0.05 * left + controlBonus * 0.06;
  if (power > slipLine) {
    return { x: 0, y: 0, kind: 'fast', slip: true, travel: 0.92, kmh: 131, power, costScale: 1.3 };
  }
  const [minK, maxK] = spec.kmh ?? [135, 155];
  const fatiguePenalty = (1 - left) * 8;
  const kmh = Math.max(90, Math.round(minK + power * (maxK - minK) - fatiguePenalty));
  const travel = spec.travel * (1.12 - 0.22 * power) * (1 + (1 - left) * 0.08);
  // Stamina cost scales with velocity effort
  const costScale = 0.65 + 0.95 * power;
  // Low stamina + high effort increases wildness (control miss chance)
  const wildChance = Math.max(0, (1 - left) * (0.18 + 0.38 * power) - controlBonus);
  const missed = rand() < wildChance;
  if (missed) {
    return { x, y, kind, travel, kmh, power, costScale, missed: true, ...beyond(x, y, rand() < 0.5) };
  }
  if (kind === 'fork') {
    // Forkball ALWAYS plunges downward: low zone (-1) drops below zone as a chase ball; high/mid drops 1 cell lower as a sharp strike!
    if (y === -1) return { x, y, kind, travel, kmh, power, costScale, ball: true, at: { x, y: -2 } };
    return { x, y: y - 1, kind, travel, kmh, power, costScale };
  }
  return { x, y, kind, travel, kmh, power, costScale };
}
const steps = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
/** The pitch as his team remembers it. two: it came with two strikes. far: it went as far as it could from the cell he let you see. */
export const remember = (thrown, want, strikes) => ({ ...thrown, two: strikes === 2, far: !want.hides && !thrown.slip && steps(thrown, want) === 2 + Math.abs(want.x) + Math.abs(want.y) });
const same = (a, b) => a.x === b.x && a.y === b.y && a.kind === b.kind, share = (list, f) => list.filter(f).length / Math.max(4, list.length);
const one = (list, rand) => list[Math.floor(rand() * list.length)], ROWS = [1, 0, -1];
/** What he waits for: a cell and a kind of pitch. past: the pitches his team has seen, newest last. */
export function guess(b, strikes, past, rand) {
  const last = past.at(-1), after = last ? past.filter((p, i) => i && same(past[i - 1], last)) : [], knows = 0.2 + 0.1 * b.contact, seen = past.slice(-6);
  // Whoever always goes as far away as possible stops seeing where he waits.
  const hides = rand() < 0.13 * (b.contact - 1) + 0.2 * past.slice(-4).filter((p) => p.far).length;
  const habit = rand() < knows ? after.at(-1) ?? (rand() < 0.5 ? last : null) : null; if (habit && !habit.slip) return { x: habit.x, y: habit.y, kind: habit.kind, hides };
  const kind = seen.length && rand() < 0.6 ? one(seen, rand).kind : rand() < 0.5 ? 'fast' : one(['slider', 'change', 'curve', 'fork'], rand);
  const ys = ROWS.filter((y) => CHOICE[y].includes(kind));
  return { x: one(ROWS, rand), y: one(ys.length ? ys : ROWS, rand), kind, hides };
}
/** How much earlier (+) or later (-) the ball comes than he waits for, s of the swing. */
export const rushed = (thrown, want) => 0.42 * ((ALL_KINDS[want.kind] ?? KINDS.fast).travel - thrown.travel);
/** His swing: { off, x, y }, or null if he lets the ball go. past: as for guess(). */
export function swing(b, thrown, want, strikes, past, rand) {
  const eye = clamp(0.45 + 0.04 * b.contact, 0, 0.85), late = clamp(0.12 + 0.05 * b.contact + 0.6 * share(past.slice(-5), (p) => p.kind === thrown.kind), 0, 0.8), end = place(thrown), first = want.kind === thrown.kind ? end : seems(thrown), noise = (0.05 - 0.005 * b.contact) * bell(rand), hand = () => (0.3 - 0.03 * b.contact) * bell(rand);
  if (thrown.slip) return { off: noise * 0.7, x: end.x + hand(), y: end.y + hand() };
  // A ball off the zone: the better he is and the more of them he has seen, the more often he leaves it. One that looks like a strike fools more of them, unless he waits for it.
  if (thrown.ball) { const takes = (0.2 + 0.12 * b.contact) * (thrown.missed || want.kind === thrown.kind ? 1 : 0.5) + 0.9 * Math.max(share(past.slice(-6), (p) => p.ball), strikes === 2 ? share(past.filter((p) => p.two).slice(-4), (p) => p.ball) : 0); if (rand() < takes - (strikes === 2 ? 0.1 : 0)) return null; }
  // He goes from where he waits to where the ball seems to go, or, if he still can, to where it ends. A break he waits for does not fool him, one he has just seen less.
  const to = (k) => (rand() < late ? end : rand() < eye ? first : want)[k], x = to('x'), y = to('y');
  // Until he has two strikes he lets most of those go that he would not reach, and those that seem to miss the zone.
  if (strikes < 2 && rand() < 0.6 && (end.x - x > 1 || Math.abs(end.y - y) > 1)) return null;
  return { off: rushed(thrown, want) * (1 - 0.06 * b.contact) + noise, x: x + hand(), y: y + hand() };
}

// ------------------------------------------------------------------ the player bats
const CORNERS = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
const EDGES = [[0, 1], [0, -1], [-1, 0], [1, 0]];
const BREAK_BY_ROW = {
  1: ['slider', 'cutter', 'change', 'slider'],
  0: ['slider', 'curve', 'cutter', 'change', 'knuckle'],
  [-1]: ['curve', 'fork', 'change', 'slider'],
};
const FAST_POOL = ['fast', 'fast', 'fast', 'twoSeam', 'cutter'];

/** A pitch of theirs. fast: s of a straight one. missed, bends: how often it misses the zone, and how often it is a breaking ball. shows: how much of the way the ball has come when the page tells the cell. middle: chance of throwing straight down the heart (0,0). slow: legacy speed multiplier. */
function theirs(fast, missed, bends, shows, middle, slow, rand) {
  let x, y;
  if (rand() < middle) {
    x = 0; y = 0;
  } else {
    [x, y] = one(rand() < 0.62 ? CORNERS : EDGES, rand);
  }
  const kind = rand() < bends ? one(BREAK_BY_ROW[y], rand) : one(FAST_POOL, rand);
  const spec = ALL_KINDS[kind] ?? KINDS.fast;
  const out = rand() < missed;
  const travel = fast * (1 + 0.8 * (spec.travel / KINDS.fast.travel - 1));
  const [minK, maxK] = spec.kmh ?? [140, 158];
  const speedRatio = clamp((1.30 - fast) / 0.45, 0, 1);
  const kmh = Math.round(minK + (maxK - minK) * (0.25 + 0.65 * speedRatio));
  if (out) return { x, y, kind, travel, kmh, shows, slow, missed: true, ...beyond(x, y, rand() < 0.5) };
  if (kind === 'fork') {
    return y === -1
      ? { x, y, kind, travel, kmh, shows, slow, ball: true, at: { x, y: -2 } }
      : { x, y: y - 1, kind, travel, kmh, shows, slow };
  }
  return { x, y, kind, travel, kmh, shows, slow };
}
const wild = ({ balls, strikes }, base) => (base + 0.1 * balls) / (1 + strikes);
/** A better arm is quicker, bends more pitches, paints corners more often, hides them longer and leaves the batter less time. left: his strength; a tired one is slower and misses more. A ball makes the next one likelier, a strike calms him down. */
export function throws(team, left, count, rand) { const arm = mark(team, 'arm'); return theirs((1 - 0.055 * arm) * (1.32 - 0.12 * left), wild(count, 0.16 + 0.25 * (1 - left)), 0.38 + 0.08 * arm, 0.2 + 0.07 * arm, Math.max(0.06, 0.22 - 0.03 * arm), 0.3 + 0.05 * arm, rand); }
/** The batting challenge: mixes breaking balls and corner locations early, ramping up quickly with each batter. n: which one, from 1. */
export const quicker = (n, count, rand) => theirs(Math.max(0.86, 1.34 * 0.96 ** (n - 1)), n > 1 ? wild(count, 0.15) : 0, n === 1 ? 0.25 : Math.min(0.72, 0.32 + 0.045 * n), Math.min(0.55, 0.2 + 0.03 * n), Math.max(0.06, 0.26 - 0.025 * n), Math.min(1, 0.31 + 0.05 * n), rand);
