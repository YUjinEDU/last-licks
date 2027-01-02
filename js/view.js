// The canvas: one field, seen from behind the plate for the pitch and from high up for the play, and the strike zone.
import { ALL_KINDS, CHOICE, FULL, MARKS, TAP, green, slotMods } from './bot.js';
import { BOX } from './direct.js';
import { CAMERAS, SPOTS, ground, project, sizeAt } from './field.js';
import { W as WORDS } from './lang.js';
import { PATH, place } from './rules.js';
const PAPER = '#dbe7d2', WHITE = '#fff'; export const INK = '#16233f', RED = '#bf241b', BLUE = '#1f5bb5', OFF = '#f2c14b';
const g = document.getElementById('field').getContext('2d', { alpha: false }), mix = (a, b, u) => a + (b - a) * u, HOME = structuredClone(SPOTS[8]), PLATE = [1, 1.6];
export const cam = CAMERAS.live = {}, inks = { field: INK, bat: RED, batStick: null }; let near, mound, wide, lines, seen, nearZone, moundZone, tall, pitcherCam = false, nightMode = false;
let bgCanvas = null, bgCtx = null, bgKey = '';
const particles = [];
const curZone = () => (pitcherCam ? moundZone : nearZone);
const curNear = () => (pitcherCam ? mound : near);
const lineInk = () => (nightMode ? '#94a3b8' : INK);
const haloInk = () => (nightMode ? '#0d1b2a' : PAPER);

export function setPitcherCam(on) { pitcherCam = !!on; seen = ''; bgKey = ''; }
export function setNightMode(on) { nightMode = !!on; bgKey = ''; }
export function clearCelebration() { particles.length = 0; }
export function hasCelebration() { return particles.length > 0; }
export function spawnCelebration(kind = 'homer') {
  const W = cam.w || 1200, H = cam.h || 800;
  const colors = ['#f2c14b', '#bf241b', '#38bdf8', '#22c55e', '#f472b6', '#ffffff'];
  if (kind === 'homer') {
    for (let b = 0; b < 4; b++) {
      const cx = W * (0.2 + 0.2 * b), cy = H * (0.16 + 0.08 * (b % 2));
      const col = colors[b % colors.length];
      for (let i = 0; i < 24; i++) {
        const ang = (Math.PI * 2 * i) / 24 + Math.random() * 0.2;
        const spd = 110 + Math.random() * 190;
        particles.push({ kind: 'spark', x: cx, y: cy, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, life: 1.1 + Math.random() * 0.5, max: 1.5, color: i % 3 === 0 ? '#fff' : col, r: 4 + Math.random() * 4 });
      }
    }
  } else {
    for (let i = 0; i < 65; i++) {
      particles.push({ kind: 'confetti', x: Math.random() * W, y: -20 - Math.random() * 160, vx: (Math.random() - 0.5) * 90, vy: 110 + Math.random() * 160, life: 2.2 + Math.random() * 1.1, max: 3.3, color: colors[i % colors.length], r: 6 + Math.random() * 5, rot: Math.random() * 6 });
    }
  }
}

export function size() {
  const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio, 2);
  if (!W || !H) return;
  tall = W / H <= .75;                    // the same line as in style.css
  g.canvas.width = W * dpr; g.canvas.height = H * dpr;
  const w = tall ? 780 : Math.max(1200, 900 * W / H), h = w * H / W, low = h - 900;
  wide = tall ? { ...CAMERAS.tall, w, h, cy: 500 + low * .5 } : { ...CAMERAS.wide, w, h, cx: w / 2, cy: 492 + low };
  if (tall) {                                     // a tall screen: elevated catcher view with open pitcher-to-plate flight lane
    const top = h * .29, k = Math.min(1, (h - 110 - top) / 1120); near = { w, h, pitch: 22, back: 60, up: 126, zoom: 670 * k, cx: 390, cy: 0, body: 104 * Math.max(.75, k) };
    near.cy = top - project(near, HOME)[1];
    mound = { w, h, pitch: 12, back: 92, up: 24, zoom: 620 * k, cx: 390, cy: h * 0.44, body: 128 * Math.max(.75, k), reverse: true };
  } else {
    near = { w, h, pitch: 17.5, back: 64, up: 58, zoom: 820, cx: w / 2, cy: 358 + low * .5, body: 100 };
    mound = { w, h, pitch: 10, back: 92, up: 22, zoom: 860, cx: w / 2, cy: h * 0.47, body: 146, reverse: true };
  }
  const makeZone = (c, uScale, offset = false) => {
    const [x, y, s] = project(c, PLATE), b = sizeAt(c, PLATE), u = (tall ? 1.45 : 1) * uScale;
    return { x: offset ? x + (u - 1) * .4 * b : x, y: y - ((offset ? .12 : .13) + .5 * u) * b, w: .46 * u * b, h: .5 * u * b, a: .46 * u * b / 1.5, c: .5 * u * b / 1.5, s, plate: y, b };
  };
  nearZone = makeZone(near, tall ? 0.84 : 0.90, false);
  moundZone = makeZone(mound, 1.32, true);
  seen = ''; bgKey = '';
}
/** 0: behind the plate (or pitcher mound when pitcherCam is active), 1: high up. */
export const look = (u) => {
  const from = pitcherCam && u < 0.05 ? mound : near;
  cam.reverse = !!from.reverse && u < 0.05;
  for (const k in wide) cam[k] = mix(from[k], wide[k], u);
};

