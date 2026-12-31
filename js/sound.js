// Short sounds made from noise and one tone. No recordings.
let ctx, out, noise, on = false;
export function wake() {
  try {
    if (!ctx) {
      ctx = new AudioContext(); out = ctx.createDynamicsCompressor(); const v = ctx.createGain(); v.gain.value = .5; out.connect(v).connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    on = true;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch {
    on = false;
  }
}
export function resumeIfNeeded() {
  if (on && ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}
export const sleep = () => { on = false; ctx?.suspend?.().catch?.(() => {}); };
function hiss(f, q, v, rise, fall, wait = 0) {
  if (!on || !ctx) return;
  const t = Math.max(0, ctx.currentTime + wait), s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noise; s.loop = true; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + rise); g.gain.exponentialRampToValueAtTime(.001, t + rise + fall);
  s.connect(b).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + rise + fall);
}
function tone(from, to, v, long, wait = 0, type = 'triangle') {
  if (!on || !ctx) return;
  const t = Math.max(0, ctx.currentTime + wait), o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + long);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + long); o.connect(g).connect(out); o.start(t); o.stop(t + long);
}
export const play = {
  crack: (hard, wait = 0) => { hiss(hard ? 1900 : 1200, 1.2, 1.6 * (.5 + hard / 2), .001, .07, wait); tone(hard ? 900 : 420, 170, .8, .09, wait); },
  whiff: (v = 1) => hiss(700, 1, .35 * v, .05, .14),
  glove: (wait = 0) => { hiss(420, 1.4, 1.1, .001, .06, wait); tone(180, 80, .6, .08, wait); },
  cheer: (big) => { for (const [f, v] of [[750, .5], [1400, .3], [2600, .12]]) hiss(f, .8, v * big, .15, .7 + 1.4 * big); },
  run: (n) => [0, 1, 2].slice(0, n + 1).forEach((i) => tone(523 * 1.26 ** i, 523 * 1.26 ** i, .22, .16, i * .08, 'square')),
  organ: () => { [[392, 0], [523, .11], [659, .22], [784, .34], [659, .48], [784, .6], [1046, .74]].forEach(([f, w], i) => tone(f, f, .18, i === 6 ? .42 : .12, w, 'sawtooth')); },
  skill: () => { [440, 554, 659, 880].forEach((f, i) => tone(f, f * 1.04, .22, .18, i * .05, 'triangle')); hiss(2200, 1.5, .45, .02, .25); },
  over: () => [392, 330, 262].forEach((f, i) => tone(f, f, .25, .24, i * .17, 'square')),
};
