import { q, one, json, isEmail, siteUrl } from '../../lib/core.mjs';
import { hashPassword, checkPassword, adminFromRequest } from '../../lib/auth.mjs';
import { sendEmail } from '../../lib/email.mjs';

async function newSession(adminId) {
  await q(`DELETE FROM admin_sessions WHERE expires_at < now()`);
  const s = await one(`INSERT INTO admin_sessions (admin_id, expires_at) VALUES ($1, now() + interval '30 days') RETURNING token`, [adminId]);
  return s.token;
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const b = await req.json();
  const email = String(b.email || '').trim().toLowerCase();

  switch (b.action) {
    case 'status': {
      const n = await one(`SELECT count(*)::int AS n FROM admin_users`);
      const me = await adminFromRequest(req);
      return json({ hasAdmin: n.n > 0, signedIn: !!me, email: me });
    }
    case 'setup': {
      // Only allowed once, before any admin exists
      const n = await one(`SELECT count(*)::int AS n FROM admin_users`);
      if (n.n > 0) return json({ error: 'An admin account already exists. Please sign in.' }, 400);
      if (!isEmail(email) || String(b.password || '').length < 8) return json({ error: 'Enter an email and a password of at least 8 characters.' }, 400);
      const u = await one(`INSERT INTO admin_users (email, password_hash) VALUES ($1, $2) RETURNING id`, [email, hashPassword(b.password)]);
      return json({ token: await newSession(u.id) });
    }
    case 'login': {
      const u = await one(`SELECT * FROM admin_users WHERE email = $1`, [email]);
      if (!u || !checkPassword(String(b.password || ''), u.password_hash)) return json({ error: 'Email or password is incorrect.' }, 401);
      return json({ token: await newSession(u.id) });
    }
    case 'logout': {
      const t = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
      if (/^[0-9a-f-]{36}$/i.test(t)) await q(`DELETE FROM admin_sessions WHERE token = $1`, [t]);
      return json({ ok: true });
    }
    case 'forgot': {
      const u = await one(`UPDATE admin_users SET reset_token = gen_random_uuid(), reset_expires = now() + interval '1 hour' WHERE email = $1 RETURNING reset_token`, [email]);
      if (u) {
        try {
          await sendEmail({
            to: email, subject: 'Reset your SDWC admin password',
            html: `<p>Click below to set a new password for the SDWC admin. This link works for 1 hour.</p><p><a href="${siteUrl()}/admin/?reset=${u.reset_token}">Set a new password</a></p><p>If you didn't ask for this, you can ignore this email.</p>`,
          });
        } catch (e) { return json({ error: 'Email isn\u2019t set up yet, so a reset link can\u2019t be sent.' }, 400); }
      }
      return json({ ok: true });
    }
    case 'reset': {
      if (String(b.password || '').length < 8) return json({ error: 'Use at least 8 characters.' }, 400);
      if (!/^[0-9a-f-]{36}$/i.test(String(b.token || ''))) return json({ error: 'This link is invalid or expired.' }, 400);
      const u = await one(
        `UPDATE admin_users SET password_hash = $1, reset_token = NULL, reset_expires = NULL
         WHERE reset_token = $2 AND reset_expires > now() RETURNING id`, [hashPassword(b.password), b.token]);
      if (!u) return json({ error: 'This link is invalid or expired.' }, 400);
      await q(`DELETE FROM admin_sessions WHERE admin_id = $1`, [u.id]);
      return json({ token: await newSession(u.id) });
    }
    case 'changePassword': {
      const me = await adminFromRequest(req);
      if (!me) return json({ error: 'Not signed in' }, 401);
      if (String(b.password || '').length < 8) return json({ error: 'Use at least 8 characters.' }, 400);
      await q(`UPDATE admin_users SET password_hash = $1 WHERE email = $2`, [hashPassword(b.password), me]);
      return json({ ok: true });
    }
    default:
      return json({ error: 'Unknown action' }, 400);
  }
};
