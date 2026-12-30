// Deterministic seeded PRNG (Mulberry32) shared by client and server for verifiable challenge replays.
export function normalizeSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return (seed >>> 0) || 1;
  const s = String(seed ?? '1');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

/** Returns a () => [0, 1) deterministic PRNG function. */
export function createRng(seed) {
  let a = normalizeSeed(seed);
  return function rand() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed() {
  if (globalThis.crypto?.getRandomValues) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] || 1;
  }
  return ((Math.random() * 0xFFFFFFFF) >>> 0) || 1;
}

/** Deterministic UTC date key (YYYY-MM-DD) and shared global Daily Seed for Wordle-style daily challenges. */
export function utcDayKey(date = new Date()) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function dailySeed(mode, day = utcDayKey()) {
  return normalizeSeed(`last-licks-daily:${mode}:${day}`);
}
