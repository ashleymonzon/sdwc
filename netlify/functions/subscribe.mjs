import { db, json, isEmail } from '../../lib/core.mjs';

export async function addSubscriber(sb, first_name, email, source) {
  email = String(email).trim().toLowerCase();
  const { data: existing } = await sb.from('subscribers').select('id').eq('email', email).maybeSingle();
  if (existing) return existing;
  const { data } = await sb.from('subscribers').insert({ first_name: first_name || null, email, source }).select('id').single();
  return data;
}

export default async (req) => {
  const sb = db();
  const url = new URL(req.url);
  const unsub = url.searchParams.get('unsub');
  if (req.method === 'GET' && unsub) {
    await sb.from('subscribers').delete().eq('unsub_token', unsub);
    return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:Helvetica,Arial,sans-serif;background:#FAF8F4;text-align:center;padding:80px 20px;color:#2B2B2B"><h1 style="font-family:Georgia,serif;font-weight:400">You're unsubscribed</h1><p>You won't get event announcements anymore.</p><p><a href="/" style="color:#4A5E4A">Back to San Diego Wellness Collective</a></p></body>`, { headers: { 'content-type': 'text/html' } });
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const { first_name, email } = await req.json();
  if (!isEmail(email)) return json({ error: 'Please enter a valid email.' }, 400);
  await addSubscriber(sb, first_name, email, 'website');
  return json({ ok: true });
};
