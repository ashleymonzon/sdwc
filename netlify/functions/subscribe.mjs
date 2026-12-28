import { q, json, isEmail } from '../../lib/core.mjs';

export async function addSubscriber(name, email, source) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  await q(
    `INSERT INTO subscribers (first_name, last_name, email, source) VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO UPDATE SET last_name = COALESCE(subscribers.last_name, EXCLUDED.last_name)`,
    [parts[0] || null, parts.slice(1).join(' ') || null, String(email).trim().toLowerCase(), source]
  );
}

export default async (req) => {
  const unsub = new URL(req.url).searchParams.get('unsub');
  if (req.method === 'GET' && unsub) {
    await q(`DELETE FROM subscribers WHERE unsub_token::text = $1`, [unsub]);
    return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:Helvetica,Arial,sans-serif;background:#FAF8F4;text-align:center;padding:80px 20px;color:#2B2B2B"><h1 style="font-family:Georgia,serif;font-weight:400">You're unsubscribed</h1><p>You won't get event announcements anymore.</p><p><a href="/" style="color:#4A5E4A">Back to San Diego Wellness Collective</a></p></body>`, { headers: { 'content-type': 'text/html' } });
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const { first_name, email } = await req.json();
  if (!isEmail(email)) return json({ error: 'Please enter a valid email.' }, 400);
  await addSubscriber(first_name, email, 'website');
  return json({ ok: true });
};
