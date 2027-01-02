// Cloud Run / local Node.js server entrypoint.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { createStore } from './store.js';
import { attachPvpWs } from './ws.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const PORT = Number(process.env.PORT) || 8080;
const IS_PROD = process.env.NODE_ENV === 'production';
const AUTH_MODE = process.env.AUTH_MODE || (IS_PROD || process.env.FIREBASE_PROJECT_ID ? 'firebase' : 'dev');
const STORAGE_MODE = process.env.STORAGE_MODE || (IS_PROD || process.env.FIREBASE_PROJECT_ID ? 'firestore' : 'file');
const DATA_FILE = process.env.DATA_FILE || path.resolve(__dirname, '../.data/dev-store.json');
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const SERVE_STATIC = process.env.SERVE_STATIC ? process.env.SERVE_STATIC === '1' : (!IS_PROD && AUTH_MODE === 'dev');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

let pvpRef = null;
const auth = await createAuth({ mode: AUTH_MODE });
const store = await createStore({ mode: STORAGE_MODE, filePath: DATA_FILE });
const apiHandler = createApp({
  auth,
  store,
  corsOrigin: CORS_ORIGIN,
  onUserDeleted: (uid) => pvpRef?.purgeUser?.(uid),
  issueWsTicket: (identity) => pvpRef?.issueWsTicket?.(identity),
});

const ROOT_PREFIX = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;
const ALLOWED_FILES = new Set(['index.html', 'privacy.html', 'style.css', 'manifest.webmanifest', 'sw.js']);
const ALLOWED_DIRS = new Set(['js', 'fonts', 'media']);

function serveStatic(req, res) {
  let rel;
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  const full = path.resolve(ROOT, '.' + rel);
  if (!full.startsWith(ROOT_PREFIX)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  const relFromRoot = path.relative(ROOT, full);
  const parts = relFromRoot.split(path.sep);
  const top = (parts[0] || '').toLowerCase();
  const allowed = parts.length === 1 ? ALLOWED_FILES.has(top) : ALLOWED_DIRS.has(top);
  if (!allowed || parts.some((p) => p.startsWith('.'))) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(full);
  stream.on('error', () => { if (!res.headersSent) res.writeHead(500); res.end(); });
  stream.pipe(res);
}

const server = http.createServer((req, res) => {
  if (SERVE_STATIC && (req.method === 'GET' || req.method === 'HEAD') && !(req.url || '').startsWith('/api/')) {
    return serveStatic(req, res);
  }
  return apiHandler(req, res);
});

pvpRef = attachPvpWs(server, { auth, store, onMatchFinalized: () => apiHandler.invalidateCache?.() });

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[last-licks-server] listening on http://0.0.0.0:${PORT} (auth=${auth.mode}, storage=${store.mode}, static=${SERVE_STATIC}, ws=/ws)`);
});

function shutdown(signal) {
  console.log(`[last-licks-server] received ${signal}, shutting down...`);
  try { pvpRef?.close?.(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref?.();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
