import * as bot from './bot.js';
import { CONTACT, direct, ready, setUp, swing, take } from './direct.js';
import { SPOTS } from './field.js';
import { W, lang } from './lang.js';
import { next as turn, retired, start, tire, total, walkOff } from './match.js';
import { IN_A_ROW, RUNS, atLeast, sum } from './real.js';
import { pitch, stand } from './rules.js';
import { Scene } from './scene.js';
import * as sound from './sound.js';
import { TEAMS } from './teams.js';
import { INK, RED, apart, batAt, cellAt, draw, inks, look, mine, moved, over, size } from './view.js';

const $ = (id) => document.getElementById(id), clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const RELEASE = .72, HASTE = 1.9, SWINGS = .1, LATE = .16;   // s until their pitcher lets go; how much faster a play runs than it is drawn; s after the plate until which one can swing, and until it is settled that nobody did
const SLOW = { homer: .45, line: .28, fly: .28 };                 // s that the ball takes to gather speed off the bat; .12 for the others
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, HOME = structuredClone(SPOTS), rand = Math.random, called = (team) => team[lang], now = () => performance.now() / 1000;

const saved = { runs: 0, row: 0, beaten: [], quiet: 0 };                   // the best number of runs, of batters in a row, the teams beaten so far, and 1 if the sound is off
for (const k in saved) try { const v = JSON.parse(localStorage.getItem('licks-' + k)); if (k === 'beaten' ? Array.isArray(v) : v > 0) saved[k] = v; } catch {}
const save = (k, v) => { saved[k] = v; try { localStorage.setItem('licks-' + k, JSON.stringify(v)); } catch {} };

// ------------------------------------------------------------------ the words on the field
function word(text, small = '', good = false) { const e = $('word'); old = false; e.textContent = text; if (small) { const s = document.createElement('small'); s.textContent = small; e.append(s); } e.className = good ? 'good' : text ? '' : 'say'; void e.offsetWidth; e.classList.add('pop'); }
function number(id, v, name, up) { const p = $(id), b = p.firstChild; p.hidden = v === null; p.lastChild.textContent = name; p.classList.toggle('now', up); if (b.textContent === String(v)) return; b.textContent = v; b.className = ''; void b.offsetWidth; if (v) b.className = 'up'; }
function board() {
  const { them, me } = total(g), { outs, strikes, balls, book } = g.half, row = retired(g), left = Math.round(100 * g.left[g.top ? 'me' : 'them']);
  number('them', g.mode === 'match' ? them : null, g.team ? called(g.team) : '', g.top); number('me', g.mode === 'pitch' ? row : me, { match: W.me, bat: W.runs(me), pitch: W.row(row) }[g.mode], !g.top);
  for (const [id, k] of Object.entries({ outs, strikes, balls })) [...$(id).children].forEach((x, i) => x.classList.toggle('on', i < k));
  $('count').ariaLabel = W.count(balls, strikes, outs) + (g.mode === 'bat' ? '' : ', ' + W.strength(left)); $('left').hidden = g.mode === 'bat'; $('left').className = g.top ? 'mine' : ''; $('left').style.setProperty('--left', left + '%');
  $('book').textContent = book.slice(-10).join('  ');
}

// ------------------------------------------------------------------ the game
// mode: 'menu' (a card is up), 'break' (a word between two halves), 'aim' (I choose a cell), 'hold' (the button is down), 'pitch' (the ball is on its way), 'gone' (it went by), 'play'
// soon: the cell of a press that came before its time and still lasts. thumb: whether the player has a touch screen. hint: what to say when the last word has been read.
// Times in a pitch are s from t0. cell: where my next pitch goes, or where my bat is, which can be between the cells. grip: where the thumb was when it came down, and the bat or the cell then. swung: the swing { off, x, y } of whoever bats, null if there is none.
let g = null, mode = 'menu', scene, t0 = 0, ends = 0, held = 0, slow = 0, shake = -9, later, old = false, hint = '', shot = 1, salt = 0, opened = -9;
let past = [], want, thrown, swung, cell = { x: 0, y: 0 }, cross = 0, down = 0, finger = null, grip = null, soon = null, thumb = !matchMedia('(hover: hover)').matches, live = false, colours;
const told = {}, tell = (k, times = 3) => (told[k] = (told[k] ?? 0) + 1) <= times ? W[k] : '';

