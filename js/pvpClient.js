// Client WebSocket manager for Realtime 1v1 PvP (friendly rooms & ranked matchmaking).
import { CONFIG } from './config.js';
import * as net from './net.js';

let ws = null;
const handlers = new Set();

function resolveWsUrl(token) {
  let base = CONFIG.wsBase || CONFIG.apiBase;
  if (base === null || base === undefined) return null;
  if (base === '') {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    base = `${proto}//${location.host}`;
  } else {
    base = base.replace(/^http/, 'ws');
  }
  return `${base}/ws?token=${encodeURIComponent(token)}`;
}

export function onPvpMessage(fn) {
  handlers.add(fn);
  return () => handlers.delete(fn);
}

export function isConnected() {
  return !!(ws && ws.readyState === WebSocket.OPEN);
}

export function connectPvp() {
  const token = net.getToken();
  if (!token) return Promise.reject(new Error('login_required'));
  if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve(ws);

  const url = resolveWsUrl(token);
  if (!url) return Promise.reject(new Error('offline'));

  return new Promise((resolve, reject) => {
    const sock = new WebSocket(url);
    ws = sock;
    let settled = false;

    sock.onopen = () => {
      settled = true;
      resolve(sock);
    };
    sock.onerror = () => {
      if (!settled) {
        settled = true;
        reject(new Error('ws_connect_failed'));
      }
    };
    sock.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      for (const fn of handlers) fn(msg);
    };
    sock.onclose = () => {
      if (ws === sock) ws = null;
      for (const fn of handlers) fn({ type: 'ws_closed' });
    };
  });
}

export function sendPvp(msg) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(msg));
  return true;
}

export function closePvp() {
  if (ws) {
    try { ws.close(); } catch {}
    ws = null;
  }
}
