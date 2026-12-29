// Versioned player records, points, skills/cosmetics & ranked stats (offline-first, mergeable with server profile).
import { START_MMR, seasonKey } from './rank.js';
import { COSMETICS, DEFAULT_LOADOUT, DEFAULT_UNLOCKED_COSMETICS, DEFAULT_UNLOCKED_SKILLS, SKILLS } from './skills.js';

export const RECORDS_VERSION = 2;

export const emptyRecords = () => ({
  version: RECORDS_VERSION,
  games: 0,
  wins: 0,
  losses: 0,
  atBats: 0,
  hits: 0,
  homers: 0,
  strikeouts: 0,
  walks: 0,
  runsScored: 0,
  batBest: 0,
  pitchBest: 0,
  pitchBestCount: 0,
  points: 0,
  beaten: [],
  unlockedSkills: [...DEFAULT_UNLOCKED_SKILLS],
  loadout: { ...DEFAULT_LOADOUT },
  unlockedCosmetics: [...DEFAULT_UNLOCKED_COSMETICS],
  batTheme: 'default',
  ranked: { mmr: START_MMR, wins: 0, losses: 0, season: seasonKey() },
  updatedAt: 0,
});

const HIT_CODES = new Set(['1B', '2B', '3B', 'HR']);

/** Extract batting/pitching box-score stats from a finished (or quit) match state g. */
export function summarizeGame(g, { firstBeat = false } = {}) {
  const allBooks = [...(g.books ?? []), g.half?.book ?? []];
  let atBats = 0, hits = 0, homers = 0, strikeouts = 0, walks = 0;

  if (g.mode === 'match') {
    // Even-indexed half-innings are top (player pitching), odd-indexed are bottom (player batting).
    allBooks.forEach((book, idx) => {
      const pitching = idx % 2 === 0;
      for (const code of book) {
        if (pitching) {
          if (code === 'K') strikeouts++;
        } else {
          if (code === 'BB') walks++;
          else {
            atBats++;
            if (HIT_CODES.has(code)) hits++;
            if (code === 'HR') homers++;
          }
        }
      }
    });
  } else if (g.mode === 'bat') {
    for (const book of allBooks) {
      for (const code of book) {
        if (code === 'BB') walks++;
        else {
          atBats++;
          if (HIT_CODES.has(code)) hits++;
          if (code === 'HR') homers++;
        }
      }
    }
  } else if (g.mode === 'pitch') {
    for (const book of allBooks) {
      for (const code of book) {
        if (code === 'K') strikeouts++;
      }
    }
  }

  const won = g.mode === 'match' && g.end === 'win';
  const lost = g.mode === 'match' && g.end === 'lose';
  const strength = g.team?.strength ?? 1;

  // Points: win = team strength * 10 (2x on first beat), HR = +3, K = +1, bat/pitch challenge bonus.
  let earned = homers * 3 + strikeouts;
  if (won) earned += strength * 10 * (firstBeat ? 2 : 1);
  if (g.mode === 'bat') earned += (g.half?.runs ?? 0) * 2;
  if (g.mode === 'pitch') earned += ((g.inning - 1) * 3 + (g.half?.outs ?? 0)) * 2 + (g.end === 'perfect' ? 50 : 0);

  return {
    mode: g.mode,
    teamId: g.team?.id ?? null,
    won,
    lost,
    atBats,
    hits,
    homers,
    strikeouts,
    walks,
    runsScored: g.mode === 'match' ? (g.me + (g.top ? 0 : g.half.runs)) : g.mode === 'bat' ? g.half.runs : 0,
    batScore: g.mode === 'bat' ? g.half.runs : 0,
    pitchScore: g.mode === 'pitch' ? (g.inning - 1) * 3 + g.half.outs : 0,
    earned,
  };
}

/** Apply a completed game summary onto a records object, returning { next, summary }. */
export function applyGame(prev, g, { pitchCount = 0, now = Date.now() } = {}) {
  const base = sanitizeRecords(prev);
  const firstBeat = g.mode === 'match' && g.end === 'win' && g.team?.id && !base.beaten.includes(g.team.id);
  const summary = summarizeGame(g, { firstBeat });

  const beaten = firstBeat ? [...base.beaten, g.team.id] : [...base.beaten];
  let batBest = base.batBest;
  let pitchBest = base.pitchBest;
  let pitchBestCount = base.pitchBestCount;

  if (g.mode === 'bat' && summary.batScore > batBest) batBest = summary.batScore;
  if (g.mode === 'pitch') {
    if (summary.pitchScore > pitchBest || (summary.pitchScore === pitchBest && pitchCount > 0 && (pitchBestCount === 0 || pitchCount < pitchBestCount))) {
      pitchBest = summary.pitchScore;
      if (pitchCount > 0) pitchBestCount = pitchCount;
    }
  }

  const next = {
    ...base,
    version: RECORDS_VERSION,
    games: base.games + (g.end ? 1 : 0),
    wins: base.wins + (summary.won ? 1 : 0),
    losses: base.losses + (summary.lost ? 1 : 0),
    atBats: base.atBats + summary.atBats,
    hits: base.hits + summary.hits,
    homers: base.homers + summary.homers,
    strikeouts: base.strikeouts + summary.strikeouts,
    walks: base.walks + summary.walks,
    runsScored: base.runsScored + summary.runsScored,
    batBest,
    pitchBest,
    pitchBestCount,
    points: base.points + summary.earned,
    beaten,
    updatedAt: now,
  };

  return { next, summary };
}

