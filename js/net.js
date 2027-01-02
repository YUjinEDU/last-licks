// Client network & auth manager (supports Firebase Auth Web SDK + local dev auth + offline fallback).
import { CONFIG } from './config.js';

const TOKEN_KEY = 'licks-auth-token';
const USER_KEY = 'licks-auth-user';

let state = {
  online: false,
  authMode: 'offline',
  token: null,
  user: null,
  fbAuth: null,
  fbGoogleProvider: null,
  lastMeUid: null,
  lastMeAt: 0,
};

const listeners = new Set();
const notify = () => { for (const fn of listeners) fn(getState()); };

export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getToken = () => state.token;
export async function refreshToken(forceRefresh = false) {
  try {
    const nativeAuth = globalThis.Capacitor?.isNativePlatform?.() && globalThis.Capacitor?.Plugins?.FirebaseAuthentication;
    if (state.authMode === 'firebase' && nativeAuth) {
      const { token } = await nativeAuth.getIdToken({ forceRefresh });
      if (token) { state.token = token; try { localStorage.setItem(TOKEN_KEY, token); } catch {} }
      return state.token;
    }
    if (state.authMode === 'firebase' && state.fbAuth?.auth?.currentUser) {
      const token = await state.fbAuth.auth.currentUser.getIdToken(forceRefresh);
      if (token) { state.token = token; try { localStorage.setItem(TOKEN_KEY, token); } catch {} }
    }
  } catch {}
  return state.token;
}
export const getState = () => ({
  online: state.online,
  authMode: state.authMode,
  signedIn: !!(state.token && state.user && !state.user.isGuest),
  user: state.user,
});

function saveSession(token, user) {
  state.token = token;
  state.user = user;
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user)); else localStorage.removeItem(USER_KEY);
  } catch {}
  notify();
}

async function api(path, { method = 'GET', body, timeoutMs = 4500, _retried = false } = {}) {
  if (CONFIG.apiBase === null) throw new Error('offline');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {};
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${CONFIG.apiBase}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !_retried && state.token && state.authMode === 'firebase') {
      const prevTok = state.token;
      const freshTok = await refreshToken(true);
      if (freshTok && freshTok !== prevTok) {
        return api(path, { method, body, timeoutMs, _retried: true });
      }
    }
    if (!res.ok) throw Object.assign(new Error(data.error || `http_${res.status}`), { status: res.status, data });
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function initFirebase() {
  if (state.fbAuth) return;
  // On Capacitor native Android/iOS with native FirebaseAuth plugin, do not run Web SDK onIdTokenChanged (which fires null and wipes native tokens)
  const nativeAuth = globalThis.Capacitor?.isNativePlatform?.() && globalThis.Capacitor?.Plugins?.FirebaseAuthentication;
  if (nativeAuth) return;
  let fbCfg = CONFIG.firebase;
  if (!fbCfg && CONFIG.firebaseInitUrl) {
    try {
      const r = await fetch(CONFIG.firebaseInitUrl);
      if (r.ok) fbCfg = await r.json();
    } catch {}
  }
  if (!fbCfg) return;
  try {
    const [{ initializeApp }, { getAuth, GoogleAuthProvider, onIdTokenChanged, signInWithPopup, signOut }] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js'),
    ]);
    const app = initializeApp(fbCfg);
    const auth = getAuth(app);
    state.fbAuth = { auth, signInWithPopup, signOut };
    state.fbGoogleProvider = new GoogleAuthProvider();
    let tokenSeq = 0;
    onIdTokenChanged(auth, async (fbUser) => {
      const mySeq = ++tokenSeq;
      if (!fbUser) { saveSession(null, null); return; }
      let token;
      try {
        token = await fbUser.getIdToken();
      } catch {
        return;
      }
      if (mySeq !== tokenSeq) return;
      state.token = token;
      try {
        if (state.lastMeUid === fbUser.uid && Date.now() - state.lastMeAt < 5000 && state.user?.records) {
          saveSession(token, state.user);
          return;
        }
        const { user } = await api('/api/me');
        state.lastMeUid = user?.uid ?? fbUser.uid;
        state.lastMeAt = Date.now();
        if (mySeq === tokenSeq) saveSession(token, user);
      } catch {
        if (mySeq !== tokenSeq) return;
        // Preserve existing cached user (including records) if /api/me transiently fails
        if (state.user?.uid === fbUser.uid) {
          saveSession(token, state.user);
        } else {
          saveSession(token, { uid: fbUser.uid, nickname: fbUser.displayName || 'Player', isGuest: fbUser.isAnonymous });
        }
      }
    });
  } catch {
    // Firebase SDK unavailable offline; stay graceful.
  }
}

