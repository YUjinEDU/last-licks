// Authentication adapter: Firebase Admin ID token verifier (production) + HMAC dev tokens (local/test).
import crypto from 'node:crypto';

function b64urlEncode(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

function b64urlDecode(str) {
  return JSON.parse(Buffer.from(str, 'base64url').toString('utf8'));
}

const DEV_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export async function createAuth({ mode = 'dev', secret = process.env.DEV_AUTH_SECRET || '' } = {}) {
  if (mode === 'dev' && process.env.NODE_ENV === 'production' && !secret) {
    throw new Error('DEV_AUTH_SECRET must be set when AUTH_MODE=dev in production');
  }
  const devSecret = secret || 'last-licks-dev-secret';
  if (mode === 'firebase') {
    const { initializeApp, getApps, applicationDefault } = await import('firebase-admin/app');
    const { getAuth } = await import('firebase-admin/auth');
    if (!getApps().length) {
      initializeApp({
        credential: applicationDefault(),
        projectId: process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT,
      });
    }
    const adminAuth = getAuth();
    return {
      mode: 'firebase',
      async verifyToken(token, { checkRevoked = false } = {}) {
        if (!token) return null;
        try {
          const decoded = await adminAuth.verifyIdToken(token, checkRevoked);
          const provider = decoded.firebase?.sign_in_provider || 'unknown';
          return {
            uid: decoded.uid,
            isGuest: provider === 'anonymous',
            provider,
          };
        } catch {
          return null;
        }
      },
    };
  }

  // Dev / local / test mode using HMAC-SHA256 signed tokens.
  const sign = (payloadB64) => crypto.createHmac('sha256', devSecret).update(payloadB64).digest('base64url');

  return {
    mode: 'dev',
    issueDevToken({ uid, isGuest = false }) {
      const payload = { uid, isGuest: !!isGuest, iat: Date.now() };
      const body = b64urlEncode(payload);
      return `dev.${body}.${sign(body)}`;
    },
    async verifyToken(token) {
      if (!token || typeof token !== 'string') return null;
      const parts = token.split('.');
      if (parts.length !== 3 || parts[0] !== 'dev') return null;
      const [, body, sig] = parts;
      const expected = sign(body);
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      try {
        const payload = b64urlDecode(body);
        if (!payload?.uid) return null;
        if (!Number.isFinite(payload.iat) || Date.now() - payload.iat > DEV_TOKEN_TTL_MS || payload.iat > Date.now() + 60_000) return null;
        return {
          uid: String(payload.uid),
          isGuest: !!payload.isGuest,
          provider: payload.isGuest ? 'anonymous' : 'google.com',
        };
      } catch {
        return null;
      }
    },
  };
}