function begin(kind, team) {
  sound.wake(); if (saved.quiet) sound.sleep();
  document.activeElement?.blur(); g = start(kind, team); salt = rand() * 1000; past = []; scene = null; later = null; away = null; $('menu').hidden = $('card').hidden = true; document.body.classList.remove('away'); document.body.classList.add('live');
  const theirs = team?.color ?? RED, my = team ? mine(theirs) : INK; document.body.style.setProperty('--them', theirs); document.body.style.setProperty('--me', my); colours = [my, theirs];
  board(); pause(...(kind === 'match' ? W.first(called(team)) : W[kind]));
}
function pause(title, small) {
  [inks.field, inks.bat] = g.top ? colours : [...colours].reverse(); if (g.mode === 'bat') [inks.field, inks.bat] = [INK, RED];
  mode = 'break'; soon = null; t0 = now(); ends = 1.7; cell = g.top ? { x: 1, y: -1 } : { x: 0, y: 0 }; for (const k in SPOTS) SPOTS[k] = [...HOME[k]];
  scene = new Scene('live'); live = false; setUp(scene, [1, 2, 3].filter((b) => g.half.bases[b - 1])); breathe(); word(title, small); board();
}
const breathe = () => { for (const p of Object.values(scene.players)) p.breath = true; };

/** The next pitch, or whatever comes instead of it. */
function next(t) {
  if (later) { later.run(); later = null; }       // the player did not wait for the end
  const was = g; g = turn(g);
  if (g.end) return finish();
  if (g.top !== was.top || g.inning !== was.inning && g.mode === 'match') return pause(...(g.top ? W.extra : W.mine(g.them + 1 - g.me)));
  const { half } = g, before = mode === 'break' ? null : scene, beforeT = before && (live ? CONTACT + (t - t0) * HASTE : t - t0), same = before && !live && half.strikes + half.balls > 0;
  Object.assign(SPOTS, stand(HOME, half.batter, salt + g.inning * 40)); live = false; swung = null; old = true; board();
  scene = new Scene('live'); setUp(scene, [1, 2, 3].filter((b) => half.bases[b - 1])); breathe(); if (before) scene.follow(before, beforeT, same);
  if (g.top) {                                    // I pitch. The cell he waits for is painted, unless he is good enough to hide it.
    const k = g.seen + half.batter - 1, who = g.mode === 'pitch' ? bot.lineup(k) : bot.batter(g.team, k); want = { ...bot.guess(who, half.strikes, past, rand), who }; mode = 'aim';
    return say(t, before, want.hides ? tell('blind', 1) || tell('hides', 2) : tell('aim', 2) || g.left.me < .5 && tell('tired', 1) || tell('read', 1) || tell('others', 1) || tell('yellow', 1) || tell(thumb ? 'where' : 'keys', 1));
  }
  cell = { x: 0, y: 0 }; grip = null; const bent = ['slider', 'curve'].includes(thrown?.kind); thrown = g.mode === 'bat' ? bot.quicker(half.batter, half, rand) : bot.throws(g.team, g.left.them, half, rand); cross = RELEASE + thrown.travel; mode = 'pitch';
  windUp(RELEASE); catcher(g.mode === 'bat' ? .15 : .05 + .1 * bot.mark(g.team, 'arm')); fly(RELEASE);          // the catcher gives half of it away, as catchers do; those of the better teams wait longer
  say(t, before, tell(thumb ? 'drag' : 'point', 2) || thrown.missed && tell(thumb ? 'keep' : 'outside', 2) || tell('path', 1) || bent && tell('breaks', 1) || g.mode === 'match' && g.left.them < .5 && tell('tires', 1) || tell('ring', 1) || tell('middle', 1));
}
/** Starts the clock of a pitch. If there is something to say, everybody waits until the last word has been read. */
function say(t, before, text) { hint = text; t0 = t; if (!text) return; if (!before) word('', text); if (before || !g.top) t0 += .8; }
const catcher = (t) => scene.players[2].go(t, t + .3, [15 + 9.5 * thrown.x, -19]);
function windUp(t) {
  scene.players[1].pose(t - .5, t - .18, { lean: -.34, bend: -.45, tall: 1.12, ry: .12 }).pose(t - .18, t + .04, { lean: .3, bend: .95, tall: .92, rx: .05, ry: -.14 }, 'in').pose(t + .12, t + .5, { lean: 0, bend: 0, tall: .94, rx: 0, ry: 0 });
}
function fly(leaves) {
  const c = scene.players[2], home = cross + thrown.travel * .3, { to, high } = over(thrown); ready(scene, cross - .5, cross - .1);
  scene.fly(leaves, cross, to, { trail: false, high, arc: 1, bend: apart(thrown, bot.seems(thrown)) }); scene.fly(cross, home, c, { trail: false }); take(scene, c, home, SPOTS[1]);
}
function hold(s) {
  mode = 'hold'; soon = null; down = s; thrown = cell; catcher(s); word('', tell('hold', 3));
  scene.players[1].pose(s, s + bot.FULL, { lean: -.4, bend: -.5, tall: 1.14, ry: .16 }, 'out');
}
function release(s, h) {
  const leaves = s + .14, p = scene.players[1]; thrown = bot.thrownAt(thrown, h, g.left.me); cross = leaves + thrown.travel; $('word').textContent = '';
  p.pose(s, leaves + .04, { lean: .3, bend: .95, tall: .92, rx: .05, ry: -.14 }, 'in').pose(leaves + .12, leaves + .5, { lean: 0, bend: 0, tall: .94, rx: 0, ry: 0 }); fly(leaves);
  swung = bot.swing(want.who, thrown, want, g.half.strikes, past, rand); if (swung) bring(cross + swung.off); mode = 'pitch'; sound.play.whiff(.5);
}
/** The bat comes round. */
const bring = (t) => swing(scene, t, over(swung));

