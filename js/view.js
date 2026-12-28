// The canvas: one field, seen from behind the plate for the pitch and from high up for the play, and the strike zone.
import { CHOICE, FULL, MARKS, TAP, green } from './bot.js';
import { BOX } from './direct.js';
import { CAMERAS, SPOTS, ground, project, sizeAt } from './field.js';
import { W as WORDS } from './lang.js';
import { PATH, place } from './rules.js';
const PAPER = '#dbe7d2', WHITE = '#fff'; export const INK = '#16233f', RED = '#bf241b', BLUE = '#1f5bb5', OFF = '#f2c14b';
const g = document.getElementById('field').getContext('2d'), mix = (a, b, u) => a + (b - a) * u, HOME = structuredClone(SPOTS[8]), PLATE = [1, 1.6];
export const cam = CAMERAS.live = {}, inks = { field: INK, bat: RED }; let near, wide, lines, seen, zone, tall;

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
export const apart = (pitch, to) => { const { x, y } = place(pitch); return [(to.x - x) * zone.a, (to.y - y) * zone.c]; };
const cells = (px, py) => { const k = near.w / innerWidth; return { x: px * k / zone.a, y: -py * k / zone.c }; }, reached = ({ x, y }) => ({ x: Math.min(1.7, Math.max(-1.5, x)), y: Math.min(2.1, Math.max(-2.1, y)) });
/** Where a point of the page is, in cells from the middle of the zone. */
const spot = (px, py) => { const p = cells(px, py), o = { x: zone.x / zone.a, y: -zone.y / zone.c }; return { x: p.x - o.x, y: p.y - o.y }; };
/** The cell a point of the page belongs to. The whole screen counts, so that a thumb need not cover the ball, and for a thumb the middle is wider than it is drawn. */
export function cellAt(px, py, thumb) { const p = spot(px, py), to = (v) => Math.abs(v) < (thumb ? .8 : .5) ? 0 : Math.sign(v); return { x: to(p.x), y: to(p.y) }; }
/** The bat under a point of the page, and a bat that is moved along with a thumb, by so many pixels. */
export const batAt = (px, py) => reached(spot(px, py)), moved = (bat, px, py) => { const by = cells(px, py); return reached({ x: bat.x + by.x, y: bat.y + by.y }); };

const colour = (id) => id === 'ball' ? WHITE : id.startsWith('markX') ? RED : /^(bodyB|bodyr|bat)/.test(id) ? inks.bat : inks.field;

