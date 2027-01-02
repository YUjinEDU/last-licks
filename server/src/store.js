// Storage adapter: Firestore (production on GCP) + Memory/JSON file store (local dev & tests).
import fs from 'node:fs';
import path from 'node:path';
import { emptyRecords, sanitizeRecords } from '../../js/records.js';
import { START_MMR, seasonKey, tierFor, updateElo } from '../../js/rank.js';
import { utcDayKey } from '../../js/rng.js';
import { defaultNickname } from './nickname.js';

const SESSION_TTL_MS = 60 * 60 * 1000;

function seasonRankedOf(user, curSeason = seasonKey()) {
  const rk = user?.records?.ranked;
  return rk && rk.season === curSeason ? rk : { mmr: START_MMR, wins: 0, losses: 0, season: curSeason };
}

/** ISO week key in UTC, e.g. "2026-W53". */
export function weekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Compare two leaderboard entries: negative means `a` ranks higher than `b`. */
export function compareEntries(mode, a, b) {
  if (b.score !== a.score) return b.score - a.score;
  // In pitch challenge, fewer pitches thrown breaks ties (especially at 27 perfect!).
  if (mode === 'pitch' && a.pitches !== b.pitches) return a.pitches - b.pitches;
  return (a.achievedAt ?? 0) - (b.achievedAt ?? 0);
}

export async function createStore({ mode = 'memory', filePath = null } = {}) {
  if (mode === 'firestore') {
    const { initializeApp, getApps, applicationDefault } = await import('firebase-admin/app');
    const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
    if (!getApps().length) {
      initializeApp({
        credential: applicationDefault(),
        projectId: process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT,
      });
    }
    const db = getFirestore();
    return createFirestoreStore(db, Timestamp);
  }
  return createLocalStore(mode === 'file' ? filePath : null);
}