/** Where this pitch, or the best spot of this bat, crosses the plate: the spot on the ground and the height, as Scene.fly takes them. For the batter: how high he brings the bat, in his own heights, and how far he steps for its end to get there. */
export function over(pitch) {
  const z = curZone(), c = curNear(), { x, y } = place(pitch);
  const dx = c.reverse ? -(z.x - c.cx + x * z.a) / z.s : (z.x - c.cx + x * z.a) / z.s;
  const to = [dx, PLATE[1]], up = z.plate - z.y + y * z.c, own = .8 * z.b;
  return { to, high: up / z.s - 4, reach: up / own, step: to[0] + 1 - BOX[0] - own / z.s };
}
/** Visual Magnus break vector (pixels, up is plus) using consistent Statcast HB/IVB directions. Flips horizontally for LHP and reverse pitcher cam. */
export const apart = (pitch) => {
  if (!pitch || pitch.missed || pitch.slip) return [0, 0];
  const z = curZone(), c = curNear(), spec = ALL_KINDS[pitch.kind] ?? ALL_KINDS.fast;
  const sm = slotMods(pitch.slot);
  const mul = pitch.magic ? 1.45 : 1;
  const dir = (c.reverse ? -1 : 1) * (pitch.hand === 'L' ? -1 : 1);
  return [(spec.hb ?? 0) * sm.hb * z.a * mul * dir, (spec.ivb ?? 0) * sm.ivb * z.c * mul];
};
/** Visual pitcher arm-slot release offset (pixels, up is plus), scaled by mound body height and centered off '1' for unmistakable overhand / 3/4 / sidearm LHP & RHP looks. */
export const releaseSlot = (pitch) => {
  if (!pitch) return [0, 0];
  const c = curNear(), bodyH = sizeAt(c, SPOTS[1]), dir = (c.reverse ? -1 : 1) * (pitch.hand === 'L' ? -1 : 1);
  const slot = pitch.slot || 'three';
  // Compensate GLYPHS[1].hand x (-0.14) so LHP never cancels out to the center of '1'.
  const baseFix = 0.14 * bodyH;
  if (slot === 'over') return [baseFix - dir * 0.16 * bodyH, 0.54 * bodyH];
  if (slot === 'side') return [baseFix - dir * 0.86 * bodyH, -0.22 * bodyH];
  return [baseFix - dir * 0.48 * bodyH, 0.18 * bodyH];
};
const cells = (px, py) => { const z = curZone(), c = curNear(), k = c.w / innerWidth; return { x: px * k / z.a, y: -py * k / z.c }; }, reached = ({ x, y }) => ({ x: Math.min(1.7, Math.max(-1.5, x)), y: Math.min(2.1, Math.max(-2.1, y)) });
/** Where a point of the page is, in cells from the middle of the zone. */
const spot = (px, py) => { const z = curZone(), p = cells(px, py), o = { x: z.x / z.a, y: -z.y / z.c }; return { x: p.x - o.x, y: p.y - o.y }; };
/** Continuous free-aim pitching coordinate (borderline corners & intentional chase balls allowed). */
const pitchReached = ({ x, y }) => ({ x: Math.min(1.85, Math.max(-1.85, x)), y: Math.min(2.05, Math.max(-2.05, y)) });
export const pitchAt = (px, py) => pitchReached(spot(px, py));
/** The cell a point of the page belongs to (kept for compatibility). */
export function cellAt(px, py, thumb) { const p = spot(px, py), to = (v) => Math.abs(v) < (thumb ? .8 : .5) ? 0 : Math.sign(v); return { x: to(p.x), y: to(p.y) }; }
/** The bat under a point of the page, and a bat that is moved along with a thumb, by so many pixels. */
export const batAt = (px, py) => reached(spot(px, py)), moved = (bat, px, py) => { const by = cells(px, py); return reached({ x: bat.x + by.x, y: bat.y + by.y }); }, cellDelta = (px, py) => cells(px, py);

const colour = (id) => id === 'ball' ? WHITE : id.startsWith('markX') ? RED : id.startsWith('bat') && inks.batStick ? inks.batStick : /^(bodyB|bodyr|bat)/.test(id) ? inks.bat : inks.field;

// Sparse, tasteful seated spectators (head + shoulder silhouette) so bleachers feel lively without clutter.
const FENCE_R = (a) => 330 + 62 * Math.cos(2 * a);
const CROWD = (() => {
  const list = [];
  let s = 1337;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let row = 0; row < 3; row++) {
    const count = 16 + row * 2;
    for (let i = 0; i < count; i++) {
      if (rnd() < 0.34) continue; // natural empty seats for airy look
      const deg = -43 + (86 * (i + 0.5)) / count + (rnd() - 0.5) * 1.4;
      if (Math.abs(deg) < 12) continue; // keep center clean below scoreboard
      list.push({
        deg,
        row,
        phase: rnd() * 6.28,
        tone: Math.floor(rnd() * 5),
        size: 0.85 + rnd() * 0.25,
      });
    }
  }
  return list;
})();

function drawSpectator(px, py, rad, color) {
  // Soft mini head + shoulders silhouette (minimalist editorial illustration style)
  g.fillStyle = color;
  g.beginPath();
  g.arc(px, py + rad * 1.15, rad * 1.05, Math.PI, 0);
  g.fill();
  g.beginPath();
  g.arc(px, py, rad * 0.62, 0, Math.PI * 2);
  g.fill();
}

