// Nickname validation & basic profanity filtering.
const BLOCKED = [
  'admin', 'moderator', 'system', '운영자', '관리자',
  '시발', '씨발', '병신', '개새끼', '좆', 'fuck', 'shit', 'bitch',
];

export function validateNickname(raw) {
  if (typeof raw !== 'string') return { ok: false, reason: 'invalid_nickname' };
  const cleaned = raw
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (cleaned.length < 2 || cleaned.length > 16) {
    return { ok: false, reason: 'nickname_length' };
  }
  const lower = cleaned.toLowerCase();
  const compact = lower.replace(/\s+/g, '');
  if (BLOCKED.some((w) => lower.includes(w) || compact.includes(w))) {
    return { ok: false, reason: 'nickname_blocked' };
  }
  return { ok: true, nickname: cleaned };
}

export function defaultNickname(uid) {
  const tail = String(uid ?? '0000').replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || '0001';
  return `Player-${tail}`;
}