function press(t, at) {
  const s = t - t0;
  if (['break', 'gone', 'play'].includes(mode)) { soon = at ?? cell; if (s > (mode === 'gone' ? Math.min(ends, cross + .45) : .55)) next(now()); return; }
  if (at && mode !== 'hold') cell = at;
  if (mode === 'aim' && s < 0) t0 = t;                                      // enough read
  if (mode === 'aim') return s < .35 ? soon = cell : hold(s);
  cut(t);
}
/** My swing: when the thumb goes up, or the button or the key goes down. What you see is what counts, so the ball should be over the plate. */
function cut(t) {
  const s = t - t0; if (mode !== 'pitch' || g.top || s < RELEASE + .12 || s > cross + SWINGS) return;              // the ball is still in the pitcher's hand, or long past
  swung = { off: s - cross, ...cell }; settle(s);
}
function lift(t) { soon = null; if (mode !== 'hold') return; const h = t - t0 - down; if (h >= bot.TAP) return release(t - t0, h); drop(); word('', W.tap); }
/** The button is up again, but nothing is thrown. */
function drop() { soon = null; finger = grip = null; if (mode === 'hold') { mode = 'aim'; scene.players[1].rest(now() - t0); } }

/** The swing meets the ball, misses it, or never comes. s: now, on the clock of this pitch. */
function settle(s) {
  const field = g.top, before = g.half.runs, { strikes } = g.half, r = pitch(g.half, swung, thrown, SPOTS, field ? { homer: thrown.slip ? .02 : bot.room(want.who) } : g.mode === 'bat' ? {} : { glove: bot.reach(g.team) });
  g = tire(walkOff({ ...g, half: r.half }), bot.KINDS[thrown.kind].cost); if (field) past.push(bot.remember(thrown, want, strikes));
  const why = !field && !swung && !thrown.ball && tell(thumb ? 'letGo' : 'look') || field && r.ball.type === 'ball' && !thrown.missed && tell('drops', 2) || (thrown.slip ? W.slipped : W.why(thrown, swung, field, r.short in W.hits));
  if (!field && swung) bring(s + .08);
  if (!r.play) {                                  // nothing in play
    mode = 'gone'; ends = Math.max(s, cross) + (r.out ? 1.1 : .75);
    if (r.ball.type === 'foul') { const a = r.ball.turn * Math.PI / 180; scene.fly(s, s + .7, [Math.sin(a) * 190, Math.cos(a) * 190], { arc: 60, leaves: true }); scene.gone = s + .7; sound.play.crack(0); }
    else { if (swung) sound.play.whiff(); sound.play.glove(Math.max(0, cross + .15 - s)); }
    word(r.out ? W.k : { foul: W.foul, ball: W.ball, miss: W.miss, looked: W.strike }[r.ball.type], why, r.ball.type === 'ball' ? !field : field && r.ball.type !== 'foul'); if (r.out && field) sound.play.cheer(.35);
    if (r.out) scene.players.B.pose(s + .2, s + .5, { lean: .25, bend: .5, tall: .9 });
    return board();
  }
  // In play, or a walk. The whole play is known now; the director acts it out, from the moment of contact on.
  const kind = r.ball.type, big = kind === 'homer', at = t0 + s; look(1); scene = direct(r.play, 'live', over(thrown)); look(eased());
  // held: the ball waits while the whole swing of .14 s comes round. Then it leaves slowly, see acted(); a ball that stays in the park does not tell yet whether it is caught.
  mode = 'play'; live = true; $('word').textContent = ''; held = calm || r.walk || field ? 0 : .08; slow = calm || r.walk ? 0 : SLOW[kind] ?? .12; t0 = at + held + .69 * slow; if (big) shake = at + held;
  ends = Math.min(r.walk ? 2 : big ? 2.5 : 2.6, (scene.end - CONTACT) / HASTE - .1);
  if (r.walk) sound.play.glove(); else sound.play.crack(big ? 1 : kind === 'line' || r.ball.hard ? .7 : .2, Math.max(0, held - .02));
  const hit = r.walk ? W.walk : W.hits[r.short], made = g.half.runs - before, outs = r.play.outs.length, good = field ? !hit && !made : !!hit || made > 0;
  const when = r.walk ? .02 : hit && !big ? .35 : big ? .15 : Math.min(ends - .35, (scene.touches.at(-1) - CONTACT) / HASTE);
  later = { at: t0 + when, run() {
    word(!hit ? outs > 1 ? W.dp : W.out : !field ? hit : big ? W.HRagainst : W.hit(hit), [r.short.includes('-') ? r.short : '', why, made ? field ? W.lost(made) : W.scored(made) : ''].filter(Boolean).join(' · '), good);
    if (good) hit ? sound.play.cheer(big ? 1 : r.walk ? .2 : .35 + made * .15) : (sound.play.glove(), field && sound.play.cheer(.3)); else if (!hit) sound.play.glove(); if (made && !field) sound.play.run(Math.min(2, made)); if (made && field) sound.play.over(); board();
  } };
}

