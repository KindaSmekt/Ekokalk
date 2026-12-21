// Rena beräkningsfunktioner (ingen DOM) så att de går att testa separat.
import { mortgageRulesAt, KV, HOME_SALE, largeFamilySupplement } from './params.js';

/** Ränteavdrag per år. Regler 2026: 30 % upp till 100 000 kr ränteunderskott, 21 % därutöver. */
export function interestDeduction(annualInterest, s = {}) {
  const lim = s.deductionLimit ?? 100000, lo = (s.deductionLow ?? 30) / 100, hi = (s.deductionHigh ?? 21) / 100;
  const a = Math.max(0, annualInterest);
  return Math.min(a, lim) * lo + Math.max(0, a - lim) * hi;
}

/** Månadsbetalning för annuitetslån. */
export function annuityPayment(principal, ratePct, years) {
  const i = ratePct / 100 / 12, k = Math.round(years * 12);
  if (k <= 0) return principal;
  if (i === 0) return principal / k;
  return principal * i / (1 - Math.pow(1 + i, -k));
}

/** Första månadens kostnad för ett lån. */
export function loanMonth(loan, rateDelta = 0) {
  const r = (loan.rate + rateDelta) / 100 / 12, b = loan.amount;
  const interest = b * r;
  let amort = 0;
  if (loan.type === 'rak') amort = Math.min(b, loan.amort || 0);
  else if (loan.type === 'annuitet') amort = Math.max(0, annuityPayment(b, loan.rate + rateDelta, loan.years || 1) - interest);
  return { interest, amort, total: interest + amort };
}

/** Amorteringsplan per år, tills skulden är betald eller maxYears. */
export function loanSchedule(loan, maxYears = 50) {
  const rows = []; let bal = loan.amount; const i = loan.rate / 100 / 12;
  const pay = loan.type === 'annuitet' ? annuityPayment(loan.amount, loan.rate, loan.years || 1) : 0;
  const yearsCap = loan.type === 'annuitet' ? Math.min(maxYears, Math.ceil(loan.years || 1)) : maxYears;
  for (let y = 1; y <= yearsCap && bal > 0.5; y++) {
    const open = bal; let int = 0, am = 0;
    for (let m = 0; m < 12 && bal > 0.5; m++) {
      const ii = bal * i; let a = 0;
      if (loan.type === 'rak') a = Math.min(bal, loan.amort || 0);
      else if (loan.type === 'annuitet') a = Math.min(bal, pay - ii);
      int += ii; am += a; bal -= a;
    }
    rows.push({ year: y, open, interest: int, amort: am, close: Math.max(0, bal) });
    if (loan.type === 'ingen' && y >= 10) break; // bara ränta: visa 10 år
    if (loan.type === 'rak' && !(loan.amort > 0) && y >= 10) break;
  }
  return rows;
}

/** Driftskostnad omräknad till per månad. */
export const perMonth = c => c.amount * ({ man: 1, kvartal: 1 / 3, ar: 1 / 12 }[c.freq] ?? 1);

/**
 * Prognos för kapitalplaceringar. Simuleras månadsvis.
 * ISK/KF: schablonskatt på kapitalunderlaget (värdet vid kvartalens början + årets insättningar, delat med 4),
 * med ett gemensamt skattefritt belopp för alla ISK-placeringar.
 */
