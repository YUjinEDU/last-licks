// The three games as plain data: who bats, what the score is, when it is over.
export const fresh = (bases = [false, false, false]) => ({ outs: 0, strikes: 0, balls: 0, runs: 0, bases, book: [], batter: 1 });

/** mode: 'match' (one inning each against a team), 'bat' (score until three outs), 'pitch' (27 batters in a row). */
export const start = (mode, team) => ({ mode, team, inning: 1, top: mode !== 'bat', them: 0, me: 0, seen: 0, half: fresh(), books: [], left: { me: 1, them: 1 } });
/** left: how much strength my pitcher and theirs still have, from 1 to 0. A match is one short inning, so every pitch of it costs more. */
export function tire(g, cost) { const who = g.top ? 'me' : 'them', all = g.mode === 'match' ? 18 : 110; return { ...g, left: { ...g.left, [who]: Math.max(0, g.left[who] - cost / all) } }; }
const rest = ({ me, them }, by) => ({ me: Math.min(1, me + by), them: Math.min(1, them + by) });

/** Runs of both sides right now, the half-inning that is being played included. */
export const total = (g) => g.mode === 'pvp'
  ? { them: g.them, me: g.me }
  : ({ them: g.them + (g.top ? g.half.runs : 0), me: g.me + (g.top ? 0 : g.half.runs) });
/** The game after a play: a hit that wins the last at-bat counts only as many runs as it needs, a home run all of them. */
export function walkOff(g) {
  const over = total(g).me - g.them - 1;
  return g.mode !== 'match' || g.top || over < 1 || g.half.book.at(-1) === 'HR' ? g : { ...g, half: { ...g.half, runs: g.half.runs - over } };
}
export const retired = (g) => (g.inning - 1) * 3 + g.half.outs;

/** Call after every pitch. Gives the same game, the game with the sides changed, or the game with an end. */
export function next(g) {
  const { half, mode } = g, done = half.outs > 2, { them, me } = total(g);
  if (mode === 'bat') return done ? { ...g, end: 'over' } : g;
  if (mode === 'pitch') {
    if (half.runs || half.bases.some(Boolean)) return { ...g, end: 'over' };
    return !done ? g : g.inning === 9 ? { ...g, end: 'perfect' } : { ...g, inning: g.inning + 1, half: fresh(), left: rest(g.left, 0.03), seen: g.seen + 3, books: [...g.books, half.book] };
  }
  if (them - me > 9) return { ...g, end: 'lose', called: true };      // so that nobody has to walk batters for ever
  if (!g.top && me > them) return { ...g, end: 'win' };                 // the last at-bat stops as soon as it is won
  if (!done) return g;
  const books = [...g.books, half.book], extra = fresh([false, g.inning + !g.top > 1, false]);
  if (g.top) return { ...g, them, top: false, half: extra, seen: g.seen + half.batter - 1, books };
  return me < them ? { ...g, end: 'lose' } : { ...g, me, inning: g.inning + 1, top: true, half: extra, left: rest(g.left, 0.3), books };        // even: once more, with a runner on second
}
