// Fält med felmeddelanden, paneler, frågor och statusmeddelanden.
import { esc, $, $$, parseNum, numInput } from './util.js';

// ---------- Fält ----------
let fid = 0;
/** kind: text, date, kr, num, int. req = måste fyllas i, pos = större än 0, neg = får vara negativt. */
export function field({ name = '', label, kind = 'text', value = '', hint = '', ph = '', req = false, pos = false, neg = false, attrs = '', id = '', hidden = false, cls = '' }) {
  const i = 'f' + (++fid), isNum = ['kr', 'num', 'int'].includes(kind);
  return `<div class="fld ${cls}" ${id ? `id="${id}"` : ''} ${hidden ? 'hidden' : ''}><label for="${i}">${label}${req ? ' <span aria-hidden="true">*</span>' : ''}</label>
    <input id="${i}" ${name ? `name="${name}"` : ''} type="${kind === 'date' ? 'date' : 'text'}" ${isNum ? `data-num="${kind}" inputmode="${kind === 'int' ? 'numeric' : 'decimal'}"` : ''} value="${esc(isNum ? numInput(value, kind) : value)}" placeholder="${esc(ph)}" autocomplete="off" ${req ? 'required' : ''} ${pos ? 'data-pos' : ''} ${neg ? 'data-neg' : ''} aria-describedby="${i}-e${hint ? ` ${i}-h` : ''}" ${attrs}>
    <p class="err" id="${i}-e" hidden></p>${hint ? `<p class="hint" id="${i}-h">${hint}</p>` : ''}</div>`;
}
export function select({ name = '', label, options, value, hint = '', attrs = '' }) {
  const i = 'f' + (++fid);
  return `<div class="fld"><label for="${i}">${label}</label><select id="${i}" ${name ? `name="${name}"` : ''} ${hint ? `aria-describedby="${i}-h"` : ''} ${attrs}>${options.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>${hint ? `<p class="hint" id="${i}-h">${hint}</p>` : ''}</div>`;
}
export const checkbox = (name, label, on, attrs = '') => `<label class="check"><input type="checkbox" ${name ? `name="${name}"` : ''} ${on ? 'checked' : ''} ${attrs}><span>${label}</span></label>`;
export const chips = (name, options, value, attrs = '') => options.map(([v, t]) => `<label class="chip"><input type="radio" name="${name}" value="${esc(v)}" ${v === value ? 'checked' : ''} ${attrs}><span>${esc(t)}</span></label>`).join('');

export function setError(el, msg) {
  const e = document.getElementById(el.id + '-e');
  if (!e) return;
  e.textContent = msg; e.hidden = !msg;
  if (msg) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
}
/** Kontrollerar ett fält och visar felet under det. Ger true om värdet går att använda. */
export function check(el) {
  let msg = '';
  const kind = el.dataset.num;
  if (kind) {
    const r = parseNum(el.value, kind), shown = el.value.trim();
    if (r.empty) { if (el.required) msg = kind === 'kr' ? 'Skriv ett belopp, till exempel 12 500.' : 'Skriv ett tal.'; }
    else if (isNaN(r.value)) msg = `”${shown}” går inte att tolka. Skriv till exempel ${{ kr: '12 500 eller 12 500,50', num: '3,2', int: '38' }[kind]}.`;
    else if (r.value < 0 && !('neg' in el.dataset)) msg = 'Värdet kan inte vara negativt.';
    if (!msg && 'pos' in el.dataset && r.value <= 0) msg = 'Skriv ett värde som är större än 0.';
  } else if (el.required && !el.value.trim()) msg = el.type === 'date' ? 'Välj ett datum.' : 'Det här måste fyllas i.';
  setError(el, msg);
  return !msg;
}
export const numOf = el => parseNum(el.value, el.dataset.num).value;
const active = f => $$('input,select', f).filter(e => !e.closest('[hidden]'));
/** Formulärets värden: tal som tal, kryssrutor som true/false. Dolda talfält ger 0. */
function values(f) {
  const out = {};
  for (const e of f.elements) {
    if (!e.name) continue;
    if (e.type === 'checkbox') out[e.name] = e.checked;
    else if (e.type === 'radio') { if (e.checked) out[e.name] = e.value; }
    else if (e.dataset.num) { const r = parseNum(e.value, e.dataset.num); out[e.name] = isNaN(r.value) ? 0 : r.value; if (r.empty) (out.$empty ??= {})[e.name] = true; }
    else out[e.name] = e.value.trim();
  }
  out.$empty ??= {};
  return out;
}
// Visa hur beloppet tolkades så fort man lämnar fältet, och ta bort felet så fort det är rättat.
// Lyssnar i fångstfasen, så att sidornas egna change-hanterare ser det färdiga värdet.
document.addEventListener('change', e => { const el = e.target; if (el.dataset?.num && check(el) && el.value.trim()) el.value = numInput(numOf(el), el.dataset.num); }, true);
document.addEventListener('input', e => { if (e.target.getAttribute?.('aria-invalid')) check(e.target); });

