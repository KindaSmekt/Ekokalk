import { db, getSetting, setSetting, exportAll, importAll } from './db.js';
import { kr, pct, esc, $, $$, today, yesterday, thisMonth, monthName, shortMonth, dayName, cap, addMonths, download } from './util.js';
import { field, select, checkbox, chips, check, numOf, toast, ask, openSheet, closeSheets, keyOf } from './ui.js';
import { lineChart, barChart, mountCharts } from './charts.js';
import { lunchDays, interestDeduction, loanMonth, loanSchedule, perMonth, simulate, amortRequirement, kvCosts, childBenefit, kalp, homeSale, csnEstimate } from './calc.js';
import { paramsFor, yearsKnown, VERIFIED, KV, PM_SCENARIOS, INFLATION_TARGET, KALKYLRANTA_DEFAULT, HOME_SALE, mortgageRulesAt, largeFamilySupplement } from './params.js';
import { incomeTax, marginalRate } from './tax.js';

const view = $('#view');

// ---------- Standardvärden ----------
// null = hämta värdet från regeltabellen (js/params.js) för beräkningsåret.
const DEFAULT_SETTINGS = {
  taxYear: 0,          // 0 = innevarande år
  iskRate: null, iskFree: null,
  deductionLimit: null, deductionLow: null, deductionHigh: null,
  horizon: 20, inflation: INFLATION_TARGET,
  kalkylranta: KALKYLRANTA_DEFAULT, kalpDeduction: 1, propertyValue: 0, scenarioSpread: 2,
};
const AUTO_KEYS = ['iskRate', 'iskFree', 'deductionLimit', 'deductionLow', 'deductionHigh'];
const DEFAULT_HOUSEHOLD = { members: [], kommunal: null, begravning: null, kyrka: 0, csn: [], otherIncome: 0, housingBenefit: 0, childrenOverride: null };
const curYear = () => new Date().getFullYear();
const DEFAULT_CATEGORIES = [
  ['Lön', 'in'], ['Övriga inkomster', 'in'],
  ['Boende', 'ut'], ['Mat & hushåll', 'ut'], ['Transport', 'ut'], ['Försäkringar', 'ut'], ['Abonnemang', 'ut'],
  ['Nöje & restaurang', 'ut'], ['Kläder', 'ut'], ['Hälsa', 'ut'], ['Sparande', 'ut'], ['Övrigt', 'ut'],
];

// ---------- Moduler ----------
// Delar av en sida som kan döljas. calc = påverkar beräkningarna: en dold modul räknas inte med.
const MODULES = [
  { id: 'o-hist', page: 'Översikt', name: 'Senaste sex månaderna', on: true },
  { id: 'o-top', page: 'Översikt', name: 'Vart pengarna gick', on: true },
  { id: 'o-boende', page: 'Översikt', name: 'Boende och lån', on: true },
  { id: 'o-hushall', page: 'Översikt', name: 'Planerad månad', on: true },
  { id: 'o-prognos', page: 'Översikt', name: 'Kapitalprognos', on: true },
  { id: 'o-tx', page: 'Översikt', name: 'Senaste transaktionerna', on: true },
  { id: 'h-skatt', page: 'Hushåll', name: 'Lön efter skatt (detaljer)', on: true },
  { id: 'bidrag', page: 'Hushåll', name: 'Bidrag och andra inkomster', on: false, calc: true },
  { id: 'csn', page: 'Hushåll', name: 'CSN-lån', on: false, calc: true },
  { id: 'kv', page: 'Hushåll', name: 'Levnadskostnader (Konsumentverket)', on: true, calc: true },
  { id: 'l-kansl', page: 'Boende', name: 'Räntekänslighet', on: true },
  { id: 'l-plan', page: 'Boende', name: 'Amorteringsplan', on: true },
  { id: 'l-kalp', page: 'Boende', name: 'Bolåneregler och KALP', on: true },
  { id: 'l-sale', page: 'Boende', name: 'Försäljning av bostad', on: false },
  { id: 'p-ar', page: 'Prognos', name: 'År för år', on: true },
];let modState = {};
const loadModules = async () => { modState = await getSetting('modules', {}); };
const modOn = id => modState[id] ?? MODULES.find(m => m.id === id)?.on ?? true;
async function setModule(id, on) {
  modState = { ...modState, [id]: on }; await setSetting('modules', modState);
  const m = MODULES.find(x => x.id === id);
  toast(on ? `${m.name} visas${m.calc ? ' och räknas med' : ''}` : `${m.name} dold${m.calc ? ' och räknas inte med' : ''}`);
}
const modList = ms => ms.map(m => checkbox('', `${esc(m.name)}${m.calc ? ' <span class="tag">räknas</span>' : ''}`, modOn(m.id), `data-mod-toggle="${m.id}"`)).join('');

async function settings() {
  const out = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) out[k] = await getSetting(k, v);
  out.year = out.taxYear || curYear();
  out.P = paramsFor(out.year);
  for (const k of AUTO_KEYS) { out[k + 'Auto'] = out[k] == null; if (out[k] == null) out[k] = out.P[k]; }
  // ISK per kalenderår i prognosen, om inget eget värde är satt
  out.iskRateFor = y => out.iskRateAuto ? paramsFor(curYear() + y - 1).iskRate : out.iskRate;
  out.iskFreeFor = y => out.iskFreeAuto ? paramsFor(curYear() + y - 1).iskFree : out.iskFree;
  return out;
}
const household = async () => ({ ...DEFAULT_HOUSEHOLD, ...(await getSetting('household', {})) });
const saveHousehold = h => setSetting('household', h);

/** Samlad hushållsekonomi per månad: netto efter skatt, bidrag, CSN, Konsumentverkets kostnader. */
function householdSummary(h, s, loans = []) {
  const P = s.P;
  const opt = { year: s.year, params: P, kommunal: h.kommunal ?? P.kommunalskatt, begravning: h.begravning ?? P.begravning, kyrka: h.kyrka || 0 };
  const adults = h.members.filter(m => (m.age ?? 30) >= 18);
  const earners = h.members.filter(m => (m.gross || 0) > 0);
  // Ränteavdrag: avdragsgilla räntor delas lika mellan de som har inkomst.
  const dedInterest = loans.reduce((a, l) => a + (l.deductible !== false ? loanMonth(l).interest * 12 : 0), 0);
  const nb = Math.max(1, earners.length);
  const credit = earners.length ? interestDeduction(dedInterest / nb, s) : 0;
  const taxes = h.members.map(m => (m.gross || 0) > 0 ? incomeTax(m.gross * 12, { ...opt, age: m.age, interestCredit: credit }) : null);
  const net = taxes.reduce((a, t) => a + (t ? t.net / 12 : 0), 0);
  const netNoInterest = h.members.reduce((a, m) => a + ((m.gross || 0) > 0 ? incomeTax(m.gross * 12, { ...opt, age: m.age }).net / 12 : 0), 0);
  const interestCredit = net - netNoInterest;
  const unused = taxes.reduce((a, t) => a + (t ? t.interestUnused : 0), 0);
  const kids = h.childrenOverride ?? h.members.filter(m => (m.age ?? 30) < 16).length;
  const cb = modOn('bidrag') ? childBenefit(kids, P.childBenefit) : 0;
  const extra = modOn('bidrag') ? (h.housingBenefit || 0) + (h.otherIncome || 0) : 0;
  const csn = !modOn('csn') ? 0 : h.csn.reduce((a, c) => a + (c.annual > 0 ? c.annual : csnEstimate(c.debt, P.csnRate, c.years, P.pbb, P.csnMinShare)) / 12, 0);
  const kvAll = h.members.length ? kvCosts(h.members) : null;
  const kv = modOn('kv') ? kvAll : null;
  const income = netNoInterest + cb + extra;
  return { opt, taxes, net, netNoInterest, interestCredit, interestUnused: unused, kids, childBenefit: cb, bidrag: cb + extra, csn, kv, kvAll, adults, earners, income,
    afterLiving: income - (kv?.total || 0) - csn, borrowers: nb };
}
async function ensureSeed() {
  if ((await db.all('categories')).length === 0) {
    await db.bulkPut('categories', DEFAULT_CATEGORIES.map(([name, type], i) => ({ id: 'c' + i, name, type, budget: 0, order: i })));
  }
}
// saving = pengar i kategorin räknas som sparade, inte som utgift. Äldre data saknar fältet: då gäller det kategorin Sparande.
const categories = async () => (await db.all('categories')).map(c => ({ ...c, saving: c.type === 'ut' && (c.saving ?? c.name === 'Sparande') })).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

/** Summerar transaktioner. ut = utgifter utan sparande, left = inkomster minus allt som gått ut, rate = sparkvot i procent. */
function sumTx(list, cats) {
  const saving = new Set(cats.filter(c => c.saving).map(c => c.id));
  const r = { inc: 0, ut: 0, saved: 0, by: {} };
  for (const t of list) {
    r[t.type === 'in' ? 'inc' : saving.has(t.categoryId) ? 'saved' : 'ut'] += t.amount;
    r.by[t.categoryId] = (r.by[t.categoryId] || 0) + t.amount;
  }
  r.left = r.inc - r.ut - r.saved;
  r.rate = r.inc ? (r.left + r.saved) / r.inc * 100 : null;
  return r;
}

// ---------- Router ----------
const routes = { '': dashboard, manad, hushall, boende, prognos, installningar };
const ALIAS = { privat: 'manad', lan: 'boende' }; // adresser från äldre versioner
let pageKey = null, params = new URLSearchParams();
const parseHash = () => { const [k, q] = location.hash.replace(/^#\/?/, '').split('?'); const key = ALIAS[k] || k; return [routes[key] ? key : '', new URLSearchParams(q)]; };

// Läget på sidan sparas i historikposten, så att bakåt och omladdning hamnar där man var.
history.scrollRestoration = 'manual';
let scrollTimer;
const saveScroll = () => { clearTimeout(scrollTimer); history.replaceState({ ...history.state, y: scrollY }, ''); };
addEventListener('scroll', () => { clearTimeout(scrollTimer); scrollTimer = setTimeout(saveScroll, 200); }, { passive: true });
document.addEventListener('click', e => { if (e.target.closest('a[href^="#"]')) saveScroll(); }, true);

async function render() {
  clearTimeout(scrollTimer);
  const y = history.state?.y || 0, was = pageKey;
  closeSheets();
  [pageKey, params] = parseHash();
  $$('nav a').forEach(a => { if (a.getAttribute('href') === '#/' + pageKey) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  await loadModules();
  await refresh();
  if (was === pageKey) return;
  if (was !== null) $('h1', view)?.focus({ preventScroll: true });
  scrollTo(0, y);
}
async function refresh() {
  try { await routes[pageKey](); } catch (e) { console.error(e); view.innerHTML = `<div class="wrap"><p class="alert">Något gick fel: ${esc(e.message)}</p></div>`; }
}
addEventListener('hashchange', render);

/**
 * Ritar en sida. Fokus, markör och halvskriven text i fältet man står i förs över till den nya versionen,
 * så att man inte tappar platsen när något sparas.
 */
function paint({ title, hero, body, page }) {
  const act = document.activeElement, inView = view.contains(act), key = inView && keyOf(act);
  const typed = inView && act.matches('input[type=text]') && act.value !== act.defaultValue ? act.value : null, caret = act?.selectionStart;
  view.innerHTML = hero + `<div class="wrap">${body}</div>`;
  const mods = MODULES.filter(m => m.page === page);
  $$('section[data-mod]', view).forEach(s => { if (!modOn(s.dataset.mod)) s.remove(); });
  $$('.cols', view).forEach(g => { if (!g.children.length) g.remove(); });
  if (mods.length) {
    const off = mods.filter(m => !modOn(m.id)).length;
    $('.wrap', view).insertAdjacentHTML('beforeend', `<p class="custom"><button class="btn" data-act="customize">Anpassa sidan${off ? ` (${off} ${off > 1 ? 'dolda' : 'dold'})` : ''}</button></p>`);
    handlers.customize = () => openSheet({
      title: 'Anpassa sidan', body: `<p>Välj vad som visas. Delar märkta <span class="tag">räknas</span> påverkar beräkningarna och räknas inte med när de är dolda.</p><div class="mod-list">${modList(mods)}</div>`,
      init: f => f.addEventListener('change', async e => { await setModule(e.target.dataset.modToggle, e.target.checked); refresh(); }),
    });
  }
  document.title = title + ' – Ekonomi';
  mountCharts(view);
  if (key) {
    const el = $(key, view) || $('h1', view);
    el.focus({ preventScroll: true });
    if (typed != null && el.matches('input[type=text]')) { el.value = typed; try { el.setSelectionRange(caret, caret); } catch { } }
  }
}
/** Det gröna fältet högst upp: sidans namn och dess viktigaste siffra. */
const hero = ({ h1, left = '', big = '', sub = '', extra = '' }) => `<header class="hero"><div class="in"><div class="hero-top">${left || `<h1 tabindex="-1">${h1}</h1>`}${pageKey === 'installningar' ? '' : '<a class="set" href="#/installningar">Inställningar</a>'}</div>
  ${big ? `<p class="big">${big}</p>` : ''}${sub ? `<p class="sub">${sub}</p>` : ''}${extra}</div></header>`;

// Delegerade händelser per vy
let handlers = {};
view.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el && handlers[el.dataset.act]) handlers[el.dataset.act](el, e); });
view.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el && handlers[el.dataset.change] && (!el.dataset.num || check(el))) handlers[el.dataset.change](el, e); });

