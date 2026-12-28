import { q, json } from '../../lib/core.mjs';
import { getSetting } from '../../lib/settings.mjs';

// Public: upcoming published events + recent past ones (private email fields left out)
export default async () => {
  const cols = 'id, title, description, starts_at, ends_at, location, image_url, cost, payment_url';
  const events = await q(`SELECT ${cols} FROM events WHERE status = 'published' AND starts_at >= now() - interval '3 hours' ORDER BY starts_at`);
  const past = await q(`SELECT id, title, starts_at, location, image_url FROM events WHERE status = 'published' AND starts_at < now() - interval '3 hours' ORDER BY starts_at DESC LIMIT 9`);
  return json({ events, past, hero: await getSetting('hero_image_url') });
};
