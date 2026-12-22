import { db, json } from '../../lib/core.mjs';

// Public list of upcoming published events (private email fields left out)
export default async () => {
  const sb = db();
  const since = new Date(Date.now() - 3 * 3600e3).toISOString();
  const { data, error } = await sb.from('events')
    .select('id,title,description,starts_at,location,image_url,cost,payment_url')
    .eq('status', 'published').gte('starts_at', since).order('starts_at');
  if (error) return json({ error: error.message }, 500);
  return json({ events: data });
};
