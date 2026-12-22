import { getStore } from '@netlify/blobs';
import { q, one, json, esc, siteUrl, pacificLocalToISO, isoToPacificLocal, todaysEvent, fmtEventDate, fmtStamp } from '../../lib/core.mjs';
import { adminFromRequest } from '../../lib/auth.mjs';
import { sendBatch, teamEmails, resendKey } from '../../lib/email.mjs';
import { setSetting } from '../../lib/settings.mjs';
import { inviterLabel } from '../../lib/scan-email.mjs';

const nul = (v) => (v === '' || v === undefined ? null : v);

const actions = {
  async listEvents() {
    const rows = await q(
      `SELECT e.*, (SELECT count(*)::int FROM rsvps r WHERE r.event_id = e.id AND r.status = 'going') AS going
       FROM events e ORDER BY starts_at DESC`);
    return { events: rows.map((e) => ({ ...e, local: isoToPacificLocal(e.starts_at), when: fmtEventDate(e.starts_at) })) };
  },

  async saveEvent(b) {
    if (!b.title || !b.location || !b.local) throw new Error('Title, date & time, and location are required.');
    const vals = [b.title, nul(b.description), pacificLocalToISO(b.local), b.location, nul(b.image_url), nul(b.cost),
      nul(b.payment_url), nul(b.email_address), nul(b.email_notes), b.status || 'published'];
    const event = b.id
      ? await one(`UPDATE events SET title=$1, description=$2, starts_at=$3, location=$4, image_url=$5, cost=$6, payment_url=$7,
          email_address=$8, email_notes=$9, status=$10 WHERE id=$11 RETURNING *`, [...vals, b.id])
      : await one(`INSERT INTO events (title, description, starts_at, location, image_url, cost, payment_url, email_address, email_notes, status)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, vals);
    return { event };
  },

  async deleteEvent(b) { await q(`DELETE FROM events WHERE id = $1`, [b.id]); return { ok: true }; },

  async uploadImage(b) {
    const bytes = Buffer.from(b.base64, 'base64');
    if (bytes.length > 4.5e6) throw new Error('Image is too large.');
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    await getStore('event-images').set(key, bytes);
    return { url: `/api/image?k=${key}` };
  },

  async eventRsvps(b) {
    const ev = await one(`SELECT id, title, starts_at FROM events WHERE id = $1`, [b.id]);
    const rows = await q(`SELECT id, name, email, phone, status, created_at FROM rsvps WHERE event_id = $1 ORDER BY created_at DESC`, [b.id]);
    return { event: ev && { id: ev.id, title: ev.title, when: fmtEventDate(ev.starts_at) }, rsvps: rows.map((r) => ({ ...r, when: fmtStamp(r.created_at) })) };
  },

  async deleteRsvp(b) { await q(`DELETE FROM rsvps WHERE id = $1`, [b.id]); return { ok: true }; },

  async setEventStatus(b) {
    if (!['published', 'pending', 'denied'].includes(b.status)) throw new Error('Bad status');
    await q(`UPDATE events SET status = $1 WHERE id = $2`, [b.status, b.id]);
    return { ok: true };
  },

  async audiences() {
    const subs = await one(`SELECT count(*)::int AS n FROM subscribers`);
    const evs = await q(`SELECT e.id, e.title, e.starts_at, (SELECT count(*)::int FROM rsvps r WHERE r.event_id = e.id AND r.status = 'going') AS going
      FROM events e ORDER BY starts_at DESC LIMIT 60`);
    return { subscribers: subs.n, events: evs.map((e) => ({ id: e.id, label: `${e.title} — ${fmtEventDate(e.starts_at)}`, going: e.going })) };
  },

  async listSubscribers() {
    return { subscribers: await q(`SELECT id, first_name, email, source, created_at FROM subscribers ORDER BY created_at DESC`) };
  },

  async deleteSubscriber(b) { await q(`DELETE FROM subscribers WHERE id = $1`, [b.id]); return { ok: true }; },

  async upcomingPublished() {
    const rows = await q(`SELECT id, title, starts_at, location, cost FROM events WHERE status = 'published' AND starts_at >= now() ORDER BY starts_at`);
    return { events: rows.map((e) => ({ ...e, when: fmtEventDate(e.starts_at) })) };
  },

  async sendAnnouncement(b) {
    const toEvent = !!b.eventId;
    const { events } = await actions.upcomingPublished();
    const includeEvents = toEvent ? !!b.includeEvents : true;
    if (!toEvent && !events.length) throw new Error('There are no upcoming published events to announce.');
    if (toEvent && !(b.intro || '').trim()) throw new Error('Write a message first.');
    const people = toEvent
      ? await q(`SELECT DISTINCT ON (r.email) split_part(r.name, ' ', 1) AS first_name, r.email, s.unsub_token
                 FROM rsvps r LEFT JOIN subscribers s ON s.email = r.email
                 WHERE r.event_id = $1 AND r.status = 'going'`, [b.eventId])
      : await q(`SELECT first_name, email, unsub_token FROM subscribers`);
    if (!people.length) throw new Error(toEvent ? 'No one is registered for that event yet.' : 'There are no subscribers yet.');
    const site = siteUrl();
    const list = includeEvents && events.length ? `<p style="font-size:15px;margin:22px 0 4px"><b>Coming up:</b></p>` + events.map((e) => `<div style="border-top:1px solid #E8E2D6;padding:14px 0">
<div style="font-family:Georgia,serif;font-size:19px">${esc(e.title)}</div>
<div style="font-size:14px;color:#555;margin-top:4px">📅 ${esc(e.when)}<br>📍 ${esc(e.location)}${e.cost ? `<br>💳 ${esc(e.cost)}` : ''}</div></div>`).join('') +
      `<p style="margin:24px 0"><a href="${site}/#events" style="display:inline-block;background:#4A5E4A;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px;font-size:14px;font-weight:600">RSVP on our site</a></p>` : '';
    const intro = esc(b.intro || '').replace(/\n/g, '<br>');
    await sendBatch(people.map((s) => ({
      to: s.email,
      subject: b.subject || 'Upcoming gatherings — San Diego Wellness Collective',
      html: `<!doctype html><html><body style="margin:0;background:#fff;font-family:Helvetica,Arial,sans-serif;color:#2B2B2B">
<div style="max-width:560px;margin:0 auto;padding:40px 24px">
<h1 style="font-family:Georgia,'Times New Roman',serif;font-size:28px;margin:0 0 16px">Hi${s.first_name ? ' ' + esc(s.first_name) : ''}!</h1>
<p style="font-size:16px;line-height:1.6">${intro}</p>${list}
<p style="font-size:15px;margin-top:22px">See you soon!<br>San Diego Wellness Collective</p>
${s.unsub_token ? `<p style="font-size:12px;color:#888;text-align:center;margin-top:32px"><a href="${site}/api/subscribe?unsub=${s.unsub_token}" style="color:#888">Unsubscribe</a></p>` : ''}
</div></body></html>`,
    })));
    return { sent: people.length };
  },

  // ---- Scan entries & raffle ----
  async scanEntries(b) {
    const ev = b.eventId ? await one(`SELECT * FROM events WHERE id = $1`, [b.eventId]) : await todaysEvent();
    const evs = await q(`SELECT id, title, starts_at FROM events ORDER BY starts_at DESC LIMIT 50`);
    const rows = ev ? await q(`SELECT * FROM scans WHERE event_id = $1 ORDER BY created_at DESC`, [ev.id]) : [];
    const draws = ev ? await q(`SELECT prize, created_at, scan_id FROM raffle_draws WHERE event_id = $1 ORDER BY created_at DESC`, [ev.id]) : [];
    const entries = rows.map((s) => ({
      id: s.id, token: s.token, kind: s.kind, name: s.full_name, email: s.email, phone: s.phone,
      inviter: s.invited_by || (s.kind === 'checkin' ? '' : 'Other'), inviterLabel: inviterLabel(s), contact_pref: s.contact_pref,
      consent: s.consent, submitted: fmtStamp(s.created_at),
      healthScore: s.results?.healthScore, metabolicAge: s.results?.metabolicAge, readiness: s.answers?.readiness,
    }));
    const names = Object.fromEntries(entries.map((e) => [e.id, e.name]));
    return {
      event: ev ? { id: ev.id, title: ev.title, when: fmtEventDate(ev.starts_at) } : null,
      events: evs.map((e) => ({ id: e.id, label: `${e.title} — ${fmtEventDate(e.starts_at)}` })),
      entries,
      draws: draws.map((d) => ({ prize: d.prize, winner: names[d.scan_id] || '—', when: fmtStamp(d.created_at) })),
    };
  },

  async addCheckin(b) {
    if (!b.eventId) throw new Error('No event selected.');
    if (!b.name?.trim()) throw new Error('Enter a name.');
    await q(`INSERT INTO scans (event_id, kind, full_name, invited_by) VALUES ($1, 'checkin', $2, $3)`, [b.eventId, b.name.trim(), b.inviter || null]);
    return { ok: true };
  },

  async deleteScan(b) { await q(`DELETE FROM scans WHERE id = $1`, [b.id]); return { ok: true }; },

  async drawWinner(b) {
    const pool = await q(
      `SELECT id, full_name FROM scans WHERE event_id = $1
       AND id NOT IN (SELECT scan_id FROM raffle_draws WHERE event_id = $1 AND scan_id IS NOT NULL)`, [b.eventId]);
    if (!pool.length) throw new Error('No entries left to draw from.');
    const pick = pool[Math.floor(Math.random() * pool.length)];
    await q(`INSERT INTO raffle_draws (event_id, scan_id, prize) VALUES ($1, $2, $3)`, [b.eventId, pick.id, b.prize || null]);
    return { winner: pick.full_name };
  },

  // ---- Settings ----
  async getSettings() {
    return { emailReady: !!(await resendKey()), teamEmails: (await teamEmails()).join(', ') };
  },
  async saveSettings(b) {
    if (typeof b.resendKey === 'string' && b.resendKey.trim()) {
      if (!b.resendKey.trim().startsWith('re_')) throw new Error('That doesn\u2019t look like a Resend key (they start with re_).');
      await setSetting('resend_api_key', b.resendKey.trim());
    }
    if (typeof b.teamEmails === 'string') await setSetting('team_emails', b.teamEmails);
    return actions.getSettings();
  },
};

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!(await adminFromRequest(req))) return json({ error: 'Not authorized' }, 401);
  const body = await req.json();
  const fn = actions[body.action];
  if (!fn) return json({ error: 'Unknown action' }, 400);
  try {
    return json(await fn(body));
  } catch (e) {
    return json({ error: e.message || String(e) }, 400);
  }
};