/** Drawn time of a play, s after t0: the bat comes round, the ball creeps off it and gathers speed (for the time `slow`, .31 of which is after t0), then everything runs HASTE times as fast as it is drawn. */
function acted(s) {
  const u = slow ? s / slow + .69 : s < 0 ? -1 : 1;
  return CONTACT + (u > 1 ? s * HASTE : u > 0 ? HASTE * slow * (.08 * u + .23 * u ** 4) : held && (s + .69 * slow) * .14 / held);
}

// ------------------------------------------------------------------ the menu and the card at the end
let league = lang === 'ko' ? 'KBO' : 'MLB';
const beaten = (l) => TEAMS.filter((t) => t.league === l && saved.beaten.includes(t.id)).length, list = (l) => TEAMS.filter((t) => t.league === l).sort((a, b) => a.strength - b.strength || a.w / (a.w + a.l) - b.w / (b.w + b.l));
const coming = (l) => list(l).find((t) => !saved.beaten.includes(t.id));
function menu() {
  mode = 'menu'; g = null; $('card').hidden = true; $('menu').hidden = false; $('word').textContent = ''; document.body.classList.remove('live');
  [inks.field, inks.bat] = [INK, RED]; for (const k in SPOTS) SPOTS[k] = [...HOME[k]]; look(1); scene = new Scene('live'); setUp(scene); breathe(); live = false; t0 = now(); shot = 1;
  for (const b of $('tabs').children) { b.ariaPressed = b.value === league; b.firstChild.textContent = W.league[b.value]; b.lastChild.textContent = W.beaten(beaten(b.value), list(b.value).length); }
  const first = coming(league), go = $('go'); go.textContent = first ? W.start(called(first)) : W.all; go.disabled = !first; go.onclick = () => begin('match', first);
  $('teams').replaceChildren(...list(league).map((t) => {
    const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('small'), won = saved.beaten.includes(t.id); b.type = 'button'; b.textContent = called(t); s.textContent = '●'.repeat(t.strength) + '○'.repeat(5 - t.strength); s.ariaLabel = W.power(t.strength); b.append(s);
    b.style.setProperty('--c', t.color); b.classList.toggle('won', won); if (won) b.ariaDescription = W.won; b.onclick = () => begin('match', t); li.append(b); return li;
  }));
  const [bat, throwing] = $('solo').children; bat.lastChild.textContent = W.batBest(saved.runs); throwing.lastChild.textContent = W.pitchBest(saved.row);
}
for (const b of $('tabs').children) b.onclick = () => { league = b.value; menu(); };
for (const b of $('solo').children) b.onclick = () => begin(b.value);

