import * as bot from './bot.js';
import { CONTACT, direct, ready, setUp, swing, take } from './direct.js';
import { SPOTS } from './field.js';
import { W, lang } from './lang.js';
import { next as turn, retired, start, tire, total, walkOff } from './match.js';
import { IN_A_ROW, RUNS, atLeast, sum } from './real.js';
import * as net from './net.js';
import * as pvpClient from './pvpClient.js';
import { applyGame, sanitizeRecords } from './records.js';
import { createRng, dailySeed, randomSeed, utcDayKey } from './rng.js';
import { HOMER, pitch, stand } from './rules.js';
import { Scene } from './scene.js';
import { COSMETICS, SKILLS, batHomerScale, batSizeScale, pitchCostScale, pitchGreenScale, pitchHealAmount, throwWithSkill, viewPitchWithSkill } from './skills.js';
import * as sound from './sound.js';
import { TEAMS } from './teams.js';
import { createPanel } from './ui.js';
import { INK, RED, apart, batAt, cellAt, draw, inks, look, mine, moved, over, setNightMode, setPitcherCam, size, spawnCelebration } from './view.js';

const $ = (id) => document.getElementById(id), clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const RELEASE = .72, HASTE = 1.9, SWINGS = .095, LATE = .16;   // s until their pitcher lets go; how much faster a play runs than it is drawn; forgiving mobile swing window; s until settled
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, HOME = structuredClone(SPOTS), called = (team) => team[lang], now = () => performance.now() / 1000;
const buzz = (ms = 12) => { if (!calm && thumb && navigator.vibrate) try { navigator.vibrate(ms); } catch {} };
/** Guard against Android WebView PointerEvent.timeStamp clock skew vs performance.now(). */
const evTime = (e) => { const ts = e.timeStamp / 1000, n = now(); return Number.isFinite(ts) && Math.abs(ts - n) < 2 ? ts : n; };
let rand = Math.random, challengeSession = null, challengeInputs = [], isDailyRun = false;
let skillUses = { bat: 0, pitch: 0 }, skillArmed = null;
let cheer = 0, bannerText = '', bannerUntil = 0, speedUntil = 0;
let selectedKind = null, pitcherView = false;
let pvp = null, pvpDeadline = 0, pvpDuration = 15000, emoteTimer = null;

const setPvpStatus = (txt, deadline = null, duration = null) => {
  $('pvp-text').textContent = txt;
  $('pvp-status').hidden = false;
  if (deadline) { pvpDeadline = deadline; pvpDuration = duration || 15000; }
};
const EMOTE_ICON = { nice: '👍', wow: '😱', fire: '🔥', gg: '🤝' };
function showEmote(who, id) {
  const el = $('emote-pop');
  el.textContent = `${who}: ${EMOTE_ICON[id] || ''} ${W.emotes[id] || ''}`;
  el.hidden = false;
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  clearTimeout(emoteTimer);
  emoteTimer = setTimeout(() => { el.hidden = true; }, 2200);
}
for (const b of $('emote-bar').children) {
  b.onclick = () => { if (pvp) pvpClient.sendPvp({ type: 'pvp_emote', id: b.dataset.e }); };
}

const setBanner = (text, sec = 2.6, boost = 0.8) => { bannerText = text; bannerUntil = now() + sec; cheer = Math.max(cheer, boost); };
function showSpeed(thrown) {
  if (!thrown?.kmh) return;
  const el = $('speed-badge');
  el.textContent = `${thrown.kmh} km/h · ${W.kinds[thrown.kind] || thrown.kind}`;
  el.hidden = false;
  speedUntil = now() + 2.2;
}
function renderPitchBar() {
  const bar = $('pitch-bar'), camBtn = $('cam-btn');
  const show = g && mode !== 'menu' && g.top;
  bar.hidden = !show;
  camBtn.hidden = !show;
  camBtn.textContent = pitcherView ? W.camPitcher : W.camCatcher;
  camBtn.classList.toggle('on', pitcherView);
  if (!show) return;
  const choices = [null, ...bot.PITCH_LIST];
  bar.replaceChildren(...choices.map((k) => {
    const b = document.createElement('button');
    b.type = 'button';
    const spec = k ? bot.ALL_KINDS[k] : null;
    b.textContent = k ? `${W.kinds[k]} ${spec?.arrow || ''}`.trim() : W.pitchAuto;
    if (spec?.color) b.style.setProperty('--pc', spec.color);
    b.ariaPressed = String(selectedKind === k);
    b.onclick = () => { selectedKind = k; renderPitchBar(); };
    return b;
  }));
}
$('cam-btn').onclick = () => {
  pitcherView = !pitcherView;
  setPitcherCam(pitcherView && !!g?.top);
  renderPitchBar();
};

const saved = { runs: 0, row: 0, beaten: [], quiet: 0 };                   // the best number of runs, of batters in a row, the teams beaten so far, and 1 if the sound is off
for (const k in saved) try { const v = JSON.parse(localStorage.getItem('licks-' + k)); if (k === 'beaten' ? Array.isArray(v) : v > 0) saved[k] = v; } catch {}
const save = (k, v) => { saved[k] = v; try { localStorage.setItem('licks-' + k, JSON.stringify(v)); } catch {} };
let records = sanitizeRecords((() => { try { return JSON.parse(localStorage.getItem('licks-records-v1')); } catch { return null; } })(), saved);
function saveRecords(nextRec) {
  records = sanitizeRecords(nextRec);
  saved.runs = records.batBest; saved.row = records.pitchBest; saved.beaten = [...records.beaten];
  try {
    localStorage.setItem('licks-records-v1', JSON.stringify(records));
    localStorage.setItem('licks-runs', JSON.stringify(saved.runs));
    localStorage.setItem('licks-row', JSON.stringify(saved.row));
    localStorage.setItem('licks-beaten', JSON.stringify(saved.beaten));
  } catch {}
}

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
// Times in a pitch are s from t0, on the clock of clock(). cell: where my next pitch goes, or where my bat is, which can be between the cells. grip: where the thumb was when it came down, and the bat or the cell then. swung: the swing { off, x, y } of whoever bats, null if there is none.
let g = null, mode = 'menu', scene, t0 = 0, ends = 0, held = 0, shake = -9, later, old = false, hint = '', shot = 1, salt = 0, opened = -9;
let past = [], want, thrown, swung, cell = { x: 0, y: 0 }, cross = 0, down = 0, finger = null, grip = null, soon = null, thumb = !matchMedia('(hover: hover)').matches, live = false, colours;
const told = {}, tell = (k, times = 3) => (told[k] = (told[k] ?? 0) + 1) <= times ? W[k] : '';