export function simulate(placements, { years = 20, returnDelta = 0, iskRate = 1.164, iskRateFor = null, iskFree = 300000, iskFreeFor = null, inflation = 0 } = {}) {
  const st = placements.map(p => ({ p, value: p.start || 0, deposited: p.start || 0, monthly: p.monthly || 0, q: 0, dep: 0, tax: 0, fees: 0 }));
  const rows = [{ year: 0, value: sum(st, 'value'), deposited: sum(st, 'deposited'), tax: 0, fees: 0, real: sum(st, 'value'), by: st.map(s => s.value) }];
  for (let y = 1; y <= years; y++) {
    st.forEach(s => { s.q = 0; s.dep = 0; });
    for (let m = 0; m < 12; m++) {
      for (const s of st) {
        if (m % 3 === 0) s.q += s.value;
        const gross = Math.pow(1 + ((s.p.ret || 0) + returnDelta) / 100, 1 / 12);
        const feeF = Math.pow(1 - (s.p.fee || 0) / 100, 1 / 12);
        const grown = s.value * gross;
        s.fees += grown * (1 - feeF);
        s.value = grown * feeF + s.monthly;
        s.deposited += s.monthly; s.dep += s.monthly;
      }
    }
    // Skatt vid årets slut
    const isk = st.filter(s => s.p.tax === 'isk');
    const base = isk.reduce((a, s) => a + (s.q + s.dep) / 4, 0);
    const rate = iskRateFor ? iskRateFor(y) : iskRate, free = iskFreeFor ? iskFreeFor(y) : iskFree;
    const iskTax = Math.max(0, base - free) * rate / 100;
    for (const s of st) {
      let t = 0;
      if (s.p.tax === 'isk' && base > 0) t = iskTax * ((s.q + s.dep) / 4) / base;
      else if (s.p.tax === 'egen') t = (s.q + s.dep) / 4 * (s.p.taxPct || 0) / 100;
      t = Math.min(t, s.value); s.value -= t; s.tax += t;
      s.monthly *= 1 + (s.p.growth || 0) / 100; // årlig ökning av månadssparandet
    }
    const value = sum(st, 'value');
    rows.push({ year: y, value, deposited: sum(st, 'deposited'), tax: sum(st, 'tax'), fees: sum(st, 'fees'), real: value / Math.pow(1 + inflation / 100, y), by: st.map(s => s.value) });
  }
  return rows;
}
const sum = (arr, k) => arr.reduce((a, s) => a + s[k], 0);

// ---------- Bolåneregler, KALP, hushållskostnader, bostadsförsäljning, CSN ----------

/**
 * Amorteringskrav enligt gällande regler. debt = bostadskrediter (används som approximation av
 * kreditbeloppet när det var som högst efter senaste värdering), value = marknadsvärde vid köp/omvärdering.
 */
export function amortRequirement(debt, value, { date, grossIncome = 0 } = {}) {
  const r = mortgageRulesAt(date);
  const ltv = value > 0 ? debt / value * 100 : 0;
  let pctYear = 0;
  for (const [limit, p] of r.amort) if (ltv > limit) { pctYear = p; break; }
  let dtiExtra = 0;
  if (r.dtiLimit && grossIncome > 0 && debt > r.dtiLimit * grossIncome) dtiExtra = r.dtiExtra;
  const total = pctYear + dtiExtra;
  return { rules: r, ltv, pctYear, dtiExtra, totalPct: total, perMonth: debt * total / 100 / 12, maxLoan: value * r.maxLtv / 100, overCap: ltv > r.maxLtv };
}

/** Antal luncher ute per vecka (0–5). Äldre data med lunchOut: true tolkas som 5. */
export const lunchDays = m => Math.max(0, Math.min(5, m.lunchDays ?? (m.lunchOut ? 5 : 0)));
export const WEEKS_PER_MONTH = 52 / 12;

/**
 * Konsumentverkets kostnader för ett hushåll. members: [{age, lunchDays, lunchPrice}]
 * Maten räknas steglöst mellan Konsumentverkets två nivåer (allt hemma / lunch ute alla vardagar)
 * efter antal luncher ute per vecka. Kostnaden för luncherna ute ingår inte hos Konsumentverket;
 * den läggs till som egen post (lunch) om ett pris per lunch är angivet.
 */