/** Keeps a win or a record, also when the player leaves in the middle. Says whether it was a new one. */
function keep() {
  const { them, me } = total(g), key = g.mode === 'bat' ? 'runs' : 'row', r = g.mode === 'bat' ? me : retired(g);
  if (g.mode !== 'match') return r > saved[key] && (save(key, r), true);
  if (!g.top && me > them && !saved.beaten.includes(g.team.id)) save('beaten', [...saved.beaten, g.team.id]);
}
function finish() {
  const { them, me } = total(g), card = $('card'), record = keep(), put = (title, line, say, tip, more, then) => { card.querySelector('h2').textContent = title; $('line').textContent = line; $('say').textContent = say; $('tip').textContent = tip; $('more').textContent = more; $('more').onclick = () => seen() && then(); };
  mode = 'menu'; opened = now(); $('word').textContent = ''; document.body.classList.remove('live');
  if (g.mode === 'match') {
    const won = g.end === 'win', { team } = g, then = won ? coming(team.league) : team;
    put(won ? W.win : W.lose, `${called(team)} ${them} : ${me} ${W.me}`, `${called(team)}: ${team[lang === 'ko' ? 'factKo' : 'factEn']}`, g.called ? W.called : won ? W.beatenSo(W.league[team.league], beaten(team.league), list(team.league).length) : W.tip[Math.floor(rand() * W.tip.length)], !then ? W.all : won ? W.next(called(then)) : W.again, () => then ? begin('match', then) : menu());
  } else {
    const bat = g.mode === 'bat', r = bat ? me : retired(g), real = bat ? RUNS : IN_A_ROW;
    put(bat ? W.score(r) : W.pitchTitle(r), '', (bat ? W.batSaid : W.pitchSaid)(r, atLeast(real, r), sum(real)), record ? W.record : bat ? W.batBest(saved.runs) : W.pitchBest(saved.row), W.again, () => begin(g.mode));
  }
  card.classList.toggle('won', g.end === 'win' || g.end === 'perfect'); $('keys').textContent = [...g.books, g.half.book].map((b) => b.join(' ')).join('  |  '); card.hidden = false; $('more').focus(); g.end === 'win' || g.end === 'perfect' ? sound.play.cheer(1) : sound.play.over();
}
/** The last press of the game must not press a button of the card that comes up under it. */
function seen() { return now() - opened > .7; }
$('back').onclick = () => { if (seen()) { menu(); land(); } };
const land = () => $('go').focus({ preventScroll: true });
let asked = -9;
$('quit').onclick = () => { $('quit').textContent = W.quit; if (now() - asked < 2.5) { asked = -9; later = null; keep(); menu(); return land(); } asked = now(); $('quit').textContent = W.sure; $('quit').blur(); setTimeout(() => { $('quit').textContent = W.quit; }, 2500); };