// ---------- Statusmeddelanden ----------
let toastTimer;
/** Visar ett meddelande. Med undo visas en Ångra-knapp, och meddelandet ligger kvar längre. */
export function toast(msg, undo) {
  const box = $('#toast');
  const hide = () => { box.classList.remove('show'); box.replaceChildren(); };
  clearTimeout(toastTimer);
  const span = document.createElement('span'); span.textContent = msg;
  box.replaceChildren(span);
  if (undo) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Ångra';
    b.onclick = async () => { hide(); clearTimeout(toastTimer); await undo(); toast('Ångrat'); };
    box.append(b);
  }
  box.classList.add('show');
  const wait = () => { toastTimer = setTimeout(() => box.matches(':hover, :focus-within') ? wait() : hide(), undo ? 8000 : 4000); };
  wait();
}

// ---------- Paneler ----------
/** Selektor som hittar samma knapp eller fält igen efter att sidan har ritats om. */
export const keyOf = el => { const a = ['data-act', 'data-change', 'data-id', 'data-key', 'name'].filter(k => el.hasAttribute?.(k)); return a.length ? a.map(k => `[${k}="${CSS.escape(el.getAttribute(k))}"]`).join('') : null; };
let cur = null, asking = false;
/** Ja/nej-fråga i appens eget utseende. */
export function ask(title, text, ok, danger = false) {
  return new Promise(res => {
    asking = true;
    const d = document.createElement('dialog'); d.className = 'ask'; d.setAttribute('aria-labelledby', 'ask-t');
    d.innerHTML = `<h2 id="ask-t">${esc(title)}</h2><p>${esc(text)}</p><div class="actions"><button class="btn" value="0" autofocus>Avbryt</button><button class="btn ${danger ? 'danger' : 'primary'}" value="1">${esc(ok)}</button></div>`;
    let yes = false;
    d.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { yes = b.value === '1'; d.close(); } });
    d.addEventListener('close', () => { asking = false; d.remove(); res(yes); });
    document.body.append(d); d.showModal();
  });
}
const snapshot = f => JSON.stringify($$('input,select', f).map(e => /checkbox|radio/.test(e.type) ? e.checked : e.value));

/**
 * Öppnar en panel med ett formulär. Den stängs med Stäng, Esc eller bakåt, och frågar först om något osparat finns.
 * onSubmit(värden) får returnera { name, msg } för att visa ett fel vid ett fält och hålla panelen öppen.
 * onDone körs när panelen är stängd och adressen är återställd.
 */
export function openSheet({ title, body, submit = 'Spara', onSubmit, onDelete, deleteLabel = 'Ta bort', init, onDone = () => { } }) {
  const d = document.createElement('dialog'); d.className = 'sheet'; d.setAttribute('aria-labelledby', 'sheet-t');
  d.innerHTML = `<form novalidate><header><h2 id="sheet-t" tabindex="-1">${esc(title)}</h2><button type="button" class="link" data-x="close">Stäng</button></header>
    <div class="sheet-body">${body}${/ required /.test(body) ? '<p class="hint">* måste fyllas i</p>' : ''}</div>
    <footer>${onSubmit ? `<button class="btn primary big">${esc(submit)}</button>` : ''}${onDelete ? `<button type="button" class="btn danger" data-x="del">${esc(deleteLabel)}</button>` : ''}</footer></form>`;
  document.body.append(d);
  const f = $('form', d);
  let busy = false;
  const opener = keyOf(document.activeElement);
  // Fokus tillbaka till knappen som öppnade panelen, även om sidan har ritats om under tiden.
  const refocus = () => { if (document.activeElement === document.body) ($(opener || '#x') || $('main h1'))?.focus({ preventScroll: true }); };
  const shut = () => { cur = null; d.close(); d.remove(); };
  // Stäng och backa ur panelens post i historiken.
  const leave = () => new Promise(res => {
    shut();
    const done = () => { clearTimeout(t); removeEventListener('popstate', done); res(); };
    const t = setTimeout(done, 400);
    addEventListener('popstate', done); history.back();
  });
  let start;
  const dirty = () => onSubmit && snapshot(f) !== start;
  const mayClose = async () => !dirty() || await ask('Stänga utan att spara?', 'Det du har skrivit försvinner.', 'Stäng ändå');
  const tryClose = async () => { if (!busy && !asking && await mayClose()) { await leave(); refocus(); } };
  f.addEventListener('submit', async e => {
    e.preventDefault(); if (busy || !onSubmit) return;
    const bad = active(f).filter(x => !check(x));
    if (bad.length) { bad[0].focus(); return; }
    busy = true;
    try {
      const err = await onSubmit(values(f));
      if (err?.msg) { const el = f.elements[err.name]; setError(el, err.msg); el.focus(); return; }
      await leave(); await onDone(); refocus();
    } finally { busy = false; }
  });
  d.addEventListener('click', async e => {
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'close' || e.target === d) tryClose();
    else if (x === 'del' && !busy) { busy = true; await onDelete(); await leave(); await onDone(); refocus(); }
  });
  d.addEventListener('cancel', e => { if (e.target === d) { e.preventDefault(); tryClose(); } });
  history.pushState({ ...history.state, sheet: true }, '');
  cur = {
    shut,
    async back() {
      if (!dirty()) { shut(); refocus(); return; }
      history.pushState({ ...history.state, sheet: true }, '');
      tryClose();
    },
  };
  init?.(f);
  start = snapshot(f);
  d.showModal();
  ($('[autofocus]', f) || $('#sheet-t', d)).focus();
}
addEventListener('popstate', () => cur?.back());
export const closeSheets = () => cur?.shut();
