import { db, json, isEmail } from '../../lib/core.mjs';
import { sendEmail, rsvpConfirmation, longDate } from '../../lib/email.mjs';
import { addSubscriber } from './subscribe.mjs';

export default async (req) => {
  const sb = db();
  const url = new URL(req.url);

  // Look up an RSVP from the email link
  if (req.method === 'GET') {
    const t = url.searchParams.get('id');
    if (!t) return json({ error: 'missing' }, 400);
    const { data: r } = await sb.from('rsvps').select('token,name,status,event_id').eq('token', t).maybeSingle();
    if (!r) return json({ error: 'not_found' }, 404);
    const { data: ev } = await sb.from('events').select('title,starts_at,location').eq('id', r.event_id).single();
    return json({ rsvp: { name: r.name, status: r.status }, event: { ...ev, when: longDate(ev.starts_at) } });
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const body = await req.json();

  if (body.action === 'cancel') {
    const { error } = await sb.from('rsvps').update({ status: 'cancelled' }).eq('token', body.id);
    return error ? json({ error: error.message }, 500) : json({ ok: true });
  }

  const { event_id, name, email, phone, wants_reminders, subscribe } = body;
  if (!name?.trim() || !isEmail(email)) return json({ error: 'Please enter your name and a valid email.' }, 400);
  const { data: ev } = await sb.from('events').select('*').eq('id', event_id).eq('status', 'published').maybeSingle();
  if (!ev) return json({ error: 'This event is no longer available.' }, 404);

  const clean = String(email).trim().toLowerCase();
  // One RSVP per email per event: re-RSVPing reactivates the existing one
  const { data: existing } = await sb.from('rsvps').select('*').eq('event_id', ev.id).eq('email', clean).maybeSingle();
  let rsvp;
  if (existing) {
    ({ data: rsvp } = await sb.from('rsvps').update({ name: name.trim(), phone: phone || null, wants_reminders: !!wants_reminders, status: 'going' })
      .eq('id', existing.id).select().single());
  } else {
    ({ data: rsvp } = await sb.from('rsvps').insert({ event_id: ev.id, name: name.trim(), email: clean, phone: phone || null, wants_reminders: !!wants_reminders })
      .select().single());
  }
  if (subscribe) await addSubscriber(sb, name.trim().split(' ')[0], clean, 'rsvp');

  try {
    const m = rsvpConfirmation(ev, rsvp);
    await sendEmail({ to: clean, ...m });
  } catch (e) { console.error(e); }
  return json({ ok: true });
};
