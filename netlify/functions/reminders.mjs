import { q, pacificDateKey } from '../../lib/core.mjs';
import { sendEmail, rsvpReminder } from '../../lib/email.mjs';

// Runs daily at 17:00 UTC (9 AM Pacific in winter, 10 AM in summer).
// Sends a reminder to everyone going to an event happening tomorrow.
export default async () => {
  const tomorrow = pacificDateKey(Date.now() + 24 * 3600e3);
  const events = (await q(
    `SELECT * FROM events WHERE status = 'published' AND starts_at BETWEEN now() AND now() + interval '60 hours'`
  )).filter((e) => pacificDateKey(e.starts_at) === tomorrow);
  let sent = 0;
  for (const ev of events) {
    const rsvps = await q(
      `SELECT * FROM rsvps WHERE event_id = $1 AND status = 'going' AND wants_reminders AND reminded_at IS NULL`, [ev.id]);
    for (const r of rsvps) {
      try {
        await sendEmail({ to: r.email, ...(await rsvpReminder(ev, r)) });
        await q(`UPDATE rsvps SET reminded_at = now() WHERE id = $1`, [r.id]);
        sent++;
      } catch (e) { console.error(e); }
    }
  }
  console.log(`Reminders sent: ${sent}`);
};

export const config = { schedule: '0 17 * * *' };
