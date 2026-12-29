// Phase 3 & 4: Server-authoritative 3-inning 1v1 PvP match state machine.
// Pure ES module shared by server and client; zero DOM dependency.
import * as bot from './bot.js';
import { SPOTS } from './field.js';
import { fresh } from './match.js';
import { HOMER, pitch, stand } from './rules.js';
import { batHomerScale, batSizeScale, pitchCostScale, pitchHealAmount, throwWithSkill, viewPitchWithSkill } from './skills.js';

export const PVP_INNINGS = 3;
export const PVP_PITCH_STAMINA = 48; // tuned for 3-inning strategic game
export const PVP_PITCH_TIMEOUT_MS = 15000;
export const PVP_SWING_TIMEOUT_MS = 9000;
export const PVP_DISCONNECT_GRACE_MS = 30000;

export function createPvpMatch({
  matchId,
  mode = 'friendly', // 'friendly' | 'ranked'
  innings = PVP_INNINGS,
  players, // [{ uid, nickname, mmr, loadout: { bat, pitch }, batColor }]
  salt = Math.random() * 1000,
}) {
  const [p0, p1] = players;
  return {
    matchId,
    mode,
    innings,
    salt,
    inning: 1,
    top: true, // top: players[0] bats, players[1] pitches; bottom: players[1] bats, players[0] pitches
    scores: [0, 0],
    left: [1, 1], // pitcher stamina for players[0] and players[1]
    skillsLeft: [
      { bat: 1, pitch: 1 },
      { bat: 1, pitch: 1 },
    ],
    players: [
      { uid: p0.uid, nickname: p0.nickname, mmr: p0.mmr ?? 1000, loadout: { bat: p0.loadout?.bat || 'hawk', pitch: p0.loadout?.pitch || 'steel' }, batColor: p0.batColor ?? null },
      { uid: p1.uid, nickname: p1.nickname, mmr: p1.mmr ?? 1000, loadout: { bat: p1.loadout?.bat || 'hawk', pitch: p1.loadout?.pitch || 'steel' }, batColor: p1.batColor ?? null },
    ],
    half: fresh(),
    books: [],
    phase: 'pitch_select', // 'pitch_select' | 'batter_swing' | 'finished'
    pendingPitch: null,
    winnerIndex: null,
    endReason: null, // 'normal' | 'mercy' | 'forfeit'
    pitchNum: 0,
    lastEvent: null,
  };
}

export const batterIndex = (m) => (m.top ? 0 : 1);
export const pitcherIndex = (m) => (m.top ? 1 : 0);

export function liveScores(m) {
  const b = batterIndex(m);
  return [
    m.scores[0] + (b === 0 ? m.half.runs : 0),
    m.scores[1] + (b === 1 ? m.half.runs : 0),
  ];
}

/** Pitcher submits { x, y, hold, useSkill } during phase === 'pitch_select'. */
export function submitPvpPitch(m, uid, { x = 0, y = 0, hold = bot.MARKS[0], useSkill = false, kind = null } = {}) {
  if (m.phase !== 'pitch_select') return { ok: false, reason: 'wrong_phase' };
  const pIdx = pitcherIndex(m);
  if (m.players[pIdx].uid !== uid) return { ok: false, reason: 'not_pitcher' };
  if (![-1, 0, 1].includes(x) || ![-1, 0, 1].includes(y)) return { ok: false, reason: 'invalid_cell' };
  const clampedHold = Math.min(bot.FULL, Math.max(bot.TAP, Number(hold) || bot.MARKS[0]));
  const selectedKind = kind && kind in bot.ALL_KINDS ? kind : null;

  let activeSkill = null;
  if (useSkill && m.skillsLeft[pIdx].pitch > 0) {
    activeSkill = m.players[pIdx].loadout.pitch;
    m.skillsLeft[pIdx].pitch--;
  }

  const thrown = throwWithSkill({ x, y }, clampedHold, m.left[pIdx], activeSkill, selectedKind);
  // Pure real-time PvP: no slow-motion, no pitch-location preview (unless Hawk Eye skill is activated)
  const pvpThrown = {
    ...thrown,
    shows: 1,
    slow: 1,
  };

  m.pendingPitch = {
    thrown: pvpThrown,
    pitcherSkill: activeSkill,
    sentAt: Date.now(),
  };
  m.phase = 'batter_swing';
  m.pitchNum++;

  return { ok: true, thrown: pvpThrown, pitcherSkill: activeSkill };
}

