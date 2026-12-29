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
const AUTH_MODE = process.env.AUTH_MODE || (process.env.FIREBASE_PROJECT_ID ? 'firebase' : 'dev');
const STORAGE_MODE = process.env.STORAGE_MODE || (process.env.FIREBASE_PROJECT_ID ? 'firestore' : 'file');
const DATA_FILE = process.env.DATA_FILE || path.resolve(__dirname, '../.data/dev-store.json');
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const SERVE_STATIC = process.env.SERVE_STATIC ? process.env.SERVE_STATIC === '1' : AUTH_MODE === 'dev';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

const auth = await createAuth({ mode: AUTH_MODE });
const store = await createStore({ mode: STORAGE_MODE, filePath: DATA_FILE });
const apiHandler = createApp({ auth, store, corsOrigin: CORS_ORIGIN });

function serveStatic(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  let rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const full = path.resolve(ROOT, '.' + rel);
  if (!full.startsWith(ROOT) || rel.startsWith('/server') || rel.startsWith('/.')) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
}

const server = http.createServer((req, res) => {
  if (SERVE_STATIC && req.method === 'GET' && !(req.url || '').startsWith('/api/')) {
    return serveStatic(req, res);
  }
  return apiHandler(req, res);
});

attachPvpWs(server, { auth, store });

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[last-licks-server] listening on http://0.0.0.0:${PORT} (auth=${auth.mode}, storage=${store.mode}, static=${SERVE_STATIC}, ws=/ws)`);
});
