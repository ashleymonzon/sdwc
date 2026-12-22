import { createClient } from '@supabase/supabase-js';

export const TZ = 'America/Los_Angeles';

const findEnv = (...suffixes) => {
  for (const suf of suffixes) {
    if (process.env[suf]) return process.env[suf];
    const k = Object.keys(process.env).find((n) => n.endsWith(suf) && process.env[n]);
    if (k) return process.env[k];
  }
  return undefined;
};
export const supabaseUrl = () => findEnv('SUPABASE_URL', 'SUPABASE_DATABASE_URL');
export const supabaseAnonKey = () => findEnv('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY');
export const supabaseServiceKey = () => findEnv('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY');
export const supabaseEnvNames = () => Object.keys(process.env).filter((n) => n.includes('SUPABASE')).sort();

export function db() {
  return createClient(supabaseUrl(), supabaseServiceKey(), {
    auth: { persistSession: false },
  });
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function siteUrl() {
  return (process.env.SITE_URL || process.env.URL || '').replace(/\/$/, '');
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

export function fmtEventDate(iso) {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(d);
  return `${day} · ${time}`;
}

export function fmtStamp(iso) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(iso)) + ' PT';
}

// Published event happening today (Pacific), if any
export async function todaysEvent(sb) {
  const today = pacificDateKey();
  const from = new Date(Date.now() - 36 * 3600e3).toISOString();
  const to = new Date(Date.now() + 36 * 3600e3).toISOString();
  const { data } = await sb.from('events').select('*').eq('status', 'published')
    .gte('starts_at', from).lte('starts_at', to).order('starts_at');
  return (data || []).find((e) => pacificDateKey(e.starts_at) === today) || null;
}
