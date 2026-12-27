// Plays thousands of games without a page, to see how hard they are and whether some lazy way of playing beats a thoughtful one.
// Usage: node tools/balance.mjs [games] [people|teams|lazy|solo|row]
import { pathToFileURL } from 'node:url';
import * as bot from '../js/bot.js';
import { next, retired, start, tire, total } from '../js/match.js';
import { pitch, stand } from '../js/rules.js';
import { SPOTS } from '../js/field.js';
import { TEAMS } from '../js/teams.js';
const rand = () => Math.random(), bell = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand()), side = () => rand() < .5 ? -1 : 1;

// People. hand: how far their timing is off, s. eye: how often they see in time where a straight ball goes, late: where one goes that breaks.
export const PEOPLE = {
  beginner: { hand: .08, eye: .55, late: .2, pitches: 'any' }, ordinary: { hand: .05, eye: .8, late: .45, pitches: 'reads' },
  good: { hand: .032, eye: .92, late: .7, pitches: 'reads' }, expert: { hand: .022, eye: .97, late: .85, pitches: 'reads' },
};
const one = (list) => list[Math.floor(rand() * list.length)], cell = (y = side()) => ({ x: side(), y }), far = (s) => s?.x ? { x: -s.x, y: -s.y } : cell();
const always = (kind) => (s) => { const y = ['slider', 'change'].includes(kind) ? 1 : ['curve', 'fork'].includes(kind) ? -1 : side(); return { x: s?.x ? -s.x : side(), y, kind }; };
/** Ways to choose a pitch: a cell and a kind, or a miss on purpose. seen: the cell of his bat, null when he hides it. */
export const PITCHES = {
  any: () => { const c = cell(); return { ...c, kind: one(bot.CHOICE[c.y]) }; },
  // He goes to the ball he sees. So let him see it where he waits and end it elsewhere, or throw a fast one to the far corner; with two strikes let him chase one that drops out.
  reads: (seen, n, past, half) => {
    if (half.strikes === 2 && half.balls < 3 && rand() < .4) return { x: seen?.x || side(), y: -1, kind: 'fork' };
    if (!seen?.x) { const l = past.at(-1), slow = l ? rand() < (l.kind !== 'fast' ? .35 : .65) : rand() < .5, c = cell(); return { ...c, kind: slow ? one(bot.CHOICE[c.y].slice(1, c.y > 0 ? 3 : 2)) : 'fast' }; }
    if (seen.y > 0 && rand() < .6) return rand() < .6 ? { x: seen.x, y: -1, kind: 'curve' } : { x: -seen.x, y: 1, kind: 'slider' };
    return { x: -seen.x, y: -seen.y, kind: rand() < .7 ? 'fast' : bot.CHOICE[-seen.y][1] };
  },
  'far, any': (s) => { const c = far(s); return { ...c, kind: one(bot.CHOICE[c.y]) }; }, 'far, fast': (s) => ({ ...far(s), kind: 'fast' }), 'far, 2nd': (s) => { const c = far(s); return { ...c, kind: bot.CHOICE[c.y][1] }; },
  'all curves': always('curve'), 'all sliders': always('slider'), 'all changeups': always('change'), 'all forks': always('fork'),
  'same fast': () => ({ x: 1, y: -1, kind: 'fast' }), 'two in turn': (s, n) => n % 2 ? { x: 1, y: -1, kind: 'curve' } : { x: -1, y: 1, kind: 'fast' },
  'all off': (s) => ({ ...far(s), off: true }), 'off at two strikes': (s, n, past, half) => half.strikes === 2 ? { ...far(s), off: true } : PITCHES.reads(s, n, past, half),
};
function bats(p, t) {
  const off = bell() * p.hand * (t.kind === 'fast' ? 1 : 1.25);
  if (p.bats === 'never') return null; if (p.bats === 'middle') return { off, x: 0, y: 0 }; if (p.bats === 'one cell') return { off, x: 1, y: -1 };
  // The ring helps: whoever has .4 s after it comes up seldom takes the wrong cell, and half of those who miss the turn see it by the ring if they have .3 s left.
  const eye = p.eye + (.97 - p.eye) * Math.min(1, Math.max(0, ((1 - t.shows) * t.travel - .2) / .2)), late = p.late + (1 - p.late) * .5 * Math.min(1, Math.max(0, ((1 - bot.TURNS) * t.travel - .15) / .15));
  if (t.ball && rand() < (t.missed ? eye : late)) return null;
  const first = bot.seems(t), get = (k) => rand() < eye ? (first[k] === t[k] || rand() < late ? t[k] : first[k]) : side(); return { off, x: get('x'), y: get('y') };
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
    g = next(tire({ ...g, half: r.half }, bot.KINDS[t.kind].cost));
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
    const good = PEOPLE.good; console.log('strength', k, 'a good hand that reads:', pc(wins(good, strong(k), N).win), '| pitching', Object.keys(PITCHES).map((s) => { const r = wins({ ...good, pitches: s }, strong(k), N); return `${s} ${pc(r.win)} (${r.them.toFixed(1)})`; }).join(', '), '| batting', ['middle', 'one cell', 'never'].map((s) => { const r = wins({ ...good, bats: s }, strong(k), N); return `${s} ${pc(r.win)} (${r.me.toFixed(1)})`; }).join(', '));
  }
  if (!what || what === 'solo') for (const [who, p] of Object.entries(PEOPLE)) {
    const a = Array.from({ length: N }, () => total(play('bat', null, p).g).me).sort((x, y) => x - y), b = Array.from({ length: N * 3 }, () => { const { g } = play('pitch', null, p); return g.end === 'perfect' ? 27 : retired(g); }).sort((x, y) => x - y), lazy = ['middle', 'one cell', 'never'].map((bats) => bats + ' ' + mean(Array.from({ length: N }, () => total(play('bat', null, { ...p, bats }).g).me)).toFixed(1)).join(', ');
    console.log(who.padEnd(9), 'bats: mean', mean(a).toFixed(1), 'median', a[N >> 1], 'p90', a[N * .9 | 0], '14+', (100 * a.filter((x) => x > 13).length / N).toFixed(1) + '%', `(${lazy})`, '| in a row: mean', mean(b).toFixed(1), 'median', b[b.length >> 1], 'p90', b[b.length * .9 | 0], '27:', (100 * b.filter((x) => x === 27).length / b.length).toFixed(2) + '%');
  }
  if (!what || what === 'row') for (const who of ['ordinary', 'good']) console.log(who, 'in a row:', Object.keys(PITCHES).map((pitches) => pitches + ' ' + mean(Array.from({ length: N }, () => { const { g } = play('pitch', null, { ...PEOPLE[who], pitches }); return g.end === 'perfect' ? 27 : retired(g); })).toFixed(2)).join(', '));
}
