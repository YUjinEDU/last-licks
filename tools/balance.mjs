// Plays thousands of games without a page, to see how hard they are and whether some lazy way of playing beats a thoughtful one.
// Usage: node tools/balance.mjs [games] [people|teams|lazy|solo|row]
import { pathToFileURL } from 'node:url';
import * as bot from '../js/bot.js';
import { next, retired, start, tire, total } from '../js/match.js';
import { pitch, place, stand } from '../js/rules.js';
import { SPOTS } from '../js/field.js';
import { TEAMS } from '../js/teams.js';
const rand = () => Math.random(), bell = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

// People. hand: how far their timing is off, s. aim: how far their bat is from where they want it, cells. eye: how often they see in time where a straight ball goes, late: where one goes that breaks.
export const PEOPLE = {
  beginner: { hand: .08, aim: .45, eye: .55, late: .2, pitches: 'any' }, ordinary: { hand: .05, aim: .32, eye: .8, late: .45, pitches: 'reads' },
  good: { hand: .032, aim: .24, eye: .92, late: .7, pitches: 'reads' }, expert: { hand: .022, aim: .18, eye: .97, late: .85, pitches: 'reads' },
};
const one = (list) => list[Math.floor(rand() * list.length)], ROWS = [1, 0, -1], cell = () => ({ x: one(ROWS), y: one(ROWS) });
const ALL = ROWS.flatMap((y) => ROWS.flatMap((x) => bot.CHOICE[y].map((kind) => ({ x, y, kind }))));
/** The cell that is as far as it can be from the one he waits in. */
const far = (s) => s ? { x: -s.x || one([-1, 1]), y: -s.y || one([-1, 1]) } : cell();
const always = (kind) => (s) => { const f = far(s), rows = ROWS.filter((y) => bot.CHOICE[y].includes(kind)); return { x: f.x, y: rows.includes(f.y) ? f.y : one(rows), kind }; };
/** Ways to choose a pitch: a cell and a kind, or a miss on purpose. seen: where he waits, null when he hides it. */
export const PITCHES = {
  any: () => { const c = cell(); return { ...c, kind: one(bot.CHOICE[c.y]) }; },
  // Not where he waits, best above or below it; let him see it come to his bat and break away; not twice the same; and with two strikes let him chase one that drops out.
  reads: (seen, n, past, half) => {
    if (half.strikes === 2 && half.balls < 3 && rand() < .35) return { x: seen?.x ?? one(ROWS), y: -1, kind: 'fork' };
    const last = past.at(-1), worth = (p) => { const first = bot.seems(p); return (seen ? Math.min(2, Math.abs(p.y - seen.y) * 1.2 + Math.max(0, p.x - seen.x)) + (p.kind !== 'fast' && Math.abs(first.y - seen.y) < 1 ? .5 : 0) : p.x || p.y ? 1 : 0) - (last && last.kind === p.kind ? .5 : 0) - (last && last.x === p.x && last.y === p.y ? .5 : 0) + 1.2 * rand(); };
    return ALL.filter((p) => p.kind !== 'fork').map((p) => [worth(p), p]).sort((a, b) => b[0] - a[0])[0][1];
  },
  'far, any': (s) => { const c = far(s); return { ...c, kind: one(bot.CHOICE[c.y]) }; }, 'far, fast': (s) => ({ ...far(s), kind: 'fast' }), 'far, 2nd': (s) => { const c = far(s); return { ...c, kind: bot.CHOICE[c.y][1] }; },
  'all curves': always('curve'), 'all sliders': always('slider'), 'all changeups': always('change'), 'all forks': always('fork'),
  'same fast': () => ({ x: 1, y: -1, kind: 'fast' }), 'middle fast': () => ({ x: 0, y: 0, kind: 'fast' }), 'two in turn': (s, n) => n % 2 ? { x: 1, y: -1, kind: 'curve' } : { x: -1, y: 1, kind: 'fast' },
  'all off': (s) => ({ ...far(s), off: true }), 'off at two strikes': (s, n, past, half) => half.strikes === 2 ? { ...far(s), off: true } : PITCHES.reads(s, n, past, half),
};
function bats(p, t) {
  // The game runs slowly while the ball is near: there is more time to see, and the same slip of the hand is a smaller one on the clock of the game. Not as much smaller as the game is slower, because a slow ball is harder to time. The bat gets nearer to the ball, too.
  const slow = Math.sqrt(t.slow), last = (bot.NEAR - bot.TURNS + (1 - bot.NEAR) / t.slow) * t.travel, off = bell() * p.hand * slow * (t.kind === 'fast' ? 1 : 1.25);
  if (p.bats === 'never') return null; if (p.bats === 'middle') return { off, x: 0, y: 0 }; if (p.bats === 'one cell') return { off, x: 1, y: -1 };
  // The ring helps: whoever has .4 s after it comes up seldom goes to the wrong cell, and half of those who miss the turn see it by the ring if they have .3 s left. Whoever sees nothing stays near the middle.
  const eye = p.eye + (.97 - p.eye) * Math.min(1, Math.max(0, ((bot.TURNS - t.shows) * t.travel + last - .2) / .2)), late = p.late + (1 - p.late) * .5 * Math.min(1, Math.max(0, (last - .15) / .15));
  if (t.ball && rand() < (t.missed ? eye : late)) return null;
  const first = bot.seems(t), end = place(t), get = (k) => (rand() < eye ? first[k] === end[k] || rand() < late ? end[k] : Math.max(-1.5, Math.min(1.5, first[k])) : one([0, 0, 1, -1])) + bell() * p.aim * slow, y = get('y'); return { off, x: p.bats === 'only height' ? p.at ?? .6 : get('x'), y };
}
export function play(mode, them, p, log = {}) {
  let g = start(mode, them), n = 0; const past = [], salt = rand() * 1000;
  while (!g.end && n < 900) {
    n++; const { half } = g, spots = stand(SPOTS, half.batter, salt); let r, t;
    if (g.top) {
      const k = g.seen + half.batter - 1, b = mode === 'pitch' ? bot.lineup(k) : bot.batter(them, k), want = bot.guess(b, half.strikes, past, rand);
      const c = PITCHES[p.pitches](want.hides ? null : want, n, past, half), hold = c.off ? (bot.MARKS[0] + bot.MARKS[1]) / 2 : bot.MARKS[bot.CHOICE[c.y].indexOf(c.kind)]; t = bot.thrownAt(c, hold + bell() * p.hand * .8, g.left.me);
      r = pitch(half, bot.swing(b, t, want, half.strikes, past, rand), t, spots, { homer: t.slip ? .02 : bot.room(b) }); past.push(bot.remember(t, want, half.strikes)); count(log, r);
    } else { t = mode === 'bat' ? bot.quicker(half.batter, half, rand) : bot.throws(them, g.left.them, half, rand); r = pitch(half, bats(p, t), t, spots, mode === 'bat' ? {} : { glove: bot.reach(them) }); count(log.mine ??= {}, r); }
    g = next(tire({ ...g, half: r.half }, (bot.ALL_KINDS[t.kind] ?? bot.KINDS.fast).cost));
  }
  return { g, n };
}
function count(log, { short, out, ball }) { const w = short ? (/^\d/.test(short) && !/B$/.test(short) ? (short.length > 3 ? 'DP' : 'GO') : /^[FLP]\d/.test(short) ? short[0] : short) : out ? 'K' : ball.type; log[w] = (log[w] ?? 0) + 1; }
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, pc = (v) => Math.round(100 * v) + '%';
export function wins(p, teams, N, log) { let w = 0, them = 0, me = 0, n = 0; for (let i = 0; i < N; i++) { const o = play('match', teams[i % teams.length], p, log), t = total(o.g); w += o.g.end === 'win'; them += t.them; me += t.me; n += o.n; } return { win: w / N, them: them / N, me: me / N, n: n / N }; }
export const strong = (k) => TEAMS.filter((t) => t.strength === k);

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const N = +process.argv[2] || 1000, what = process.argv[3];
  if (!what || what === 'people') for (const [who, p] of Object.entries(PEOPLE)) for (const k of [1, 3, 5]) {
    const log = {}, r = wins(p, strong(k), N, log), ends = ['K', 'BB', 'HR', '1B', '2B', '3B', 'GO', 'DP', 'F', 'L', 'P'], tell = (log) => { const all = ends.reduce((s, x) => s + (log[x] ?? 0), 0); return ends.map((x) => x + ' ' + (100 * (log[x] ?? 0) / all).toFixed(0)).join(' '); };
    console.log(who.padEnd(9), 'strength', k, '| wins', pc(r.win).padStart(4), '| runs', r.them.toFixed(1), ':', r.me.toFixed(1), '| pitches', r.n.toFixed(0), '| they:', tell(log), '| I:', tell(log.mine));
  }
  if (!what || what === 'teams') for (const l of ['KBO', 'MLB']) console.log(l, TEAMS.filter((t) => t.league === l).sort((a, b) => a.strength - b.strength).map((t) => t.strength + t.ko + ' ' + ['beginner', 'ordinary'].map((who) => Math.round(100 * wins(PEOPLE[who], [t], N).win)).join('/')).join('  '));
  if (!what || what === 'lazy') for (const k of [1, 5]) {
    const good = PEOPLE.good; console.log('strength', k, 'a good hand that reads:', pc(wins(good, strong(k), N).win), '| pitching', Object.keys(PITCHES).map((s) => { const r = wins({ ...good, pitches: s }, strong(k), N); return `${s} ${pc(r.win)} (${r.them.toFixed(1)})`; }).join(', '), '| batting', ['middle', 'one cell', 'only height', 'never'].map((s) => { const r = wins({ ...good, bats: s }, strong(k), N); return `${s} ${pc(r.win)} (${r.me.toFixed(1)})`; }).join(', '));
  }
  if (!what || what === 'solo') for (const [who, p] of Object.entries(PEOPLE)) {
    const a = Array.from({ length: N }, () => total(play('bat', null, p).g).me).sort((x, y) => x - y), b = Array.from({ length: N * 3 }, () => { const { g } = play('pitch', null, p); return g.end === 'perfect' ? 27 : retired(g); }).sort((x, y) => x - y), lazy = ['middle', 'one cell', 'only height', 'never'].map((bats) => bats + ' ' + mean(Array.from({ length: N }, () => total(play('bat', null, { ...p, bats }).g).me)).toFixed(1)).join(', ');
    console.log(who.padEnd(9), 'bats: mean', mean(a).toFixed(1), 'median', a[N >> 1], 'p90', a[N * .9 | 0], '14+', (100 * a.filter((x) => x > 13).length / N).toFixed(1) + '%', `(${lazy})`, '| in a row: mean', mean(b).toFixed(1), 'median', b[b.length >> 1], 'p90', b[b.length * .9 | 0], '27:', (100 * b.filter((x) => x === 27).length / b.length).toFixed(2) + '%');
  }
  if (!what || what === 'row') for (const who of ['ordinary', 'good']) console.log(who, 'in a row:', Object.keys(PITCHES).map((pitches) => pitches + ' ' + mean(Array.from({ length: N }, () => { const { g } = play('pitch', null, { ...PEOPLE[who], pitches }); return g.end === 'perfect' ? 27 : retired(g); })).toFixed(2)).join(', '));
}