let cutinTimer = null;
function showCutIn(skillId) {
  const sk = SKILLS[skillId];
  if (!sk) return;
  const el = $('cutin');
  el.style.setProperty('--sk-bg', sk.bg);
  $('cutin-icon').innerHTML = sk.svg;
  $('cutin-name').textContent = W.skillName[skillId];
  $('cutin-desc').textContent = W.skillDesc[skillId];
  el.hidden = false;
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  sound.play.skill();
  setBanner(W.skillArmed(W.skillName[skillId]), 2.6, 0.9);
  clearTimeout(cutinTimer);
  cutinTimer = setTimeout(() => { el.hidden = true; }, 1100);
}

function updateSkillBtn() {
  const btn = $('skill-btn');
  if (!g || mode === 'menu' || (g.mode !== 'match' && g.mode !== 'pvp')) { btn.hidden = true; return; }
  const role = g.top ? 'pitch' : 'bat';
  const id = records.loadout?.[role] || (role === 'bat' ? 'hawk' : 'steel');
  const sk = SKILLS[id];
  const left = pvp ? (pvp.state.skillsLeft?.[pvp.state.meIndex]?.[role] ?? 0) : skillUses[role];
  const canArm = left > 0 && (g.top ? ['aim', 'break'].includes(mode) : ['pitch', 'break'].includes(mode) && !pvp?.wait);
  btn.hidden = false;
  btn.style.setProperty('--sk-accent', sk.accent);
  btn.classList.toggle('armed', skillArmed === id);
  btn.disabled = !canArm && skillArmed !== id;
  const label = skillArmed === id ? W.skillArmed(W.skillName[id]) : left > 0 ? W.skillReady(W.skillName[id]) : W.skillUsed;
  btn.innerHTML = `<span class="sk-ico">${sk.svg}</span><span>${label}</span>`;
}
$('skill-btn').onclick = () => {
  if (!g || mode === 'menu') return;
  const role = g.top ? 'pitch' : 'bat';
  const id = records.loadout?.[role] || (role === 'bat' ? 'hawk' : 'steel');
  if (skillArmed === id) { skillArmed = null; updateSkillBtn(); return; }
  const left = pvp ? (pvp.state.skillsLeft?.[pvp.state.meIndex]?.[role] ?? 0) : skillUses[role];
  if (left <= 0) return;
  skillArmed = id;
  if (!g.top && mode === 'pitch' && thrown && id === 'hawk') {
    thrown = viewPitchWithSkill(thrown, 'hawk');
  }
  showCutIn(id);
  setPitcherCam(pitcherView && mePitching);
  updateSkillBtn(); renderPitchBar();
};

function begin(kind, team, session = null, daily = false) {
  sound.wake(); if (saved.quiet) sound.sleep();
  panel.close();
  pvp = null; $('pvp-status').hidden = true; $('emote-bar').hidden = true;
  setNightMode(records.stadiumTheme === 'night');
  challengeSession = session; challengeInputs = []; isDailyRun = !!daily;
  skillUses = kind === 'match' ? { bat: 1, pitch: 1 } : { bat: 0, pitch: 0 }; skillArmed = null;
  rand = createRng(session?.seed ?? (daily ? dailySeed(kind) : randomSeed()));
  document.activeElement?.blur(); g = start(kind, team); salt = rand() * 1000; past = []; scene = null; later = null; away = null; $('menu').hidden = $('card').hidden = true; document.body.classList.remove('away'); document.body.classList.add('live');
  const theirs = team?.color ?? RED, my = team ? mine(theirs) : INK; document.body.style.setProperty('--them', theirs); document.body.style.setProperty('--me', my); colours = [my, theirs];
  board(); updateSkillBtn(); pause(...(kind === 'match' ? W.first(called(team)) : daily ? [W.dailyTag, W[kind][1]] : W[kind]));
}
async function startSolo(kind, daily = false) {
  const st = net.getState();
  if (st.online && st.signedIn) {
    try { const session = await net.startChallenge(kind, { daily }); if (session?.seed) return begin(kind, undefined, session, daily); } catch {}
  }
  begin(kind, undefined, null, daily);
}
function pause(title, small) {
  [inks.field, inks.bat] = g.top ? colours : [...colours].reverse(); if (g.mode === 'bat') [inks.field, inks.bat] = [INK, RED];
  inks.batStick = !g.top ? (COSMETICS[records.batTheme]?.color ?? null) : null;
  setPitcherCam(pitcherView && g.top);
  mode = 'break'; soon = null; t0 = now(); ends = 1.7; cell = g.top ? { x: 1, y: -1 } : { x: 0, y: 0 }; for (const k in SPOTS) SPOTS[k] = [...HOME[k]];
  scene = new Scene('live'); live = false; setUp(scene, [1, 2, 3].filter((b) => g.half.bases[b - 1])); breathe(); word(title, small); board(); updateSkillBtn(); renderPitchBar();
}
const breathe = () => { for (const p of Object.values(scene.players)) p.breath = true; };