/** Shared scoreboard renderer with localized labels & width fitting (no mid-word .slice clipping). */
function drawScoreboard(sx, syBase, bw, bh, info, t, calm, { withPosts = false, postScale = 1, radius = 8, minSmall = 8, minScore = 11, minTicker = 7.5 } = {}) {
  const topY = syBase - bh;
  if (withPosts) {
    g.globalAlpha = 0.9; g.strokeStyle = lineInk(); g.lineWidth = Math.max(3, 4.5 * postScale);
    g.beginPath();
    g.moveTo(sx - bw * 0.3, syBase + 16 * postScale); g.lineTo(sx - bw * 0.3, syBase);
    g.moveTo(sx + bw * 0.3, syBase + 16 * postScale); g.lineTo(sx + bw * 0.3, syBase);
    g.stroke();
  }
  g.globalAlpha = 0.96; g.fillStyle = '#18352a';
  g.beginPath(); g.roundRect(sx - bw / 2, topY, bw, bh, radius); g.fill();
  g.lineWidth = Math.max(3, 4 * postScale); g.strokeStyle = lineInk(); g.stroke();
  const pad = bw * (withPosts ? 0.06 : 0.05);
  g.fillStyle = '#10241c';
  g.beginPath(); g.roundRect(sx - bw / 2 + pad, topY + pad, bw - pad * 2, bh - pad * 2, 5); g.fill();

  const fSmall = Math.max(minSmall, bh * 0.17), fScore = Math.max(minScore, bh * (withPosts ? 0.27 : 0.28));
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const them = info?.them ?? 0, me = info?.me ?? 0, inn = info?.inning ?? 1, topHalf = info?.top ?? true;
  const modeLabel = info?.pvp ? `${inn}${info?.pvpTop ? '▲' : '▼'}` : info?.mode === 'bat' ? (WORDS.boardBat || 'BAT') : info?.mode === 'pitch' ? (WORDS.boardPit || 'PIT') : `${inn}${topHalf ? '▲' : '▼'}`;
  g.font = `800 ${fSmall}px "National Park", Jua, sans-serif`; g.fillStyle = OFF;
  g.fillText(modeLabel, sx - bw * 0.31, topY + bh * 0.28);
  g.font = `800 ${fScore}px "National Park", Jua, sans-serif`; g.fillStyle = '#fff8dc';
  const scoreTxt = info?.mode === 'bat' ? `${me}` : info?.mode === 'pitch' ? `${info.row ?? 0}/27` : `${them} : ${me}`;
  g.fillText(scoreTxt, sx + bw * 0.1, topY + bh * 0.28);

  const by = topY + bh * 0.56, bulbR = Math.max(withPosts ? 2.2 : 3, bh * 0.055), left = sx - bw / 2;
  const drawBulbs = (label, xStart, count, max, color) => {
    g.font = `800 ${fSmall * 0.9}px "National Park", Jua, sans-serif`; g.fillStyle = '#a8c3b4'; g.fillText(label, xStart, by);
    for (let i = 0; i < max; i++) {
      g.beginPath(); g.arc(xStart + bw * 0.065 + i * bulbR * 2.7, by, bulbR, 0, Math.PI * 2);
      g.fillStyle = i < count ? color : '#25473a'; g.fill();
    }
  };
  drawBulbs('B', left + bw * 0.14, info?.balls ?? 0, 3, OFF);
  drawBulbs('S', left + bw * 0.48, info?.strikes ?? 0, 2, '#f08a3c');
  drawBulbs('O', left + bw * 0.74, info?.outs ?? 0, 2, '#e04f44');

  const banner = info?.banner || WORDS.parkName || 'LAST LICKS PARK';
  const flash = info?.banner && !calm && Math.sin(t * 14) > 0;
  g.fillStyle = flash ? RED : '#0c1c15';
  g.beginPath(); g.roundRect(left + pad * 1.4, topY + bh * 0.71, bw - pad * 2.8, bh * 0.2, 3); g.fill();
  g.font = `800 ${Math.max(minTicker, bh * 0.15)}px "National Park", Jua, sans-serif`;
  g.fillStyle = flash ? WHITE : OFF;
  g.fillText(banner, sx, topY + bh * 0.815, bw - pad * 3.6);
  g.globalAlpha = 1;
}