// ---------- Byggstenar ----------
const kvRow = (label, value, cls = '') => `<div class="${cls}"><span>${label}</span><b>${value}</b></div>`;
const minus = v => v ? '−' + kr(v) : kr(0);
const how = (html, title = 'Så räknas det') => `<details class="how"><summary>${title}</summary>${html}</details>`;
const head = (h2, btn = '') => `<div class="head"><h2>${h2}</h2>${btn}</div>`;
const btn = (act, label, attrs = '') => `<button class="btn" data-act="${act}" ${attrs}>${label}</button>`;
const addBtn = '<button class="add" data-act="addTx">Lägg till</button>';
/** Rad som öppnar en ändringspanel. */
const editRow = (act, id, main, sub, amount, amountSub = '') => `<li><button class="row" data-act="${act}" data-id="${esc(id)}"><span class="r-main">${main}${sub ? `<small>${sub}</small>` : ''}</span><span class="r-num">${amount}${amountSub ? `<small>${amountSub}</small>` : ''}</span></button></li>`;
const bySize = o => (a, b) => (o[b.id] || 0) - (o[a.id] || 0);
const dayOf = t => t.date > today() ? 'Kommande' : dayName(t.date);

/** Budgetstapel: strecket är budgeten, och det som går förbi är rött. Sparande utöver planen är inte rött. */
function budgetBar(c, a) {
  const b = c.budget || 0, over = a - b, bad = over > 0 && !c.saving && c.type === 'ut';
  const scale = Math.max(b * 1.25, a), w = v => (v / scale * 100).toFixed(1) + '%';
  const txt = c.type === 'in' || c.saving ? (over === 0 ? 'enligt plan' : over > 0 ? kr(over) + ' mer än planerat' : kr(-over) + (c.saving ? ' kvar att spara' : ' kvar att få in')) : over > 0 ? kr(over) + ' över' : kr(-over) + ' kvar';
  return `<span class="bb"><span class="bb-t"><span>${esc(c.name)}</span><span class="${bad ? 'neg' : ''}">${txt}</span></span>
    <span class="bar"><i class="${bad ? 'over' : ''}" style="width:${w(a)}"></i><u style="left:${w(b)}"></u></span><small>${kr(a)} av ${kr(b)}</small></span>`;
}

// ---------- Transaktioner: panelen används både på Översikt och Månad ----------
async function txSheet({ t = null, month = thisMonth(), done = refresh }) {
  const [cats, all] = await Promise.all([categories(), db.all('transactions')]);
  const freq = {}; all.forEach(x => { freq[x.categoryId] = (freq[x.categoryId] || 0) + 1; });
  const type = t?.type || 'ut';
  const catChips = ty => {
    const cs = cats.filter(c => c.type === ty), sorted = [...cs].sort(bySize(freq)), sel = t?.type === ty && cs.some(c => c.id === t.categoryId) ? t.categoryId : sorted[0]?.id;
    const top = sorted.slice(0, 5); if (sel && !top.some(c => c.id === sel)) top[4] = cs.find(c => c.id === sel);
    const rest = cs.filter(c => !top.includes(c)), opt = c => [c.id, c.name];
    return chips('categoryId', top.map(opt), sel) + (rest.length ? `<button type="button" class="chip more"><span>Fler</span></button><span class="rest" hidden>${chips('categoryId', rest.map(opt), sel)}</span>` : '');
  };
  const date = t?.date || (month === thisMonth() ? today() : month + '-01');
  const when = date === today() ? 'idag' : date === yesterday() ? 'igar' : 'annat';
  let saved;
  openSheet({
    title: t ? 'Ändra post' : 'Ny post', submit: t ? 'Spara' : 'Lägg till',
    body: `<fieldset class="chips"><legend class="sr">Typ</legend>${chips('type', [['ut', 'Utgift'], ['in', 'Inkomst']], type)}</fieldset>
      ${field({ name: 'amount', label: 'Belopp (kr)', kind: 'kr', value: t?.amount, req: true, pos: true, ph: '0', cls: 'huge', attrs: t ? '' : 'autofocus' })}
      <fieldset><legend>Kategori</legend><div class="chips" id="cats">${catChips(type)}</div></fieldset>
      <fieldset><legend>Datum</legend><div class="chips">${chips('when', [['idag', 'I dag'], ['igar', 'I går'], ['annat', 'Välj datum']], when)}</div>
      ${field({ name: 'date', label: '<span class="sr">Datum</span>', kind: 'date', value: date, req: true, id: 'dateF', hidden: when !== 'annat' })}</fieldset>
      ${field({ name: 'note', label: 'Beskrivning (frivilligt)', value: t?.note, ph: 't.ex. ICA, hyra' })}
      ${checkbox('recurring', 'Återkommer varje månad', t?.recurring)}`,
    init: f => {
      f.addEventListener('change', e => {
        if (e.target.name === 'type') $('#cats', f).innerHTML = catChips(e.target.value);
        if (e.target.name === 'when') { $('#dateF', f).hidden = e.target.value !== 'annat'; if (e.target.value === 'idag') f.elements.date.value = today(); if (e.target.value === 'igar') f.elements.date.value = yesterday(); }
      });
      f.addEventListener('click', e => { if (e.target.closest('.more')) { e.target.closest('.more').remove(); const r = $('.rest', f); r.hidden = false; $('input', r).focus(); } });
    },
    onSubmit: async d => {
      saved = { ...(t || {}), type: d.type, date: d.date, categoryId: d.categoryId, amount: d.amount, note: d.note, recurring: d.recurring };
      await db.put('transactions', saved);
      toast(t ? 'Ändrad' : `${kr(d.amount)} tillagd`);
    },
    onDelete: t && (async () => { await db.del('transactions', t.id); toast('Posten är borttagen', async () => { await db.put('transactions', t); await refresh(); }); }),
    onDone: () => done(saved),
  });
}

