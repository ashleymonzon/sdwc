import { q, one, json, isEmail } from '../../lib/core.mjs';
import { sendEmail, rsvpConfirmation, rsvpAlertEmail, inviterText, scanAlertRecipients } from '../../lib/email.mjs';
import { fmtDay, timeRange } from '../../lib/core.mjs';
import { addSubscriber } from './subscribe.mjs';

const isUuid = (s) => /^[0-9a-f-]{36}$/i.test(String(s || ''));
const isRef = (s) => /^[0-9a-f]{8}$/i.test(String(s || ''));
const findRef = (code) => one(`SELECT id, name, event_id, invited_by FROM rsvps WHERE id::text LIKE $1 ORDER BY created_at LIMIT 1`, [String(code).toLowerCase() + '%']);

export default async (req) => {
  if (req.method === 'GET') {
    // Friend link: who invited them (first name + last initial only)
    const ref = new URL(req.url).searchParams.get('ref');
    if (ref) {
      if (!isRef(ref)) return json({ error: 'not_found' }, 404);
      const r = await findRef(ref);
      if (!r) return json({ error: 'not_found' }, 404);
      const [f, ...rest] = String(r.name).trim().split(/\s+/);
      return json({ name: rest.length ? `${f} ${rest[rest.length - 1][0]}.` : f, event_id: r.event_id });
    }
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

  const { event_id, name, email, phone, wants_reminders, subscribe, ref } = body;
  let invited_by = ['Lindsey', 'Jen', 'Ashley', 'Friend', 'Social', 'Other'].includes(body.invited_by) ? body.invited_by : null;
  let invited_other = ['Friend', 'Other'].includes(invited_by) ? String(body.invited_other || '').trim().slice(0, 120) || null : null;
  let referrer = null;
  if (isRef(ref)) {
    referrer = await findRef(ref);
    if (referrer) { invited_by = 'Friend'; invited_other = referrer.name; }
  }
  if (!name?.trim() || !isEmail(email)) return json({ error: 'Please enter your name and a valid email.' }, 400);
  if (!isUuid(event_id)) return json({ error: 'This event is no longer available.' }, 404);
  const ev = await one(`SELECT * FROM events WHERE id = $1 AND status = 'published'`, [event_id]);
  if (!ev) return json({ error: 'This event is no longer available.' }, 404);

  const clean = String(email).trim().toLowerCase();
  // One RSVP per email per event: RSVPing again reactivates the existing one
  const rsvp = await one(
    `INSERT INTO rsvps (event_id, name, email, phone, wants_reminders, invited_by, invited_other, referred_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (event_id, email) DO UPDATE SET name = EXCLUDED.name, phone = EXCLUDED.phone,
       wants_reminders = EXCLUDED.wants_reminders, status = 'going',
       invited_by = COALESCE(EXCLUDED.invited_by, rsvps.invited_by), invited_other = COALESCE(EXCLUDED.invited_other, rsvps.invited_other),
       referred_by = COALESCE(EXCLUDED.referred_by, rsvps.referred_by)
     RETURNING *, (xmax = 0) AS is_new`,
    [ev.id, name.trim(), clean, phone || null, !!wants_reminders, invited_by, invited_other, referrer?.id || null]
  );
  if (subscribe) await addSubscriber(name.trim(), clean, 'rsvp');

  try { await sendEmail({ to: clean, ...(await rsvpConfirmation(ev, rsvp)) }); } catch (e) { console.error(e); }

  // Heads-up to the host (friends of a guest go to whoever invited that guest)
  if (rsvp.is_new) {
    try {
      const host = rsvp.invited_by === 'Friend' ? referrer?.invited_by : rsvp.invited_by;
      const going = (await one(`SELECT count(*)::int AS n FROM rsvps WHERE event_id = $1 AND status = 'going'`, [ev.id])).n;
      await sendEmail({ to: await scanAlertRecipients(host), ...rsvpAlertEmail(ev, rsvp, going, inviterText(rsvp, referrer?.name)) });
    } catch (e) { console.error(e); }
  }
  return json({ ok: true });
};
