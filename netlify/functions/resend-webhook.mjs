// Resend → opens, clicks, deliveries, bounces for announcement emails.
// Verified with the signing secret saved in Admin → Settings (Svix format).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { q } from '../../lib/core.mjs';
import { getSetting } from '../../lib/settings.mjs';

function verify(secret, id, ts, body, header) {
  if (!secret || !id || !ts || !header) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 60 * 10) return false; // 10 min window
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest();
  return header.split(' ').some((part) => {
    const [ver, sig] = part.split(',');
    if (ver !== 'v1' || !sig) return false;
    const got = Buffer.from(sig, 'base64');
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

export default async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const body = await req.text();
  const secret = await getSetting('resend_webhook_secret');
  if (!verify(secret, req.headers.get('svix-id'), req.headers.get('svix-timestamp'), body, req.headers.get('svix-signature'))) {
    return new Response('Invalid signature', { status: 401 });
  }
  let evt; try { evt = JSON.parse(body); } catch { return new Response('Bad JSON', { status: 400 }); }
  const id = evt?.data?.email_id;
  const at = evt?.created_at || new Date().toISOString();
  if (!id) return new Response('ok');
  switch (evt.type) {
    case 'email.delivered':
      await q(`UPDATE announcement_recipients SET delivered_at = coalesce(delivered_at, $2) WHERE resend_id = $1`, [id, at]); break;
    case 'email.opened':
      await q(`UPDATE announcement_recipients SET opened_at = coalesce(opened_at, $2), open_count = open_count + 1 WHERE resend_id = $1`, [id, at]); break;
    case 'email.clicked':
      await q(`UPDATE announcement_recipients SET clicked_at = coalesce(clicked_at, $2), click_count = click_count + 1, opened_at = coalesce(opened_at, $2) WHERE resend_id = $1`, [id, at]); break;
    case 'email.bounced':
      await q(`UPDATE announcement_recipients SET bounced_at = coalesce(bounced_at, $2), bounce_reason = $3 WHERE resend_id = $1`,
        [id, at, String(evt.data?.bounce?.message || evt.data?.bounce?.type || '').slice(0, 300) || null]); break;
    case 'email.complained':
      await q(`UPDATE announcement_recipients SET complained_at = coalesce(complained_at, $2) WHERE resend_id = $1`, [id, at]); break;
  }
  return new Response('ok');
};