// ---------- Översikt ----------
async function dashboard() {
  const s = await settings();
  const [tr, cats, loans, costs, inv, h] = await Promise.all([db.all('transactions'), categories(), db.all('loans'), db.all('costs'), db.all('investments'), household()]);
  const ym = thisMonth(), inMonth = tr.filter(t => t.date.startsWith(ym)), m = sumTx(inMonth, cats);

  // Högst fyra delar plus det som är kvar: de största utgifterna, sparande för sig och resten som Övrigt.
  const outCats = cats.filter(c => c.type === 'ut' && m.by[c.id] > 0).sort(bySize(m.by));
  const known = new Set(cats.map(c => c.id)), orphan = inMonth.filter(t => t.type === 'ut' && !known.has(t.categoryId)).reduce((a, t) => a + t.amount, 0);
  const spend = outCats.filter(c => !c.saving), keep = m.saved ? 2 : 3;
  const top = spend.length + (orphan ? 1 : 0) <= keep + 1 ? spend : spend.slice(0, keep), rest = spend.filter(c => !top.includes(c));
  const overBy = c => c.budget && !c.saving ? Math.max(0, m.by[c.id] - c.budget) : 0;
  const parts = top.map(c => ({ name: c.name, v: m.by[c.id], over: overBy(c) ? `${kr(overBy(c))} över budget` : '' }));
  if (m.saved) parts.push({ name: 'Sparande', v: m.saved, over: '' });
  parts.sort((a, b) => b.v - a.v);
  const restSum = rest.reduce((a, c) => a + m.by[c.id], 0) + orphan;
  if (restSum) parts.push({ name: 'Övrigt', v: restSum, over: rest.filter(overBy).map(c => `${c.name} ${kr(overBy(c))} över budget`).join('<br>'), sub: rest.map(c => c.name).join(', ') });
  const strip = parts.length || m.left > 0 ? `<div class="strip" aria-hidden="true">${parts.map((p, i) => `<i class="p${i}" style="flex:${p.v}"></i>`).join('')}${m.left > 0 ? `<i class="left" style="flex:${m.left}"></i>` : ''}</div>` : '';

  const months = Array.from({ length: 6 }, (_, i) => addMonths(ym, i - 5)), ms = months.map(x => sumTx(tr.filter(t => t.date.startsWith(x)), cats));
  const lm = loans.map(l => loanMonth(l)), hs = householdSummary(h, s, loans);
  const loanInt = lm.reduce((a, x) => a + x.interest, 0), loanAm = lm.reduce((a, x) => a + x.amort, 0);
  const dedInt = loans.reduce((a, l, i) => a + (l.deductible !== false ? lm[i].interest : 0), 0);
  const ded = interestDeduction(dedInt * 12 / hs.borrowers, s) * hs.borrowers / 12;
  const drift = costs.reduce((a, c) => a + perMonth(c), 0), housing = loanInt - ded + loanAm + drift;
  const sim = inv.length ? simulate(inv, { years: s.horizon, iskRateFor: s.iskRateFor, iskFreeFor: s.iskFreeFor, inflation: s.inflation }) : null;
  const recent = [...tr].filter(t => t.date <= today()).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  const cn = id => cats.find(c => c.id === id)?.name || 'Okategoriserat';

  handlers = {
    addTx: () => txSheet({}),
    editTx: el => txSheet({ t: tr.find(t => t.id === el.dataset.id) }),
  };
  paint({
    title: 'Översikt', page: 'Översikt',
    hero: hero({
      h1: `<span class="sr">Översikt, </span>${cap(monthName(ym))}`,
      big: m.inc ? kr(Math.abs(m.left)) : kr(m.ut + m.saved),
      sub: !inMonth.length ? 'Inga poster den här månaden ännu' : !m.inc ? 'ut hittills. Ingen inkomst är inlagd för månaden.' : m.left >= 0 ? `kvar av ${kr(m.inc)} i inkomst` : `mer ut än in. Inkomsten är ${kr(m.inc)}.`,
      extra: strip,
    }),
    body: `
    <section data-mod="o-top" class="first"><h2 class="sr">Vart pengarna gick</h2>
      ${parts.length ? `<ul class="rows">${parts.map((p, i) => `<li><div class="row"><i class="sw p${i}"></i><span class="r-main">${esc(p.name)}${p.sub ? `<small>${esc(p.sub)}</small>` : ''}</span><span class="r-num">${kr(p.v)}${p.over ? `<small class="neg">${p.over.split('<br>').map(esc).join('<br>')}</small>` : ''}</span></div></li>`).join('')}</ul>` : '<p class="empty">Lägg till en utgift eller inkomst, så visas här vart pengarna går.</p>'}
      <p><a href="#/manad">Budget och alla poster</a></p>
    </section>
    <div class="cols">
    <section data-mod="o-hushall"><h2>Planerad månad</h2>
      ${h.members.length ? `<p class="muted">Vad som borde bli över enligt lön, boende och Konsumentverket. Siffran högst upp bygger i stället på dina poster.</p><div class="kv">
        ${kvRow('Lön efter skatt', kr(hs.netNoInterest))}
        ${modOn('bidrag') ? kvRow('Barnbidrag och andra bidrag', kr(hs.bidrag)) : ''}
        ${hs.kv ? kvRow(`Levnadskostnader (Konsumentverket ${KV.year})`, minus(hs.kv.total)) : ''}
        ${hs.csn ? kvRow('CSN', minus(hs.csn)) : ''}
        ${kvRow('Boende och lån (efter avdrag)', minus(housing))}
        ${kvRow('Kvar enligt planen', `<span class="${hs.afterLiving - housing < 0 ? 'neg' : ''}">${kr(hs.afterLiving - housing)}</span>`, 'total')}</div>`
        : '<p class="empty">Lägg in personer och löner för att se vad som borde bli över. <a href="#/hushall">Till Hushåll</a></p>'}
    </section>
    <section data-mod="o-boende"><h2>Boende och lån</h2>
      ${loans.length || costs.length ? `<div class="kv">${kvRow('Ränta efter avdrag', kr(loanInt - ded))}${kvRow('Amortering', kr(loanAm))}${kvRow('Drift', kr(drift))}${kvRow('Per månad', kr(housing), 'total')}${kvRow('Total skuld', kr(loans.reduce((a, l) => a + l.amount, 0)))}</div>` : '<p class="empty">Inga lån eller driftskostnader ännu. <a href="#/boende">Till Boende</a></p>'}
    </section>
    <section data-mod="o-hist"><h2>Senaste sex månaderna</h2>
      ${ms.some(x => x.inc || x.ut || x.saved) ? barChart({ label: 'Inkomster och utgifter per månad', points: months.map(x => cap(monthName(x))), ticks: months.map(shortMonth), series: [{ name: 'Inkomster', values: ms.map(x => x.inc), cls: 's-in' }, { name: 'Utgifter', values: ms.map(x => x.ut), cls: 's-out' }], extra: [{ name: 'Sparat', values: ms.map(x => x.saved) }] }) : '<p class="empty">Visas när du har lagt in poster.</p>'}
    </section>
    <section data-mod="o-prognos"><h2>Kapital om ${s.horizon} år</h2>
      ${sim ? `<div class="kv">${kvRow('Värde i dag', kr(sim[0].value))}${kvRow(`Om ${s.horizon} år`, kr(sim.at(-1).value), 'total')}${kvRow('Varav insatt', kr(sim.at(-1).deposited))}${kvRow('I dagens penningvärde', kr(sim.at(-1).real))}</div>
        ${lineChart({ label: 'Kapitalets värde per år', points: sim.map(r => r.year ? 'År ' + r.year : 'I dag'), ticks: sim.map(r => r.year ? 'år ' + r.year : 'i dag'), series: [{ name: 'Värde', values: sim.map(r => r.value), cls: 's-base', end: true }], area: [{ name: 'Insatt', values: sim.map(r => r.deposited), cls: 's-dep' }], height: 190 })}` : '<p class="empty">Inga placeringar ännu. <a href="#/prognos">Till Prognos</a></p>'}
    </section>
    </div>
    <section data-mod="o-tx"><h2>Senaste posterna</h2>
      ${recent.length ? `<ul class="rows">${recent.map(t => editRow('editTx', t.id, esc(t.note || cn(t.categoryId)), `${dayName(t.date)}, ${esc(cn(t.categoryId))}`, (t.type === 'in' ? '+' : '−') + kr(t.amount))).join('')}</ul>` : '<p class="empty">Inga poster ännu.</p>'}
    </section>${addBtn}`,
  });
}

// ---------- Månad ----------
const goMonth = m => location.replace('#/manad' + (m === thisMonth() ? '' : '?m=' + m));
async function manad() {
  const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('m')) ? params.get('m') : thisMonth();
  const [all, cats] = await Promise.all([db.all('transactions'), categories()]);
  const list = all.filter(t => t.date.startsWith(ym)), m = sumTx(list, cats);
  const cn = id => cats.find(c => c.id === id)?.name || 'Okategoriserat';
  const spendCats = cats.filter(c => c.type === 'ut' && !c.saving);
  const plan = spendCats.reduce((a, c) => a + (c.budget || 0), 0), diff = plan - m.ut;
  const rowsFor = cs => cs.filter(c => c.budget || m.by[c.id]).map(c => `<li><button class="row" data-act="budget" data-id="${c.id}">${c.budget ? budgetBar(c, m.by[c.id] || 0) : `<span class="r-main">${esc(c.name)}<small>Ingen budget</small></span><span class="r-num">${kr(m.by[c.id])}</span>`}</button></li>`).join('');
  const budgetHtml = rowsFor(spendCats), otherHtml = rowsFor(cats.filter(c => c.saving)) + rowsFor(cats.filter(c => c.type === 'in'));
  const groups = [];
  const up = list.filter(t => t.date > today()).sort((a, b) => a.date.localeCompare(b.date)), past = list.filter(t => t.date <= today()).sort((a, b) => b.date.localeCompare(a.date));
  for (const t of [...up, ...past]) { const g = dayOf(t); if (groups.at(-1)?.g !== g) groups.push({ g, l: [] }); groups.at(-1).l.push(t); }
  const prev = addMonths(ym, -1), have = t => list.some(x => x.categoryId === t.categoryId && x.note === t.note && x.type === t.type);
  const fixed = all.filter(t => t.recurring && t.date.startsWith(prev) && !have(t)); // bara det som inte redan finns i månaden

  handlers = {
    prev: () => goMonth(addMonths(ym, -1)), next: () => goMonth(addMonths(ym, 1)),
    month: el => { if (/^\d{4}-\d{2}$/.test(el.value)) goMonth(el.value); },
    addTx: () => txSheet({ month: ym, done: t => t.date.startsWith(ym) ? refresh() : goMonth(t.date.slice(0, 7)) }),
    editTx: el => txSheet({ t: all.find(t => t.id === el.dataset.id) }),
    budget: el => openSheet({
      title: 'Budget per månad', body: `<p class="muted">Samma budget gäller alla månader. Tomt betyder ingen budget.</p><div class="form">${[...cats.filter(c => c.type === 'ut'), ...cats.filter(c => c.type === 'in')].map(c => field({ name: c.id, label: esc(c.name) + (c.saving ? ' (sparande)' : c.type === 'in' ? ' (inkomst)' : ''), kind: 'kr', value: c.budget || '', ph: '0', attrs: c.id === el.dataset.id ? 'autofocus' : '' })).join('')}</div>`,
      onSubmit: async d => { await db.bulkPut('categories', cats.map(c => ({ ...c, budget: d[c.id] || 0 }))); toast('Budgeten är sparad'); }, onDone: refresh,
    }),
    copyPrev: async () => {
      const [y, mo] = ym.split('-').map(Number), last = new Date(y, mo, 0).getDate(), made = [];
      for (const t of fixed) made.push(await db.put('transactions', { ...t, id: undefined, date: `${ym}-${String(Math.min(last, +t.date.slice(8, 10))).padStart(2, '0')}` }));
      toast(`${made.length} återkommande poster kopierade`, async () => { for (const t of made) await db.del('transactions', t.id); await refresh(); });
      refresh();
    },
  };
  paint({
    title: cap(monthName(ym)), page: 'Månad',
    hero: hero({
      left: `<div class="month"><button data-act="prev" aria-label="Föregående månad">‹</button><h1 tabindex="-1">${cap(monthName(ym))}</h1><button data-act="next" aria-label="Nästa månad">›</button></div>`,
      big: plan ? kr(Math.abs(diff)) : kr(Math.abs(m.left)),
      sub: plan ? `${diff < 0 ? 'över' : 'kvar av'} månadens budget på ${kr(plan)}` : m.left >= 0 ? 'kvar i månaden. Ingen budget är satt.' : 'mer ut än in. Ingen budget är satt.',
    }),
    body: `<div class="cols first">
    <section>${head('Budget', btn('budget', 'Ändra budget'))}
      ${budgetHtml ? `<ul class="rows">${budgetHtml}</ul>` : '<p class="empty">Sätt en budget per kategori för att se hur mycket som är kvar.</p>'}
      ${otherHtml ? `<h3>Sparande och inkomster</h3><ul class="rows">${otherHtml}</ul>` : ''}
    </section>
    <section><h2>Månaden i siffror</h2><div class="kv">
      ${kvRow('Inkomster', kr(m.inc))}${kvRow('Utgifter', minus(m.ut))}${kvRow('Sparat', minus(m.saved))}${kvRow('Kvar', `<span class="${m.left < 0 ? 'neg' : ''}">${kr(m.left)}</span>`, 'total')}${kvRow('Sparkvot', m.rate == null ? '–' : pct(m.rate))}</div>
      ${how('<p>Sparkvoten är det du sparat plus det som är kvar, delat med inkomsterna. Kategorier som är märkta som sparande räknas alltså inte som utgifter. Vilka det är ändrar du under <a href="#/installningar">Inställningar</a>.</p>')}
      <div class="fld"><label for="goto">Gå till månad</label><input id="goto" type="month" value="${ym}" data-change="month"></div>
    </section></div>
    <section>${head(`Poster <span class="muted">${list.length}</span>`, fixed.length ? btn('copyPrev', 'Kopiera återkommande') : '')}
      ${fixed.length ? `<p class="muted">Kopiera återkommande hämtar ${fixed.length} ${fixed.length > 1 ? 'poster' : 'post'} från ${monthName(prev)}.</p>` : ''}
      ${groups.length ? groups.map(g => `<h3>${g.g}</h3><ul class="rows">${g.l.map(t => editRow('editTx', t.id, esc(t.note || cn(t.categoryId)), [g.g === 'Kommande' ? dayName(t.date) : '', esc(cn(t.categoryId)), t.recurring ? 'återkommer' : ''].filter(Boolean).join(', '), (t.type === 'in' ? '+' : '−') + kr(t.amount))).join('')}</ul>`).join('') : '<p class="empty">Inga poster den här månaden.</p>'}
    </section>${addBtn}`,
  });
}