/** s since t0. Slow-motion applies ONLY in casual single-player ('match'); challenges ('bat') and PvP run at true 1x speed. */
const clock = (t) => mode === 'pitch' && !g.top && g.mode === 'match' ? bot.slowed(t - t0, cross - (1 - bot.NEAR) * thrown.travel, cross + SWINGS, thrown.slow) : t - t0;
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
  cell = { x: 0, y: 0 }; grip = null; const bent = ['slider', 'curve'].includes(thrown?.kind); thrown = g.mode === 'bat' ? bot.quicker(half.batter, half, rand) : bot.throws(g.team, g.left.them, half, rand);
  if (skillArmed === 'hawk') thrown = viewPitchWithSkill(thrown, 'hawk');
  cross = RELEASE + thrown.travel; mode = 'pitch'; updateSkillBtn();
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
  const spec = bot.ALL_KINDS[thrown.kind] ?? bot.KINDS.fast;
  const tint = thrown.fireball ? '#ef4444' : thrown.magic ? '#8b5cf6' : (spec.color || null);
  scene.fly(leaves, cross, to, {
    trail: true,
    high,
    arc: spec.arc ?? 1,
    bend: apart(thrown, bot.seems(thrown)),
    curveExp: thrown.magic ? 5.2 : (spec.exp ?? 3.5),
    wobble: !!spec.wobble,
    tint,
  });
  scene.fly(cross, home, c, { trail: false }); take(scene, c, home, SPOTS[1]);
}
function hold(s) {
  mode = 'hold'; soon = null; down = s; thrown = cell; catcher(s); word('', tell('hold', 3)); buzz(10);
  scene.players[1].pose(s, s + bot.FULL, { lean: -.4, bend: -.5, tall: 1.14, ry: .16 }, 'out');
}
function release(s, h) {
  const leaves = s + .14, p = scene.players[1];
  const useSkill = g.top && skillArmed && (pvp || skillUses.pitch > 0);
  if (pvp) {
    const sentSkill = !!useSkill;
    skillArmed = null; updateSkillBtn();
    pvpClient.sendPvp({ type: 'pvp_pitch', x: thrown.x, y: thrown.y, hold: Math.min(bot.FULL, h), useSkill: sentSkill, kind: selectedKind });
    pvp.wait = 'swing'; setPvpStatus(W.pvpWaitSwing);
    mode = 'pvp_wait'; sound.play.whiff(.5);
    return;
  }
  if (g.mode === 'pitch') challengeInputs.push({ x: thrown.x, y: thrown.y, hold: Math.min(bot.FULL, h), kind: selectedKind });
  const activePitchSkill = useSkill ? skillArmed : null;
  if (activePitchSkill) { skillUses.pitch--; skillArmed = null; }
  const useKind = selectedKind;
  thrown = (activePitchSkill || useKind)
    ? throwWithSkill(thrown, h, g.left.me, activePitchSkill, useKind, rand)
    : bot.thrownAt(thrown, h, g.left.me);
  if (activePitchSkill) thrown._skill = activePitchSkill;
  if (pitchHealAmount(activePitchSkill) > 0) g = { ...g, left: { ...g.left, me: Math.min(1, g.left.me + pitchHealAmount(activePitchSkill)) } };
  showSpeed(thrown);
  cross = leaves + thrown.travel; $('word').textContent = '';
  p.pose(s, leaves + .04, { lean: .3, bend: .95, tall: .92, rx: .05, ry: -.14 }, 'in').pose(leaves + .12, leaves + .5, { lean: 0, bend: 0, tall: .94, rx: 0, ry: 0 }); fly(leaves);
  swung = bot.swing(want.who, thrown, want, g.half.strikes, past, rand);
  if ((activePitchSkill === 'magic' || activePitchSkill === 'fireball') && swung && !thrown.slip) {
    // Magic & Fireball sharply fool AI batter timing & location
    swung = { off: swung.off + (swung.off >= 0 ? 0.048 : -0.048), x: swung.x + (rand() < 0.5 ? 0.55 : -0.55), y: swung.y + 0.55 };
  }
  if (swung) bring(cross + swung.off); mode = 'pitch'; sound.play.whiff(.5); updateSkillBtn();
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
  const s = clock(t); if (mode !== 'pitch' || g.top || s < RELEASE + .12 || s > cross + SWINGS) return;              // the ball is still in the pitcher's hand, or long past
  swung = { off: s - cross, ...cell }; settle(s, t);
}
function lift(t) { soon = null; if (mode !== 'hold') return; const h = t - t0 - down; if (h >= bot.TAP) return release(t - t0, h); drop(); word('', W.tap); }
/** The button is up again, but nothing is thrown. */
function drop() { soon = null; finger = grip = null; if (mode === 'hold') { mode = 'aim'; scene.players[1].rest(now() - t0); } }