/** Pre-render static sky, bleachers, walls, floodlights, net & ground lines into an offscreen canvas. */
function ensureStaticBg(k) {
  const cw = g.canvas.width, ch = g.canvas.height;
  const key = `${cw}|${ch}|${cam.w.toFixed(1)}|${cam.h.toFixed(1)}|${cam.pitch.toFixed(2)}|${cam.back.toFixed(1)}|${cam.up.toFixed(1)}|${cam.zoom.toFixed(1)}|${cam.cx.toFixed(1)}|${cam.cy.toFixed(1)}|${nightMode ? 1 : 0}|${cam.reverse ? 1 : 0}`;
  if (bgCanvas && bgKey === key) return;
  if (!bgCanvas) {
    bgCanvas = document.createElement('canvas');
    bgCtx = bgCanvas.getContext('2d', { alpha: false });
  }
  bgCanvas.width = cw; bgCanvas.height = ch;
  bgKey = key;
  const c = bgCtx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (nightMode) {
    const bg = c.createLinearGradient(0, 0, 0, ch);
    bg.addColorStop(0, '#0d1b2a'); bg.addColorStop(0.45, '#172a3a'); bg.addColorStop(1, '#1e3a2f');
    c.fillStyle = bg;
  } else {
    c.fillStyle = PAPER;
  }
  c.fillRect(0, 0, cw, ch);
  c.setTransform(k, 0, 0, k, 0, 0); c.lineCap = c.lineJoin = 'round';
  const projUp = (x, y, z) => { const [px, py, s] = project(cam, [x, y]); return [px, py - z * s, s]; };
  const sInk = lineInk();

  if (cam.reverse) {
    const rowPts = (y, z, halfW = 135, steps = 20) => Array.from({ length: steps + 1 }, (_, i) => {
      const x = -halfW + (2 * halfW * i) / steps;
      return projUp(x, y - Math.abs(x) * 0.18, z);
    });
    const bot = rowPts(-36, 0), top = rowPts(-106, 56);
    c.beginPath(); bot.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    for (let i = top.length - 1; i >= 0; i--) c.lineTo(top[i][0], top[i][1]);
    c.closePath(); c.fillStyle = nightMode ? '#142338' : '#c8d8be'; c.fill();
    c.strokeStyle = nightMode ? '#5b7aa1' : INK; c.globalAlpha = 0.28; c.lineWidth = 2; c.stroke();
    for (let r = 0; r < 5; r++) {
      const pts = rowPts(-44 - r * 14, 10 + r * 10);
      c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.strokeStyle = sInk; c.globalAlpha = nightMode ? 0.28 : 0.2; c.lineWidth = 1.8; c.stroke();
    }
    const wallBot = rowPts(-34, 0, 120), wallTop = rowPts(-34, 9, 120);
    c.beginPath(); wallBot.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    for (let i = wallTop.length - 1; i >= 0; i--) c.lineTo(wallTop[i][0], wallTop[i][1]);
    c.closePath(); c.globalAlpha = 0.86; c.fillStyle = '#2d5a43'; c.fill();
    c.globalAlpha = 0.72; c.strokeStyle = OFF; c.lineWidth = 2.4;
    c.beginPath(); wallTop.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
    c.globalAlpha = nightMode ? 0.26 : 0.16; c.strokeStyle = sInk; c.lineWidth = 2;
    for (const ax of [-75, -35, 35, 75]) {
      const [x0, y0] = projUp(ax, -36 - Math.abs(ax) * 0.18, 0), [x1, y1] = projUp(ax, -106 - Math.abs(ax) * 0.18, 56);
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    }
    c.globalAlpha = nightMode ? 0.22 : 0.14; c.strokeStyle = sInk; c.lineWidth = 1.2;
    for (let x = -48; x <= 48; x += 8) {
      const [x0, y0] = projUp(x, -34, 9), [x1, y1] = projUp(x, -34, 34);
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    }
  } else {
    const arcPts = (fromDeg, toDeg, dr, z, steps = 28) => Array.from({ length: steps + 1 }, (_, i) => {
      const a = (fromDeg + (toDeg - fromDeg) * (i / steps)) * Math.PI / 180;
      const r = FENCE_R(a) + dr;
      return projUp(Math.sin(a) * r, Math.cos(a) * r, z);
    });
    const botArc = arcPts(-46, 46, 6, 0), topArc = arcPts(-46, 46, 86, 44);
    c.beginPath(); botArc.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    for (let i = topArc.length - 1; i >= 0; i--) c.lineTo(topArc[i][0], topArc[i][1]);
    c.closePath(); c.fillStyle = nightMode ? '#142338' : '#c8d8be'; c.fill();
    c.strokeStyle = nightMode ? '#5b7aa1' : INK; c.globalAlpha = 0.32; c.lineWidth = 2; c.stroke();
    if (nightMode) {
      for (const deg of [-38, -18, 18, 38]) {
        const a = deg * Math.PI / 180, r = FENCE_R(a) + 86;
        const [x0, y0] = projUp(Math.sin(a) * r, Math.cos(a) * r, 44);
        const [x1, y1, s] = projUp(Math.sin(a) * r, Math.cos(a) * r, 86);
        c.globalAlpha = 0.8; c.strokeStyle = '#64748b'; c.lineWidth = 3;
        c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
        const gr = c.createRadialGradient(x1, y1, 2, x1, y1, Math.max(26, 36 * s));
        gr.addColorStop(0, 'rgba(255,250,210,0.95)'); gr.addColorStop(0.35, 'rgba(255,244,180,0.35)'); gr.addColorStop(1, 'rgba(255,244,180,0)');
        c.globalAlpha = 1; c.fillStyle = gr;
        c.beginPath(); c.arc(x1, y1, Math.max(26, 36 * s), 0, Math.PI * 2); c.fill();
      }
    }
    for (let row = 0; row < 4; row++) {
      const pts = arcPts(-45, 45, 16 + row * 19, 8 + row * 9, 24);
      c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.strokeStyle = sInk; c.globalAlpha = nightMode ? 0.28 : 0.22; c.lineWidth = 1.8; c.stroke();
    }
    const wallBot = arcPts(-45, 45, 0, 0, 28), wallTop = arcPts(-45, 45, 0, 10, 28);
    c.beginPath(); wallBot.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    for (let i = wallTop.length - 1; i >= 0; i--) c.lineTo(wallTop[i][0], wallTop[i][1]);
    c.closePath(); c.globalAlpha = 0.82; c.fillStyle = '#2d5a43'; c.fill();
    c.globalAlpha = 0.7; c.strokeStyle = OFF; c.lineWidth = 2.4;
    c.beginPath(); wallTop.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
    c.globalAlpha = 0.9; c.strokeStyle = OFF; c.lineWidth = 3.2;
    for (const deg of [-45, 45]) {
      const a = deg * Math.PI / 180, r = FENCE_R(a);
      const [x0, y0] = projUp(Math.sin(a) * r, Math.cos(a) * r, 0), [x1, y1] = projUp(Math.sin(a) * r, Math.cos(a) * r, 58);
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    }
  }
  c.globalAlpha = nightMode ? .55 : .4; c.strokeStyle = nightMode ? '#d8f3dc' : INK; c.lineWidth = 2.5; c.stroke(lines[0]);
  c.globalAlpha = 1; c.fillStyle = WHITE; c.fill(lines[1]); c.stroke(lines[1]);
}

