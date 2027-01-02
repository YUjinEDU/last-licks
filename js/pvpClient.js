// Client WebSocket manager for Realtime 1v1 PvP (friendly rooms & ranked matchmaking).
import { CONFIG } from './config.js';
import * as net from './net.js';

let ws = null;
let connectPromise = null;
let connectSeq = 0;
let pingTimer = null;
const handlers = new Set();

function resolveWsUrl({ ticket = null, token = null } = {}) {
  let base = CONFIG.wsBase || CONFIG.apiBase;
  if (base === null || base === undefined) return null;
  if (base === '') {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    base = `${proto}//${location.host}`;
  } else {
    base = String(base).replace(/\/$/, '').replace(/^http/, 'ws');
  }
  if (ticket) return `${base}/ws?ticket=${encodeURIComponent(ticket)}`;
  return `${base}/ws?token=${encodeURIComponent(token)}`;
}

function stopPing() {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
}

function startPing(sock) {
  stopPing();
  pingTimer = setInterval(() => {
    if (ws === sock && sock.readyState === WebSocket.OPEN) {
      try { sock.send(JSON.stringify({ type: 'ping' })); } catch {}
    } else {
      stopPing();
    }
  }, 20000);
}

export function onPvpMessage(fn) {
  handlers.add(fn);
  return () => handlers.delete(fn);
}

export function isConnected() {
  return !!(ws && ws.readyState === WebSocket.OPEN);
}

function emit(msg) {
  for (const fn of handlers) {
    try { fn(msg); } catch (e) { console.error('[pvpClient handler]', e); }
  }
}

export function connectPvp({ forceRefresh = false } = {}) {
  if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve(ws);
  if (connectPromise) return connectPromise;

  const mySeq = ++connectSeq;
  const p = (async () => {
    const token = (await net.refreshToken(forceRefresh)) || net.getToken();
    if (connectSeq !== mySeq) throw new Error('ws_aborted');
    if (!token) throw new Error('login_required');

    // Prefer short-lived opaque ticket so bearer tokens never appear in WS URLs / logs
    const ticket = await net.requestWsTicket().catch(() => null);
    if (connectSeq !== mySeq) throw new Error('ws_aborted');

    const url = resolveWsUrl({ ticket, token });
    if (!url) throw new Error('offline');

    return new Promise((resolve, reject) => {
      if (connectSeq !== mySeq) return reject(new Error('ws_aborted'));
      const sock = new WebSocket(url);
      sock._intentional = false;
      ws = sock;
      let settled = false;
      let emittedClose = false;
      const notifyClose = (code) => {
        if (emittedClose) return;
        emittedClose = true;
        emit({ type: 'ws_closed', intentional: !!sock._intentional, code: code ?? 0 });
      };
      const connectTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          if (ws === sock) { ws = null; stopPing(); }
          try { sock.close(); } catch {}
          reject(new Error('ws_timeout'));
          notifyClose(0);
        }
      }, 8000);

      sock.onopen = () => {
        clearTimeout(connectTimer);
        if (ws !== sock || connectSeq !== mySeq) { sock._intentional = true; try { sock.close(); } catch {} return; }
        settled = true;
        startPing(sock);
        resolve(sock);
      };
      sock.onerror = () => {
        if (!settled) {
          clearTimeout(connectTimer);
          settled = true;
          const wasCurrent = ws === sock;
          if (wasCurrent) { ws = null; stopPing(); }
          reject(new Error('ws_connect_failed'));
          if (wasCurrent) notifyClose(0);
        }
      };
      sock.onmessage = (ev) => {
        if (ws !== sock) return;
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === 'pong') return;
        emit(msg);
      };
      sock.onclose = (ev) => {
        clearTimeout(connectTimer);
        const isCurrent = ws === sock;
        if (isCurrent) {
          ws = null;
          stopPing();
        }
        if (!settled) {
          settled = true;
          reject(new Error('ws_closed'));
        }
        // Only notify when this was the active socket (never let a replaced socket clobber a newer one)
        if (isCurrent) notifyClose(ev?.code ?? 0);
      };
    });
  })().finally(() => {
    if (connectPromise === p) connectPromise = null;
  });

  connectPromise = p;
  return p;
}

export function sendPvp(msg) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(JSON.stringify(msg));
    return true;
  } catch {
    return false;
  }
}

export function closePvp() {
  connectSeq++;
  stopPing();
  connectPromise = null;
  if (ws) {
    const sock = ws;
    sock._intentional = true;
    ws = null;
    try { sock.close(); } catch {}
  }
}