/** The swing meets the ball, misses it, or never comes. s: now, on the clock of this pitch, which runs at its normal speed again from here on. t: the real time. */
function settle(s, t) {
  t0 = t - s;
  if (pvp) {
    const useSkill = !g.top && !!skillArmed;
    skillArmed = null; updateSkillBtn();
    pvpClient.sendPvp({ type: 'pvp_swing', swing: swung ? { off: swung.off, x: swung.x, y: swung.y } : null, useSkill });
    mode = 'pvp_wait';
    return;
  }
  if (g.mode === 'bat') challengeInputs.push(swung ? { off: swung.off, x: swung.x, y: swung.y } : null);
  const activeBatSkill = !g.top && skillArmed && skillUses.bat > 0 ? skillArmed : null;
  if (activeBatSkill) { skillUses.bat--; skillArmed = null; }
  const field = g.top, before = g.half.runs, { strikes } = g.half, r = pitch(g.half, swung, thrown, SPOTS, field ? { homer: thrown.slip ? .02 : bot.room(want.who) } : g.mode === 'bat' ? {} : { glove: bot.reach(g.team), homer: HOMER * batHomerScale(activeBatSkill, g.half), batScale: batSizeScale(activeBatSkill) });
  const pitchCost = (bot.ALL_KINDS[thrown.kind] ?? bot.KINDS.fast).cost * (thrown.costScale ?? 1) * pitchCostScale(thrown._skill);
  g = tire(walkOff({ ...g, half: r.half }), pitchCost); if (field) past.push(bot.remember(thrown, want, strikes));
  updateSkillBtn();
  const why = !field && !swung && !thrown.ball && tell(thumb ? 'letGo' : 'look') || field && r.ball.type === 'ball' && !thrown.missed && tell('drops', 2) || (thrown.slip ? W.slipped : W.why(thrown, swung, field, r.short in W.hits));
  if (!field && swung) bring(s + .08);
  if (!r.play) {                                  // nothing in play
    mode = 'gone'; ends = Math.max(s, cross) + (r.out ? 1.1 : .75);
    if (r.ball.type === 'foul') { const a = r.ball.turn * Math.PI / 180; scene.fly(s, s + .7, [Math.sin(a) * 190, Math.cos(a) * 190], { arc: 60, leaves: true }); scene.gone = s + .7; sound.play.crack(0); }
    else { if (swung) sound.play.whiff(); sound.play.glove(Math.max(0, cross + .15 - s)); }
    word(r.out ? W.k : { foul: W.foul, ball: W.ball, miss: W.miss, looked: W.strike }[r.ball.type], why, r.ball.type === 'ball' ? !field : field && r.ball.type !== 'foul'); if (r.out && field) { sound.play.cheer(.35); setBanner(W.k, 2.0, 0.7); }
    if (r.out) scene.players.B.pose(s + .2, s + .5, { lean: .25, bend: .5, tall: .9 });
    return board();
  }
  // In play, or a walk. The whole play is known now; the director acts it out, from the moment of contact on.
  const kind = r.ball.type, big = kind === 'homer', at = t0 + s; look(1); scene = direct(r.play, 'live', over(thrown)); look(eased());
  // held: the ball waits while the whole swing of .14 s comes round.
  mode = 'play'; live = true; $('word').textContent = ''; held = calm || r.walk ? 0 : (field ? .02 : .08) + (big ? .04 : 0); t0 = at + held;
  if (big) {
    shake = t0;
    const meters = Math.round(124 + Math.random() * 24);
    setBanner(W.hrDist(meters), 3.4, 1.0);
    sound.play.organ();
    if (!calm) spawnCelebration('homer');
  }
  ends = Math.min(r.walk ? 2 : big ? 2.5 : 2.6, (scene.end - CONTACT) / HASTE - .1);
  if (r.walk) sound.play.glove(); else { sound.play.crack(big ? 1 : kind === 'line' || r.ball.hard ? .7 : .2, field ? 0 : held - .02); buzz(big ? 35 : 16); }
  const hit = r.walk ? W.walk : W.hits[r.short], made = g.half.runs - before, outs = r.play.outs.length, good = field ? !hit && !made : !!hit || made > 0;
  const when = r.walk ? .02 : hit && !big ? .35 : big ? .15 : Math.min(ends - .35, (scene.touches.at(-1) - CONTACT) / HASTE);
  later = { at: t0 + when, run() {
    const headline = !hit ? outs > 1 ? W.dp : W.out : !field ? hit : big ? W.HRagainst : W.hit(hit);
    word(headline, [r.short.includes('-') ? r.short : '', why, made ? field ? W.lost(made) : W.scored(made) : ''].filter(Boolean).join(' · '), good);
    if (good) { setBanner(headline, 2.2, big ? 1.0 : 0.75); hit ? sound.play.cheer(big ? 1 : r.walk ? .2 : .35 + made * .15) : (sound.play.glove(), field && sound.play.cheer(.3)); } else if (!hit) sound.play.glove(); if (made && !field) sound.play.run(Math.min(2, made)); if (made && field) sound.play.over(); board();
  } };
}

