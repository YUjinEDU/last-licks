import * as bot from './bot.js';
import { CONTACT, direct, ready, setUp, swing, take } from './direct.js';
import { SPOTS } from './field.js';
import { W, lang } from './lang.js';
import { next as turn, retired, start, tire, total, walkOff } from './match.js';
import { IN_A_ROW, RUNS, atLeast, sum } from './real.js';
import * as net from './net.js';
import * as pvpClient from './pvpClient.js';
import { applyGame, mergeRecords, sanitizeRecords } from './records.js';
import { createRng, dailySeed, randomSeed, utcDayKey } from './rng.js';
import { HOMER, pitch, stand } from './rules.js';
import { Scene } from './scene.js';
import { COSMETICS, SKILLS, batHomerScale, batSizeScale, isTakeConsumable, pitchCostScale, pitchGreenScale, pitchHealAmount, throwWithSkill, viewPitchWithSkill } from './skills.js';
import * as sound from './sound.js';
import { TEAMS } from './teams.js';
import { createPanel } from './ui.js';
import { INK, RED, apart, batAt, cellDelta, clearCelebration, draw, hasCelebration, inks, look, mine, moved, over, pitchAt, releaseSlot, setNightMode, setPitcherCam, size, spawnCelebration } from './view.js';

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
let pvp = null, pvpDeadline = 0, pvpDuration = 15000, emoteTimer = null, pvpReconnectTimer = null, pvpReconnectTries = 0;
let pvpEndFallbackTimer = null, replacedByOtherTab = false, pendingForfeit = false, finishGen = 0, quitResetTimer = null, startingSolo = false;
let lastTimerPct = -1, lastMenuDrawAt = 0, menuDrawnOnce = false, rematchBtnRef = null, pitchBarBuilt = false;
const pvpTimerEl = $('pvp-timer'), fieldCanvas = $('field');

