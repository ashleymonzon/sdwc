// One-page "report card" used for PDF downloads (single report and batch)
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ring = (val, max, label, text, color) => {
    const r = 38, c = 2 * Math.PI * r, frac = Math.max(0, Math.min(1, val / max));
    return `<div class="gauge"><svg viewBox="0 0 92 92"><circle cx="46" cy="46" r="${r}" fill="none" stroke="#EEE9E0" stroke-width="6"/>
      <circle cx="46" cy="46" r="${r}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${c * frac} ${c}" transform="rotate(-90 46 46)"/>
      <text x="46" y="${text.sub ? 47 : 52}" text-anchor="middle" font-family="Playfair Display, Georgia, serif" font-size="20" fill="${color}">${text.main}</text>
      ${text.sub ? `<text x="46" y="60" text-anchor="middle" font-family="Inter, sans-serif" font-size="8" fill="#888">${text.sub}</text>` : ''}</svg>
      <div class="lbl">${label}</div></div>`;
  };
  const scoreColor = (s) => (s >= 70 ? '#4A5E4A' : s >= 45 ? '#C98A2B' : '#B4412F');

  function build(d, team) {
    const R = d.results;
    const visColor = R.visceral.startsWith('High') ? ['#FBE3E0', '#B4412F'] : R.visceral.startsWith('Moderate') ? ['#FBEFD9', '#A86E14'] : ['#E2F0E4', '#3E7A4C'];
    const feelings = (d.feelings || []).filter((f) => f !== 'None of the above');
    const p = R.pathForward;
  const li = (a) => `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  const dateOnly = String(d.submitted).split(',').slice(0, 2).join(',');
  return `
    <div class="hd"><div class="brand">San Diego Wellness Collective</div>
      <h1>Metabolic Report</h1>
      <div class="who"><b>${esc(d.name)}</b> · ${esc(dateOnly)}${team ? ` · Invited by ${esc(d.invited)}` : ''}</div></div>
    <div class="pc vision"><h3>${team ? 'Their Vision' : 'Your Vision'}</h3>
      <div class="vq">“${esc(d.vision || '—')}”</div>
      <p style="margin:4px 0 0"><b>Why it matters:</b> ${esc(d.why || '—')}</p></div>
    <div class="top">
      <div class="pc gauges">
        ${ring(R.healthScore, 100, 'Health score', { main: R.healthScore, sub: 'of 100' }, scoreColor(R.healthScore))}
        ${ring(R.bodyFat, 50, 'Body fat', { main: R.bodyFat + '%' }, '#B4412F')}
        ${ring(R.fatBurn, 10, 'Fat burn', { main: R.fatBurn, sub: 'of 10' }, scoreColor(R.fatBurn * 10))}
        ${ring(+d.readiness || 0, 10, 'Readiness', { main: d.readiness ?? '—', sub: 'of 10' }, '#4A5E4A')}
      </div>
      <div class="tiles">
        <div class="tile" style="background:#FDF8EC"><div class="k">Metabolic age</div><div class="v" style="color:#B4412F">${R.metabolicAge}</div><div class="s">Actual age: ${R.actualAge}</div></div>
        <div class="tile" style="background:#EEF7F0"><div class="k">Visceral fat</div><span class="pill" style="background:${visColor[0]};color:${visColor[1]}">${esc(R.visceral)}</span><div class="s">Waist-to-height ${R.whtr}</div></div>
        <div class="tile" style="background:#EDF3FB"><div class="k">BMR</div><div class="v" style="color:#2F5BA8">${R.bmr.toLocaleString()} cal</div><div class="s">Basal metabolic rate</div></div>
        <div class="tile" style="background:#F3EFFB"><div class="k">Est. body fat</div><div class="v" style="color:#6A3FB5">${R.bodyFatRange[0]}–${R.bodyFatRange[1]}%</div><div class="s">Based on height and waist</div></div>
      </div>
    </div>
    <div class="pc"><div style="display:flex;justify-content:space-between"><h3>Fat Burn Efficiency</h3><span style="font-family:'Playfair Display',Georgia,serif">${R.fatBurn}/10</span></div>
      <div class="bar"><span style="width:${R.fatBurn * 10}%"></span></div><p class="muted" style="margin:0">${esc(R.fatBurnText)}</p></div>
    <div class="cols">
      <div class="stack">
        <div class="pc told"><h3>${team ? 'What They Told Us' : 'What You Told Us'}</h3>${feelings.length ? `${li(feelings)}<p class="muted" style="margin:0">These signals can show up long before more serious metabolic issues develop.</p>` : `<p style="margin:0">No common warning signs flagged.</p>`}</div>
        <div class="pc"><h3>The Metabolic Reset</h3><p>Eating less rarely fixes a dysregulated metabolism. A structured reset helps:</p>
          ${li(['stabilize blood sugar', 'protect lean muscle', 'retrain fat metabolism', 'reduce visceral fat'])}
          <p class="muted" style="margin:0">Once metabolism is synchronized, many people feel steadier energy and fewer cravings: <b>Metabolic Synchronization</b>.</p></div>
      </div>
      <div class="stack">
        <div class="pc"><h3>Top Metabolic Priority</h3><div class="prio">${esc(R.priority.title)}</div><p>${esc(R.priority.why)}</p><p style="margin:0">Focusing here can help support:</p>${li(R.priority.bullets)}</div>
        <div class="pc"><h3>Personalized Path Forward</h3><p>Based on ${team ? 'their' : 'your'} responses, to <b>${esc(p.goal)}</b>${p.feeling ? ` and overcome <b>${esc(p.feeling)}</b>` : ''}, restoring metabolic balance may be the key to better energy, improved fat metabolism, and long-term health.</p></div>
      </div>
    </div>
    <div class="pc" style="margin-top:8px"><h3>All Answers</h3><div class="answers">${d.answers.map(([k, v]) => `<div>${esc(k)}: ${esc(v)}</div>`).join('')}</div></div>
    <div class="foot">This metabolic scan provides estimated health indicators based on self-reported answers and is not a medical diagnosis.</div>`;
  }

  // Shrink just enough to fit one letter page (7.7in x 10.2in inside 0.4in margins)
  function fit(el) {
    const W = 7.7 * 96, H = 10.2 * 96 - 4;
    let z = 1;
    for (let i = 0; i < 4; i++) {
      el.style.zoom = 1; el.style.width = (W / z) + 'px';
      const h = el.scrollHeight * z;
      if (h <= H) break;
      z = Math.max(0.55, z * H / h);
    }
    el.style.zoom = z;
  }

  window.ReportCard = { build, fit };
})();
