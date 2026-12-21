import { db, getSetting, setSetting, exportAll, importAll } from './db.js';
import { kr, pct, n, esc, $, $$, today, thisMonth, monthName, shortMonth, addMonths, toast, download, lineChart, barChart } from './util.js';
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
// Kort som kan döljas. calc = påverkar beräkningarna: en dold modul räknas inte med.
const MODULES = [
  { id: 'o-hist', page: 'Översikt', name: 'Senaste sex månaderna', on: true },
  { id: 'o-top', page: 'Översikt', name: 'Största utgifterna i månaden', on: true },
  { id: 'o-boende', page: 'Översikt', name: 'Boende och lån', on: true },
  { id: 'o-hushall', page: 'Översikt', name: 'Hushållets månad', on: true },
  { id: 'o-prognos', page: 'Översikt', name: 'Kapitalprognos', on: true },
  { id: 'o-tx', page: 'Översikt', name: 'Senaste transaktionerna', on: true },
  { id: 'h-skatt', page: 'Hushåll', name: 'Lön efter skatt (detaljer)', on: true },
  { id: 'bidrag', page: 'Hushåll', name: 'Bidrag och andra inkomster', on: false, calc: true },
  { id: 'csn', page: 'Hushåll', name: 'CSN-lån', on: false, calc: true },
  { id: 'kv', page: 'Hushåll', name: 'Levnadskostnader (Konsumentverket)', on: true, calc: true },
  { id: 'l-kansl', page: 'Lån & drift', name: 'Räntekänslighet', on: true },
  { id: 'l-plan', page: 'Lån & drift', name: 'Amorteringsplan', on: true },
  { id: 'l-kalp', page: 'Lån & drift', name: 'Bolåneregler och KALP', on: true },
  { id: 'l-sale', page: 'Lån & drift', name: 'Försäljning av bostad', on: false },
  { id: 'p-ar', page: 'Prognos', name: 'År för år', on: true },
];
let modState = {};
const loadModules = async () => { modState = await getSetting('modules', {}); };
const modOn = id => modState[id] ?? MODULES.find(m => m.id === id)?.on ?? true;
async function setModule(id, on) {
  modState = { ...modState, [id]: on }; await setSetting('modules', modState);
  const m = MODULES.find(x => x.id === id);
  toast(on ? `${m.name} visas${m.calc ? ' och räknas med' : ''}` : `${m.name} dold${m.calc ? ' och räknas inte med' : ''}`);
  const key = location.hash.replace(/^#\/?/, '').split('?')[0];
  (routes[key] || dashboard)();
}
// Körs varje gång en sida ritas: tar bort dolda kort, lägger Dölj-knappar och en rad med dolda kort.
function applyModules() {
  const hidden = [];
  view.querySelectorAll('section[data-mod]').forEach(sec => {
    const id = sec.dataset.mod, m = MODULES.find(x => x.id === id);
    if (!modOn(id)) { hidden.push(m); sec.remove(); return; }
    const h2 = sec.querySelector(':scope > h2, :scope > .head-row > h2');
    if (h2 && !h2.querySelector('.mod-hide')) h2.insertAdjacentHTML('beforeend', `<button class="mod-hide" data-modact="hide" data-id="${id}" title="Dölj kortet${m.calc ? ' (räknas då inte med)' : ''}">Dölj</button>`);
  });
  view.querySelectorAll('.grid2').forEach(g => { if (!g.children.length) g.remove(); });
  if (hidden.length) view.insertAdjacentHTML('beforeend', `<div class="mod-bar">Dolda kort: ${hidden.map(m => `<button class="mod-show" data-modact="show" data-id="${m.id}">${esc(m.name)}</button>`).join('')} <a href="#/installningar">Hantera</a></div>`);
}
const modObserver = new MutationObserver(() => { modObserver.disconnect(); applyModules(); modObserver.observe(view, { childList: true }); });
modObserver.observe(view, { childList: true });
view.addEventListener('click', e => { const b = e.target.closest('[data-modact]'); if (b) setModule(b.dataset.id, b.dataset.modact === 'show'); });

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
const categories = async () => (await db.all('categories')).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

// ---------- Router ----------
const routes = { '': dashboard, privat: privat, hushall: hushall, lan: lan, prognos: prognos, installningar: installningar };
async function render() {
  const key = location.hash.replace(/^#\/?/, '').split('?')[0];
  const fn = routes[key] || dashboard;
  $$('nav a').forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#/' + key));
  await loadModules();
  try { await fn(); } catch (e) { console.error(e); view.innerHTML = `<div class="card error">Något gick fel: ${esc(e.message)}</div>`; }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', render);

// Delegerade händelser per vy
let handlers = {};
view.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el && handlers[el.dataset.act]) handlers[el.dataset.act](el, e); });
view.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el && handlers[el.dataset.change]) handlers[el.dataset.change](el, e); });
view.addEventListener('submit', e => { const f = e.target; if (f.dataset.submit && handlers[f.dataset.submit]) { e.preventDefault(); handlers[f.dataset.submit](f, e); } });
const formData = f => Object.fromEntries(new FormData(f).entries());

