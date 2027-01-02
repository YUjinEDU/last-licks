// Deterministic challenge replay verifier shared between browser and Node.js server.
// Replays 'bat' or 'pitch' challenges from (seed, inputs) using rules.js, bot.js, match.js with zero DOM dependency.
import * as bot from './bot.js';
import { SPOTS } from './field.js';
import { next as turn, retired, start, tire, total, walkOff } from './match.js';
import { createRng } from './rng.js';
import { pitch, stand } from './rules.js';

export const RULES_VERSION = '2026.12.2';
const MAX_PITCHES = 600;
const SWING_OFF_MIN = -1.6;
const SWING_OFF_MAX = 0.25;
const BAT_COORD_MAX = 3.0;

function isFiniteInRange(v, min, max) {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

/**
 * Basic timing anti-cheat heuristic: flags inhumanly robotic zero-variance timing
 * when a large number of swings/holds are identical to sub-millisecond precision.
 */
function detectRoboticTiming(samples) {
  if (samples.length < 12) return false;
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  const variance = samples.reduce((a, b) => a + (b - mean) ** 2, 0) / samples.length;
  if (Math.sqrt(variance) < 0.0005) return true;
  // Also flag inhumanly clustered near-zero timing streaks (e.g. scripted ±0.001 jitter around 0)
  if (samples.length >= 15 && samples.every((v) => Math.abs(v) < 0.004)) return true;
  return false;
}

/**
 * Replay a solo challenge ('bat' or 'pitch') deterministically.
 *
 * For 'bat', each input is:
 *   null (take) OR { off: number, x: number, y: number }
 * For 'pitch', each input is:
 *   { x: -1|0|1, y: -1|0|1, hold: number }
 */
export function verifyChallenge({ mode, seed, inputs }) {
  if (mode !== 'bat' && mode !== 'pitch') {
    return { ok: false, reason: 'invalid_mode' };
  }
  if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > MAX_PITCHES) {
    return { ok: false, reason: 'invalid_inputs_length' };
  }

  const rand = createRng(seed);
  const HOME = structuredClone(SPOTS);
  let g = start(mode);
  const salt = rand() * 1000;
  const past = [];
  let lastBatPitch = null;
  const timingSamples = [];

  for (let i = 0; i < inputs.length; i++) {
    if (g.end) {
      return { ok: false, reason: 'extra_inputs_after_end', at: i };
    }
    const input = inputs[i];
    const spots = stand(HOME, g.half.batter, salt + g.inning * 40);

    if (mode === 'bat') {
      const thrown = bot.quicker(g.half.batter, g.half, rand, lastBatPitch);
      lastBatPitch = thrown;
      let swung = null;
      if (input !== null && input !== undefined) {
        if (
          typeof input !== 'object' ||
          !isFiniteInRange(input.off, SWING_OFF_MIN, SWING_OFF_MAX) ||
          !isFiniteInRange(input.x, -BAT_COORD_MAX, BAT_COORD_MAX) ||
          !isFiniteInRange(input.y, -BAT_COORD_MAX, BAT_COORD_MAX)
        ) {
          return { ok: false, reason: 'invalid_swing_input', at: i };
        }
        swung = { off: input.off, x: input.x, y: input.y };
        timingSamples.push(input.off);
      }
      const r = pitch(g.half, swung, thrown, spots, {});
      g = tire(walkOff({ ...g, half: r.half }), (bot.ALL_KINDS[thrown.kind] ?? bot.KINDS.fast).cost);
      g = turn(g);
    } else {
      const k = g.seen + g.half.batter - 1;
      const who = bot.lineup(k);
      const want = { ...bot.guess(who, g.half.strikes, past, rand), who };

      if (
        !input ||
        typeof input !== 'object' ||
        !isFiniteInRange(input.x, -1.9, 1.9) ||
        !isFiniteInRange(input.y, -2.1, 2.1) ||
        !isFiniteInRange(input.hold, bot.TAP, bot.FULL + 0.05)
      ) {
        return { ok: false, reason: 'invalid_pitch_input', at: i };
      }

      const hold = Math.min(bot.FULL, input.hold);
      if (hold < bot.FULL) timingSamples.push(hold);
      const kind = typeof input.kind === 'string' && Object.hasOwn(bot.ALL_KINDS, input.kind) ? input.kind : null;
      const thrown = kind
        ? bot.thrownPower({ x: input.x, y: input.y }, kind, hold, g.left.me, rand)
        : bot.thrownAt({ x: input.x, y: input.y }, hold, g.left.me);
      const swung = bot.swing(want.who, thrown, want, g.half.strikes, past, rand);
      const strikesBefore = g.half.strikes;
      const r = pitch(g.half, swung, thrown, spots, { homer: thrown.slip ? 0.02 : bot.room(want.who) });
      const cost = (Object.hasOwn(bot.ALL_KINDS, thrown.kind) ? bot.ALL_KINDS[thrown.kind] : bot.KINDS.fast).cost * (thrown.costScale ?? 1);
      g = tire(walkOff({ ...g, half: r.half }), cost);
      past.push(bot.remember(thrown, want, strikesBefore));
      g = turn(g);
    }
  }

  if (!g.end) {
    return { ok: false, reason: 'incomplete_game' };
  }

  const flagged = detectRoboticTiming(timingSamples);
  const score = mode === 'bat' ? total(g).me : retired(g);

  return {
    ok: true,
    rulesVersion: RULES_VERSION,
    mode,
    end: g.end,
    score,
    pitches: inputs.length,
    flagged,
    game: g,
  };
}