// ------------------------------------------------------------------ the menu and the card at the end
let league = lang === 'ko' ? 'KBO' : 'MLB';
const beaten = (l) => TEAMS.filter((t) => t.league === l && saved.beaten.includes(t.id)).length, list = (l) => TEAMS.filter((t) => t.league === l).sort((a, b) => a.strength - b.strength || a.w / (a.w + a.l) - b.w / (b.w + b.l));
const coming = (l) => list(l).find((t) => !saved.beaten.includes(t.id));
function refreshBar() {
  $('pts').textContent = W.points(records.points);
  const st = net.getState();
  const titleTag = records.title && records.title !== 'rookie' && W.titleName[records.title] ? `[${W.titleName[records.title]}] ` : '';
  $('auth-btn').textContent = st.signedIn && st.user?.nickname ? `${titleTag}${st.user.nickname}` : W.loginBtn;
}
function menu() {
  mode = 'menu'; g = null; setPitcherCam(false); setNightMode(records.stadiumTheme === 'night'); $('card').hidden = true; $('menu').hidden = false; $('word').textContent = ''; $('speed-badge').hidden = true; $('pitch-bar').hidden = true; $('cam-btn').hidden = true; $('emote-bar').hidden = true; document.body.classList.remove('live');
  refreshBar();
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
for (const b of $('solo').children) b.onclick = () => startSolo(b.value, false);
for (const b of $('daily').children) b.onclick = () => startSolo(b.value, true);

/** Keeps a win or a record, also when the player leaves in the middle. Says whether it was a new one. */
function keep() {
  const { them, me } = total(g), key = g.mode === 'bat' ? 'runs' : 'row', r = g.mode === 'bat' ? me : retired(g);
  const { next: nextRec, summary } = applyGame(records, g, { pitchCount: challengeInputs.length });
  const isNew = g.mode !== 'match' && r > saved[key];
  saveRecords(nextRec);
  if (g.mode !== 'match') return { isNew, earned: summary.earned };
  if (!g.top && me > them && !saved.beaten.includes(g.team.id)) save('beaten', [...saved.beaten, g.team.id]);
  return { isNew: false, earned: summary.earned };
}
function finish() {
  const { them, me } = total(g), card = $('card'), { isNew: record, earned } = keep(), put = (title, line, say, tip, more, then) => { card.querySelector('h2').textContent = title; $('line').textContent = line; $('say').textContent = say; $('tip').textContent = tip; $('gain').textContent = earned ? W.earned(earned) : ''; $('more').textContent = more; $('more').onclick = () => seen() && then(); };
  mode = 'menu'; opened = now(); $('word').textContent = ''; document.body.classList.remove('live');
  if (g.mode === 'match') {
    const won = g.end === 'win', { team } = g, then = won ? coming(team.league) : team;
    lastShareText = `⚾ ${W.title}\n${won ? '🏆' : '🔥'} ${called(team)} ${them} : ${me} ${W.me}\nhttps://last-licks-kr-26.web.app`;
    put(won ? W.win : W.lose, `${called(team)} ${them} : ${me} ${W.me}`, `${called(team)}: ${team[lang === 'ko' ? 'factKo' : 'factEn']}`, g.called ? W.called : won ? W.beatenSo(W.league[team.league], beaten(team.league), list(team.league).length) : W.tip[Math.floor(rand() * W.tip.length)], !then ? W.all : won ? W.next(called(then)) : W.again, () => then ? begin('match', then) : menu());
    net.syncRecords(records).then((synced) => { if (synced) saveRecords(synced); }).catch(() => {});
  } else {
    const bat = g.mode === 'bat', r = bat ? me : retired(g), real = bat ? RUNS : IN_A_ROW, endedMode = g.mode, wasDaily = isDailyRun;
    lastShareText = `⚾ ${W.title} · ${wasDaily ? `${W.dailyTag} (${utcDayKey()}) ` : ''}${bat ? W.bats : W.pitches}\n🔥 ${bat ? W.score(r) : W.pitchTitle(r)}\nhttps://last-licks-kr-26.web.app`;
    put(bat ? W.score(r) : W.pitchTitle(r), '', (bat ? W.batSaid : W.pitchSaid)(r, atLeast(real, r), sum(real)), record ? W.record : bat ? W.batBest(saved.runs) : W.pitchBest(saved.row), W.again, () => startSolo(endedMode, wasDaily));
    const session = challengeSession, inputs = [...challengeInputs];
    challengeSession = null; challengeInputs = [];
    if (session?.sessionId) {
      net.submitChallenge(session.sessionId, inputs).then((res) => {
        if (res?.user?.records) saveRecords(res.user.records);
        if (res?.ranked) $('gain').textContent = `${earned ? W.earned(earned) + ' · ' : ''}${W.rankSaved}`;
      }).catch(() => {});
    } else if (net.getState().online && !net.getState().signedIn) {
      $('gain').textContent = `${earned ? W.earned(earned) + ' · ' : ''}${W.rankNeedLogin}`;
    }
  }
  card.classList.toggle('won', g.end === 'win' || g.end === 'perfect'); $('keys').textContent = [...g.books, g.half.book].map((b) => b.join(' ')).join('  |  '); card.hidden = false; $('more').focus();
  if (g.end === 'win' || g.end === 'perfect') { sound.play.cheer(1); if (!calm) spawnCelebration('win'); } else sound.play.over();
}
let lastShareText = '';
async function shareResult() {
  if (!lastShareText) return;
  const btn = $('share-btn');
  try {
    if (navigator.share) { await navigator.share({ text: lastShareText }); return; }
    await navigator.clipboard.writeText(lastShareText);
    btn.textContent = W.copied;
    setTimeout(() => { btn.textContent = W.shareBtn; }, 2000);
  } catch {
    prompt(W.shareBtn, lastShareText);
  }
}
$('share-btn').onclick = () => seen() && shareResult();
/** The last press of the game must not press a button of the card that comes up under it. */
function seen() { return now() - opened > .7; }
$('back').onclick = () => { if (seen()) { menu(); land(); } };
const land = () => $('go').focus({ preventScroll: true });
let asked = -9;
$('quit').onclick = () => {
  $('quit').textContent = W.quit;
  if (now() - asked < 2.5) {
    asked = -9; later = null;
    if (pvp) { pvpClient.sendPvp({ type: 'pvp_forfeit' }); pvp = null; $('pvp-status').hidden = true; menu(); return land(); }
    keep(); menu(); return land();
  }
  asked = now(); $('quit').textContent = W.sure; $('quit').blur(); setTimeout(() => { $('quit').textContent = W.quit; }, 2500);
};

// ------------------------------------------------------------------ Realtime 1v1 PvP bridge
function syncPvpGame(st) {
  const meIdx = st.meIndex, oppIdx = meIdx === 0 ? 1 : 0;
  const mePitching = st.pitcherIndex === meIdx;
  const opp = st.players[oppIdx];
  g = {
    mode: 'pvp',
    team: { id: 'pvp', ko: opp.nickname, en: opp.nickname, color: RED },
    inning: st.inning,
    top: mePitching,
    them: st.scores[oppIdx],
    me: st.scores[meIdx],
    seen: 0,
    half: st.half,
    books: [],
    left: { me: st.left[meIdx], them: st.left[oppIdx] },
  };
  [inks.field, inks.bat] = g.top ? colours : [...colours].reverse();
  inks.batStick = !g.top ? (COSMETICS[records.batTheme]?.color ?? null) : (opp.batColor ?? null);
  board();
}

function enterPvpTurn(st) {
  syncPvpGame(st);
  const meIdx = st.meIndex, mePitching = st.pitcherIndex === meIdx;
  live = false; swung = null; old = false;
  scene = new Scene('live'); setUp(scene, [1, 2, 3].filter((b) => st.half.bases[b - 1])); breathe();
  if (mePitching) {
    want = { x: 0, y: 0, kind: 'fast', hides: true, who: { contact: 3, power: 3 } };
    cell = { x: 0, y: 0 }; t0 = now(); mode = 'aim';
    pvp.wait = null; setPvpStatus(`${st.inning}${st.top ? '▲' : '▼'} · ${W.pvpYourPitch}`);
  } else {
    pvp.wait = 'pitch'; mode = 'pvp_wait';
    setPvpStatus(`${st.inning}${st.top ? '▲' : '▼'} · ${W.pvpWaitPitch}`);
  }
  $('emote-bar').hidden = false;
  setPitcherCam(pitcherView && mePitching);
  updateSkillBtn(); renderPitchBar();
}

pvpClient.onPvpMessage((msg) => {
  if (msg.type === 'match_start' || msg.type === 'match_rejoin') {
    sound.wake(); if (saved.quiet) sound.sleep();
    panel.close();
    setNightMode(records.stadiumTheme === 'night');
    pvp = { state: msg.state, wait: null };
    if (msg.turnDeadline) { pvpDeadline = msg.turnDeadline; pvpDuration = msg.turnDurationMs || 15000; }
    skillArmed = null; later = null; away = null;
    $('menu').hidden = $('card').hidden = true;
    document.body.classList.remove('away'); document.body.classList.add('live');
    colours = [INK, RED]; document.body.style.setProperty('--them', RED); document.body.style.setProperty('--me', INK);
    enterPvpTurn(msg.state);
  } else if (msg.type === 'pitch_thrown' && pvp) {
    pvp.state = msg.state;
    if (msg.turnDeadline) { pvpDeadline = msg.turnDeadline; pvpDuration = msg.turnDurationMs || 9000; }
    syncPvpGame(msg.state);
    showSpeed(msg.thrown);
    if (msg.pitcherSkill) showCutIn(msg.pitcherSkill);
    const meBatting = msg.state.batterIndex === msg.state.meIndex;
    if (meBatting) {
      pvp.wait = null;
      cell = { x: 0, y: 0 }; grip = null; swung = null;
      thrown = viewPitchWithSkill(msg.thrown, skillArmed);
      cross = RELEASE + thrown.travel; t0 = now(); mode = 'pitch';
      scene = new Scene('live'); setUp(scene, [1, 2, 3].filter((b) => msg.state.half.bases[b - 1])); breathe();
      windUp(RELEASE); catcher(0.15); fly(RELEASE);
      setPvpStatus(`${msg.state.inning}${msg.state.top ? '▲' : '▼'} · ${W.pvpYourBat}`);
      updateSkillBtn();
    }
  } else if (msg.type === 'pitch_result' && pvp) {
    pvp.state = msg.state;
    if (msg.turnDeadline) { pvpDeadline = msg.turnDeadline; pvpDuration = msg.turnDurationMs || 15000; }
    const ev = msg.event;
    if (ev.batterSkill) showCutIn(ev.batterSkill);
    syncPvpGame(msg.state);
    if (ev.play) {
      const big = ev.ball?.type === 'homer';
      look(1); scene = direct(ev.play, 'live', over(ev.thrown)); look(eased());
      mode = 'play'; live = true; t0 = now();
      if (big) { shake = t0; setBanner(W.hrDist(Math.round(124 + Math.random() * 24)), 3.2, 1.0); sound.play.organ(); if (!calm) spawnCelebration('homer'); }
      ends = Math.min(ev.walk ? 1.8 : 2.3, (scene.end - CONTACT) / HASTE);
      const hit = ev.walk ? W.walk : W.hits[ev.short];
      word(hit || (ev.play.outs.length > 1 ? W.dp : W.out), '', !!hit);
      if (big) sound.play.cheer(1); else sound.play.crack(hit ? .7 : .2);
    } else {
      mode = 'gone'; t0 = now(); ends = 1.1;
      word(ev.out ? W.k : { foul: W.foul, ball: W.ball, miss: W.miss, looked: W.strike }[ev.ball?.type] || '', '', ev.out);
    }
  } else if (msg.type === 'pvp_emote' && pvp) {
    const sender = pvp.state.players.find((p) => p.uid === msg.fromUid);
    showEmote(sender?.nickname || '?', msg.id);
  } else if (msg.type === 'opponent_disconnected' && pvp) {
    setPvpStatus(W.pvpOppDC);
  } else if (msg.type === 'opponent_reconnected' && pvp) {
    enterPvpTurn(pvp.state);
  } else if (msg.type === 'match_end' && pvp) {
    const st = msg.state, meIdx = st.meIndex, oppIdx = meIdx === 0 ? 1 : 0;
    const won = st.winnerIndex === meIdx;
    const opp = st.players[oppIdx];
    const card = $('card');
    mode = 'menu'; opened = now(); pvp = null; pvpDeadline = 0; $('pvp-status').hidden = true; $('skill-btn').hidden = true; $('emote-bar').hidden = true;
    document.body.classList.remove('live');
    card.querySelector('h2').textContent = won ? W.win : W.lose;
    $('line').textContent = `${opp.nickname} ${st.scores[oppIdx]} : ${st.scores[meIdx]} ${W.me}`;
    $('say').textContent = st.endReason === 'forfeit' && won ? W.pvpForfeit : '';
    let eloText = '';
    if (msg.elo) {
      const myDelta = won ? msg.elo.gain : -msg.elo.loss;
      const myMmr = won ? msg.elo.winnerMmr : msg.elo.loserMmr;
      eloText = W.mmrChange(myDelta, myMmr);
    }
    $('tip').textContent = eloText;
    $('gain').textContent = W.earned(won ? 30 : 10);
    lastShareText = `⚾ ${W.title} · ${st.mode === 'ranked' ? W.rankedTab : '1:1 PvP'}\n${won ? '🏆' : '🔥'} ${opp.nickname} ${st.scores[oppIdx]} : ${st.scores[meIdx]} ${W.me}${eloText ? ' · ' + eloText : ''}\nhttps://last-licks-kr-26.web.app`;
    $('keys').textContent = '';
    $('more').textContent = W.pvpBtn;
    $('more').onclick = () => { if (seen()) { menu(); panel.showPvp(); } };
    card.classList.toggle('won', won);
    card.hidden = false; $('more').focus();
    won ? sound.play.cheer(1) : sound.play.over();
    net.initNet().then(() => { const u = net.getState().user; if (u?.records) saveRecords(u.records); }).catch(() => {});
  }
});

// ------------------------------------------------------------------ frame and hands
let last = 0;
const eased = () => shot * shot * (3 - 2 * shot);
/** What the zone shows now. Previews (incoming pitch ring & batter guess band) are ONLY shown in casual 'match' mode; challenges & PvP are pure skill with no previews. */
function plate(s) {
  if (['menu', 'break', 'pvp_wait'].includes(mode) || shot > .5) return null;
  const alpha = 1 - 2 * shot, way = mode === 'pitch' ? (s - RELEASE) / thrown?.travel : 1;
  const isPro = g.mode !== 'match';
  const effectiveTurns = thrown?.turns ?? bot.TURNS;
  if (!g.top) {
    const showRing = !isPro || skillArmed === 'hawk' || thrown?.hawk;
    const ball = !showRing ? null : way < thrown.shows ? null : way < effectiveTurns && !thrown.missed ? bot.seems(thrown) : thrown;
    return { alpha, bat: swung ?? cell, batScale: batSizeScale(skillArmed), activeSkill: skillArmed, ball };
  }
  const came = swung && s > cross + swung.off - .14, bat = came || live ? swung : want;
  const hideGuess = isPro && !came && !live;
  return {
    alpha,
    bat: hideGuess || (want.hides && bat === want) ? null : bat,
    hides: !isPro && want.hides && bat === want,
    ball: mode === 'aim' ? cell : (isPro ? null : thrown),
    gauge: ['aim', 'hold'].includes(mode) && { t: mode === 'hold' ? s - down : 0, row: (mode === 'hold' ? thrown : cell).y, left: g.left.me, greenScale: pitchGreenScale(skillArmed), activeSkill: skillArmed, selectedKind },
  };
}
function frame() {
  requestAnimationFrame(frame);
  const t = mode === 'menu' ? now() : away ?? now(), dt = Math.min(.05, t - last); last = t; let s = clock(t);
  if (cheer > 0) cheer = Math.max(0, cheer - dt * 0.45);
  if (pvp && pvpDeadline) {
    const pct = clamp((pvpDeadline - Date.now()) / Math.max(1000, pvpDuration), 0, 1);
    $('pvp-timer').style.setProperty('--pct', `${Math.round(pct * 100)}%`);
  }
  if (speedUntil && t >= speedUntil) { speedUntil = 0; $('speed-badge').hidden = true; }
  if (later && t >= later.at) { const l = later; later = null; l.run(); }
  if (old && s > (hint ? 0 : .5)) { old = false; word('', hint); }
  if (mode === 'aim' && soon) { cell = soon; if (s >= .35) hold(s); }
  if (mode === 'hold' && s - down >= bot.FULL) release(down + bot.FULL, bot.FULL);
  const due = cross + (g?.top && swung ? swung.off : LATE);
  if (mode === 'pitch' && s >= due) settle(due, t);
  else if (['play', 'gone', 'break'].includes(mode) && s > ends) {
    if (pvp) enterPvpTurn(pvp.state);
    else next(t);
  }
  s = clock(t); const to = mode === 'menu' || mode === 'play' && s > 0 ? 1 : 0; shot += clamp(to - shot, -dt / .35, dt / .3); look(calm ? to : eased());
  const at = !live ? s : CONTACT + (s < 0 ? s * (g?.top ? 0 : .14 / held) : s * HASTE);
  const scoreNow = g ? total(g) : { them: 0, me: 0 };
  const stadiumInfo = {
    time: t, dt, cheer, calm,
    pvp: !!pvp,
    mode: g?.mode ?? 'menu',
    inning: g?.inning ?? 1,
    top: g?.top ?? true,
    them: scoreNow.them,
    me: scoreNow.me,
    row: g ? retired(g) : 0,
    balls: g?.half?.balls ?? 0,
    strikes: g?.half?.strikes ?? 0,
    outs: g?.half?.outs ?? 0,
    pitcherLeft: g ? g.left[g.top ? 'me' : 'them'] : 1,
    banner: t < bannerUntil ? bannerText : '',
  };
  draw(scene.frame(at, live ? Math.max(CONTACT, at) : at), calm ? 0 : clamp(.35 - (t - shake)) * (t > shake), plate(s), stadiumInfo);
}
addEventListener('resize', () => { size(); look(eased()); });
/** The clock stands while nobody looks (single-player only; PvP stays live so multi-tab testing and online timers never freeze). */
let away = null, woke = -9;
const leave = () => { if (pvp) return; away ??= now(); drop(); document.body.classList.add('away'); }, back = () => { if (away === null) return; t0 += now() - away; if (later) later.at += now() - away; if (mode === 'pitch' && !g.top) t0 = Math.max(t0, now()); away = null; woke = now(); document.body.classList.remove('away'); };
document.body.dataset.away = W.paused;
document.addEventListener('visibilitychange', () => document.hidden ? leave() : back());
addEventListener('blur', leave); addEventListener('focus', back);

const free = (e) => mode === 'menu' || mode === 'pvp_wait' || e.target.closest?.('nav') || e.target.closest?.('#skill-btn') || e.target.closest?.('#cam-btn') || e.target.closest?.('#pitch-bar') || e.target.closest?.('#emote-bar'), mouse = (e) => e.pointerType === 'mouse', at = (e) => g.top ? cellAt(e.clientX, e.clientY, !mouse(e)) : batAt(e.clientX, e.clientY);
/** The press that brings the player back to the page is not a pitch or a swing. */
const waking = () => { back(); return now() - woke < .3; };
// My bat: mouse carries + click swings. On touch: one-thumb drag+release OR two-thumb (1st thumb aims, 2nd thumb taps to swing!).
addEventListener('pointerdown', (e) => {
  if (free(e) || e.button) return;
  e.preventDefault();
  if (waking()) return;
  thumb = !mouse(e);
  const t = evTime(e);
  // Two-thumb batting support: while 1st thumb aims the bat, tapping anywhere with a 2nd thumb swings immediately!
  if (thumb && g && !g.top && mode === 'pitch' && finger !== null && e.pointerId !== finger) {
    cut(t);
    return;
  }
  if (mode !== 'hold') finger = e.pointerId;
  grip = null;
  if (thumb && !g.top) {
    if (mode !== 'pitch') press(t);
    carry(e);
  } else {
    press(t, at(e));
    if (thumb && g.top) grip = { x: e.clientX, y: e.clientY, bat: at(e) };
  }
});
/** A thumb that pressed the wrong cell slides to the right one before it is lifted: more than half a cell counts. */
function slide(e) {
  grip ??= { x: e.clientX, y: e.clientY, bat: cell }; const by = moved({ x: 0, y: 0 }, e.clientX - grip.x, e.clientY - grip.y), to = (k) => clamp(grip.bat[k] + Math.round(by[k]), -1, 1), x = to('x'), y = to('y');
  if (x !== cell.x || y !== cell.y) { thrown = cell = { x, y }; catcher(evTime(e) - t0); buzz(6); }
}
function carry(e) { if (!thumb) return cell = batAt(e.clientX, e.clientY); if (e.pointerId !== finger) return; grip ??= { x: e.clientX, y: e.clientY, bat: cell }; cell = moved(grip.bat, e.clientX - grip.x, e.clientY - grip.y); }
// Never let free(e) swallow pointermove/pointerup once a field drag (`finger`) is already in progress!
addEventListener('pointermove', (e) => {
  const activeDrag = finger !== null && e.pointerId === finger;
  if (!activeDrag && free(e)) return;
  if (!g) return;
  if (!g.top) { if (mode === 'pitch') carry(e); }
  else if (mode === 'aim' && !soon) cell = at(e);
  else if (mode === 'hold' && thumb && e.pointerId === finger) slide(e);
});
addEventListener('pointerup', (e) => {
  if (e.pointerId !== finger) return;
  finger = null;
  const t = evTime(e);
  if (thumb && g && !g.top) cut(t);
  lift(t);
});
addEventListener('pointercancel', (e) => { if (e.pointerId === finger) drop(); });
addEventListener('contextmenu', (e) => { if (mode !== 'menu') e.preventDefault(); });
addEventListener('touchmove', (e) => { if (mode !== 'menu' && !e.target.closest?.('#pitch-bar')) e.preventDefault(); }, { passive: false });
const WAYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }, key = (e) => ['Space', 'Enter'].includes(e.code) && !free(e);
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && mode === 'menu' && panel.isOpen()) return panel.close();
  if (e.code === 'Escape' && mode !== 'menu') return e.repeat || $('quit').click();
  if (mode === 'menu' && !$('card').hidden && e.target === document.body && ['Space', 'Enter'].includes(e.code)) return $('more').click();
  if (mode !== 'menu' && WAYS[e.code]) { e.preventDefault(); const to = (k) => clamp(Math.round(cell[k]) + WAYS[e.code]['xy'.indexOf(k)], -1, 1); cell = { x: to('x'), y: to('y') }; }
  if (mode !== 'menu' && e.code === 'Digit0') cell = { x: 0, y: 0 };
  if (!key(e)) return; e.preventDefault(); if (!e.repeat && !waking()) press(e.timeStamp / 1000); });
