import { askCode, call, flush, pay, PREVIEW } from './store.js?v=20261227132448';
import qrcode from './qrcode.min.js?v=20261227132448';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const mem = { get(k) { try { return localStorage.getItem('brow.' + k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem('brow.' + k) : localStorage.setItem('brow.' + k, v); } catch { /* private mode */ } } };
const NAMES = { christmas2026: 'Family Christmas', thanksgiving: 'Thanksgiving', christmas: 'Christmas 2027' };
const theme = e => e === 'thanksgiving' ? 'thanksgiving' : 'christmas';
const MONTHS = 'January February March April May June July August September October November December'.split(' ');
const TICK = '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M2 7.5 5.5 11 12 3.5"/></svg>';
const DATES = { christmas2026: { date: '2027-01-09', start: '11:00' }, thanksgiving: { date: '2027-11-20', start: '12:00' }, christmas: { date: '2027-12-18', start: '11:00' } };

let S = null, code = null, me = mem.get('hh'), ev = 'christmas2026', scene = null, match = null, amount = 20, editing = false, armed = null, lastBtn = null, editMenu = false, sharing = false;
const toTop = () => scrollTo({ top: 0, behavior: 'instant' }), drafts = new Map();

/* ---------- helpers ---------- */
const upcoming = () => { const l = Object.keys(NAMES).filter(e => daysTo(day(info(e).date)) >= -2).sort((a, b) => info(a).date < info(b).date ? -1 : 1); return l.length ? l : ['christmas']; };
// names for the January 9 Christmas are their own hat; Thanksgiving is where the next Christmas gets drawn
const pool = () => ev === 'christmas2026' ? 'christmas2026' : 'christmas';
const hat = () => S.gifts.filter(g => g.event === pool());
const drawn = () => S.drawn.includes(pool());
const info = (e = ev) => ({ ...DATES[e], ...(S?.settings?.[e] || {}) });
const day = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const long = iso => day(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const short = iso => day(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
const daysTo = d => { const n = new Date(); return Math.round((d - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5); };
const clock = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); if (h === 12 && !m) return 'noon'; return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'a.m.' : 'p.m.'}`; };
const hh = id => S.households.find(h => h.id === id);
const nm = id => esc(hh(id)?.name || 'Someone');
const mine = (list, e = ev) => list.filter(x => me && x.hh === me && (!x.event || x.event === e));
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const money = n => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const safeUrl = u => /^https:\/\/[^\s"'<>]+$/.test(u || '') ? u : null;
let toastT; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3400); }

async function act(action, p = {}, done, form) {
  const btns = form ? $$('button', form) : [], hot = lastBtn; btns.forEach(b => b.disabled = true); hot?.classList.add('busy');
  try {
    const r = await call(code, action, { hh: me, ...p });
    S = r; if (form) $$('[id]', form).forEach(i => drafts.delete(i.id));
    render(); if (done) toast(done); flush(); return r;
  } catch (e) { toast(e.message); btns.forEach(b => b.disabled = false); return null; }
  finally { hot?.classList.remove('busy'); }
}
// taps that should feel instant: change the page first, then tell the server, and put it back if the server says no
let seq = 0;
async function quick(action, p, change, done) {
  const before = S, n = ++seq; S = structuredClone(S); change(S); render(); if (done) toast(done);
  try { const r = await call(code, action, { hh: me, ...p }); if (n === seq) { const was = JSON.stringify(S); S = r; if (JSON.stringify(r) !== was) render(); } flush(); return r; } catch (e) { if (n === seq) { S = before; render(); } toast(e.message); return null; }
}
// host edits typed straight into a list: save without redrawing under their fingers
async function silent(action, p) { try { S = await call(code, action, { hh: me, ...p }); flush(); toast('Saved'); } catch (e) { toast(e.message); render(); } }

/* ---------- household picker ---------- */
const contactFields = c => `<div class="field"><label for="hEmail">Email</label><input id="hEmail" type="email" autocomplete="email" maxlength="120" required value="${esc(c?.email)}"></div><div class="field"><label for="hPhone">Cell number <span class="opt">(optional)</span></label><input id="hPhone" type="tel" autocomplete="tel" maxlength="30" value="${esc(c?.phone)}"></div><label class="check small" ${S.settings.sms?.on ? '' : 'hidden'}><input type="checkbox" id="hSms" ${c?.sms_ok ? 'checked' : ''}><span>Text us Brow Family event reminders and updates. Up to 2 a day near an event. Message and data rates may apply. Reply STOP to opt out, HELP for help. <a href="texts.html" target="_blank">Privacy and terms</a>.</span></label>`;
const contactValues = () => ({ email: $('#hEmail').value.trim(), phone: $('#hPhone').value.trim(), sms_ok: $('#hSms').checked && !!$('#hPhone').value.trim() });
function openBox(html, res) {
  const box = $('#whoBox'); box.innerHTML = html; box.setAttribute('aria-labelledby', 'whoT');
  const finish = v => { box.onclose = null; if (box.open) box.close(); box.innerHTML = ''; res(v); };
  box.onclose = () => finish(false); box.onclick = e => { if (e.target === box) finish(false); };
  if (!box.open) box.showModal(); return { box, finish };
}
const use = id => { me = id; mem.set('hh', id); };
function pickHousehold() {
  return new Promise(res => {
    const list = S.households;
    const { box, finish } = openBox(`<h3 id="whoT">${list.length ? 'Which household are you?' : 'Pull up a chair'}</h3>${list.length ? `<div class="names">${list.map(h => `<button data-id="${esc(h.id)}">${esc(h.name)}</button>`).join('')}</div>` : ''}
      <form class="stack" style="margin-top:18px"><div class="field"><label for="newHH">${list.length ? 'Not on the list? Name for your place card' : 'Name for your place card'}</label><input id="newHH" maxlength="60" minlength="2" placeholder="The Smith family" required></div>${contactFields()}<button class="cta">Make our place card</button></form>`, res);
    box.onclick = async e => { e.stopPropagation(); const b = e.target.closest('[data-id]'); if (e.target === box) return finish(false); if (!b) return; use(b.dataset.id); await act('state'); finish(true); };
    $('form', box).onsubmit = async e => { e.preventDefault(); const r = await act('household', { hh: null, name: $('#newHH').value.trim(), ...contactValues() }, null, e.target); if (r) { use(r.hh); render(); finish(true); } };
  });
}
function details() {
  return new Promise(res => {
    const h = hh(me), { box, finish } = openBox(`<h3 id="whoT">How do we reach you?</h3><form class="stack" style="margin-top:18px"><div class="field"><label for="hName">Place card name</label><input id="hName" maxlength="60" minlength="2" required value="${esc(h.name)}"></div>${contactFields(S.contacts[me])}<label class="check small"><input type="checkbox" id="hMail" ${S.contacts[me]?.email_ok === false ? '' : 'checked'}><span>Email us confirmations and reminders</span></label><button class="cta">Save our details</button><button type="button" class="link" id="swap">We're a different household</button></form>`, res);
    $('#swap').onclick = async () => { box.onclose = null; res(await pickHousehold()); };
    $('form', box).onsubmit = async e => { e.preventDefault(); if (await act('household', { name: $('#hName').value.trim(), ...contactValues(), email_ok: $('#hMail').checked }, 'Details saved', e.target)) finish(true); };
  });
}
// an answer never waits on an email; pass true only where someone has to be able to reach them
const ensure = async contact => (me && hh(me) || await pickHousehold()) && (!contact || hh(me).reachable || details());

