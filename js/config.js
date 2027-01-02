// Runtime configuration for Last Licks online features (offline-safe by default).
// Override via window.LAST_LICKS_CONFIG or ?api=http://localhost:8080
const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const injected = typeof window !== 'undefined' && window.LAST_LICKS_CONFIG ? window.LAST_LICKS_CONFIG : {};
const PROD_HOST = typeof location !== 'undefined' && (location.hostname === 'last-licks-kr-26.web.app' || location.hostname === 'last-licks-kr-26.firebaseapp.com');

function safeQueryOverride(name) {
  if (PROD_HOST) return null;
  const raw = params.get(name);
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') {
      return raw.replace(/\/$/, '');
    }
  } catch {}
  return null;
}

function inferApiBase() {
  const override = safeQueryOverride('api');
  if (override) return override;
  if (injected.apiBase !== undefined) return injected.apiBase === null ? null : String(injected.apiBase).replace(/\/$/, '');
  if (typeof location === 'undefined') return null;
  // Same-origin when hosted on Firebase Hosting (*.web.app / *.firebaseapp.com) where /api/** rewrites to Cloud Run.
  if (location.hostname.endsWith('.web.app') || location.hostname.endsWith('.firebaseapp.com')) {
    return '';
  }
  // Same-origin when opened via the local Node dev server on :8080.
  if ((location.hostname === 'localhost' || location.hostname === '127.0.0.1') && location.port === '8080') {
    return '';
  }
  // Offline by default on static/local servers unless ?api=http://localhost:8080 or window.LAST_LICKS_CONFIG is set.
  return null;
}

export const CONFIG = {
  apiBase: inferApiBase(),
  wsBase: (safeQueryOverride('ws') || injected.wsBase || (PROD_HOST ? 'wss://last-licks-server-990178196397.asia-northeast3.run.app' : '')).replace(/\/$/, '') || null,
  // Loaded dynamically from Firebase Hosting's reserved /__/firebase/init.json in production (no hardcoded API key in git).
  firebase: injected.firebase ?? null,
  firebaseInitUrl: injected.firebaseInitUrl || (PROD_HOST ? '/__/firebase/init.json' : null),
};
