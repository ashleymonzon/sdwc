import { db, json, esc, siteUrl, pacificLocalToISO, isoToPacificLocal, todaysEvent, fmtEventDate, fmtStamp } from '../../lib/core.mjs';
import { sendBatch } from '../../lib/email.mjs';
import { inviterLabel } from '../../lib/scan-email.mjs';

const admins = () => (process.env.ADMIN_EMAILS || 'sandiegowellnesscollective@gmail.com').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

async function requireAdmin(sb, req) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (!token) return null;
  const { data } = await sb.auth.getUser(token);
  const email = data?.user?.email?.toLowerCase();
  return email && admins().includes(email) ? email : null;
}

const EVENT_FIELDS = ['title', 'description', 'location', 'image_url', 'cost', 'payment_url', 'email_address', 'email_notes', 'status'];

const actions = {
  async listEvents(sb) {
    const { data } = await sb.from('events').select('*').order('starts_at', { ascending: false });
    const { data: counts } = await sb.from('rsvps').select('event_id').eq('status', 'going');
    const byEvent = {};
    (counts || []).forEach((r) => { byEvent[r.event_id] = (byEvent[r.event_id] || 0) + 1; });
    return { events: (data || []).map((e) => ({ ...e, local: isoToPacificLocal(e.starts_at), when: fmtEventDate(e.starts_at), going: byEvent[e.id] || 0 })) };
  },

  async saveEvent(sb, b) {
    const row = {};
    EVENT_FIELDS.forEach((k) => { if (k in b) row[k] = b[k] === '' ? null : b[k]; });
    if (!row.title || !row.location || !b.local) throw new Error('Title, date & time, and location are required.');
    row.starts_at = pacificLocalToISO(b.local);
    row.status = row.status || 'published';
    const q = b.id ? sb.from('events').update(row).eq('id', b.id) : sb.from('events').insert(row);
    const { data, error } = await q.select().single();
    if (error) throw error;
    return { event: data };
  },

  async deleteEvent(sb, b) {
    await sb.from('events').delete().eq('id', b.id);
    return { ok: true };
  },

  async uploadImage(sb, b) {
    const bytes = Buffer.from(b.base64, 'base64');
    if (bytes.length > 4.5e6) throw new Error('Image is too large.');
    const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error } = await sb.storage.from('event-images').upload(path, bytes, { contentType: 'image/jpeg' });
    if (error) throw error;
    return { url: sb.storage.from('event-images').getPublicUrl(path).data.publicUrl };
  },

  async eventRsvps(sb, b) {
    const { data } = await sb.from('rsvps').select('name,email,phone,status,created_at').eq('event_id', b.id).order('created_at');
    return { rsvps: data || [] };
  },

  async listSubscribers(sb) {
    const { data } = await sb.from('subscribers').select('id,first_name,email,source,created_at').order('created_at', { ascending: false });
    return { subscribers: data || [] };
  },

  async deleteSubscriber(sb, b) {
    await sb.from('subscribers').delete().eq('id', b.id);
    return { ok: true };
  },

  async upcomingPublished(sb) {
    const { data } = await sb.from('events').select('id,title,starts_at,location,cost').eq('status', 'published')
      .gte('starts_at', new Date().toISOString()).order('starts_at');
    return { events: (data || []).map((e) => ({ ...e, when: fmtEventDate(e.starts_at) })) };
  },

  async sendAnnouncement(sb, b) {
    const { events } = await actions.upcomingPublished(sb);
    if (!events.length) throw new Error('There are no upcoming published events to announce.');
    const { data: subs } = await sb.from('subscribers').select('first_name,email,unsub_token');
    const site = siteUrl();
    const list = events.map((e) => `<div style="border-top:1px solid #E8E2D6;padding:14px 0">
<div style="font-family:Georgia,serif;font-size:19px">${esc(e.title)}</div>
<div style="font-size:14px;color:#555;margin-top:4px">📅 ${esc(e.when)}<br>📍 ${esc(e.location)}${e.cost ? `<br>💳 ${esc(e.cost)}` : ''}</div></div>`).join('');
    const intro = esc(b.intro || '').replace(/\n/g, '<br>');
    const messages = (subs || []).map((s) => ({
      to: s.email,
      subject: b.subject || 'Upcoming gatherings — San Diego Wellness Collective',
      html: `<!doctype html><html><body style="margin:0;background:#fff;font-family:Helvetica,Arial,sans-serif;color:#2B2B2B">
<div style="max-width:560px;margin:0 auto;padding:40px 24px">
<h1 style="font-family:Georgia,'Times New Roman',serif;font-size:28px;margin:0 0 16px">Hi${s.first_name ? ' ' + esc(s.first_name) : ''}!</h1>
<p style="font-size:16px;line-height:1.6">${intro}</p>${list}
<p style="margin:24px 0"><a href="${site}/#events" style="display:inline-block;background:#4A5E4A;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px;font-size:14px;font-weight:600">RSVP on our site</a></p>
<p style="font-size:15px">See you soon!<br>San Diego Wellness Collective</p>
<p style="font-size:12px;color:#888;text-align:center;margin-top:32px"><a href="${site}/api/subscribe?unsub=${s.unsub_token}" style="color:#888">Unsubscribe</a></p>
</div></body></html>`,
    }));
    await sendBatch(messages);
    return { sent: messages.length };
  },

  // ---- Scan entries & raffle ----
  async scanEntries(sb, b) {
    const ev = b.eventId
      ? (await sb.from('events').select('*').eq('id', b.eventId).single()).data
      : await todaysEvent(sb);
    const { data: evs } = await sb.from('events').select('id,title,starts_at').order('starts_at', { ascending: false }).limit(50);
    let q = sb.from('scans').select('*').order('created_at', { ascending: false });
    q = b.all ? q : ev ? q.eq('event_id', ev.id) : q.is('event_id', null).eq('kind', '__none__');
    const { data: rows } = await q;
    const { data: draws } = ev ? await sb.from('raffle_draws').select('prize,created_at,scan_id').eq('event_id', ev.id).order('created_at', { ascending: false }) : { data: [] };
    const entries = (rows || []).map((s) => ({
      id: s.id, token: s.token, kind: s.kind, name: s.full_name, email: s.email, phone: s.phone,
      inviter: s.invited_by || 'Other', inviterLabel: inviterLabel(s), contact_pref: s.contact_pref,
      consent: s.consent, submitted: fmtStamp(s.created_at),
      healthScore: s.results?.healthScore, metabolicAge: s.results?.metabolicAge, readiness: s.answers?.readiness,
    }));
    const names = Object.fromEntries(entries.map((e) => [e.id, e.name]));
    return {
      event: ev ? { id: ev.id, title: ev.title, when: fmtEventDate(ev.starts_at) } : null,
      events: (evs || []).map((e) => ({ id: e.id, label: `${e.title} — ${fmtEventDate(e.starts_at)}` })),
      entries,
      draws: (draws || []).map((d) => ({ prize: d.prize, winner: names[d.scan_id] || '—', when: fmtStamp(d.created_at) })),
    };
  },

  async addCheckin(sb, b) {
    if (!b.eventId) throw new Error('No event selected.');
    if (!b.name?.trim()) throw new Error('Enter a name.');
    await sb.from('scans').insert({ event_id: b.eventId, kind: 'checkin', full_name: b.name.trim(), invited_by: b.inviter || null });
    return { ok: true };
  },

  async deleteScan(sb, b) {
    await sb.from('scans').delete().eq('id', b.id);
    return { ok: true };
  },

  async drawWinner(sb, b) {
    const { data: rows } = await sb.from('scans').select('id,full_name').eq('event_id', b.eventId);
    if (!rows?.length) throw new Error('No entries yet.');
    const { data: past } = await sb.from('raffle_draws').select('scan_id').eq('event_id', b.eventId);
    const won = new Set((past || []).map((p) => p.scan_id));
    const pool = rows.filter((r) => !won.has(r.id));
    if (!pool.length) throw new Error('Everyone has already won!');
    const pick = pool[Math.floor(Math.random() * pool.length)];
    await sb.from('raffle_draws').insert({ event_id: b.eventId, scan_id: pick.id, prize: b.prize || null });
    return { winner: pick.full_name };
  },
};

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const sb = db();
  const who = await requireAdmin(sb, req);
  if (!who) return json({ error: 'Not authorized' }, 401);
  const body = await req.json();
  const fn = actions[body.action];
  if (!fn) return json({ error: 'Unknown action' }, 400);
  try {
    return json(await fn(sb, body));
  } catch (e) {
    return json({ error: e.message || String(e) }, 400);
  }
};