/** Batter submits { swing: null | { off, x, y }, useSkill } during phase === 'batter_swing'. */
export function submitPvpSwing(m, uid, { swing = null, useSkill = false } = {}) {
  if (m.phase !== 'batter_swing' || !m.pendingPitch) return { ok: false, reason: 'wrong_phase' };
  const bIdx = batterIndex(m);
  const pIdx = pitcherIndex(m);
  if (m.players[bIdx].uid !== uid) return { ok: false, reason: 'not_batter' };

  let batterSkill = null;
  if (useSkill && m.skillsLeft[bIdx].bat > 0) {
    batterSkill = m.players[bIdx].loadout.bat;
    m.skillsLeft[bIdx].bat--;
  }

  let cleanSwing = null;
  if (swing && typeof swing === 'object') {
    const off = Number(swing.off), x = Number(swing.x), y = Number(swing.y);
    if (Number.isFinite(off) && Number.isFinite(x) && Number.isFinite(y) && Math.abs(off) <= 1.2 && Math.abs(x) <= 3 && Math.abs(y) <= 3) {
      cleanSwing = { off, x, y };
    }
  }

  const { thrown, pitcherSkill } = m.pendingPitch;
  const effectiveThrown = viewPitchWithSkill(thrown, batterSkill);
  const spots = stand(SPOTS, m.half.batter, m.salt + m.inning * 40 + (m.top ? 0 : 17));
  const res = pitch(m.half, cleanSwing, effectiveThrown, spots, {
    homer: effectiveThrown.slip ? 0.02 : HOMER * batHomerScale(batterSkill, m.half),
    glove: 1.0,
    batScale: batSizeScale(batterSkill),
  });

  // Update half-inning & walk-off trim in final bottom inning
  let nextHalf = res.half;
  const [s0, s1] = m.scores;
  if (!m.top && m.inning >= m.innings) {
    const meTotal = s1 + nextHalf.runs;
    const over = meTotal - s0 - 1;
    if (over >= 1 && nextHalf.book.at(-1) !== 'HR') {
      nextHalf = { ...nextHalf, runs: nextHalf.runs - over };
    }
  }
  m.half = nextHalf;

  // Pitcher stamina cost (0 + heal if 'steel'/'reliever' skill active, scales with power effort)
  const baseCost = (bot.ALL_KINDS[thrown.kind] ?? bot.KINDS.fast).cost * (thrown.costScale ?? 1);
  const cost = baseCost * pitchCostScale(pitcherSkill);
  m.left[pIdx] = Math.min(1, Math.max(0, m.left[pIdx] - cost / PVP_PITCH_STAMINA + pitchHealAmount(pitcherSkill)));

  m.pendingPitch = null;
  const [live0, live1] = liveScores(m);

  // Check game end / half-inning switch
  let switched = false;
  if (Math.abs(live0 - live1) >= 10) {
    m.scores = [live0, live1];
    m.phase = 'finished';
    m.winnerIndex = live0 > live1 ? 0 : 1;
    m.endReason = 'mercy';
  } else if (!m.top && m.inning >= m.innings && live1 > live0) {
    // Walk-off win in bottom of final/extra inning
    m.scores = [live0, live1];
    m.phase = 'finished';
    m.winnerIndex = 1;
    m.endReason = 'normal';
  } else if (m.half.outs >= 3) {
    m.books.push(m.half.book);
    if (m.top) {
      m.scores[0] = live0;
      if (m.inning >= m.innings && m.scores[1] > m.scores[0]) {
        // Home team already leads after top of final inning
        m.phase = 'finished';
        m.winnerIndex = 1;
        m.endReason = 'normal';
      } else {
        m.top = false;
        const extra = m.inning > m.innings;
        m.half = fresh([false, extra, false]);
        m.left[1] = Math.min(1, m.left[1] + 0.22);
        m.phase = 'pitch_select';
        switched = true;
      }
    } else {
      m.scores[1] = live1;
      if (m.inning >= m.innings && m.scores[0] !== m.scores[1]) {
        m.phase = 'finished';
        m.winnerIndex = m.scores[0] > m.scores[1] ? 0 : 1;
        m.endReason = 'normal';
      } else {
        m.inning++;
        m.top = true;
        const extra = m.inning > m.innings;
        m.half = fresh([false, extra, false]);
        m.left[0] = Math.min(1, m.left[0] + 0.22);
        m.phase = 'pitch_select';
        switched = true;
      }
    }
  } else {
    m.phase = 'pitch_select';
  }

  m.lastEvent = {
    thrown: effectiveThrown,
    swing: cleanSwing,
    ball: res.ball,
    short: res.short ?? null,
    code: res.code ?? null,
    out: !!res.out,
    walk: !!res.walk,
    play: res.play ?? null,
    pitcherSkill,
    batterSkill,
    switched,
  };

  return { ok: true, event: m.lastEvent };
}

/** Public view of match state tailored for a specific player uid (or spectator). */
export function pvpSnapshot(m, viewerUid = null) {
  const meIndex = viewerUid ? m.players.findIndex((p) => p.uid === viewerUid) : -1;
  return {
    matchId: m.matchId,
    mode: m.mode,
    innings: m.innings,
    inning: m.inning,
    top: m.top,
    scores: liveScores(m),
    left: [...m.left],
    skillsLeft: m.skillsLeft.map((s) => ({ ...s })),
    players: m.players.map((p) => ({ uid: p.uid, nickname: p.nickname, mmr: p.mmr, loadout: { ...p.loadout }, batColor: p.batColor })),
    half: { ...m.half, bases: [...m.half.bases], book: [...m.half.book] },
    phase: m.phase,
    batterIndex: batterIndex(m),
    pitcherIndex: pitcherIndex(m),
    meIndex,
    winnerIndex: m.winnerIndex,
    endReason: m.endReason,
    pitchNum: m.pitchNum,
  };
}
