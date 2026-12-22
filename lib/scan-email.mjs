import { esc, siteUrl, fmtStamp } from './core.mjs';
import { waistInches } from './scoring.mjs';

const box = (inner) => `<div style="background:#F5F3EF;border-radius:10px;padding:16px 18px;margin:8px 0 18px;font-size:14px;line-height:1.7">${inner}</div>`;
const h = (t) => `<h3 style="font-size:15px;margin:18px 0 6px">${t}</h3>`;
const li = (arr) => `<ul style="margin:0;padding-left:20px">${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;

export function inviterLabel(s) {
  return s.invited_by === 'Other' ? `Other: ${s.invited_other || ''}`.trim() : s.invited_by || '—';
}

export function allAnswersRows(a) {
  const w = waistInches(a);
  const j = (x) => (x && x.length ? x.join(', ') : '—');
  return [
    ['Biological sex', a.sex], ['Age', a.age], ['Height', `${a.height_ft} ft ${a.height_in || 0} in`],
    ['Weight', `${a.weight_lb} lbs`], ['Waist', `${w.value} in${w.estimated ? ' (estimated)' : ''}`],
    ['Energy crashes after meals', a.crashes], ['Hungry again within 1–2 hours', a.hungry],
    ['Sugar/carb cravings', a.cravings], ['Shaky if skipping a meal', a.shaky],
    ['Exercise days per week', a.exercise], ['Sleep quality', a.sleep], ['Gain weight first', a.gain_first],
    ['Feelings', j(a.feelings)], ['Other symptoms', a.other_symptoms || '—'], ['Life impact', j(a.impact)],
    ['Goals', j(a.goals)], ['Other goal', a.other_goal || '—'], ['Readiness', `${a.readiness}/10`],
  ];
}

function resultsGrid(r) {
  const cell = (label, val) => `<td style="padding:8px 10px;vertical-align:top;width:50%"><div style="font-size:10px;letter-spacing:1px;color:#888;text-transform:uppercase">${label}</div><div style="font-size:14px;font-weight:700">${val}</div></td>`;
  return `<table style="width:100%;border-collapse:collapse">
<tr>${cell('Health score', `${r.healthScore}/100`)}${cell('Metabolic age', `${r.metabolicAge} (actual ${r.actualAge})`)}</tr>
<tr>${cell('Est. body fat', `${r.bodyFatRange[0]}% – ${r.bodyFatRange[1]}%`)}${cell('Visceral fat', `${r.visceral} (ratio ${r.whtr})`)}</tr>
<tr>${cell('Fat burn', `${r.fatBurn}/10`)}${cell('BMR', `${r.bmr.toLocaleString()} cal`)}</tr></table>`;
}

function pathText(r) {
  const p = r.pathForward;
  return `Based on your responses, if you want to ${esc(p.goal)}${p.feeling ? ` and overcome ${esc(p.feeling)}` : ''}, restoring metabolic balance may be the key to unlocking better energy, improved fat metabolism, and long-term health.`;
}

// Email to Ashley, Lindsey, Jen
export function teamScanEmail(s) {
  const a = s.answers, r = s.results;
  const first = s.full_name.split(' ')[0];
  const digits = String(s.phone || '').replace(/\D/g, '');
  const reportUrl = `${siteUrl()}/report?t=${s.token}&team=1`;
  const html = `<!doctype html><html><body style="margin:0;background:#fff;font-family:Helvetica,Arial,sans-serif;color:#2B2B2B">
