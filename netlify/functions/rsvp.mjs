import { q, one, json, isEmail } from '../../lib/core.mjs';
import { sendEmail, rsvpConfirmation } from '../../lib/email.mjs';
import { fmtDay, timeRange } from '../../lib/core.mjs';
import { addSubscriber } from './subscribe.mjs';

const isUuid = (s) => /^[0-9a-f-]{36}$/i.test(String(s || ''));

export default async (req) => {
  if (req.method === 'GET') {
    const t = new URL(req.url).searchParams.get('id');
    if (!isUuid(t)) return json({ error: 'missing' }, 400);
    const r = await one(
      `SELECT r.name, r.status, e.title, e.starts_at, e.ends_at, e.location FROM rsvps r JOIN events e ON e.id = r.event_id WHERE r.token = $1`, [t]);
    if (!r) return json({ error: 'not_found' }, 404);
    return json({ rsvp: { name: r.name, status: r.status }, event: { title: r.title, location: r.location, day: fmtDay(r.starts_at, true), time: timeRange(r.starts_at, r.ends_at) } });
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const body = await req.json();

  if (body.action === 'cancel') {
    if (!isUuid(body.id)) return json({ error: 'missing' }, 400);
    await q(`UPDATE rsvps SET status = 'cancelled' WHERE token = $1`, [body.id]);
    return json({ ok: true });
  }

  const { event_id, name, email, phone, wants_reminders, subscribe } = body;
  if (!name?.trim() || !isEmail(email)) return json({ error: 'Please enter your name and a valid email.' }, 400);
  if (!isUuid(event_id)) return json({ error: 'This event is no longer available.' }, 404);
  const ev = await one(`SELECT * FROM events WHERE id = $1 AND status = 'published'`, [event_id]);
  if (!ev) return json({ error: 'This event is no longer available.' }, 404);

  const clean = String(email).trim().toLowerCase();
  // One RSVP per email per event: RSVPing again reactivates the existing one
  const rsvp = await one(
    `INSERT INTO rsvps (event_id, name, email, phone, wants_reminders) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (event_id, email) DO UPDATE SET name = EXCLUDED.name, phone = EXCLUDED.phone,
       wants_reminders = EXCLUDED.wants_reminders, status = 'going'
     RETURNING *`,
    [ev.id, name.trim(), clean, phone || null, !!wants_reminders]
  );
  if (subscribe) await addSubscriber(name.trim(), clean, 'rsvp');

  try { await sendEmail({ to: clean, ...(await rsvpConfirmation(ev, rsvp)) }); } catch (e) { console.error(e); }
  return json({ ok: true });
};