/** Draw animated cheering crowd & center-field scoreboard (static backdrop comes from offscreen bgCanvas). */
function stadium(info) {
  const projUp = (x, y, z) => { const [px, py, s] = project(cam, [x, y]); return [px, py - z * s, s]; };
  const t = info?.time ?? 0, cheer = info?.cheer ?? 0, calm = info?.calm ?? false;
  const palette = ['#5c768d', '#b85d52', '#d4a84f', '#6b8e72', '#f3f5ef'];
  g.globalAlpha = 0.62;
  for (const c of CROWD) {
    const a = c.deg * Math.PI / 180, r = FENCE_R(a) + 20 + c.row * 22;
    const hop = calm ? 0 : cheer > 0 ? Math.abs(Math.sin(t * 11 + c.phase)) * (3 + 6 * cheer) : Math.sin(t * 1.6 + c.phase) * 0.5;
    const [px, py, s] = projUp(Math.sin(a) * r, Math.cos(a) * r, 11 + c.row * 10 + hop);
    drawSpectator(px, py, Math.max(2, Math.min(6.5, 2.5 * s * c.size)), palette[c.tone]);
  }
  const [sx, syBase, s] = projUp(0, 412, 16);
  drawScoreboard(sx, syBase, Math.max(124, 152 * s), Math.max(66, 80 * s), info, t, calm, { withPosts: true, postScale: s, radius: 8, minSmall: 8, minScore: 11, minTicker: 7.5 });
}

/** Animated crowd, pennants & upper-deck scoreboard for Pitcher View (static backdrop comes from offscreen bgCanvas). */
function homeGrandstand(info) {
  const projUp = (x, y, z) => { const [px, py, s] = project(cam, [x, y]); return [px, py - z * s, s]; };
  const t = info?.time ?? 0, cheer = info?.cheer ?? 0, calm = info?.calm ?? false;
  const palette = ['#5c768d', '#b85d52', '#d4a84f', '#6b8e72', '#f3f5ef'];
  g.globalAlpha = 0.62;
  for (const c of CROWD) {
    const x = (c.deg / 44) * 115;
    if (Math.abs(x) < 28) continue;
    const y = -46 - c.row * 18 - Math.abs(x) * 0.16;
    const hop = calm ? 0 : cheer > 0 ? Math.abs(Math.sin(t * 11 + c.phase)) * (2.5 + 5 * cheer) : Math.sin(t * 1.6 + c.phase) * 0.4;
    const [px, py, s] = projUp(x, y, 12 + c.row * 13 + hop);
    drawSpectator(px, py, Math.max(2.5, Math.min(7.5, 1.45 * s * c.size)), palette[c.tone]);
  }
  g.globalAlpha = 0.78;
  for (const [idx, fx] of [-92, -62, 62, 92].entries()) {
    const [px, py, s] = projUp(fx, -106 - Math.abs(fx) * 0.18, 56);
    const h = Math.max(12, 5.5 * s), wave = calm ? 0 : Math.sin(t * 4 + idx) * 2.5;
    g.strokeStyle = lineInk(); g.lineWidth = 2;
    g.beginPath(); g.moveTo(px, py); g.lineTo(px, py - h); g.stroke();
    g.fillStyle = idx % 2 === 0 ? RED : OFF;
    g.beginPath(); g.moveTo(px, py - h); g.lineTo(px + h * 0.75, py - h * 0.75 + wave); g.lineTo(px, py - h * 0.5); g.closePath(); g.fill();
  }
  const [sx, syBase, s] = projUp(0, -104, 34);
  drawScoreboard(sx, syBase, Math.max(176, 62 * s), Math.max(82, 30 * s), info, t, calm, { withPosts: false, postScale: 1, radius: 9, minSmall: 10, minScore: 14, minTicker: 9 });
}