// ------------------------------------------------------------------ frame and hands
let last = 0;
const eased = () => shot * shot * (3 - 2 * shot);
/** What the zone shows now. */
function plate(s) {
  if (['menu', 'break'].includes(mode) || shot > .5) return null;
  const alpha = 1 - 2 * shot, way = mode === 'pitch' ? (s - RELEASE) / thrown?.travel : 1;
  if (!g.top) return { alpha, bat: swung ?? cell, ball: way < thrown.shows ? null : way < bot.TURNS && !thrown.missed ? bot.seems(thrown) : thrown };          // a ring where the ball is going, as soon as a good eye could tell
  const came = swung && s > cross + swung.off - .14, bat = came || live ? swung : want;
  return { alpha, bat: want.hides && bat === want ? null : bat, hides: want.hides && bat === want, ball: mode === 'aim' ? cell : thrown, gauge: ['aim', 'hold'].includes(mode) && { t: mode === 'hold' ? s - down : 0, row: (mode === 'hold' ? thrown : cell).y, left: g.left.me } };
}
function frame() {
  requestAnimationFrame(frame);
  const t = mode === 'menu' ? now() : away ?? now(), dt = Math.min(.05, t - last); last = t; let s = t - t0;
  if (later && t >= later.at) { const l = later; later = null; l.run(); }
  if (old && s > (hint ? 0 : .5)) { old = false; word('', hint); }
  if (mode === 'aim' && soon) { cell = soon; if (s >= .35) hold(s); }
  if (mode === 'hold' && s - down >= bot.FULL) release(down + bot.FULL, bot.FULL);
  const due = cross + (g?.top && swung ? swung.off : LATE);
  if (mode === 'pitch' && s >= due) settle(due); else if (['play', 'gone', 'break'].includes(mode) && s > ends) next(t);
  s = t - t0; const to = mode === 'menu' || mode === 'play' && s > 0 ? 1 : 0; shot += clamp(to - shot, -dt / .35, dt / .3); look(calm ? to : eased());
  const at = live ? acted(s) : s, near = live && slow ? Math.sin(Math.PI * clamp(s / slow + .69)) * slow * .6 : 0;          // the picture comes a little closer while the ball is slow
  draw(scene.frame(at, live ? Math.max(CONTACT, at) : at), calm ? 0 : clamp(.35 - (t - shake)) * (t > shake), plate(s), near && { by: 1 + near, at: scene.ballAt(CONTACT).xy });
}
addEventListener('resize', () => { size(); look(eased()); });
/** The clock stands while nobody looks: it is moved on by the time away. A button that was down is up again without a pitch, and a pitch of theirs starts once more. */
let away = null, woke = -9;
const leave = () => { away ??= now(); drop(); document.body.classList.add('away'); }, back = () => { if (away === null) return; t0 += now() - away; if (later) later.at += now() - away; if (mode === 'pitch' && !g.top) t0 = Math.max(t0, now()); away = null; woke = now(); document.body.classList.remove('away'); };
document.body.dataset.away = W.paused;
document.addEventListener('visibilitychange', () => document.hidden ? leave() : back());
addEventListener('blur', leave); addEventListener('focus', back);

