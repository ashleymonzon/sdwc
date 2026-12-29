import { getStore } from '@netlify/blobs';
import { q, one, json, esc, isEmail, siteUrl, pacificLocalToISO, isoToPacificLocal, isoToPacificTime, todaysEvent, fmtEventDate, fmtStamp, fmtDay, timeRange } from '../../lib/core.mjs';
import { adminFromRequest } from '../../lib/auth.mjs';
import { sendBatch, resendKey, alertEmails, ALERT_KEYS, EMAIL_DEFAULTS, emailTemplate, rsvpConfirmation, rsvpReminder, sendEmail, inviterText } from '../../lib/email.mjs';
import { setSetting, getSetting } from '../../lib/settings.mjs';
import { inviterLabel } from '../../lib/scan-email.mjs';
import { computeResults } from '../../lib/scoring.mjs';

const nul = (v) => (v === '' || v === undefined ? null : v);

const actions = {
  async listEvents() {
    const rows = await q(
      `SELECT e.*, (SELECT count(*)::int FROM rsvps r WHERE r.event_id = e.id AND r.status = 'going') AS going
       FROM events e ORDER BY starts_at DESC`);
    return { events: rows.map((e) => ({ ...e, local: isoToPacificLocal(e.starts_at), localEnd: isoToPacificTime(e.ends_at), when: fmtEventDate(e.starts_at, e.ends_at) })) };
  },

  async saveEvent(b) {
    if (!b.title || !b.location || !b.local) throw new Error('Title, date & time, and location are required.');
    const start = pacificLocalToISO(b.local);
    let end = null;
    if (b.endTime && /^\d{2}:\d{2}$/.test(b.endTime)) {
      end = pacificLocalToISO(`${b.local.slice(0, 10)}T${b.endTime}`);
      if (new Date(end) <= new Date(start)) end = new Date(new Date(end).getTime() + 864e5).toISOString(); // ends after midnight
    }
    const vals = [b.title, nul(b.description), start, b.location, nul(b.image_url), nul(b.cost),
      nul(b.payment_url), nul(b.email_address), nul(b.email_notes), b.status || 'published', end];
    const event = b.id
      ? await one(`UPDATE events SET title=$1, description=$2, starts_at=$3, location=$4, image_url=$5, cost=$6, payment_url=$7,
          email_address=$8, email_notes=$9, status=$10, ends_at=$11 WHERE id=$12 RETURNING *`, [...vals, b.id])
      : await one(`INSERT INTO events (title, description, starts_at, location, image_url, cost, payment_url, email_address, email_notes, status, ends_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, vals);
    return { event };
  },

  async deleteEvent(b) { await q(`DELETE FROM events WHERE id = $1`, [b.id]); return { ok: true }; },

  async uploadImage(b) {
    const bytes = Buffer.from(b.base64, 'base64');
    if (bytes.length > 4.5e6) throw new Error('Image is too large.');
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    await getStore('event-images').set(key, bytes, { metadata: { type: 'image/jpeg' } });
    return { url: `/api/image?k=${key}` };
  },

  async setEmailImage(b) {
    await q(`UPDATE events SET email_image_url = $2, email_image_src = $3 WHERE id = $1`, [b.id, b.url || null, b.src || null]);
    return { ok: true };
  },

  async uploadHero(b) {
    const { url } = await actions.uploadImage(b);
    await setSetting('hero_image_url', url);
    return { url };
  },

  async eventRsvps(b) {
    const ev = await one(`SELECT id, title, starts_at, ends_at FROM events WHERE id = $1`, [b.id]);
    const rows = await q(`SELECT id, name, email, phone, status, created_at, invited_by, invited_other FROM rsvps WHERE event_id = $1 ORDER BY created_at DESC`, [b.id]);
    return { event: ev && { id: ev.id, title: ev.title, when: fmtEventDate(ev.starts_at, ev.ends_at) }, rsvps: rows.map((r) => ({ ...r, when: fmtStamp(r.created_at), inviter: r.invited_by ? inviterText(r) : '—' })) };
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
    return { subscribers: await q(`SELECT id, first_name, last_name, email, source, created_at FROM subscribers ORDER BY created_at DESC`) };
  },

  async deleteSubscriber(b) { await q(`DELETE FROM subscribers WHERE id = $1`, [b.id]); return { ok: true }; },

  async upcomingPublished() {
    const rows = await q(`SELECT id, title, starts_at, ends_at, location, cost, image_url, email_image_url, email_image_src FROM events WHERE status = 'published' AND starts_at >= now() ORDER BY starts_at`);
    return { events: rows.map((e) => ({ ...e, when: fmtEventDate(e.starts_at, e.ends_at), day: fmtDay(e.starts_at), time: timeRange(e.starts_at, e.ends_at) })) };
  },

  async sendAnnouncement(b, adminEmail) {
    const toEvent = !!b.eventId;
    const { events } = await actions.upcomingPublished();
    const includeEvents = toEvent ? !!b.includeEvents : true;
    if (!toEvent && !events.length) throw new Error('There are no upcoming published events to announce.');
    if (toEvent && !(b.intro || '').trim() && !b.preview) throw new Error('Write a message first.');
    const testTo = String(b.testTo || '').trim().toLowerCase();
    if (b.sendTest && testTo && !isEmail(testTo)) throw new Error(`"${testTo}" isn\u2019t a valid email.`);
    const people = (b.preview || b.sendTest) ? [{ first_name: 'Jane', email: testTo || adminEmail, unsub_token: '00000000-0000-0000-0000-000000000000' }] : toEvent
      ? await q(`SELECT DISTINCT ON (r.email) split_part(r.name, ' ', 1) AS first_name, r.name AS full_name, r.email, s.unsub_token
                 FROM rsvps r LEFT JOIN subscribers s ON s.email = r.email
                 WHERE r.event_id = $1 AND r.status = 'going'`, [b.eventId])
      : await q(`SELECT first_name, trim(coalesce(first_name,'') || ' ' || coalesce(last_name,'')) AS full_name, email, unsub_token FROM subscribers ORDER BY first_name, email`);
    if (!people.length) throw new Error(toEvent ? 'No one is registered for that event yet.' : 'There are no subscribers yet.');
    const site = siteUrl();
    const list = includeEvents && events.length ? `<p style="font-size:15px;margin:22px 0 4px"><b>Coming up:</b></p>` + events.map((e) => `<div style="border-top:1px solid #E8E2D6;padding:14px 0">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>
${e.email_image_url && !(b.hideImages || []).includes(e.id) ? `<td valign="top" style="padding:2px 16px 0 0;width:150px"><a href="${site}/?event=${e.id}"><img src="${esc(/^https?:/.test(e.email_image_url) ? e.email_image_url : site + e.email_image_url)}" alt="${esc(e.title)}" width="150" style="display:block;width:150px;height:auto;border-radius:10px;border:0"></a></td>` : ''}
<td valign="top"><div style="font-family:Georgia,serif;font-size:19px">${esc(e.title)}</div>
<div style="font-size:14px;color:#555;margin-top:4px;line-height:1.5">📅 ${esc(e.day)}<br>⏰ ${esc(e.time)}<br>📍 ${esc(e.location)}${e.cost ? `<br>💳 ${esc(e.cost)}` : ''}</div>
<p style="margin:12px 0 0"><a href="${site}/?event=${e.id}" style="display:inline-block;background:#4A5E4A;color:#fff;text-decoration:none;padding:10px 20px;border-radius:999px;font-size:14px;font-weight:600">Save my spot →</a></p></td></tr></table></div>`).join('') +
      '' : '';
    const intro = esc(b.intro || '').replace(/\n/g, '<br>');
    const msgs = people.map((s) => ({
      to: s.email,
      subject: b.subject || 'Upcoming gatherings — San Diego Wellness Collective',
      html: `<!doctype html><html><body style="margin:0;background:#fff;font-family:Helvetica,Arial,sans-serif;color:#2B2B2B">
<div style="max-width:560px;margin:0 auto;padding:40px 24px">
<h1 style="font-family:Georgia,'Times New Roman',serif;font-size:28px;margin:0 0 16px">Hi${s.first_name ? ' ' + esc(s.first_name) : ''}!</h1>
<p style="font-size:16px;line-height:1.6">${intro}</p>${list}
<p style="font-size:15px;margin-top:22px">See you soon!<br>San Diego Wellness Collective</p>
${s.unsub_token ? `<p style="font-size:12px;color:#888;text-align:center;margin-top:32px"><a href="${site}/api/subscribe?unsub=${s.unsub_token}" style="color:#888">Unsubscribe</a></p>` : ''}
</div></body></html>`,
    }));
    if (b.preview) return { subject: msgs[0].subject, html: msgs[0].html };
    if (b.sendTest) { await sendEmail({ ...msgs[0], subject: '[TEST] ' + msgs[0].subject }); return { sent: people[0].email }; }
    const ids = await sendBatch(msgs);
    // Keep a record so opens / clicks / bounces can be tracked
    const audience = toEvent ? `Everyone who RSVP'd to ${(events.find((e) => e.id === b.eventId) || (await one(`SELECT title FROM events WHERE id = $1`, [b.eventId])) || {}).title || 'an event'}` : 'All subscribers';
    const ann = await one(`INSERT INTO announcements (subject, audience, html, sent_by, recipient_count) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [msgs[0].subject, audience, msgs[0].html, adminEmail, people.length]);
    for (let i = 0; i < people.length; i++) {
      await q(`INSERT INTO announcement_recipients (announcement_id, name, email, resend_id) VALUES ($1, $2, $3, $4)`,
        [ann.id, (people[i].full_name || people[i].first_name || '').trim() || null, people[i].email, ids[i] || null]);
    }
    // Confirmation to whoever sent it: who got it + a copy of the email
    try {
      const rows = people.map((p) => `<tr><td style="padding:4px 12px 4px 0">${esc((p.full_name || p.first_name || '').trim() || '—')}</td><td style="padding:4px 0;color:#555">${esc(p.email)}</td></tr>`).join('');
      await sendEmail({ to: adminEmail, subject: `Sent ✓ ${msgs[0].subject}`, html: `<!doctype html><html><body style="margin:0;background:#FAF8F4;font-family:Helvetica,Arial,sans-serif;color:#2B2B2B">
<div style="max-width:600px;margin:0 auto;padding:28px 20px">
<h2 style="font-family:Georgia,serif;font-weight:400;margin:0 0 8px">Your announcement went out ✓</h2>
<p style="font-size:15px;margin:0 0 4px"><b>Subject:</b> ${esc(msgs[0].subject)}</p>
<p style="font-size:15px;margin:0 0 16px"><b>Sent to:</b> ${esc(audience)} (${people.length})</p>
<p style="font-size:14px;margin:0 0 18px"><a href="${site}/admin/#sent" style="color:#4A5E4A">See who opened and clicked in Admin → Sent</a></p>
<div style="background:#fff;border:1px solid #E8E2D6;border-radius:12px;padding:14px 18px;margin-bottom:22px"><table style="font-size:14px;border-collapse:collapse">${rows}</table></div>
<p style="font-size:13px;color:#888;margin:0 0 8px">Here's what they received (shown with the first person's name):</p>
<div style="border:1px solid #E8E2D6;border-radius:12px;background:#fff">${msgs[0].html.replace(/^[\s\S]*?<body[^>]*>/, '').replace(/<\/body>[\s\S]*$/, '')}</div>
</div></body></html>` });
    } catch {}
    return { sent: people.length };
  },

  async listAnnouncements() {
    const rows = await q(`SELECT a.id, a.subject, a.audience, a.recipient_count, a.created_at,
        count(r.delivered_at) AS delivered, count(r.opened_at) AS opened, count(r.clicked_at) AS clicked, count(r.bounced_at) AS bounced, count(r.complained_at) AS complained
      FROM announcements a LEFT JOIN announcement_recipients r ON r.announcement_id = a.id
      GROUP BY a.id ORDER BY a.created_at DESC LIMIT 100`);
    return { tracking: !!(await getSetting('resend_webhook_secret')), announcements: rows.map((a) => ({ ...a, when: fmtStamp(a.created_at) })) };
  },

  async announcementDetail(b) {
    const a = await one(`SELECT id, subject, audience, html, recipient_count, created_at FROM announcements WHERE id = $1`, [b.id]);
    if (!a) throw new Error('Not found');
    const rows = await q(`SELECT name, email, delivered_at, opened_at, open_count, clicked_at, click_count, bounced_at, bounce_reason, complained_at
      FROM announcement_recipients WHERE announcement_id = $1 ORDER BY (bounced_at IS NULL), (clicked_at IS NULL), (opened_at IS NULL), name, email`, [b.id]);
    return { announcement: { ...a, when: fmtStamp(a.created_at) }, recipients: rows.map((r) => ({ ...r,
      status: r.bounced_at ? 'Bounced' : r.complained_at ? 'Marked as spam' : r.clicked_at ? 'Clicked' : r.opened_at ? 'Opened' : r.delivered_at ? 'Delivered' : 'Sent',
      opened: r.opened_at ? fmtStamp(r.opened_at) : '', clicked: r.clicked_at ? fmtStamp(r.clicked_at) : '' })) };
  },

  // ---- Scan entries & raffle ----
  async scanEntries(b) {
    const all = b.eventId === 'all';
    const ev = all ? null : b.eventId ? await one(`SELECT * FROM events WHERE id = $1`, [b.eventId]) : await todaysEvent();
    const evs = await q(`SELECT id, title, starts_at FROM events ORDER BY starts_at DESC LIMIT 50`);
    const rows = ev
      ? await q(`SELECT s.*, NULL AS event_title FROM scans s WHERE event_id = $1 ORDER BY created_at DESC`, [ev.id])
      : await q(`SELECT s.*, e.title AS event_title FROM scans s LEFT JOIN events e ON e.id = s.event_id ORDER BY s.created_at DESC LIMIT 500`);
    const draws = ev ? await q(`SELECT prize, created_at, scan_id FROM raffle_draws WHERE event_id = $1 ORDER BY created_at DESC`, [ev.id]) : [];
    const entries = rows.map((s) => ({
      id: s.id, token: s.token, kind: s.kind, name: s.full_name, email: s.email, phone: s.phone,
      inviter: s.invited_by || (s.kind === 'checkin' ? '' : 'Other'), inviterLabel: inviterLabel(s), contact_pref: s.contact_pref,
      consent: s.consent, submitted: fmtStamp(s.created_at), eventTitle: s.event_title || null,
      healthScore: s.results?.healthScore, metabolicAge: s.results?.metabolicAge, readiness: s.answers?.readiness,
    }));
    const names = Object.fromEntries(entries.map((e) => [e.id, e.name]));
    return {
      all: !ev,
      event: ev ? { id: ev.id, title: ev.title, when: fmtEventDate(ev.starts_at, ev.ends_at) } : null,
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

  // ---- One-time import from Base44 CSV exports ----
  async importBase44(b) {
    const ts = (v) => (v ? (/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : v + 'Z') : null);
    const arr = (v) => { try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
    const yes = (v) => String(v).toLowerCase() === 'true';
    const n = { events: 0, rsvps: 0, subscribers: 0, scans: 0 };
    const evMap = {};
    for (const e of b.events || []) {
      if (!e.id || !e.title || !e.date_time) continue;
      const row = await one(
        `INSERT INTO events (legacy_id, title, description, starts_at, location, image_url, cost, payment_url, email_address, email_notes, status, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,COALESCE($12::timestamptz, now()))
         ON CONFLICT (legacy_id) DO UPDATE SET title = EXCLUDED.title RETURNING id, (xmax = 0) AS inserted`,
        [e.id, e.title, e.description || null, e.date_time, e.location || '—', e.image_url || null, e.cost || null, e.payment_url || null,
          e.email_address || null, e.email_notes || null, ['published', 'pending', 'denied'].includes(e.status) ? e.status : 'published', ts(e.created_date)]);
      evMap[e.id] = row.id; if (row.inserted) n.events++;
    }
    const known = await q(`SELECT id, legacy_id FROM events WHERE legacy_id IS NOT NULL`);
    known.forEach((r) => { evMap[r.legacy_id] ||= r.id; });
    for (const r of b.rsvps || []) {
      const evId = evMap[r.event_id];
      if (!evId || !r.email) continue;
      const row = await one(
        `INSERT INTO rsvps (legacy_id, event_id, name, email, phone, wants_reminders, created_at, reminded_at)
         VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::timestamptz, now()), CASE WHEN (SELECT starts_at FROM events WHERE id = $2) < now() THEN now() END)
         ON CONFLICT DO NOTHING RETURNING id`,
        [r.id, evId, (r.name || '').trim() || r.email, r.email.trim().toLowerCase(), r.phone || null, yes(r.email_opt_in), ts(r.created_date)]);
      if (row) n.rsvps++;
    }
    for (const s of b.subscribers || []) {
      if (!s.email) continue;
      const parts = (s.first_name || '').trim().split(/\s+/).filter(Boolean);
      const row = await one(
        `INSERT INTO subscribers (legacy_id, first_name, last_name, email, source, created_at) VALUES ($1,$2,$3,$4,'base44',COALESCE($5::timestamptz, now()))
         ON CONFLICT (email) DO UPDATE SET last_name = COALESCE(subscribers.last_name, EXCLUDED.last_name)
         RETURNING (xmax = 0) AS inserted`,
        [s.id, parts[0] || null, parts.slice(1).join(' ') || null, s.email.trim().toLowerCase(), ts(s.created_date)]);
      if (row?.inserted) n.subscribers++;
    }
    for (const s of b.scans || []) {
      if (!s.id || !s.full_name) continue;
      const a = {
        sex: s.sex, age: +s.age, height_ft: +s.height_ft, height_in: +s.height_in || 0, weight_lb: +s.weight_lbs,
        waist_in: +s.waist_in || null, waist_estimated: yes(s.waist_estimated),
        crashes: s.energy_crashes, hungry: s.hungry_again, cravings: s.cravings, shaky: s.shaky_skip_meal,
        exercise: s.exercise_days, sleep: s.sleep_quality, gain_first: s.weight_gain_area,
        vision: s.vision_ideal, why: s.vision_why, feelings: arr(s.feelings), other_symptoms: s.feelings_other || '',
        impact: arr(s.life_impact), goals: arr(s.goals), other_goal: s.goal_other || '', readiness: +s.readiness || null,
      };
      let results = null;
      try { results = computeResults(a); } catch { results = null; }
      const row = await one(
        `INSERT INTO scans (legacy_id, event_id, kind, full_name, email, phone, invited_by, invited_other, contact_pref, consent, answers, results, created_at)
         VALUES ($1,$2,'scan',$3,$4,$5,$6,$7,$8,$9,$10,$11,COALESCE($12::timestamptz, now())) ON CONFLICT DO NOTHING RETURNING id`,
        [s.id, evMap[s.event] || null, s.full_name.trim(), (s.email || '').trim().toLowerCase() || null, s.phone || null,
          s.invited_by || null, s.invited_by_other_name || null, s.preferred_contact || null, yes(s.follow_up_consent),
          JSON.stringify(a), JSON.stringify(results), ts(s.created_date)]);
      if (row) n.scans++;
    }
    const needImages = await q(`SELECT id FROM events WHERE image_url LIKE 'http%' AND image_url NOT LIKE '%netlify%'`);
    return { imported: n, imageEvents: needImages.map((r) => r.id) };
  },

  // Copy one event's photo off Base44 into this site's storage
  async copyEventImage(b) {
    const ev = await one(`SELECT id, image_url FROM events WHERE id = $1`, [b.id]);
    if (!ev?.image_url || !/^https?:/.test(ev.image_url)) return { ok: true };
    const r = await fetch(ev.image_url);
    if (!r.ok) throw new Error(`Couldn't download image (${r.status})`);
    const type = r.headers.get('content-type') || 'image/jpeg';
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await getStore('event-images').set(key, await r.arrayBuffer(), { metadata: { type } });
    await q(`UPDATE events SET image_url = $1 WHERE id = $2`, [`/api/image?k=${key}`, ev.id]);
    return { ok: true };
  },

  // ---- Editable RSVP emails ----
  async getEmailTemplates() {
    return { confirm: await emailTemplate('confirm'), reminder: await emailTemplate('reminder'), defaults: EMAIL_DEFAULTS };
  },
  async saveEmailTemplate(b) {
    if (!EMAIL_DEFAULTS[b.kind]) throw new Error('Unknown email');
    const t = {};
    for (const k of Object.keys(EMAIL_DEFAULTS[b.kind])) t[k] = String(b.template?.[k] ?? '').slice(0, 2000);
    await setSetting('email_' + b.kind, JSON.stringify(t));
    return { ok: true };
  },
  async previewEmail(b, adminEmail) {
    const sample = (await one(`SELECT * FROM events WHERE status = 'published' AND starts_at >= now() ORDER BY starts_at LIMIT 1`))
      || (await one(`SELECT * FROM events ORDER BY starts_at DESC LIMIT 1`))
      || { title: 'Coastal Coffee Crawl', starts_at: new Date().toISOString(), location: 'Sip-N-Sea, Encinitas', email_notes: '' };
    const rsvp = { id: '00000000-0000-0000-0000-000000000000', name: 'Jane Doe', token: '00000000-0000-0000-0000-000000000000' };
    const fn = b.kind === 'reminder' ? rsvpReminder : rsvpConfirmation;
    const m = await fn(sample, rsvp, b.template);
    if (b.sendTest) { await sendEmail({ to: adminEmail, subject: '[TEST] ' + m.subject, html: m.html }); return { sent: adminEmail }; }
    return m;
  },

  // ---- Settings ----
  async getSettings() {
    return { emailReady: !!(await resendKey()), trackingReady: !!(await getSetting('resend_webhook_secret')), webhookUrl: `${siteUrl()}/api/resend-webhook`, alerts: await alertEmails(), heroImage: await getSetting('hero_image_url') };
  },
  async saveSettings(b) {
    if (typeof b.resendKey === 'string' && b.resendKey.trim()) {
      if (!b.resendKey.trim().startsWith('re_')) throw new Error('That doesn\u2019t look like a Resend key (they start with re_).');
      await setSetting('resend_api_key', b.resendKey.trim());
    }
    if (typeof b.webhookSecret === 'string' && b.webhookSecret.trim()) {
      if (!b.webhookSecret.trim().startsWith('whsec_')) throw new Error('That doesn\u2019t look like a Resend signing secret (they start with whsec_).');
      await setSetting('resend_webhook_secret', b.webhookSecret.trim());
    }
    if (b.alerts && typeof b.alerts === 'object') {
      const vals = Object.fromEntries(Object.keys(ALERT_KEYS).map((who) => [who, String(b.alerts[who] ?? '').trim().toLowerCase()]));
      const bad = Object.values(vals).find((v) => v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));
      if (bad) throw new Error(`"${bad}" isn\u2019t a valid email.`);
      if (!vals.master) throw new Error('The master inbox can\u2019t be blank.');
      for (const [who, key] of Object.entries(ALERT_KEYS)) await setSetting(key, vals[who]);
    }
    return actions.getSettings();
  },
};

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const me = await adminFromRequest(req);
  if (!me) return json({ error: 'Not authorized' }, 401);
  const body = await req.json();
  const fn = actions[body.action];
  if (!fn) return json({ error: 'Unknown action' }, 400);
  try {
    return json(await fn(body, me));
  } catch (e) {
    return json({ error: e.message || String(e) }, 400);
  }
};