/** What lies under the players and the ball: the zone, the way of the bat over it, darker where it hits best, and a ring where the pitch is meant to go or went. The ring of a ball is yellow. Bat and ball meet if way and ring touch. */
function board({ alpha, bat, ball, hides, batScale = 1, activeSkill = null, recap = null, batSide = 'R' }) {
  const { x, y, w, h, a, c } = curZone(), box = (l, t, r, b, round) => { g.beginPath(); g.roundRect(l, t, r - l, b - t, round); };
  g.globalAlpha = .46 * alpha; g.fillStyle = WHITE; box(x - w, y - h, x + w, y + h, 10); g.fill();
  g.globalAlpha = .26 * alpha; g.strokeStyle = INK; g.lineWidth = 1.6; g.beginPath(); for (const i of [-.5, .5]) { g.moveTo(x + i * a, y - h); g.lineTo(x + i * a, y + h); g.moveTo(x - w, y + i * c); g.lineTo(x + w, y + i * c); } g.stroke();
  g.globalAlpha = alpha; g.lineWidth = 4; box(x - w, y - h, x + w, y + h, 10); g.stroke();
  if (bat) {
    const isL = batSide === 'L';
    const [top, low] = [1, -1].map((v) => y - (bat.y + v * PATH.half * batScale) * c);
    const leftEdge = isL ? x + (bat.x - PATH.end * batScale) * a : Math.min(x - w, x + (bat.x + PATH.end * batScale) * a - a) - .3 * a;
    const rightEdge = isL ? Math.max(x + w, x + (bat.x - PATH.end * batScale) * a + a) + .3 * a : x + (bat.x + PATH.end * batScale) * a;
    const sweetLeft = isL ? leftEdge : rightEdge - 2 * PATH.end * batScale * a;
    const sweetRight = isL ? leftEdge + 2 * PATH.end * batScale * a : rightEdge;
    if (activeSkill === 'longbat') {
      g.globalAlpha = .55 * alpha; g.strokeStyle = '#ff9f1c'; g.lineWidth = 8;
      box(leftEdge, top, rightEdge, low, .45 * a); g.stroke();
    }
    g.fillStyle = activeSkill === 'longbat' ? '#d9381e' : (inks.batStick || inks.bat);
    g.globalAlpha = .3 * alpha; box(leftEdge, top, rightEdge, low, .4 * a); g.fill();
    g.globalAlpha = .48 * alpha; box(sweetLeft, top, sweetRight, low, .4 * a); g.fill();
  }
  // Previous pitches recap dots (1..3) drawn ABOVE batter guess band so both pitchers & batters read them clearly!
  if (recap?.length) {
    recap.forEach((p, i) => {
      const rx = x + p.x * a, ry = y - p.y * c, rad = Math.max(9.5, Math.min(13.5, a * 0.28));
      g.globalAlpha = 0.88 * alpha;
      g.fillStyle = p.ball ? OFF : INK;
      g.beginPath(); g.arc(rx, ry, rad, 0, Math.PI * 2); g.fill();
      g.strokeStyle = WHITE; g.lineWidth = 2.2; g.stroke();
      g.font = `800 ${Math.round(rad * 1.12)}px "National Park", Jua, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = p.ball ? INK : WHITE;
      g.fillText(String(i + 1), rx, ry + 0.5);
    });
    g.globalAlpha = alpha;
  }
  if (hides) say('?', x, y, 1.1 * h, inks.bat);
  if (ball) {
    const at = place(ball), bx = x + at.x * a, by = y - at.y * c;
    g.globalAlpha = alpha;
    if (ball.magic) {
      g.strokeStyle = '#8b5cf6'; g.lineWidth = 10; g.globalAlpha = .5 * alpha;
      g.beginPath(); g.ellipse(bx, by, PATH.ball * a * 1.45, PATH.ball * c * 1.45, 0, 0, 7); g.stroke();
      g.globalAlpha = alpha;
    }
    const outsideRing = !!ball.ball || Math.abs(at.x) > 1.5 || Math.abs(at.y) > 1.5;
    const borderline = !outsideRing && (Math.abs(at.x) >= 1.1 || Math.abs(at.y) >= 1.1);
    for (const [width, ink] of outsideRing ? [[15, INK], [8, OFF]] : ball.magic ? [[16, '#f472b6'], [7, '#7c3aed']] : borderline ? [[15, WHITE], [6, '#0284c7']] : [[15, WHITE], [6, inks.field]]) {
      g.lineWidth = width; g.strokeStyle = ink; g.beginPath(); g.ellipse(bx, by, PATH.ball * a, PATH.ball * c, 0, 0, 7); g.stroke();
    }
    if (activeSkill === 'hawk' || ball.hawk) {
      // Golden precision lock-on reticle for Hawk Eye
      g.strokeStyle = '#e69f00'; g.lineWidth = 3.5;
      const rx = PATH.ball * a * 1.4, ry = PATH.ball * c * 1.4;
      g.beginPath();
      g.moveTo(bx - rx, by); g.lineTo(bx - rx * 0.45, by);
      g.moveTo(bx + rx * 0.45, by); g.lineTo(bx + rx, by);
      g.moveTo(bx, by - ry); g.lineTo(bx, by - ry * 0.45);
      g.moveTo(bx, by + ry * 0.45); g.lineTo(bx, by + ry);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}
function say(text, x, y, px, ink, side = 'center') { g.font = `800 ${px}px "National Park", Jua, sans-serif`; g.textAlign = side; g.textBaseline = 'middle'; g.lineWidth = px * .3; g.strokeStyle = haloInk(); g.strokeText(text, x, y); g.fillStyle = ink; g.fillText(text, x, y); }
/** The gauge: green where a pitch goes where it should, yellow where it misses the zone, red where it hangs in the middle. t: s the button is down; row: 1, 0 or -1, the height of the cell; left: the strength of the pitcher. */
function gauge({ t, row, left, greenScale = 1, activeSkill = null, selectedKind = null }) {
  const { x, y, w, h, b } = curZone();
  // On a tall screen the gauge lies above the zone, where no thumb covers it; on a wide one it stands beside it, so that the pitcher can be seen.
  const flat = tall, l = flat ? 1.5 * b : h, px = Math.max(26, .17 * b), at = flat ? (u) => [x - l + 2 * l * u / FULL, y - h - .42 * b] : (u) => [x + w + .3 * b, y + l - 2 * l * u / FULL];
  const line = (from, to, width, ink) => { g.beginPath(); g.moveTo(...at(from)); g.lineTo(...at(to)); g.lineWidth = width; g.strokeStyle = ink; g.stroke(); };

  if (selectedKind) {
    // Power velocity gauge: longer hold -> faster km/h & more stamina cost, red zone at top = slip!
    const spec = ALL_KINDS[selectedKind] ?? ALL_KINDS.fast;
    const [minK, maxK] = spec.kmh ?? [135, 155];
    const effectiveLeft = activeSkill === 'reliever' ? 1 : left;
    const controlBonus = activeSkill === 'steel' || activeSkill === 'reliever' ? 0.35 : 0;
    const slipLine = Math.min(0.98, 0.93 + 0.05 * effectiveLeft + controlBonus * 0.06);
    const noSlip = activeSkill === 'fireball' || (0.93 + 0.05 * effectiveLeft + controlBonus * 0.06) >= 1;
    const slipAt = noSlip ? FULL : TAP + (FULL - TAP) * slipLine;
    if (activeSkill === 'steel') line(0, FULL, 42, 'rgba(56,189,248,0.45)');
    if (activeSkill === 'magic') line(0, FULL, 42, 'rgba(139,92,246,0.45)');
    if (activeSkill === 'fireball') line(0, FULL, 42, 'rgba(239,68,68,0.5)');
    if (activeSkill === 'reliever') line(0, FULL, 42, 'rgba(74,222,128,0.45)');
    line(0, FULL, 34, haloInk()); line(0, FULL, 24, lineInk()); g.lineCap = 'butt';
    line(TAP, TAP + (slipAt - TAP) * 0.55, 16, '#6fae62');
    line(TAP + (slipAt - TAP) * 0.55, slipAt, 16, '#f29f05');
    if (!noSlip) line(slipAt, FULL, 16, '#e04f44');
    g.lineCap = 'round';
    if (t) line(0, Math.min(FULL, t), 9, '#fff');
    const power = Math.min(1, Math.max(0, (t - TAP) / (FULL - TAP)));
    const liveKmh = activeSkill === 'fireball' ? 165 : Math.max(82, Math.round((minK - 8) + power * ((maxK + 3) - (minK - 8)) - (1 - effectiveLeft) * 8));
    const [ax, ay] = at(flat ? FULL * 0.5 : FULL * 0.55);
    say(t > TAP ? `${liveKmh} km/h` : WORDS.kinds[selectedKind] || selectedKind, ax + (flat ? 0 : 0.85 * px), ay - (flat ? 1.15 * px : 0), px, activeSkill === 'fireball' ? RED : INK, flat ? 'center' : 'left');
    if (!noSlip) { const [hx, hy] = at(FULL); say(WORDS.hangs, hx, hy + (flat ? 1.05 : -1) * px, px * .82, RED); }
    return;
  }

  const effectiveLeft = activeSkill === 'reliever' ? 1 : left;
  const gr = green(effectiveLeft) * greenScale;
  const last = MARKS.at(-1) + gr;
  if (activeSkill === 'steel') line(0, FULL, 42, 'rgba(56,189,248,0.45)');
  if (activeSkill === 'magic') line(0, FULL, 42, 'rgba(139,92,246,0.45)');
  if (activeSkill === 'fireball') line(0, FULL, 42, 'rgba(239,68,68,0.5)');
  if (activeSkill === 'reliever') line(0, FULL, 42, 'rgba(74,222,128,0.45)');
  line(0, FULL, 34, haloInk()); line(0, FULL, 24, lineInk()); g.lineCap = 'butt'; line(TAP, Math.min(FULL, last), 16, OFF); if (last < FULL) line(last, FULL, 16, '#e0736a');
  for (const m of MARKS) line(Math.max(TAP, m - gr), Math.min(FULL, m + gr), 16, activeSkill === 'steel' ? '#38bdf8' : '#6fae62'); g.lineCap = 'round'; if (t) line(0, Math.min(FULL, t), 7, INK);
  const rowKey = row > 0.5 ? 1 : row < -0.5 ? -1 : 0;
  MARKS.forEach((m, i) => { const [a, c] = at(m); say(WORDS.kinds[CHOICE[rowKey][i]], a + (flat ? 0 : .8 * px), c - (flat ? 1.05 * px : 0), px, INK, flat ? 'center' : 'left'); });
  const [a, c] = at(flat ? (Math.min(FULL, last) + FULL) / 2 : FULL); say(WORDS.hangs, a, c + (flat ? 1.05 : -1) * px, px * .85, RED);
}

/** strokes: Scene.frame(). plate: { alpha, bat, hides, ball, gauge }, or null while nobody pitches. */
export function draw(strokes, shake, plate, stadiumInfo = null) {
  const k = g.canvas.width / cam.w;
  const key = `${cam.w.toFixed(1)}|${cam.h.toFixed(1)}|${cam.pitch.toFixed(2)}|${cam.back.toFixed(1)}|${cam.up.toFixed(1)}|${cam.zoom.toFixed(1)}|${cam.cx.toFixed(1)}|${cam.cy.toFixed(1)}|${cam.reverse ? 1 : 0}`;
  if (key !== seen) { const f = ground(cam); lines = [new Path2D(f.thin), new Path2D(f.bags)]; seen = key; }
  ensureStaticBg(k);
  const shX = Math.sin(shake * 60) * shake * 40 * k, shY = Math.cos(shake * 47) * shake * 30 * k;
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (shX || shY) {
    g.fillStyle = nightMode ? '#0d1b2a' : PAPER;
    g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  }
  g.drawImage(bgCanvas, shX, shY);
  g.setTransform(k, 0, 0, k, shX, shY); g.lineCap = g.lineJoin = 'round';
  if (cam.reverse) homeGrandstand(stadiumInfo); else stadium(stadiumInfo);
  if (plate) board(plate);
  const pHalo = haloInk();
  for (const s of strokes) {
    if (!s.opacity) continue;
    const p = new Path2D(s.d), ball = s.id === 'ball'; g.globalAlpha = s.opacity; g.setLineDash(s.id.startsWith('trail') ? [1, 11] : []);
    if (s.body || ball) { g.strokeStyle = ball ? INK : pHalo; g.lineWidth = s.width + (ball ? 7 : 9); g.stroke(p); }
    g.strokeStyle = s.tint || colour(s.id); g.lineWidth = s.width; g.stroke(p);
  }
  // Render fireworks & walk-off confetti particles
  if (particles.length) {
    const dt = stadiumInfo?.dt ?? 0.016;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += (p.kind === 'spark' ? 180 : 60) * dt;
      g.globalAlpha = Math.min(1, p.life / (p.max * 0.5));
      g.fillStyle = p.color;
      if (p.kind === 'spark') {
        g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
      } else {
        p.rot += dt * 5;
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
        g.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r);
        g.restore();
      }
    }
    g.globalAlpha = 1;
  }
  g.setLineDash([]); g.globalAlpha = 1;
  // Pitcher stamina bar & unmistakable LHP/RHP + arm-slot visual guide / pill above pitcher '1'
  const showStamina = !!(stadiumInfo && stadiumInfo.mode !== 'menu' && stadiumInfo.mode !== 'bat' && typeof stadiumInfo.pitcherLeft === 'number');
  const showForm = !!(stadiumInfo && stadiumInfo.showForm && stadiumInfo.pitcherHand);
  if (showStamina || showForm) {
    const [px, py] = project(cam, SPOTS[1]), bodyH = sizeAt(cam, SPOTS[1]);
    let topY = py - bodyH * 1.26;
    if (showStamina) {
      const bw = Math.max(66, bodyH * 0.72), bh = Math.max(11, bodyH * 0.11);
      const bx = px - bw / 2, by = py - bodyH * 1.26 - bh;
      topY = by;
      const pct = Math.max(0, Math.min(1, stadiumInfo.pitcherLeft));
      const barColor = pct < 0.3 ? RED : pct < 0.6 ? OFF : inks.field;
      g.fillStyle = haloInk();
      g.beginPath(); g.roundRect(bx - 4, by - 4, bw + 8, bh + 8, bh); g.fill();
      g.fillStyle = WHITE;
      g.beginPath(); g.roundRect(bx, by, bw, bh, bh / 2); g.fill();
      if (pct > 0.01) {
        g.fillStyle = barColor;
        g.beginPath(); g.roundRect(bx, by, bw * pct, bh, bh / 2); g.fill();
      }
      g.strokeStyle = lineInk(); g.lineWidth = 3;
      g.beginPath(); g.roundRect(bx, by, bw, bh, bh / 2); g.stroke();
    }
    if (showForm) {
      const isL = stadiumInfo.pitcherHand === 'L';
      const slot = stadiumInfo.pitcherSlot || 'three';
      const dir = (cam.reverse ? -1 : 1) * (isL ? -1 : 1);
      const accent = isL ? '#dc2626' : '#2563eb';
      // 1) Throwing-arm vector + hand release dot extending cleanly to the true arm-slot release point
      const sx = px, sy = py - 0.60 * bodyH;
      const rx = slot === 'over' ? -dir * 0.16 * bodyH : slot === 'side' ? -dir * 0.86 * bodyH : -dir * 0.48 * bodyH;
      const ry = slot === 'over' ? 0.54 * bodyH : slot === 'side' ? -0.22 * bodyH : 0.18 * bodyH;
      const tx = sx + rx, ty = sy - ry;
      g.save();
      g.lineCap = 'round';
      g.globalAlpha = 0.88;
      g.strokeStyle = haloInk(); g.lineWidth = Math.max(8, bodyH * 0.11);
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(tx, ty); g.stroke();
      g.strokeStyle = accent; g.lineWidth = Math.max(4.5, bodyH * 0.065);
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(tx, ty); g.stroke();
      const dr = Math.max(6, bodyH * 0.075);
      g.fillStyle = WHITE; g.strokeStyle = accent; g.lineWidth = Math.max(2.5, bodyH * 0.032);
      g.beginPath(); g.arc(tx, ty, dr, 0, Math.PI * 2); g.fill(); g.stroke();
      g.restore();

      // 2) Compact color-coded form pill badge right above the pitcher's stamina bar (or head in batting challenge)
      const label = `${WORDS.handShort[isL ? 'L' : 'R']} · ${WORDS.slotShort[slot] || slot}`;
      const fs = Math.max(15, Math.min(22, bodyH * 0.19));
      g.save();
      g.font = `800 ${fs}px "National Park", Jua, sans-serif`;
      const tw = g.measureText(label).width;
      const pillW = tw + fs * 1.15, pillH = fs * 1.55;
      const pillX = Math.max(8, Math.min(cam.w - pillW - 8, px - pillW / 2));
      const pillY = Math.max(8, topY - pillH - (showStamina ? 7 : 4));
      g.fillStyle = isL ? '#991b1b' : '#16233f';
      g.strokeStyle = isL ? '#f2c14b' : '#60a5fa';
      g.lineWidth = 3;
      g.beginPath(); g.roundRect(pillX, pillY, pillW, pillH, pillH / 2); g.fill(); g.stroke();
      g.fillStyle = WHITE;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(label, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
      g.restore();
    }
  }
  if (plate?.gauge) gauge(plate.gauge);
}

/** The player wears blue or red, whichever is further from the other team. */
export function mine(theirs) { const n = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), d = (a, b) => Math.hypot(...n(a).map((v, i) => v - n(b)[i])); return d(theirs, RED) > d(theirs, BLUE) ? RED : BLUE; }