<div style="max-width:560px;margin:0 auto;padding:24px;border:1px solid #E8E2D6;border-radius:8px">
<h2 style="font-size:18px;margin:0 0 14px">New metabolic scan: ${esc(s.full_name)}</h2>
${h('Contact')}${box(`<b>${esc(s.full_name)}</b><br>
<b>Phone:</b> ${digits ? `<a href="tel:${digits}">${esc(s.phone)}</a>` : '—'} (prefers ${esc(s.contact_pref || '—')})<br>
<b>Email:</b> <a href="mailto:${esc(s.email)}">${esc(s.email)}</a><br>
<b>Invited by:</b> ${esc(inviterLabel(s))}<br>
<b>Readiness:</b> ${esc(a.readiness)}/10<br>
<b>Submitted:</b> ${esc(fmtStamp(s.created_at))}<br>
<b>Follow-up OK:</b> ${s.consent ? 'Yes' : 'No'}
${digits ? `<div style="margin-top:12px"><a href="sms:${digits}" style="display:inline-block;background:#4A5E4A;color:#fff;text-decoration:none;padding:8px 18px;border-radius:999px;font-size:13px;font-weight:600">Text ${esc(first)}</a></div>` : ''}`)}
${h('Results')}${box(resultsGrid(r))}
${h('Fat Burn Efficiency')}${box(`<b>${r.fatBurn}/10</b><br>${esc(r.fatBurnText)}`)}
${h('What They Told Us')}${box(li((a.feelings || []).filter((f) => f !== 'None of the above').length ? a.feelings : ['None of the above']))}
${h('Top Metabolic Priority')}${box(`<b style="color:#4A5E4A">${esc(r.priority.title)}</b><br>${esc(r.priority.why)}<br>Focusing here can help support:${li(r.priority.bullets)}`)}
${h('Path Forward')}${box(pathText(r))}
${h('All Answers')}${box(allAnswersRows(a).map(([k, v]) => `<b>${k}:</b> ${esc(v)}`).join('<br>'))}
${h('Their Vision')}${box(`<b>Where they'd like to be:</b> ${esc(a.vision || '—')}<br><br><b>Why it matters:</b> ${esc(a.why || '—')}`)}
<p style="margin:18px 0 0"><a href="${reportUrl}&pdf=1" style="display:inline-block;background:#4A5E4A;color:#fff;text-decoration:none;padding:10px 20px;border-radius:999px;font-size:13px;font-weight:600">⤓ Download PDF report</a>
&nbsp; <a href="${reportUrl}" style="color:#4A5E4A;font-size:13px">View online</a></p>
</div></body></html>`;
  return { subject: `New scan: ${s.full_name} (invited by ${inviterLabel(s)}) — who knows them?`, html };
}

// Email to the person who took the scan
export function participantScanEmail(s) {
  const r = s.results;
  const first = s.full_name.split(' ')[0];
  const reportUrl = `${siteUrl()}/report?t=${s.token}`;
  const html = `<!doctype html><html><body style="margin:0;background:#fff;font-family:Helvetica,Arial,sans-serif;color:#2B2B2B">
<div style="max-width:560px;margin:0 auto;padding:40px 24px">
<h1 style="font-family:Georgia,'Times New Roman',serif;font-size:28px;margin:0 0 14px">Your metabolic report is ready, ${esc(first)}!</h1>
<p style="font-size:16px;line-height:1.6">Thanks for taking the scan. Here's a quick look at your results:</p>
${box(resultsGrid(r))}
<p style="font-size:15px;line-height:1.6"><b>Your top priority:</b> ${esc(r.priority.title)}. ${esc(r.priority.why)}</p>
<p style="margin:24px 0"><a href="${reportUrl}" style="display:inline-block;background:#4A5E4A;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px;font-size:14px;font-weight:600">See my full report</a>
&nbsp; <a href="${reportUrl}&pdf=1" style="color:#4A5E4A;font-size:14px">Download PDF</a></p>
<p style="font-size:15px;line-height:1.6">Questions about your results? Just reply to this email.<br><br>San Diego Wellness Collective</p>
<p style="font-size:12px;color:#888;margin-top:28px">This metabolic scan provides estimated health indicators based on self-reported answers and is not a medical diagnosis.</p>
</div></body></html>`;
  return { subject: 'Your Metabolic Report — San Diego Wellness Collective', html };
}
