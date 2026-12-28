import { getDatabase } from '@netlify/database';

export const TZ = 'America/Los_Angeles';

let _db;
const pool = () => (_db ||= getDatabase()).pool;
// Run SQL with $1, $2... parameters; returns rows
export async function q(text, params = []) {
  const { rows } = await pool().query(text, params);
  return rows;
}
export async function one(text, params = []) {
  return (await q(text, params))[0] || null;
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function siteUrl() {
  // Always link to the real domain in emails (Netlify's own address can change if the project is renamed)
  return (process.env.SITE_URL || 'https://sandiegowellnesscollective.com').replace(/\/$/, '');
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());

// ---- Time (everything shown in Pacific time) ----
function tzOffsetMs(ts) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(ts)).map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - ts;
}

// "2026-12-26T09:00" typed in Pacific time -> ISO string in UTC
export function pacificLocalToISO(local) {
  const m = String(local).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) throw new Error('Bad date');
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let ts = guess - tzOffsetMs(guess);
  ts = guess - tzOffsetMs(ts);
  return new Date(ts).toISOString();
}

// ISO -> "2026-12-26T09:00" in Pacific (for the admin edit form)
export function isoToPacificLocal(iso) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(new Date(iso)).map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function pacificDateKey(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
}

// "8:00 AM" or "8:00 – 10:30 AM" / "11:00 AM – 1:00 PM"
export function timeRange(startIso, endIso) {
  const f = (d) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(d));
  const a = f(startIso);
  if (!endIso) return a;
  const b = f(endIso);
  const [at, ap] = a.split(' '), [, bp] = b.split(' ');
  return ap === bp ? `${at} – ${b}` : `${a} – ${b}`;
}

export function fmtDay(iso, withYear = false) {
  return new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) }).format(new Date(iso));
}

export function fmtEventDate(iso, endIso) {
  const day = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(iso));
  return `${day} · ${timeRange(iso, endIso)}`;
}

// "10:30" (Pacific) for the admin end-time box
export function isoToPacificTime(iso) {
  return iso ? isoToPacificLocal(iso).slice(11, 16) : '';
}

export function fmtStamp(iso) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(iso)) + ' PT';
}

// Published event happening today (Pacific), if any
export async function todaysEvent() {
  const rows = await q(
    `SELECT * FROM events WHERE status = 'published' AND starts_at BETWEEN now() - interval '36 hours' AND now() + interval '36 hours' ORDER BY starts_at`
  );
  const today = pacificDateKey();
  return rows.find((e) => pacificDateKey(e.starts_at) === today) || null;
}