/** Probe server availability without blocking game startup. */
export async function initNet() {
  try {
    const savedToken = localStorage.getItem(TOKEN_KEY);
    const savedUser = JSON.parse(localStorage.getItem(USER_KEY) || 'null');
    if (savedToken && savedUser) { state.token = savedToken; state.user = savedUser; }
  } catch {}

  if (CONFIG.apiBase === null) {
    state.online = false;
    state.authMode = 'offline';
    notify();
    return getState();
  }

  try {
    const health = await api('/api/health', { timeoutMs: 2500 });
    state.online = !!health.ok;
    state.authMode = health.authMode || 'dev';
    if (state.authMode === 'firebase') {
      await initFirebase();
      if (state.token) await refreshToken(false);
    }
    if (state.token) {
      try {
        const { user } = await api('/api/me');
        state.lastMeUid = user?.uid ?? null;
        state.lastMeAt = Date.now();
        saveSession(state.token, user);
      } catch (e) {
        if (e.status === 401) saveSession(null, null);
      }
    }
  } catch {
    state.online = false;
  }
  notify();
  return getState();
}

export async function requestWsTicket() {
  if (!state.online || !state.token) return null;
  try {
    const res = await api('/api/ws-ticket', { method: 'POST', timeoutMs: 3500 });
    return res?.ticket || null;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export async function refreshMe() {
  if (!state.online || !state.token) return null;
  try {
    const { user } = await api('/api/me');
    if (user) saveSession(state.token, user);
    return user;
  } catch (e) {
    if (e.status === 401) saveSession(null, null);
    return null;
  }
}

export async function signIn({ nickname } = {}) {
  if (!state.online) throw new Error('offline');
  const isNative = !!globalThis.Capacitor?.isNativePlatform?.();
  // Native Capacitor Android Google Sign-In bridge (avoids WebView disallowed_useragent popup block)
  const nativeAuth = isNative && globalThis.Capacitor?.Plugins?.FirebaseAuthentication;
  if (state.authMode === 'firebase' && isNative && !nativeAuth) {
    throw new Error('native_auth_missing');
  }
  if (state.authMode === 'firebase' && nativeAuth) {
    await nativeAuth.signInWithGoogle();
    const { token } = await nativeAuth.getIdToken();
    state.token = token;
    const { user } = await api('/api/me');
    saveSession(token, user);
    return user;
  }
  if (state.authMode === 'firebase' && state.fbAuth) {
    const cred = await state.fbAuth.signInWithPopup(state.fbAuth.auth, state.fbGoogleProvider);
    const token = await cred.user.getIdToken();
    state.token = token;
    const { user } = await api('/api/me');
    saveSession(token, user);
    return user;
  }
  // Dev / local server sign-in
  const { token, user } = await api('/api/auth/dev-login', {
    method: 'POST',
    body: { nickname: nickname || undefined, isGuest: false },
  });
  saveSession(token, user);
  return user;
}

export async function signOut() {
  const nativeAuth = globalThis.Capacitor?.isNativePlatform?.() && globalThis.Capacitor?.Plugins?.FirebaseAuthentication;
  if (nativeAuth) await nativeAuth.signOut().catch(() => {});
  if (state.fbAuth) await state.fbAuth.signOut(state.fbAuth.auth).catch(() => {});
  saveSession(null, null);
}

export async function updateNickname(nickname) {
  const { user } = await api('/api/me', { method: 'PATCH', body: { nickname } });
  saveSession(state.token, user);
  return user;
}

export async function deleteAccount() {
  await api('/api/me', { method: 'DELETE' });
  await signOut();
}

export async function syncRecords(records) {
  if (!state.online || !state.token) return null;
  const { user } = await api('/api/records/sync', { method: 'POST', body: { records } });
  saveSession(state.token, user);
  return user.records;
}

export async function startChallenge(mode, { daily = false } = {}) {
  if (!state.online || !state.token) return null;
  return api('/api/challenge/start', { method: 'POST', body: { mode, daily } });
}

export async function submitChallenge(sessionId, inputs) {
  if (!state.online || !state.token) return null;
  const res = await api('/api/challenge/submit', { method: 'POST', body: { sessionId, inputs } });
  if (res.user) saveSession(state.token, res.user);
  return res;
}

export async function getLeaderboard(mode, period = 'week') {
  return api(`/api/leaderboard?mode=${encodeURIComponent(mode)}&period=${encodeURIComponent(period)}&limit=50`);
}

export async function getMatchHistory(limit = 10) {
  if (!state.online || !state.token) return { items: [] };
  return api(`/api/history?limit=${limit}`);
}

export async function getProfile(uid) {
  if (!state.online || !uid) return null;
  const res = await api(`/api/profile/${encodeURIComponent(uid)}`);
  return res?.profile ?? null;
}