/** Sanitize untrusted/legacy records data into a valid v1 records object. */
export function sanitizeRecords(raw, legacy = {}) {
  const d = emptyRecords();
  const src = raw && typeof raw === 'object' ? raw : {};
  const num = (v, fallback = 0) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback);

  const beatenSet = new Set([
    ...(Array.isArray(src.beaten) ? src.beaten : []),
    ...(Array.isArray(legacy.beaten) ? legacy.beaten : []),
  ].filter((x) => typeof x === 'string' && x.length <= 20));

  const unlockedSkills = [...new Set([
    ...DEFAULT_UNLOCKED_SKILLS,
    ...(Array.isArray(src.unlockedSkills) ? src.unlockedSkills : []),
  ].filter((id) => id in SKILLS))];

  const unlockedCosmetics = [...new Set([
    ...DEFAULT_UNLOCKED_COSMETICS,
    ...(Array.isArray(src.unlockedCosmetics) ? src.unlockedCosmetics : []),
  ].filter((id) => id in COSMETICS))];

  const batLoad = src.loadout?.bat in SKILLS && SKILLS[src.loadout.bat].role === 'bat' ? src.loadout.bat : DEFAULT_LOADOUT.bat;
  const pitchLoad = src.loadout?.pitch in SKILLS && SKILLS[src.loadout.pitch].role === 'pitch' ? src.loadout.pitch : DEFAULT_LOADOUT.pitch;
  const batTheme = src.batTheme in COSMETICS && unlockedCosmetics.includes(src.batTheme) ? src.batTheme : 'default';

  const rk = src.ranked && typeof src.ranked === 'object' ? src.ranked : {};
  const ranked = {
    mmr: Number.isFinite(rk.mmr) && rk.mmr >= 100 ? Math.round(rk.mmr) : START_MMR,
    wins: num(rk.wins, 0),
    losses: num(rk.losses, 0),
    season: typeof rk.season === 'string' && rk.season ? rk.season : seasonKey(),
  };

  return {
    version: RECORDS_VERSION,
    games: num(src.games, d.games),
    wins: num(src.wins, d.wins),
    losses: num(src.losses, d.losses),
    atBats: num(src.atBats, d.atBats),
    hits: num(src.hits, d.hits),
    homers: num(src.homers, d.homers),
    strikeouts: num(src.strikeouts, d.strikeouts),
    walks: num(src.walks, d.walks),
    runsScored: num(src.runsScored, d.runsScored),
    batBest: Math.max(num(src.batBest, 0), num(legacy.runs, 0)),
    pitchBest: Math.max(num(src.pitchBest, 0), num(legacy.row, 0)),
    pitchBestCount: num(src.pitchBestCount, 0),
    points: num(src.points, 0),
    beaten: [...beatenSet],
    unlockedSkills,
    loadout: { bat: batLoad, pitch: pitchLoad },
    unlockedCosmetics,
    batTheme,
    ranked,
    updatedAt: num(src.updatedAt, 0),
  };
}

/** Merge local guest records with remote server records (monotonic max / union so no progress is lost). */
export function mergeRecords(localRaw, remoteRaw) {
  const a = sanitizeRecords(localRaw);
  const b = sanitizeRecords(remoteRaw);
  const pitchBest = Math.max(a.pitchBest, b.pitchBest);
  let pitchBestCount = 0;
  if (pitchBest > 0) {
    const candidates = [];
    if (a.pitchBest === pitchBest && a.pitchBestCount > 0) candidates.push(a.pitchBestCount);
    if (b.pitchBest === pitchBest && b.pitchBestCount > 0) candidates.push(b.pitchBestCount);
    if (candidates.length) pitchBestCount = Math.min(...candidates);
  }
  const newer = a.updatedAt >= b.updatedAt ? a : b;
  const ranked = (b.ranked.wins + b.ranked.losses) >= (a.ranked.wins + a.ranked.losses) ? b.ranked : a.ranked;

  return {
    version: RECORDS_VERSION,
    games: Math.max(a.games, b.games),
    wins: Math.max(a.wins, b.wins),
    losses: Math.max(a.losses, b.losses),
    atBats: Math.max(a.atBats, b.atBats),
    hits: Math.max(a.hits, b.hits),
    homers: Math.max(a.homers, b.homers),
    strikeouts: Math.max(a.strikeouts, b.strikeouts),
    walks: Math.max(a.walks, b.walks),
    runsScored: Math.max(a.runsScored, b.runsScored),
    batBest: Math.max(a.batBest, b.batBest),
    pitchBest,
    pitchBestCount,
    points: Math.max(a.points, b.points),
    beaten: [...new Set([...a.beaten, ...b.beaten])],
    unlockedSkills: [...new Set([...a.unlockedSkills, ...b.unlockedSkills])],
    loadout: { ...newer.loadout },
    unlockedCosmetics: [...new Set([...a.unlockedCosmetics, ...b.unlockedCosmetics])],
    batTheme: newer.batTheme,
    ranked: { ...ranked },
    updatedAt: Math.max(a.updatedAt, b.updatedAt, Date.now()),
  };
}

export function battingAvg(rec) {
  if (!rec?.atBats) return '.000';
  const v = rec.hits / rec.atBats;
  return v >= 1 ? '1.000' : v.toFixed(3).slice(1);
}