// ---------- Hushåll: personer, lön efter skatt, bidrag, CSN, levnadskostnader ----------
const table = (label, html) => `<div class="scroll" tabindex="0" role="region" aria-label="${esc(label)}">${html}</div>`;
/** Uppdaterar hushållet och ger en ångra-funktion som lägger tillbaka den förra versionen. */
async function changeHousehold(fn) {
  const before = await household(), next = structuredClone(before); fn(next); await saveHousehold(next);
  return async () => { await saveHousehold(before); await refresh(); };
}
async function hushall() {
  const [s, h, loans] = await Promise.all([settings(), household(), db.all('loans')]);
  const hs = householdSummary(h, s, loans), P = s.P;
  const earners = h.members.map((m, i) => ({ m, t: hs.taxes[i] })).filter(x => x.t);
  const row = (label, fn) => `<tr><td>${label}</td>${earners.map(x => `<td class="num">${fn(x.t, x.m)}</td>`).join('')}</tr>`;
  const kv = hs.kvAll, kvOn = !!hs.kv; // kvAll ritar delen även när modulen är avslagen
  const csnYear = c => c.annual > 0 ? c.annual : csnEstimate(c.debt, P.csnRate, c.years, P.pbb, P.csnMinShare);
  const kidsAuto = h.members.filter(m => (m.age ?? 30) < 16).length;

  const memberSheet = m => openSheet({
    title: m ? 'Ändra person' : 'Ny person', submit: m ? 'Spara' : 'Lägg till',
    body: `<div class="form">${field({ name: 'name', label: 'Namn', value: m?.name, req: true, ph: 't.ex. Kim', attrs: m ? '' : 'autofocus' })}
      ${field({ name: 'age', label: 'Ålder vid årets början', kind: 'int', value: m?.age, req: true })}
      ${field({ name: 'gross', label: 'Bruttolön (kr/mån)', kind: 'kr', value: m?.gross || '', ph: '0' })}
      ${select({ name: 'lunchDays', label: 'Luncher ute per vecka', options: [0, 1, 2, 3, 4, 5].map(d => [d, d]), value: m ? lunchDays(m) : 0, hint: 'Ett snitt räcker. Sänker matkostnaden hemma.' })}
      ${field({ name: 'lunchPrice', label: 'Kostnad per lunch ute (kr)', kind: 'kr', value: m?.lunchPrice || '', ph: '0', hint: 'Frivilligt. Läggs till som egen kostnad.' })}</div>`,
    onSubmit: async d => {
      const x = { id: m?.id ?? Date.now().toString(36), name: d.name, age: d.age, gross: d.gross, lunchDays: +d.lunchDays, lunchPrice: d.lunchPrice };
      await changeHousehold(n => { if (m) n.members = n.members.map(y => y.id === m.id ? x : y); else n.members.push(x); }); toast('Sparat');
    },
    onDelete: m && (async () => toast(`${m.name} är borttagen`, await changeHousehold(n => { n.members = n.members.filter(y => y.id !== m.id); }))),
    onDone: refresh,
  });
  const csnSheet = c => openSheet({
    title: c ? 'Ändra CSN-lån' : 'Nytt CSN-lån', submit: c ? 'Spara' : 'Lägg till',
    body: `<div class="form">${field({ name: 'name', label: 'Namn', value: c?.name, req: true, ph: 't.ex. Studielån' })}
      ${field({ name: 'debt', label: 'Skuld (kr)', kind: 'kr', value: c?.debt })}
      ${field({ name: 'years', label: 'År kvar', kind: 'int', value: c?.years, hint: 'Tomt räknas som 25 år.' })}
      ${field({ name: 'annual', label: 'Årsbelopp enligt årsbesked (kr)', kind: 'kr', value: c?.annual || '', hint: 'Uppskattas om fältet är tomt.' })}</div>`,
    onSubmit: async d => {
      const x = { id: c?.id ?? Date.now().toString(36), name: d.name, debt: d.debt, years: Math.max(1, d.years || 25), annual: d.annual };
      await changeHousehold(n => { if (c) n.csn = n.csn.map(y => y.id === c.id ? x : y); else n.csn.push(x); }); toast('Sparat');
    },
    onDelete: c && (async () => toast('Lånet är borttaget', await changeHousehold(n => { n.csn = n.csn.filter(y => y.id !== c.id); }))),
    onDone: refresh,
  });

  handlers = {
    addMember: () => memberSheet(), editMember: e => memberSheet(h.members.find(m => m.id === e.dataset.id)),
    addCsn: () => csnSheet(), editCsn: e => csnSheet(h.csn.find(c => c.id === e.dataset.id)),
    rates: () => openSheet({
      title: 'Skattesatser', body: `<div class="form">${field({ name: 'kommunal', label: 'Kommunalskatt, kommun + region (%)', kind: 'num', value: h.kommunal, hint: `Tomt = rikssnittet ${pct(P.kommunalskatt)}` })}
        ${field({ name: 'begravning', label: 'Begravningsavgift (%)', kind: 'num', value: h.begravning, hint: `Tomt = snittet ${pct(P.begravning)}` })}
        ${field({ name: 'kyrka', label: 'Kyrkoavgift (%)', kind: 'num', value: h.kyrka || '', ph: '0', hint: 'Om du är medlem i Svenska kyrkan eller annat trossamfund' })}</div>`,
      onSubmit: async d => { await changeHousehold(n => { n.kommunal = d.$empty.kommunal ? null : d.kommunal; n.begravning = d.$empty.begravning ? null : d.begravning; n.kyrka = d.kyrka; }); toast('Sparat'); }, onDone: refresh,
    }),
    benefits: () => openSheet({
      title: 'Bidrag och andra inkomster', body: `<div class="form">${field({ name: 'children', label: 'Antal barn med barnbidrag', kind: 'int', value: h.childrenOverride, hint: `Tomt = barn under 16 år i hushållet (${kidsAuto})` })}
        ${field({ name: 'housing', label: 'Bostadsbidrag (kr/mån)', kind: 'kr', value: h.housingBenefit || '', ph: '0', hint: 'Beviljat belopp. Högst 4 200–6 200 kr för barnfamiljer, 1 300 kr för unga 18–28 år.' })}
        ${field({ name: 'other', label: 'Andra inkomster efter skatt (kr/mån)', kind: 'kr', value: h.otherIncome || '', ph: '0' })}</div>`,
      onSubmit: async d => { await changeHousehold(n => { n.childrenOverride = d.$empty.children ? null : d.children; n.housingBenefit = d.housing; n.otherIncome = d.other; }); toast('Sparat'); }, onDone: refresh,
    }),
    kvBudget: async () => {
      const c = (await categories()).find(x => x.name === 'Mat & hushåll');
      if (!c) return toast('Kategorin Mat & hushåll finns inte');
      const food = kv.rows.reduce((a, r) => a + r.food, 0) + (kv.common.find(x => x.name === 'Förbrukningsvaror')?.amount || 0);
      await db.put('categories', { ...c, budget: Math.round(food) });
      toast(`Budget för Mat & hushåll: ${kr(food)}`, () => db.put('categories', c));
    },
  };
  const leftName = kvOn ? 'kvar i månaden före boende' : hs.csn ? 'kvar i månaden efter CSN' : 'i månaden efter skatt';
  paint({
    title: 'Hushåll', page: 'Hushåll',
    hero: hero({ h1: 'Hushåll', big: h.members.length ? kr(hs.afterLiving) : '', sub: h.members.length ? leftName : 'Lägg till dem som bor i hushållet' }),
    body: `<div class="cols first">
    <section>${head('Personer', btn('addMember', 'Lägg till person'))}
      ${h.members.length ? `<ul class="rows">${h.members.map((m, i) => editRow('editMember', m.id, esc(m.name), [`${m.age} år`, m.age < 16 ? 'barnbidrag' : '', lunchDays(m) ? `${lunchDays(m)} luncher ute i veckan` : ''].filter(Boolean).join(', '), hs.taxes[i] ? kr(hs.taxes[i].net / 12) : '–', hs.taxes[i] ? `efter skatt, brutto ${kr(m.gross)}` : 'ingen lön')).join('')}</ul>`
        : '<p class="empty">Lägg till alla som bor i hushållet, även barn. Åldern styr levnadskostnader, barnbidrag och skatteregler för äldre.</p>'}
    </section>
    <section><h2>Hushållets månad</h2><div class="kv">
      ${kvRow('Lön efter skatt', kr(hs.netNoInterest))}
      ${modOn('bidrag') ? kvRow('Bidrag och andra inkomster', kr(hs.bidrag)) : ''}
      ${kvOn ? kvRow(`Levnadskostnader (Konsumentverket ${KV.year})`, minus(kv.total)) : ''}
      ${hs.csn ? kvRow('CSN', minus(hs.csn)) : ''}
      ${kvRow(cap(leftName), `<span class="${hs.afterLiving < 0 ? 'neg' : ''}">${kr(hs.afterLiving)}</span>`, 'total')}</div>
      <p class="muted">Räknat med ${s.year} års regler${P.extrapolated ? ` (värden för ${P.sourceYear})` : ''}. ${hs.interestCredit ? `Ränteavdraget på ${kr(hs.interestCredit)} i månaden räknas in under <a href="#/boende">Boende</a>.` : 'Boende och lån finns under <a href="#/boende">Boende</a>.'}</p>
    </section></div>

    ${earners.length ? `<section data-mod="h-skatt">${head(`Lön efter skatt ${s.year}`, btn('rates', 'Ändra skattesatser'))}
      ${table('Skatt per person', `<table class="tbl"><thead><tr><th scope="col">Per år</th>${earners.map(x => `<th scope="col" class="num">${esc(x.m.name)}</th>`).join('')}</tr></thead><tbody>
      ${row('Bruttolön', t => kr(t.gross))}
      ${row('Grundavdrag', t => kr(t.ga) + (t.older ? ' <span class="tag">förhöjt</span>' : ''))}
      ${row('Beskattningsbar inkomst', t => kr(t.bfi))}
      ${row('Kommunalskatt', t => kr(t.kommunal))}
      ${row('Statlig skatt', t => kr(t.statlig))}
      ${row('Allmän pensionsavgift', t => kr(t.pensionFee))}
      ${row('Skattereduktion för pensionsavgift', t => minus(t.pensionCredit))}
      ${row('Jobbskatteavdrag', t => minus(t.jsa) + (t.jsa < t.jsaFull ? ` <small class="muted">(av ${kr(t.jsaFull)})</small>` : ''))}
      ${row('Skattereduktion för förvärvsinkomst', t => minus(t.eic))}
      ${row('Ränteavdrag (skattereduktion)', t => minus(t.interest))}
      ${row('Begravningsavgift', t => kr(t.begravning))}
      ${h.kyrka ? row('Kyrkoavgift', t => kr(t.kyrka)) : ''}
      ${row('Public service-avgift', t => kr(t.publicService))}
      ${row('<b>Skatt totalt</b>', t => `<b>${kr(t.total)}</b>`)}
      ${row('Snittskatt', t => pct(t.avgRate))}
      ${row('Marginalskatt', (t, m) => pct(marginalRate(m.gross * 12, { ...hs.opt, age: m.age })))}
      ${row('<b>Netto per månad</b>', t => `<b>${kr(t.net / 12)}</b>`)}
      </tbody></table>`)}
      ${hs.interestUnused > 0 ? `<p class="alert">${kr(hs.interestUnused)} av ränteavdraget ryms inte i skatten.</p>` : ''}
      ${how(`<p>Beräknat enligt Skatteverkets tekniska beskrivning för skattetabellerna (SKV 433 ${P.sourceYear}). Gäller lön för personer som är under ${P.olderAge} år vid årets början, och för äldre med förhöjt grundavdrag och seniorers jobbskatteavdrag. Ränteavdraget kommer från lånen under <a href="#/boende">Boende</a> och delas lika mellan de som har lön. Skatten som dras varje månad (tabellskatt) kan skilja några hundralappar från den slutliga skatten.</p>`)}
    </section>` : ''}

    <div class="cols">
    <section data-mod="bidrag">${head('Bidrag och andra inkomster', btn('benefits', 'Ändra bidrag'))}
      <div class="kv">${kvRow(`Barnbidrag (${hs.kids} barn × ${kr(P.childBenefit)})`, kr(hs.kids * P.childBenefit))}${kvRow('Flerbarnstillägg', kr(largeFamilySupplement(hs.kids)))}${kvRow('Bostadsbidrag', kr(h.housingBenefit))}${kvRow('Andra inkomster', kr(h.otherIncome))}</div>
      ${how(`<p>Barnbidrag ${kr(P.childBenefit)} per barn och månad. Flerbarnstillägg: 2 barn 150 kr, 3 barn 730 kr, 4 barn 1 740 kr, 5 barn 2 990 kr och därefter 1 250 kr till per barn. Källa: <a href="https://www.forsakringskassan.se/privatperson/familj-och-barn/barnbidrag-och-flerbarnstillagg/barnbidrag-och-flerbarnstillagg-sa-funkar-det" target="_blank" rel="noopener">Försäkringskassan</a>.</p>`)}
    </section>
    <section data-mod="csn">${head('CSN-lån', btn('addCsn', 'Lägg till CSN-lån'))}
      ${h.csn.length ? `<ul class="rows">${h.csn.map(c => editRow('editCsn', c.id, esc(c.name), c.annual > 0 ? 'enligt årsbesked' : `uppskattat, ${pct(P.csnRate)} ränta, ${c.years} år`, kr(csnYear(c) / 12), 'per månad')).join('')}</ul>` : '<p class="empty">Inga CSN-lån inlagda.</p>'}
      ${how(`<p>Räntan är ${pct(P.csnRate)} ${s.year}. Minsta årsbelopp är ${kr(P.pbb * P.csnMinShare)}. CSN räknar årsbeloppet med en egen annuitetsformel som tar hänsyn till ett uppräkningstal på cirka 2 %, så uppskattningen här kan avvika. Ange beloppet från årsbeskedet för exakt värde. Räntan på CSN-lån ger inget ränteavdrag.</p>`)}
    </section></div>

    ${kv ? `<section data-mod="kv">${head(`Levnadskostnader enligt Konsumentverket ${KV.year}`)}
      <div class="cols">
      <div><h3>Per person</h3><ul class="rows">${h.members.map((m, i) => { const r = kv.rows[i]; return `<li><div class="row"><span class="r-main">${esc(m.name)} <span class="muted">${r.label}</span><small>mat ${kr(r.food)}${r.lunch ? `, luncher ute ${kr(r.lunch)}` : ''}, övrigt ${kr(r.other)}</small></span><span class="r-num">${kr(r.total)}</span></div></li>`; }).join('')}</ul><div class="kv">${kvRow('Personliga kostnader', kr(kv.individual), 'total')}</div></div>
      <div><h3>Gemensamt för ${Math.min(7, h.members.length)} ${h.members.length > 1 ? 'personer' : 'person'}</h3><div class="kv">${kv.common.map(c => kvRow(c.name, kr(c.amount))).join('')}${kvRow('Gemensamma kostnader', kr(kv.commonTotal), 'total')}</div></div>
      </div>
      <div class="kv">${kvRow('Totalt per månad', kr(kv.total), 'total')}</div>
      ${how(`<p>Maten räknas efter antal luncher ute per vecka, mellan Konsumentverkets nivåer för allt hemma och lunch ute alla vardagar. Vad luncherna ute kostar ingår inte hos Konsumentverket och visas för sig om du har angett ett pris (${(52 / 12).toFixed(2).replace('.', ',')} veckor per månad). Övrigt per person omfattar kläder och skor, fritid och lek, mobiltelefon, personlig hygien, barn- och ungdomsförsäkring och barnutrustning.</p><p>Beräkningen täcker ungefär 40 % av ett hushålls kostnader: boende, transport, tandvård och medicin ingår inte. Hushållsel och hemförsäkring är också borttagna, eftersom de varierar mycket med boende och elområde. Lägg in dem som driftskostnader under <a href="#/boende">Boende</a>. ${kv.extraPersons ? 'Tabellen för gemensamma kostnader går bara upp till 7 personer. ' : ''}Källa: <a href="${KV.source}" target="_blank" rel="noopener">Konsumentverket</a>, publicerad 17 november 2026.</p>`)}
      <p>${btn('kvBudget', 'Använd matkostnaden som budget för Mat & hushåll')}</p>
    </section>` : ''}`,
  });
}