const stat = (label, value, cls = '', sub = '') => `<div class="stat ${cls}"><div class="lbl">${label}</div><div class="val">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
const progress = (used, total) => { const p = total > 0 ? used / total * 100 : 0; return `<div class="bar-track"><div class="bar-fill ${p > 100 ? 'over' : p > 85 ? 'warn' : ''}" style="width:${Math.min(100, p)}%"></div></div>`; };

// ---------- Startsida ----------
async function dashboard() {
  handlers = {};
  const s = await settings();
  const [tr, cats, loans, costs, inv] = await Promise.all([db.all('transactions'), categories(), db.all('loans'), db.all('costs'), db.all('investments')]);
  const ym = thisMonth();
  const inMonth = tr.filter(t => t.date.startsWith(ym));
  const inc = inMonth.filter(t => t.type === 'in').reduce((a, t) => a + t.amount, 0);
  const exp = inMonth.filter(t => t.type === 'ut').reduce((a, t) => a + t.amount, 0);
  const budget = cats.filter(c => c.type === 'ut').reduce((a, c) => a + (c.budget || 0), 0);

  const months = Array.from({ length: 6 }, (_, i) => addMonths(ym, i - 5));
  const sumBy = (m, type) => tr.filter(t => t.type === type && t.date.startsWith(m)).reduce((a, t) => a + t.amount, 0);

  const byCat = {};
  inMonth.filter(t => t.type === 'ut').forEach(t => byCat[t.categoryId] = (byCat[t.categoryId] || 0) + t.amount);
  const topCats = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const catName = id => cats.find(c => c.id === id)?.name || 'Okategoriserat';

  const lm = loans.map(l => loanMonth(l));
  const loanInt = lm.reduce((a, x) => a + x.interest, 0), loanAm = lm.reduce((a, x) => a + x.amort, 0);
  const dedInt = loans.reduce((a, l, i) => a + (l.deductible !== false ? lm[i].interest : 0), 0);
  const nbDash = Math.max(1, (await household()).members.filter(m => (m.gross || 0) > 0).length);
  const ded = interestDeduction(dedInt * 12 / nbDash, s) * nbDash / 12;
  const drift = costs.reduce((a, c) => a + perMonth(c), 0);
  const debt = loans.reduce((a, l) => a + l.amount, 0);

  const sim = inv.length ? simulate(inv, { years: s.horizon, iskRateFor: s.iskRateFor, iskFreeFor: s.iskFreeFor, inflation: s.inflation }) : null;
  const h = await household();
  const hs = h.members.length ? householdSummary(h, s, loans) : null;
  const recent = [...tr].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

  view.innerHTML = `
  <h1>Översikt</h1>
  <p class="muted">${monthName(ym)}</p>
  <div class="stats">
    ${stat('Inkomster', kr(inc), 'pos')}
    ${stat('Utgifter', kr(exp), 'neg')}
    ${stat('Netto', kr(inc - exp), inc - exp >= 0 ? 'pos' : 'neg')}
    ${stat('Budget kvar', budget ? kr(budget - exp) : '–', budget - exp < 0 ? 'neg' : '', budget ? `${Math.round(exp / budget * 100)} % av ${kr(budget)} använt` : 'Ingen budget satt')}
  </div>
  <div class="grid2">
    <section class="card" data-mod="o-hist">
      <h2>Senaste sex månaderna</h2>
      ${barChart({ labels: months.map(shortMonth), series: [{ name: 'Inkomster', values: months.map(m => sumBy(m, 'in')), cls: 's-in' }, { name: 'Utgifter', values: months.map(m => sumBy(m, 'ut')), cls: 's-out' }] })}
    </section>
    <section class="card" data-mod="o-top">
      <h2>Största utgifterna i månaden</h2>
      ${topCats.length ? topCats.map(([id, v]) => { const c = cats.find(x => x.id === id); return `<div class="row-bar"><div class="rb-head"><span>${esc(catName(id))}</span><span>${kr(v)}${c?.budget ? ` <span class="muted">/ ${kr(c.budget)}</span>` : ''}</span></div>${progress(v, c?.budget || exp)}</div>`; }).join('') : '<p class="empty">Inga utgifter registrerade ännu. <a href="#/privat">Lägg till</a></p>'}
    </section>
    <section class="card" data-mod="o-boende">
      <h2>Boende och lån</h2>
      ${loans.length || costs.length ? `<div class="kv">
        <div><span>Ränta / mån (efter avdrag)</span><b>${kr(loanInt - ded)}</b></div>
        <div><span>Amortering / mån</span><b>${kr(loanAm)}</b></div>
        <div><span>Driftskostnader / mån</span><b>${kr(drift)}</b></div>
        <div class="total"><span>Totalt / mån</span><b>${kr(loanInt - ded + loanAm + drift)}</b></div>
        <div><span>Total skuld</span><b>${kr(debt)}</b></div></div>` : '<p class="empty">Inga lån eller driftskostnader. <a href="#/lan">Lägg till</a></p>'}
    </section>
    <section class="card" data-mod="o-hushall">
      <h2>Hushållets månad (${s.year})</h2>
      ${hs ? `<div class="kv">
        <div><span>Lön efter skatt</span><b>${kr(hs.netNoInterest)}</b></div>
        ${modOn('bidrag') ? `<div><span>Barnbidrag och andra bidrag</span><b>${kr(hs.bidrag)}</b></div>` : ''}
        ${hs.kv ? `<div><span>Levnadskostnader (Konsumentverket ${KV.year})</span><b>−${kr(hs.kv.total)}</b></div>` : ''}
        ${hs.csn ? `<div><span>CSN</span><b>−${kr(hs.csn)}</b></div>` : ''}
        <div><span>Boende och lån (efter avdrag)</span><b>−${kr(loanInt - ded + loanAm + drift)}</b></div>
        <div class="total"><span>Kvar varje månad</span><b class="${hs.afterLiving - (loanInt - ded + loanAm + drift) < 0 ? 'neg' : 'pos'}">${kr(hs.afterLiving - (loanInt - ded + loanAm + drift))}</b></div></div>`
        : '<p class="empty">Lägg in hushållets personer och löner för att se lön efter skatt och vad som blir kvar. <a href="#/hushall">Hushåll</a></p>'}
    </section>
    <section class="card" data-mod="o-prognos">
      <h2>Kapitalprognos</h2>
      ${sim ? `<div class="kv">
        <div><span>Värde idag</span><b>${kr(sim[0].value)}</b></div>
        <div><span>Om ${s.horizon} år</span><b>${kr(sim.at(-1).value)}</b></div>
        <div><span>Varav insatt</span><b>${kr(sim.at(-1).deposited)}</b></div>
        <div><span>I dagens penningvärde</span><b>${kr(sim.at(-1).real)}</b></div></div>
        ${lineChart({ labels: sim.map(r => 'år ' + r.year), series: [{ name: 'Värde', values: sim.map(r => r.value), cls: 's-base' }], area: [{ name: 'Insatt', values: sim.map(r => r.deposited), cls: 's-dep' }], height: 170 })}`
        : '<p class="empty">Inga placeringar. <a href="#/prognos">Lägg till</a></p>'}
    </section>
  </div>
  <section class="card" data-mod="o-tx">
    <h2>Senaste transaktionerna</h2>
    ${recent.length ? `<table class="tbl"><tbody>${recent.map(t => `<tr><td class="muted nowrap">${t.date}</td><td>${esc(t.note || catName(t.categoryId))}<div class="muted small">${esc(catName(t.categoryId))}</div></td><td class="num ${t.type === 'in' ? 'pos' : 'neg'}">${t.type === 'in' ? '+' : '−'}${kr(t.amount)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Inga transaktioner ännu.</p>'}
  </section>`;
}

// ---------- Privatekonomi ----------
let privMonth = thisMonth();
let editingTx = null;
async function privat() {
  const [all, cats] = await Promise.all([db.all('transactions'), categories()]);
  const list = all.filter(t => t.date.startsWith(privMonth)).sort((a, b) => b.date.localeCompare(a.date));
  const inc = list.filter(t => t.type === 'in').reduce((a, t) => a + t.amount, 0);
  const exp = list.filter(t => t.type === 'ut').reduce((a, t) => a + t.amount, 0);
  const catName = id => cats.find(c => c.id === id)?.name || 'Okategoriserat';
  const actual = {}; list.forEach(t => actual[t.categoryId] = (actual[t.categoryId] || 0) + t.amount);
  const ed = editingTx ? all.find(t => t.id === editingTx) : null;
  const type = ed?.type || 'ut';
  const catOpts = t => cats.filter(c => c.type === t).map(c => `<option value="${c.id}" ${ed?.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const bIn = cats.filter(c => c.type === 'in'), bOut = cats.filter(c => c.type === 'ut');
  const budgetRows = (cs) => cs.map(c => { const a = actual[c.id] || 0; return `<tr>
      <td>${esc(c.name)}</td>
      <td class="num"><input class="inline num" inputmode="decimal" value="${c.budget || ''}" placeholder="0" data-change="setBudget" data-id="${c.id}"></td>
      <td class="num">${kr(a)}</td>
      <td class="num ${c.type === 'ut' ? ((c.budget || 0) - a < 0 ? 'neg' : '') : (a - (c.budget || 0) < 0 ? 'neg' : 'pos')}">${c.budget ? kr(c.type === 'ut' ? c.budget - a : a - c.budget) : '–'}</td>
      <td class="w-bar">${c.budget ? progress(a, c.budget) : ''}</td></tr>`; }).join('');
  const tot = cs => cs.reduce((x, c) => x + (c.budget || 0), 0);

  view.innerHTML = `
  <div class="head-row"><h1>Privatekonomi</h1>
    <div class="month-nav"><button class="btn ghost" data-act="prev" aria-label="Föregående månad">‹</button>
    <input type="month" value="${privMonth}" data-change="month"><button class="btn ghost" data-act="next" aria-label="Nästa månad">›</button></div></div>
  <div class="stats">
    ${stat('Inkomster', kr(inc), 'pos', tot(bIn) ? 'Budget ' + kr(tot(bIn)) : '')}
    ${stat('Utgifter', kr(exp), 'neg', tot(bOut) ? 'Budget ' + kr(tot(bOut)) : '')}
    ${stat('Netto', kr(inc - exp), inc - exp >= 0 ? 'pos' : 'neg', tot(bIn) || tot(bOut) ? 'Budgeterat ' + kr(tot(bIn) - tot(bOut)) : '')}
    ${stat('Sparkvot', inc ? pct((inc - exp) / inc * 100) : '–', '', 'Netto delat med inkomster')}
  </div>
  <section class="card">
    <h2>${ed ? 'Ändra transaktion' : 'Ny transaktion'}</h2>
    <form class="form-grid" data-submit="saveTx">
      <label>Typ<select name="type" data-change="txType"><option value="ut" ${type === 'ut' ? 'selected' : ''}>Utgift</option><option value="in" ${type === 'in' ? 'selected' : ''}>Inkomst</option></select></label>
      <label>Datum<input type="date" name="date" required value="${ed?.date || (privMonth === thisMonth() ? today() : privMonth + '-01')}"></label>
      <label>Kategori<select name="categoryId" id="catSel">${catOpts(type)}</select></label>
      <label>Belopp (kr)<input name="amount" inputmode="decimal" required placeholder="0" value="${ed?.amount ?? ''}"></label>
      <label class="span2">Beskrivning<input name="note" placeholder="t.ex. ICA, hyra december" value="${esc(ed?.note || '')}"></label>
      <div class="actions span-all"><button class="btn primary">${ed ? 'Spara ändring' : 'Lägg till'}</button>${ed ? '<button type="button" class="btn ghost" data-act="cancelEdit">Avbryt</button>' : ''}
      <button type="button" class="btn ghost right" data-act="copyPrev" title="Kopiera alla transaktioner med markeringen fast post från förra månaden">Kopiera fasta poster från förra månaden</button></div>
      <label class="check span-all"><input type="checkbox" name="recurring" ${ed?.recurring ? 'checked' : ''}> Fast post (återkommer varje månad)</label>
    </form>
  </section>
  <section class="card">
    <h2>Budget mot utfall</h2>
    <p class="muted small">Skriv in budget per månad direkt i tabellen. Den gäller alla månader.</p>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Inkomster</th><th class="num">Budget</th><th class="num">Utfall</th><th class="num">Avvikelse</th><th></th></tr></thead>
      <tbody>${budgetRows(bIn)}</tbody>
      <thead><tr><th>Utgifter</th><th class="num">Budget</th><th class="num">Utfall</th><th class="num">Kvar</th><th></th></tr></thead>
      <tbody>${budgetRows(bOut)}</tbody>
      <tfoot><tr><td>Summa utgifter</td><td class="num">${kr(tot(bOut))}</td><td class="num">${kr(exp)}</td><td class="num ${tot(bOut) - exp < 0 ? 'neg' : ''}">${kr(tot(bOut) - exp)}</td><td></td></tr></tfoot>
    </table></div>
    <p class="small"><a href="#/installningar">Hantera kategorier</a></p>
  </section>
  <section class="card">
    <h2>Transaktioner i ${monthName(privMonth)} <span class="muted">(${list.length})</span></h2>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Datum</th><th>Beskrivning</th><th>Kategori</th><th class="num">Belopp</th><th></th></tr></thead><tbody>
    ${list.map(t => `<tr><td class="nowrap">${t.date}</td><td>${esc(t.note || '')}${t.recurring ? ' <span class="tag">fast</span>' : ''}</td><td>${esc(catName(t.categoryId))}</td>
      <td class="num ${t.type === 'in' ? 'pos' : 'neg'}">${t.type === 'in' ? '+' : '−'}${kr(t.amount)}</td>
      <td class="nowrap right"><button class="btn icon" data-act="editTx" data-id="${t.id}" title="Ändra">✎</button><button class="btn icon" data-act="delTx" data-id="${t.id}" title="Ta bort">✕</button></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">Inga transaktioner denna månad.</p>'}
  </section>`;

  handlers = {
    month: el => { privMonth = el.value || thisMonth(); privat(); },
    prev: () => { privMonth = addMonths(privMonth, -1); privat(); },
    next: () => { privMonth = addMonths(privMonth, 1); privat(); },
    txType: el => { $('#catSel').innerHTML = catOpts(el.value); },
    saveTx: async f => {
      const d = formData(f);
      const amount = n(d.amount);
      if (amount <= 0) return toast('Ange ett belopp större än 0');
      await db.put('transactions', { id: ed?.id, type: d.type, date: d.date, categoryId: d.categoryId, amount, note: d.note.trim(), recurring: !!d.recurring });
      editingTx = null; privMonth = d.date.slice(0, 7);
      toast(ed ? 'Ändrad' : 'Tillagd'); privat();
    },
    editTx: el => { editingTx = el.dataset.id; privat(); },
    cancelEdit: () => { editingTx = null; privat(); },
    delTx: async el => { if (!confirm('Ta bort transaktionen?')) return; await db.del('transactions', el.dataset.id); privat(); },
    setBudget: async el => { const c = cats.find(x => x.id === el.dataset.id); c.budget = n(el.value); await db.put('categories', c); privat(); },
    copyPrev: async () => {
      const prev = addMonths(privMonth, -1);
      const src = all.filter(t => t.recurring && t.date.startsWith(prev));
      if (!src.length) return toast('Inga fasta poster i ' + monthName(prev));
      const [y, m] = privMonth.split('-').map(Number); const last = new Date(y, m, 0).getDate();
      for (const t of src) { const day = Math.min(last, +t.date.slice(8, 10)); await db.put('transactions', { ...t, id: undefined, date: `${privMonth}-${String(day).padStart(2, '0')}` }); }
      toast(`${src.length} fasta poster kopierade`); privat();
    },
  };
}

// ---------- Hushåll: personer, lön efter skatt, bidrag, CSN, levnadskostnader ----------
let editingMember = null, editingCsn = null;
async function hushall() {
  const s = await settings();
  const h = await household();
  const loans = await db.all('loans');
  const hs = householdSummary(h, s, loans);
  const P = s.P;
  const em = editingMember != null ? h.members.find(m => m.id === editingMember) : null;
  const ec = editingCsn != null ? h.csn.find(c => c.id === editingCsn) : null;
  const earners = h.members.map((m, i) => ({ m, t: hs.taxes[i] })).filter(x => x.t);
  const row = (label, fn, cls = '') => `<tr class="${cls}"><td>${label}</td>${earners.map(x => `<td class="num">${fn(x.t, x.m)}</td>`).join('')}</tr>`;
  const minus = v => v ? '−' + kr(v) : kr(0);
  const kv = hs.kvAll, kvOn = !!hs.kv; // kvAll ritar kortet även när modulen är avslagen, så att den syns bland dolda kort

  view.innerHTML = `
  <h1>Hushåll</h1>
  <p class="muted">Lön efter skatt, bidrag och levnadskostnader för ${s.year}${P.extrapolated ? ` (regelvärden för ${P.sourceYear})` : ''}. Byt år under <a href="#/installningar">Inställningar</a>.</p>
  <div class="stats">
    ${stat('Lön efter skatt / mån', kr(hs.netNoInterest), 'pos', hs.interestCredit ? `+ ränteavdrag ${kr(hs.interestCredit)}/mån` : '')}
    ${modOn('bidrag') ? stat('Bidrag / mån', kr(hs.bidrag), '', hs.kids ? `${hs.kids} barn med barnbidrag` : '') : ''}
    ${kvOn ? stat('Levnadskostnader / mån', kr(kv.total), 'neg', `Konsumentverket ${KV.year}${hs.csn ? ` + CSN ${kr(hs.csn)}` : ''}`) : hs.csn ? stat('CSN / mån', kr(hs.csn), 'neg') : ''}
    ${stat(kvOn ? 'Kvar före boende' : hs.csn ? 'Kvar efter CSN' : 'Inkomster efter skatt', h.members.length ? kr(hs.afterLiving) : '–', hs.afterLiving < 0 ? 'neg' : 'pos', 'Boende och lån finns under Lån & drift')}
  </div>

  <section class="card">
    <h2>Personer i hushållet</h2>
    <form class="form-grid" data-submit="saveMember">
      <label class="span2">Namn<input name="name" required placeholder="t.ex. Alex" value="${esc(em?.name || '')}"></label>
      <label>Ålder vid årets början<input name="age" inputmode="numeric" required value="${em?.age ?? ''}"></label>
      <label>Bruttolön (kr/mån)<input name="gross" inputmode="decimal" value="${em?.gross ?? ''}" placeholder="0"></label>
      <label>Luncher ute per vecka<select name="lunchDays">${[0, 1, 2, 3, 4, 5].map(d => `<option value="${d}" ${(em ? lunchDays(em) : 0) === d ? 'selected' : ''}>${d}</option>`).join('')}</select><span class="hint">Ett snitt räcker. Sänker matkostnaden hemma.</span></label>
      <label>Kostnad per lunch ute (kr)<input name="lunchPrice" inputmode="decimal" value="${em?.lunchPrice || ''}" placeholder="0"><span class="hint">Frivilligt. Läggs till som egen kostnad.</span></label>
      <div class="actions span-all"><button class="btn primary">${em ? 'Spara' : 'Lägg till'}</button>${em ? '<button type="button" class="btn ghost" data-act="cancelMember">Avbryt</button>' : ''}</div>
    </form>
    ${h.members.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Namn</th><th class="num">Ålder</th><th class="num">Bruttolön/mån</th>${kvOn ? '<th class="num">Levnadskostnad/mån</th>' : ''}<th></th></tr></thead><tbody>
    ${h.members.map((m, i) => `<tr><td>${esc(m.name)}${m.age < 16 ? ' <span class="tag">barnbidrag</span>' : ''}${lunchDays(m) ? ` <span class="tag">${lunchDays(m)} luncher ute/v</span>` : ''}</td><td class="num">${m.age}</td><td class="num">${m.gross ? kr(m.gross) : '–'}</td>${kvOn ? `<td class="num">${kr(kv.rows[i].total)}</td>` : ''}
      <td class="nowrap right"><button class="btn icon" data-act="editMember" data-id="${m.id}" title="Ändra">✎</button><button class="btn icon" data-act="delMember" data-id="${m.id}" title="Ta bort">✕</button></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">Lägg till alla som bor i hushållet, även barn. Ålder styr levnadskostnader, barnbidrag och skatteregler för äldre.</p>'}
  </section>

  ${earners.length ? `<section class="card" data-mod="h-skatt">
    <h2>Lön efter skatt ${s.year}</h2>
    <div class="form-grid">
      <label>Kommunalskatt, kommun + region (%)<input inputmode="decimal" value="${h.kommunal ?? ''}" placeholder="${P.kommunalskatt}" data-change="hset" data-key="kommunal" data-auto="1"><span class="hint">Tomt = rikssnittet ${pct(P.kommunalskatt)}</span></label>
      <label>Begravningsavgift (%)<input inputmode="decimal" value="${h.begravning ?? ''}" placeholder="${P.begravning}" data-change="hset" data-key="begravning" data-auto="1"><span class="hint">Tomt = snittet ${pct(P.begravning)}</span></label>
      <label>Kyrkoavgift (%)<input inputmode="decimal" value="${h.kyrka || ''}" placeholder="0" data-change="hset" data-key="kyrka"><span class="hint">Om du är medlem i Svenska kyrkan eller annat trossamfund</span></label>
    </div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Per år</th>${earners.map(x => `<th class="num">${esc(x.m.name)}</th>`).join('')}</tr></thead><tbody>
      ${row('Bruttolön', t => kr(t.gross))}
      ${row('Grundavdrag', t => kr(t.ga) + (t.older ? ' <span class="tag">förhöjt</span>' : ''))}
      ${row('Beskattningsbar inkomst', t => kr(t.bfi))}
      ${row('Kommunalskatt', t => kr(t.kommunal))}
      ${row('Statlig skatt', t => kr(t.statlig))}
      ${row('Allmän pensionsavgift', t => kr(t.pensionFee))}
      ${row('Skattereduktion för pensionsavgift', t => minus(t.pensionCredit), 'pos')}
      ${row('Jobbskatteavdrag', t => minus(t.jsa) + (t.jsa < t.jsaFull ? ` <span class="muted small">(av ${kr(t.jsaFull)})</span>` : ''), 'pos')}
      ${row('Skattereduktion för förvärvsinkomst', t => minus(t.eic), 'pos')}
      ${row('Ränteavdrag (skattereduktion)', t => minus(t.interest), 'pos')}
      ${row('Begravningsavgift', t => kr(t.begravning))}
      ${h.kyrka ? row('Kyrkoavgift', t => kr(t.kyrka)) : ''}
      ${row('Public service-avgift', t => kr(t.publicService))}
      ${row('<b>Skatt totalt</b>', t => `<b>${kr(t.total)}</b>`)}
      ${row('Snittskatt', t => pct(t.avgRate))}
      ${row('Marginalskatt', (t, m) => pct(marginalRate(m.gross * 12, { ...hs.opt, age: m.age })))}
      ${row('<b>Netto per månad</b>', t => `<b>${kr(t.net / 12)}</b>`, 'pos')}
    </tbody></table></div>
    <p class="muted small">Beräknat enligt Skatteverkets tekniska beskrivning för skattetabellerna (SKV 433 ${P.sourceYear}). Gäller lön för personer som är under ${P.olderAge} år vid årets början, och för äldre med förhöjt grundavdrag och seniorers jobbskatteavdrag. Ränteavdraget kommer från lånen under <a href="#/lan">Lån & drift</a> och delas lika mellan de som har lön${hs.interestUnused > 0 ? `. <b class="neg">${kr(hs.interestUnused)} av ränteavdraget ryms inte i skatten</b>` : ''}. Skatten som dras varje månad (tabellskatt) kan skilja några hundralappar från den slutliga skatten.</p>
  </section>` : ''}

  <div class="grid2">
  <section class="card" data-mod="bidrag">
    <h2>Bidrag och andra inkomster</h2>
    <div class="kv">
      <div><span>Barnbidrag (${hs.kids} barn × ${kr(P.childBenefit)})</span><b>${kr(hs.kids * P.childBenefit)}</b></div>
      <div><span>Flerbarnstillägg</span><b>${kr(largeFamilySupplement(hs.kids))}</b></div>
    </div>
    <div class="form-grid">
      <label>Antal barn med barnbidrag<input inputmode="numeric" value="${h.childrenOverride ?? ''}" placeholder="${h.members.filter(m => (m.age ?? 30) < 16).length}" data-change="hset" data-key="childrenOverride" data-auto="1"><span class="hint">Tomt = barn under 16 år i listan</span></label>
      <label>Bostadsbidrag (kr/mån)<input inputmode="decimal" value="${h.housingBenefit || ''}" placeholder="0" data-change="hset" data-key="housingBenefit"><span class="hint">Beviljat belopp. Högst 4 200–6 200 kr för barnfamiljer, 1 300 kr för unga 18–28 år.</span></label>
      <label>Andra inkomster efter skatt (kr/mån)<input inputmode="decimal" value="${h.otherIncome || ''}" placeholder="0" data-change="hset" data-key="otherIncome"></label>
    </div>
    <p class="muted small">Barnbidrag ${kr(P.childBenefit)} per barn och månad. Flerbarnstillägg: 2 barn 150 kr, 3 barn 730 kr, 4 barn 1 740 kr, 5 barn 2 990 kr och därefter 1 250 kr till per barn. Källa: <a href="https://www.forsakringskassan.se/privatperson/familj-och-barn/barnbidrag-och-flerbarnstillagg/barnbidrag-och-flerbarnstillagg-sa-funkar-det" target="_blank" rel="noopener">Försäkringskassan</a>.</p>
  </section>

  <section class="card" data-mod="csn">
    <h2>CSN-lån</h2>
    <form class="form-grid" data-submit="saveCsn">
      <label class="span2">Namn<input name="name" required placeholder="t.ex. Studielån Alex" value="${esc(ec?.name || '')}"></label>
      <label>Skuld (kr)<input name="debt" inputmode="decimal" value="${ec?.debt ?? ''}"></label>
      <label>År kvar<input name="years" inputmode="numeric" value="${ec?.years ?? ''}"></label>
      <label>Årsbelopp enligt årsbesked (kr)<input name="annual" inputmode="decimal" value="${ec?.annual || ''}" placeholder="uppskattas om tomt"></label>
      <div class="actions span-all"><button class="btn primary">${ec ? 'Spara' : 'Lägg till'}</button>${ec ? '<button type="button" class="btn ghost" data-act="cancelCsn">Avbryt</button>' : ''}</div>
    </form>
    ${h.csn.length ? `<table class="tbl"><tbody>${h.csn.map(c => { const a = c.annual > 0 ? c.annual : csnEstimate(c.debt, P.csnRate, c.years, P.pbb, P.csnMinShare); return `<tr><td>${esc(c.name)}<div class="muted small">${c.annual > 0 ? 'enligt årsbesked' : `uppskattat, ${pct(P.csnRate)} ränta, ${c.years} år`}</div></td><td class="num">${kr(a / 12)}/mån</td>
      <td class="nowrap right"><button class="btn icon" data-act="editCsn" data-id="${c.id}" title="Ändra">✎</button><button class="btn icon" data-act="delCsn" data-id="${c.id}" title="Ta bort">✕</button></td></tr>`; }).join('')}</tbody></table>` : ''}
    <p class="muted small">Räntan är ${pct(P.csnRate)} ${s.year}. Minsta årsbelopp är ${kr(P.pbb * P.csnMinShare)}. CSN räknar årsbeloppet med en egen annuitetsformel som tar hänsyn till ett uppräkningstal på cirka 2 %, så uppskattningen här kan avvika. Ange beloppet från årsbeskedet för exakt värde. Räntan på CSN-lån ger inget ränteavdrag.</p>
  </section>
  </div>

  ${kv ? `<section class="card" data-mod="kv">
    <h2>Levnadskostnader enligt Konsumentverket ${KV.year}</h2>
    <div class="grid2">
      <div><table class="tbl"><thead><tr><th>Person</th><th class="num">Mat</th>${kv.rows.some(r => r.lunch) ? '<th class="num">Luncher ute</th>' : ''}<th class="num">Övrigt</th><th class="num">Summa</th></tr></thead><tbody>
        ${h.members.map((m, i) => `<tr><td>${esc(m.name)} <span class="muted small">${kv.rows[i].label}</span></td><td class="num">${kr(kv.rows[i].food)}</td>${kv.rows.some(r => r.lunch) ? `<td class="num">${kr(kv.rows[i].lunch)}</td>` : ''}<td class="num">${kr(kv.rows[i].other)}</td><td class="num">${kr(kv.rows[i].total)}</td></tr>`).join('')}
        </tbody><tfoot><tr><td>Individuella kostnader</td><td></td>${kv.rows.some(r => r.lunch) ? '<td></td>' : ''}<td></td><td class="num"><b>${kr(kv.individual)}</b></td></tr></tfoot></table></div>
      <div><table class="tbl"><thead><tr><th>Gemensamt (${Math.min(7, h.members.length)} pers.)</th><th class="num">kr/mån</th></tr></thead><tbody>
        ${kv.common.map(c => `<tr><td>${c.name}</td><td class="num">${kr(c.amount)}</td></tr>`).join('')}
        </tbody><tfoot><tr><td>Hushållsgemensamma kostnader</td><td class="num"><b>${kr(kv.commonTotal)}</b></td></tr></tfoot></table></div>
    </div>
    <div class="kv"><div class="total"><span>Totalt per månad</span><b>${kr(kv.total)}</b></div></div>
    <p class="muted small">Maten räknas efter antal luncher ute per vecka, mellan Konsumentverkets nivåer för allt hemma och lunch ute alla vardagar. Vad luncherna ute kostar ingår inte hos Konsumentverket och visas som egen kolumn om du har angett ett pris (${(52 / 12).toFixed(2).replace('.', ',')} veckor per månad). Övrigt individuellt omfattar kläder och skor, fritid och lek, mobiltelefon, personlig hygien, barn- och ungdomsförsäkring och barnutrustning. Beräkningen täcker ungefär 40 % av ett hushålls kostnader: boende, transport, tandvård och medicin ingår inte. Hushållsel och hemförsäkring är också borttagna, eftersom de varierar mycket med boende och elområde. Lägg in dem som driftskostnader under <a href="#/lan">Lån & drift</a>. ${kv.extraPersons ? 'Tabellen för gemensamma kostnader går bara upp till 7 personer. ' : ''}Källa: <a href="${KV.source}" target="_blank" rel="noopener">Konsumentverket</a>, publicerad 17 november 2026.</p>
    <div class="actions"><button class="btn ghost" data-act="kvBudget" title="Sätter budget för Mat & hushåll till Konsumentverkets mat och förbrukningsvaror">Använd Konsumentverkets matkostnad som budget för Mat & hushåll</button></div>
  </section>` : ''}`;

  const save = async () => { await saveHousehold(h); hushall(); };
  handlers = {
    saveMember: async f => {
      const d = formData(f);
      const m = { id: em?.id ?? Date.now().toString(36), name: d.name.trim(), age: Math.max(0, Math.round(n(d.age))), gross: n(d.gross), lunchDays: Math.round(n(d.lunchDays)), lunchPrice: n(d.lunchPrice) };
      if (em) h.members = h.members.map(x => x.id === em.id ? m : x); else h.members.push(m);
      editingMember = null; toast('Sparat'); save();
    },
    editMember: e => { editingMember = e.dataset.id; hushall(); },
    cancelMember: () => { editingMember = null; hushall(); },
    delMember: e => { if (!confirm('Ta bort personen?')) return; h.members = h.members.filter(m => m.id !== e.dataset.id); save(); },
    hset: e => { h[e.dataset.key] = e.dataset.auto && e.value.trim() === '' ? null : n(e.value); toast('Sparat'); save(); },
    saveCsn: f => {
      const d = formData(f);
      const c = { id: ec?.id ?? Date.now().toString(36), name: d.name.trim(), debt: n(d.debt), years: Math.max(1, Math.round(n(d.years) || 25)), annual: n(d.annual) };
      if (ec) h.csn = h.csn.map(x => x.id === ec.id ? c : x); else h.csn.push(c);
      editingCsn = null; toast('Sparat'); save();
    },
    editCsn: e => { editingCsn = e.dataset.id; hushall(); },
    cancelCsn: () => { editingCsn = null; hushall(); },
    delCsn: e => { if (!confirm('Ta bort lånet?')) return; h.csn = h.csn.filter(c => c.id !== e.dataset.id); save(); },
    kvBudget: async () => {
      const cats = await categories();
      const c = cats.find(x => x.name === 'Mat & hushåll');
      if (!c) return toast('Kategorin Mat & hushåll finns inte');
      const food = kv.rows.reduce((a, r) => a + r.food, 0) + (kv.common.find(x => x.name === 'Förbrukningsvaror')?.amount || 0);
      c.budget = Math.round(food); await db.put('categories', c); toast(`Budget för Mat & hushåll: ${kr(food)}`);
    },
  };
}

// ---------- Lån och driftskostnader ----------
let selectedLoan = null, editingLoan = null, editingCost = null, saleInput = null;
async function lan() {
  const s = await settings();
  const [loans, costs] = await Promise.all([db.all('loans'), db.all('costs')]);
  const h = await household();
  const hs = householdSummary(h, s, loans);
  const nb = hs.borrowers;
  const lm = loans.map(l => loanMonth(l));
  const sumInt = lm.reduce((a, x) => a + x.interest, 0), sumAm = lm.reduce((a, x) => a + x.amort, 0);
  const dedFor = delta => interestDeduction(loans.reduce((a, l) => a + (l.deductible !== false ? loanMonth(l, delta).interest : 0), 0) * 12 / nb, s) * nb / 12;
  const ded = dedFor(0);
  const drift = costs.reduce((a, c) => a + perMonth(c), 0);
  const debt = loans.reduce((a, l) => a + l.amount, 0);
  const el = editingLoan ? loans.find(l => l.id === editingLoan) : null;
  const ec = editingCost ? costs.find(c => c.id === editingCost) : null;
  if (!loans.find(l => l.id === selectedLoan)) selectedLoan = loans[0]?.id || null;
  const sel = loans.find(l => l.id === selectedLoan);
  const sched = sel ? loanSchedule(sel) : [];
  const freqName = { man: 'per månad', kvartal: 'per kvartal', ar: 'per år' };
  const typeName = { rak: 'Rak amortering', annuitet: 'Annuitet', ingen: 'Ingen amortering' };
  const sens = [0, 1, 2, 3].map(d => { const i = loans.reduce((a, l) => a + loanMonth(l, d).interest, 0); const am = loans.reduce((a, l) => a + loanMonth(l, d).amort, 0); return { d, net: i - dedFor(d) + am + drift }; });
  const ltype = el?.type || 'rak';

  view.innerHTML = `
  <h1>Lån och driftskostnader</h1>
  <div class="stats">
    ${stat('Total skuld', kr(debt))}
    ${stat('Ränta / mån', kr(sumInt), '', 'Efter ränteavdrag ' + kr(sumInt - ded))}
    ${stat('Amortering / mån', kr(sumAm))}
    ${stat('Boendekostnad / mån', kr(sumInt - ded + sumAm + drift), '', 'Ränta efter avdrag + amortering + drift')}
  </div>
  <div class="grid2">
  <section class="card">
    <h2>${el ? 'Ändra lån' : 'Lägg till lån'}</h2>
    <form class="form-grid" data-submit="saveLoan">
      <label class="span2">Namn<input name="name" required placeholder="t.ex. Bolån del 1" value="${esc(el?.name || '')}"></label>
      <label>Lånebelopp (kr)<input name="amount" inputmode="decimal" required value="${el?.amount ?? ''}"></label>
      <label>Ränta (% per år)<input name="rate" inputmode="decimal" required value="${el?.rate ?? ''}" placeholder="t.ex. 3,2"></label>
      <label>Amorteringstyp<select name="type" data-change="loanType"><option value="rak" ${ltype === 'rak' ? 'selected' : ''}>Rak amortering</option><option value="annuitet" ${ltype === 'annuitet' ? 'selected' : ''}>Annuitet</option><option value="ingen" ${ltype === 'ingen' ? 'selected' : ''}>Ingen amortering</option></select></label>
      <label id="fAmort" ${ltype !== 'rak' ? 'hidden' : ''}>Amortering (kr/mån)<input name="amort" inputmode="decimal" value="${el?.amort ?? ''}"></label>
      <label id="fYears" ${ltype !== 'annuitet' ? 'hidden' : ''}>Löptid (år)<input name="years" inputmode="decimal" value="${el?.years ?? ''}"></label>
      <label class="check span-all"><input type="checkbox" name="deductible" ${el?.deductible === false ? '' : 'checked'}> Ger ränteavdrag (bolån och andra lån med säkerhet; blancolån ger inget avdrag från 2026)</label>
      <div class="actions span-all"><button class="btn primary">${el ? 'Spara' : 'Lägg till'}</button>${el ? '<button type="button" class="btn ghost" data-act="cancelLoan">Avbryt</button>' : ''}</div>
    </form>
  </section>
  <section class="card" data-mod="l-kansl">
    <h2>Räntekänslighet</h2>
    <p class="muted small">Total månadskostnad (lån efter avdrag + drift) om alla räntor stiger.</p>
    ${loans.length ? `<table class="tbl"><tbody>${sens.map(x => `<tr><td>${x.d === 0 ? 'Dagens räntor' : `+${x.d} procentenhet${x.d > 1 ? 'er' : ''}`}</td><td class="num"><b>${kr(x.net)}</b></td><td class="num muted">${x.d ? '+' + kr(x.net - sens[0].net) : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Lägg till ett lån först.</p>'}
  </section>
  </div>
  ${loans.length ? `<section class="card">
    <h2>Lån</h2>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Namn</th><th class="num">Belopp</th><th class="num">Ränta</th><th>Typ</th><th class="num">Ränta/mån</th><th class="num">Amort./mån</th><th class="num">Summa/mån</th><th></th></tr></thead><tbody>
    ${loans.map((l, i) => `<tr class="${l.id === selectedLoan ? 'sel' : ''}"><td><a href="javascript:void 0" data-act="selLoan" data-id="${l.id}">${esc(l.name)}</a>${l.deductible === false ? ' <span class="tag">ej avdrag</span>' : ''}</td><td class="num">${kr(l.amount)}</td><td class="num">${pct(l.rate)}</td><td>${typeName[l.type]}${l.type === 'annuitet' ? ` (${l.years} år)` : ''}</td>
      <td class="num">${kr(lm[i].interest)}</td><td class="num">${kr(lm[i].amort)}</td><td class="num"><b>${kr(lm[i].total)}</b></td>
      <td class="nowrap right"><button class="btn icon" data-act="editLoan" data-id="${l.id}" title="Ändra">✎</button><button class="btn icon" data-act="delLoan" data-id="${l.id}" title="Ta bort">✕</button></td></tr>`).join('')}
    </tbody><tfoot><tr><td>Summa</td><td class="num">${kr(debt)}</td><td class="num">${debt ? pct(loans.reduce((a, l) => a + l.rate * l.amount, 0) / debt) : ''}</td><td class="muted small">snittränta</td><td class="num">${kr(sumInt)}</td><td class="num">${kr(sumAm)}</td><td class="num"><b>${kr(sumInt + sumAm)}</b></td><td></td></tr>
    <tr><td colspan="4">Ränteavdrag (${s.deductionLow} % upp till ${kr(s.deductionLimit)}/år, ${s.deductionHigh} % därutöver)</td><td class="num pos">−${kr(ded)}</td><td></td><td class="num"><b>${kr(sumInt + sumAm - ded)}</b></td><td></td></tr></tfoot></table></div>
    <p class="muted small">Avdraget räknas med räntorna delade lika på ${nb} ${nb > 1 ? 'personer' : 'person'} med inkomst (från <a href="#/hushall">Hushåll</a>), med ${kr(s.deductionLimit)} per person till ${s.deductionLow} %. Bara lån med säkerhet ger avdrag från 2026, och avdraget kan inte bli större än skatten.${hs.interestUnused > 0 ? ` <b class="neg">${kr(hs.interestUnused)} per år av avdraget ryms inte i skatten.</b>` : ''}</p>
  </section>
  <section class="card" data-mod="l-plan">
    <h2>Amorteringsplan: ${esc(sel.name)}</h2>
    ${lineChart({ labels: ['start', ...sched.map(r => 'år ' + r.year)], series: [{ name: 'Kvarvarande skuld', values: [sel.amount, ...sched.map(r => r.close)], cls: 's-base' }], height: 200 })}
    <details><summary>Visa tabell år för år (${sched.length} år)</summary>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>År</th><th class="num">Skuld vid årets början</th><th class="num">Ränta</th><th class="num">Amortering</th><th class="num">Skuld vid årets slut</th></tr></thead><tbody>
    ${sched.map(r => `<tr><td>${r.year}</td><td class="num">${kr(r.open)}</td><td class="num">${kr(r.interest)}</td><td class="num">${kr(r.amort)}</td><td class="num">${kr(r.close)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Summa</td><td></td><td class="num">${kr(sched.reduce((a, r) => a + r.interest, 0))}</td><td class="num">${kr(sched.reduce((a, r) => a + r.amort, 0))}</td><td></td></tr></tfoot></table></div></details>
    <div class="kv"><div><span>Total ränta under perioden</span><b>${kr(sched.reduce((a, r) => a + r.interest, 0))}</b></div><div><span>Skuldfri efter</span><b>${sched.at(-1)?.close > 0.5 ? 'mer än ' + sched.length + ' år' : sched.length + ' år'}</b></div></div>
    <p class="muted small">Planen förutsätter oförändrad ränta.${sched.at(-1)?.close > 0.5 ? ` Visar ${sched.length} år; skulden är inte betald då.` : ''}</p>
  </section>` : ''}
  ${mortgageCard(s, loans, costs, hs)}
  ${saleCard()}
  <section class="card">
    <h2>Driftskostnader</h2>
    <form class="form-grid" data-submit="saveCost">
      <label class="span2">Post<input name="name" required placeholder="t.ex. El, avgift, försäkring" value="${esc(ec?.name || '')}"></label>
      <label>Belopp (kr)<input name="amount" inputmode="decimal" required value="${ec?.amount ?? ''}"></label>
      <label>Period<select name="freq">${Object.entries(freqName).map(([k, v]) => `<option value="${k}" ${ec?.freq === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <div class="actions span-all"><button class="btn primary">${ec ? 'Spara' : 'Lägg till'}</button>${ec ? '<button type="button" class="btn ghost" data-act="cancelCost">Avbryt</button>' : ''}</div>
    </form>
    ${costs.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Post</th><th class="num">Belopp</th><th>Period</th><th class="num">Per månad</th><th class="num">Per år</th><th></th></tr></thead><tbody>
    ${costs.map(c => `<tr><td>${esc(c.name)}</td><td class="num">${kr(c.amount)}</td><td>${freqName[c.freq]}</td><td class="num">${kr(perMonth(c))}</td><td class="num">${kr(perMonth(c) * 12)}</td>
      <td class="nowrap right"><button class="btn icon" data-act="editCost" data-id="${c.id}" title="Ändra">✎</button><button class="btn icon" data-act="delCost" data-id="${c.id}" title="Ta bort">✕</button></td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="3">Summa</td><td class="num"><b>${kr(drift)}</b></td><td class="num"><b>${kr(drift * 12)}</b></td><td></td></tr></tfoot></table></div>` : ''}
  </section>`;

  handlers = {
    loanType: e => { $('#fAmort').hidden = e.value !== 'rak'; $('#fYears').hidden = e.value !== 'annuitet'; },
    saveLoan: async f => {
      const d = formData(f);
      const loan = { id: el?.id, name: d.name.trim(), amount: n(d.amount), rate: n(d.rate), type: d.type, amort: n(d.amort), years: n(d.years), deductible: !!d.deductible };
      if (loan.type === 'annuitet' && !(loan.years > 0)) return toast('Ange löptid i år för annuitetslån');
      await db.put('loans', loan); selectedLoan = loan.id; editingLoan = null; toast('Sparat'); lan();
    },
    selLoan: e => { selectedLoan = e.dataset.id; lan(); },
    editLoan: e => { editingLoan = e.dataset.id; lan(); },
    cancelLoan: () => { editingLoan = null; lan(); },
    delLoan: async e => { if (!confirm('Ta bort lånet?')) return; await db.del('loans', e.dataset.id); lan(); },
    saveCost: async f => { const d = formData(f); await db.put('costs', { id: ec?.id, name: d.name.trim(), amount: n(d.amount), freq: d.freq }); editingCost = null; toast('Sparat'); lan(); },
    editCost: e => { editingCost = e.dataset.id; lan(); },
    cancelCost: () => { editingCost = null; lan(); },
    delCost: async e => { if (!confirm('Ta bort posten?')) return; await db.del('costs', e.dataset.id); lan(); },
    setNum: async e => { await setSetting(e.dataset.key, n(e.value)); lan(); },
    setCheck: async e => { await setSetting(e.dataset.key, e.checked ? 1 : 0); lan(); },
    sale: f => { saleInput = Object.fromEntries(Object.entries(formData(f)).map(([k, v]) => [k, n(v)])); if (!f.share.value) saleInput.share = 100; lan(); },
    clearSale: () => { saleInput = null; lan(); },
  };
}

function mortgageCard(s, loans, costs, hs) {
  const date = today();
  const debt = loans.reduce((a, l) => a + l.amount, 0);
  const gross = hs.earners.reduce((a, m) => a + m.gross * 12, 0);
  const req = amortRequirement(debt, s.propertyValue, { date, grossIncome: gross });
  const actualAm = loans.reduce((a, l) => a + loanMonth(l).amort, 0);
  const drift = costs.reduce((a, c) => a + perMonth(c), 0);
  const nb = hs.borrowers;
  const dedFn = yearInterest => interestDeduction(yearInterest / nb, s) * nb;
  const k = kalp({ netIncome: hs.income, living: hs.kv?.total || 0, housing: drift, otherFixed: hs.csn,
    loans: loans.map(l => ({ amount: l.amount, deductible: l.deductible, amortMonth: loanMonth(l).amort })), rate: s.kalkylranta, deductionFn: dedFn, withDeduction: !!s.kalpDeduction });
  const r = req.rules;
  return `<section class="card" data-mod="l-kalp">
    <h2>Bolåneregler och kvar att leva på (KALP)</h2>
    <div class="form-grid">
      <label>Bostadens marknadsvärde (kr)<input inputmode="decimal" value="${s.propertyValue || ''}" placeholder="vid köp eller senaste värdering" data-change="setNum" data-key="propertyValue"></label>
      <label>Kalkylränta (%)<input inputmode="decimal" value="${s.kalkylranta}" data-change="setNum" data-key="kalkylranta"><span class="hint">Antagande. Bankerna har historiskt legat på 6–8 %.</span></label>
      <label class="check"><input type="checkbox" ${s.kalpDeduction ? 'checked' : ''} data-change="setCheck" data-key="kalpDeduction"> Räkna med ränteavdrag i KALP</label>
    </div>
    ${s.propertyValue > 0 && debt > 0 ? `<div class="kv">
      <div><span>Belåningsgrad</span><b class="${req.overCap ? 'neg' : ''}">${pct(req.ltv)}</b></div>
      <div><span>Bolånetak (${r.maxLtv} %)</span><b>${kr(req.maxLoan)}${req.overCap ? ' <span class="neg">överskrids</span>' : ''}</b></div>
      <div><span>Amorteringskrav</span><b>${req.totalPct} % per år = ${kr(req.perMonth)}/mån</b></div>
      <div><span>Din amortering</span><b class="${actualAm + 0.5 < req.perMonth ? 'neg' : 'pos'}">${kr(actualAm)}/mån${actualAm + 0.5 < req.perMonth ? ' (under kravet)' : ''}</b></div>
    </div>
    <p class="muted small">Regler från ${r.from}: ${esc(r.note)}. Över 70 % belåning krävs 2 % amortering per år och över 50 % krävs 1 %. Kravet räknas på lånet när det var som högst efter senaste värderingen (här används nuvarande skuld). Omvärdering får göras tidigast ${r.revalueYears || '–'} år efter köpet eller den senaste omvärderingen. Lån som tagits före 1 april 2026 behåller sina villkor tills banken ändrar dem. Banken får kräva mer än lagen.</p>`
    : '<p class="empty">Ange bostadens värde och lägg till lån för att se belåningsgrad och amorteringskrav.</p>'}
    ${hs.earners.length && loans.length ? `<h2 style="margin-top:1rem">KALP med ${pct(s.kalkylranta)} kalkylränta</h2>
    <div class="kv">
      <div><span>Inkomster efter skatt${modOn('bidrag') ? ' + bidrag' : ''}</span><b>${kr(hs.income)}</b></div>
      ${hs.kv ? `<div><span>Levnadskostnader (Konsumentverket ${KV.year})</span><b>−${kr(hs.kv.total)}</b></div>` : ''}
      <div><span>Drift och avgift</span><b>−${kr(drift)}</b></div>
      ${hs.csn ? `<div><span>CSN</span><b>−${kr(hs.csn)}</b></div>` : ''}
      <div><span>Ränta till kalkylräntan${s.kalpDeduction ? ' efter avdrag' : ''}</span><b>−${kr(k.interest - k.deduction)}</b></div>
      <div><span>Amortering</span><b>−${kr(k.amort)}</b></div>
      <div class="total"><span>Kvar att leva på</span><b class="${k.left < 0 ? 'neg' : 'pos'}">${kr(k.left)}</b></div>
    </div>
    ${hs.kv ? '' : '<p class="small neg">Levnadskostnaderna (Konsumentverket) är avslagna, så KALP drar inte av några levnadskostnader. Slå på dem under Inställningar → Moduler för en rättvisande KALP.</p>'}
    <p class="muted small">Konsumentverkets kostnader täcker ungefär 40 % av ett hushålls kostnader och tar inte med boende, transport, tandvård eller medicin. Hushållsel och hemförsäkring är borttagna ur Konsumentverkets schablon och räknas i stället med bland driftskostnaderna. Bankerna använder egna schabloner, så deras KALP kan bli en annan.</p>`
    : '<p class="muted small">KALP visas när det finns minst ett lån och personer med lön under <a href="#/hushall">Hushåll</a>.</p>'}
  </section>`;
}

function saleCard() {
  const v = saleInput || {};
  const f = (key, label, ph = '') => `<label>${label}<input name="${key}" inputmode="decimal" value="${v[key] ?? ''}" placeholder="${ph}"></label>`;
  const r = saleInput ? homeSale({ price: v.price, salesCost: v.salesCost, purchase: v.purchase, purchaseCost: v.purchaseCost, improvements: v.improvements, share: v.share || 100, deferral: v.deferral }) : null;
  return `<section class="card" data-mod="l-sale">
    <h2>Försäljning av bostad: vinst och skatt</h2>
    <form class="form-grid" data-submit="sale">
      ${f('price', 'Försäljningspris (kr)')}${f('salesCost', 'Försäljningskostnader (kr)', 'mäklare, styling')}
      ${f('purchase', 'Inköpspris (kr)')}${f('purchaseCost', 'Inköpskostnader (kr)', 'lagfart, pantbrev')}
      ${f('improvements', 'Förbättringsutgifter (kr)')}${f('share', 'Din ägarandel (%)', '100')}
      ${f('deferral', 'Begärt uppskov (kr)', '0')}
      <div class="actions span-all"><button class="btn primary">Räkna</button>${saleInput ? '<button type="button" class="btn ghost" data-act="clearSale">Rensa</button>' : ''}</div>
    </form>
    ${r ? (r.loss ? `<div class="kv"><div><span>Förlust (din andel)</span><b class="neg">${kr(-r.gain)}</b></div><div><span>Avdragsgill del (50 %)</span><b>${kr(r.deductibleLoss)}</b></div><div class="total"><span>Värde av avdraget (30 %)</span><b class="pos">${kr(r.taxValue)}</b></div></div>`
      : `<div class="kv"><div><span>Vinst (din andel)</span><b>${kr(r.gain)}</b></div>
        <div><span>Högsta möjliga uppskov</span><b>${kr(r.maxDeferral)}</b></div>
        <div><span>Uppskov</span><b>${kr(r.deferral)}${r.deferralTooSmall ? ' <span class="neg">under 50 000 kr, inte tillåtet</span>' : ''}</b></div>
        <div><span>Skattepliktig del (22/30)</span><b>${kr(r.taxable)}</b></div>
        <div class="total"><span>Skatt att betala</span><b class="neg">${kr(r.tax)}</b></div>
        ${r.deferral ? `<div><span>Uppskjuten skatt (22 %) som betalas när ersättningsbostaden säljs</span><b>${kr(r.deferredTax)}</b></div>` : ''}</div>`) : ''}
    <p class="muted small">Vinst på privatbostad beskattas med 22 %, och en förlust är avdragsgill till hälften. Uppskov kräver att du köper en ny bostad mellan 1 januari året före försäljningsåret och 31 december försäljningsåret, och flyttar in senast 2 maj året efter. Taket är ${kr(HOME_SALE.deferralCap)} gånger din ägarandel, och uppskovet måste vara minst ${kr(HOME_SALE.deferralMin)}. Hur stort uppskov du får beror också på vad den nya bostaden kostar, vilket inte räknas här. Källa: <a href="https://www.skatteverket.se/privat/fastigheterochbostad/forsaljningavbostad/uppskov" target="_blank" rel="noopener">Skatteverket</a>.</p>
  </section>`;
}

// ---------- Prognos ----------
let editingInv = null, showReal = false;
async function prognos() {
  const s = await settings();
  const inv = await db.all('investments');
  const ei = editingInv ? inv.find(p => p.id === editingInv) : null;
  const opt = { years: s.horizon, iskRateFor: s.iskRateFor, iskFreeFor: s.iskFreeFor, inflation: s.inflation };
  const sp = s.scenarioSpread;
  const base = inv.length ? simulate(inv, opt) : null;
  const lo = inv.length ? simulate(inv, { ...opt, returnDelta: -sp }) : null;
  const hi = inv.length ? simulate(inv, { ...opt, returnDelta: sp }) : null;
  const defl = (rows, i) => rows[i].value / Math.pow(1 + s.inflation / 100, rows[i].year);
  const pick = rows => rows.map((r, i) => showReal ? defl(rows, i) : r.value);
  const taxName = { isk: 'ISK / KF', ingen: 'Ingen löpande skatt', egen: 'Egen skattesats' };
  const last = base?.at(-1);
  const etax = ei?.tax || 'isk';

  view.innerHTML = `
  <h1>Prognos för kapitalplaceringar</h1>
  <section class="card">
    <h2>${ei ? 'Ändra placering' : 'Lägg till placering'}</h2>
    <form class="form-grid" data-submit="saveInv">
      <label class="span2">Namn<input name="name" required placeholder="t.ex. Indexfond på ISK" value="${esc(ei?.name || '')}"></label>
      <label>Startkapital (kr)<input name="start" inputmode="decimal" value="${ei?.start ?? ''}" placeholder="0"></label>
      <label>Månadssparande (kr)<input name="monthly" inputmode="decimal" value="${ei?.monthly ?? ''}" placeholder="0"></label>
      <label>Förväntad avkastning (% per år)<input name="ret" inputmode="decimal" required value="${ei?.ret ?? ''}" placeholder="t.ex. 6"></label>
      <label>Avgift (% per år)<input name="fee" inputmode="decimal" value="${ei?.fee ?? ''}" placeholder="t.ex. 0,2"></label>
      <label>Ökning av sparandet (% per år)<input name="growth" inputmode="decimal" value="${ei?.growth ?? ''}" placeholder="0"></label>
      <label>Beskattning<select name="tax" data-change="taxType">${Object.entries(taxName).map(([k, v]) => `<option value="${k}" ${etax === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label id="fTax" ${etax !== 'egen' ? 'hidden' : ''}>Skatt (% av kapitalet per år)<input name="taxPct" inputmode="decimal" value="${ei?.taxPct ?? ''}"></label>
      <div class="actions span-all"><button class="btn primary">${ei ? 'Spara' : 'Lägg till'}</button>${ei ? '<button type="button" class="btn ghost" data-act="cancelInv">Avbryt</button>' : ''}</div>
    </form>
    <p class="muted small">${s.iskRateAuto ? `ISK/KF beskattas enligt årets regler: ${yearsKnown().map(y => `${y} ${pct(paramsFor(y).iskRate)}`).join(', ')} av kapitalunderlaget. Senare år räknas med senast kända värde.` : `ISK/KF beskattas med ${pct(s.iskRate)} av kapitalunderlaget per år (eget värde).`} De första ${kr(s.iskFree)} (sammanlagt för alla ISK/KF) är skattefria. Ändra under <a href="#/installningar">Inställningar</a>.</p>
  </section>
  ${inv.length ? `
  <section class="card">
    <div class="head-row"><h2>Utveckling över ${s.horizon} år</h2>
      <div class="controls"><label class="inline-lbl">År <input class="inline num" style="width:4em" inputmode="numeric" value="${s.horizon}" data-change="horizon"></label>
      <label class="check"><input type="checkbox" ${showReal ? 'checked' : ''} data-change="real"> Dagens penningvärde (${pct(s.inflation)} inflation)</label></div></div>
    <div class="stats">
      ${stat('Slutvärde', kr(showReal ? last.real : last.value), 'pos', `Spann ${kr(pick(lo).at(-1))} – ${kr(pick(hi).at(-1))}`)}
      ${stat('Insatt totalt', kr(last.deposited))}
      ${stat('Avkastning', kr(last.value - last.deposited), '', 'Efter avgifter och skatt, nominellt')}
      ${stat('Avgifter + skatt', kr(last.fees + last.tax), 'neg', `Avgifter ${kr(last.fees)} · skatt ${kr(last.tax)}`)}
    </div>
    ${lineChart({ labels: base.map(r => r.year === 0 ? 'idag' : 'år ' + r.year), series: [{ name: `Avkastning −${sp} pe`, values: pick(lo), cls: 's-lo' }, { name: 'Förväntad', values: pick(base), cls: 's-base' }, { name: `Avkastning +${sp} pe`, values: pick(hi), cls: 's-hi' }], area: [{ name: 'Insatt', values: base.map(r => r.deposited), cls: 's-dep' }], height: 280 })}
    <p class="muted small">Som jämförelse räknar Pensionsmyndigheten med en real avkastning efter avgifter på ${pct(PM_SCENARIOS.lo)} (pessimistiskt), ${pct(PM_SCENARIOS.base)} (bas) och ${pct(PM_SCENARIOS.hi)} (optimistiskt). Med ${pct(INFLATION_TARGET)} inflation blir det ungefär ${pct(PM_SCENARIOS.lo + INFLATION_TARGET)}, ${pct(PM_SCENARIOS.base + INFLATION_TARGET)} och ${pct(PM_SCENARIOS.hi + INFLATION_TARGET)} nominellt. Spannet ±${sp} procentenheter ändras under Inställningar.</p>
    <p class="muted small">Om du tar ut 4 % per år av slutvärdet blir det ungefär ${kr((showReal ? last.real : last.value) * 0.04 / 12)} i månaden före skatt. Det är en tumregel, ingen garanti.</p>
  </section>
  <section class="card">
    <h2>Placeringar</h2>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Namn</th><th class="num">Start</th><th class="num">Per mån</th><th class="num">Avkastning</th><th class="num">Avgift</th><th>Skatt</th><th class="num">Om ${s.horizon} år</th><th></th></tr></thead><tbody>
    ${inv.map((p, i) => `<tr><td>${esc(p.name)}</td><td class="num">${kr(p.start)}</td><td class="num">${kr(p.monthly)}${p.growth ? `<div class="muted small">+${pct(p.growth)}/år</div>` : ''}</td><td class="num">${pct(p.ret)}</td><td class="num">${pct(p.fee)}</td><td>${taxName[p.tax]}${p.tax === 'egen' ? ' ' + pct(p.taxPct) : ''}</td><td class="num"><b>${kr(last.by[i])}</b></td>
      <td class="nowrap right"><button class="btn icon" data-act="editInv" data-id="${p.id}" title="Ändra">✎</button><button class="btn icon" data-act="delInv" data-id="${p.id}" title="Ta bort">✕</button></td></tr>`).join('')}
    </tbody></table></div>
  </section>
  <section class="card" data-mod="p-ar">
    <h2>År för år</h2>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>År</th><th class="num">Insatt</th><th class="num">Värde</th><th class="num">Dagens penningvärde</th><th class="num">Avkastning hittills</th><th class="num">Skatt hittills</th></tr></thead><tbody>
    ${base.map(r => `<tr><td>${r.year === 0 ? 'Idag' : r.year}</td><td class="num">${kr(r.deposited)}</td><td class="num"><b>${kr(r.value)}</b></td><td class="num">${kr(r.real)}</td><td class="num">${kr(r.value - r.deposited)}</td><td class="num">${kr(r.tax)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="actions"><button class="btn ghost" data-act="csv">Exportera tabellen som CSV</button></div>
  </section>` : '<section class="card"><p class="empty">Lägg till en placering för att se en prognos.</p></section>'}`;

  handlers = {
    taxType: e => { $('#fTax').hidden = e.value !== 'egen'; },
    saveInv: async f => { const d = formData(f); await db.put('investments', { id: ei?.id, name: d.name.trim(), start: n(d.start), monthly: n(d.monthly), ret: n(d.ret), fee: n(d.fee), growth: n(d.growth), tax: d.tax, taxPct: n(d.taxPct) }); editingInv = null; toast('Sparat'); prognos(); },
    editInv: e => { editingInv = e.dataset.id; prognos(); },
    cancelInv: () => { editingInv = null; prognos(); },
    delInv: async e => { if (!confirm('Ta bort placeringen?')) return; await db.del('investments', e.dataset.id); prognos(); },
    horizon: async e => { const v = Math.max(1, Math.min(60, Math.round(n(e.value)))); await setSetting('horizon', v); prognos(); },
    real: e => { showReal = e.checked; prognos(); },
    csv: () => {
      const head = ['År', 'Insatt', 'Värde', 'Dagens penningvärde', 'Skatt hittills', 'Avgifter hittills', ...inv.map(p => p.name)];
      const rows = base.map(r => [r.year, r.deposited, r.value, r.real, r.tax, r.fees, ...r.by].map((v, i) => i === 0 ? v : Math.round(v)));
      download('prognos.csv', '\ufeff' + [head, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n'), 'text/csv');
    },
  };
}

// ---------- Inställningar ----------
async function installningar() {
  const s = await settings();
  const cats = await categories();
  const tr = await db.all('transactions');
  const used = new Set(tr.map(t => t.categoryId));
  let persisted = null;
  try { persisted = await navigator.storage?.persisted?.(); } catch { }
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const field = (key, label, hint = '', auto = false) => `<label>${label}<input inputmode="decimal" value="${auto && s[key + 'Auto'] ? '' : s[key]}" ${auto ? `placeholder="${s.P[key]}"` : ''} data-change="setting" data-key="${key}" ${auto ? 'data-auto="1"' : ''}>${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
  const paramTable = () => { const ys = yearsKnown(); const row = (label, fn) => `<tr><td>${label}</td>${ys.map(y => `<td class="num">${fn(paramsFor(y))}</td>`).join('')}</tr>`;
    return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Regelvärde</th>${ys.map(y => `<th class="num">${y}</th>`).join('')}</tr></thead><tbody>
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
    </tbody></table></div>`; };

  view.innerHTML = `
  <h1>Inställningar</h1>
  <section class="card">
    <h2>Beräkningsår och regelvärden</h2>
    <div class="form-grid">
      <label>Beräkningsår<select data-change="taxYear"><option value="0" ${!s.taxYear ? 'selected' : ''}>Aktuellt år (${curYear()})</option>${yearsKnown().map(y => `<option value="${y}" ${s.taxYear === y ? 'selected' : ''}>${y}</option>`).join('')}</select><span class="hint">Styr skatt, bidrag och avdrag. Prognosen använder varje års ISK-skatt.</span></label>
    </div>
    ${s.P.extrapolated ? `<p class="small neg">Regelvärden för ${s.year} finns inte inlagda. Värdena för ${s.P.sourceYear} används.</p>` : ''}
    ${paramTable()}
    <p class="muted small">Värdena är kontrollerade mot Skatteverket, SCB, Försäkringskassan, CSN och lagtext ${VERIFIED}. Källor finns i <code>js/params.js</code>.${s.P.olderRulesVerified ? '' : ` Formlerna för förhöjt grundavdrag och seniorers jobbskatteavdrag ${s.P.sourceYear} är inte kontrollerade, så 2027 års formler används.`}</p>
  </section>
  <section class="card">
    <h2>Egna värden och antaganden</h2>
    <p class="muted small">Lämna ett fält tomt för att använda regelvärdet för beräkningsåret.</p>
    <div class="form-grid">
      ${field('iskRate', 'ISK/KF-skatt (% av kapitalunderlaget)', `Regelvärde ${s.year}: ${pct(s.P.iskRate)}`, true)}
      ${field('iskFree', 'Skattefritt belopp ISK/KF (kr)', `Regelvärde: ${kr(s.P.iskFree)} per person`, true)}
      ${field('deductionLimit', 'Gräns för högre ränteavdrag (kr/år och person)', `Regelvärde: ${kr(s.P.deductionLimit)}`, true)}
      ${field('deductionLow', 'Ränteavdrag upp till gränsen (%)', `Regelvärde: ${s.P.deductionLow} %`, true)}
      ${field('deductionHigh', 'Ränteavdrag över gränsen (%)', `Regelvärde: ${s.P.deductionHigh} %`, true)}
      ${field('inflation', 'Antagen inflation (% per år)', 'Riksbankens mål är 2 % (KPIF)')}
      ${field('kalkylranta', 'Kalkylränta för KALP (%)', 'Antagande, historiskt 6–8 % hos bankerna')}
      ${field('scenarioSpread', 'Spann i prognosen (± procentenheter)', 'Standard 2')}
    </div>
    <p class="muted small">Skattereglerna ändras. Kontrollera mot Skatteverket innan du fattar beslut.</p>
  </section>
  <section class="card">
    <h2>Moduler</h2>
    <p class="muted small">Välj vilka kort som visas. Du kan också dölja ett kort med knappen Dölj på kortet. Moduler märkta <span class="tag">räknas</span> påverkar beräkningarna: när de är avslagna räknas de inte med, så att inget dolt belopp påverkar resultatet.</p>
    <div class="mod-list">${[...new Set(MODULES.map(m => m.page))].map(pg => `<div><h3>${pg}</h3>${MODULES.filter(m => m.page === pg).map(m => `<label class="check"><input type="checkbox" data-change="mod" data-id="${m.id}" ${modOn(m.id) ? 'checked' : ''}> ${esc(m.name)}${m.calc ? ' <span class="tag">räknas</span>' : ''}</label>`).join('')}</div>`).join('')}</div>
  </section>
  <section class="card">
    <h2>Kategorier</h2>
    <form class="form-grid" data-submit="addCat">
      <label class="span2">Ny kategori<input name="name" required></label>
      <label>Typ<select name="type"><option value="ut">Utgift</option><option value="in">Inkomst</option></select></label>
      <div class="actions"><button class="btn primary">Lägg till</button></div>
    </form>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Namn</th><th>Typ</th><th></th></tr></thead><tbody>
    ${cats.map(c => `<tr><td><input class="inline" value="${esc(c.name)}" data-change="renameCat" data-id="${c.id}"></td><td>${c.type === 'in' ? 'Inkomst' : 'Utgift'}</td>
      <td class="right">${used.has(c.id) ? '<span class="muted small">används</span>' : `<button class="btn icon" data-act="delCat" data-id="${c.id}" title="Ta bort">✕</button>`}</td></tr>`).join('')}
    </tbody></table></div>
  </section>
  <section class="card">
    <h2>Data</h2>
    <p>All data sparas bara i den här webbläsaren på den här enheten (IndexedDB). Inget skickas till någon server. Ta säkerhetskopior om du vill flytta data eller inte riskera att förlora den.</p>
    <p class="muted small">Lagring: ${persisted ? 'beständig (webbläsaren rensar den inte automatiskt)' : 'inte markerad som beständig'}${est ? ` · ${(est.usage / 1024).toFixed(0)} kB använt` : ''}</p>
    <div class="actions wrap">
      <button class="btn primary" data-act="export">Ladda ner säkerhetskopia (JSON)</button>
      <label class="btn ghost file">Återställ från säkerhetskopia<input type="file" accept="application/json,.json" data-change="import" hidden></label>
      <button class="btn ghost" data-act="csv">Exportera transaktioner (CSV)</button>
      ${persisted ? '' : '<button class="btn ghost" data-act="persist">Be om beständig lagring</button>'}
      <button class="btn ghost" data-act="demo">Fyll med exempeldata</button>
      <button class="btn danger" data-act="wipe">Radera all data</button>
    </div>
  </section>`;

  handlers = {
    setting: async e => { await setSetting(e.dataset.key, e.dataset.auto && e.value.trim() === '' ? null : n(e.value)); toast('Sparat'); },
    taxYear: async e => { await setSetting('taxYear', +e.value); installningar(); },
    mod: e => setModule(e.dataset.id, e.checked),
    addCat: async f => { const d = formData(f); await db.put('categories', { name: d.name.trim(), type: d.type, budget: 0, order: cats.length }); installningar(); },
    renameCat: async e => { const c = cats.find(x => x.id === e.dataset.id); c.name = e.value.trim() || c.name; await db.put('categories', c); toast('Sparat'); },
    delCat: async e => { await db.del('categories', e.dataset.id); installningar(); },
    export: async () => download(`ekonomi-backup-${today()}.json`, JSON.stringify(await exportAll(), null, 1)),
    import: async e => {
      const file = e.files[0]; if (!file) return;
      try { const data = JSON.parse(await file.text()); if (!confirm('Ersätta all nuvarande data med säkerhetskopian?')) return; await importAll(data); toast('Återställt'); installningar(); }
      catch (err) { alert('Kunde inte läsa filen: ' + err.message); }
    },
    csv: async () => {
      const cn = id => cats.find(c => c.id === id)?.name || '';
      const rows = [...tr].sort((a, b) => a.date.localeCompare(b.date)).map(t => [t.date, t.type === 'in' ? 'Inkomst' : 'Utgift', cn(t.categoryId), String(t.type === 'in' ? t.amount : -t.amount).replace('.', ','), t.note || '']);
      download('transaktioner.csv', '\ufeff' + [['Datum', 'Typ', 'Kategori', 'Belopp', 'Beskrivning'], ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n'), 'text/csv');
    },
    persist: async () => { const ok = await navigator.storage?.persist?.(); toast(ok ? 'Lagringen är nu beständig' : 'Webbläsaren nekade. Installera appen och försök igen.'); installningar(); },
    demo: async () => { if (!confirm('Lägga till exempeldata? Befintlig data behålls.')) return; await seedDemo(); toast('Exempeldata tillagd'); location.hash = '#/'; },
    wipe: async () => { if (!confirm('Radera ALL data? Det går inte att ångra.')) return; for (const st of ['transactions', 'categories', 'loans', 'costs', 'investments', 'settings']) await db.clear(st); await ensureSeed(); toast('All data raderad'); installningar(); },
  };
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
(async () => {
  await ensureSeed();
  render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker kunde inte registreras', err));
  }
})();
