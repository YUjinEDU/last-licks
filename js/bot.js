// The other team. It knows four things about itself, each from 1 to 5: contact, power, arm, glove. All its luck comes in through rand().
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, u) => a + (b - a) * u;
const bell = (rand) => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand()), side = (rand) => rand() < 0.5 ? -1 : 1;
const SLOT = [0.2, 0.3, 0.6, 1, 0.6, 0.1, -0.3, -0.6, -0.8];     // the fourth batter is better than the ninth

/** What a team can do: half of it is what it is good at, half how strong it is, so that a team with a better record really is harder to beat. */
export const mark = (team, what) => (team[what] + (team.strength ?? team[what])) / 2;
/** The batter with this number in the order, from 0. */
export const batter = (team, n) => ({ contact: mark(team, 'contact') + SLOT[n % 9], power: mark(team, 'power') + SLOT[n % 9] });
/** The batters of the pitching challenge get better each time through the order. */
export const lineup = (n) => ({ contact: 0.4 + 0.6 * Math.floor(n / 9), power: 1 });
export const room = (b) => Math.max(0.001, 0.0005 + 0.0012 * b.power);          // his room for a home run, s
export const reach = (team) => 0.88 + 0.04 * mark(team, 'glove');

// ------------------------------------------------------------------ a pitch: { x, y, kind, travel, ball, missed, wide }
// x, y: its cell. ball: it ends just off the zone beyond that cell, above or below it, or to the outside if wide. missed: nobody wanted it there, and it shows from the start.
// travel: s from the player's hand to the plate. cost: how much it tires.
export const KINDS = {
  fast: { travel: 0.62, cost: 1 }, slider: { travel: 0.74, cost: 1.3 }, change: { travel: 0.9, cost: 1 }, curve: { travel: 0.87, cost: 1.3 }, fork: { travel: 0.69, cost: 1.6 },
};
/** What can be thrown to a high and to a low cell, in the order of the gauge. */
export const CHOICE = { 1: ['fast', 'slider', 'change'], [-1]: ['fast', 'curve', 'fork'] };
/** Where it crosses the plate, in halves of a cell from the middle: an edge of the zone is at 2. */
export const place = (p) => !p.ball ? { x: p.x, y: p.y } : p.wide ? { x: p.x * 2.6, y: p.y } : { x: p.x, y: p.y * 2.6 };
/** Where it seems to go until it breaks: a curve comes from the cell above, a slider from beside, a fork seems a strike. A changeup is only slow. */
export function seems(p) {
  if (p.missed || p.slip) return place(p);
  return p.kind === 'curve' ? { x: p.x, y: -p.y } : p.kind === 'slider' ? { x: -p.x, y: p.y } : { x: p.x, y: p.y };
}
export const TURNS = 0.7;                                      // how much of the way it has come when everybody can see that