// ---------- Boende: lån, regler och driftskostnader ----------
let selectedLoan = null, saleInput = null;
const FREQ = { man: 'per månad', kvartal: 'per kvartal', ar: 'per år' };
const LOAN_TYPE = { rak: 'rak amortering', annuitet: 'annuitet', ingen: 'ingen amortering' };
/** Ta bort en post ur en tabell, med Ångra. */
const removable = (store, x, msg) => async () => { await db.del(store, x.id); toast(msg, async () => { await db.put(store, x); await refresh(); }); };

const loanSheet = l => openSheet({
  title: l ? 'Ändra lån' : 'Nytt lån', submit: l ? 'Spara' : 'Lägg till',
  body: `<div class="form">${field({ name: 'name', label: 'Namn', value: l?.name, req: true, ph: 't.ex. Bolån del 1', attrs: l ? '' : 'autofocus' })}
    ${field({ name: 'amount', label: 'Lånebelopp (kr)', kind: 'kr', value: l?.amount, req: true })}
    ${field({ name: 'rate', label: 'Ränta (% per år)', kind: 'num', value: l?.rate, req: true, ph: 't.ex. 3,2' })}
    ${select({ name: 'type', label: 'Amorteringstyp', options: Object.entries(LOAN_TYPE).map(([k, v]) => [k, cap(v)]), value: l?.type || 'rak' })}
    ${field({ name: 'amort', label: 'Amortering (kr/mån)', kind: 'kr', value: l?.amort || '', ph: '0', id: 'fAmort', hidden: (l?.type || 'rak') !== 'rak' })}
    ${field({ name: 'years', label: 'Löptid (år)', kind: 'num', value: l?.years || '', req: true, pos: true, id: 'fYears', hidden: l?.type !== 'annuitet' })}</div>
    ${checkbox('deductible', 'Ger ränteavdrag <small>Bolån och andra lån med säkerhet. Blancolån ger inget avdrag från 2026.</small>', l?.deductible !== false)}`,
  init: f => f.elements.type.addEventListener('change', e => { $('#fAmort', f).hidden = e.target.value !== 'rak'; $('#fYears', f).hidden = e.target.value !== 'annuitet'; }),
  onSubmit: async d => { const x = await db.put('loans', { id: l?.id, name: d.name, amount: d.amount, rate: d.rate, type: d.type, amort: d.amort, years: d.years, deductible: d.deductible }); selectedLoan = x.id; toast('Sparat'); },
  onDelete: l && removable('loans', l, 'Lånet är borttaget'), onDone: refresh,
});
const costSheet = c => openSheet({
  title: c ? 'Ändra driftskostnad' : 'Ny driftskostnad', submit: c ? 'Spara' : 'Lägg till',
  body: `<div class="form">${field({ name: 'name', label: 'Post', value: c?.name, req: true, ph: 't.ex. El, avgift, försäkring', attrs: c ? '' : 'autofocus' })}${field({ name: 'amount', label: 'Belopp (kr)', kind: 'kr', value: c?.amount, req: true })}${select({ name: 'freq', label: 'Period', options: Object.entries(FREQ).map(([k, v]) => [k, cap(v)]), value: c?.freq || 'man' })}</div>`,
  onSubmit: async d => { await db.put('costs', { id: c?.id, name: d.name, amount: d.amount, freq: d.freq }); toast('Sparat'); },
  onDelete: c && removable('costs', c, 'Kostnaden är borttagen'), onDone: refresh,
});

