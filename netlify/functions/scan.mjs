import { one, json, isEmail, todaysEvent, fmtStamp } from '../../lib/core.mjs';
import { computeResults } from '../../lib/scoring.mjs';
import { sendEmail, scanAlertRecipients } from '../../lib/email.mjs';
import { teamScanEmail, participantScanEmail, inviterLabel, allAnswersRows } from '../../lib/scan-email.mjs';

export default async (req) => {
  if (req.method === 'GET') {
    const t = new URL(req.url).searchParams.get('t');
    if (!/^[0-9a-f-]{36}$/i.test(String(t || ''))) return json({ error: 'not_found' }, 404);
    const s = await one(`SELECT * FROM scans WHERE token = $1 AND kind = 'scan'`, [t]);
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
  const ev = await todaysEvent();
  const s = await one(
    `INSERT INTO scans (event_id, kind, full_name, email, phone, invited_by, invited_other, contact_pref, consent, answers, results)
     VALUES ($1, 'scan', $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
    [ev?.id || null, c.full_name.trim(), c.email.trim().toLowerCase(), c.phone || null, c.invited_by,
      c.invited_other || null, c.contact_pref || null, !!c.consent, JSON.stringify(a), JSON.stringify(results)]
  );

  try { await sendEmail({ to: await scanAlertRecipients(s.invited_by), ...teamScanEmail(s) }); } catch (e) { console.error(e); }
  try { await sendEmail({ to: s.email, ...participantScanEmail(s) }); } catch (e) { console.error(e); }
  return json({ ok: true, token: s.token });
};
