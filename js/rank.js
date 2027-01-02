// Phase 4: ELO/MMR rating, tiers (Bronze -> Master), and quarterly season keys.
export const START_MMR = 1000;

export const TIERS = [
  { id: 'bronze', min: 0, color: '#9c6644' },
  { id: 'silver', min: 900, color: '#6c7a89' },
  { id: 'gold', min: 1100, color: '#d49a1a' },
  { id: 'platinum', min: 1300, color: '#1b8a8a' },
  { id: 'diamond', min: 1500, color: '#2b6cb0' },
  { id: 'master', min: 1700, color: '#bf241b' },
];

export function tierFor(mmr = START_MMR) {
  let out = TIERS[0];
  for (const t of TIERS) {
    if (mmr >= t.min) out = t;
  }
  return out;
}

/** Quarterly season identifier in UTC, e.g. "2026-S4". */
export function seasonKey(date = new Date()) {
  const q = Math.floor(date.getUTCMonth() / 3) + 1;
  return `${date.getUTCFullYear()}-S${q}`;
}

export function expectedScore(ratingA, ratingB) {
  return 1 / (1 + 10 ** ((ratingB - ratingA) / 400));
}

/** Update ELO ratings after a ranked match. Returns { winner, loser, delta }. */
export function updateElo(winnerMmr, loserMmr, winnerGames = 0, loserGames = 0) {
  const wMmr = Number.isFinite(winnerMmr) ? winnerMmr : START_MMR;
  const lMmr = Number.isFinite(loserMmr) ? loserMmr : START_MMR;
  const expW = expectedScore(wMmr, lMmr);
  const kW = winnerGames < 10 ? 40 : 32;
  const kL = loserGames < 10 ? 40 : 32;
  const gain = Math.max(8, Math.round(kW * (1 - expW)));
  const loss = Math.max(8, Math.round(kL * (1 - expW)));
  return {
    winner: Math.min(5000, wMmr + gain),
    loser: Math.max(100, lMmr - loss),
    gain,
    loss,
  };
}
