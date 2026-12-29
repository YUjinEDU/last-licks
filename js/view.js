// The canvas: one field, seen from behind the plate for the pitch and from high up for the play, and the strike zone.
import { CHOICE, FULL, MARKS, TAP, green } from './bot.js';
import { BOX } from './direct.js';
import { CAMERAS, SPOTS, ground, project, sizeAt } from './field.js';
import { W as WORDS } from './lang.js';
import { PATH, place } from './rules.js';
const PAPER = '#dbe7d2', WHITE = '#fff'; export const INK = '#16233f', RED = '#bf241b', BLUE = '#1f5bb5', OFF = '#f2c14b';
const g = document.getElementById('field').getContext('2d'), mix = (a, b, u) => a + (b - a) * u, HOME = structuredClone(SPOTS[8]), PLATE = [1, 1.6];
export const cam = CAMERAS.live = {}, inks = { field: INK, bat: RED, batStick: null }; let near, wide, lines, seen, zone, tall;

export function size() {
  const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio, 2); tall = W / H <= .75;                    // the same line as in style.css
  g.canvas.width = W * dpr; g.canvas.height = H * dpr;
  const w = tall ? 780 : Math.max(1200, 900 * W / H), h = w * H / W, low = h - 900;
  wide = tall ? { ...CAMERAS.tall, w, h, cy: 500 + low * .5 } : { ...CAMERAS.wide, w, h, cx: w / 2, cy: 492 + low };
  if (tall) {                                     // a tall screen: look down more steeply, so that the ball has a longer way to come
    const top = h * .27, k = Math.min(1, (h - 110 - top) / 1120); near = { w, h, pitch: 24, back: 40, up: 150, zoom: 700 * k, cx: 390, cy: 0, body: 128 * Math.max(.75, k) };
    near.cy = top - project(near, HOME)[1];
  } else near = { w, h, pitch: 18, back: 62, up: 44, zoom: 1000, cx: w / 2, cy: 330 + low, body: 150 };
  const [x, y, s] = project(near, PLATE), b = sizeAt(near, PLATE), u = tall ? 1.45 : 1; zone = { x: x + (u - 1) * .4 * b, y: y - (.12 + .5 * u) * b, w: .46 * u * b, h: .5 * u * b, a: .46 * u * b / 1.5, c: .5 * u * b / 1.5, s, plate: y, b };          // w, h: half its width and height; a, c: the width and height of a cell. Drawn big, so that nine cells can be told apart, and more so on a phone
  seen = '';
}
/** 0: behind the plate, 1: high up. */
export const look = (u) => { for (const k in wide) cam[k] = mix(near[k], wide[k], u); };

/** Where this pitch, or the best spot of this bat, crosses the plate: the spot on the ground and the height, as Scene.fly takes them. For the batter: how high he brings the bat, in his own heights, and how far he steps for its end to get there. */
export function over(pitch) {
  const { x, y } = place(pitch), to = [(zone.x - near.cx + x * zone.a) / zone.s, PLATE[1]], up = zone.plate - zone.y + y * zone.c, own = .8 * zone.b; return { to, high: up / zone.s - 4, reach: up / own, step: to[0] + 1 - BOX[0] - own / zone.s };
}
/** From where a pitch ends to where it seems to go, on the screen, up is plus. */
export const apart = (pitch, to) => {
  const { x, y } = place(pitch), k = pitch?.magic ? 2.0 : 1;
  return [(to.x - x) * zone.a * k, (to.y - y) * zone.c * k];
};
const cells = (px, py) => { const k = near.w / innerWidth; return { x: px * k / zone.a, y: -py * k / zone.c }; }, reached = ({ x, y }) => ({ x: Math.min(1.7, Math.max(-1.5, x)), y: Math.min(2.1, Math.max(-2.1, y)) });
/** Where a point of the page is, in cells from the middle of the zone. */
const spot = (px, py) => { const p = cells(px, py), o = { x: zone.x / zone.a, y: -zone.y / zone.c }; return { x: p.x - o.x, y: p.y - o.y }; };
/** The cell a point of the page belongs to. The whole screen counts, so that a thumb need not cover the ball, and for a thumb the middle is wider than it is drawn. */
export function cellAt(px, py, thumb) { const p = spot(px, py), to = (v) => Math.abs(v) < (thumb ? .8 : .5) ? 0 : Math.sign(v); return { x: to(p.x), y: to(p.y) }; }
/** The bat under a point of the page, and a bat that is moved along with a thumb, by so many pixels. */
export const batAt = (px, py) => reached(spot(px, py)), moved = (bat, px, py) => { const by = cells(px, py); return reached({ x: bat.x + by.x, y: bat.y + by.y }); };