async function boende() {
  const [s, loans, costs, h] = await Promise.all([settings(), db.all('loans'), db.all('costs'), household()]);
  const hs = householdSummary(h, s, loans), nb = hs.borrowers, lm = loans.map(l => loanMonth(l));
  const sumInt = lm.reduce((a, x) => a + x.interest, 0), sumAm = lm.reduce((a, x) => a + x.amort, 0);
  const dedFor = delta => interestDeduction(loans.reduce((a, l) => a + (l.deductible !== false ? loanMonth(l, delta).interest : 0), 0) * 12 / nb, s) * nb / 12;
  const ded = dedFor(0), drift = costs.reduce((a, c) => a + perMonth(c), 0), debt = loans.reduce((a, l) => a + l.amount, 0);
  if (!loans.find(l => l.id === selectedLoan)) selectedLoan = loans[0]?.id || null;
  const sel = loans.find(l => l.id === selectedLoan), sched = sel ? loanSchedule(sel) : [];
  const sens = [0, 1, 2, 3].map(d => { const i = loans.reduce((a, l) => a + loanMonth(l, d).interest, 0); const am = loans.reduce((a, l) => a + loanMonth(l, d).amort, 0); return { d, net: i - dedFor(d) + am + drift }; });
  const total = sumInt - ded + sumAm + drift, planInt = sched.reduce((a, r) => a + r.interest, 0);

  handlers = {
    addLoan: () => loanSheet(), editLoan: e => loanSheet(loans.find(l => l.id === e.dataset.id)),
    addCost: () => costSheet(), editCost: e => costSheet(costs.find(c => c.id === e.dataset.id)),
    selLoan: e => { selectedLoan = e.value; refresh(); },
    kalpEdit: () => openSheet({
      title: 'Bostadens värde och kalkylränta', body: `<div class="form">${field({ name: 'propertyValue', label: 'Bostadens marknadsvärde (kr)', kind: 'kr', value: s.propertyValue || '', hint: 'Vid köpet eller senaste värderingen' })}${field({ name: 'kalkylranta', label: 'Kalkylränta (%)', kind: 'num', value: s.kalkylranta, req: true, hint: 'Antagande. Bankerna har historiskt legat på 6–8 %.' })}</div>${checkbox('ded', 'Räkna med ränteavdrag i KALP', s.kalpDeduction)}`,
      onSubmit: async d => { await setSetting('propertyValue', d.propertyValue); await setSetting('kalkylranta', d.kalkylranta); await setSetting('kalpDeduction', d.ded ? 1 : 0); toast('Sparat'); }, onDone: refresh,
    }),
    saleEdit: () => {
      const v = saleInput || {}, f = (name, label, hint = '', req = false) => field({ name, label, kind: name === 'share' ? 'num' : 'kr', value: v[name] || '', hint, req });
      openSheet({
        title: 'Försäljning av bostad', submit: 'Räkna', body: `<div class="form">${f('price', 'Försäljningspris (kr)', '', true)}${f('salesCost', 'Försäljningskostnader (kr)', 'Mäklare, styling')}${f('purchase', 'Inköpspris (kr)', '', true)}${f('purchaseCost', 'Inköpskostnader (kr)', 'Lagfart, pantbrev')}${f('improvements', 'Förbättringsutgifter (kr)')}${f('share', 'Din ägarandel (%)', 'Tomt = 100 %')}${f('deferral', 'Begärt uppskov (kr)')}</div>`,
        onSubmit: d => { if (d.$empty.share) d.share = 100; saleInput = d; }, onDone: refresh,
      });
    },
    clearSale: () => { saleInput = null; refresh(); },
  };
  paint({
    title: 'Boende', page: 'Boende',
    hero: hero({ h1: 'Boende', big: loans.length || costs.length ? kr(total) : '', sub: loans.length || costs.length ? 'per månad efter ränteavdrag' : 'Lägg till lån och driftskostnader' }),
    body: `<div class="cols first">
    <section><h2>Kostnad per månad</h2><div class="kv">${kvRow('Ränta', kr(sumInt))}${kvRow('Ränteavdrag', minus(ded))}${kvRow('Amortering', kr(sumAm))}${kvRow('Drift', kr(drift))}${kvRow('Totalt', kr(total), 'total')}</div>
      ${hs.interestUnused > 0 ? `<p class="alert">${kr(hs.interestUnused)} per år av ränteavdraget ryms inte i skatten.</p>` : ''}
      ${how(`<p>Ränteavdraget är ${s.deductionLow} % upp till ${kr(s.deductionLimit)} per person och år, och ${s.deductionHigh} % därutöver. Räntorna delas lika på ${nb} ${nb > 1 ? 'personer' : 'person'} med inkomst (från <a href="#/hushall">Hushåll</a>). Bara lån med säkerhet ger avdrag från 2026, och avdraget kan inte bli större än skatten.</p>`)}
    </section>
    <section data-mod="l-kansl"><h2>Om räntan stiger</h2>
      ${loans.length ? `<div class="kv">${sens.map(x => kvRow(x.d ? `+${x.d} procentenhet${x.d > 1 ? 'er' : ''}` : 'Dagens räntor', `${x.d ? `<span class="muted">+${kr(x.net - sens[0].net)}</span> ` : ''}${kr(x.net)}`)).join('')}</div><p class="muted">Hela månadskostnaden efter avdrag, om alla räntor stiger lika mycket.</p>` : '<p class="empty">Lägg till ett lån först.</p>'}
    </section></div>
    <div class="cols">
    <section>${head('Lån', btn('addLoan', 'Lägg till lån'))}
      ${loans.length ? `<ul class="rows">${loans.map((l, i) => editRow('editLoan', l.id, esc(l.name), `${pct(l.rate)}, ${LOAN_TYPE[l.type]}${l.type === 'annuitet' ? ` ${numYears(l.years)}` : ''}${l.deductible === false ? ', ej avdrag' : ''}. Ränta ${kr(lm[i].interest)} och amortering ${kr(lm[i].amort)} i månaden`, kr(l.amount), `${kr(lm[i].total)}/mån`)).join('')}</ul>
      <div class="kv">${kvRow('Total skuld', kr(debt), 'total')}${kvRow('Snittränta', debt ? pct(loans.reduce((a, l) => a + l.rate * l.amount, 0) / debt) : '–')}</div>` : '<p class="empty">Inga lån inlagda.</p>'}
    </section>
    <section>${head('Driftskostnader', btn('addCost', 'Lägg till kostnad'))}
      ${costs.length ? `<ul class="rows">${costs.map(c => editRow('editCost', c.id, esc(c.name), c.freq === 'man' ? '' : `${kr(c.amount)} ${FREQ[c.freq]}`, kr(perMonth(c)), 'per månad')).join('')}</ul><div class="kv">${kvRow('Summa per månad', kr(drift), 'total')}${kvRow('Per år', kr(drift * 12))}</div>` : '<p class="empty">Lägg in avgift, el, försäkring och annat som hör till bostaden.</p>'}
    </section></div>
    ${sel ? `<section data-mod="l-plan"><h2>Amorteringsplan</h2>
      ${loans.length > 1 ? select({ label: 'Lån', options: loans.map(l => [l.id, l.name]), value: sel.id, attrs: 'data-change="selLoan"' }) : `<p>${esc(sel.name)}</p>`}
      ${lineChart({ label: 'Kvarvarande skuld per år', points: ['I dag', ...sched.map(r => 'År ' + r.year)], ticks: ['i dag', ...sched.map(r => 'år ' + r.year)], series: [{ name: 'Kvarvarande skuld', values: [sel.amount, ...sched.map(r => r.close)], cls: 's-base', end: true }], height: 220 })}
      <div class="kv">${kvRow('Total ränta under perioden', kr(planInt))}${kvRow('Skuldfri efter', sched.at(-1)?.close > 0.5 ? 'mer än ' + sched.length + ' år' : sched.length + ' år')}</div>
      <p class="muted">Planen förutsätter oförändrad ränta.${sched.at(-1)?.close > 0.5 ? ` Visar ${sched.length} år. Skulden är inte betald då.` : ''}</p>
      ${how(table('Amorteringsplan år för år', `<table class="tbl"><thead><tr><th scope="col">År</th><th scope="col" class="num">Skuld vid årets början</th><th scope="col" class="num">Ränta</th><th scope="col" class="num">Amortering</th><th scope="col" class="num">Skuld vid årets slut</th></tr></thead><tbody>
      ${sched.map(r => `<tr><td>${r.year}</td><td class="num">${kr(r.open)}</td><td class="num">${kr(r.interest)}</td><td class="num">${kr(r.amort)}</td><td class="num">${kr(r.close)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Summa</td><td></td><td class="num">${kr(planInt)}</td><td class="num">${kr(sched.reduce((a, r) => a + r.amort, 0))}</td><td></td></tr></tfoot></table>`), `Visa år för år (${sched.length} år)`)}
    </section>` : ''}
    ${mortgageCard(s, loans, costs, hs)}
    ${saleCard()}`,
  });
}
const numYears = y => `${String(y).replace('.', ',')} år`;

function mortgageCard(s, loans, costs, hs) {
  const debt = loans.reduce((a, l) => a + l.amount, 0), gross = hs.earners.reduce((a, m) => a + m.gross * 12, 0);
  const req = amortRequirement(debt, s.propertyValue, { date: today(), grossIncome: gross }), r = req.rules;
  const actualAm = loans.reduce((a, l) => a + loanMonth(l).amort, 0), drift = costs.reduce((a, c) => a + perMonth(c), 0), nb = hs.borrowers;
  const dedFn = yearInterest => interestDeduction(yearInterest / nb, s) * nb;
  const k = kalp({ netIncome: hs.income, living: hs.kv?.total || 0, housing: drift, otherFixed: hs.csn,
    loans: loans.map(l => ({ amount: l.amount, deductible: l.deductible, amortMonth: loanMonth(l).amort })), rate: s.kalkylranta, deductionFn: dedFn, withDeduction: !!s.kalpDeduction });
  const low = actualAm + 0.5 < req.perMonth;
  return `<section data-mod="l-kalp">${head('Bolåneregler och KALP', btn('kalpEdit', 'Ändra värde och ränta'))}
    <div class="cols"><div><h3>Bolåneregler</h3>
    ${s.propertyValue > 0 && debt > 0 ? `<div class="kv">${kvRow('Bostadens värde', kr(s.propertyValue))}
      ${kvRow('Belåningsgrad', `<span class="${req.overCap ? 'neg' : ''}">${pct(req.ltv)}</span>`)}
      ${kvRow(`Bolånetak (${r.maxLtv} %)`, kr(req.maxLoan) + (req.overCap ? ' <span class="neg">överskrids</span>' : ''))}
      ${kvRow(`Amorteringskrav (${String(req.totalPct).replace('.', ',')} % per år)`, kr(req.perMonth) + '/mån')}
      ${kvRow('Din amortering', `<span class="${low ? 'neg' : ''}">${kr(actualAm)}/mån${low ? ', under kravet' : ''}</span>`)}</div>
    ${how(`<p>Regler från ${dayName(r.from)}: ${esc(r.note)}. Över 70 % belåning krävs 2 % amortering per år och över 50 % krävs 1 %. Kravet räknas på lånet när det var som högst efter senaste värderingen (här används nuvarande skuld). Omvärdering får göras tidigast ${r.revalueYears || '–'} år efter köpet eller den senaste omvärderingen. Lån som tagits före 1 april 2026 behåller sina villkor tills banken ändrar dem. Banken får kräva mer än lagen.</p>`)}`
    : '<p class="empty">Ange bostadens värde och lägg till lån för att se belåningsgrad och amorteringskrav.</p>'}</div>
    <div><h3>Kvar att leva på (KALP) med ${pct(s.kalkylranta)} ränta</h3>
    ${hs.earners.length && loans.length ? `<div class="kv">${kvRow(`Inkomster efter skatt${modOn('bidrag') ? ' + bidrag' : ''}`, kr(hs.income))}
      ${hs.kv ? kvRow(`Levnadskostnader (Konsumentverket ${KV.year})`, minus(hs.kv.total)) : ''}
      ${kvRow('Drift och avgift', minus(drift))}${hs.csn ? kvRow('CSN', minus(hs.csn)) : ''}
      ${kvRow(`Ränta till kalkylräntan${s.kalpDeduction ? ' efter avdrag' : ''}`, minus(k.interest - k.deduction))}${kvRow('Amortering', minus(k.amort))}
      ${kvRow('Kvar att leva på', `<span class="${k.left < 0 ? 'neg' : ''}">${kr(k.left)}</span>`, 'total')}</div>
    ${hs.kv ? '' : '<p class="alert">Levnadskostnaderna är avslagna, så KALP drar inte av några levnadskostnader. Slå på dem med Anpassa sidan under Hushåll för en rättvisande KALP.</p>'}
    ${how('<p>Konsumentverkets kostnader täcker ungefär 40 % av ett hushålls kostnader och tar inte med boende, transport, tandvård eller medicin. Hushållsel och hemförsäkring är borttagna ur Konsumentverkets schablon och räknas i stället med bland driftskostnaderna. Bankerna använder egna schabloner, så deras KALP kan bli en annan.</p>')}`
    : '<p class="empty">Visas när det finns minst ett lån och personer med lön under <a href="#/hushall">Hushåll</a>.</p>'}</div></div>
  </section>`;
}

function saleCard() {
  const v = saleInput, r = v ? homeSale({ ...v, share: v.share || 100 }) : null;
  return `<section data-mod="l-sale">${head('Försäljning av bostad', btn('saleEdit', v ? 'Ändra uppgifter' : 'Räkna på en försäljning'))}
    ${r ? `<div class="kv">${r.loss ? `${kvRow('Förlust (din andel)', kr(-r.gain))}${kvRow('Avdragsgill del (50 %)', kr(r.deductibleLoss))}${kvRow('Värde av avdraget (30 %)', kr(r.taxValue), 'total')}`
      : `${kvRow('Vinst (din andel)', kr(r.gain))}${kvRow('Högsta möjliga uppskov', kr(r.maxDeferral))}${kvRow('Uppskov', kr(r.deferral) + (r.deferralTooSmall ? ' <span class="neg">under 50 000 kr, inte tillåtet</span>' : ''))}${kvRow('Skattepliktig del (22/30)', kr(r.taxable))}${kvRow('Skatt att betala', kr(r.tax), 'total')}${r.deferral ? kvRow('Uppskjuten skatt (22 %) som betalas när ersättningsbostaden säljs', kr(r.deferredTax)) : ''}`}</div><p>${btn('clearSale', 'Rensa')}</p>` : '<p class="empty">Räkna fram vinst, skatt och uppskov.</p>'}
    ${how(`<p>Vinst på privatbostad beskattas med 22 %, och en förlust är avdragsgill till hälften. Uppskov kräver att du köper en ny bostad mellan 1 januari året före försäljningsåret och 31 december försäljningsåret, och flyttar in senast 2 maj året efter. Taket är ${kr(HOME_SALE.deferralCap)} gånger din ägarandel, och uppskovet måste vara minst ${kr(HOME_SALE.deferralMin)}. Hur stort uppskov du får beror också på vad den nya bostaden kostar, vilket inte räknas här. Källa: <a href="https://www.skatteverket.se/privat/fastigheterochbostad/forsaljningavbostad/uppskov" target="_blank" rel="noopener">Skatteverket</a>.</p>`)}
  </section>`;
}

// ---------- Prognos ----------
let showReal = false;
const TAX = { isk: 'ISK / KF', ingen: 'Ingen löpande skatt', egen: 'Egen skattesats' };
const invSheet = p => openSheet({
  title: p ? 'Ändra placering' : 'Ny placering', submit: p ? 'Spara' : 'Lägg till',
  body: `<div class="form">${field({ name: 'name', label: 'Namn', value: p?.name, req: true, ph: 't.ex. Indexfond på ISK', attrs: p ? '' : 'autofocus' })}
    ${field({ name: 'start', label: 'Startkapital (kr)', kind: 'kr', value: p?.start || '', ph: '0' })}
    ${field({ name: 'monthly', label: 'Månadssparande (kr)', kind: 'kr', value: p?.monthly || '', ph: '0' })}
    ${field({ name: 'ret', label: 'Förväntad avkastning (% per år)', kind: 'num', value: p?.ret, req: true, neg: true, ph: 't.ex. 6' })}
    ${field({ name: 'fee', label: 'Avgift (% per år)', kind: 'num', value: p?.fee || '', ph: 't.ex. 0,2' })}
    ${field({ name: 'growth', label: 'Ökning av sparandet (% per år)', kind: 'num', value: p?.growth || '', neg: true, ph: '0' })}
    ${select({ name: 'tax', label: 'Beskattning', options: Object.entries(TAX), value: p?.tax || 'isk' })}
    ${field({ name: 'taxPct', label: 'Skatt (% av kapitalet per år)', kind: 'num', value: p?.taxPct || '', id: 'fTax', hidden: p?.tax !== 'egen' })}</div>`,
  init: f => f.elements.tax.addEventListener('change', e => { $('#fTax', f).hidden = e.target.value !== 'egen'; }),
  onSubmit: async d => { await db.put('investments', { id: p?.id, name: d.name, start: d.start, monthly: d.monthly, ret: d.ret, fee: d.fee, growth: d.growth, tax: d.tax, taxPct: d.taxPct }); toast('Sparat'); },
  onDelete: p && removable('investments', p, 'Placeringen är borttagen'), onDone: refresh,
});
async function prognos() {
  const [s, inv] = await Promise.all([settings(), db.all('investments')]);
  const opt = { years: s.horizon, iskRateFor: s.iskRateFor, iskFreeFor: s.iskFreeFor, inflation: s.inflation }, sp = s.scenarioSpread, spT = String(sp).replace('.', ',');
  const base = inv.length ? simulate(inv, opt) : null, lo = base && simulate(inv, { ...opt, returnDelta: -sp }), hi = base && simulate(inv, { ...opt, returnDelta: sp });
  const pick = rows => rows.map(r => showReal ? r.value / Math.pow(1 + s.inflation / 100, r.year) : r.value);
  const last = base?.at(-1), end = base && (showReal ? last.real : last.value);
  handlers = {
    addInv: () => invSheet(), editInv: e => invSheet(inv.find(p => p.id === e.dataset.id)),
    horizon: async e => { await setSetting('horizon', Math.max(1, Math.min(60, numOf(e)))); refresh(); },
    real: e => { showReal = e.checked; refresh(); },
    csv: () => {
      const hd = ['År', 'Insatt', 'Värde', 'Dagens penningvärde', 'Skatt hittills', 'Avgifter hittills', ...inv.map(p => p.name)];
      const rows = base.map(r => [r.year, r.deposited, r.value, r.real, r.tax, r.fees, ...r.by].map((v, i) => i === 0 ? v : Math.round(v)));
      download('prognos.csv', '\ufeff' + [hd, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n'), 'text/csv');
    },
  };
  const isk = how(`<p>${s.iskRateAuto ? `ISK/KF beskattas enligt årets regler: ${yearsKnown().map(y => `${y} ${pct(paramsFor(y).iskRate)}`).join(', ')} av kapitalunderlaget. Senare år räknas med senast kända värde.` : `ISK/KF beskattas med ${pct(s.iskRate)} av kapitalunderlaget per år (eget värde).`} De första ${kr(s.iskFree)} (sammanlagt för alla ISK/KF) är skattefria. Ändra under <a href="#/installningar">Inställningar</a>.</p>
    <p>Som jämförelse räknar Pensionsmyndigheten med en real avkastning efter avgifter på ${pct(PM_SCENARIOS.lo)} (pessimistiskt), ${pct(PM_SCENARIOS.base)} (bas) och ${pct(PM_SCENARIOS.hi)} (optimistiskt). Med ${pct(INFLATION_TARGET)} inflation blir det ungefär ${pct(PM_SCENARIOS.lo + INFLATION_TARGET)}, ${pct(PM_SCENARIOS.base + INFLATION_TARGET)} och ${pct(PM_SCENARIOS.hi + INFLATION_TARGET)} nominellt. Spannet ±${spT} procentenheter ändras under Inställningar.</p>`);
  paint({
    title: 'Prognos', page: 'Prognos',
    hero: hero({ h1: 'Prognos', big: base ? kr(end) : '', sub: base ? `om ${s.horizon} år${showReal ? ', i dagens penningvärde' : ''}. Spann ${kr(pick(lo).at(-1))} till ${kr(pick(hi).at(-1))}` : 'Lägg till en placering för att se en prognos' }),
    body: `${base ? `<section class="first"><h2>Utveckling</h2>
      <div class="controls">${field({ label: 'Antal år', kind: 'int', value: s.horizon, req: true, pos: true, cls: 'short', attrs: 'data-change="horizon"' })}${checkbox('', `Dagens penningvärde <small>${pct(s.inflation)} inflation</small>`, showReal, 'data-change="real"')}</div>
      ${lineChart({ label: 'Kapitalets utveckling per år', points: base.map(r => r.year ? 'År ' + r.year : 'I dag'), ticks: base.map(r => r.year ? 'år ' + r.year : 'i dag'), band: [pick(lo), pick(hi)],
        series: [{ name: `Hög (+${spT} %-enh.)`, values: pick(hi), cls: 's-hi', end: true }, { name: 'Förväntad', values: pick(base), cls: 's-base', end: true }, { name: `Låg (−${spT} %-enh.)`, values: pick(lo), cls: 's-lo', end: true }], area: [{ name: 'Insatt', values: base.map(r => r.deposited), cls: 's-dep' }], height: 300 })}
      <div class="kv">${kvRow('Insatt totalt', kr(last.deposited))}${kvRow('Avkastning efter avgifter och skatt (nominellt)', kr(last.value - last.deposited))}${kvRow('Avgifter', kr(last.fees))}${kvRow('Skatt', kr(last.tax))}</div>
      <p class="muted">Tar du ut 4 % per år av slutvärdet blir det ungefär ${kr(end * 0.04 / 12)} i månaden före skatt. Det är en tumregel, ingen garanti.</p>
      ${isk}
    </section>` : ''}
    <section class="${base ? '' : 'first'}">${head('Placeringar', btn('addInv', 'Lägg till placering'))}
      ${inv.length ? `<ul class="rows">${inv.map((p, i) => editRow('editInv', p.id, esc(p.name), [`${kr(p.start)} i dag`, p.monthly ? `${kr(p.monthly)}/mån${p.growth ? ` (+${pct(p.growth)}/år)` : ''}` : '', `${pct(p.ret)} avkastning`, p.fee ? `${pct(p.fee)} avgift` : '', TAX[p.tax] + (p.tax === 'egen' ? ' ' + pct(p.taxPct) : '')].filter(Boolean).join(', '), kr(last.by[i]), `om ${s.horizon} år`)).join('')}</ul>` : '<p class="empty">Inga placeringar inlagda.</p>'}
    </section>
    ${base ? `<section data-mod="p-ar">${head('År för år', btn('csv', 'Exportera CSV'))}
      ${table('Prognos år för år', `<table class="tbl"><thead><tr><th scope="col">År</th><th scope="col" class="num">Insatt</th><th scope="col" class="num">Värde</th><th scope="col" class="num">Dagens penningvärde</th><th scope="col" class="num">Avkastning hittills</th><th scope="col" class="num">Skatt hittills</th></tr></thead><tbody>
      ${base.map(r => `<tr><td>${r.year === 0 ? 'I dag' : r.year}</td><td class="num">${kr(r.deposited)}</td><td class="num"><b>${kr(r.value)}</b></td><td class="num">${kr(r.real)}</td><td class="num">${kr(r.value - r.deposited)}</td><td class="num">${kr(r.tax)}</td></tr>`).join('')}</tbody></table>`)}
    </section>` : ''}`,
  });
}

// ---------- Inställningar ----------
async function installningar() {
  const [s, cats, tr] = await Promise.all([settings(), categories(), db.all('transactions')]);
  const used = new Set(tr.map(t => t.categoryId));
  let persisted = null;
  try { persisted = await navigator.storage?.persisted?.(); } catch { }
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const set = (key, label, kind, hint, o = {}) => field({ label, kind, hint, value: o.auto && s[key + 'Auto'] ? '' : s[key], req: !o.auto, neg: o.neg, attrs: `data-change="setting" data-key="${key}" ${o.auto ? 'data-auto="1"' : ''}` });
  const ys = yearsKnown(), row = (label, fn) => `<tr><td>${label}</td>${ys.map(y => `<td class="num">${fn(paramsFor(y))}</td>`).join('')}</tr>`;
  const catSheet = c => openSheet({
    title: c ? 'Ändra kategori' : 'Ny kategori', submit: c ? 'Spara' : 'Lägg till',
    body: `${field({ name: 'name', label: 'Namn', value: c?.name, req: true, attrs: c ? '' : 'autofocus' })}
      ${c && used.has(c.id) ? `<p class="muted">Typen (${c.type === 'in' ? 'inkomst' : 'utgift'}) går inte att ändra, eftersom kategorin används.</p>` : `<fieldset><legend>Typ</legend><div class="chips">${chips('type', [['ut', 'Utgift'], ['in', 'Inkomst']], c?.type || 'ut')}</div></fieldset>`}
      <div id="savF" ${c?.type === 'in' ? 'hidden' : ''}>${checkbox('saving', 'Räkna som sparande <small>Pengarna räknas in i sparkvoten i stället för som utgift.</small>', c?.saving)}</div>`,
    init: f => f.addEventListener('change', e => { if (e.target.name === 'type') $('#savF', f).hidden = e.target.value === 'in'; }),
    onSubmit: async d => { const type = d.type || c.type; await db.put('categories', { ...(c || { budget: 0, order: Math.max(-1, ...cats.map(x => x.order ?? 0)) + 1 }), name: d.name, type, saving: type === 'ut' && d.saving }); toast('Sparat'); },
    onDelete: c && !used.has(c.id) && removable('categories', c, 'Kategorin är borttagen'), onDone: refresh,
  });

  handlers = {
    setting: async e => { await setSetting(e.dataset.key, e.dataset.auto && e.value.trim() === '' ? null : numOf(e)); toast('Sparat'); },
    taxYear: async e => { await setSetting('taxYear', +e.value); refresh(); },
    addCat: () => catSheet(), editCat: e => catSheet(cats.find(c => c.id === e.dataset.id)),
    export: async () => download(`ekonomi-backup-${today()}.json`, JSON.stringify(await exportAll(), null, 1)),
    pickFile: () => $('#file').click(),
    import: async e => {
      const file = e.files[0]; if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (data?.app !== 'ekonomi-pwa') throw new Error('Filen ser inte ut som en säkerhetskopia från appen.');
        if (!await ask('Ersätta all data?', 'Allt som finns i appen nu byts ut mot innehållet i säkerhetskopian.', 'Ersätt', true)) { e.value = ''; return; }
        await importAll(data); await loadModules(); toast('Säkerhetskopian är återställd'); refresh();
      } catch (err) { e.value = ''; const p = $('#file-err'); p.textContent = `Filen gick inte att läsa: ${err.message} Välj en JSON-fil som du har laddat ner härifrån.`; p.hidden = false; }
    },
    csv: async () => {
      const cn = id => cats.find(c => c.id === id)?.name || '';
      const rows = [...tr].sort((a, b) => a.date.localeCompare(b.date)).map(t => [t.date, t.type === 'in' ? 'Inkomst' : 'Utgift', cn(t.categoryId), String(t.type === 'in' ? t.amount : -t.amount).replace('.', ','), t.note || '']);
      download('transaktioner.csv', '\ufeff' + [['Datum', 'Typ', 'Kategori', 'Belopp', 'Beskrivning'], ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n'), 'text/csv');
    },
    persist: async () => { const ok = await navigator.storage?.persist?.(); toast(ok ? 'Lagringen är nu beständig' : 'Webbläsaren nekade. Installera appen och försök igen.'); refresh(); },
    demo: async () => { if (!await ask('Lägga till exempeldata?', 'Det du redan har lagt in behålls.', 'Lägg till')) return; await seedDemo(); toast('Exempeldata tillagd'); location.hash = '#/'; },
    wipe: async () => { if (!await ask('Radera all data?', 'Allt försvinner från den här enheten och går inte att ångra. Ladda ner en säkerhetskopia först om du är osäker.', 'Radera allt', true)) return; for (const st of ['transactions', 'categories', 'loans', 'costs', 'investments', 'settings']) await db.clear(st); await ensureSeed(); await loadModules(); toast('All data är raderad'); refresh(); },
  };
  paint({
    title: 'Inställningar',
    hero: hero({ h1: 'Inställningar', sub: 'All data sparas bara i den här webbläsaren på den här enheten.' }),
    body: `<section class="first"><h2>Data</h2>
      <p>Inget skickas till någon server. En säkerhetskopia är ditt enda skydd om webbläsaren rensas eller enheten går sönder.</p>
      <div class="actions"><button class="btn primary" data-act="export">Ladda ner säkerhetskopia</button>${btn('pickFile', 'Återställ från säkerhetskopia')}${btn('csv', 'Exportera poster (CSV)')}</div>
      <input type="file" id="file" accept="application/json,.json" data-change="import" hidden><p class="err" id="file-err" role="alert" hidden></p>
      <p class="muted">Lagring: ${persisted ? 'beständig, webbläsaren rensar den inte automatiskt' : 'inte markerad som beständig'}${est ? `. ${(est.usage / 1024).toFixed(0)} kB använt` : ''}.</p>
      <div class="actions">${persisted ? '' : btn('persist', 'Be om beständig lagring')}${btn('demo', 'Fyll med exempeldata')}</div>
      <div class="actions apart"><button class="btn danger" data-act="wipe">Radera all data</button></div>
    </section>
    <section><h2>Moduler</h2>
      <p class="muted">Välj vad som visas. Delar märkta <span class="tag">räknas</span> påverkar beräkningarna och räknas inte med när de är avslagna, så att inget dolt belopp påverkar resultatet.</p>
      <div class="mods" id="mods">${[...new Set(MODULES.map(m => m.page))].map(pg => `<div><h3>${pg}</h3>${modList(MODULES.filter(m => m.page === pg))}</div>`).join('')}</div>
    </section>
    <section>${head('Kategorier', btn('addCat', 'Lägg till kategori'))}
      <ul class="rows two">${cats.map(c => editRow('editCat', c.id, esc(c.name), '', `<span class="muted">${c.saving ? 'Sparande' : c.type === 'in' ? 'Inkomst' : 'Utgift'}</span>`)).join('')}</ul>
    </section>
    <section><h2>Antaganden</h2>
      <div class="form">${set('inflation', 'Antagen inflation (% per år)', 'num', 'Riksbankens mål är 2 % (KPIF)', { neg: true })}
        ${set('kalkylranta', 'Kalkylränta för KALP (%)', 'num', 'Historiskt 6–8 % hos bankerna')}
        ${set('scenarioSpread', 'Spann i prognosen (± procentenheter)', 'num', 'Standard 2')}</div>
    </section>
    <section><h2>Regelvärden</h2>
      ${select({ label: 'Beräkningsår', options: [[0, `Aktuellt år (${curYear()})`], ...ys.map(y => [y, y])], value: s.taxYear, hint: 'Styr skatt, bidrag och avdrag. Prognosen använder varje års ISK-skatt.', attrs: 'data-change="taxYear"' })}
      ${s.P.extrapolated ? `<p class="alert">Regelvärden för ${s.year} finns inte inlagda. Värdena för ${s.P.sourceYear} används.</p>` : ''}
      <h3>Egna värden</h3><p class="muted">Lämna ett fält tomt för att använda regelvärdet.</p>
      <div class="form">
        ${set('iskRate', 'ISK/KF-skatt (% av kapitalunderlaget)', 'num', `Regelvärde ${s.year}: ${String(s.P.iskRate).replace('.', ',')} %`, { auto: true })}
        ${set('iskFree', 'Skattefritt belopp ISK/KF (kr)', 'kr', `Regelvärde: ${kr(s.P.iskFree)} per person`, { auto: true })}
        ${set('deductionLimit', 'Gräns för högre ränteavdrag (kr/år och person)', 'kr', `Regelvärde: ${kr(s.P.deductionLimit)}`, { auto: true })}
        ${set('deductionLow', 'Ränteavdrag upp till gränsen (%)', 'num', `Regelvärde: ${s.P.deductionLow} %`, { auto: true })}
        ${set('deductionHigh', 'Ränteavdrag över gränsen (%)', 'num', `Regelvärde: ${s.P.deductionHigh} %`, { auto: true })}
      </div>
      <h3>Tabell per år</h3>
      ${table('Regelvärden per år', `<table class="tbl"><thead><tr><th scope="col">Regelvärde</th>${ys.map(y => `<th scope="col" class="num">${y}</th>`).join('')}</tr></thead><tbody>
      ${row('Prisbasbelopp', p => kr(p.pbb))}${row('Inkomstbasbelopp', p => kr(p.ibb))}
      ${row('Skiktgräns statlig skatt (20 %)', p => kr(p.skiktgrans))}
      ${row('Kommunalskatt, snitt (kommun + region)', p => pct(p.kommunalskatt))}${row('Begravningsavgift, snitt', p => pct(p.begravning))}
      ${row('Ålder för förhöjt grundavdrag', p => p.olderAge + ' år')}
      ${row('Allmän pensionsavgift, högst', p => kr(Math.round(p.pensionFeeCapIbb * p.ibb * 0.07 / 100) * 100))}
      ${row('Public service-avgift, högst', p => kr(Math.floor(p.publicServiceCapIbb * p.ibb / 100)))}
      ${row('ISK/KF-skatt', p => pct(p.iskRate))}${row('Skattefritt ISK/KF', p => kr(p.iskFree))}
      ${row('Ränteavdrag', p => `${p.deductionLow} % / ${p.deductionHigh} % över ${kr(p.deductionLimit)}`)}
      ${row('Barnbidrag per barn och månad', p => kr(p.childBenefit))}
      ${row('CSN-ränta', p => pct(p.csnRate))}${row('CSN minsta årsbelopp', p => kr(p.pbb * p.csnMinShare))}
      </tbody></table>`)}
      <p class="muted">Värdena är kontrollerade mot Skatteverket, SCB, Försäkringskassan, CSN och lagtext ${VERIFIED}. Skattereglerna ändras, så kontrollera mot Skatteverket innan du fattar beslut.</p>
      ${how(`<p>Källor finns i <code>js/params.js</code>.${s.P.olderRulesVerified ? '' : ` Formlerna för förhöjt grundavdrag och seniorers jobbskatteavdrag ${s.P.sourceYear} är inte kontrollerade, så 2027 års formler används.`}</p>`, 'Om källorna')}
    </section>`,
  });
  $('#mods').addEventListener('change', e => setModule(e.target.dataset.modToggle, e.target.checked));
}

async function seedDemo() {
  const cats = await categories();
  const id = name => cats.find(c => c.name === name)?.id;
  const ym = thisMonth();
  const tx = [];
  for (let k = -5; k <= 0; k++) {
    const m = addMonths(ym, k), r = (a, b) => Math.round(a + Math.random() * (b - a));
    tx.push({ type: 'in', date: m + '-25', categoryId: id('Lön'), amount: 34500, note: 'Lön', recurring: true });
    tx.push({ type: 'ut', date: m + '-01', categoryId: id('Boende'), amount: 9200, note: 'Avgift / hyra', recurring: true });
    tx.push({ type: 'ut', date: m + '-05', categoryId: id('Mat & hushåll'), amount: r(1800, 2600), note: 'Storhandling' });
    tx.push({ type: 'ut', date: m + '-14', categoryId: id('Mat & hushåll'), amount: r(1500, 2400), note: 'Matbutik' });
    tx.push({ type: 'ut', date: m + '-03', categoryId: id('Transport'), amount: 990, note: 'Månadskort', recurring: true });
    tx.push({ type: 'ut', date: m + '-10', categoryId: id('Abonnemang'), amount: 449, note: 'Mobil + streaming', recurring: true });
    tx.push({ type: 'ut', date: m + '-18', categoryId: id('Nöje & restaurang'), amount: r(600, 2200), note: 'Restaurang' });
    tx.push({ type: 'ut', date: m + '-26', categoryId: id('Sparande'), amount: 3000, note: 'Månadssparande', recurring: true });
  }
  await db.bulkPut('transactions', tx.map(t => ({ ...t, id: crypto.randomUUID() })));
  const budgets = { 'Lön': 34500, 'Boende': 9200, 'Mat & hushåll': 4500, 'Transport': 1000, 'Abonnemang': 500, 'Nöje & restaurang': 1500, 'Sparande': 3000 };
  for (const c of cats) if (budgets[c.name]) { c.budget = budgets[c.name]; await db.put('categories', c); }
  await db.put('loans', { name: 'Bolån rörligt', amount: 1500000, rate: 3.1, type: 'rak', amort: 2500, deductible: true });
  await db.put('loans', { name: 'Bolån bundet 3 år', amount: 1000000, rate: 3.4, type: 'rak', amort: 1700, deductible: true });
  await db.put('costs', { name: 'El', amount: 900, freq: 'man' });
  await db.put('costs', { name: 'Hemförsäkring', amount: 2400, freq: 'ar' });
  await db.put('costs', { name: 'Vatten och sophämtning', amount: 1800, freq: 'kvartal' });
  await db.put('investments', { name: 'Globalfond på ISK', start: 150000, monthly: 3000, ret: 7, fee: 0.2, growth: 0, tax: 'isk' });
  await db.put('investments', { name: 'Sparkonto', start: 50000, monthly: 0, ret: 2, fee: 0, growth: 0, tax: 'egen', taxPct: 0.6 });
  const h = await household();
  if (!h.members.length) {
    h.members = [
      { id: 'm1', name: 'Vuxen 1', age: 38, gross: 46000, lunchDays: 3, lunchPrice: 125 },
      { id: 'm2', name: 'Vuxen 2', age: 36, gross: 39000, lunchDays: 0 },
      { id: 'm3', name: 'Barn 1', age: 8, gross: 0 },
      { id: 'm4', name: 'Barn 2', age: 4, gross: 0 },
    ];
    h.csn = [{ id: 'csn1', name: 'Studielån Vuxen 2', debt: 180000, years: 15, annual: 0 }];
    await saveHousehold(h);
  }
  if (!(await getSetting('propertyValue', 0))) await setSetting('propertyValue', 3600000);
}

// ---------- Start ----------
$('.skip').addEventListener('click', e => { e.preventDefault(); $('#view h1')?.focus(); });
(async () => {
  await ensureSeed();
  render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker kunde inte registreras', err));
  }
})();