export function kvCosts(members) {
  const rows = members.map(m => {
    const a = Math.max(0, Math.floor(m.age ?? 30));
    const r = KV.individual.find(x => a >= x[0] && a <= x[1]) || KV.individual.at(-1);
    const d = lunchDays(m);
    const food = Math.round(r[3] - (r[3] - r[4]) * d / 5);
    const lunch = Math.round(d * WEEKS_PER_MONTH * (m.lunchPrice || 0));
    return { label: r[2], food, lunch, days: d, other: r[5], total: food + r[5] + lunch };
  });
  const size = Math.max(1, Math.min(7, members.length));
  const common = Object.entries(KV.common).filter(([name]) => !(KV.excluded || []).includes(name)).map(([name, arr]) => ({ name, amount: arr[size - 1] }));
  const young = members.some(m => (m.age ?? 30) < 8);
  if (young) common.find(c => c.name.startsWith('Internet')).amount -= KV.youngChildDiscount;
  const indiv = rows.reduce((a, r) => a + r.total, 0), comm = common.reduce((a, c) => a + c.amount, 0);
  return { rows, common, individual: indiv, commonTotal: comm, total: indiv + comm, extraPersons: members.length > 7 };
}

/** Barnbidrag + flerbarnstillägg per månad för barn under 16 år (förenklat). */
export function childBenefit(childCount, perChild) {
  return childCount * perChild + largeFamilySupplement(childCount);
}

/**
 * KALP: kvar att leva på per månad.
 * netIncome = nettoinkomst/mån inkl. bidrag; living = levnadskostnader/mån; housing = drift + avgift/mån;
 * loans: [{amount, deductible, amortMonth}], rate = kalkylränta %, deductionFn(årsränta) -> skattereduktion/år
 */
export function kalp({ netIncome, living, housing, otherFixed = 0, loans, rate, deductionFn, withDeduction = true }) {
  const interestYear = loans.reduce((a, l) => a + l.amount * rate / 100, 0);
  const dedBase = loans.reduce((a, l) => a + (l.deductible !== false ? l.amount * rate / 100 : 0), 0);
  const ded = withDeduction && deductionFn ? deductionFn(dedBase) : 0;
  const interest = interestYear / 12, deduction = ded / 12;
  const amort = loans.reduce((a, l) => a + (l.amortMonth || 0), 0);
  const left = netIncome - living - housing - otherFixed - (interest - deduction) - amort;
  return { interest, deduction, amort, left };
}

/** Skatt vid försäljning av privatbostad (Skatteverket). Belopp i kr. */
export function homeSale({ price, salesCost = 0, purchase, purchaseCost = 0, improvements = 0, share = 100, deferral = 0 }) {
  const gain = (price - salesCost) - (purchase + purchaseCost + improvements);
  const s = share / 100;
  const myGain = gain * s;
  if (myGain <= 0) {
    const deductible = -myGain * HOME_SALE.lossDeductible / 100;
    return { gain: myGain, loss: true, deductibleLoss: deductible, taxValue: deductible * HOME_SALE.capitalTax / 100, tax: 0 };
  }
  const cap = Math.min(myGain, HOME_SALE.deferralCap * s);
  let def = Math.max(0, Math.min(deferral, cap));
  const deferralTooSmall = def > 0 && def < HOME_SALE.deferralMin;
  if (deferralTooSmall) def = 0;
  const taxable = (myGain - def) * HOME_SALE.taxShare;
  return { gain: myGain, loss: false, maxDeferral: cap, deferral: def, deferralTooSmall, taxable, tax: taxable * HOME_SALE.capitalTax / 100, deferredTax: def * 0.22 };
}

/** CSN annuitetslån, uppskattat årsbelopp. Exakt belopp står på årsbeskedet. */
export function csnEstimate(debt, ratePct, yearsLeft, pbb, minShare = 0.15) {
  if (debt <= 0) return 0;
  const yrs = Math.max(1, Math.round(yearsLeft));
  const i = ratePct / 100;
  const ann = i === 0 ? debt / yrs : debt * i / (1 - Math.pow(1 + i, -yrs));
  return Math.min(debt * (1 + i), Math.max(ann, pbb * minShare));
}