/** What lies under the players and the ball: the zone, the way of the bat over it, darker where it hits best, and a ring where the pitch is meant to go or went. The ring of a ball is yellow. Bat and ball meet if way and ring touch. */
function board({ alpha, bat, ball, hides }) {
  const { x, y, w, h, a, c } = zone, box = (l, t, r, b, round) => { g.beginPath(); g.roundRect(l, t, r - l, b - t, round); };
  g.globalAlpha = .8 * alpha; g.fillStyle = WHITE; box(x - w, y - h, x + w, y + h, 10); g.fill();
  g.globalAlpha = .35 * alpha; g.strokeStyle = INK; g.lineWidth = 2.5; g.beginPath(); for (const i of [-.5, .5]) { g.moveTo(x + i * a, y - h); g.lineTo(x + i * a, y + h); g.moveTo(x - w, y + i * c); g.lineTo(x + w, y + i * c); } g.stroke();
  g.globalAlpha = alpha; g.lineWidth = 5; box(x - w, y - h, x + w, y + h, 10); g.stroke();
  if (bat) {
    const end = x + (bat.x + PATH.end) * a, [top, low] = [1, -1].map((v) => y - (bat.y + v * PATH.half) * c); g.fillStyle = inks.bat;
    g.globalAlpha = .3 * alpha; box(Math.min(x - w, end - a) - .3 * a, top, end, low, .4 * a); g.fill(); g.globalAlpha = .45 * alpha; box(end - 2 * PATH.end * a, top, end, low, .4 * a); g.fill();
  }
  if (hides) say('?', x, y, 1.1 * h, inks.bat);
  if (ball) { const at = place(ball); g.globalAlpha = alpha; for (const [width, ink] of ball.ball ? [[17, INK], [9, OFF]] : [[15, WHITE], [6, inks.field]]) { g.lineWidth = width; g.strokeStyle = ink; g.beginPath(); g.ellipse(x + at.x * a, y - at.y * c, PATH.ball * a, PATH.ball * c, 0, 0, 7); g.stroke(); } }
  g.globalAlpha = 1;
}
function say(text, x, y, px, ink, side = 'center') { g.font = `800 ${px}px "National Park", Jua, sans-serif`; g.textAlign = side; g.textBaseline = 'middle'; g.lineWidth = px * .3; g.strokeStyle = PAPER; g.strokeText(text, x, y); g.fillStyle = ink; g.fillText(text, x, y); }
/** The gauge: green where a pitch goes where it should, yellow where it misses the zone, red where it hangs in the middle. t: s the button is down; row: 1, 0 or -1, the height of the cell; left: the strength of the pitcher. */
function gauge({ t, row, left }) {
  const { x, y, w, h, b } = zone;
  // On a tall screen the gauge lies above the zone, where no thumb covers it; on a wide one it stands beside it, so that the pitcher can be seen.
  const flat = tall, l = flat ? 1.5 * b : h, px = Math.max(26, .17 * b), at = flat ? (u) => [x - l + 2 * l * u / FULL, y - h - .42 * b] : (u) => [x + w + .3 * b, y + l - 2 * l * u / FULL];
  const line = (from, to, width, ink) => { g.beginPath(); g.moveTo(...at(from)); g.lineTo(...at(to)); g.lineWidth = width; g.strokeStyle = ink; g.stroke(); }, last = MARKS.at(-1) + green(left);
  line(0, FULL, 34, PAPER); line(0, FULL, 24, INK); g.lineCap = 'butt'; line(TAP, last, 16, OFF); line(last, FULL, 16, '#e0736a');
  for (const m of MARKS) line(m - green(left), m + green(left), 16, '#6fae62'); g.lineCap = 'round'; if (t) line(0, Math.min(FULL, t), 7, INK);
  MARKS.forEach((m, i) => { const [a, c] = at(m); say(WORDS.kinds[CHOICE[row][i]], a + (flat ? 0 : .8 * px), c - (flat ? 1.05 * px : 0), px, INK, flat ? 'center' : 'left'); });
  const [a, c] = at(flat ? (last + FULL) / 2 : FULL); say(WORDS.hangs, a, c + (flat ? 1.05 : -1) * px, px * .85, RED);
}

/** strokes: Scene.frame(). plate: { alpha, bat, hides, ball, gauge }, or null while nobody pitches. close: { by, at }, how much larger all of it is and the point that stays where it is. */
export function draw(strokes, shake, plate, close) {
  const k = g.canvas.width / cam.w, key = Object.values(cam).join();
  if (key !== seen) { const f = ground(cam); lines = [new Path2D(f.thin), new Path2D(f.bags)]; seen = key; }
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = PAPER; g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.setTransform(k, 0, 0, k, Math.sin(shake * 60) * shake * 40 * k, Math.cos(shake * 47) * shake * 30 * k); if (close) { const { by, at: [x, y] } = close; g.transform(by, 0, 0, by, x - x * by, y - y * by); } g.lineCap = g.lineJoin = 'round';
  g.globalAlpha = .4; g.strokeStyle = INK; g.lineWidth = 2.5; g.stroke(lines[0]); g.globalAlpha = 1; g.fillStyle = WHITE; g.fill(lines[1]); g.stroke(lines[1]);
  if (plate) board(plate);
  for (const s of strokes) {
    if (!s.opacity) continue;
    const p = new Path2D(s.d), ball = s.id === 'ball'; g.globalAlpha = s.opacity; g.setLineDash(s.id.startsWith('trail') ? [1, 11] : []);
    if (s.body || ball) { g.strokeStyle = ball ? INK : PAPER; g.lineWidth = s.width + (ball ? 7 : 9); g.stroke(p); }
    g.strokeStyle = colour(s.id); g.lineWidth = s.width; g.stroke(p);
  }
  g.setLineDash([]); g.globalAlpha = 1; if (plate?.gauge) gauge(plate.gauge);
}

/** The player wears blue or red, whichever is further from the other team. */
export function mine(theirs) { const n = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), d = (a, b) => Math.hypot(...n(a).map((v, i) => v - n(b)[i])); return d(theirs, RED) > d(theirs, BLUE) ? RED : BLUE; }
