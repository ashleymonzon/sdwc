import { q, json } from '../../lib/core.mjs';

// Public list of upcoming published events (private email fields left out)
export default async () => {
  const events = await q(
    `SELECT id, title, description, starts_at, location, image_url, cost, payment_url
     FROM events WHERE status = 'published' AND starts_at >= now() - interval '3 hours' ORDER BY starts_at`
  );
  return json({ events });
};
