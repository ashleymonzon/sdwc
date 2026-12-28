const TZ = 'America/Los_Angeles';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tfmt = (d) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(d));
const day = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(iso));
const trange = (iso, endIso) => {
  const t = tfmt(iso);
  if (!endIso) return t;
  const e = tfmt(endIso);
  return t.split(' ')[1] === e.split(' ')[1] ? `${t.split(' ')[0]} – ${e}` : `${t} – ${e}`;
};
const when = (e) => `📅 ${esc(day(e.starts_at))}<br>⏰ ${esc(trange(e.starts_at, e.ends_at))}`;
$('#yr').textContent = new Date().getFullYear();

let EVENTS = [], PAST = [], REF = null;
const shortDate = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'long', year: 'numeric' }).format(new Date(iso));

async function loadEvents() {
  try {
    const r = await fetch('/api/events');
    const d = await r.json();
    EVENTS = d.events || []; PAST = d.past || [];
    if (d.hero) {
      let img = document.querySelector('.hero img.bg');
      if (!img) { img = document.createElement('img'); img.className = 'bg'; img.alt = ''; document.querySelector('.hero').prepend(img); }
      img.src = d.hero;
    }
  } catch { EVENTS = []; }
  if (PAST.length) {
    $('#past').style.display = '';
    $('#past-list').innerHTML = PAST.map((e) => `<figure class="past-card">
      <div class="img">${e.image_url ? `<img src="${esc(e.image_url)}" alt="" loading="lazy">` : ''}</div>
      <figcaption><b>${esc(e.title)}</b><span>${esc(shortDate(e.starts_at))}</span></figcaption></figure>`).join('');
  }
  const box = $('#event-list');
  if (!EVENTS.length) { box.innerHTML = '<p class="empty">No upcoming events right now — check back soon.</p>'; return; }
  box.innerHTML = `<div class="events-grid">${EVENTS.map((e) => `
    <article class="ev-card">
      <div class="img">${e.image_url ? `<img src="${esc(e.image_url)}" alt="" loading="lazy">` : ''}</div>
      <div class="body">
        <h3>${esc(e.title)}</h3>
        <div class="ev-meta">${when(e)}<br>📍 ${esc(e.location)}${e.cost ? `<br>💳 ${esc(e.cost)}` : ''}</div>
        ${e.description ? `<div class="ev-desc">${esc(e.description)}</div>` : ''}
        <button class="btn" onclick="openRsvp('${e.id}')">Reserve your spot</button>
      </div>
    </article>`).join('')}</div>`;
}

function openRsvp(id) {
  const e = EVENTS.find((x) => x.id === id);
  if (!e) return;
  const ref = REF && REF.event_id === id ? REF : null;
  let inviter = null;
  $('#rsvp-body').innerHTML = `
    <p class="eyebrow">Reserve your spot</p>
    <h2>${esc(e.title)}</h2>
    <div class="meta">${when(e)}<br>📍 ${esc(e.location)}${e.cost ? `<br>💳 ${esc(e.cost)}${e.payment_url ? ` · <a href="${esc(e.payment_url)}" target="_blank" rel="noopener">Pay here</a>` : ''}` : ''}</div>
    ${e.description ? `<div class="desc">${esc(e.description)}</div>` : ''}
    <form id="rsvp-form" class="uline">
      <label>Your name</label><input name="name" placeholder="Full name" required autocomplete="name">
      <label>Email</label><input name="email" type="email" placeholder="you@email.com" required autocomplete="email">
      <label>Phone <small>(optional)</small></label><input name="phone" type="tel" placeholder="(555) 123-4567" autocomplete="tel">
      ${ref ? `<p class="invited-note">💛 You were invited by <b>${esc(ref.name)}</b></p>` : `
      <label>How did you hear about this event?</label>
      <select name="heard" class="uline-select" required>
        <option value="" disabled selected>Select one</option>
        <option value="Lindsey">Lindsey</option><option value="Jen">Jen</option><option value="Ashley">Ashley</option>
        <option value="Friend">A friend</option><option value="Social">Instagram / social media</option><option value="Other">Other</option>
      </select>
      <input name="invited_other" placeholder="" style="display:none">`}
      <label class="check"><input type="checkbox" name="wants_reminders" checked> Yes, send me event updates and reminders for events I'm attending.</label>
      <label class="check"><input type="checkbox" name="subscribe"> Keep me in the loop on future events and gatherings</label>
      <button class="btn block" style="margin-top:28px">Confirm my spot</button>
      <p class="note" id="rsvp-note"></p>
    </form>`;
  $('#rsvp-bg').classList.add('open');
  const heard = document.querySelector('[name=heard]');
  if (heard) heard.onchange = () => {
    inviter = heard.value;
    const o = document.querySelector('[name=invited_other]');
    const extra = { Friend: "Friend's name (optional)", Other: 'Tell us more (optional)' }[inviter];
    o.style.display = extra ? '' : 'none'; o.placeholder = extra || ''; if (extra) o.focus();
  };
  $('#rsvp-form').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target, btn = f.querySelector('button'), note = $('#rsvp-note');
    note.className = 'note'; note.textContent = '';
    if (!ref && !inviter) { note.className = 'note err'; note.textContent = 'Please tell us how you heard about this event.'; return; }
    btn.disabled = true;
    const body = {
      event_id: e.id, name: f.name.value, email: f.email.value, phone: f.phone.value,
      wants_reminders: f.wants_reminders.checked, subscribe: f.subscribe.checked,
      invited_by: inviter, invited_other: f.invited_other ? f.invited_other.value : '', ref: ref ? REF.id : null,
    };
    try {
      const r = await fetch('/api/rsvp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Something went wrong.');
      $('#rsvp-body').innerHTML = `<p class="eyebrow">You're in</p><h2>See you there, ${esc(body.name.split(' ')[0])}!</h2>
        <p class="desc" style="margin-top:14px">Your spot at <b>${esc(e.title)}</b> is confirmed. A confirmation email is on its way to ${esc(body.email)}.</p>
        <button class="btn block" onclick="closeRsvp()">Done</button>`;
    } catch (err) { note.className = 'note err'; note.textContent = err.message; btn.disabled = false; }
  };
}
function closeRsvp() { $('#rsvp-bg').classList.remove('open'); }
$('#rsvp-bg').addEventListener('click', (e) => { if (e.target.id === 'rsvp-bg') closeRsvp(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeRsvp(); });
document.querySelectorAll('.links a').forEach((a) => a.addEventListener('click', () => $('.links').classList.remove('open')));

$('#join').onsubmit = async (ev) => {
  ev.preventDefault();
  const f = ev.target, note = $('#join-note');
  note.className = 'note'; note.textContent = '';
  try {
    const r = await fetch('/api/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ first_name: f.first_name.value, email: f.email.value }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Something went wrong.');
    f.reset(); note.textContent = "You're on the list! We'll let you know when new events drop.";
  } catch (err) { note.className = 'note err'; note.textContent = err.message; }
};

// Friend links: /?event=<id>&ref=<id> opens that event's RSVP form
(async () => {
  await loadEvents();
  const qs = new URLSearchParams(location.search);
  let evId = qs.get('event');
  const refId = qs.get('ref');
  if (refId) {
    try { const r = await fetch('/api/rsvp?ref=' + encodeURIComponent(refId)); if (r.ok) { REF = { id: refId, ...(await r.json()) }; evId ||= REF.event_id; } } catch {}
  }
  if (!evId) return;
  if (EVENTS.some((x) => x.id === evId)) { document.getElementById('events').scrollIntoView(); openRsvp(evId); }
})();
