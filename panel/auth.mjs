// Session cookie for the panel. The password is the only credential: no users table, no reset flow.
// The cookie is a signed expiry, not a session store, so a restart keeps sessions valid.
import { createHmac, timingSafeEqual } from 'node:crypto';

const TTL_S = 8 * 3600;
const NAME = 'siteops_session';

const sign = (value, password) =>
  createHmac('sha256', process.env.PANEL_SESSION_SECRET || password).update(`v1:${value}`).digest('base64url');

export function makeSession(password) {
  const expires = Math.floor(Date.now() / 1000) + TTL_S;
  return `${expires}.${sign(expires, password)}`;
}

export function checkSession(token, password) {
  const [expires, signature] = String(token ?? '').split('.');
  const at = Number(expires);
  if (!signature || !Number.isInteger(at) || at < Date.now() / 1000) return false;
  const expected = Buffer.from(sign(expires, password));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function checkPassword(given, password) {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(password);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const sessionCookie = (token, { secure = false } = {}) =>
  `${NAME}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${TTL_S}${secure ? '; Secure' : ''}`;

export const clearSessionCookie = () => `${NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;

export function sessionFrom(req) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === NAME) return rest.join('=');
  }
  return '';
}
