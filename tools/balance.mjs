// Plays thousands of games without a page, to see how hard they are and whether some lazy way of playing beats a thoughtful one.
// Usage: node tools/balance.mjs [games] [people|teams|lazy|solo]
import { pathToFileURL } from 'node:url';
import * as bot from '../js/bot.js';
import { next, retired, start, total } from '../js/match.js';
import { pitch, stand } from '../js/rules.js';
import { SPOTS } from '../js/field.js';
import { TEAMS } from '../js/teams.js';
const rand = Math.random, bell = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand()), side = () => rand() < .5 ? -1 : 1;

// People. hand: how far their timing is off, s. eye: how often they see the cell of a straight ball, late: of a breaking one, in time.
export const PEOPLE = {
  beginner: { hand: .08, eye: .55, late: .2, pitches: 'any' }, ordinary: { hand: .05, eye: .8, late: .45, pitches: 'reads' },
  good: { hand: .032, eye: .92, late: .7, pitches: 'reads' }, expert: { hand: .022, eye: .97, late: .85, pitches: 'reads' },
};
const HAND = .85;                                              // s until the gauge is full
/** Ways to choose a pitch. seen: the cell of his bat, null when he hides it. */
export const PITCHES = {
  any: () => ({ x: side(), y: side(), breaks: rand() < .5 }),
  // He goes to the ball he sees. So let him see it where he waits and end it elsewhere, or throw a fast one to the far corner.
  reads: (seen, k, past) => {
    if (!seen || !seen.x) { const l = past.at(-1), b = l ? rand() < (l.breaks ? .35 : .65) : rand() < .5; return { x: side(), y: b ? -1 : side(), breaks: b }; }
    if (seen.y > 0 && rand() < .7) return rand() < .6 ? { x: seen.x, y: -1, breaks: true } : { x: -seen.x, y: 1, breaks: true };
    return { x: -seen.x, y: -seen.y, breaks: rand() < .25 };
  },
  'far, either': (s) => ({ ...(s?.x ? { x: -s.x, y: -s.y } : { x: side(), y: side() }), breaks: rand() < .5 }),
  'same fast': () => ({ x: 1, y: -1, breaks: false }), 'same curve': () => ({ x: 1, y: -1, breaks: true }), 'same slider': () => ({ x: 1, y: 1, breaks: true }),
  'two in turn': (s, k) => k % 2 ? { x: 1, y: -1, breaks: true } : { x: -1, y: 1, breaks: false },
  'far, fast': (s) => s?.x ? { x: -s.x, y: -s.y, breaks: false } : { x: 1, y: -1, breaks: false }, 'far, breaking': (s) => s?.x ? { x: -s.x, y: -s.y, breaks: true } : { x: 1, y: -1, breaks: true },
};
function bats(p, t) {
  const off = bell() * p.hand * (t.breaks ? 1.25 : 1);
  if (p.bats === 'middle') return { off, x: 0, y: 0 }; if (p.bats === 'one cell') return { off, x: 1, y: -1 };
  // The ring helps: whoever has .4 s after it comes up seldom takes the wrong cell, and half of those who miss the turn see it by the ring if they have .3 s left.
  const eye = p.eye + (.97 - p.eye) * Math.min(1, Math.max(0, ((1 - t.shows) * t.travel - .2) / .2)), late = p.late + (1 - p.late) * .5 * Math.min(1, Math.max(0, ((1 - bot.TURNS) * t.travel - .15) / .15));
  const first = bot.seems(t), get = (k) => rand() < eye ? (first[k] === t[k] || rand() < late ? t[k] : first[k]) : side(); return { off, x: get('x'), y: get('y') };
}
export function play(mode, them, p, log = {}) {
  let g = start(mode, them), n = 0; const past = [], salt = rand() * 1000;
  while (!g.end && n < 900) {
    n++; const { half } = g, spots = stand(SPOTS, half.batter, salt); let r;
    if (g.top) {
      const k = g.seen + half.batter - 1, b = mode === 'pitch' ? bot.lineup(k) : bot.batter(them, k), want = bot.guess(b, half.strikes, past, rand);
      const c = PITCHES[p.pitches](want.hides ? null : want, n, past), t = bot.thrownAt(c, bot.MARKS[+c.breaks] + bell() * p.hand * .8 / HAND);
      r = pitch(half, bot.swing(b, t, want, half.strikes, rand), t, spots, { homer: t.slip ? .02 : bot.room(b) }); past.push(bot.remember(t, want));
      const w = r.short ? (/^\d/.test(r.short) && !/B$/.test(r.short) ? (r.short.length > 3 ? 'DP' : 'GO') : /^[FLP]\d/.test(r.short) ? r.short[0] : r.short) : r.out ? 'K' : 'strike'; log[w] = (log[w] ?? 0) + 1;
    } else { const t = mode === 'bat' ? bot.quicker(half.batter, rand) : bot.throws(them, half.batter, rand); r = pitch(half, bats(p, t), t, spots, mode === 'bat' ? {} : { glove: bot.reach(them) }); }
    g = next({ ...g, half: r.half });
  }
  return { g, n };
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, pc = (v) => Math.round(100 * v) + '%';
export function wins(p, teams, N, log) { let w = 0, them = 0, me = 0, n = 0; for (let i = 0; i < N; i++) { const o = play('match', teams[i % teams.length], p, log), t = total(o.g); w += o.g.end === 'win'; them += t.them; me += t.me; n += o.n; } return { win: w / N, them: them / N, me: me / N, n: n / N }; }
export const strong = (k) => TEAMS.filter((t) => t.strength === k);

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const N = +process.argv[2] || 1000, what = process.argv[3];
  if (!what || what === 'people') for (const [who, p] of Object.entries(PEOPLE)) for (const k of [1, 3, 5]) {
    const log = {}, r = wins(p, strong(k), N, log), all = Object.entries(log).filter(([x]) => x !== 'strike').reduce((s, [, v]) => s + v, 0);
    console.log(who.padEnd(9), 'strength', k, '| wins', pc(r.win).padStart(4), '| runs', r.them.toFixed(1), ':', r.me.toFixed(1), '| pitches', r.n.toFixed(0), '|', ['K', 'HR', '1B', '2B', '3B', 'GO', 'DP', 'F', 'L', 'P'].map((x) => x + ' ' + (100 * (log[x] ?? 0) / all).toFixed(0)).join(' '));
  }
  if (!what || what === 'teams') for (const l of ['KBO', 'MLB']) console.log(l, TEAMS.filter((t) => t.league === l).sort((a, b) => a.strength - b.strength).map((t) => t.strength + t.ko + ' ' + ['beginner', 'ordinary'].map((who) => Math.round(100 * wins(PEOPLE[who], [t], N).win)).join('/')).join('  '));
  if (!what || what === 'lazy') for (const k of [1, 5]) {
    const good = PEOPLE.good; console.log('strength', k, 'a good hand that reads:', pc(wins(good, strong(k), N).win), '| pitching', Object.keys(PITCHES).map((s) => { const r = wins({ ...good, pitches: s }, strong(k), N); return `${s} ${pc(r.win)} (${r.them.toFixed(1)})`; }).join(', '), '| batting', ['middle', 'one cell'].map((s) => { const r = wins({ ...good, bats: s }, strong(k), N); return `${s} ${pc(r.win)} (${r.me.toFixed(1)})`; }).join(', '));
  }
  if (!what || what === 'solo') for (const [who, p] of Object.entries(PEOPLE)) {
    const a = Array.from({ length: N }, () => total(play('bat', null, p).g).me).sort((x, y) => x - y), b = Array.from({ length: N * 3 }, () => { const { g } = play('pitch', null, p); return g.end === 'perfect' ? 27 : retired(g); }).sort((x, y) => x - y), m = Array.from({ length: N }, () => total(play('bat', null, { ...p, bats: 'middle' }).g).me);
    console.log(who.padEnd(9), 'bats: mean', mean(a).toFixed(1), 'median', a[N >> 1], 'p90', a[N * .9 | 0], '14+', (100 * a.filter((x) => x > 13).length / N).toFixed(1) + '%', '(always the middle:', mean(m).toFixed(1) + ')', '| in a row: mean', mean(b).toFixed(1), 'median', b[b.length >> 1], 'p90', b[b.length * .9 | 0], '27:', (100 * b.filter((x) => x === 27).length / b.length).toFixed(2) + '%');
  }
}
