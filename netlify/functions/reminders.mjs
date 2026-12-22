import { db, pacificDateKey } from '../../lib/core.mjs';
import { sendEmail, rsvpReminder } from '../../lib/email.mjs';

// Runs daily at 9:00 AM Pacific (17:00 UTC; 8 AM during daylight time).
// Sends a reminder to everyone going to an event happening tomorrow.
export default async () => {
  const sb = db();
  const tomorrow = pacificDateKey(Date.now() + 24 * 3600e3);
  const from = new Date(Date.now()).toISOString();
  const to = new Date(Date.now() + 60 * 3600e3).toISOString();
  const { data: events } = await sb.from('events').select('*').eq('status', 'published').gte('starts_at', from).lte('starts_at', to);
  let sent = 0;
  for (const ev of (events || []).filter((e) => pacificDateKey(e.starts_at) === tomorrow)) {
    const { data: rsvps } = await sb.from('rsvps').select('*').eq('event_id', ev.id)
      .eq('status', 'going').eq('wants_reminders', true).is('reminded_at', null);
    for (const r of rsvps || []) {
      try {
        await sendEmail({ to: r.email, ...rsvpReminder(ev, r) });
        await sb.from('rsvps').update({ reminded_at: new Date().toISOString() }).eq('id', r.id);
        sent++;
      } catch (e) { console.error(e); }
    }
  }
  console.log(`Reminders sent: ${sent}`);
};

export const config = { schedule: '0 17 * * *' };
