// Inkomstskatt på lön enligt Skatteverkets tekniska beskrivning (SKV 433 2026 och 2027).
// Rena funktioner utan DOM. Belopp i kronor per år.
import { paramsFor } from './params.js';

const up100 = v => Math.ceil(v / 100) * 100 - 0;       // avrunda uppåt till hela hundratal
const down100 = v => Math.floor(v / 100) * 100;
// Pensionsavgift: närmaste hundratal, 50 avrundas nedåt (SKV 433 s. 15)
const near100 = v => { const r = v % 100; return r > 50 ? v - r + 100 : v - r; };

/** Grundavdrag utan förhöjning (före avrundning). */
export function baseAllowanceRaw(ffi, pbb) {
  const x = ffi / pbb;
  if (x <= 0.99) return 0.423 * pbb;
  if (x <= 2.72) return 0.423 * pbb + 0.2 * (ffi - 0.99 * pbb);
  if (x <= 3.11) return 0.77 * pbb;
  if (x <= 7.88) return 0.77 * pbb - 0.1 * (ffi - 3.11 * pbb);
  return 0.293 * pbb;
}

/** Förhöjt grundavdrag för äldre, tillägget (före avrundning). SKV 433 2027 s. 10–11. */
export function olderAllowanceRaw(ffi, pbb) {
  const x = ffi / pbb, P = pbb, F = ffi;
  if (x <= 0.91) return 0.687 * P;
  if (x <= 1.11) return 0.885 * P - 0.2 * F;
  if (x <= 1.965) return 0.6 * P + 0.057 * F;
  if (x <= 2.72) return 0.333 * P + 0.1949 * F;
  if (x <= 3.11) return 0.3949 * F - 0.212 * P;
  if (x <= 3.24) return 0.4949 * F - 0.523 * P;
  if (x <= 5.0) return 0.356 * F - 0.073 * P;
  if (x <= 7.88) return 0.017 * P + 0.338 * F;
  if (x <= 8.08) return 0.703 * P + 0.251 * F;
  if (x <= 11.16) return 2.732 * P;
  if (x <= 12.84) return 9.651 * P - 0.62 * F;
  return 1.691 * P;
}

/** Grundavdrag, avrundat uppåt till hundratal och högst FFI. */
export function basicAllowance(ffi, pbb, older = false) {
  if (ffi <= 0) return 0;
  const raw = baseAllowanceRaw(ffi, pbb) + (older ? olderAllowanceRaw(ffi, pbb) : 0);
  return Math.min(ffi, up100(raw));
}

/** Jobbskatteavdrag före begränsning mot kommunalskatt. ki i procent (kommun + region). */
export function workTaxCredit(workIncome, ga, ki, pbb, older = false) {
  const ai = down100(Math.max(0, workIncome)), P = pbb, k = ki / 100;
  if (ai <= 0) return 0;
  if (older) { // seniorer, SKV 433 2027 s. 17
    if (ai <= 1.75 * P) return Math.floor(0.22 * ai);
    if (ai <= 5.24 * P) return Math.floor(0.2635 * P + 0.07 * ai);
    return Math.floor(0.6293 * P);
  }
  let base;
  if (ai <= 0.91 * P) base = ai;
  else if (ai <= 3.24 * P) base = 0.91 * P + 0.3874 * (ai - 0.91 * P);
  else if (ai <= 8.08 * P) base = 1.813 * P + 0.251 * (ai - 3.24 * P);
  else base = 3.027 * P;
  return Math.max(0, Math.floor((base - ga) * k));
}

/** Skattereduktion för förvärvsinkomst: 0,75 % av BFI över 40 000, högst 1 500 kr. */
export const earnedIncomeCredit = bfi => Math.floor(Math.min(1500, Math.max(0, bfi - 40000) * 0.0075));

/**
 * Skatt på årslön.
 * opt: { year, age (vid årets ingång), kommunal, begravning, kyrka (procent), interestCredit (kr, skattereduktion ränteavdrag) }
 */
export function incomeTax(gross, opt = {}) {
  const p = opt.params || paramsFor(opt.year ?? new Date().getFullYear());
  const kommunalPct = opt.kommunal ?? p.kommunalskatt;
  const begrPct = opt.begravning ?? p.begravning;
  const kyrkaPct = opt.kyrka ?? 0;
  const older = (opt.age ?? 40) >= p.olderAge;
  const ffi = Math.max(0, Math.round(gross));
  const ga = basicAllowance(ffi, p.pbb, older);
  const bfi = Math.max(0, ffi - ga);
  const kommunal = Math.floor(bfi * kommunalPct / 100);
  const over = bfi - p.skiktgrans;
  const statlig = over >= 200 ? Math.floor(over * p.statligSkatt / 100) : 0;
  const pensionFee = ffi < 0.423 * p.pbb ? 0 : near100(Math.round(Math.min(ffi, p.pensionFeeCapIbb * p.ibb) * p.pensionFee / 100));

  // Skattereduktioner i SKV 433:s ordning: pensionsavgift, arbetsinkomst, förvärvsinkomst.
  let kom = kommunal, stat = statlig;
  const take = (amount, allowStatlig) => {
    const a = Math.min(amount, kom); kom -= a;
    let b = 0; if (allowStatlig) { b = Math.min(amount - a, stat); stat -= b; }
    return a + b;
  };
  const pensionCredit = take(pensionFee, true);
  const gaForCredit = basicAllowance(ffi, p.pbb, false);
  const jsaFull = workTaxCredit(ffi, older ? ga : gaForCredit, kommunalPct, p.pbb, older);
  const jsa = take(jsaFull, false);
  const eic = take(earnedIncomeCredit(bfi), false);
  const interest = take(Math.max(0, opt.interestCredit || 0), true);

  const begravning = Math.floor(bfi * begrPct / 100);
  const kyrka = Math.floor(bfi * kyrkaPct / 100);
  const publicService = Math.floor(Math.min(bfi, p.publicServiceCapIbb * p.ibb) / 100);
  const total = kom + stat + begravning + kyrka + publicService + pensionFee;
  return {
    year: p.year, sourceYear: p.sourceYear, extrapolated: p.extrapolated, older,
    gross: ffi, ga, bfi, kommunal, statlig, pensionFee, pensionCredit, jsa, jsaFull, eic, interest,
    interestUnused: Math.max(0, (opt.interestCredit || 0) - interest),
    begravning, kyrka, publicService, total, net: ffi - total,
    avgRate: ffi ? total / ffi * 100 : 0,
  };
}

/** Marginalskatt: skatt på de närmaste 1 000 kr. */
export function marginalRate(gross, opt) {
  const a = incomeTax(gross, opt).total, b = incomeTax(gross + 1000, opt).total;
  return (b - a) / 10;
}