// ------------------------------------------------------------------ the player pitches
export const FULL = 1.2, MARKS = [0.33, 0.66, 0.99], TAP = 0.15; // s until the gauge is full; s to hold for the three pitches; whoever holds shorter than a TAP throws nothing
/** How far from a mark, s, the pitch still goes where it should. left: the strength of the pitcher, from 1 to 0. */
export const green = (left) => 0.055 + 0.045 * left;
/** The pitch that comes of holding for t s. Too short or between two marks it misses the zone, too long it hangs in the middle. */
export function thrownAt({ x, y }, t, left = 1) {
  const i = MARKS.reduce((best, m, k) => Math.abs(t - m) < Math.abs(t - MARKS[best]) ? k : best, 0), kind = CHOICE[y][i], { travel } = KINDS[kind];
  if (t > MARKS[2] + green(left)) return { x: 0, y: 0, kind: 'fast', slip: true, travel: 1 };
  if (Math.abs(t - MARKS[i]) > green(left)) return { x, y, kind, travel, ball: true, missed: true, wide: x > 0 && t > MARKS[0] };
  return { x, y, kind, travel, ...kind === 'fork' && { ball: true } };
}
/** The pitch as his team remembers it. two: it came with two strikes. far: it went to the cell opposite the one he let you see. */
export const remember = (thrown, want, strikes) => ({ ...thrown, two: strikes === 2, far: !want.hides && !!thrown.x && thrown.x === -want.x && thrown.y === -want.y });
const same = (a, b) => a.x === b.x && a.y === b.y && a.kind === b.kind, share = (list, f) => list.filter(f).length / Math.max(4, list.length);
const other = (rand) => rand() < 0.5 ? 'fast' : ['slider', 'change', 'curve', 'fork'][Math.floor(rand() * 4)];
/** What he waits for: a cell and a kind of pitch. past: the pitches his team has seen, newest last. */
export function guess(b, strikes, past, rand) {
  const last = past.at(-1), after = last ? past.filter((p, i) => i && same(past[i - 1], last)) : [], knows = 0.2 + 0.1 * b.contact, seen = past.slice(-6);
  // Whoever always gets the far corner stops showing where he waits.
  const hides = rand() < 0.13 * (b.contact - 1) + 0.2 * past.slice(-4).filter((p) => p.far).length;
  const habit = rand() < knows ? after.at(-1) ?? (rand() < 0.5 ? last : null) : null, kind = habit?.x ? habit.kind : seen.length && rand() < 0.6 ? seen[Math.floor(rand() * seen.length)].kind : other(rand);
  const y = habit?.x ? habit.y : kind === 'fast' ? side(rand) : CHOICE[1].includes(kind) ? 1 : -1, x = habit?.x || side(rand);
  // With two strikes some of them only want to touch the ball.
  return strikes === 2 && rand() < 0.3 ? { x: 0, y: 0, kind, hides: false } : { x, y, kind, hides };
}
/** How much earlier (+) or later (-) the ball comes than he waits for, s of the swing. */
export const rushed = (thrown, want) => 0.42 * (KINDS[want.kind].travel - thrown.travel);
/** His swing: { off, x, y }, or null if he lets the ball go. past: as for guess(). */
export function swing(b, thrown, want, strikes, past, rand) {
  const eye = clamp(0.1 + 0.075 * b.contact, 0, 0.8), late = clamp(0.02 + 0.06 * b.contact, 0, 0.6), first = seems(thrown), noise = (0.044 - 0.004 * b.contact) * bell(rand);
  if (thrown.slip) return { off: noise * 0.7, x: want.x, y: want.y };
  // A ball off the zone: the better he is and the more of them he has seen, the more often he leaves it. One that looks like a strike fools more of them, unless he waits for it.
  if (thrown.ball) { const takes = (0.2 + 0.12 * b.contact) * (thrown.missed || want.kind === thrown.kind ? 1 : 0.5) + 0.9 * Math.max(share(past.slice(-6), (p) => p.ball), strikes === 2 ? share(past.filter((p) => p.two).slice(-4), (p) => p.ball) : 0); if (rand() < takes - (strikes === 2 ? 0.1 : 0)) return null; }
  // He goes from where he waits to where the ball seems to go, and then, if he still can, to where it ends.
  const to = (k) => { if (!want.x) return 0; let v = rand() < eye ? Math.sign(first[k]) : want[k]; if (v !== thrown[k] && Math.sign(first[k]) !== thrown[k] && rand() < late) v = thrown[k]; return v; };
  const x = to('x'), y = to('y');
  if (strikes < 2 && x * thrown.x < 0 && y * thrown.y < 0 && rand() < 0.6) return null;
  return { off: rushed(thrown, want) * (1 - 0.06 * b.contact) + noise, x, y };
}

// ------------------------------------------------------------------ the player bats
/** A pitch of theirs. fast: s of a straight one. missed, bends: how often it misses the zone, and how often it is not a straight one. shows: how much of the way the ball has come when the page tells the cell. */
function theirs(fast, missed, bends, shows, rand) {
  const x = side(rand), y = side(rand), kind = CHOICE[y][rand() < bends ? rand() < 0.6 ? 1 : 2 : 0], out = rand() < missed;
  return { x, y, kind, travel: fast * (1 + 0.8 * (KINDS[kind].travel / KINDS.fast.travel - 1)), shows, ...out ? { ball: true, missed: true, wide: x > 0 && rand() < 0.5 } : kind === 'fork' && { ball: true } };
}
const wild = ({ balls, strikes }, base) => (base + 0.1 * balls) / (1 + strikes);
/** A better arm is quicker, bends more pitches and hides them longer. left: his strength; a tired one is slower and misses more. A ball makes the next one likelier, a strike calms him down. */
export function throws(team, left, count, rand) { const arm = mark(team, 'arm'); return theirs((1 - 0.065 * arm) * (1.12 - 0.12 * left), wild(count, 0.16 + 0.25 * (1 - left)), 0.18 + 0.07 * arm, 0.25 + 0.08 * arm, rand); }
/** The batting challenge: slow and straight at first, quicker with every batter. n: which one, from 1. */
export const quicker = (n, count, rand) => theirs(Math.max(0.66, 1.15 * 0.96 ** (n - 1)), n > 1 ? wild(count, 0.15) : 0, n > 3 ? 0.35 : 0, Math.min(0.65, 0.23 + 0.03 * n), rand);