function createLocalStore(filePath) {
  const state = {
    users: Object.create(null),
    sessions: Object.create(null),
    leaderboards: Object.create(null), // key: `${mode}:${period}` -> { [uid]: entry }
    history: [], // recent PvP match records
  };

  if (filePath && fs.existsSync(filePath)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (loaded.users && typeof loaded.users === 'object') state.users = Object.assign(Object.create(null), loaded.users);
      if (loaded.leaderboards && typeof loaded.leaderboards === 'object') {
        state.leaderboards = Object.create(null);
        for (const [k, v] of Object.entries(loaded.leaderboards)) {
          if (v && typeof v === 'object') state.leaderboards[k] = Object.assign(Object.create(null), v);
        }
      }
      if (Array.isArray(loaded.history)) state.history = loaded.history;
    } catch {
      // Ignore corrupt local dev cache and start fresh
    }
  }

  const persist = () => {
    if (!filePath) return;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ users: state.users, leaderboards: state.leaderboards, history: state.history.slice(-200) }, null, 2));
    fs.renameSync(tmp, filePath);
  };

  return {
    mode: filePath ? 'file' : 'memory',
    async getUser(uid) {
      return state.users[uid] ? structuredClone(state.users[uid]) : null;
    },
    async getOrCreateUser(uid, { isGuest = false } = {}) {
      if (!state.users[uid]) {
        state.users[uid] = {
          uid,
          nickname: defaultNickname(uid),
          isGuest: !!isGuest,
          records: emptyRecords(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        persist();
      }
      return structuredClone(state.users[uid]);
    },
    async updateUser(uid, patchOrFn) {
      const existing = await this.getOrCreateUser(uid);
      const patch = typeof patchOrFn === 'function' ? patchOrFn(existing) : patchOrFn;
      const next = {
        ...existing,
        ...patch,
        records: patch.records ? sanitizeRecords(patch.records) : existing.records,
        updatedAt: Date.now(),
      };
      state.users[uid] = next;
      // Propagate nickname updates to leaderboard entries
      if (patch.nickname && patch.nickname !== existing.nickname) {
        for (const board of Object.values(state.leaderboards)) {
          if (board[uid]) board[uid].nickname = patch.nickname;
        }
      }
      persist();
      return structuredClone(next);
    },
    async deleteUser(uid) {
      delete state.users[uid];
      for (const board of Object.values(state.leaderboards)) {
        delete board[uid];
      }
      for (const [sid, s] of Object.entries(state.sessions)) {
        if (s.uid === uid) delete state.sessions[sid];
      }
      persist();
    },
    async createSession(session) {
      state.sessions[session.sessionId] = structuredClone(session);
      // Prune expired sessions (> 2 hours)
      const cutoff = Date.now() - 2 * 60 * 60 * 1000;
      for (const [sid, s] of Object.entries(state.sessions)) {
        if (s.issuedAt < cutoff) delete state.sessions[sid];
      }
      return structuredClone(session);
    },
    async consumeSession(sessionId, uid) {
      const s = state.sessions[sessionId];
      if (!s || s.uid !== uid) return null;
      delete state.sessions[sessionId];
      return structuredClone(s);
    },
    async recordScore({ mode, period, entry }) {
      const key = `${mode}:${period}`;
      state.leaderboards[key] ??= Object.create(null);
      const prev = state.leaderboards[key][entry.uid];
      if (!prev || compareEntries(mode, entry, prev) < 0) {
        state.leaderboards[key][entry.uid] = structuredClone(entry);
        persist();
        return { improved: true, entry: structuredClone(entry) };
      }
      return { improved: false, entry: structuredClone(prev) };
    },
    async getLeaderboard({ mode, period, limit = 50 }) {
      const key = `${mode}:${period}`;
      const board = state.leaderboards[key] ?? {};
      if (mode === 'ranked') {
        return Object.values(board)
          .sort((a, b) => (b.mmr - a.mmr) || (b.wins - a.wins) || ((a.updatedAt ?? 0) - (b.updatedAt ?? 0)))
          .slice(0, limit)
          .map((e, i) => ({ rank: i + 1, ...e }));
      }
      return Object.values(board)
        .sort((a, b) => compareEntries(mode, a, b))
        .slice(0, limit)
        .map((e, i) => ({ rank: i + 1, ...e }));
    },
    async recordRankedStanding({ season, entry }) {
      const key = `ranked:${season}`;
      state.leaderboards[key] ??= Object.create(null);
      state.leaderboards[key][entry.uid] = structuredClone(entry);
      persist();
      return structuredClone(entry);
    },
    async commitRankedMatch({ season, winnerUid, loserUid, winnerBonus = 0, loserBonus = 0, historyItem = null }) {
      const wInit = await this.getOrCreateUser(winnerUid);
      const lInit = await this.getOrCreateUser(loserUid);
      const wRk = seasonRankedOf(wInit, season);
      const lRk = seasonRankedOf(lInit, season);
      const upd = updateElo(wRk.mmr, lRk.mmr, wRk.wins + wRk.losses, lRk.wins + lRk.losses);
      const now = Date.now();
      const savedW = {
        ...wInit,
        records: sanitizeRecords({
          ...wInit.records,
          points: (wInit.records.points || 0) + winnerBonus,
          ranked: { mmr: upd.winner, wins: wRk.wins + 1, losses: wRk.losses, season },
        }),
        updatedAt: now,
      };
      const savedL = {
        ...lInit,
        records: sanitizeRecords({
          ...lInit.records,
          points: (lInit.records.points || 0) + loserBonus,
          ranked: { mmr: upd.loser, wins: lRk.wins, losses: lRk.losses + 1, season },
        }),
        updatedAt: now,
      };
      state.users[winnerUid] = savedW;
      state.users[loserUid] = savedL;
      const eloResult = {
        winnerUid,
        loserUid,
        winnerMmr: savedW.records.ranked.mmr,
        loserMmr: savedL.records.ranked.mmr,
        gain: upd.gain,
        loss: upd.loss,
        winnerTier: tierFor(savedW.records.ranked.mmr).id,
        loserTier: tierFor(savedL.records.ranked.mmr).id,
      };
      const key = `ranked:${season}`;
      state.leaderboards[key] ??= Object.create(null);
      state.leaderboards[key][winnerUid] = {
        uid: savedW.uid, nickname: savedW.nickname, mmr: savedW.records.ranked.mmr,
        tier: eloResult.winnerTier, wins: savedW.records.ranked.wins, losses: savedW.records.ranked.losses, updatedAt: now,
      };
      state.leaderboards[key][loserUid] = {
        uid: savedL.uid, nickname: savedL.nickname, mmr: savedL.records.ranked.mmr,
        tier: eloResult.loserTier, wins: savedL.records.ranked.wins, losses: savedL.records.ranked.losses, updatedAt: now,
      };
      if (historyItem) {
        state.history.push(structuredClone({ ...historyItem, elo: eloResult, endedAt: now }));
        if (state.history.length > 300) state.history.splice(0, state.history.length - 300);
      }
      persist();
      return { savedW: structuredClone(savedW), savedL: structuredClone(savedL), eloResult };
    },
    async recordMatchHistory(item) {
      state.history.push(structuredClone(item));
      if (state.history.length > 300) state.history.splice(0, state.history.length - 300);
      persist();
      return item;
    },
    async getMatchHistory(uid, limit = 10) {
      return state.history
        .filter((h) => h.uids?.includes(uid))
        .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
        .slice(0, limit)
        .map((h) => structuredClone(h));
    },
  };
}

function createFirestoreStore(db, Timestamp) {
  const usersCol = db.collection('users');
  const sessionsCol = db.collection('challenge_sessions');
  const historyCol = db.collection('match_history');
  const boardCol = (mode, period) => db.collection('leaderboards').doc(`${mode}_${period}`).collection('entries');

  return {
    mode: 'firestore',
    async getUser(uid) {
      const snap = await usersCol.doc(uid).get();
      return snap.exists ? snap.data() : null;
    },
    async getOrCreateUser(uid, { isGuest = false } = {}) {
      const ref = usersCol.doc(uid);
      const snap = await ref.get();
      if (snap.exists) return snap.data();
      const doc = {
        uid,
        nickname: defaultNickname(uid),
        isGuest: !!isGuest,
        records: emptyRecords(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      try {
        await ref.create(doc);
        return doc;
      } catch (err) {
        if (err?.code === 6 || /ALREADY_EXISTS/i.test(String(err?.message || ''))) {
          const existing = await ref.get();
          if (existing.exists) return existing.data();
        }
        throw err;
      }
    },
    async updateUser(uid, patchOrFn) {
      const ref = usersCol.doc(uid);
      const { next, nickChanged } = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const existing = snap.exists ? snap.data() : {
          uid,
          nickname: defaultNickname(uid),
          isGuest: false,
          records: emptyRecords(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        const patch = typeof patchOrFn === 'function' ? patchOrFn(existing) : patchOrFn;
        const updated = {
          ...existing,
          ...patch,
          records: patch.records ? sanitizeRecords(patch.records) : existing.records,
          updatedAt: Date.now(),
        };
        tx.set(ref, updated);
        return { next: updated, nickChanged: !!(patch.nickname && patch.nickname !== existing.nickname) };
      });
      if (nickChanged) {
        const periodWeek = weekKey();
        const periodDay = `daily:${utcDayKey()}`;
        const curSeason = seasonKey();
        const refs = [
          boardCol('ranked', curSeason).doc(uid),
          boardCol('bat', 'all').doc(uid),
          boardCol('bat', periodWeek).doc(uid),
          boardCol('bat', periodDay).doc(uid),
          boardCol('pitch', 'all').doc(uid),
          boardCol('pitch', periodWeek).doc(uid),
          boardCol('pitch', periodDay).doc(uid),
        ];
        await Promise.all(refs.map((r) => r.update({ nickname: next.nickname }).catch(() => {})));
      }
      return next;
    },
    async deleteUser(uid) {
      await usersCol.doc(uid).delete();
      const periodWeek = weekKey();
      const periodDay = `daily:${utcDayKey()}`;
      const curSeason = seasonKey();
      await Promise.all([
        boardCol('ranked', curSeason).doc(uid).delete().catch(() => {}),
        boardCol('bat', 'all').doc(uid).delete().catch(() => {}),
        boardCol('bat', periodWeek).doc(uid).delete().catch(() => {}),
        boardCol('bat', periodDay).doc(uid).delete().catch(() => {}),
        boardCol('pitch', 'all').doc(uid).delete().catch(() => {}),
        boardCol('pitch', periodWeek).doc(uid).delete().catch(() => {}),
        boardCol('pitch', periodDay).doc(uid).delete().catch(() => {}),
      ]);
      for (let i = 0; i < 5; i++) {
        const sessSnap = await sessionsCol.where('uid', '==', uid).limit(50).get().catch(() => null);
        if (!sessSnap || sessSnap.empty) break;
        await Promise.all(sessSnap.docs.map((d) => d.ref.delete().catch(() => {})));
        if (sessSnap.size < 50) break;
      }
    },
    async createSession(session) {
      const expMs = Date.now() + SESSION_TTL_MS;
      const expiresAt = Timestamp ? Timestamp.fromMillis(expMs) : expMs;
      await sessionsCol.doc(session.sessionId).set({ ...session, expiresAt });
      return session;
    },
    async consumeSession(sessionId, uid) {
      const ref = sessionsCol.doc(sessionId);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return null;
        const data = snap.data();
        if (data.uid !== uid) return null;
        tx.delete(ref);
        return data;
      });
    },
    async recordScore({ mode, period, entry }) {
      const ref = boardCol(mode, period).doc(entry.uid);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const prev = snap.exists ? snap.data() : null;
        if (!prev || compareEntries(mode, entry, prev) < 0) {
          tx.set(ref, entry);
          return { improved: true, entry };
        }
        return { improved: false, entry: prev };
      });
    },
    async getLeaderboard({ mode, period, limit = 50 }) {
      if (mode === 'ranked') {
        const snap = await boardCol('ranked', period).orderBy('mmr', 'desc').limit(limit).get();
        return snap.docs.map((d, i) => ({ rank: i + 1, ...d.data() }));
      }
      try {
        const col = boardCol(mode, period);
        const q = mode === 'pitch'
          ? col.orderBy('score', 'desc').orderBy('pitches', 'asc').orderBy('achievedAt', 'asc').limit(limit)
          : col.orderBy('score', 'desc').orderBy('achievedAt', 'asc').limit(limit);
        const snap = await q.get();
        return snap.docs.map((d, i) => ({ rank: i + 1, ...d.data() }));
      } catch (err) {
        if (err?.code === 9) {
          const snap = await boardCol(mode, period).orderBy('score', 'desc').limit(limit * 2).get();
          const rows = snap.docs.map((d) => d.data());
          return rows
            .sort((a, b) => compareEntries(mode, a, b))
            .slice(0, limit)
            .map((e, i) => ({ rank: i + 1, ...e }));
        }
        throw err;
      }
    },
    async recordRankedStanding({ season, entry }) {
      await boardCol('ranked', season).doc(entry.uid).set(entry);
      return entry;
    },
    async commitRankedMatch({ season, winnerUid, loserUid, winnerBonus = 0, loserBonus = 0, historyItem = null }) {
      const wRef = usersCol.doc(winnerUid);
      const lRef = usersCol.doc(loserUid);
      const wBoardRef = boardCol('ranked', season).doc(winnerUid);
      const lBoardRef = boardCol('ranked', season).doc(loserUid);
      return db.runTransaction(async (tx) => {
        const [wSnap, lSnap] = await Promise.all([tx.get(wRef), tx.get(lRef)]);
        const now = Date.now();
        const mkDoc = (uid) => ({
          uid, nickname: defaultNickname(uid), isGuest: false,
          records: emptyRecords(), createdAt: now, updatedAt: now,
        });
        const wInit = wSnap.exists ? wSnap.data() : mkDoc(winnerUid);
        const lInit = lSnap.exists ? lSnap.data() : mkDoc(loserUid);
        const wRk = seasonRankedOf(wInit, season);
        const lRk = seasonRankedOf(lInit, season);
        const upd = updateElo(wRk.mmr, lRk.mmr, wRk.wins + wRk.losses, lRk.wins + lRk.losses);
        const savedW = {
          ...wInit,
          records: sanitizeRecords({
            ...wInit.records,
            points: (wInit.records?.points || 0) + winnerBonus,
            ranked: { mmr: upd.winner, wins: wRk.wins + 1, losses: wRk.losses, season },
          }),
          updatedAt: now,
        };
        const savedL = {
          ...lInit,
          records: sanitizeRecords({
            ...lInit.records,
            points: (lInit.records?.points || 0) + loserBonus,
            ranked: { mmr: upd.loser, wins: lRk.wins, losses: lRk.losses + 1, season },
          }),
          updatedAt: now,
        };
        const eloResult = {
          winnerUid,
          loserUid,
          winnerMmr: savedW.records.ranked.mmr,
          loserMmr: savedL.records.ranked.mmr,
          gain: upd.gain,
          loss: upd.loss,
          winnerTier: tierFor(savedW.records.ranked.mmr).id,
          loserTier: tierFor(savedL.records.ranked.mmr).id,
        };
        tx.set(wRef, savedW);
        tx.set(lRef, savedL);
        tx.set(wBoardRef, {
          uid: savedW.uid, nickname: savedW.nickname, mmr: savedW.records.ranked.mmr,
          tier: eloResult.winnerTier, wins: savedW.records.ranked.wins, losses: savedW.records.ranked.losses, updatedAt: now,
        });
        tx.set(lBoardRef, {
          uid: savedL.uid, nickname: savedL.nickname, mmr: savedL.records.ranked.mmr,
          tier: eloResult.loserTier, wins: savedL.records.ranked.wins, losses: savedL.records.ranked.losses, updatedAt: now,
        });
        if (historyItem?.matchId) {
          tx.set(historyCol.doc(historyItem.matchId), { ...historyItem, elo: eloResult, endedAt: now });
        }
        return { savedW, savedL, eloResult };
      });
    },
    async recordMatchHistory(item) {
      await historyCol.doc(item.matchId).set(item);
      return item;
    },
    async getMatchHistory(uid, limit = 10) {
      try {
        const snap = await historyCol
          .where('uids', 'array-contains', uid)
          .orderBy('endedAt', 'desc')
          .limit(limit)
          .get();
        return snap.docs.map((d) => d.data());
      } catch (err) {
        if (err?.code === 9) {
          // Fallback only while composite index is building (FAILED_PRECONDITION)
          const snap = await historyCol.where('uids', 'array-contains', uid).limit(limit * 3).get();
          return snap.docs
            .map((d) => d.data())
            .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
            .slice(0, limit);
        }
        throw err;
      }
    },
  };
}
