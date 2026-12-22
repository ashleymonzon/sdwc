import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { one } from './core.mjs';

export function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pw, salt, 64).toString('hex')}`;
}
export function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex'), b = scryptSync(pw, salt, 64);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Returns the admin's email if the request carries a valid session token
export async function adminFromRequest(req) {
  const t = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (!/^[0-9a-f-]{36}$/i.test(t)) return null;
  const row = await one(
    `SELECT u.email FROM admin_sessions s JOIN admin_users u ON u.id = s.admin_id WHERE s.token = $1 AND s.expires_at > now()`, [t]);
  return row?.email || null;
}
