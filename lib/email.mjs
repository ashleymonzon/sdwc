import { esc, siteUrl, timeRange, fmtDay } from './core.mjs';
import { getSetting } from './settings.mjs';

export async function resendKey() {
  return process.env.RESEND_API_KEY || (await getSetting('resend_api_key'));
}
export async function emailReady() { return !!(await resendKey()); }

const FROM = () => process.env.EMAIL_FROM || 'San Diego Wellness Collective <events@sandiegowellnesscollective.com>';
// Who gets the "New scan" email: the master inbox gets every scan,
// and the person picked in "Who invited you?" gets theirs ("Other" goes to Ashley).
export const ALERT_KEYS = { master: 'alert_master', Lindsey: 'alert_lindsey', Jen: 'alert_jen', Ashley: 'alert_ashley' };
const ALERT_DEFAULTS = { master: 'sandiegowellnesscollective@gmail.com', Lindsey: 'lindseynicks@yahoo.com', Jen: '', Ashley: '' };
export async function alertEmails() {
  const out = {};
  for (const [who, key] of Object.entries(ALERT_KEYS)) out[who] = (await getSetting(key)) ?? ALERT_DEFAULTS[who];
  return out;
}
export async function scanAlertRecipients(invitedBy) {
  const e = await alertEmails();
  const person = invitedBy === 'Lindsey' || invitedBy === 'Jen' ? e[invitedBy] : e.Ashley;
  return [...new Set([e.master, person].map((x) => (x || '').trim().toLowerCase()).filter(Boolean))];
}

export async function sendEmail({ to, subject, html, replyTo }) {
  if (!(await resendKey())) throw new Error('Email is not set up yet (Admin > Settings).');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await resendKey()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM(), to, subject, html, reply_to: replyTo || 'sandiegowellnesscollective@gmail.com' }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
  return res.json();
}

// Up to 100 per call
export async function sendBatch(messages) {
  const key = await resendKey();
  if (!key) throw new Error('Email is not set up yet (Admin > Settings).');
  const ids = [];
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100).map((m) => ({
      from: FROM(), reply_to: 'sandiegowellnesscollective@gmail.com', ...m,
    }));
    const res = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(chunk),
    });
    if (!res.ok) throw new Error(`Resend batch ${res.status}: ${await res.text()}`);
    const out = await res.json().catch(() => ({}));
    const got = Array.isArray(out?.data) ? out.data : [];
    for (let j = 0; j < chunk.length; j++) ids.push(got[j]?.id || null);
  }
  return ids; // Resend id per message, same order
}

export function layout(inner, footer = '') {
  return `<!doctype html><html><body style="margin:0;background:#FAF8F4;font-family:Inter,Helvetica,Arial,sans-serif;color:#2B2B2B">
<div style="max-width:560px;margin:0 auto;padding:32px 20px">
<div style="font-family:Georgia,'Playfair Display',serif;font-size:20px;color:#2B2B2B;margin-bottom:20px">SD Wellness Collective</div>
<div style="background:#fff;border:1px solid #E8E2D6;border-radius:16px;padding:28px">${inner}</div>
<div style="font-size:12px;color:#8A8A8A;text-align:center;margin-top:20px;line-height:1.6">
San Diego Wellness Collective · Movement, strength &amp; longevity — rooted in San Diego.${footer ? '<br>' + footer : ''}
</div></div></body></html>`;
}

export const button = (href, label) =>
  `<a href="${esc(href)}" style="display:inline-block;background:#4A5E4A;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px;font-size:14px;font-weight:600">${esc(label)}</a>`;

export function eventBlock(ev, dateText, { includePrivate = true } = {}) {
  const addr = includePrivate && ev.email_address ? ev.email_address : ev.location;
  const map = `https://maps.google.com/?q=${encodeURIComponent(addr)}`;
  return `<h2 style="font-family:Georgia,'Playfair Display',serif;font-weight:400;font-size:24px;margin:0 0 12px">${esc(ev.title)}</h2>
<p style="margin:0 0 6px;font-size:15px">📅 ${esc(dateText)}</p>
<p style="margin:0 0 6px;font-size:15px">📍 <a href="${map}" style="color:#4A5E4A">${esc(addr)}</a></p>
${ev.cost ? `<p style="margin:0 0 6px;font-size:15px">💳 ${esc(ev.cost)}${ev.payment_url ? ` · <a href="${esc(ev.payment_url)}" style="color:#4A5E4A">Pay here</a>` : ''}</p>` : ''}`;
}

