import { db, json, isEmail, todaysEvent, fmtStamp } from '../../lib/core.mjs';
import { computeResults } from '../../lib/scoring.mjs';
import { sendEmail, teamEmails } from '../../lib/email.mjs';
import { teamScanEmail, participantScanEmail, inviterLabel, allAnswersRows } from '../../lib/scan-email.mjs';

export default async (req) => {
  const sb = db();
  const url = new URL(req.url);

  // Report data for /report?t=...
  if (req.method === 'GET') {
    const t = url.searchParams.get('t');
    const { data: s } = await sb.from('scans').select('*').eq('token', t).eq('kind', 'scan').maybeSingle();
    if (!s) return json({ error: 'not_found' }, 404);
    return json({
      name: s.full_name, phone: s.phone, email: s.email, contact_pref: s.contact_pref,
      invited: inviterLabel(s), submitted: fmtStamp(s.created_at), readiness: s.answers.readiness,
      results: s.results, feelings: s.answers.feelings || [], vision: s.answers.vision, why: s.answers.why,
      answers: allAnswersRows(s.answers),
    });
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const { answers: a, contact: c } = await req.json();
  const required = ['sex', 'age', 'height_ft', 'weight_lb', 'crashes', 'hungry', 'cravings', 'shaky', 'exercise', 'sleep', 'gain_first', 'readiness'];
  if (!a || required.some((k) => a[k] === undefined || a[k] === '')) return json({ error: 'Please answer every question.' }, 400);
  if (!a.waist_in && !a.waist_range) return json({ error: 'Please add your waist.' }, 400);
  if (!c?.full_name?.trim() || !isEmail(c.email) || !c.invited_by) return json({ error: 'Please fill in your name, email, and who invited you.' }, 400);
  if (+a.weight_lb < 70 || +a.weight_lb > 700) return json({ error: 'Please double-check your weight.' }, 400);
  if (+a.age < 13 || +a.age > 110) return json({ error: 'Please double-check your age.' }, 400);

  const results = computeResults(a);
  const ev = await todaysEvent(sb);
  const { data: s, error } = await sb.from('scans').insert({
    event_id: ev?.id || null, kind: 'scan', full_name: c.full_name.trim(), email: c.email.trim().toLowerCase(),
    phone: c.phone || null, invited_by: c.invited_by, invited_other: c.invited_other || null,
    contact_pref: c.contact_pref || null, consent: !!c.consent, answers: a, results,
  }).select().single();
  if (error) return json({ error: error.message }, 500);

  try { await sendEmail({ to: teamEmails(), ...teamScanEmail(s) }); } catch (e) { console.error(e); }
  try { await sendEmail({ to: s.email, ...participantScanEmail(s) }); } catch (e) { console.error(e); }
  return json({ ok: true, token: s.token });
};