const colour = (id) => id === 'ball' ? WHITE : id.startsWith('markX') ? RED : id.startsWith('bat') && inks.batStick ? inks.batStick : /^(bodyB|bodyr|bat)/.test(id) ? inks.bat : inks.field;

// Deterministic crowd seats along the outfield bleachers (left, center, right sections).
const FENCE_R = (a) => 330 + 62 * Math.cos(2 * a);
const CROWD = (() => {
  const list = [];
  let s = 1337;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let row = 0; row < 4; row++) {
    const count = 24 + row * 4;
    for (let i = 0; i < count; i++) {
      const deg = -44 + (88 * (i + 0.5)) / count;
      if (Math.abs(deg) < 11 && row >= 2) continue; // space behind center-field scoreboard
      list.push({
        deg,
        row,
        phase: rnd() * 6.28,
        tone: Math.floor(rnd() * 4),
        size: 0.85 + rnd() * 0.3,
      });
    }
  }
  return list;
})();

/** Draw outfield wall, foul poles, tiered bleachers, cheering crowd, and center-field scoreboard. */
function stadium(info) {
  const projUp = (x, y, z) => { const [px, py, s] = project(cam, [x, y]); return [px, py - z * s, s]; };
  const arcPts = (fromDeg, toDeg, dr, z, steps = 28) => Array.from({ length: steps + 1 }, (_, i) => {
    const a = (fromDeg + (toDeg - fromDeg) * (i / steps)) * Math.PI / 180;
    const r = FENCE_R(a) + dr;
    return projUp(Math.sin(a) * r, Math.cos(a) * r, z);
  });

  // 1. Tiered bleachers backdrop (behind outfield fence)
  const botArc = arcPts(-46, 46, 6, 0);
  const topArc = arcPts(-46, 46, 86, 44);
  g.beginPath();
  botArc.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  for (let i = topArc.length - 1; i >= 0; i--) g.lineTo(topArc[i][0], topArc[i][1]);
  g.closePath();
  g.fillStyle = '#c8d8be';
  g.fill();
  g.strokeStyle = INK;
  g.globalAlpha = 0.32;
  g.lineWidth = 2;
  g.stroke();

  // Bleacher bench rows
  for (let row = 0; row < 4; row++) {
    const pts = arcPts(-45, 45, 16 + row * 19, 8 + row * 9, 24);
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.strokeStyle = INK;
    g.globalAlpha = 0.22;
    g.lineWidth = 1.8;
    g.stroke();
  }

  // 2. Outfield wall (classic ballpark green strip)
  const wallBot = arcPts(-45, 45, 0, 0, 28);
  const wallTop = arcPts(-45, 45, 0, 10, 28);
  g.beginPath();
  wallBot.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  for (let i = wallTop.length - 1; i >= 0; i--) g.lineTo(wallTop[i][0], wallTop[i][1]);
  g.closePath();
  g.globalAlpha = 0.82;
  g.fillStyle = '#2d5a43';
  g.fill();
  g.globalAlpha = 0.7;
  g.strokeStyle = OFF;
  g.lineWidth = 2.4;
  g.beginPath();
  wallTop.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();

  // Foul poles at -45 and +45 deg
  g.globalAlpha = 0.9;
  g.strokeStyle = OFF;
  g.lineWidth = 3.2;
  for (const deg of [-45, 45]) {
    const a = deg * Math.PI / 180, r = FENCE_R(a);
    const [x0, y0] = projUp(Math.sin(a) * r, Math.cos(a) * r, 0);
    const [x1, y1] = projUp(Math.sin(a) * r, Math.cos(a) * r, 58);
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  }

  // 3. Cheering spectators in the bleachers
  const t = info?.time ?? 0;
  const cheer = info?.cheer ?? 0;
  const calm = info?.calm ?? false;
  const palette = [inks.field, inks.bat, OFF, WHITE];
  g.globalAlpha = 0.85;
  for (const c of CROWD) {
    const a = c.deg * Math.PI / 180;
    const r = FENCE_R(a) + 18 + c.row * 19;
    const hop = calm ? 0 : cheer > 0
      ? Math.abs(Math.sin(t * 11 + c.phase)) * (4 + 7 * cheer)
      : Math.sin(t * 1.8 + c.phase) * 0.7;
    const [px, py, s] = projUp(Math.sin(a) * r, Math.cos(a) * r, 11 + c.row * 9 + hop);
    const rad = Math.max(2.2, 4.4 * s * c.size);
    g.fillStyle = palette[c.tone];
    g.beginPath();
    g.arc(px, py, rad, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = Math.max(0.8, 1.2 * s);
    g.stroke();
  }

  // 4. Classic Center-Field Scoreboard (전광판)
  const [sx, syBase, s] = projUp(0, 412, 16);
  const bw = Math.max(124, 152 * s), bh = Math.max(66, 80 * s);
  const left = sx - bw / 2, top = syBase - bh;

  // Support posts
  g.globalAlpha = 0.9;
  g.strokeStyle = INK;
  g.lineWidth = Math.max(3, 4.5 * s);
  g.beginPath();
  g.moveTo(sx - bw * 0.3, syBase + 16 * s); g.lineTo(sx - bw * 0.3, syBase);
  g.moveTo(sx + bw * 0.3, syBase + 16 * s); g.lineTo(sx + bw * 0.3, syBase);
  g.stroke();

  // Outer board body
  g.globalAlpha = 0.96;
  g.fillStyle = '#18352a';
  g.beginPath();
  g.roundRect(left, top, bw, bh, 8);
  g.fill();
  g.lineWidth = Math.max(3, 4 * s);
  g.strokeStyle = INK;
  g.stroke();

  // Inner scoreboard header bar
  const pad = bw * 0.06;
  g.fillStyle = '#10241c';
  g.beginPath();
  g.roundRect(left + pad, top + pad, bw - pad * 2, bh - pad * 2, 5);
  g.fill();

  const fSmall = Math.max(8, bh * 0.17);
  const fScore = Math.max(11, bh * 0.27);
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  // Top line: Inning & Score
  const them = info?.them ?? 0, me = info?.me ?? 0;
  const inn = info?.inning ?? 1, topHalf = info?.top ?? true;
  const modeLabel = info?.pvp ? 'PvP' : info?.mode === 'bat' ? 'BAT' : info?.mode === 'pitch' ? 'PIT' : `${inn}${topHalf ? '▲' : '▼'}`;
  g.font = `800 ${fSmall}px "National Park", Jua, sans-serif`;
  g.fillStyle = OFF;
  g.fillText(modeLabel, sx - bw * 0.31, top + bh * 0.28);

  g.font = `800 ${fScore}px "National Park", Jua, sans-serif`;
  g.fillStyle = '#fff8dc';
  const scoreTxt = info?.mode === 'bat' ? `${me}` : info?.mode === 'pitch' ? `${info.row ?? 0}/27` : `${them} : ${me}`;
  g.fillText(scoreTxt, sx + bw * 0.1, top + bh * 0.28);

  // Middle line: B-S-O indicator bulbs
  const by = top + bh * 0.56;
  const bulbR = Math.max(2.2, bh * 0.055);
  const drawBulbs = (label, xStart, count, max, color) => {
    g.font = `800 ${fSmall * 0.9}px "National Park", Jua, sans-serif`;
    g.fillStyle = '#a8c3b4';
    g.fillText(label, xStart, by);
    for (let i = 0; i < max; i++) {
      g.beginPath();
      g.arc(xStart + bw * 0.065 + i * bulbR * 2.7, by, bulbR, 0, Math.PI * 2);
      g.fillStyle = i < count ? color : '#25473a';
      g.fill();
    }
  };
  drawBulbs('B', left + bw * 0.14, info?.balls ?? 0, 3, OFF);
  drawBulbs('S', left + bw * 0.48, info?.strikes ?? 0, 2, '#f08a3c');
  drawBulbs('O', left + bw * 0.74, info?.outs ?? 0, 2, '#e04f44');

  // Bottom ticker banner (flashes on big plays or active skills)
  const banner = info?.banner || 'LAST LICKS PARK';
  const flash = info?.banner && !calm && Math.sin(t * 14) > 0;
  g.fillStyle = flash ? RED : '#0c1c15';
  g.beginPath();
  g.roundRect(left + pad * 1.4, top + bh * 0.71, bw - pad * 2.8, bh * 0.2, 3);
  g.fill();
  g.font = `800 ${Math.max(7.5, bh * 0.15)}px "National Park", Jua, sans-serif`;
  g.fillStyle = flash ? WHITE : OFF;
  g.fillText(banner.slice(0, 18), sx, top + bh * 0.815);
  g.globalAlpha = 1;
}

/** What lies under the players and the ball: the zone, the way of the bat over it, darker where it hits best, and a ring where the pitch is meant to go or went. The ring of a ball is yellow. Bat and ball meet if way and ring touch. */
function board({ alpha, bat, ball, hides, batScale = 1, activeSkill = null }) {
  const { x, y, w, h, a, c } = zone, box = (l, t, r, b, round) => { g.beginPath(); g.roundRect(l, t, r - l, b - t, round); };
  g.globalAlpha = .8 * alpha; g.fillStyle = WHITE; box(x - w, y - h, x + w, y + h, 10); g.fill();
  g.globalAlpha = .35 * alpha; g.strokeStyle = INK; g.lineWidth = 2.5; g.beginPath(); for (const i of [-.5, .5]) { g.moveTo(x + i * a, y - h); g.lineTo(x + i * a, y + h); g.moveTo(x - w, y + i * c); g.lineTo(x + w, y + i * c); } g.stroke();
  g.globalAlpha = alpha; g.lineWidth = 5; box(x - w, y - h, x + w, y + h, 10); g.stroke();
  if (bat) {
    const end = x + (bat.x + PATH.end * batScale) * a, [top, low] = [1, -1].map((v) => y - (bat.y + v * PATH.half * batScale) * c);
    if (activeSkill === 'longbat') {
      g.globalAlpha = .55 * alpha; g.strokeStyle = '#ff9f1c'; g.lineWidth = 8;
      box(Math.min(x - w, end - a) - .3 * a, top, end, low, .45 * a); g.stroke();
    }
    g.fillStyle = activeSkill === 'longbat' ? '#d9381e' : (inks.batStick || inks.bat);
    g.globalAlpha = .3 * alpha; box(Math.min(x - w, end - a) - .3 * a, top, end, low, .4 * a); g.fill(); g.globalAlpha = .48 * alpha; box(end - 2 * PATH.end * batScale * a, top, end, low, .4 * a); g.fill();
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
    for (const [width, ink] of ball.ball ? [[17, INK], [9, OFF]] : ball.magic ? [[16, '#f472b6'], [7, '#7c3aed']] : [[15, WHITE], [6, inks.field]]) {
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
function say(text, x, y, px, ink, side = 'center') { g.font = `800 ${px}px "National Park", Jua, sans-serif`; g.textAlign = side; g.textBaseline = 'middle'; g.lineWidth = px * .3; g.strokeStyle = PAPER; g.strokeText(text, x, y); g.fillStyle = ink; g.fillText(text, x, y); }
/** The gauge: green where a pitch goes where it should, yellow where it misses the zone, red where it hangs in the middle. t: s the button is down; row: 1, 0 or -1, the height of the cell; left: the strength of the pitcher. */
function gauge({ t, row, left, greenScale = 1, activeSkill = null }) {
  const { x, y, w, h, b } = zone;
  // On a tall screen the gauge lies above the zone, where no thumb covers it; on a wide one it stands beside it, so that the pitcher can be seen.
  const flat = tall, l = flat ? 1.5 * b : h, px = Math.max(26, .17 * b), at = flat ? (u) => [x - l + 2 * l * u / FULL, y - h - .42 * b] : (u) => [x + w + .3 * b, y + l - 2 * l * u / FULL];
  const gr = green(left) * greenScale;
  const line = (from, to, width, ink) => { g.beginPath(); g.moveTo(...at(from)); g.lineTo(...at(to)); g.lineWidth = width; g.strokeStyle = ink; g.stroke(); }, last = MARKS.at(-1) + gr;
  if (activeSkill === 'steel') line(0, FULL, 42, 'rgba(56,189,248,0.45)');
  if (activeSkill === 'magic') line(0, FULL, 42, 'rgba(139,92,246,0.45)');
  line(0, FULL, 34, PAPER); line(0, FULL, 24, INK); g.lineCap = 'butt'; line(TAP, Math.min(FULL, last), 16, OFF); if (last < FULL) line(last, FULL, 16, '#e0736a');
  for (const m of MARKS) line(Math.max(TAP, m - gr), Math.min(FULL, m + gr), 16, activeSkill === 'steel' ? '#38bdf8' : '#6fae62'); g.lineCap = 'round'; if (t) line(0, Math.min(FULL, t), 7, INK);
  MARKS.forEach((m, i) => { const [a, c] = at(m); say(WORDS.kinds[CHOICE[row][i]], a + (flat ? 0 : .8 * px), c - (flat ? 1.05 * px : 0), px, INK, flat ? 'center' : 'left'); });
  const [a, c] = at(flat ? (Math.min(FULL, last) + FULL) / 2 : FULL); say(WORDS.hangs, a, c + (flat ? 1.05 : -1) * px, px * .85, RED);
}

/** strokes: Scene.frame(). plate: { alpha, bat, hides, ball, gauge }, or null while nobody pitches. */
export function draw(strokes, shake, plate, stadiumInfo = null) {
  const k = g.canvas.width / cam.w, key = Object.values(cam).join();
  if (key !== seen) { const f = ground(cam); lines = [new Path2D(f.thin), new Path2D(f.bags)]; seen = key; }
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = PAPER; g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.setTransform(k, 0, 0, k, Math.sin(shake * 60) * shake * 40 * k, Math.cos(shake * 47) * shake * 30 * k); g.lineCap = g.lineJoin = 'round';
  stadium(stadiumInfo);
  g.globalAlpha = .4; g.strokeStyle = INK; g.lineWidth = 2.5; g.stroke(lines[0]); g.globalAlpha = 1; g.fillStyle = WHITE; g.fill(lines[1]); g.stroke(lines[1]);
  if (plate) board(plate);
  for (const s of strokes) {
    if (!s.opacity) continue;
    const p = new Path2D(s.d), ball = s.id === 'ball'; g.globalAlpha = s.opacity; g.setLineDash(s.id.startsWith('trail') ? [1, 11] : []);
    if (s.body || ball) { g.strokeStyle = ball ? INK : PAPER; g.lineWidth = s.width + (ball ? 7 : 9); g.stroke(p); }
    g.strokeStyle = colour(s.id); g.lineWidth = s.width; g.stroke(p);
  }
  g.setLineDash([]); g.globalAlpha = 1;
  // Pitcher stamina bar floating directly above pitcher '1' head (hidden in menu and bat challenge)
  if (stadiumInfo && stadiumInfo.mode !== 'menu' && stadiumInfo.mode !== 'bat' && typeof stadiumInfo.pitcherLeft === 'number') {
    const [px, py] = project(cam, SPOTS[1]), bodyH = sizeAt(cam, SPOTS[1]);
    const bw = Math.max(66, bodyH * 0.72), bh = Math.max(11, bodyH * 0.11);
    const bx = px - bw / 2, by = py - bodyH * 1.18 - bh;
    const pct = Math.max(0, Math.min(1, stadiumInfo.pitcherLeft));
    const barColor = pct < 0.3 ? RED : pct < 0.6 ? OFF : inks.field;
    g.fillStyle = PAPER;
    g.beginPath(); g.roundRect(bx - 4, by - 4, bw + 8, bh + 8, bh); g.fill();
    g.fillStyle = WHITE;
    g.beginPath(); g.roundRect(bx, by, bw, bh, bh / 2); g.fill();
    if (pct > 0.01) {
      g.fillStyle = barColor;
      g.beginPath(); g.roundRect(bx, by, bw * pct, bh, bh / 2); g.fill();
    }
    g.strokeStyle = INK; g.lineWidth = 3;
    g.beginPath(); g.roundRect(bx, by, bw, bh, bh / 2); g.stroke();
  }
  if (plate?.gauge) gauge(plate.gauge);
}

/** The player wears blue or red, whichever is further from the other team. */
export function mine(theirs) { const n = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), d = (a, b) => Math.hypot(...n(a).map((v, i) => v - n(b)[i])); return d(theirs, RED) > d(theirs, BLUE) ? RED : BLUE; }