addEventListener('keyup', (e) => { if (key(e)) { e.preventDefault(); lift(e.timeStamp / 1000); } });
const label = () => { $('sound').textContent = saved.quiet ? W.soundOff : W.soundOn; }; label();
$('sound').onclick = () => { save('quiet', saved.quiet ? 0 : 1); label(); if (saved.quiet) sound.sleep(); else sound.wake(); if (mode !== 'menu') $('sound').blur(); };

const panel = createPanel({
  getRecords: () => records,
  setRecords: (r) => { saveRecords(r); if (mode === 'menu') menu(); },
  onAuthChange: () => { if (mode === 'menu') refreshBar(); },
});
$('stats-btn').onclick = () => panel.showStats();
$('skills-btn').onclick = () => panel.showSkills();
$('pvp-btn').onclick = () => panel.showPvp();
$('rank-btn').onclick = () => panel.showLeaderboard();
$('auth-btn').onclick = () => panel.showAccount();
net.subscribe(() => { if (mode === 'menu') refreshBar(); });
const inviteRoom = new URLSearchParams(location.search).get('room');
net.initNet().then((st) => {
  if (st.online && st.signedIn) {
    net.syncRecords(records).then((synced) => { if (synced) { saveRecords(synced); if (mode === 'menu') menu(); } }).catch(() => {});
    if (inviteRoom) panel.joinRoomByCode(inviteRoom);
  } else if (inviteRoom && st.online) {
    panel.showPvp();
  }
});

size(); menu(); frame();
export const peek = () => ({ mode, t: clock(now()), cross, thrown, want, swung, cell, g, shot, down, soon });        // for the browser check