/* ---------- guided RSVP: a sheet over the table, both holidays at once ---------- */
const onboard = async () => { if (await ensure() && !S.rsvps.some(r => r.hh === me)) flow(); };
const coming2 = () => upcoming().some(e => !off(e).includes('menu') && S.rsvps.some(r => r.hh === me && r.event === e && r.status !== 'no'));
function flow(step = 'seats') {
  const box = $('#flow'), coming = upcoming().filter(e => S.rsvps.some(r => r.hh === me && r.event === e && r.status !== 'no')), bed = S.rsvps.some(r => r.hh === me && r.need_bed && r.status !== 'no');
  const order = ['seats', ...(coming.length && (!hh(me).reachable || step === 'contact') ? ['contact'] : []), ...(step === 'seats' || coming.some(e => !off(e).includes('menu')) ? ['dish'] : []), ...(bed ? ['bed'] : []), ...(sharing ? ['have'] : []), 'done'], at = order.indexOf(step), next = () => flow(order[at + 1]);
  const count = (id, l, v) => `<div class="field"><label for="${id}">${l}</label><div class="count"><button type="button" data-step="-1" aria-label="Fewer ${l.toLowerCase()}">&minus;</button><input id="${id}" type="number" inputmode="numeric" min="0" max="40" value="${v}"><button type="button" data-step="1" aria-label="More ${l.toLowerCase()}">+</button></div></div>`;
  const view = {
    seats: () => `<h3 id="flowT">Who's coming?</h3><form class="stack">${upcoming().map((e, n) => `<fieldset><legend>${NAMES[e]}, ${short(info(e).date)}</legend><div class="picks">${[['yes', "We're in"], ['maybe', 'Maybe'], ['no', "Can't"]].map(([v, l]) => `<label><input type="radio" name="f-${e}" value="${v}" ${v === 'yes' && !n ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>`).join('')}<div class="pair">${count('fA', 'Adults', 2)}${count('fK', 'Kids', 0)}</div><fieldset><legend>Staying the night?</legend><div class="picks">${[['none', "We're set"], ['need', 'Need a room'], ['have', 'Have a room to share']].map(([v, l], n) => `<label><input type="radio" name="f-stay" value="${v}" ${n ? '' : 'checked'}>${l}</label>`).join('')}</div></fieldset><div class="field"><label for="fDiet">Allergies or food notes</label><input id="fDiet" maxlength="200"></div><button class="cta">Save our seats</button></form>`,
    dish: () => { const evs = coming.filter(e => !off(e).includes('menu')), yours = e => S.dishes.filter(d => d.event === e && d.hh === me), all = evs.length && evs.every(e => auto(e));
      return `<h3 id="flowT">${all ? "You're bringing" : 'What can you bring?'}</h3>${evs.map(e => `<h4>${NAMES[e]}</h4>${auto(e) ? yours(e).map(d => `<div class="given"><strong>${esc(d.name)}</strong><button class="link" data-swap="${esc(d.id)}">Swap it</button></div>`).join('') || '<p>Every dish is covered. Just bring yourselves.</p>' : `<div class="chips">${S.dishes.filter(d => d.event === e && (!d.hh || d.hh === me)).map(d => `<button aria-pressed="${d.hh === me}" data-id="${esc(d.id)}">${esc(d.name)}</button>`).join('')}</div>`}`).join('')}<button class="cta wide" data-next>${all || S.dishes.some(d => d.hh === me) ? 'Next' : 'Decide later'}</button>`; },
    bed: () => `<h3 id="flowT">Pick a room</h3>${S.rooms.filter(r => coming.includes(r.event) && (!r.guest || r.guest === me) && r.hh !== me).map(r => `<button class="bed" data-room="${esc(r.id)}" aria-pressed="${r.guest === me}"><b>${nm(r.hh)}, sleeps ${r.sleeps}</b><span>${NAMES[r.event]}. ${esc(r.area)}${r.note ? `. ${esc(r.note)}` : ''}</span></button>`).join('') || '<p>No rooms posted yet. Your name is on the list, and everyone local can see you need one.</p>'}<button class="cta wide" data-next>Next</button>`,
    have: () => `<h3 id="flowT">Share your rooms</h3><form class="stack" data-kind="have"><div class="pair">${count('fR', 'Rooms', 1)}${count('fS', 'Each sleeps', 2)}</div><div class="field"><label for="fArea">Part of town</label><input id="fArea" maxlength="80" minlength="2" placeholder="Southwest Fort Wayne" required></div><button class="cta">Post our rooms</button></form>`,
    contact: () => `<h3 id="flowT">Your seats are saved</h3><p style="margin-bottom:16px">Where should we send the plan and any changes?</p><form class="stack" data-kind="contact">${contactFields(S.contacts[me])}<button class="cta">Send it here</button></form>`,
    done: () => `<h3 id="flowT">${coming.length ? 'Your place is set' : "We'll miss you"}</h3><p>${coming.length ? `You're on the list for ${coming.map(e => NAMES[e]).join(' and ')}. ${hh(me).reachable ? 'A confirmation is headed to your email.' : ''}` : 'If plans change, come back and grab a chair.'}</p><div class="stack" style="margin-top:18px">${(() => { const has = k => !off().includes(k), o = [coming.length && has('gifts') && ['gifts', 'Join the gift exchange'], ['share', 'Invite family'], coming.length && has('fund') && ['fund', 'Chip in'], !coming.length && has('cards') && ['cards', 'See the birthday chain']].filter(Boolean); return o.map(([k, l], n) => `<button class="cta ${n ? 'plain' : ''}" data-to="${k}">${l}</button>`).join(''); })()}</div>`,
  };
  const keep = box.scrollTop, same = box.dataset.at === step; box.dataset.at = step;
  box.innerHTML = `<div class="bar"><div class="dots" role="img" aria-label="Step ${at + 1} of ${order.length}">${order.map((_, i) => `<i class="${i <= at ? 'on' : ''}"></i>`).join('')}</div><button class="x" data-x aria-label="Close">&times;</button></div>${view[step]()}`;
  if (!box.open) { setTab('plan'); toTop(); document.body.classList.add('flowing'); scene?.setSheet(true); box.showModal(); }
  box.scrollTop = same ? keep : 0;
  box.onclose = () => { document.body.classList.remove('flowing'); scene?.setSheet(false); delete box.dataset.at; };
  box.onclick = async e => {
    e.stopPropagation(); // the sheet redraws itself, so the page handler must never see these taps
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if ('x' in d) return box.close();
    if ('next' in d) return next();
    if (d.to) { box.close(); return go(d.to); }
    if (d.step) { const i = $('input', b.parentElement); i.value = Math.max(0, Math.min(40, Number(i.value || 0) + +d.step)); return; }
    if (d.swap) { b.classList.add('busy'); await act('swap', { id: d.swap }); return flow('dish'); }
    if (d.id) { const on = b.getAttribute('aria-pressed') !== 'true'; quick('claim', { id: d.id, on }, s => { s.dishes.find(x => x.id === d.id).hh = on ? me : null; }); return flow('dish'); }
    if (d.room) { b.disabled = true; b.classList.add('busy'); await act('room', { id: d.room, do: b.getAttribute('aria-pressed') === 'true' ? 'free' : 'take' }); return flow('bed'); }
  };
  const f = $('form', box); if (f) f.onsubmit = async e => {
    e.preventDefault(); lastBtn = $('.cta', f);
    if (f.dataset.kind === 'contact') { const after = order[at + 1]; if (await act('household', { name: hh(me).name, ...contactValues() }, null, f)) flow(after); return; }
    if (f.dataset.kind === 'have') { const n = Math.min(6, Math.max(1, num('fR'))); for (let i = 0; i < n; i++) if (!await act('add_room', { event: coming[0] || ev, sleeps: Math.max(1, num('fS')), area: $('#fArea').value.trim(), nights: nights() }, null, i === n - 1 ? f : null)) return; sharing = false; return flow('done'); }
    const a = num('fA'), k = num('fK'), want = upcoming().map(x => [x, $(`input[name=f-${x}]:checked`, f)?.value]).filter(x => x[1]), any = want.some(x => x[1] !== 'no'); if (any && a + k < 1) return toast('Add at least one person.');
    const base = { adults: a, kids: k, need_bed: $('input[name=f-stay]:checked', f).value === 'need', diet: val('fDiet') };
    sharing = $('input[name=f-stay]:checked', f).value === 'have';
    if (!await act('rsvp_all', { ...base, list: want.map(([event, status]) => ({ event, status })) }, null, f)) return;
    if (!any) return flow('done'); setEvent(want.find(x => x[1] !== 'no')[0]); flow(!hh(me).reachable ? 'contact' : coming2() ? 'dish' : 'done');
  };
}

// Venmo opens with the amount and note already filled in
function payUrl(n) { const u = safeUrl(S.settings.pay?.url); if (!u) return null; const v = u.match(/^https:\/\/(?:www\.)?venmo\.com\/(?:u\/)?([\w-]+)\/?$/); return v ? `https://venmo.com/${v[1]}?txn=pay&amount=${Number(n).toFixed(2)}&note=${encodeURIComponent(`Brow ${NAMES[ev]}`)}` : u; }
const payName = () => S.settings.pay?.label || 'the family link';

/* ---------- sections ---------- */
const V = {
  steps() {
    const list = todo(); return `${PREVIEW ? '<p style="max-width:1080px;margin:0 auto 6px">Preview with sample families. Nothing here is saved.</p>' : ''}<ol>${list.map(t => `<li class="${t.done ? 'done' : ''}"><a href="#${t.to}"><i>${t.done ? TICK : ''}</i><span>${t.label}${t.done ? '<span class="skip"> done</span>' : ''}</span></a></li>`).join('')}</ol>`;
  },
  rsvp() {
    const all = S.rsvps.filter(r => r.event === ev), yes = all.filter(r => r.status === 'yes'), r = mine(all)[0], prev = r || S.rsvps.find(x => x.hh === me) || { adults: 2, kids: 0 };
    const heads = yes.reduce((n, x) => n + x.adults + x.kids, 0);
    const left = `<div><h2>${NAMES[ev]} seats</h2>${heads ? `<span class="tally">${heads}</span><p>${heads === 1 ? 'person' : 'people'} coming so far, ${plural(yes.reduce((n, x) => n + x.kids, 0), 'kid')} included</p>
      <ul class="guests">${yes.map(x => `<li><span>${nm(x.hh)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span><b>${x.adults + x.kids}</b></li>`).join('')}${all.filter(x => x.status === 'maybe').map(x => `<li><span>${nm(x.hh)}</span><span>Maybe</span></li>`).join('')}</ul>
` : '<p class="lede">The table is wide open. Be the first household to pull up a chair.</p>'}</div>`;
    if (r && !editing) {
      const o = upcoming().find(e => !mine(S.rsvps, e)[0]);
      return `<div class="split">${left}<div class="saved"><strong>${r.status === 'yes' ? `You're in. ${plural(r.adults + r.kids, 'seat')} saved.` : r.status === 'maybe' ? 'You are down as a maybe.' : `We'll miss you at ${NAMES[ev]}.`}</strong>
        ${r.diet ? `<p>Food notes: ${esc(r.diet)}</p>` : ''}<div class="row">${!o ? '' : `<button class="cta" data-ev="${o}" data-go="rsvp">Save seats for ${NAMES[o]}</button>`}${r.status !== 'no' ? '<button class="cta plain" data-do="ics">Add to calendar</button>' : ''}</div><button class="link" data-do="edit">Change our answer</button></div></div>`;
    }
    const st = r?.status || 'yes', cnt = (id, label, v) => `<div class="field"><label for="${id}">${label}</label><div class="count"><button type="button" data-step="-1" aria-label="Fewer ${label.toLowerCase()}">&minus;</button><input id="${id}" type="number" inputmode="numeric" min="0" max="40" value="${v}"><button type="button" data-step="1" aria-label="More ${label.toLowerCase()}">+</button></div></div>`;
    return `<div class="split">${left}<form class="stack" data-form="rsvp">
      <fieldset><legend>Coming on ${short(info().date)}?</legend><div class="picks">${[['yes', "We're coming"], ['maybe', 'Maybe'], ['no', "Can't make it"]].map(([v, l]) => `<label><input type="radio" name="status" id="st-${v}" value="${v}" ${st === v ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
      <div class="pair">${cnt('adults', 'Adults', prev.adults)}${cnt('kids', 'Kids', prev.kids)}</div>
      <div class="field"><label for="diet">Allergies or food notes</label><input id="diet" maxlength="200" value="${esc(prev.diet)}"></div>
      <label class="check"><input type="checkbox" id="need_bed" ${prev.need_bed ? 'checked' : ''}>We need a room for the night</label>
      <div class="field"><label for="note">Anything else?</label><input id="note" maxlength="300" placeholder="Running late, bringing the dog" value="${esc(r?.note)}"></div>
      <button class="cta">Save our seats</button></form></div>`;
  },
  day() {
    const i = info(), d = day(i.date), offers = S.votes.filter(v => v.event === ev && v.option === 'host'), off = offers.some(v => v.hh === me), q = encodeURIComponent(i.address || '');
    const plan = (i.plan || '').split('\n').filter(x => x.trim()).map(l => { const m = l.match(/^(\d{1,2}(?::\d\d)?(?:\s?[ap]\.?m\.?)?)\s+(.*)$/i); return m ? `<li><b>${esc(m[1])}</b><span>${esc(m[2])}</span></li>` : `<li><b></b><span>${esc(l)}</span></li>`; }).join('');
    return `<div class="split"><div><h2>When and where</h2></div><div class="day">
      <div class="leaf"><div class="pad"><b>${MONTHS[d.getMonth()].slice(0, 3)}</b><span>${d.getDate()}</span></div><div><h3>${long(i.date)}</h3><p>${i.start ? `Come any time after ${clock(i.start)}` : ''}</p><button class="link" data-do="ics">Add to calendar</button></div></div>
      <div><h3>${i.host ? `At ${esc(i.host)}` : i.address ? 'The house' : 'The house is still up for grabs'}</h3>${i.address ? `<address class="pre">${esc(i.address)}</address>${i.notes ? `<p class="pre" style="margin-top:10px">${esc(i.notes)}</p>` : ''}<div class="row"><a class="cta" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${q}">Directions in Google Maps</a><a class="cta plain" target="_blank" rel="noopener" href="https://maps.apple.com/?daddr=${q}">Apple Maps</a></div>`
        : `<p style="margin-top:8px">${offers.length ? `${offers.map(v => nm(v.hh)).join(', ')} offered to host.` : 'Got room for everyone? Raise your hand.'} Directions show up here once a house is picked.</p><div class="row"><button class="cta ${off ? 'plain' : ''}" data-do="host">${off ? 'Take back our offer' : 'We can host'}</button></div>`}</div>
      ${plan ? `<div><h3>How the day goes</h3><ul class="plan">${plan}</ul></div>` : ''}</div></div>`;
  },
  rooms() {
    const all = S.rooms.filter(r => r.event === ev), open = all.filter(r => !r.guest), beds = open.reduce((n, r) => n + r.sleeps, 0), took = new Set(all.map(r => r.guest)), need = S.rsvps.filter(r => r.event === ev && r.need_bed && r.status !== 'no' && !took.has(r.hh));
    const reach = id => { const c = S.contacts[id]; if (!c) return ''; const t = (c.phone || '').replace(/[^\d+]/g, ''); return `<p class="reach">${c.phone ? `<a href="tel:${esc(t)}">${esc(c.phone)}</a>` : ''}${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}</p>`; };
    return `<div class="split"><div><h2>Rooms for the night</h2><p class="lede">${open.length ? `${plural(open.length, 'room')} open, sleeping ${beds}. Skip the hotel and stay with family.` : 'Live close by? Post a guest room, a pullout or a stretch of basement floor.'}</p>${need.length ? `<p class="lede"><b>Still looking:</b> ${need.map(r => nm(r.hh)).join(', ')}</p>` : ''}</div><div class="hat">
      ${all.length ? `<ul class="keys">${all.map(r => { const host = r.hh === me, guest = r.guest === me; return `<li class="${r.guest ? 'taken' : ''}"><div class="fob"><b>${r.sleeps}</b>sleeps</div><div><h3>${nm(r.hh)}</h3><p>${esc(r.area)}${r.nights ? `. ${esc(r.nights)}` : ''}</p>${r.note ? `<p>${esc(r.note)}</p>` : ''}${host && r.guest ? `<p><b>${nm(r.guest)} ${'is staying here'}</b></p>${reach(r.guest)}` : guest ? `<p><b>This one's yours</b></p>${reach(r.hh)}` : ''}
        ${host ? `<div class="row">${r.guest ? `<button class="link" data-room="${esc(r.id)}" data-how="free">Open it back up</button>` : ''}<button class="link" data-room="${esc(r.id)}" data-how="drop">Take it down</button></div>` : guest ? `<button class="link" data-room="${esc(r.id)}" data-how="free">We don't need it anymore</button>` : r.guest ? `<p>Taken by ${nm(r.guest)}</p>` : `<button class="cta" data-room="${esc(r.id)}" data-how="take">Stay here</button>`}</div></li>`; }).join('')}</ul>` : ''}
      <form class="stack" data-form="room"><h3>Post a room</h3><div class="pair"><div class="field"><label for="rArea">Part of town</label><input id="rArea" maxlength="80" minlength="2" placeholder="Southwest Fort Wayne" required></div><div class="field"><label for="rSleeps">Sleeps</label><input id="rSleeps" type="number" inputmode="numeric" min="1" max="20" value="2" required></div></div><div class="field"><label for="rNights">Which nights</label><input id="rNights" maxlength="60" value="${esc(nights())}"></div><div class="field"><label for="rNote">Good to know</label><input id="rNote" maxlength="200" placeholder="Queen bed, crib, two dogs"></div><button class="cta">Post this room</button></form></div></div>`;
  },
  menu() {
    const all = S.dishes.filter(d => d.event === ev), courses = [...new Set(all.map(d => d.course))], open = all.filter(d => !d.hh), diet = S.rsvps.filter(r => r.event === ev && r.status !== 'no' && r.diet);
    if (editMenu && S.organizer) return `<div class="split"><div><h2>Edit the food</h2><p class="lede">Change a name, hand a dish to a family, or take it off.</p><div class="row"><button class="cta" data-do="editmenu">Done editing</button></div></div><div>
      <form class="stack hostform" data-form="menuitem"><h3>Add food you need</h3><div class="pair"><div class="field"><label for="mName">Dish</label><input id="mName" minlength="2" maxlength="60" required></div><div class="field"><label for="mCourse">Section</label><input id="mCourse" list="courses" maxlength="30" value="Sides" required><datalist id="courses">${[...new Set([...courses, 'Mains', 'Sides', 'Desserts', 'Drinks and extras'])].map(c => `<option>${esc(c)}</option>`).join('')}</datalist></div></div><button class="cta">Add to the list</button></form>
      ${courses.map(c => `<div class="course"><h3>${esc(c)}</h3>${all.filter(d => d.course === c).map(d => `<div class="erow" data-dish-row="${esc(d.id)}" data-course="${esc(c)}"><input aria-label="Dish name" value="${esc(d.name)}" maxlength="60"><select aria-label="Who brings ${esc(d.name)}"><option value="">Open</option>${S.households.map(h => `<option value="${esc(h.id)}" ${h.id === d.hh ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select><button class="x" data-rm="dishes" data-id="${esc(d.id)}" aria-label="Remove ${esc(d.name)}">${armed === d.id ? 'Sure?' : '&times;'}</button></div>`).join('')}</div>`).join('')}</div></div>`;
    return `<div class="split"><div><h2>Who's bringing what</h2><p class="lede">${auto() ? 'Each family gets a dish when they RSVP. If yours won\'t work, swap it.' : open.length ? `${plural(open.length, 'dish', 'dishes')} still ${open.length === 1 ? 'needs' : 'need'} a cook. Tap one and it's yours.` : 'Every dish has a cook. Add a favorite if you want more.'}</p>${open.length && fillDays() && !S.organizer ? `<p style="margin-top:12px">Anything still open on ${fillDate()} gets handed out.</p>` : ''}${diet.length ? `<p style="margin-top:18px"><b>Cook around these</b><br>${diet.map(r => `${nm(r.hh)}: ${esc(r.diet)}`).join('<br>')}</p>` : ''}${S.organizer ? `<div class="panel">${foodMode()}<div class="row"><button class="cta plain" data-do="editmenu">Edit the food list</button></div></div>` : ''}</div>
      <div>${courses.map(c => `<div class="course"><h3>${esc(c)}</h3><ul>${all.filter(d => d.course === c).map(d => `<li class="dish ${d.hh ? '' : 'open'}"><b>${esc(d.name)}</b>${!d.hh && auto() ? '<span>Open</span>' : d.hh === me && auto() && !d.extra ? `<button class="mine" data-swap="${esc(d.id)}">You, tap to swap</button>` : !d.hh ? `<button data-dish="${esc(d.id)}" data-on="1" aria-label="We'll bring ${esc(d.name)}">We'll bring it</button>` : d.hh === me ? `<button class="mine" data-dish="${esc(d.id)}" aria-label="Give up ${esc(d.name)}">You, tap to undo</button>` : `<span>${nm(d.hh)}</span>`}</li>`).join('')}</ul></div>`).join('')}
      <form class="inline" data-form="dish"><div class="field"><label for="dishName">Bring something else</label><input id="dishName" maxlength="60" minlength="2" placeholder="Grandma's noodles" required></div><div class="field"><label for="dishCourse">Goes with</label><select id="dishCourse">${['Mains', 'Sides', 'Desserts', 'Drinks and extras'].map(c => `<option ${c === 'Sides' ? 'selected' : ''}>${c}</option>`).join('')}</select></div><button class="cta">Add our dish</button></form></div></div>`;
  },
  gifts() {
    const g = S.settings.gift || {}, inHat = hat(), out = drawn(), ours = inHat.filter(x => x.hh === me), when = short(info('thanksgiving').date);
    const left = `<div><h2>${NAMES[pool()]} gift exchange</h2><p class="lede">${out ? 'Names are drawn. Tap yours and enter your PIN to see who you have. Nobody else can.' : `${pool() === 'christmas2026' ? 'Put your name in the hat now. We draw as soon as everyone is in.' : `Put your name in the hat before ${when}.`} Everyone draws one person, never someone from their own house if we can help it.`}</p>${g.budget ? `<p class="lede">Spend about ${money(g.budget)}.</p>` : ''}</div>`;
    const tags = inHat.length ? `<div><h3>${out ? 'Find your name' : `${plural(inHat.length, 'name')} in the hat`}</h3><ul class="tags">${inHat.map(x => out ? `<li><button data-gift="${esc(x.id)}">${esc(x.name)}</button></li>` : `<li>${esc(x.name)}</li>`).join('')}</ul></div>` : '';
    const right = out ? `${match ? `<div class="reveal" tabindex="-1" id="match">You're buying for<strong>${esc(match.name)}</strong>${match.wish ? `<p>${esc(match.wish)}</p>` : '<p>No wish list. You know them, go with your gut.</p>'}<button class="link" data-do="hide">Hide this</button></div>` : ''}${tags}`
      : `${tags}<form class="stack" data-form="gift"><div class="pair"><div class="field"><label for="gName">${ours.length ? 'Add another name' : 'Your name'}</label><input id="gName" maxlength="40" minlength="2" required></div><div class="field"><label for="gPin">Pick a 4-number PIN</label><input id="gPin" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" title="4 numbers" required></div></div><div class="field"><label for="gWish">Wish list for whoever draws you</label><textarea id="gWish" maxlength="300" placeholder="Sizes, hobbies, a link or two"></textarea></div><button class="cta">Put me in the hat</button></form>`;
    return `<div class="split">${left}<div class="hat">${right}</div></div>`;
  },
  fund() {
    const items = S.fund_items.filter(i => i.event === ev), goal = items.reduce((n, i) => n + +i.cost, 0), pl = S.pledges.filter(p => p.event === ev), sum = pl.reduce((n, p) => n + +p.amount, 0), pct = goal ? Math.min(1, sum / goal) : 0, ours = mine(pl), pay = S.settings.pay || {}, url = safeUrl(pay.url);
    const pt = (a, r) => `${(150 + Math.sin(a) * r).toFixed(1)},${(150 - Math.cos(a) * r).toFixed(1)}`, a = pct * Math.PI * 2, fill = pct >= 1 ? '<circle cx="150" cy="150" r="116" fill="var(--hot)"/>' : pct > 0 ? `<path d="M150,150 L${pt(0, 116)} A116,116 0 ${pct > .5 ? 1 : 0} 1 ${pt(a, 116)} Z" fill="var(--hot)"/>` : '';
    const crimp = Array.from({ length: 28 }, (_, i) => `<circle cx="${(150 + Math.sin(i / 28 * 6.2832) * 128).toFixed(1)}" cy="${(150 - Math.cos(i / 28 * 6.2832) * 128).toFixed(1)}" r="16.5" fill="#d99a4e"/>`).join('');
    return `<div class="split"><div><h2>Fill the pie</h2><p class="lede">Chip in so one house doesn't carry the whole bill.</p>
      ${goal ? `<svg class="pie" viewBox="0 0 300 300" role="img" aria-label="${money(sum)} of ${money(goal)} pledged">${crimp}<circle cx="150" cy="150" r="118" fill="#fff"/>${fill}<circle cx="150" cy="150" r="62" fill="#fff"/><g fill="var(--ink)" text-anchor="middle"><text x="150" y="152" font-family="Caprasimo,serif" font-size="34">${money(sum)}</text><text x="150" y="176" font-size="16" font-family="Atkinson,sans-serif">of ${money(goal)}</text></g></svg>` : sum ? `<span class="tally">${money(sum)}</span><p>chipped in so far</p>` : ''}</div>
      <div class="hat"><div><h3>What it pays for</h3><ul class="items" style="margin-top:12px">${items.map(i => `<li><span>${esc(i.name)}</span><b>${money(i.cost)}</b></li>`).join('') || '<li>No costs listed yet.</li>'}</ul></div>
      <form class="stack" data-form="pledge"><fieldset><legend>We'll put in</legend><div class="amts">${[10, 20, 50, 100].map(n => `<button type="button" data-amt="${n}" aria-pressed="${amount === n}">$${n}</button>`).join('')}</div></fieldset><div class="field"><label for="amt">Or another amount</label><input id="amt" type="number" inputmode="decimal" min="1" max="5000" step="1" placeholder="$"></div>${S.settings.pay?.card ? `<label class="check"><input type="checkbox" id="fee">Cover the card fee too</label><button class="cta" value="card" id="payCard">Pay ${money(amount)} by card</button><button class="link" value="pledge">Pledge now, pay later</button>` : url ? `<a class="cta wide" id="payGo" target="_blank" rel="noopener" href="${esc(payUrl(amount))}">${esc(payName())} ${money(amount)}</a><button class="link" value="pledge">Pledge now, pay later</button>` : '<button class="cta" value="pledge">Pledge to the pie</button>'}</form>
      ${ours.length ? `<div><h3>Your share</h3><ul class="items" style="margin-top:12px">${ours.map(p => `<li><span>${p.received ? 'Paid, thank you' : 'Waiting on payment'}${p.received ? '' : ` <button class="link" data-unpledge="${esc(p.id)}">Remove</button>`}</span><b>${money(p.amount)}</b></li>`).join('')}</ul>${ours.some(p => !p.received) ? `<div class="row">${url ? `<a class="cta plain" target="_blank" rel="noopener" href="${esc(payUrl(ours.filter(p => !p.received).reduce((n, p) => n + +p.amount, 0)))}">Haven't paid yet? ${esc(payName())} ${money(ours.filter(p => !p.received).reduce((n, p) => n + +p.amount, 0))}</a>` : '<p>Bring it on the day, or hand it to the organizer.</p>'}</div>` : ''}</div>` : ''}</div></div>`;
  },
  cards() {
    const kids = S.kids.map(k => { const n = new Date(); let y = n.getFullYear(), d = new Date(y, k.month - 1, k.day); if (daysTo(d) < 0) d = new Date(++y, k.month - 1, k.day); return { ...k, d, y, left: daysTo(d) }; }).sort((a, b) => a.left - b.left), my = hh(me);
    return `<div class="split"><div><h2>Birthday card chain</h2><p class="lede">Every kid gets a card from every house. Mail yours, tap the button and add a link to the chain.</p></div><div>
      ${kids.map(k => { const others = S.households.filter(h => h.id !== k.hh), sent = S.cards.filter(c => c.kid === k.id && c.year === k.y && c.hh !== k.hh), did = sent.some(c => c.hh === me), by = new Date(k.d); by.setDate(by.getDate() - 7); const home = hh(k.hh)?.mailing;
        return `<div class="kid"><div class="top"><div><h3>${esc(k.name)}</h3><p>${MONTHS[k.month - 1]} ${k.day}, ${k.left === 0 ? 'today' : k.left === 1 ? 'tomorrow' : `in ${k.left} days`}${k.left > 7 ? `. Mail it by ${by.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}` : ''}</p></div>${k.hh === me ? '<span>Your kid</span>' : `<button class="cta ${did ? 'plain' : ''}" data-card="${esc(k.id)}" data-year="${k.y}" ${did ? '' : 'data-on="1"'}>${did ? 'Sent, tap to undo' : 'We sent our card'}</button>`}</div>
          <div class="chain" role="img" aria-label="${sent.length} of ${others.length} cards sent">${others.map((_, i) => `<i class="${i < sent.length ? 'on' : ''}"></i>`).join('')}</div>${k.hh === me || S.organizer ? `<div class="field candy"><label for="cd-${esc(k.id)}">Favorite candy</label><input id="cd-${esc(k.id)}" data-candy="${esc(k.id)}" maxlength="120" placeholder="Reese's, Skittles" value="${esc(k.candy)}"></div>` : k.candy ? `<p><b>Favorite candy:</b> ${esc(k.candy)}</p>` : ''}${allergy(k.hh) ? `<p><b>Allergies in this house:</b> ${esc(allergy(k.hh))}</p>` : ''}<p>${home ? `Send to ${nm(k.hh)}, ${esc(home)}` : k.hh === me ? 'Add your mailing address below so cards can find you.' : `No address for ${nm(k.hh)} yet.`}</p></div>`; }).join('') || '<p class="lede" style="margin-top:0">No birthdays yet. Add your kids and the chain starts.</p>'}
      <form class="stack" data-form="kid" style="margin-top:32px"><h3>${S.organizer ? 'Add a kid' : 'Add one of your kids'}</h3>${S.organizer ? `<div class="field"><label for="kHh">Family</label><select id="kHh">${S.households.map(h => `<option value="${esc(h.id)}" ${h.id === me ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select></div>` : ''}<div class="field"><label for="kName">First name</label><input id="kName" maxlength="40" minlength="2" required></div><div class="pair"><div class="field"><label for="kMonth">Month</label><select id="kMonth">${MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('')}</select></div><div class="field"><label for="kDay">Day</label><input id="kDay" type="number" inputmode="numeric" min="1" max="31" required></div></div><div class="field"><label for="kCandy">Favorite candy</label><input id="kCandy" maxlength="120" placeholder="Reese's, Skittles"></div><button class="cta">Add birthday</button></form>
      ${my ? `<form class="stack" data-form="mailing" style="margin-top:36px"><div class="field"><label for="mailing">Mailing address for ${esc(my.name)}</label><input id="mailing" maxlength="200" autocomplete="street-address" value="${esc(my.mailing)}"></div><button class="cta plain">Save address</button></form>` : ''}</div></div>`;
  },
  share() {
    const missing = S.households.filter(h => h.id !== me && !S.rsvps.some(r => r.hh === h.id && r.event === ev));
    return `<div class="split"><div><h2>Invite the family</h2><p class="lede">${missing.length ? `Still waiting on ${missing.map(h => esc(h.name)).join(', ')}.` : 'Send the link and it opens right up. Or give them the code.'}</p></div><div class="hat">
      <div class="ticket"><img src="${qr(invite())}" width="150" height="150" alt="QR code that opens the invite"><div><p>Family code</p><strong>${esc(S.settings.family_code)}</strong><p>${esc(HOME.replace(/^https:\/\/|\/$/g, '')).replace('/', '/<wbr>')}</p></div></div><div class="row" style="margin:0"><button class="cta" data-do="share">Text the invite</button><button class="cta plain" data-do="copy">Copy the link</button></div></div></div>`;
  },
  organizer() {
    const i = info(), v = k => esc(i[k] || '');
    return `<h2>Host tools</h2><div class="hostpage"><div class="panel"><h3>What's on for ${short(i.date)}</h3><p>Tap to hide a button or bring it back.</p><div class="chips">${TABS.filter(t => t[0] !== 'plan' && t[0] !== 'host').map(([k, l]) => `<button data-tabon="${k}" aria-pressed="${!off().includes(k)}">${l}</button>`).join('')}</div></div>
      ${bugPanel()}
      ${textPanel()}
      ${discordPanel()}
      ${off().includes('menu') ? '' : `<div class="panel">${foodMode()}<div class="row"><button class="cta plain" data-do="editfood">Edit the food list</button>${S.dishes.some(d => d.event === ev && !d.hh) ? '<button class="cta plain" data-do="sharerest">Hand out what\'s left</button>' : ''}</div></div>`}
      <details id="o5"><summary>Families and chairs</summary><div class="hat"><form class="inline" style="margin:0;grid-template-columns:1fr auto;align-items:end" data-form="family"><div class="field"><label for="famName">Add a family</label><input id="famName" maxlength="60" minlength="2" placeholder="Name on their chair" required></div><button class="cta">Add chair</button></form><ul class="items">${S.households.map(x => { const c = S.contacts[x.id] || {}, q = S.rsvps.find(q => q.hh === x.id && q.event === ev), st = q?.status || 'none'; return `<li><span>${esc(x.name)}</span><span class="famctl"><select data-mark="${esc(x.id)}" aria-label="${esc(x.name)} for ${NAMES[ev]}">${[['none', 'No answer'], ['yes', 'Coming'], ['maybe', 'Maybe'], ['no', 'Not coming']].map(([v, l]) => `<option value="${v}" ${v === st ? 'selected' : ''}>${l}</option>`).join('')}</select>${rm('households', x.id)}</span>${st === 'yes' || st === 'maybe' ? `<span class="famnum" data-heads="${esc(x.id)}" data-status="${st}"><label>Adults<input id="fa-${esc(x.id)}" type="number" inputmode="numeric" min="0" max="40" value="${q.adults}"></label><label>Kids<input id="fk-${esc(x.id)}" type="number" inputmode="numeric" min="0" max="40" value="${q.kids}"></label><label>Allergies<input id="fd-${esc(x.id)}" maxlength="200" placeholder="None" value="${esc(q.diet)}"></label></span>` : ''}<span class="famcon" data-contact="${esc(x.id)}"><input type="tel" aria-label="Cell number for ${esc(x.name)}" placeholder="Cell number" value="${esc(c.phone)}" maxlength="30"><input type="email" aria-label="Email for ${esc(x.name)}" placeholder="Email" value="${esc(c.email)}" maxlength="120"></span></li>`; }).join('')}</ul><form class="stack" data-form="bulk"><div class="field"><label for="bulk">Paste a whole list, one family per line</label><textarea id="bulk" rows="5" placeholder="Harvey, 260-555-0101, harvey@email.com"></textarea></div><button class="cta">Add them all</button></form><div class="row" style="margin:0"><button class="cta plain" data-do="emails">Copy all emails</button></div>${S.kids.length ? `<h3>Birthdays</h3><ul class="items">${S.kids.map(x => `<li><span>${esc(x.name)}, ${MONTHS[x.month - 1]} ${x.day}</span>${rm('kids', x.id)}</li>`).join('')}</ul>` : ''}</div></details>
      <details id="o1"><summary>${NAMES[ev]} date, house and schedule</summary><div><form class="stack" data-form="event"><div class="pair"><div class="field"><label for="oDate">Date</label><input id="oDate" type="date" value="${v('date')}" required></div><div class="field"><label for="oStart">Doors open</label><input id="oStart" type="time" value="${v('start')}"></div></div><div class="field"><label for="oHost">Host or place name</label><input id="oHost" value="${v('host')}"></div><div class="field"><label for="oAddr">Address</label><input id="oAddr" value="${v('address')}"></div><div class="field"><label for="oNotes">Parking and arrival notes</label><textarea id="oNotes">${v('notes')}</textarea></div><div class="field"><label for="oPlan">Schedule, one line each, time first</label><textarea id="oPlan" rows="6">${v('plan')}</textarea></div><button class="cta">Save details</button></form></div></details>
      <details id="o0"><summary>Send a message</summary><div class="hat"><form class="stack" data-form="cast"><div class="field"><label for="bWho">Send to</label><select id="bWho"><option value="all">Every household</option><option value="yes">Coming to ${NAMES[ev]}</option><option value="waiting">No answer yet for ${NAMES[ev]}</option></select></div><div class="field"><label for="bSubject">Email subject</label><input id="bSubject" maxlength="120"></div><div class="field"><label for="bBody">Message</label><textarea id="bBody" maxlength="3000" minlength="5" required></textarea></div><div class="row" style="margin:0"><label class="check"><input type="checkbox" id="bMail" checked>Email</label><label class="check" ${S.settings.sms?.on ? '' : 'hidden'}><input type="checkbox" id="bSms">Text</label>${S.discord ? '<label class="check"><input type="checkbox" id="bDc" checked>Discord</label>' : ''}</div><button class="cta">Send it</button><button type="button" class="cta plain" data-do="group">Text it from my phone</button></form>${S.log ? `<p>${S.log.sent} sent, ${S.log.waiting} waiting${S.log.failed ? `, ${S.log.failed} failed (${esc(S.log.error)})` : ''}</p>` : ''}</div></details></div>`;
  },
};
const allergy = id => [...new Set(S.rsvps.filter(r => r.hh === id && r.diet?.trim()).map(r => r.diet.trim()))].join('; ');
const rm = (what, id, l = 'Remove') => `<button class="link" data-rm="${what}" data-id="${esc(id)}">${armed === id ? 'Tap again' : l}</button>`;
const off = (e = ev) => S?.settings?.tabs?.[e] || [];
const auto = (e = ev) => info(e).food === 'auto';
const IOS = /iPhone|iPad|iPod|Mac/.test(navigator.userAgent), tel = p => { const d = (p || '').replace(/\D/g, ''); return d.length === 10 ? '+1' + d : d.length > 10 ? '+' + d : ''; };
const smsUrl = (nums, body) => IOS ? nums.length > 1 ? `sms:/open?addresses=${nums.join(',')}&body=${encodeURIComponent(body)}` : `sms:${nums[0]}&body=${encodeURIComponent(body)}` : `sms:${nums.join(',')}?body=${encodeURIComponent(body)}`;
// who still owes an answer, a real answer, or a dish
function toBug() {
  const n = daysTo(day(info().date)), left = n > 1 ? `${n} days out` : n === 1 ? 'tomorrow' : 'today', when = `${NAMES[ev]} is ${short(info().date)}, ${left}`;
  const ask = [`${when} and your chair is still empty. Yes, no or maybe?`, `Still waiting on you. ${when}. It takes one tap.`, `Everyone can see your empty chair. ${when}. Are you coming?`, `I will keep texting until you answer. ${when}.`][n % 4];
  return families().filter(f => f.id !== me).map(f => f.state === 'no' ? null : !f.r ? { ...f, why: 'No answer', text: ask } : f.r.status === 'maybe' ? { ...f, why: 'Maybe', text: `Maybe is not a number of plates. ${when}. Yes or no?` } : !auto() && !off().includes('menu') && !S.dishes.some(d => d.event === ev && d.hh === f.id) ? { ...f, why: 'Coming, no dish', text: `You're coming but you're not bringing anything yet. Pick a dish for ${NAMES[ev]}.` } : null).filter(Boolean);
}
const discordPanel = () => `<div class="panel"><h3>Family Discord</h3>${S.discord ? '<p>Connected. Answers, plan changes and reminders post there by themselves.</p><div class="row"><button class="cta plain" data-do="undiscord">Disconnect</button></div>' : '<p>In Discord on a computer: Server Settings, Integrations, Webhooks, New Webhook. Pick the channel, copy the link and paste it here.</p><form class="inline" style="grid-template-columns:1fr auto;align-items:end" data-form="discord"><div class="field"><label for="dcUrl">Webhook link</label><input id="dcUrl" type="url" autocomplete="off" placeholder="https://discord.com/api/webhooks/" required></div><button class="cta">Connect</button></form>'}</div>`;
const TEXTS = 'https://brow-family-event-hub.lovable.app/api/public/texts?key=', RUN = 'shortcuts://run-shortcut?name=Family%20Texts';
const textPanel = () => { const t = S.texts, own = S.settings.sms?.via !== 'telnyx', yes = Object.values(S.contacts).filter(c => c.sms_ok && tel(c.phone)).length,
    pick = t ? `<fieldset class="mode"><legend>Send from</legend><div class="picks two"><label><input type="radio" name="textvia" value="phone" ${own ? 'checked' : ''}>My iPhone</label><label><input type="radio" name="textvia" value="telnyx" ${own ? '' : 'checked'}>Telnyx number</label></div></fieldset>` : '';
  if (t && !own) return `<div class="panel"><h3>Automatic texts</h3>${pick}<p style="margin-top:12px">${plural(yes, 'family', 'families')} said yes to texts. ${t.waiting ? `${t.waiting} waiting.` : ''}</p>${t.problem ? `<p><b>Last problem:</b> ${esc(t.problem)}</p>` : ''}<div class="row"><button class="cta" data-do="texttest">Text me a test</button><button class="link" data-do="textsoff">${armed === 'textsoff' ? 'Tap again to turn texts off' : 'Turn texts off'}</button></div></div>`;
  const nums = Object.values(S.contacts).filter(c => tel(c.phone)).length;
  return `<div class="panel"><h3>Automatic texts</h3>${!t ? '<p>Your iPhone sends them from your own number. The site writes each one.</p><div class="row"><button class="cta" data-do="textson">Turn on texts</button></div>' : `<p>${t.waiting ? `${plural(t.waiting, 'family', 'families')} waiting for a text.` : 'Nothing waiting.'} ${t.last ? `${plural(t.sent, 'text')} picked up, last one ${new Date(t.last).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.` : ''} ${plural(nums, 'cell number')} saved.</p>${pick}<div class="row"><a class="cta" href="${RUN}">Send waiting texts now</a><button class="cta plain" data-do="texttest">Text me a test</button></div>
    <details id="o6" ${t.last ? '' : 'open'}><summary>Set up your iPhone</summary><div><ol class="steps6"><li>Open Shortcuts, tap the plus and name it <b>Family Texts</b>.</li><li>Add <b>Get Contents of URL</b> and paste your link.<br><button class="cta plain" data-do="textlink">Copy your link</button></li><li>Add <b>Get Dictionary Value</b>. Get the value for <b>texts</b>.</li><li>Add <b>Repeat with Each</b>.</li><li>Inside the repeat, add <b>Get Dictionary Value</b> for <b>to</b> in Repeat Item.</li><li>Add another <b>Get Dictionary Value</b> for <b>say</b> in Repeat Item.</li><li>Add <b>Send Message</b>. The message is the <b>say</b> value, the recipient is the <b>to</b> value. Turn off Show When Run.</li><li>In the Automation tab, add <b>Time of Day</b>, daily at 10:00 AM, <b>Run Immediately</b>, and pick Family Texts. Add a second one for 6:00 PM.</li></ol><button class="link" data-do="textsoff">${armed === 'textsoff' ? 'Tap again to turn texts off' : 'Turn texts off'}</button></div></details>`}</div>`; };
const link = path => invite() + (path ? '&go=' + path : '');
function bugPanel() {
  const list = toBug(), nums = list.filter(f => !f.r).map(f => tel(S.contacts[f.id]?.phone)).filter(Boolean), mail = list.filter(f => !f.r && (S.contacts[f.id]?.email || S.texts && tel(S.contacts[f.id]?.phone))).length, hard = info().nag === 'relentless';
  return `<div class="panel"><h3>Who to bug</h3>${list.length ? `<ul class="items">${list.map(f => { const t = tel(S.contacts[f.id]?.phone); return `<li><span>${esc(f.name)}<small>${f.why}</small></span>${t ? `<a class="cta small-cta" href="${esc(smsUrl([t], `${f.text} ${link(f.r ? f.r.status === 'yes' ? 'menu' : 'rsvp' : 'rsvp')}`))}">Text them</a>` : `<button class="link" data-do="numbers">Add number</button>`}</li>`; }).join('')}</ul>` : '<p>Nobody. Everyone has answered.</p>'}
    ${nums.length > 1 ? `<div class="row"><a class="cta plain" href="${esc(smsUrl(nums, `${NAMES[ev]} is ${short(info().date)} and we still need your answer. ${link('rsvp')}`))}">Text all ${nums.length} at once</a></div>` : ''}</div>
    <div class="panel"><fieldset class="mode"><legend>${S.texts ? 'Automatic emails and texts' : 'Automatic emails'}</legend><div class="picks two"><label><input type="radio" name="nagmode" value="gentle" ${hard ? '' : 'checked'}>Gentle</label><label><input type="radio" name="nagmode" value="relentless" ${hard ? 'checked' : ''}>Relentless</label></div></fieldset><p style="margin-top:12px">${hard ? 'Every other morning until they answer, then every morning for the last six days.' : 'A nudge at 14 and 7 days out.'}</p>${mail ? `<button class="cta" data-do="inviteall">${S.texts ? 'Send' : 'Email'} the invite to ${plural(mail, 'family', 'families')}</button>` : ''}</div>`;
}
// match a pasted name to a chair we already have: "Harvey" finds "Harvey and family", "Bowers" finds "The Bowers"
const words = n => n.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w && !['the', 'and', 'family', 'brow'].includes(w));
function findFamily(n) { const w = words(n); let best = null, score = 0; for (const h of S.households) { const k = words(h.name), c = w.filter(x => k.includes(x)).length; if (c > score) { score = c; best = h; } } return best; }
const foodMode = () => `<fieldset class="mode"><legend>How does food get picked?</legend><div class="picks two"><label><input type="radio" name="foodmode" value="pick" ${auto() ? '' : 'checked'}>Families choose</label><label><input type="radio" name="foodmode" value="auto" ${auto() ? 'checked' : ''}>Assign it when they RSVP</label></div></fieldset><div class="field" style="margin-top:16px"><label for="fill">Hand out anything unclaimed</label><select id="fill">${[[7, '7 days before'], [5, '5 days before'], [3, '3 days before'], [2, '2 days before'], [0, 'Never']].map(([v, l]) => `<option value="${v}" ${v === fillDays() ? 'selected' : ''}>${l}</option>`).join('')}</select></div>${fillDays() ? `<p style="margin-top:10px">On ${fillDate()} every open dish goes to a family that's coming, and they get told.</p>` : ''}`;
const fillDays = () => Number(info().fill ?? 3), fillDate = () => { const d = day(info().date); d.setDate(d.getDate() - fillDays()); return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); };
// each tab carries its own host controls
const HOSTBOX = {
  fund: () => { const pay = S.settings.pay || {}; return `<details id="o2"><summary>${NAMES[ev]} costs and money</summary><div class="hat"><ul class="items">${S.fund_items.filter(x => x.event === ev).map(x => `<li><span>${esc(x.name)}, ${money(x.cost)}</span>${rm('fund_items', x.id)}</li>`).join('')}</ul><form class="inline" style="margin:0" data-form="cost"><div class="field"><label for="cName">Cost</label><input id="cName" required></div><div class="field"><label for="cCost">Amount</label><input id="cCost" type="number" min="1" required></div><button class="cta">Add cost</button></form>
        <ul class="items">${S.pledges.filter(x => x.event === ev).map(x => `<li><label class="check"><input type="checkbox" data-received="${esc(x.id)}" ${x.received ? 'checked' : ''}>${nm(x.hh)}, ${money(x.amount)} received</label>${rm('pledges', x.id)}</li>`).join('')}</ul>
        <form class="inline" style="margin:0" data-form="pay"><div class="field"><label for="pLabel">Payment app</label><input id="pLabel" placeholder="Venmo" value="${esc(pay.label)}"></div><div class="field"><label for="pUrl">Payment link</label><input id="pUrl" type="url" placeholder="https://" pattern="https://.*" value="${esc(pay.url)}"></div><button class="cta">Save link</button></form></div></details>`; },
  gifts: () => { const g = S.settings.gift || {}; return `<details id="o4"><summary>${NAMES[pool()]} gift draw</summary><div class="hat"><form class="inline" style="margin:0;grid-template-columns:1fr auto;align-items:end" data-form="budget"><div class="field"><label for="gBudget">Spending target in dollars</label><input id="gBudget" type="number" min="1" value="${esc(g.budget)}"></div><button class="cta">Save</button></form><ul class="items">${hat().map(x => `<li><span>${esc(x.name)}, ${nm(x.hh)}</span>${x.locked ? `<button class="link" data-unlock="${esc(x.id)}">Unlock PIN</button>` : ''}${drawn() ? '' : rm('gifts', x.id)}</li>`).join('')}</ul><div>${drawn() ? `<button class="cta plain" data-do="undraw">${armed === 'undraw' ? 'Tap again to undo the draw' : 'Undo the draw'}</button>` : `<button class="cta" data-do="draw" ${hat().length < 3 ? 'disabled' : ''}>Draw names now</button>`}</div></div></details>`; },
};
const todo = () => { const r = mine(S.rsvps)[0], away = r?.status === 'no', hide = off(); return [
  { to: 'rsvp', label: 'Save seats', cta: 'Save our seats', nudge: `${NAMES[ev]} is ${short(info().date)}`, done: !!r },
  ...(away ? [] : [{ to: 'menu', label: 'Pick a dish', cta: 'Pick a dish', nudge: `${plural(S.dishes.filter(d => d.event === ev && !d.hh).length, 'dish', 'dishes')} still open`, done: mine(S.dishes).length > 0 }]),
  ...(drawn() && !hat().some(g => g.hh === me) ? [] : [{ to: 'gifts', label: 'Join the gift exchange', cta: 'Get in the hat', nudge: `${plural(hat().length, 'name')} in the hat`, done: hat().some(g => g.hh === me) }]),
  ...(r?.need_bed && !away ? [{ to: 'rooms', label: 'Find a room', cta: 'Find a room', nudge: `${plural(S.rooms.filter(x => x.event === ev && !x.guest).length, 'room')} open`, done: S.rooms.some(x => x.event === ev && x.guest === me) }] : []),
  { to: 'fund', label: 'Chip in', cta: 'Chip in', nudge: 'Help fill the pie', done: mine(S.pledges).length > 0 },
  { to: 'cards', label: 'Birthday cards', cta: 'Join the chain', nudge: 'Birthday card chain', done: S.kids.some(k => k.hh === me) || S.cards.some(c => c.hh === me) }].filter(t => !hide.includes(t.to)); };

/* ---------- render ---------- */
// every family gets a chair, the viewer's own first, then who is coming, who has not said, and who can't
const families = () => S.households.map((h, n) => { const r = S.rsvps.find(x => x.hh === h.id && x.event === ev); return { n, id: h.id, name: h.name, r, state: r?.status || 'wait', heads: r && r.status !== 'no' ? r.adults + r.kids : 0 }; }).sort((a, b) => (b.id === me) - (a.id === me) || 'yes maybe wait no'.indexOf(a.state) - 'yes maybe wait no'.indexOf(b.state));
function hero() {
  const i = info(), n = daysTo(day(i.date));
  const when = n > 1 ? `${n} days to go` : n === 1 ? 'Tomorrow!' : n === 0 ? 'Today!' : '';
  $('#heroH').textContent = S ? NAMES[ev] : "There's a chair with your name on it.";
  $('#heroDate').textContent = S ? `${long(i.date)}. ${when}` : `${NAMES[ev]}, ${long(i.date)}. ${when}`;
  // coming and maybe are counted in people; a family that has not answered or can't come has no head count
  if (S) { const f = families(), fam = k => f.filter(x => x.state === k).length, ppl = k => f.reduce((n, x) => n + (x.state === k ? x.heads : 0), 0), many = n => plural(n, 'family', 'families'); $('#heroKey').innerHTML = `<b>Chairs are families, numbers are people</b><span><i class="yes"></i>${plural(ppl('yes'), 'person', 'people')} coming</span>${fam('maybe') ? `<span><i class="maybe"></i>${ppl('maybe')} maybe</span>` : ''}${fam('wait') ? `<span><i></i>${many(fam('wait'))} to answer</span>` : ''}${fam('no') ? `<span><i class="no"></i>${many(fam('no'))} can't come</span>` : ''}`; }
  document.body.dataset.event = theme(ev); $('meta[name=theme-color]').content = theme(ev) === 'christmas' ? '#bfe0ea' : '#f4b52e';
  $('.switch').innerHTML = upcoming().map(e => `<button data-ev="${e}">${e === 'thanksgiving' ? 'Thanksgiving' : 'Christmas'}<small>${day(info(e).date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small></button>`).join('');
  $$('.switch button').forEach(b => b.setAttribute('aria-pressed', b.dataset.ev === ev));
}
function render() {
  hero(); if (!S) return;
  if (me && !hh(me)) { me = null; mem.set('hh', null); }
  const open = $$('details[open]').map(d => d.id), foc = document.activeElement?.id;
  document.body.classList.remove('locked'); $('#gate').hidden = true; $('#main').hidden = false; $('#signout').hidden = false; $('#ourDetails').hidden = !me;
  const w = $('#who'); w.hidden = false; w.textContent = me ? hh(me).name : 'Who are you?';
  const r = mine(S.rsvps)[0]; $('#heroGo').innerHTML = r ? '<button class="cta" data-go="rsvp">See the plan</button><button class="cta plain" data-go="share">Invite family</button>' : '<button class="cta" data-go="rsvp">Save our seats</button>'; $('#hostIn').hidden = S.organizer;
  if (!shown().some(t => t[0] === tab)) tab = 'plan';
  draw(open, foc);
  const list = todo();
  $('#tabs').hidden = false; $('#tabs').innerHTML = shown().map(([k, l, ids]) => `<a href="#${ids[k === 'plan' ? 0 : ids.length - 1]}" data-t="${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${ICON[k]}"/></svg>${l}${list.some(t => !t.done && ids.includes(t.to)) ? '<i></i>' : ''}</a>`).join(''); $('#tabs').style.setProperty('--n', shown().length); showTab();
  scene?.setTheme(theme(ev)); scene?.setSeats(families());
}
// only the tab on screen is drawn, so taps stay quick
function draw(open = [], foc) {
  const nx = todo().find(t => !t.done && !(tab !== 'plan' && t.to === tab));
  for (const id of TABS.find(t => t[0] === tab)[2]) {
    const el = $('#' + id); if (!V[id]) continue; if (id === 'organizer') { el.hidden = !S.organizer; if (!S.organizer) { el.innerHTML = ''; continue; } }
    el.innerHTML = V[id]() + (S.organizer && HOSTBOX[id] ? `<div class="hostbox">${HOSTBOX[id]()}</div>` : '') + (tab !== 'plan' && nx ? `<a class="nextup" href="#${nx.to}"><span>${nx.nudge}</span><b>${nx.cta}</b></a>` : '');
  }
  open.forEach(id => { const d = document.getElementById(id); if (d) d.open = true; });
  drafts.forEach((v, id) => { const i = document.getElementById(id); if (!i) return; if (/checkbox|radio/.test(i.type)) i.checked = v; else i.value = v; });
  if (foc && document.activeElement === document.body) document.getElementById(foc)?.focus({ preventScroll: true });
}
function setEvent(e) { if (e === ev) return; ev = e; editing = false; match = null; ['st-yes', 'st-maybe', 'st-no', 'adults', 'kids', 'diet', 'need_bed', 'note', 'oDate', 'oStart', 'oHost', 'oAddr', 'oNotes', 'oPlan'].forEach(i => drafts.delete(i)); mem.set('ev', e); S ? render() : hero(); scene?.setTheme(theme(e)); }
const ICON = { host: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5', plan: 'M7 3v18M7 12h9v9M7 5h9v7', menu: 'M7 3v7a2 2 0 0 0 4 0V3M9 12v9M16 3c-2 2-2 8 0 9v9', rooms: 'M14.5 9.5a4.5 4.5 0 1 0-4 4.5L12 15.5h2.500V18H17v2.500h3.500V17z', gifts: 'M4 10h16v10H4zM3 6.500h18V10H3zM12 6.500V20M12 6.500C9 6.500 7.500 3 9.500 3S12 6.500 12 6.500 12.500 3 14.500 3 15 6.500 12 6.500', fund: 'M12 3a9 9 0 1 0 9 9h-9zM15.500 2.500a8 8 0 0 1 6 6h-6z', cards: 'M3 6h18v13H3zM3 7l9 7 9-7' };
const TABS = [['plan', 'Plan', ['top', 'steps', 'rsvp', 'day', 'share']], ['menu', 'Food', ['menu']], ['rooms', 'Rooms', ['rooms']], ['gifts', 'Gifts', ['gifts']], ['fund', 'Chip in', ['fund']], ['cards', 'Cards', ['cards']], ['host', 'Host', ['organizer']]];
const shown = () => TABS.filter(t => t[0] === 'host' ? S?.organizer : !off().includes(t[0]));
let tab = 'plan';
const solid = () => $('header').classList.toggle('solid', tab !== 'plan' || scrollY > 40);
function showTab() { document.body.dataset.tab = tab; for (const [k, , ids] of TABS) ids.forEach(i => document.getElementById(i).classList.toggle('off', k !== tab)); $$('#tabs a').forEach(a => a.setAttribute('aria-current', a.dataset.t === tab ? 'page' : 'false')); solid(); }
function setTab(t) { if (t !== tab) { tab = t; draw(); } showTab(); }
function go(id) {
  const t = shown().find(x => x[2].includes(id)); if (!t) return; setTab(t[0]);
  if (t[0] !== 'plan' || id === 'top') return toTop();
  // work out the spot ourselves: scrollIntoView can drag the whole page frame along on iPhones
  scrollTo({ top: document.getElementById(id).getBoundingClientRect().top + scrollY - $('header').offsetHeight + 1, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}

/* ---------- actions ---------- */
function payLabel() { const a = num('amt') || amount, v = $('#payGo'); if (v) { v.href = payUrl(a); v.textContent = `${payName()} ${money(a)}`; } const b = $('#payCard'); if (!b) return; b.textContent = `Pay ${money($('#fee').checked ? Math.ceil((a + .3) / .971 * 100) / 100 : a)} by card`; }
const HOME = 'https://browindustries.github.io/brow-family-events/';
function invite() { return (PREVIEW ? HOME : location.origin + location.pathname) + '#k=' + encodeURIComponent(S.settings.family_code || ''); }
let qrMemo = [];
function qr(text) {
  if (qrMemo[0] === text) return qrMemo[1];
  const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(), k = 10, c = document.createElement('canvas'); c.width = c.height = (n + 6) * k; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#2b0a16'; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 3) * k, (y + 3) * k, k, k); qrMemo = [text, c.toDataURL()]; return qrMemo[1];
}
const nights = () => { const d = day(info().date), p = new Date(d); p.setDate(d.getDate() - 1); const f = x => x.toLocaleDateString('en-US', { weekday: 'long' }); return `${f(p)} and ${f(d)} night`; };
async function copy(t, done = 'Invite link copied') { try { await navigator.clipboard.writeText(t); toast(done); } catch { toast('Copying is blocked here. Copy the address bar instead.'); } }
function ics() {
  const i = info(), d = i.date.replaceAll('-', ''), [h, m] = (i.start || '12:00').split(':').map(Number), p = n => String(n).padStart(2, '0'), x = s => String(s || '').replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
  const t = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Brow Family Events//EN', 'BEGIN:VEVENT', `UID:brow-${ev}-${d}@browfamily`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART:${d}T${p(h)}${p(m)}00`, `DTEND:${d}T${p(Math.min(23, h + 6))}${p(m)}00`, `SUMMARY:Brow family ${NAMES[ev]}`, `LOCATION:${x(i.address)}`, `DESCRIPTION:${x(i.plan)}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/calendar' })); a.download = `brow-${ev}.ics`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const arm = k => { if (armed === k) { armed = null; return true; } armed = k; render(); setTimeout(() => { if (armed === k) { armed = null; render(); } }, 4000); return false; };
const val = id => document.getElementById(id).value.trim(), num = id => Number(document.getElementById(id).value || 0);

document.addEventListener('click', async e => {
  const l = e.target.closest('a[href^="#"]'); if (l && S && document.getElementById(l.hash.slice(1))) { e.preventDefault(); return go(l.hash.slice(1)); }
  if (e.target.closest('#payGo')) {
    const n = num('amt') || amount; if (n < 1 || n > 5000) { e.preventDefault(); return toast('Pick an amount between $1 and $5,000.'); }
    if (!me || !hh(me)?.reachable) { e.preventDefault(); return void ensure(true); }
    drafts.delete('amt'); return void act('pledge', { event: ev, amount: n }, `${money(n)} added to the pie. Finish it in ${payName()}`);
  }
  const b = e.target.closest('button'); if (!b || b.closest('#whoBox, #flow')) return; const d = b.dataset; lastBtn = b;
  if (d.ev) { setEvent(d.ev); if (d.go) go(d.go); return; }
  if (d.go) { if (!await ensure()) return; return S.rsvps.some(r => r.hh === me) ? go(d.go) : flow(); }
  if (b.id === 'noCode') return askBox();
  if (b.id === 'who') return void (me ? details() : pickHousehold());
  if (b.id === 'signout') { ['code', 'hh'].forEach(k => mem.set(k, null)); location.hash = ''; return location.reload(); }
  if (d.step) { const i = $('input', b.parentElement); i.value = Math.max(0, Math.min(40, Number(i.value || 0) + +d.step)); drafts.set(i.id, i.value); return; }
  if (d.amt) { amount = +d.amt; $('#amt').value = ''; drafts.delete('amt'); payLabel(); $$('[data-amt]').forEach(x => x.setAttribute('aria-pressed', x === b)); return; }
  if (d.dish) { if (await ensure()) quick('claim', { id: d.dish, on: !!d.on }, s => { const x = s.dishes.find(q => q.id === d.dish); x.hh = d.on ? me : null; }, d.on ? "It's yours. Thank you!" : 'Back on the open list'); return; }
  if (d.card) { if (await ensure()) quick('card', { id: d.card, year: +d.year, on: !!d.on }, s => { s.cards = s.cards.filter(c => c.kid !== d.card || c.hh !== me || c.year !== +d.year); if (d.on) s.cards.push({ kid: d.card, hh: me, year: +d.year }); }, d.on ? 'Link added to the chain' : 'Link removed'); return; }
  if (d.room) { if (await ensure(d.how === 'take')) act('room', { id: d.room, do: d.how }, { take: 'Room is yours. Give them a call', free: 'Room is open again', drop: 'Room taken down' }[d.how]); return; }
  if (d.tabon) { const on = b.getAttribute('aria-pressed') !== 'true', list = on ? off().filter(x => x !== d.tabon) : [...off(), d.tabon], v = { ...S.settings.tabs, [ev]: list }; return void quick('set', { k: 'tabs', v }, s => { s.settings.tabs = v; }, `${b.textContent} is ${on ? 'back' : 'hidden'} for ${short(info().date)}`); }
  if (d.swap) return void act('swap', { id: d.swap }, 'Swapped');
  if (d.unpledge) return void act('unpledge', { id: d.unpledge }, 'Pledge removed');
  if (d.unlock) return void act('unlock_gift', { id: d.unlock }, 'PIN unlocked');
  if (d.rm) { if (arm(d.id)) act('remove', { what: d.rm, id: d.id }, 'Removed'); return; }
  if (d.gift) return pinBox(d.gift, b.textContent);
  switch (d.do) {
    case 'edit': editing = true; render(); return;
    case 'ics': return ics();
    case 'hide': match = null; return render();
    case 'copy': return copy(invite());
    case 'details': return void details();
    case 'numbers': { const o = $('#o5'); o.open = true; scrollTo({ top: o.getBoundingClientRect().top + scrollY - $('header').offsetHeight - 8 }); return; }
    case 'textson': return void act('texts', { on: true }, 'Texts are on. Set up your iPhone next.');
    case 'textsoff': if (arm('textsoff')) act('texts', { on: false }, 'Texts are off'); return;
    case 'texttest': return void act('text_test', {}, S.settings.sms?.via === 'telnyx' ? 'Test sent. Give it a minute.' : 'Test ready. Tap Send waiting texts now.');
    case 'textlink': try { await navigator.clipboard.writeText(TEXTS + S.texts.key); toast('Link copied. Keep it to yourself.'); } catch { toast('Copy did not work. Try again.'); } return;
    case 'undiscord': return void act('set_discord', { url: '' }, 'Discord disconnected');
    case 'inviteall': { const x = await act('invite_all', { event: ev }); if (x) toast(x.queued ? `${plural(x.queued, 'invite')} on the way` : 'They already have the invite'); return; }
    case 'editfood': editMenu = true; return go('menu');
    case 'sharerest': return void act('share_rest', { event: ev }, 'Every dish has a family');
    case 'editmenu': editMenu = !editMenu; render(); toTop(); return;
    case 'hostcode': return hostBox();
    case 'emails': return copy(Object.values(S.contacts).map(c => c.email).filter(Boolean).join(', '), 'Emails copied');
    case 'share': { const text = `Brow family dates: ${upcoming().map(e => `${NAMES[e]} ${short(info(e).date)}`).join(', ')}. Save your seats and pick a dish. Family code: ${S.settings.family_code}`; if (navigator.share) { try { await navigator.share({ text, url: invite() }); } catch (x) { if (x.name !== 'AbortError') copy(invite()); } } else copy(`${text} ${invite()}`); return; }
    case 'host': if (await ensure()) { const on = S.votes.some(v => v.event === ev && v.hh === me); act('vote', { event: ev, options: on ? [] : ['host'] }, on ? 'Offer taken back' : 'Thank you! Your house is in the running'); } return;
    case 'group': { const n = Object.values(S.contacts).map(c => (c.phone || '').replace(/[^\d+]/g, '')).filter(Boolean); if (!n.length) return toast('No cell numbers yet.'); const t = encodeURIComponent(`${val('bBody')} ${invite()}`.trim()); location.href = /iPhone|iPad|Mac/.test(navigator.userAgent) ? `sms:/open?addresses=${n.join(',')}&body=${t}` : `sms:${n.join(',')}?body=${t}`; return; }
    case 'draw': return void act('draw', { event: pool() }, 'Names are drawn');
    case 'undraw': if (arm('undraw')) { match = null; act('undraw', { event: pool() }, 'Draw undone'); } return;
  }
});
function askBox() {
  const { box, finish } = openBox(`<h3 id="whoT">Get the family code</h3><form class="stack" style="margin-top:18px"><div class="field"><label for="aName">Your name</label><input id="aName" maxlength="60" minlength="2" autocomplete="name" required></div><div class="field"><label for="aMail">Email</label><input id="aMail" type="email" maxlength="120" autocomplete="email" required></div><p class="err" role="alert"></p><button class="cta">Ask the hosts</button></form>`, () => {});
  $('form', box).onsubmit = async e => { e.preventDefault(); const b = $('.cta', box); b.disabled = true; b.classList.add('busy'); try { await askCode($('#aName').value.trim(), $('#aMail').value.trim()); finish(); toast('Sent. Watch your email for the code'); } catch (x) { $('.err', box).textContent = x.message; b.disabled = false; b.classList.remove('busy'); } };
}
function hostBox() {
  const { box, finish } = openBox(`<h3 id="whoT">Host code</h3><form class="stack" style="margin-top:18px"><div class="field"><label for="hCode">Code</label><input id="hCode" autocomplete="off" autocapitalize="none" spellcheck="false" required></div><p class="err" role="alert"></p><button class="cta">Turn on host tools</button></form>`, () => {});
  $('form', box).onsubmit = async e => { e.preventDefault(); const b = $('.cta', box), c = $('#hCode').value.trim(); b.disabled = true; b.classList.add('busy'); try { const r = await call(c, 'state', { hh: me }); if (!r.organizer) throw new Error('That is the family code. Hosts have their own.'); S = r; code = c; mem.set('code', c); finish(); render(); go('organizer'); toast('Host tools are on'); } catch (x) { $('.err', box).textContent = x.message; b.disabled = false; b.classList.remove('busy'); } };
}
function pinBox(id, name) {
  const box = $('#whoBox'); box.innerHTML = `<h3 id="whoT">${esc(name)}, what's your PIN?</h3><form class="stack" style="margin-top:18px"><div class="field"><label for="pinIn">4 numbers</label><input id="pinIn" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="off" required></div><p class="err" role="alert"></p><button class="cta">Show me who I have</button></form>`; box.onclose = null; box.onclick = e => { if (e.target === box) box.close(); };
  $('form', box).onsubmit = async e => { e.preventDefault(); const f = e.target, r = await act('reveal', { id, pin: $('#pinIn').value }, null, f); if (!r) return; if (r.match) { match = r.match; box.close(); render(); toTop(); $('#match')?.focus({ preventScroll: true }); } else { $$('button', f).forEach(b => b.disabled = false); $('.err', f).textContent = 'That PIN does not match this name.'; $('#pinIn').select(); } };
  box.showModal();
}
document.addEventListener('submit', async e => {
  const f = e.target, k = f.dataset.form; if (!k) return; e.preventDefault(); lastBtn = e.submitter; const hostOnly = f.closest('#organizer, .hostbox, .hostform'); if (!hostOnly && !await ensure(k === 'room')) return;
  const live = document.contains(f) ? f : $(`[data-form="${k}"]`), g = {
    rsvp: async () => { const status = $('input[name=status]:checked').value, a = num('adults'), c = num('kids'); if (status !== 'no' && a + c < 1) return toast('Add at least one person.'); const r = await act('rsvp', { event: ev, status, adults: a, kids: c, need_bed: $('#need_bed').checked, diet: val('diet'), note: val('note') }, null, live); if (r) { editing = false; render(); if (status === 'yes') { go('top'); toast('Your chair is at the table'); } else { go('rsvp'); toast('Answer saved'); } if (status !== 'no' && !hh(me).reachable) details(); } },
    dish: () => act('add_dish', { event: ev, name: val('dishName'), course: val('dishCourse') }, 'Dish added', live),
    room: () => act('add_room', { event: ev, sleeps: num('rSleeps'), area: val('rArea'), nights: val('rNights'), note: val('rNote') }, 'Room posted', live),
    gift: () => act('join_gift', { event: pool(), name: val('gName'), pin: val('gPin'), wish: val('gWish') }, "You're in the hat. Remember that PIN", live),
    pledge: async () => {
      const a = num('amt') || amount; if (e.submitter?.value !== 'card') return act('pledge', { event: ev, amount: a }, 'Pledged. Thank you!', live);
      e.submitter.disabled = true; try { location.href = await pay({ code, hh: me, event: ev, amount: a, cover_fee: $('#fee').checked }); } catch (x) { toast(x.message); e.submitter.disabled = false; }
    },
    cast: async () => { const r = await act('broadcast', { event: ev, who: val('bWho'), email: $('#bMail').checked, sms: $('#bSms').checked, discord: !!$('#bDc')?.checked, subject: val('bSubject') || 'News from the family', body: val('bBody'), nonce: Date.now().toString(36) }, null, live); if (r) toast(r.queued ? `${plural(r.queued, 'message')} on the way` : 'Nobody matched. Check who you picked.'); },
    kid: () => act('add_kid', { ...($('#kHh') && { hh: val('kHh') }), candy: val('kCandy'), name: val('kName'), month: num('kMonth'), day: num('kDay') }, 'Birthday added', live),
    mailing: () => act('household', { name: hh(me).name, mailing: val('mailing') }, 'Address saved', live),
    event: () => act('set', { k: ev, v: { ...S.settings[ev], date: val('oDate'), start: val('oStart'), host: val('oHost'), address: val('oAddr'), notes: val('oNotes'), plan: val('oPlan') } }, 'Details saved', live),
    cost: () => act('fund_item', { event: ev, name: val('cName'), cost: num('cCost') }, 'Cost added', live),
    pay: () => act('set', { k: 'pay', v: { ...S.settings.pay, label: val('pLabel'), url: val('pUrl') } }, 'Payment link saved', live),
    menuitem: () => act('menu_item', { event: ev, name: val('mName'), course: val('mCourse') }, 'Added to the menu', live),
    bulk: async () => {
      const rows = val('bulk').split('\n').map(l => l.trim()).filter(Boolean); let ok = 0; const bad = [];
      for (const l of rows) {
        const email = l.match(/[^\s,;<>]+@[^\s,;<>]+\.[^\s,;<>]+/)?.[0], rest = email ? l.replace(email, ' ') : l, phone = rest.match(/\+?[\d(][\d\s().-]{8,}\d/)?.[0]?.trim(), name = (phone ? rest.replace(phone, ' ') : rest).replace(/[,;:<>\t]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (!name || (!email && !phone)) { bad.push(l); continue; }
        const f = findFamily(name), c = { ...(email && { email }), ...(phone && { phone }) };
        try { S = await call(code, 'household', { hh: f?.id || null, name: f?.name || name, ...c }); if (!f && !email && phone) S = await call(code, 'household', { hh: S.hh, name, phone }); ok++; } catch { bad.push(l); }
      }
      drafts.delete('bulk'); if (bad.length) drafts.set('bulk', bad.join('\n')); render(); toast(bad.length ? `${ok} added. Fix the ones still in the box.` : `${plural(ok, 'family', 'families')} added`);
    },
    discord: () => act('set_discord', { url: val('dcUrl') }, 'Discord connected. Watch the channel.', live),
    family: () => act('household', { hh: null, name: val('famName') }, 'Chair added', live),
    budget: () => act('set', { k: 'gift', v: { budget: num('gBudget') || null } }, 'Saved', live),
  }; g[k]?.();
});
document.addEventListener('change', e => { const i = e.target, row = i.closest('[data-dish-row]');
  if (row) return void silent('edit_dish', { id: row.dataset.dishRow, name: $('input', row).value.trim(), course: row.dataset.course, hh: $('select', row).value || null });
  const con = i.closest('[data-contact]'); if (con) { const id = con.dataset.contact, [ph, em] = $$('input', con); if (!em.checkValidity()) return toast('That email does not look right.'); return void silent('household', { hh: id, name: hh(id).name, phone: ph.value.trim(), ...(em.value.trim() && { email: em.value.trim() }) }); }
  if (i.id === 'fill') return void act('food_fill', { event: ev, days: i.value }, i.value === '0' ? 'Off. Open dishes stay open.' : 'Deadline set');
  if (i.name === 'textvia') return void act('texts', { on: true, via: i.value }, i.value === 'telnyx' ? 'Texts go out from your Telnyx number' : 'Texts go out from your iPhone');
  if (i.name === 'nagmode') return void act('nag_mode', { event: ev, mode: i.value }, i.value === 'relentless' ? 'They will regret not answering' : 'Going easy on them');
  const hd = i.closest('[data-heads]'); if (hd) { const [a, k, al] = $$('input', hd), adults = +a.value || 0, kids = +k.value || 0; if (adults + kids < 1) return toast('Add at least one person.'); return void silent('mark', { hh: hd.dataset.heads, event: ev, status: hd.dataset.status, adults, kids, diet: al.value.trim() }).then(() => { hero(); scene?.setSeats(families()); }); }
  if (i.dataset.candy) return void silent('kid_candy', { id: i.dataset.candy, candy: i.value.trim() });
  if (i.dataset.mark) { const id = i.dataset.mark, here = i.value === 'yes' || i.value === 'maybe'; return void act('mark', { hh: id, event: ev, status: i.value }, here ? 'Now add how many people' : 'Chair updated').then(() => here && document.getElementById('fa-' + id)?.select()); }
  if (i.name === 'foodmode') return void act('food_mode', { event: ev, mode: i.value }, i.value === 'auto' ? 'Everyone coming has a dish' : 'Families pick their own'); if (i.id === 'fee') payLabel(); if (i.dataset.received) act('received', { id: i.dataset.received, on: i.checked }, i.checked ? 'Marked received' : 'Marked unpaid'); });
document.addEventListener('input', e => { const i = e.target; if (!i.id || !i.closest('[data-form]') || i.id === 'gPin') return; if (i.type === 'radio') $$(`input[name="${i.name}"]`).forEach(x => drafts.set(x.id, x.checked)); else drafts.set(i.id, i.type === 'checkbox' ? i.checked : i.value); if (i.id === 'amt') payLabel(); if (i.id === 'amt' && i.value) $$('[data-amt]').forEach(x => x.setAttribute('aria-pressed', false)); });

/* ---------- start ---------- */
async function unlock(c, quiet) {
  try { S = await call(c, 'state', { hh: me }); code = c; mem.set('code', c); }
  catch (e) { if (/code is not right/.test(e.message)) mem.set('code', null); if (!quiet || !/code is not right/.test(e.message)) $('#gate .err').textContent = e.message; return false; }
  if (!upcoming().includes(ev)) ev = upcoming()[0];
  render(); return true;
}
$('#gate').onsubmit = async e => { e.preventDefault(); const b = $('button', e.target); $('#gate .err').textContent = ''; b.disabled = true; const ok = await unlock($('#code').value.trim()); b.disabled = false; if (ok) onboard(); };
const inHash = location.hash.match(/^#k=([^&]+)(?:&go=(\w+))?$/), paid = new URLSearchParams(location.search).get('paid'); if (inHash) history.replaceState(null, '', location.pathname);
const saved = inHash ? decodeURIComponent(inHash[1]) : PREVIEW ? 'preview' : mem.get('code');
ev = !PREVIEW && upcoming().includes(mem.get('ev')) ? mem.get('ev') : upcoming()[0];
hero(); if (saved) { $('#gate').hidden = true; unlock(saved, !inHash).then(async ok => {
  $('#gate').hidden = ok; if (!ok) return;
  if (paid) { history.replaceState(null, '', location.pathname); go('fund'); toast(paid === '1' ? 'Paid. Thank you!' : 'No charge made'); if (paid === '1') setTimeout(() => act('state'), 4000); }
  else if (inHash?.[2]) { if (await ensure()) go(inHash[2]); } else if (inHash) onboard();
}); }

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
document.fonts.load('40px Caprasimo').catch(() => {}).then(() => import('./scene.js?v=20261227132448')).then(m => {
  scene = m.createTable($('#table'), { still, onSeat: f => { if (!S) return $('#code').focus(); if (f.id === me) return go('rsvp'); toast(f.state === 'yes' ? `${f.name}: ${plural(f.r.adults + f.r.kids, 'person', 'people')} coming` : f.state === 'no' ? `${f.name} can't make it` : f.state === 'maybe' ? `${f.name} might come` : `${f.name} hasn't answered yet`); } });
  scene.setTheme(theme(ev)); if (S) render(); else scene.setSeats(null); scene.setSheet($('#flow').open); window.__scene = scene;
}).catch(e => { console.error('3D table unavailable', e); });
addEventListener('scroll', () => { scene?.setScroll(Math.min(1, scrollY / innerHeight)); solid(); }, { passive: true });
// iPhones zoom in when a field is tapped and stay there, which throws the bars off the screen
if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent))) {
  $('meta[name=viewport]').content += ', maximum-scale=1'; addEventListener('gesturestart', e => e.preventDefault());
  addEventListener('focusout', () => setTimeout(() => { if (visualViewport?.offsetTop) scrollTo(scrollX, scrollY); }, 120));
}
// pick up what the rest of the family did, unless someone is mid-form
document.addEventListener('visibilitychange', async () => { if (document.hidden || !code || drafts.size || $('#whoBox').open) return; try { const s = await call(code, 'state', { hh: me }); if (!drafts.size) { S = s; render(); } } catch { /* offline, keep what we have */ } });