export const manageLink = (token) => `${siteUrl()}/rsvp?id=${token}`;

// ---- RSVP emails (match the old site's look) ----
const TZN = 'America/Los_Angeles';
export function longDate(iso, endIso) {
  const day = new Intl.DateTimeFormat('en-US', { timeZone: TZN, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(iso));
  return endIso ? `${day}, ${timeRange(iso, endIso)}` : `${day} at ${timeRange(iso)}`;
}

function plain(inner) {
  return `<!doctype html><html><body style="margin:0;background:#fff;font-family:Helvetica,Arial,sans-serif;color:#2B2B2B">
<div style="max-width:560px;margin:0 auto;padding:40px 24px">${inner}</div></body></html>`;
}

function detailsBox(ev) {
  const loc = ev.email_address
    ? `${esc(ev.location)} <a href="https://maps.google.com/?q=${encodeURIComponent(ev.email_address)}" style="color:#1a56db">${esc(ev.email_address)}</a>`
    : `<a href="https://maps.google.com/?q=${encodeURIComponent(ev.location)}" style="color:#1a56db">${esc(ev.location)}</a>`;
  return `<div style="background:#F3EFE9;border-radius:12px;padding:20px 22px;margin:24px 0;font-size:15px;line-height:1.9">
📅 <b>Date:</b> ${esc(fmtDay(ev.starts_at, true))}<br>
⏰ <b>Time:</b> ${esc(timeRange(ev.starts_at, ev.ends_at))}<br>
📍 <b>Location:</b> ${loc}
${ev.cost ? `<br>💳 <b>Cost:</b> ${esc(ev.cost)}${ev.payment_url ? ` · <a href="${esc(ev.payment_url)}" style="color:#1a56db">Pay here</a>` : ''}` : ''}
</div>`;
}

const h1 = (t) => `<h1 style="font-family:Georgia,'Times New Roman',serif;font-size:30px;line-height:1.25;margin:0 0 18px">${t}</h1>`;
const sig = (line) => `<p style="font-size:15px;line-height:1.6;margin:0">${line}<br>San Diego Wellness Collective</p>`;
const foot = (html) => `<p style="font-size:13px;color:#777;text-align:center;margin-top:32px">${html}</p>`;

// ---- Editable RSVP email wording (Admin > Emails) ----
export const EMAIL_DEFAULTS = {
  confirm: {
    subject: "You're in! {event} 🎉",
    heading: "Yay, you're in, {first_name}!",
    message: "We're so excited you're joining us for {event}! Come as you are, bring a friend if you'd like, and get ready for good movement and even better company.\n\nAll the details are below. Save this email so they're handy on the day.",
    closing: "Can't wait to see you there!",
  },
  reminder: {
    subject: "Tomorrow's the day! {event} ☀️",
    heading: 'See you tomorrow, {first_name}!',
    message: "Just a friendly reminder that {event} is tomorrow, and we can't wait to see you! Wear something comfy, bring your good energy, and come ready to connect.\n\nHere are the details one more time:",
    closing: 'See you soon!',
  },
};

export async function emailTemplate(kind) {
  let saved = {};
  try { saved = JSON.parse((await getSetting('email_' + kind)) || '{}'); } catch {}
  const t = { ...EMAIL_DEFAULTS[kind] };
  for (const k of Object.keys(t)) if (typeof saved[k] === 'string' && saved[k].trim()) t[k] = saved[k];
  return t;
}

// {name} {first_name} {event} {date} {location}; in HTML the event name is bolded
function fill(text, ev, rsvp, html) {
  const vals = {
    name: rsvp.name, first_name: String(rsvp.name || '').trim().split(' ')[0], event: ev.title,
    date: fmtDay(ev.starts_at, true), time: timeRange(ev.starts_at, ev.ends_at), location: ev.email_address || ev.location,
  };
  return String(text).replace(/\{(\w+)\}/g, (m, k) => {
    if (!(k in vals)) return m;
    if (!html) return vals[k];
    return k === 'event' ? `<b>${esc(vals[k])}</b>` : esc(vals[k]);
  });
}

function rsvpEmail(t, ev, rsvp, footer) {
  const notes = t.notes !== false && ev.email_notes ? `<p style="font-size:15px;line-height:1.6;white-space:pre-line;margin:0 0 20px">${esc(ev.email_notes)}</p>` : '';
  const para = (txt) => fill(esc(txt), ev, rsvp, true).replace(/\n/g, '<br>');
  return {
    subject: fill(t.subject, ev, rsvp, false),
    html: plain(`${h1(para(t.heading))}
<p style="font-size:16px;line-height:1.6;margin:0">${para(t.message)}</p>
${detailsBox(ev)}${t.kind === 'confirm' ? notes : ''}${t.friend || ''}${sig(para(t.closing))}
${foot(footer)}`),
  };
}

// Short friend link: /r/<first 8 characters of the RSVP's id>
export const friendLink = (ev, rsvp) => `${siteUrl()}/r/${String(rsvp.id).slice(0, 8)}`;

function friendBox(ev, rsvp) {
  const link = friendLink(ev, rsvp);
  const day = fmtDay(ev.starts_at);
  return `<div style="border:1.5px dashed #C9C2B4;border-radius:12px;padding:18px 20px;margin:0 0 24px">
<p style="font-size:15px;font-weight:700;margin:0 0 6px">Bringing a friend? 💛</p>
<p style="font-size:14px;line-height:1.6;margin:0 0 12px;color:#555">We'd love to have them! Copy and send them the message below so they can save their own spot. It helps us plan food and make sure there's room for everyone.</p>
<div style="background:#F7F5F0;border-radius:8px;padding:12px 14px;font-size:14px;line-height:1.6;color:#333">Hey! I'm going to ${esc(ev.title)} with San Diego Wellness Collective on ${esc(day)}. Come with me! RSVP here: <a href="${link}" style="color:#1a56db;word-break:break-all">${link}</a></div>
</div>`;
}

export async function rsvpConfirmation(ev, rsvp, override) {
  const t = { ...(override || (await emailTemplate('confirm'))), kind: 'confirm', friend: friendBox(ev, rsvp) };
  return rsvpEmail(t, ev, rsvp, `Need to cancel? <a href="${manageLink(rsvp.token)}" style="color:#777">Cancel your RSVP here</a> · Questions? Reply to this email.`);
}

export async function rsvpReminder(ev, rsvp, override) {
  const t = { ...(override || (await emailTemplate('reminder'))), kind: 'reminder' };
  return rsvpEmail(t, ev, rsvp, `Can't make it? <a href="${manageLink(rsvp.token)}" style="color:#777">Cancel your RSVP here</a>`);
}

// ---- Heads-up to the host when someone RSVPs ----
export function inviterText(r, referrerName) {
  if (r.invited_by === 'Friend') return referrerName || r.invited_other ? `Friend of ${referrerName || r.invited_other}` : 'A friend';
  if (r.invited_by === 'Social') return 'Instagram / social media';
  if (r.invited_by === 'Other') return r.invited_other ? `Other: ${r.invited_other}` : 'Other';
  return r.invited_by || '—';
}

export function rsvpAlertEmail(ev, r, going, inviter) {
  const digits = String(r.phone || '').replace(/\D/g, '');
  const first = String(r.name).split(' ')[0];
  return {
    subject: `New RSVP: ${r.name} for ${ev.title}`,
    html: plain(`<h2 style="font-family:Georgia,serif;font-size:22px;margin:0 0 14px">${esc(r.name)} just RSVP'd! 🎉</h2>
<div style="background:#F3EFE9;border-radius:12px;padding:16px 18px;font-size:15px;line-height:1.9">
<b>Event:</b> ${esc(ev.title)} · ${esc(fmtDay(ev.starts_at))}<br>
<b>Heard about it from:</b> ${esc(inviter)}<br>
<b>Email:</b> <a href="mailto:${esc(r.email)}">${esc(r.email)}</a><br>
<b>Phone:</b> ${digits ? `<a href="tel:${digits}">${esc(r.phone)}</a>` : '—'}
</div>
${digits ? `<p style="margin:18px 0 0"><a href="sms:${digits}" style="display:inline-block;background:#4A5E4A;color:#fff;text-decoration:none;padding:9px 20px;border-radius:999px;font-size:14px;font-weight:600">Text ${esc(first)}</a></p>` : ''}
<p style="font-size:13px;color:#777;margin-top:22px"><a href="${siteUrl()}/admin/" style="color:#777">See all RSVPs in the admin</a></p>`),
  };
}
