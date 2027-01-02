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
  fast: { travel: 0.79, cost: 1, kmh: [147, 165], arc: 0.3, exp: 2.0, tunnel: 0, hb: 0.20, ivb: -0.26, color: '#16233f', arrow: '↑' },
  slider: { travel: 0.94, cost: 1.3, bends: [2, 0], kmh: [127, 145], arc: 0.65, exp: 3.6, tunnel: 0.50, hb: -2.35, ivb: 0.85, color: '#2563eb', arrow: '→' },
  change: { travel: 1.13, cost: 1, kmh: [113, 131], arc: 1.4, exp: 3.1, tunnel: 0.44, hb: 1.65, ivb: 1.75, color: '#d97706', arrow: '↓' },
  curve: { travel: 1.09, cost: 1.3, bends: [1.6, 2.8], kmh: [111, 129], arc: 5.2, exp: 1.9, tunnel: 0, hb: -0.68, ivb: 1.35, color: '#16a34a', arrow: '↷' },
  fork: { travel: 0.89, cost: 1.35, bends: [0, 2.6], kmh: [131, 149], arc: 0.35, exp: 4.8, tunnel: 0.62, hb: 0.15, ivb: 2.85, color: '#dc2626', arrow: '⤓' },
};
export const ALL_KINDS = {
  ...KINDS,
  twoSeam: { travel: 0.83, cost: 1.05, bends: [-1.9, 1.4], kmh: [141, 159], arc: 0.45, exp: 2.2, tunnel: 0.25, hb: 1.35, ivb: 0.85, color: '#ea580c', arrow: '↙' },
  cutter: { travel: 0.85, cost: 1.15, bends: [2.0, 0.5], kmh: [139, 156], arc: 0.4, exp: 4.4, tunnel: 0.60, hb: -1.45, ivb: 0.55, color: '#0284c7', arrow: '↘' },
  knuckle: { travel: 1.22, cost: 1.1, bends: [1.7, 1.7], kmh: [97, 113], arc: 3.0, exp: 2.0, tunnel: 0, hb: 0, ivb: 0, wobble: true, color: '#9333ea', arrow: '〰' },
};
export const PITCH_LIST = ['fast', 'twoSeam', 'cutter', 'slider', 'curve', 'change', 'fork', 'knuckle'];
/** What can be thrown to a high cell, one in the middle and a low one, in the order of the gauge. */
export const CHOICE = { 1: ['fast', 'slider', 'change'], 0: ['fast', 'slider', 'curve'], [-1]: ['fast', 'curve', 'fork'] };
/** Off the zone, just past the nearest edge (outside the batter's body at x <= -1.5). other: pick the alternate axis. */
const beyond = (x, y, other) => {
  const pushX = x >= 0 && (other || Math.abs(y) < 0.45);
  if (pushX) return { ball: true, at: { x: Math.max(2, x + 0.55), y: clamp(y, -2, 2) } };
  const dirY = y === 0 ? (other ? -1 : 1) : Math.sign(y);
  return { ball: true, at: { x: clamp(x, -1.45, 2), y: dirY > 0 ? Math.max(2, y + 0.55) : Math.min(-2, y - 0.55) } };
};
const rowOf = (y) => (y > 0.5 ? 1 : y < -0.5 ? -1 : 0);
const isOut = (x, y) => Math.abs(x) > 1.5 || Math.abs(y) > 1.5;
/** Arm-slot pitch movement profile multipliers: overhand boosts vertical drop/ride, sidearm boosts lateral sweep/run. */
export const slotMods = (slot) => slot === 'over' ? { hb: 0.78, ivb: 1.38 } : slot === 'side' ? { hb: 1.48, ivb: 0.68 } : { hb: 1, ivb: 1 };
/** Deterministic batter handedness (~35% LHB like MLB). */
export const batterSide = (idx) => ((Math.abs(Math.floor(idx || 0)) * 7 + 3) % 20) < 7 ? 'L' : 'R';
/** Deterministic pitcher profile (handedness + arm slot) without mutating generated teams.js. */
export function pitcherProfile(key) {
  const s = typeof key === 'string' ? [...key].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) : ((Math.abs(Math.floor(key || 0)) * 2654435761) >>> 0);
  const hand = s % 10 < 3 ? 'L' : 'R'; // ~30% left-handed pitchers like MLB
  const slotRoll = (s >>> 4) % 20;
  const slot = slotRoll < 5 ? 'over' : slotRoll < 16 ? 'three' : 'side';
  return { hand, slot };
}
/** Where it seems to go until it breaks. Matches actual RHP/LHP break direction consistently across all x. */
export function seems(p) {
  const { x, y } = place(p), raw = (ALL_KINDS[p.kind] ?? KINDS.fast).bends;
  if (p.missed || p.slip) return { x, y };
  const [dx, dy] = raw ?? (p.magic ? [1.4, 0.8] : [0, 0]);
  const handDir = p.hand === 'L' ? -1 : 1;
  // Never start a breaking pitch inside the batter's body (x <= -1.4).
  const startX = p.hand === 'L' ? x - dx * handDir : (dx < 0 ? (x < 0 ? x - dx : x + dx) : (x > 0 ? x - dx : x + dx));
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
/** The pitch that comes of holding for t s. Accepts continuous (x, y) coordinates for free-aim borderline pitching. */
export function thrownAt({ x, y }, t, left = 1) {
  const r = rowOf(y);
  const i = MARKS.reduce((best, m, k) => Math.abs(t - m) < Math.abs(t - MARKS[best]) ? k : best, 0), kind = CHOICE[r][i], { travel, kmh } = KINDS[kind];
  const speed = kmh ? Math.round(kmh[0] + (kmh[1] - kmh[0]) * (0.45 + 0.45 * left)) : 145;
  if (t > MARKS[2] + green(left)) return { x: 0, y: 0, kind: 'fast', slip: true, travel: 0.96, kmh: 133 };
  if (Math.abs(t - MARKS[i]) > green(left)) return { x, y, kind, travel, kmh: speed - 4, missed: true, ...beyond(x, y, t > MARKS[0]) };
  if (kind === 'fork') {
    if (y <= -0.5) return { x, y, kind, travel, kmh: speed, ball: true, at: { x, y: Math.min(-2, y - 1) } };
    return { x, y: y - 1, kind, travel, kmh: speed };
  }
  return isOut(x, y) ? { x, y, kind, travel, kmh: speed, ball: true, at: { x, y } } : { x, y, kind, travel, kmh: speed };
}
/**
 * Power-pitch mode (shared by humans & bot AI): continuous (x, y) free-aim + pitch `kind` + hold time `t` for velocity.
 * Longer hold -> faster km/h & shorter travel, higher stamina cost; low stamina (`left`) degrades control & velocity.
 */
export function thrownPower({ x, y }, kind, t, left = 1, rand = Math.random, controlBonus = 0) {
  const spec = ALL_KINDS[kind] ?? KINDS.fast;
  const power = clamp((t - TAP) / (FULL - TAP), 0, 1);
  const slipLine = 0.93 + 0.05 * left + controlBonus * 0.06;
  if (power > slipLine) {
    return { x: 0, y: 0, kind: 'fast', slip: true, travel: 0.92, kmh: 131, power, costScale: 1.3 };
  }
  const [minK, maxK] = spec.kmh ?? [135, 155];
  const fatiguePenalty = (1 - left) * 8;
  // Dramatic velocity control: ease up (power=0 -> -8 km/h, 1.30x travel) vs max gas (power=1 -> +3 km/h, 0.78x travel)
  const kmh = Math.max(82, Math.round((minK - 8) + power * ((maxK + 3) - (minK - 8)) - fatiguePenalty));
  const travel = spec.travel * (1.30 - 0.52 * power) * (1 + (1 - left) * 0.08);
  const costScale = 0.6 + 1.05 * power;
  const wildChance = Math.max(0, (1 - left) * (0.18 + 0.38 * power) - controlBonus);
  const missed = rand() < wildChance;
  if (missed) {
    return { x, y, kind, travel, kmh, power, costScale, missed: true, ...beyond(x, y, rand() < 0.5) };
  }
  if (kind === 'fork') {
    if (y <= -0.5) return { x, y, kind, travel, kmh, power, costScale, ball: true, at: { x, y: Math.min(-2, y - 1) } };
    const dy = y - 1;
    return isOut(x, dy)
      ? { x, y, kind, travel, kmh, power, costScale, ball: true, at: { x, y: dy } }
      : { x, y: dy, kind, travel, kmh, power, costScale };
  }
  return isOut(x, y)
    ? { x, y, kind, travel, kmh, power, costScale, ball: true, at: { x, y } }
    : { x, y, kind, travel, kmh, power, costScale };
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

// ------------------------------------------------------------------ the player bats (unified pitcher AI using thrownPower)
const FAST_KINDS = ['fast', 'twoSeam', 'cutter'];
const OFFSPEED_KINDS = ['slider', 'curve', 'change', 'fork', 'knuckle'];
const EDGE_ANCHORS = [[-1.18, 1.15], [1.18, 1.15], [-1.18, -1.15], [1.18, -1.15], [0, 1.2], [0, -1.2], [-1.2, 0], [1.2, 0]];
const isFast = (k) => FAST_KINDS.includes(k);

/** Smart continuous pitcher AI sharing `thrownPower()` with human players: all 8 pitches, borderline corners, count strategy, tunneling & intentional chase balls. */
function aiPitch({ skill, left, count, fastBase, shows, slow, rand, lastPitch }) {
  const { balls = 0, strikes = 0 } = count ?? {};
  const ahead = strikes >= 2 || (strikes === 1 && balls === 0);
  const behind = balls >= 3 || (balls === 2 && strikes === 0);
  const jitter = () => (rand() - 0.5) * 0.42;

  // 1) Pitch selection: count-aware + tunneling sequence based on lastPitch
  let breakChance = clamp(0.32 + 0.085 * skill + (ahead ? 0.16 : behind ? -0.26 : 0), 0.14, 0.82);
  let kind;
  if (lastPitch && rand() < 0.35 + 0.06 * skill) {
    // Tunneling combos: high heater -> low breaker/change, inside two-seam -> outside slider/cutter, etc.
    if (isFast(lastPitch.kind) && lastPitch.y >= 0.4) kind = one(['fork', 'curve', 'change', 'slider'], rand);
    else if (lastPitch.x <= -0.35) kind = one(['slider', 'cutter', 'fast'], rand);
    else if (lastPitch.x >= 0.55) kind = one(['twoSeam', 'change', 'fast'], rand);
    else kind = one(isFast(lastPitch.kind) ? OFFSPEED_KINDS : FAST_KINDS, rand);
  } else {
    kind = rand() < breakChance ? one(OFFSPEED_KINDS, rand) : one(FAST_KINDS, rand);
  }
  if (lastPitch && kind === lastPitch.kind && rand() < 0.55) {
    kind = one(isFast(kind) ? OFFSPEED_KINDS : FAST_KINDS, rand);
  }

  // 2) Continuous location: center vs borderline corners vs intentional chase ball (especially on 0-2 / 1-2 / 2-2)
  const centerProb = clamp((behind ? 0.34 : 0.24) - 0.032 * skill, 0.05, 0.38);
  const chaseProb = behind ? 0 : ahead ? clamp(0.14 + 0.06 * skill, 0.12, 0.44) : clamp(0.05 + 0.025 * skill, 0.04, 0.18);
  let x, y;
  const roll = rand();
  if (roll < chaseProb) {
    // Deliberate chase pitch just off the borderline (never hits batter on inside!)
    const mode = rand();
    if (kind === 'fork' || mode < 0.45) {
      x = clamp((rand() - 0.4) * 2.2, -1.25, 1.35);
      y = kind === 'fork' ? clamp(-0.9 - rand() * 0.45, -1.35, -0.8) : clamp(-1.62 - rand() * 0.28, -1.9, -1.6);
    } else {
      x = clamp(1.58 + rand() * 0.26, 1.56, 1.85);
      y = clamp(-1.1 + rand() * 2.2, -1.35, 1.35);
    }
  } else if (roll < chaseProb + centerProb) {
    x = clamp((rand() - 0.5) * 0.8, -0.45, 0.45);
    y = clamp((rand() - 0.5) * 0.8, -0.45, 0.45);
  } else if (lastPitch && isFast(lastPitch.kind) && lastPitch.y >= 0.4 && !isFast(kind)) {
    // Tunnel low off a high fastball!
    x = clamp((rand() - 0.5) * 2.4, -1.25, 1.38);
    y = kind === 'fork' ? clamp(-0.2 + rand() * 0.7, -0.25, 0.55) : clamp(-1.25 + rand() * 0.45, -1.38, -0.75);
  } else {
    // Paint any of the 8 borderline corner/edge anchors with continuous jitter
    const [ax, ay] = one(EDGE_ANCHORS, rand);
    x = clamp(ax + jitter(), -1.38, 1.44);
    y = clamp(ay + jitter(), -1.38, 1.44);
    if (kind === 'fork' && y < -0.35 && rand() < 0.65) y += 0.9; // keep most non-chase forks dropping into bottom edge
  }

  // 3) Velocity effort (hold time): smarter & harder with skill, eased behind in count for control
  const powerEffort = clamp(0.45 + 0.08 * skill + (rand() - 0.5) * 0.28 - (behind ? 0.14 : 0), 0.22, 0.9);
  const hold = TAP + (FULL - TAP) * powerEffort;
  const controlBonus = 0.06 * skill + (ahead ? 0.04 : 0);
  const thrown = thrownPower({ x, y }, kind, hold, left, rand, controlBonus);
  // Preserve dramatic bot pace variation (soft change-of-pace vs max gas) scaled to the matchup's `fastBase`
  const spec = ALL_KINDS[thrown.kind] ?? KINDS.fast;
  const travel = fastBase * (1 + 0.8 * (spec.travel / KINDS.fast.travel - 1)) * (1.24 - 0.44 * powerEffort);
  return { ...thrown, travel, shows, slow };
}

const wild = ({ balls, strikes }, base) => (base + 0.1 * balls) / (1 + strikes);
/** A better arm throws harder, uses all 8 pitches with sequencing & borderline control, throws smart chase balls ahead in the count, and hides pitches longer. */
export function throws(team, left, count, rand, lastPitch = null) {
  const arm = mark(team, 'arm');
  const prof = pitcherProfile(team?.id ?? team?.en ?? 0);
  const fastBase = (1 - 0.055 * arm) * (1.30 - 0.12 * left);
  const p = aiPitch({ skill: arm, left, count, fastBase, shows: 0.2 + 0.07 * arm, slow: 0.3 + 0.05 * arm, rand, lastPitch });
  // Match existing pitcher-fatigue contract: tired pitchers miss the zone more often.
  if (!p.ball && rand() < wild(count, 0.10 + 0.26 * (1 - left))) {
    return { ...p, ...prof, missed: true, ...beyond(p.x, p.y, rand() < 0.5) };
  }
  return { ...p, ...prof };
}
/** The batting challenge: unified free-aim AI ramping up speed, tunneling, and borderline painting with each batter. n: which one, from 1. */
export function quicker(n, count, rand, lastPitch = null) {
  const skill = Math.min(5, 0.6 + 0.45 * (n - 1));
  const prof = pitcherProfile(Math.floor((n - 1) / 3));
  const fastBase = Math.max(0.84, 1.32 * 0.96 ** (n - 1));
  const p = aiPitch({ skill, left: 1, count, fastBase, shows: Math.min(0.55, 0.2 + 0.03 * n), slow: Math.min(1, 0.31 + 0.05 * n), rand, lastPitch });
  if (n > 1 && !p.ball && rand() < wild(count, 0.1)) {
    return { ...p, ...prof, missed: true, ...beyond(p.x, p.y, rand() < 0.5) };
  }
  return { ...p, ...prof };
}