const free = (e) => mode === 'menu' || e.target.closest?.('nav'), mouse = (e) => e.pointerType === 'mouse', at = (e) => g.top ? cellAt(e.clientX, e.clientY, !mouse(e)) : batAt(e.clientX, e.clientY);
/** The press that brings the player back to the page is not a pitch or a swing. */
const waking = () => { back(); return now() - woke < .3; };
// My bat: a mouse carries it and a click swings. A thumb would cover it, so the bat moves along with a thumb that is anywhere on the screen, and swings when it is lifted.
addEventListener('pointerdown', (e) => {
  if (free(e) || e.button) return; e.preventDefault(); if (waking()) return; thumb = !mouse(e); if (mode !== 'hold') finger = e.pointerId;
  grip = null; if (thumb && !g.top) { if (mode !== 'pitch') press(e.timeStamp / 1000); carry(e); } else { press(e.timeStamp / 1000, at(e)); if (thumb && g.top) grip = { x: e.clientX, y: e.clientY, bat: at(e) }; }
});
/** A thumb that pressed the wrong cell slides to the right one before it is lifted: more than half a cell counts. */
function slide(e) {
  grip ??= { x: e.clientX, y: e.clientY, bat: cell }; const by = moved({ x: 0, y: 0 }, e.clientX - grip.x, e.clientY - grip.y), to = (k) => clamp(grip.bat[k] + Math.round(by[k]), -1, 1), x = to('x'), y = to('y');
  if (x !== cell.x || y !== cell.y) { thrown = cell = { x, y }; catcher(e.timeStamp / 1000 - t0); }
}
function carry(e) { if (!thumb) return cell = batAt(e.clientX, e.clientY); if (e.pointerId !== finger) return; grip ??= { x: e.clientX, y: e.clientY, bat: cell }; cell = moved(grip.bat, e.clientX - grip.x, e.clientY - grip.y); }
addEventListener('pointermove', (e) => { if (free(e)) return; if (!g.top) { if (mode === 'pitch') carry(e); } else if (mode === 'aim' && !soon) cell = at(e); else if (mode === 'hold' && thumb && e.pointerId === finger) slide(e); });
addEventListener('pointerup', (e) => { if (e.pointerId !== finger) return; finger = null; if (thumb && g && !g.top) cut(e.timeStamp / 1000); lift(e.timeStamp / 1000); });
addEventListener('pointercancel', (e) => { if (e.pointerId === finger) drop(); });
addEventListener('contextmenu', (e) => { if (mode !== 'menu') e.preventDefault(); });
addEventListener('touchmove', (e) => { if (mode !== 'menu') e.preventDefault(); }, { passive: false });
const WAYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }, key = (e) => ['Space', 'Enter'].includes(e.code) && !free(e);
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && mode !== 'menu') return e.repeat || $('quit').click();
  if (mode === 'menu' && !$('card').hidden && e.target === document.body && ['Space', 'Enter'].includes(e.code)) return $('more').click();
  if (mode !== 'menu' && WAYS[e.code]) { e.preventDefault(); const to = (k) => clamp(Math.round(cell[k]) + WAYS[e.code]['xy'.indexOf(k)], -1, 1); cell = { x: to('x'), y: to('y') }; }
  if (mode !== 'menu' && e.code === 'Digit0') cell = { x: 0, y: 0 };
  if (!key(e)) return; e.preventDefault(); if (!e.repeat && !waking()) press(e.timeStamp / 1000); });
addEventListener('keyup', (e) => { if (key(e)) { e.preventDefault(); lift(e.timeStamp / 1000); } });
const label = () => { $('sound').textContent = saved.quiet ? W.soundOff : W.soundOn; }; label();
$('sound').onclick = () => { save('quiet', saved.quiet ? 0 : 1); label(); if (saved.quiet) sound.sleep(); else sound.wake(); if (mode !== 'menu') $('sound').blur(); };

size(); menu(); frame();
export const peek = () => ({ mode, t: now() - t0, cross, thrown, want, swung, cell, g, shot, down, soon });        // for the browser check
