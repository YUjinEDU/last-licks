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

// ------------------------------------------------------------------ a pitch: { x, y, breaks, travel }
// A breaking ball is slower and looks at first as if it went to another cell: a low one comes from the cell above (a curve), a high one from beside (a slider).
export const FAST = 0.62, SLOWER = 1.4;                       // s from the player's hand to the plate; how much longer a breaking ball takes
/** The cell a pitch seems to go to until it breaks. */
export const TURNS = 0.7;                                      // how much of the way it has come when everybody can see that
export const seems = (p) => !p.breaks || !p.x ? { x: p.x, y: p.y } : p.y < 0 ? { x: p.x, y: 1 } : { x: -p.x, y: p.y };

// ------------------------------------------------------------------ the player pitches
const STRAIGHT = 0.36, BREAKING = 0.72, OFF = 0.17, SURE = 0.05;  // the two marks on the gauge, how far from a mark the ball is lost, how near it is perfect
export const MARKS = [STRAIGHT, BREAKING], GOOD = SURE + 0.7 * (OFF - SURE);          // GOOD: further from a mark than this the pitch slips
/** The pitch that comes of letting go at h (0 to 1) of the gauge. Between the marks and past the end it drifts to the middle. */
export function thrownAt({ x, y }, h) {
  const breaks = h > (STRAIGHT + BREAKING) / 2, sure = h >= 1 ? 0 : 1 - clamp((Math.abs(h - (breaks ? BREAKING : STRAIGHT)) - SURE) / (OFF - SURE), 0, 1);
  return sure > 0.3 ? { x, y, breaks, sure, travel: FAST * (breaks ? SLOWER : 1) } : { x: 0, y: 0, breaks: false, sure, slip: h < STRAIGHT ? 'early' : h > BREAKING ? 'late' : 'between', travel: 1 };
}
/** The pitch as his team remembers it. far: it went to the cell opposite the one he let you see. */
export const remember = (thrown, want) => ({ ...thrown, far: !want.hides && !!thrown.x && thrown.x === -want.x && thrown.y === -want.y });
const same = (a, b) => a.x === b.x && a.y === b.y && !a.breaks === !b.breaks;
/** What he waits for: a cell, and a fast or a breaking ball. past: the pitches his team has seen, newest last. */
export function guess(b, strikes, past, rand) {
  const last = past.at(-1), after = last ? past.filter((p, i) => i && same(past[i - 1], last)) : [], knows = 0.2 + 0.1 * b.contact;
  // Whoever always gets the far corner stops showing where he waits.
  const hides = rand() < 0.13 * (b.contact - 1) + 0.14 * past.slice(-4).filter((p) => p.far).length;
  const habit = rand() < knows ? after.at(-1) ?? (rand() < 0.5 ? last : null) : null, seen = past.slice(-6), often = (1 + seen.filter((p) => p.breaks).length) / (2 + seen.length);
  const want = habit?.x ? habit : { x: side(rand), y: side(rand), breaks: rand() < mix(0.5, often, 1.2) };
  // With two strikes most of them only want to touch the ball.
  return strikes === 2 && rand() < 0.3 ? { x: 0, y: 0, breaks: want.breaks, hides: false } : { x: want.x, y: want.y, breaks: !!want.breaks, hides };
}
/** How much earlier (+) or later (-) the ball comes than he waits for, s of the swing. */
export const rushed = (thrown, want) => 0.42 * (FAST * (want.breaks ? SLOWER : 1) - thrown.travel);
/** His swing: { off, x, y }, or null if he lets the ball go. */
export function swing(b, thrown, want, strikes, rand) {
  const eye = clamp(0.06 + 0.075 * b.contact, 0, 0.8), late = clamp(0.02 + 0.06 * b.contact, 0, 0.6), first = seems(thrown), noise = (0.044 - 0.004 * b.contact) * bell(rand);
  if (thrown.slip) return { off: noise * 0.7, x: want.x, y: want.y };
  // He goes from where he waits to where the ball seems to go, and then, if he still can, to where it ends.
  const to = (k) => { if (!want.x) return 0; let v = rand() < eye ? first[k] : want[k]; if (v !== thrown[k] && first[k] !== thrown[k] && rand() < late || rand() > 0.6 + 0.4 * thrown.sure) v = thrown[k]; return v; };
  const x = to('x'), y = to('y');
  if (strikes < 2 && x * thrown.x < 0 && y * thrown.y < 0 && rand() < 0.6) return null;
  return { off: rushed(thrown, want) * (1 - 0.06 * b.contact) + noise, x, y };
}

// ------------------------------------------------------------------ the player bats
const any = (rand) => ({ x: side(rand), y: side(rand) });
/** Their next pitch. n: how many batters this half-inning has had, from 1. shows: how much of the way the ball has come when the page tells the cell; a better arm hides it longer. */
export function throws(team, n, rand) {
  const arm = mark(team, 'arm'), breaks = rand() < 0.14 + 0.06 * arm;
  return { ...any(rand), breaks, travel: Math.max(FAST, (1.04 - 0.06 * arm) * 0.985 ** (n - 1)) * (breaks ? 1.3 : 1), shows: 0.25 + 0.08 * arm };
}
/** The batting challenge: slow and straight at first, quicker with every batter. */
export function quicker(n, rand) {
  const breaks = n > 3 && rand() < 0.3;
  return { ...any(rand), breaks, travel: Math.max(0.66, 1.15 * 0.96 ** (n - 1)) * (breaks ? 1.3 : 1), shows: Math.min(0.65, 0.23 + 0.03 * n) };
}