const setPvpTimer = (msg) => {
  if (!msg) return;
  if (typeof msg.turnRemainingMs === 'number' && msg.turnRemainingMs > 0) {
    pvpDeadline = Date.now() + msg.turnRemainingMs;
    pvpDuration = msg.turnDurationMs || msg.turnRemainingMs;
    lastTimerPct = -1;
  } else if (msg.turnDeadline) {
    pvpDeadline = msg.turnDeadline;
    pvpDuration = msg.turnDurationMs || 15000;
    lastTimerPct = -1;
  } else if (msg.turnDeadline === null) {
    pvpDeadline = 0;
    lastTimerPct = 0;
    pvpTimerEl.style.setProperty('--pct-scale', '0');
  }
};
const pvpLabel = (st, txt) => `${st.inning}${st.top ? '▲' : '▼'} · ${txt}`;
const setPvpStatus = (txt, deadline = null, duration = null) => {
  $('pvp-text').textContent = txt;
  $('pvp-status').hidden = false;
  if (deadline) { pvpDeadline = deadline; pvpDuration = duration || 15000; lastTimerPct = -1; }
};
const clearPvpTimers = () => {
  if (pvpReconnectTimer) { clearTimeout(pvpReconnectTimer); pvpReconnectTimer = null; }
  if (pvpEndFallbackTimer) { clearTimeout(pvpEndFallbackTimer); pvpEndFallbackTimer = null; }
  if (pvp?.hiddenSwingTimer) { clearTimeout(pvp.hiddenSwingTimer); pvp.hiddenSwingTimer = null; }
  $('pvp-status').querySelector('.reconnect-bar')?.remove();
  pvpReconnectTries = 0;
};
function showReconnectFailed() {
  setPvpStatus(W.reconnectFailed);
  const host = $('pvp-status');
  if (host.querySelector('.reconnect-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'reconnect-bar';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = W.retryBtn;
  retry.onclick = async () => {
    bar.remove();
    pvpReconnectTries = 0;
    setPvpStatus(W.pvpReconnecting);
    try { await pvpClient.connectPvp({ forceRefresh: true }); }
    catch { schedulePvpReconnect(); }
  };
  const back = document.createElement('button');
  back.type = 'button';
  back.textContent = W.menuBtn;
  back.onclick = () => {
    clearPvpTimers();
    pvp = null; pvpDeadline = 0;
    host.hidden = true;
    menu(); land();
  };
  bar.append(retry, back);
  host.append(bar);
}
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
  delete el.dataset.tier;
  el.textContent = `${thrown.kmh} km/h · ${W.kinds[thrown.kind] || thrown.kind}`;
  el.hidden = false;
  speedUntil = now() + 2.2;
}
function showHitStat(ball) {
  if (!ball || typeof ball.ev !== 'number' || typeof ball.la !== 'number') return;
  const el = $('speed-badge');
  el.dataset.tier = ball.type === 'homer' ? 'hr' : (ball.hard || ball.ev >= 156) ? 'hard' : ball.ev < 126 ? 'soft' : 'mid';
  el.textContent = `${ball.ev} km/h · ${ball.la}°`;
  el.hidden = false;
  speedUntil = now() + 2.6;
}
function renderPitchBar() {
  const bar = $('pitch-bar'), camBtn = $('cam-btn');
  const show = g && mode !== 'menu' && g.top;
  bar.hidden = !show;
  camBtn.hidden = !show || mode === 'pitch';
  camBtn.textContent = pitcherView ? W.camPitcher : W.camCatcher;
  camBtn.classList.toggle('on', pitcherView);
  if (!show) return;
  if (!pitchBarBuilt) {
    const choices = [null, ...bot.PITCH_LIST];
    bar.replaceChildren(...choices.map((k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.k = k ?? '';
      const spec = k ? bot.ALL_KINDS[k] : null;
      b.textContent = k ? `${W.kinds[k]} ${spec?.arrow || ''}`.trim() : W.pitchAuto;
      if (spec?.color) b.style.setProperty('--pc', spec.color);
      b.onclick = () => { selectedKind = k; renderPitchBar(); };
      return b;
    }));
    pitchBarBuilt = true;
  }
  const curKey = selectedKind ?? '';
  for (const b of bar.children) b.ariaPressed = String(b.dataset.k === curKey);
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
function clearWord() {
  const e = $('word'), fx = $('call-fx');
  e.textContent = '';
  e.className = '';
  delete e.dataset.call;
  if (fx) { fx.hidden = true; fx.className = ''; delete fx.dataset.call; fx.textContent = ''; }
}
const CALL_MONO = { strike: 'S', miss: '✕', foul: 'F', ball: 'B', k: 'K', walk: 'BB', out: 'OUT', dp: 'DP', hit: 'H', homer: 'HR', hragainst: 'HR' };
function buildCallCount(snap) {
  if (!snap) return null;
  const row = document.createElement('div');
  row.className = 'call-count';
  const group = (cls, label, n, total) => {
    const sp = document.createElement('span');
    sp.className = `cc-grp ${cls}`;
    const b = document.createElement('b');
    b.textContent = label;
    sp.append(b);
    for (let i = 0; i < total; i++) {
      const dot = document.createElement('i');
      if (i < n) dot.className = 'on';
      if (cls === 'cc-o') dot.textContent = '×';
      sp.append(dot);
    }
    return sp;
  };
  if (typeof snap.balls === 'number') row.append(group('cc-b', 'B', snap.balls, snap.ballsMax ?? 3));
  if (typeof snap.strikes === 'number') row.append(group('cc-s', 'S', snap.strikes, snap.strikesMax ?? 2));
  if (typeof snap.outs === 'number') row.append(group('cc-o', 'O', snap.outs, 3));
  return row;
}
function word(text, small = '', good = false, call = '', countSnap = null) {
  const e = $('word'), fx = $('call-fx');
  old = false;
  e.textContent = text;
  if (call && countSnap) {
    const cRow = buildCallCount(countSnap);
    if (cRow) e.append(cRow);
  }
  if (small) { const s = document.createElement('small'); s.textContent = small; e.append(s); }
  e.className = good ? 'good' : text ? '' : 'say';
  if (call) {
    e.dataset.call = call;
    if (fx) {
      fx.textContent = CALL_MONO[call] || '';
      fx.dataset.call = call;
      fx.hidden = false;
      fx.className = '';
      void fx.offsetWidth;
      fx.className = 'flash';
    }
  } else {
    delete e.dataset.call;
    if (fx) { fx.hidden = true; fx.className = ''; delete fx.dataset.call; fx.textContent = ''; }
  }
  void e.offsetWidth;
  e.classList.add('pop');
}
function number(id, v, name, up) { const p = $(id), b = p.firstChild; p.hidden = v === null; p.lastChild.textContent = name; p.classList.toggle('now', up); if (b.textContent === String(v)) return; b.textContent = v; b.className = ''; void b.offsetWidth; if (v) b.className = 'up'; }
function board() {
  const { them, me } = total(g), { outs, strikes, balls, book } = g.half, row = retired(g), left = Math.round(100 * g.left[g.top ? 'me' : 'them']);
  number('them', g.mode === 'match' || g.mode === 'pvp' ? them : null, g.team ? called(g.team) : '', g.top);
  number('me', g.mode === 'pitch' ? row : me, { match: W.me, pvp: W.me, bat: W.runs(me), pitch: W.row(row) }[g.mode], !g.top);
  for (const [id, k] of Object.entries({ outs, strikes, balls })) [...$(id).children].forEach((x, i) => x.classList.toggle('on', i < k));
  $('count').ariaLabel = W.count(balls, strikes, outs) + (g.mode === 'bat' ? '' : ', ' + W.strength(left)); $('left').hidden = g.mode === 'bat'; $('left').className = g.top ? 'mine' : ''; $('left').style.setProperty('--left', left + '%');
  $('book').textContent = book.slice(-10).join('  ');
}

// ------------------------------------------------------------------ the game
// mode: 'menu' (a card is up), 'break' (a word between two halves), 'aim' (I choose a cell), 'hold' (the button is down), 'pitch' (the ball is on its way), 'gone' (it went by), 'play'
// soon: the cell of a press that came before its time and still lasts. thumb: whether the player has a touch screen. hint: what to say when the last word has been read.
// Times in a pitch are s from t0, on the clock of clock(). cell: where my next pitch goes, or where my bat is, which can be between the cells. grip: where the thumb was when it came down, and the bat or the cell then. swung: the swing { off, x, y } of whoever bats, null if there is none.
let g = null, mode = 'menu', scene, t0 = 0, ends = 0, held = 0, shake = -9, later, old = false, hint = '', shot = 1, salt = 0, opened = -9;
let past = [], lastBotPitch = null, atBatPitches = [], recapKey = '', curBatSide = 'R', curPitcherProf = { hand: 'R', slot: 'three' }, want, thrown, swung, cell = { x: 0, y: 0 }, cross = 0, down = 0, finger = null, grip = null, soon = null, thumb = !matchMedia('(hover: hover)').matches, live = false, colours;
const pitcherPoses = (hand = 'R', slot = 'three', reverse = false) => {
  const dir = (reverse ? -1 : 1) * (hand === 'L' ? -1 : 1);
  if (slot === 'over') return {
    wind: { lean: -dir * 0.14, bend: -dir * 0.14, tall: 1.24, rx: -dir * 0.08, ry: 0.28 },
    rel: { lean: dir * 0.10, bend: 0.82, tall: 1.12, rx: -dir * 0.06, ry: 0.20 },
  };
  if (slot === 'side') return {
    wind: { lean: -dir * 0.52, bend: -dir * 0.44, tall: 0.82, rx: -dir * 0.36, ry: -0.18 },
    rel: { lean: -dir * 0.42, bend: -0.32, tall: 0.78, rx: -dir * 0.40, ry: -0.22 },
  };
  return {
    wind: { lean: -dir * 0.30, bend: -dir * 0.26, tall: 1.08, rx: -dir * 0.20, ry: 0.12 },
    rel: { lean: -dir * 0.14, bend: 0.68, tall: 0.96, rx: -dir * 0.20, ry: 0.0 },
  };
};
const recordRecap = (p) => {
  if (!p) return;
  const loc = place(p);
  atBatPitches.push({ x: loc.x, y: loc.y, ball: !!p.ball });
  if (atBatPitches.length > 3) atBatPitches.shift();
};
const syncRecap = () => {
  if (!g) { atBatPitches = []; recapKey = ''; return; }
  const k = `${g.top}|${g.inning}|${g.half?.batter ?? 0}`;
  if (k !== recapKey) { atBatPitches = []; recapKey = k; }
};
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

function activeSkillId(role) {
  if (pvp) {
    const me = pvp.state.players?.[pvp.state.meIndex];
    if (me?.loadout?.[role] && SKILLS[me.loadout[role]]) return me.loadout[role];
  }
  return records.loadout?.[role] || (role === 'bat' ? 'hawk' : 'steel');
}

function updateSkillBtn() {
  const btn = $('skill-btn');
  if (!g || mode === 'menu' || (g.mode !== 'match' && g.mode !== 'pvp') || (pvp && pvp.state.rules?.skills === false)) { btn.hidden = true; return; }
  const role = g.top ? 'pitch' : 'bat';
  const id = activeSkillId(role);
  const sk = SKILLS[id];
  const left = pvp ? (pvp.state.skillsLeft?.[pvp.state.meIndex]?.[role] ?? 0) : skillUses[role];
  const canArm = left > 0 && (g.top
    ? ['aim', 'break'].includes(mode)
    : ['pitch', 'break'].includes(mode) || (!!pvp && mode === 'pvp_wait' && pvp.wait === 'pitch'));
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
  const id = activeSkillId(role);
  if (skillArmed === id) {
    // Once Hawk Eye has already revealed the current live pitch, disallow disarming to prevent infinite free reveals
    if (!g.top && mode === 'pitch' && id === 'hawk' && thrown?.hawk) return;
    skillArmed = null; updateSkillBtn(); return;
  }
  const left = pvp ? (pvp.state.skillsLeft?.[pvp.state.meIndex]?.[role] ?? 0) : skillUses[role];
  if (left <= 0) return;
  skillArmed = id;
  if (!g.top && mode === 'pitch' && thrown && id === 'hawk') {
    thrown = viewPitchWithSkill(thrown, 'hawk');
  }
  showCutIn(id);
  setPitcherCam(pitcherView && g.top);
  updateSkillBtn(); renderPitchBar();
};

function begin(kind, team, session = null, daily = false) {
  if (!saved.quiet) sound.wake(); else sound.sleep();
  panel.close({ clearToast: true });
  clearPvpTimers();
  clearCelebration();
  if (quitResetTimer) { clearTimeout(quitResetTimer); quitResetTimer = null; $('quit').textContent = W.quit; }
  selectedKind = null;
  pvp = null; pvpDeadline = 0; $('pvp-status').hidden = true; $('emote-bar').hidden = true; $('speed-badge').hidden = true;
  bannerText = ''; bannerUntil = 0; cheer = 0; speedUntil = 0;
  setNightMode(records.stadiumTheme === 'night');
  challengeSession = session; challengeInputs = []; isDailyRun = !!daily;
  skillUses = kind === 'match' ? { bat: 1, pitch: 1 } : { bat: 0, pitch: 0 }; skillArmed = null;
  rand = createRng(session?.seed ?? (daily ? dailySeed(kind) : randomSeed()));
  document.activeElement?.blur(); g = start(kind, team); salt = rand() * 1000; past = []; lastBotPitch = null; atBatPitches = []; recapKey = ''; scene = null; later = null; away = null; $('menu').hidden = $('card').hidden = true; document.body.classList.remove('away'); document.body.classList.add('live');
  const theirs = team?.color ?? RED, my = team ? mine(theirs) : INK; document.body.style.setProperty('--them', theirs); document.body.style.setProperty('--me', my); colours = [my, theirs];
  board(); updateSkillBtn(); pause(...(kind === 'match' ? W.first(called(team)) : daily ? [W.dailyTag, W[kind][1]] : W[kind]));
}
async function startSolo(kind, daily = false) {
  if (startingSolo) return;
  startingSolo = true;
  try {
    const st = net.getState();
    if (st.online && st.signedIn) {
      try { const session = await net.startChallenge(kind, { daily }); if (session?.seed) return begin(kind, undefined, session, daily); } catch {}
    }
    begin(kind, undefined, null, daily);
  } finally {
    startingSolo = false;
  }
}
function pause(title, small) {
  [inks.field, inks.bat] = g.top ? colours : [...colours].reverse(); if (g.mode === 'bat') [inks.field, inks.bat] = [INK, RED];
  inks.batStick = !g.top ? (COSMETICS[records.batTheme]?.color ?? null) : null;
  setPitcherCam(pitcherView && g.top);
  mode = 'break'; soon = null; t0 = now(); ends = 1.7; cell = g.top ? { x: 1, y: -1 } : { x: 0, y: 0 }; for (const k in SPOTS) SPOTS[k] = [...HOME[k]];
  scene = new Scene('live'); live = false; setUp(scene, [1, 2, 3].filter((b) => g.half.bases[b - 1])); breathe(); word(title, small); board(); updateSkillBtn(); renderPitchBar();
}
const breathe = () => { for (const p of Object.values(scene.players)) p.breath = true; };

/** s since t0. Always runs at crisp 1x real-time speed (no slow-motion). */
const clock = (t) => t - t0;
/** The next pitch, or whatever comes instead of it. */
function next(t) {
  if (later) { later.run(); later = null; }       // the player did not wait for the end
  const was = g; g = turn(g);
  if (g.end) return finish();
  if (g.top !== was.top || g.inning !== was.inning && g.mode === 'match') return pause(...(g.top ? W.extra : W.mine(g.them + 1 - g.me)));
  const { half } = g, before = mode === 'break' ? null : scene, beforeT = before && (live ? CONTACT + (t - t0) * HASTE : t - t0), same = before && !live && half.strikes + half.balls > 0;
  Object.assign(SPOTS, stand(HOME, half.batter, salt + g.inning * 40)); live = false; swung = null; old = true; board();
  setPitcherCam(pitcherView && g.top);
  syncRecap();
  curBatSide = g.top ? bot.batterSide(g.seen + half.batter) : 'R';
  scene = new Scene('live'); setUp(scene, [1, 2, 3].filter((b) => half.bases[b - 1]), curBatSide); breathe(); if (before) scene.follow(before, beforeT, same);
  if (g.top) {                                    // I pitch. The cell he waits for is painted, unless he is good enough to hide it.
    curPitcherProf = { hand: records.pitcherHand || 'R', slot: records.pitcherSlot || 'three' };
    const k = g.seen + half.batter - 1, who = g.mode === 'pitch' ? bot.lineup(k) : bot.batter(g.team, k); want = { ...bot.guess(who, half.strikes, past, rand), who }; mode = 'aim';
    renderPitchBar();
    return say(t, before, want.hides ? tell('blind', 1) || tell('hides', 2) : tell('aim', 2) || g.left.me < .5 && tell('tired', 1) || tell('read', 1) || tell('others', 1) || tell('yellow', 1) || tell(thumb ? 'where' : 'keys', 1));
  }
  cell = { x: 0, y: 0 }; grip = null; const bent = ['slider', 'curve', 'cutter', 'fork', 'knuckle'].includes(lastBotPitch?.kind); thrown = g.mode === 'bat' ? bot.quicker(half.batter, half, rand, lastBotPitch) : bot.throws(g.team, g.left.them, half, rand, lastBotPitch); lastBotPitch = thrown;
  curPitcherProf = { hand: thrown.hand || 'R', slot: thrown.slot || 'three' };
  if (skillArmed === 'hawk') thrown = viewPitchWithSkill(thrown, 'hawk');
  cross = RELEASE + thrown.travel; mode = 'pitch'; updateSkillBtn();
  windUp(RELEASE); catcher(g.mode === 'bat' ? .15 : .05 + .1 * bot.mark(g.team, 'arm')); fly(RELEASE);          // the catcher gives half of it away, as catchers do; those of the better teams wait longer
  say(t, before, tell(thumb ? 'drag' : 'point', 2) || thrown.missed && tell(thumb ? 'keep' : 'outside', 2) || tell('path', 1) || bent && tell('breaks', 1) || g.mode === 'match' && g.left.them < .5 && tell('tires', 1) || tell('ring', 1));
}
/** Starts the clock of a pitch. If there is something to say, everybody waits until the last word has been read. */
function say(t, before, text) { hint = text; t0 = t; if (!text) return; if (!before) word('', text); if (before || !g.top) t0 += .8; }
const catcher = (t) => scene.players[2].go(t, t + .3, [15 + 9.5 * thrown.x, -19]);
function windUp(t) {
  const { wind, rel } = pitcherPoses(curPitcherProf.hand, curPitcherProf.slot, pitcherView && g?.top);
  scene.players[1].pose(t - .5, t - .18, wind).pose(t - .18, t + .04, rel, 'in').pose(t + .12, t + .5, { lean: 0, bend: 0, tall: .94, rx: 0, ry: 0 });
}
function fly(leaves) {
  const c = scene.players[2], home = cross + thrown.travel * .3, { to, high } = over(thrown); ready(scene, cross - .5, cross - .1);
  const spec = bot.ALL_KINDS[thrown.kind] ?? bot.KINDS.fast;
  const tunnel = thrown.magic ? Math.max(0.62, spec.tunnel ?? 0) : (spec.tunnel ?? 0);
  // When batting, keep the trail neutral (no color-spoiling fork/slider out of the pitcher's hand!).
  const tint = g.top ? (thrown.fireball ? '#ef4444' : thrown.magic ? '#8b5cf6' : (spec.color || null)) : null;
  const power = thrown.power ?? 0.5;
  const arcMul = power <= 0.3 ? 1.25 : power >= 0.8 ? 0.85 : 1;
  scene.fly(leaves, cross, to, {
    trail: true,
    high,
    arc: (spec.arc ?? 1) * arcMul,
    bend: apart(thrown),
    curveExp: thrown.magic ? 5.2 : (spec.exp ?? 2.4),
    tunnel,
    releaseOffset: releaseSlot(thrown),
    wobble: !!spec.wobble,
    wobblePhase: (thrown.x * 3.1 + thrown.y * 1.7 + (thrown.kmh ?? 100) * 0.37) % (Math.PI * 2),
    tint,
  });
  scene.fly(cross, home, c, { trail: false }); take(scene, c, home, SPOTS[1]);
}
function hold(s) {
  curPitcherProf = { hand: records.pitcherHand || 'R', slot: records.pitcherSlot || 'three' };
  const { wind } = pitcherPoses(curPitcherProf.hand, curPitcherProf.slot, pitcherView && g?.top);
  mode = 'hold'; soon = null; down = s; thrown = cell; catcher(s); word('', tell('hold', 3)); buzz(10);
  scene.players[1].pose(s, s + bot.FULL, wind, 'out');
}
function release(s, h) {
  const leaves = s + .14, p = scene.players[1];
  const useSkill = g.top && skillArmed && (pvp || skillUses.pitch > 0);
  if (pvp) {
    soon = null; finger = null; grip = null;
    const sentSkill = !!useSkill;
    const ok = pvpClient.sendPvp({
      type: 'pvp_pitch',
      x: thrown.x,
      y: thrown.y,
      hold: Math.min(bot.FULL, h),
      useSkill: sentSkill,
      kind: selectedKind,
      hand: records.pitcherHand || 'R',
      slot: records.pitcherSlot || 'three',
    });
    if (!ok) {
      mode = 'aim';
      p.rest(s);
      setPvpStatus(W.pvpReconnecting);
      return;
    }
    skillArmed = null; updateSkillBtn();
    const { rel } = pitcherPoses(records.pitcherHand || 'R', records.pitcherSlot || 'three', pitcherView && g?.top);
    p.pose(s, leaves + .04, rel, 'in').pose(leaves + .12, leaves + .5, { lean: 0, bend: 0, tall: .94, rx: 0, ry: 0 });
    pvp.wait = 'swing'; setPvpStatus(pvpLabel(pvp.state, W.pvpWaitSwing));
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
  thrown = { ...thrown, hand: records.pitcherHand || 'R', slot: records.pitcherSlot || 'three' };
  curPitcherProf = { hand: thrown.hand, slot: thrown.slot };
  if (activePitchSkill) thrown._skill = activePitchSkill;
  if (pitchHealAmount(activePitchSkill) > 0) g = { ...g, left: { ...g.left, me: Math.min(1, g.left.me + pitchHealAmount(activePitchSkill)) } };
  showSpeed(thrown);
  cross = leaves + thrown.travel; clearWord();
  const { rel } = pitcherPoses(thrown.hand, thrown.slot, pitcherView && g?.top);
  p.pose(s, leaves + .04, rel, 'in').pose(leaves + .12, leaves + .5, { lean: 0, bend: 0, tall: .94, rx: 0, ry: 0 }); fly(leaves);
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
  if (['break', 'gone', 'play'].includes(mode)) {
    if (pvp) return;
    soon = at ?? cell;
    if (s > (mode === 'gone' ? Math.min(ends, cross + .45) : .55)) next(now());
    return;
  }
  if (at && mode !== 'hold') cell = at;
  if (mode === 'aim' && s < 0) t0 = t;                                      // enough read
  if (mode === 'aim') return !pvp && s < .35 ? soon = cell : hold(s);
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
    soon = null; finger = null; grip = null;
    pvp.hiddenPitch = false;
    if (pvp.hiddenSwingTimer) { clearTimeout(pvp.hiddenSwingTimer); pvp.hiddenSwingTimer = null; }
    const useSkill = !g.top && !!skillArmed && (swung !== null || isTakeConsumable(skillArmed));
    if (useSkill || swung === null && isTakeConsumable(skillArmed)) { skillArmed = null; updateSkillBtn(); }
    if (swung) bring(s + .04);
    const payload = { type: 'pvp_swing', swing: swung ? { off: swung.off, x: swung.x, y: swung.y } : null, useSkill };
    if (!pvpClient.sendPvp(payload)) pvp.unsentSwing = { pitchNum: pvp.state.pitchNum, payload };
    pvp.wait = 'result';
    mode = 'pvp_wait';
    return;
  }
  if (g.mode === 'bat') challengeInputs.push(swung ? { off: swung.off, x: swung.x, y: swung.y } : null);
  const canUseBatSkill = !g.top && skillArmed && skillUses.bat > 0 && (swung !== null || isTakeConsumable(skillArmed));
  const activeBatSkill = canUseBatSkill ? skillArmed : null;
  if (activeBatSkill) { skillUses.bat--; skillArmed = null; }
  const field = g.top, before = g.half.runs, { strikes, outs: prevOuts } = g.half, r = pitch(g.half, swung, thrown, SPOTS, field ? { homer: thrown.slip ? .02 : bot.room(want.who) } : g.mode === 'bat' ? {} : { glove: bot.reach(g.team), homer: HOMER * batHomerScale(activeBatSkill, g.half), batScale: batSizeScale(activeBatSkill), speedBoost: activeBatSkill === 'speed' });
  const pitchCost = (bot.ALL_KINDS[thrown.kind] ?? bot.KINDS.fast).cost * (thrown.costScale ?? 1) * pitchCostScale(thrown._skill);
  g = tire(walkOff({ ...g, half: r.half }), pitchCost); if (field) past.push(bot.remember(thrown, want, strikes));
  updateSkillBtn();
  const why = !field && !swung && !thrown.ball && tell(thumb ? 'letGo' : 'look') || field && r.ball.type === 'ball' && !thrown.missed && tell('drops', 2) || (thrown.slip ? W.slipped : W.why(thrown, swung, field, r.short in W.hits));
  if (!field && swung) bring(s + .08);
  if (!r.play) {                                  // nothing in play
    mode = 'gone'; ends = Math.max(s, cross) + (r.out ? 1.65 : 1.15);
    if (!field) showSpeed(thrown);
    recordRecap(thrown);
    if (r.ball.type === 'foul') {
      const a = r.ball.turn * Math.PI / 180;
      const fArc = r.ball.style === 'back' ? 88 : r.ball.style === 'slice' ? 42 : 58;
      const fDist = r.ball.style === 'back' ? 140 : r.ball.style === 'slice' ? 210 : 180;
      scene.fly(s, s + .7, [Math.sin(a) * fDist, Math.cos(a) * fDist], { arc: fArc, leaves: true });
      scene.gone = s + .7; sound.play.crack(0);
    }
    else { if (swung) sound.play.whiff(); sound.play.glove(Math.max(0, cross + .15 - s)); }
    const callTag = r.out ? 'k' : { foul: 'foul', ball: 'ball', miss: 'miss', looked: 'strike' }[r.ball.type] || '';
    const countSnap = r.out
      ? { strikes: 3, strikesMax: 3, outs: Math.min(3, prevOuts + 1) }
      : { balls: r.half.balls, strikes: r.half.strikes, outs: r.half.outs };
    word(r.out ? W.k : { foul: W.foul, ball: W.ball, miss: W.miss, looked: W.strike }[r.ball.type], why, r.ball.type === 'ball' ? !field : field && r.ball.type !== 'foul', callTag, countSnap); if (r.out && field) { sound.play.cheer(.35); setBanner(W.k, 2.0, 0.7); }
    if (r.out) scene.players.B.pose(s + .2, s + .5, { lean: .25, bend: .5, tall: .9 });
    return board();
  }
  // In play, or a walk. The whole play is known now; the director acts it out, from the moment of contact on.
  const kind = r.ball.type, big = kind === 'homer', at = t0 + s; setPitcherCam(false); look(1); scene = direct(r.play, 'live', over(thrown), curBatSide); look(eased());
  // held: the ball waits while the whole swing of .14 s comes round.
  mode = 'play'; live = true; clearWord(); held = calm || r.walk ? 0 : (field ? .02 : .08) + (big ? .04 : 0); t0 = at + held;
  if (big) {
    shake = t0;
    const meters = Math.round((r.ball.feet ?? 420) * 0.3048);
    setBanner(W.hrDist(meters), 3.4, 1.0);
    sound.play.organ();
    if (!calm) spawnCelebration('homer');
  }
  if (!r.walk) showHitStat(r.ball);
  ends = Math.min(r.walk ? 2 : big ? 2.5 : 2.6, (scene.end - CONTACT) / HASTE - .1);
  if (r.walk) sound.play.glove(); else { sound.play.crack(big ? 1 : kind === 'line' || r.ball.hard ? .7 : .2, field ? 0 : Math.max(0, held - .02)); buzz(big ? 35 : 16); }
  const hit = r.walk ? W.walk : W.hits[r.short], made = g.half.runs - before, outs = r.play.outs.length, good = field ? !hit && !made : !!hit || made > 0;
  const when = r.walk ? .02 : hit && !big ? .35 : big ? .15 : Math.min(ends - .35, (scene.touches.at(-1) - CONTACT) / HASTE);
  later = { at: t0 + when, run() {
    const headline = !hit ? outs > 1 ? W.dp : W.out : !field ? hit : big ? W.HRagainst : W.hit(hit);
    const callTag = r.walk ? 'walk' : !hit ? (outs > 1 ? 'dp' : 'out') : big ? (field ? 'hragainst' : 'homer') : 'hit';
    const countSnap = r.walk
      ? { balls: 4, ballsMax: 4, outs: r.half.outs }
      : !hit
        ? { outs: Math.min(3, prevOuts + outs) }
        : { outs: r.half.outs };
    word(headline, [r.short.includes('-') ? r.short : '', why, made ? field ? W.lost(made) : W.scored(made) : ''].filter(Boolean).join(' · '), good, callTag, countSnap);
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
  mode = 'menu'; g = null; selectedKind = null; skillArmed = null; rematchBtnRef = null; menuDrawnOnce = false; clearCelebration();
  setPitcherCam(false); setNightMode(records.stadiumTheme === 'night'); $('card').hidden = true; $('menu').hidden = false; clearWord(); $('speed-badge').hidden = true; $('pitch-bar').hidden = true; $('cam-btn').hidden = true; $('emote-bar').hidden = true; $('skill-btn').hidden = true; $('pvp-status').hidden = true; document.body.classList.remove('live');
  if (quitResetTimer) { clearTimeout(quitResetTimer); quitResetTimer = null; $('quit').textContent = W.quit; }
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
  const effectiveG = g.mode === 'match' && !g.top && me > them && !g.end ? { ...g, end: 'win' } : g;
  const { next: nextRec, summary } = applyGame(records, effectiveG, { pitchCount: challengeInputs.length });
  const isNew = g.mode !== 'match' && r > saved[key];
  saveRecords(nextRec);
  return { isNew, earned: summary.earned };
}
function finish() {
  const myGen = ++finishGen;
  const { them, me } = total(g), card = $('card'), { isNew: record, earned } = keep(), put = (title, line, say, tip, more, then) => { card.querySelector('h2').textContent = title; $('line').textContent = line; $('say').textContent = say; $('tip').textContent = tip; $('gain').textContent = earned ? W.earned(earned) : ''; $('more').textContent = more; $('more').onclick = () => seen() && then(); };
  mode = 'menu'; opened = now(); clearWord(); $('speed-badge').hidden = true; $('skill-btn').hidden = true; $('pitch-bar').hidden = true; $('cam-btn').hidden = true; bannerText = ''; bannerUntil = 0; speedUntil = 0; document.body.classList.remove('live');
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
        if (myGen === finishGen && mode === 'menu' && res?.ranked) $('gain').textContent = `${earned ? W.earned(earned) + ' · ' : ''}${W.rankSaved}`;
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
  } catch (err) {
    if (err?.name === 'AbortError') return;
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
  if (quitResetTimer) { clearTimeout(quitResetTimer); quitResetTimer = null; }
  $('quit').textContent = W.quit;
  if (now() - asked < 2.5) {
    asked = -9; later = null;
    if (pvp) {
      clearPvpTimers();
      pendingForfeit = !pvpClient.sendPvp({ type: 'pvp_forfeit' });
      pvp = null; pvpDeadline = 0; $('pvp-status').hidden = true; menu(); return land();
    }
    keep(); menu(); return land();
  }
  asked = now(); $('quit').textContent = W.sure; $('quit').blur();
  quitResetTimer = setTimeout(() => { quitResetTimer = null; $('quit').textContent = W.quit; }, 2500);
};

// ------------------------------------------------------------------ Realtime 1v1 PvP bridge
function syncPvpGame(st, { keepSides = false, displayState = null } = {}) {
  const src = displayState || st;
  const meIdx = st.meIndex, oppIdx = meIdx === 0 ? 1 : 0;
  const mePitching = src.pitcherIndex === meIdx;
  const opp = st.players[oppIdx];
  const prevTop = g ? g.top : mePitching;
  g = {
    mode: 'pvp',
    team: { id: 'pvp', ko: opp.nickname, en: opp.nickname, color: RED },
    inning: src.inning,
    top: keepSides ? prevTop : mePitching,
    them: st.scores[oppIdx],
    me: st.scores[meIdx],
    seen: 0,
    half: displayState ? { ...displayState.half } : (keepSides && g ? { ...g.half } : st.half),
    books: [],
    left: { me: st.left[meIdx], them: st.left[oppIdx] },
  };
  if (!keepSides) {
    [inks.field, inks.bat] = g.top ? colours : [...colours].reverse();
    inks.batStick = !g.top ? (COSMETICS[records.batTheme]?.color ?? null) : (opp.batColor ?? null);
  }
  board();
}

function resetPvpAnim() {
  live = false; shot = 0; look(0); swung = null; old = false; later = null;
  soon = null; finger = null; grip = null;
  if (pvp?.hiddenSwingTimer) { clearTimeout(pvp.hiddenSwingTimer); pvp.hiddenSwingTimer = null; }
  if (pvp) pvp.hiddenPitch = false;
}

function startPvpIncomingPitch(st, rawThrown, pitcherSkill = null, turnRemainingMs = null) {
  resetPvpAnim();
  pvp.pendingSwitch = false;
  pvp.unsentSwing = null;
  syncPvpGame(st);
  showSpeed(rawThrown);
  if (pitcherSkill) showCutIn(pitcherSkill);
  pvp.wait = null;
  cell = { x: 0, y: 0 };
  setPitcherCam(false);
  curPitcherProf = { hand: rawThrown.hand || 'R', slot: rawThrown.slot || 'three' };
  thrown = viewPitchWithSkill(rawThrown, skillArmed);
  cross = RELEASE + thrown.travel; t0 = now(); mode = 'pitch';
  word('');
  scene = new Scene('live'); setUp(scene, [1, 2, 3].filter((b) => st.half.bases[b - 1])); breathe();
  windUp(RELEASE); catcher(0.15); fly(RELEASE);
  if (document.hidden) {
    pvp.hiddenPitch = true;
    const waitMs = Math.max(1200, Math.min(6000, (turnRemainingMs ?? 8000) - 1800));
    pvp.hiddenSwingTimer = setTimeout(() => {
      if (pvp && pvp.hiddenPitch && mode === 'pitch') {
        pvp.hiddenPitch = false;
        settle(cross + LATE, now());
      }
    }, waitMs);
  }
  setPvpStatus(pvpLabel(st, W.pvpYourBat));
  $('emote-bar').hidden = false;
  updateSkillBtn(); renderPitchBar();
}

function startPvpPitcherFlight(st, rawThrown, pitcherSkill = null) {
  resetPvpAnim();
  pvp.pendingSwitch = false;
  skillArmed = null;
  syncPvpGame(st);
  setPitcherCam(pitcherView);
  showSpeed(rawThrown);
  if (pitcherSkill) showCutIn(pitcherSkill);
  pvp.wait = 'swing'; mode = 'pvp_wait';
  thrown = rawThrown;
  curPitcherProf = { hand: rawThrown.hand || 'R', slot: rawThrown.slot || 'three' };
  const leaves = 0.22;
  cross = leaves + thrown.travel; t0 = now();
  word('');
  scene = new Scene('live'); setUp(scene, [1, 2, 3].filter((b) => st.half.bases[b - 1])); breathe();
  const { rel } = pitcherPoses(curPitcherProf.hand, curPitcherProf.slot, pitcherView);
  scene.players[1].pose(0, leaves + .04, rel, 'in').pose(leaves + .12, leaves + .5, { lean: 0, bend: 0, tall: .94, rx: 0, ry: 0 });
  catcher(0.05); fly(leaves);
  setPvpStatus(pvpLabel(st, W.pvpWaitSwing));
  $('emote-bar').hidden = false;
  updateSkillBtn(); renderPitchBar();
}

function pvpStatusFor(st) {
  if (st.phase === 'finished') return W.pvpEnding;
  const mePitching = st.pitcherIndex === st.meIndex;
  if (st.phase === 'batter_swing') return pvpLabel(st, mePitching ? W.pvpWaitSwing : W.pvpYourBat);
  return pvpLabel(st, mePitching ? W.pvpYourPitch : W.pvpWaitPitch);
}

function showPvpEndCard(msg) {
  clearPvpTimers();
  clearCelebration();
  const st = msg.state, meIdx = st.meIndex, oppIdx = meIdx === 0 ? 1 : 0;
  const won = st.winnerIndex === meIdx;
  const opp = st.players[oppIdx];
  const card = $('card');
  mode = 'menu'; opened = now(); pvp = null; pvpDeadline = 0; skillArmed = null; menuDrawnOnce = false;
  clearWord(); $('speed-badge').hidden = true; bannerText = ''; bannerUntil = 0; speedUntil = 0;
  $('pvp-status').hidden = true; $('skill-btn').hidden = true; $('emote-bar').hidden = true; $('pitch-bar').hidden = true; $('cam-btn').hidden = true;
  setPitcherCam(false);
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
  $('gain').textContent = st.pitchNum > 0 ? W.earned(won ? 30 : 10) : '';
  lastShareText = `⚾ ${W.title} · ${st.mode === 'ranked' ? W.rankedTab : '1:1 PvP'}\n${won ? '🏆' : '🔥'} ${opp.nickname} ${st.scores[oppIdx]} : ${st.scores[meIdx]} ${W.me}${eloText ? ' · ' + eloText : ''}\nhttps://last-licks-kr-26.web.app`;
  $('keys').textContent = '';
  const more = $('more');
  if (st.pitchNum > 0) {
    more.textContent = W.rematchBtn;
    more.disabled = false;
    rematchBtnRef = more;
    more.onclick = () => {
      if (!seen()) return;
      if (pvpClient.sendPvp({ type: 'rematch_request' })) {
        more.textContent = W.rematchWaiting;
        more.disabled = true;
      } else {
        rematchBtnRef = null;
        menu(); panel.showPvp();
      }
    };
  } else {
    rematchBtnRef = null;
    more.disabled = false;
    more.textContent = W.pvpBtn;
    more.onclick = () => { if (seen()) { menu(); panel.showPvp(); } };
  }
  card.classList.toggle('won', won);
  card.hidden = false; more.focus();
  won ? sound.play.cheer(1) : sound.play.over();
  net.refreshMe().then((u) => { if (u?.records) saveRecords(u.records); }).catch(() => {});
}

function enterPvpTurn(st, opts = {}) {
  if (pvp?.pendingEnd) {
    const endMsg = pvp.pendingEnd;
    pvp.pendingEnd = null;
    showPvpEndCard(endMsg);
    return;
  }
  resetPvpAnim();
  const meIdx = st.meIndex, mePitching = st.pitcherIndex === meIdx;
  if (st.phase === 'finished') {
    syncPvpGame(st);
    mode = 'pvp_wait'; pvp.wait = 'end';
    setPvpStatus(W.pvpEnding);
    setPitcherCam(false); updateSkillBtn(); renderPitchBar();
    if (!pvpEndFallbackTimer) {
      pvpEndFallbackTimer = setTimeout(() => {
        pvpEndFallbackTimer = null;
        if (pvp && pvp.state.phase === 'finished') {
          showPvpEndCard({ state: pvp.state, elo: null });
        }
      }, 6500);
    }
    return;
  }
  if (pvp.pendingSwitch && !opts.skipBreak && st.phase === 'pitch_select') {
    pvp.pendingSwitch = false;
    syncPvpGame(st);
    scene = new Scene('live'); setUp(scene, [1, 2, 3].filter((b) => st.half.bases[b - 1])); breathe();
    mode = 'break'; t0 = now(); ends = 1.25;
    pvp.wait = mePitching ? null : 'pitch';
    word(...W.pvpSwitch(st.inning, st.top, !mePitching));
    setPvpStatus(pvpStatusFor(st));
    $('emote-bar').hidden = false;
    setPitcherCam(pitcherView && mePitching);
    updateSkillBtn(); renderPitchBar();
    return;
  }
  pvp.pendingSwitch = false;
  if (st.phase === 'batter_swing') {
    if (!mePitching && opts.thrown) {
      startPvpIncomingPitch(st, opts.thrown, opts.pitcherSkill, opts.turnRemainingMs);
      return;
    }
    syncPvpGame(st);
    scene = new Scene('live'); setUp(scene, [1, 2, 3].filter((b) => st.half.bases[b - 1])); breathe();
    pvp.wait = mePitching ? 'swing' : 'result';
    mode = 'pvp_wait'; t0 = now(); word('');
    setPvpStatus(pvpStatusFor(st));
    $('emote-bar').hidden = false;
    setPitcherCam(pitcherView && mePitching);
    updateSkillBtn(); renderPitchBar();
    return;
  }
  syncPvpGame(st);
  scene = new Scene('live'); setUp(scene, [1, 2, 3].filter((b) => st.half.bases[b - 1])); breathe();
  word('');
  if (mePitching) {
    want = { x: 0, y: 0, kind: 'fast', hides: true, who: { contact: 3, power: 3 } };
    cell = { x: 0, y: 0 }; t0 = now(); mode = 'aim';
    pvp.wait = null; setPvpStatus(pvpLabel(st, W.pvpYourPitch));
  } else {
    cell = { x: 0, y: 0 }; t0 = now(); pvp.wait = 'pitch'; mode = 'pvp_wait';
    setPvpStatus(pvpLabel(st, W.pvpWaitPitch));
  }
  $('emote-bar').hidden = false;
  setPitcherCam(pitcherView && mePitching);
  updateSkillBtn(); renderPitchBar();
}

function schedulePvpReconnect() {
  if (!pvp || pvp.state.phase === 'finished' || pvpReconnectTimer || replacedByOtherTab) return;
  if (pvpReconnectTries >= 8) { showReconnectFailed(); return; }
  const delay = [800, 1500, 2500, 3500, 4500, 5000, 5000, 5000][pvpReconnectTries++] ?? 5000;
  pvpReconnectTimer = setTimeout(async () => {
    pvpReconnectTimer = null;
    if (!pvp || pvp.state.phase === 'finished' || replacedByOtherTab) return;
    try {
      await pvpClient.connectPvp({ forceRefresh: pvpReconnectTries >= 2 });
    } catch {
      schedulePvpReconnect();
    }
  }, delay);
}

pvpClient.onPvpMessage((msg) => {
  if (msg.type === 'rematch_requested' && rematchBtnRef && !$('card').hidden) {
    rematchBtnRef.disabled = false;
    rematchBtnRef.textContent = W.rematchIncoming(msg.nickname || '?');
  } else if (msg.type === 'rematch_waiting' && rematchBtnRef && !$('card').hidden) {
    rematchBtnRef.disabled = true;
    rematchBtnRef.textContent = W.rematchWaiting;
  }
  if (msg.type === 'hello') {
    replacedByOtherTab = false;
    if (pendingForfeit) {
      pendingForfeit = false;
      pvpClient.sendPvp({ type: 'pvp_forfeit' });
    }
  }
  if (msg.type === 'match_start' || msg.type === 'match_rejoin') {
    clearPvpTimers();
    if (!saved.quiet) sound.wake(); else sound.sleep();
    selectedKind = null;
    panel.close({ keepWait: true });
    setNightMode(records.stadiumTheme === 'night');
    bannerText = ''; bannerUntil = 0; cheer = 0; speedUntil = 0; $('speed-badge').hidden = true;
    const prevUnsent = msg.type === 'match_rejoin' ? pvp?.unsentSwing : null;
    pvp = { state: msg.state, wait: null, pendingSwitch: false, hiddenPitch: false, hiddenSwingTimer: null, unsentSwing: null, pendingEnd: null };
    setPvpTimer(msg);
    skillArmed = null; later = null; away = null;
    $('menu').hidden = $('card').hidden = true;
    document.body.classList.remove('away'); document.body.classList.add('live');
    colours = [INK, RED]; document.body.style.setProperty('--them', RED); document.body.style.setProperty('--me', INK);
    if (prevUnsent && prevUnsent.pitchNum === msg.state.pitchNum && msg.state.phase === 'batter_swing' && msg.state.batterIndex === msg.state.meIndex) {
      if (!pvpClient.sendPvp(prevUnsent.payload)) pvp.unsentSwing = prevUnsent;
      enterPvpTurn(msg.state, { skipBreak: true });
      if (pvp) { pvp.wait = 'result'; setPvpStatus(W.pvpEnding); }
    } else {
      enterPvpTurn(msg.state, { thrown: msg.thrown, pitcherSkill: msg.pitcherSkill, turnRemainingMs: msg.turnRemainingMs, skipBreak: true });
    }
  } else if (msg.type === 'pvp_sync' && pvp) {
    pvp.state = msg.state;
    skillArmed = null;
    setPvpTimer(msg);
    enterPvpTurn(msg.state, { thrown: msg.thrown, pitcherSkill: msg.pitcherSkill, turnRemainingMs: msg.turnRemainingMs, skipBreak: true });
  } else if (msg.type === 'pitch_thrown' && pvp) {
    pvp.state = msg.state;
    setPvpTimer(msg);
    const meBatting = msg.state.batterIndex === msg.state.meIndex;
    if (meBatting) {
      startPvpIncomingPitch(msg.state, msg.thrown, msg.pitcherSkill, msg.turnRemainingMs);
    } else {
      startPvpPitcherFlight(msg.state, msg.thrown, msg.pitcherSkill);
    }
  } else if (msg.type === 'pitch_result' && pvp) {
    const prevState = pvp.state;
    const wasPitching = prevState.pitcherIndex === prevState.meIndex;
    pvp.state = msg.state;
    pvp.unsentSwing = null;
    pvp.hiddenPitch = false;
    if (pvp.hiddenSwingTimer) { clearTimeout(pvp.hiddenSwingTimer); pvp.hiddenSwingTimer = null; }
    setPvpTimer(msg);
    const ev = msg.event;
    if (ev.switched || msg.auto) skillArmed = null;
    pvp.pendingSwitch = !!ev.switched && msg.state.phase !== 'finished';
    if (ev.batterSkill) showCutIn(ev.batterSkill);
    soon = null; finger = null; grip = null; later = null;
    thrown = ev.thrown; swung = ev.swing ?? null;
    syncPvpGame(msg.state, { keepSides: !!ev.switched, displayState: ev.switched ? prevState : null });
    if (ev.play) {
      atBatPitches = []; recapKey = '';
      const big = ev.ball?.type === 'homer';
      setPitcherCam(false);
      look(1); scene = direct(ev.play, 'live', over(ev.thrown)); look(eased());
      mode = 'play'; live = true; t0 = now(); held = 0;
      if (big) { shake = t0; setBanner(W.hrDist(Math.round((ev.ball?.feet ?? 420) * 0.3048)), 3.2, 1.0); sound.play.organ(); if (!calm) spawnCelebration('homer'); }
      if (!ev.walk) showHitStat(ev.ball);
      ends = Math.min(ev.walk ? 1.8 : 2.3, (scene.end - CONTACT) / HASTE);
      const hit = ev.walk ? W.walk : W.hits[ev.short];
      const runsDelta = ev.runsDelta ?? 0;
      const good = wasPitching ? !hit && !runsDelta : !!hit || runsDelta > 0;
      const headline = !hit ? (ev.play.outs.length > 1 ? W.dp : W.out) : (!wasPitching ? hit : big ? W.HRagainst : W.hit(hit));
      const sub = runsDelta ? (wasPitching ? W.lost(runsDelta) : W.scored(runsDelta)) : '';
      const callTag = ev.walk ? 'walk' : !hit ? (ev.play.outs.length > 1 ? 'dp' : 'out') : big ? (wasPitching ? 'hragainst' : 'homer') : 'hit';
      const prevO = prevState?.half?.outs ?? 0;
      const countSnap = ev.walk
        ? { balls: 4, ballsMax: 4, outs: ev.switched ? prevO : (msg.state.half?.outs ?? prevO) }
        : !hit
          ? { outs: Math.min(3, prevO + ev.play.outs.length) }
          : { outs: ev.switched ? prevO : (msg.state.half?.outs ?? prevO) };
      word(headline, sub, good, callTag, countSnap);
      if (ev.walk) sound.play.glove();
      else if (big) { sound.play.crack(1); sound.play.cheer(1); }
      else if (hit) { sound.play.crack(.7); if (good) sound.play.cheer(.4); }
      else { sound.play.crack(.2); sound.play.glove(); if (wasPitching) sound.play.cheer(.3); }
    } else {
      live = false; shot = 0; look(0); mode = 'gone'; t0 = now(); ends = ev.out ? 1.65 : 1.15;
      if (!wasPitching) showSpeed(ev.thrown);
      if (ev.out || ev.switched) { atBatPitches = []; recapKey = ''; } else { syncRecap(); recordRecap(ev.thrown); }
      const basesForScene = ev.switched ? prevState.half.bases : msg.state.half.bases;
      scene = new Scene('live'); setUp(scene, [1, 2, 3].filter((b) => basesForScene[b - 1])); breathe();
      if (ev.swing) swing(scene, 0.16, over(ev.swing));
      if (ev.ball?.type === 'foul') {
        const contactSpot = over(ev.thrown);
        scene.fly(0, 0.16, contactSpot.to, { trail: false, high: contactSpot.high, arc: 0.4 });
        const a = ev.ball.turn * Math.PI / 180;
        scene.fly(0.16, 0.85, [Math.sin(a) * 190, Math.cos(a) * 190], { arc: 60, leaves: true });
        scene.gone = 0.85;
        sound.play.crack(0);
      } else {
        const contactSpot = over(ev.thrown);
        scene.fly(0, 0.22, contactSpot.to, { trail: true, high: contactSpot.high, arc: 0.35 });
        if (ev.swing) sound.play.whiff();
        sound.play.glove(0.22);
      }
      if (ev.out) {
        scene.players.B.pose(0.2, 0.5, { lean: .25, bend: .5, tall: .9 });
        if (wasPitching) { sound.play.cheer(.35); setBanner(W.k, 2.0, 0.7); }
      }
      const good = ev.ball?.type === 'ball' ? !wasPitching : (wasPitching && ev.ball?.type !== 'foul');
      const callTag = ev.out ? 'k' : { foul: 'foul', ball: 'ball', miss: 'miss', looked: 'strike' }[ev.ball?.type] || '';
      const prevO = prevState?.half?.outs ?? 0;
      const countSnap = ev.out
        ? { strikes: 3, strikesMax: 3, outs: Math.min(3, prevO + 1) }
        : { balls: msg.state.half?.balls ?? 0, strikes: msg.state.half?.strikes ?? 0, outs: msg.state.half?.outs ?? 0 };
      word(ev.out ? W.k : { foul: W.foul, ball: W.ball, miss: W.miss, looked: W.strike }[ev.ball?.type] || '', '', good, callTag, countSnap);
    }
    updateSkillBtn();
  } else if (msg.type === 'pvp_emote' && pvp) {
    const sender = pvp.state.players.find((p) => p.uid === msg.fromUid);
    showEmote(sender?.nickname || '?', msg.id);
  } else if (msg.type === 'opponent_disconnected' && pvp) {
    const gMs = typeof msg.graceMs === 'number' && msg.graceMs > 0 ? msg.graceMs : 30000;
    setPvpStatus(W.pvpOppDC, Date.now() + gMs, gMs);
  } else if (msg.type === 'opponent_reconnected' && pvp) {
    setPvpStatus(pvpStatusFor(pvp.state));
  } else if (msg.type === 'ws_closed' && pvp) {
    // Code 4000 means replaced by another tab of the same account — do NOT enter a reconnect ping-pong loop!
    if (msg.code === 4000) {
      replacedByOtherTab = true;
      clearPvpTimers();
      pvp = null; pvpDeadline = 0;
      $('pvp-status').hidden = true; $('emote-bar').hidden = true; $('skill-btn').hidden = true;
      menu();
      return;
    }
    if (!msg.intentional && pvp.state.phase !== 'finished') {
      setPvpStatus(W.pvpReconnecting);
      schedulePvpReconnect();
    } else if (pvp.state.phase === 'finished' && !pvpEndFallbackTimer) {
      pvpEndFallbackTimer = setTimeout(() => {
        pvpEndFallbackTimer = null;
        if (pvp && pvp.state.phase === 'finished') showPvpEndCard({ state: pvp.state, elo: null });
      }, 2500);
    }
  } else if (msg.type === 'ws_closed' && msg.code === 4000) {
    replacedByOtherTab = true;
  } else if (msg.type === 'match_end' && pvp) {
    // Let walk-off HR / final pitch animations finish before popping the result card (forfeit shows immediately)
    if ((mode === 'play' || mode === 'gone') && msg.state.endReason !== 'forfeit') {
      pvp.pendingEnd = msg;
    } else {
      showPvpEndCard(msg);
    }
  }
});

// ------------------------------------------------------------------ frame and hands
let last = 0;
const eased = () => shot * shot * (3 - 2 * shot);
/** What the zone shows now. Previews (incoming pitch ring & batter guess band) are ONLY shown in casual 'match' mode; challenges & PvP are pure skill with no previews. */
function plate(s) {
  if (!g || ['menu', 'break', 'pvp_wait'].includes(mode) || shot > .5) return null;
  const alpha = 1 - 2 * shot, way = mode === 'pitch' && thrown?.travel ? (s - RELEASE) / thrown.travel : 1;
  const isPro = g.mode !== 'match';
  const effectiveTurns = thrown?.turns ?? bot.TURNS;
  if (!g.top) {
    const showRing = !isPro || skillArmed === 'hawk' || thrown?.hawk;
    const ball = !showRing || !thrown ? null : way < (thrown.shows ?? 0) ? null : way < effectiveTurns && !thrown.missed ? bot.seems(thrown) : thrown;
    return { alpha, bat: swung ?? cell, batScale: batSizeScale(skillArmed), activeSkill: skillArmed, ball, recap: atBatPitches };
  }
  const came = swung && s > cross + swung.off - .14, bat = came || live ? swung : want;
  const hideGuess = isPro && !came && !live;
  return {
    alpha,
    bat: hideGuess || (want?.hides && bat === want) ? null : bat,
    hides: !isPro && !!want?.hides && bat === want,
    ball: mode === 'aim' ? cell : (isPro ? null : thrown),
    recap: atBatPitches,
    batSide: curBatSide,
    gauge: ['aim', 'hold'].includes(mode) && { t: mode === 'hold' ? s - down : 0, row: (mode === 'hold' ? thrown : cell).y, left: skillArmed === 'reliever' ? 1 : g.left.me, greenScale: pitchGreenScale(skillArmed), activeSkill: skillArmed, selectedKind },
  };
}
function frame() {
  requestAnimationFrame(frame);
  const t = mode === 'menu' ? now() : away ?? now(), dt = Math.min(.05, t - last); last = t;
  // Skip wasted 60-120 FPS draws when desktop window is blurred, and throttle idle menu canvas to ~15 FPS
  if (mode !== 'menu' && away !== null) return;
  if (mode === 'menu' && !hasCelebration()) {
    if (menuDrawnOnce && (calm || t - lastMenuDrawAt < 0.066)) return;
    lastMenuDrawAt = t;
    menuDrawnOnce = true;
  }
  let s = clock(t);
  if (cheer > 0) cheer = Math.max(0, cheer - dt * 0.45);
  if (pvp && pvpDeadline) {
    const pct = clamp((pvpDeadline - Date.now()) / Math.max(1000, pvpDuration), 0, 1);
    const pctInt = Math.round(pct * 100);
    if (pctInt !== lastTimerPct) {
      lastTimerPct = pctInt;
      pvpTimerEl.style.setProperty('--pct-scale', String(pctInt / 100));
    }
  }
  if (speedUntil && t >= speedUntil) { speedUntil = 0; $('speed-badge').hidden = true; }
  if (later && t >= later.at) { const l = later; later = null; l.run(); }
  if (old && s > (hint ? 0 : .5)) { old = false; word('', hint); }
  if (mode === 'aim' && soon) { cell = soon; if (s >= .35) hold(s); }
  if (mode === 'hold' && s - down >= bot.FULL) release(down + bot.FULL, bot.FULL);
  const due = cross + (g?.top && swung ? swung.off : LATE);
  if (mode === 'pitch' && Number.isFinite(due) && s >= due && !(pvp && pvp.hiddenPitch)) settle(due, t);
  else if (['play', 'gone', 'break'].includes(mode) && s > ends) {
    if (pvp) enterPvpTurn(pvp.state);
    else next(t);
  }
  s = clock(t); const to = mode === 'menu' || mode === 'play' && s > 0 ? 1 : 0; shot += clamp(to - shot, -dt / .35, dt / .3); look(calm ? to : eased());
  const at = !live ? s : CONTACT + (s < 0 ? (held > 0 ? s * (g?.top ? 0 : .14 / held) : 0) : s * HASTE);
  const scoreNow = g ? total(g) : { them: 0, me: 0 };
  const activeProf = g?.top ? { hand: records.pitcherHand || 'R', slot: records.pitcherSlot || 'three' } : curPitcherProf;
  const stadiumInfo = {
    time: t, dt, cheer, calm,
    pvp: !!pvp,
    pvpTop: g?.mode === 'pvp' ? g.top : (pvp?.state?.top ?? true),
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
    pitcherHand: activeProf.hand,
    pitcherSlot: activeProf.slot,
    showForm: !!g && !['menu', 'play', 'break'].includes(mode),
    banner: t < bannerUntil ? bannerText : '',
  };
  draw(scene.frame(at, live ? Math.max(CONTACT, at) : at), calm ? 0 : clamp(.35 - (t - shake)) * (t > shake), plate(s), stadiumInfo);
}
addEventListener('resize', () => { size(); look(eased()); menuDrawnOnce = false; });
/** The clock stands while nobody looks (single-player only; PvP stays live so multi-tab testing and online timers never freeze). */
let away = null, woke = -9;
const leave = () => { if (pvp) return; away ??= now(); drop(); document.body.classList.add('away'); }, back = () => {
  if (pvp && pvp.hiddenPitch && mode === 'pitch' && !document.hidden) {
    pvp.hiddenPitch = false;
    if (pvp.hiddenSwingTimer) { clearTimeout(pvp.hiddenSwingTimer); pvp.hiddenSwingTimer = null; }
    t0 = now();
  }
  if (away === null) return; t0 += now() - away; if (later) later.at += now() - away; if (mode === 'pitch' && !g.top) t0 = Math.max(t0, now()); away = null; woke = now(); document.body.classList.remove('away');
};
document.body.dataset.away = W.paused;
document.addEventListener('visibilitychange', () => document.hidden ? leave() : back());
addEventListener('blur', leave); addEventListener('focus', back);

const free = (e) => mode === 'menu' || mode === 'pvp_wait' || (e.target !== fieldCanvas && (e.target.closest?.('nav') || e.target.closest?.('#panel') || e.target.closest?.('#card') || e.target.closest?.('#challenge-toast') || e.target.closest?.('#skill-btn') || e.target.closest?.('#cam-btn') || e.target.closest?.('#pitch-bar') || e.target.closest?.('#emote-bar'))), mouse = (e) => e.pointerType === 'mouse', at = (e) => g.top ? pitchAt(e.clientX, e.clientY) : batAt(e.clientX, e.clientY);
/** The press that brings the player back to the page is not a pitch or a swing. */
const waking = () => { back(); return now() - woke < .3; };
// My bat: mouse carries + click swings. On touch: one-thumb drag+release OR two-thumb (1st thumb aims, 2nd thumb taps to swing!).
addEventListener('pointerdown', (e) => {
  sound.resumeIfNeeded();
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
  // Ignore extra fingers while holding to pitch so a stray touch never yanks `grip`
  if (mode === 'hold' && finger !== null && e.pointerId !== finger) return;
  if (mode !== 'hold') finger = e.pointerId;
  grip = null;
  if (thumb && !g.top) {
    if (mode !== 'pitch') press(t);
    if (g && !g.top && mode === 'pitch') carry(e);
  } else {
    press(t, at(e));
    if (thumb && g.top) grip = { x: e.clientX, y: e.clientY, bat: at(e) };
  }
});
/** Continuous free-aim thumb slide while holding to pitch (small deadzone suppresses finger tremor). */
function slide(e) {
  grip ??= { x: e.clientX, y: e.clientY, bat: cell };
  const by = cellDelta(e.clientX - grip.x, e.clientY - grip.y);
  if (Math.hypot(by.x, by.y) < 0.08) return;
  const x = clamp(grip.bat.x + by.x, -1.85, 1.85), y = clamp(grip.bat.y + by.y, -2.05, 2.05);
  if (Math.hypot(x - cell.x, y - cell.y) >= 0.05) { thrown = cell = { x, y }; catcher(evTime(e) - t0); }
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
addEventListener('touchmove', (e) => { if (mode !== 'menu' && !e.target.closest?.('#pitch-bar') && !e.target.closest?.('#panel')) e.preventDefault(); }, { passive: false });
const WAYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }, key = (e) => ['Space', 'Enter'].includes(e.code) && !free(e);
addEventListener('keydown', (e) => {
  sound.resumeIfNeeded();
  if (e.code === 'Escape' && mode === 'menu' && panel.isOpen()) return panel.close();
  if (e.code === 'Escape' && mode !== 'menu') return e.repeat || $('quit').click();
  if (mode === 'menu' && !$('card').hidden && e.target === document.body && ['Space', 'Enter'].includes(e.code)) return $('more').click();
  if (mode !== 'menu' && WAYS[e.code]) {
    e.preventDefault();
    const step = 0.5;
    const x = clamp(cell.x + WAYS[e.code][0] * step, -1.85, 1.85);
    const y = clamp(cell.y + WAYS[e.code][1] * step, -2.05, 2.05);
    cell = { x, y };
    if (mode === 'hold' && g?.top) { thrown = cell; catcher(evTime(e) - t0); }
  }
  if (mode !== 'menu' && e.code === 'Digit0') {
    cell = { x: 0, y: 0 };
    if (mode === 'hold' && g?.top) { thrown = cell; catcher(evTime(e) - t0); }
  }
  if (!key(e)) return; e.preventDefault(); if (!e.repeat && !waking()) press(evTime(e)); });
addEventListener('keyup', (e) => { if (key(e)) { e.preventDefault(); lift(evTime(e)); } });
const label = () => { $('sound').textContent = saved.quiet ? W.soundOff : W.soundOn; }; label();
$('sound').onclick = () => { save('quiet', saved.quiet ? 0 : 1); label(); if (saved.quiet) sound.sleep(); else sound.wake(); if (mode !== 'menu') $('sound').blur(); };

const panel = createPanel({
  getRecords: () => records,
  setRecords: (r) => { saveRecords(r); if (mode === 'menu') menu(); },
  onAuthChange: () => { if (mode === 'menu') refreshBar(); },
  isInGame: () => mode !== 'menu',
});
$('stats-btn').onclick = () => panel.showStats();
$('skills-btn').onclick = () => panel.showSkills();
$('pvp-btn').onclick = () => { replacedByOtherTab = false; panel.showPvp(); };
$('rank-btn').onclick = () => panel.showLeaderboard();
$('auth-btn').onclick = () => panel.showAccount();
net.subscribe((st) => {
  if (mode === 'menu') refreshBar();
  if (st.online && st.signedIn) {
    if (!replacedByOtherTab && !pvpClient.isConnected()) pvpClient.connectPvp().catch(() => {});
  } else if (pvpClient.isConnected()) {
    pvpClient.closePvp();
  }
});
const inviteRoom = new URLSearchParams(location.search).get('room');
net.initNet().then((st) => {
  if (st.online && st.signedIn) {
    if (records.games > 0 || records.updatedAt > 0) {
      net.syncRecords(records).then((synced) => { if (synced) { saveRecords(synced); if (mode === 'menu') menu(); } }).catch(() => {});
    }
    if (inviteRoom && mode === 'menu') panel.joinRoomByCode(inviteRoom);
    else pvpClient.connectPvp().catch(() => {});
  } else if (inviteRoom && st.online && mode === 'menu') {
    panel.showPvp();
  }
});

size(); menu(); frame();
export const peek = () => ({ mode, t: clock(now()), cross, thrown, want, swung, cell, g, shot, down, soon, live, pvp });        // for the browser check
