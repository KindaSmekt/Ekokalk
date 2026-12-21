// Rena hjälpfunktioner: formatering, tolkning av tal, datum. Ingen DOM vid import, så filen går att testa i node.
const kr0 = new Intl.NumberFormat('sv-SE', { style: 'currency', currency: 'SEK', maximumFractionDigits: 0 });
const num2 = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 });
const num4 = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 4 });
export const kr = v => kr0.format(Math.round(v || 0));
export const pct = v => num2.format(v || 0) + '\u00a0%';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/**
 * Tolkar det användaren skriver. kind: 'kr' (belopp), 'num' (procent och andra decimaltal), 'int' (heltal).
 * I kronfält är punkt följd av tre siffror tusental: 12.500 = 12 500. I decimalfält är punkt decimaltecken: 1.065 = 1,065.
 * Ger { value, empty }. value är NaN om texten inte är ett tal, så att felet kan visas i stället för att gissas bort.
 */
export function parseNum(raw, kind = 'kr') {
  let s = String(raw ?? '').replace(/\s/g, '').replace(/^[−–]/, '-');
  s = kind === 'kr' ? s.replace(/(kr|sek|:-)$/i, '') : s.replace(/%$/, '');
  if (s === '') return { value: 0, empty: true };
  const sign = s[0] === '-' ? -1 : 1;
  if (sign < 0) s = s.slice(1);
  let v = NaN;
  const dec = x => parseFloat(x.replace(',', '.'));
  if (kind === 'int') { if (/^\d+$/.test(s)) v = +s; }
  else if (kind === 'num') { if (/^\d+([.,]\d+)?$/.test(s)) v = dec(s); }
  else if (/^[1-9]\d{0,2}(\.\d{3})+(,\d{1,2})?$/.test(s)) v = dec(s.replace(/\./g, ''));
  else if (/^[1-9]\d{0,2}(,\d{3}){2,}$/.test(s)) v = +s.replace(/,/g, '');
  else if (/^\d+([.,]\d{1,2})?$/.test(s)) v = dec(s);
  return { value: sign * v, empty: false };
}
/** Tal i ett inmatningsfält, i svenskt format: 3 600 000 och 1,065. */
export const numInput = (v, kind = 'kr') => v == null || v === '' ? '' : (kind === 'kr' ? num2 : num4).format(v);

// Lokalt datum (inte UTC), så att dygnet byts vid midnatt svensk tid.
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const today = () => iso(new Date());
export const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return iso(d); };
export const thisMonth = () => today().slice(0, 7);
const ymDate = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1); };
export const monthName = ym => ymDate(ym).toLocaleDateString('sv-SE', { month: 'long', year: 'numeric' });
export const shortMonth = ym => ymDate(ym).toLocaleDateString('sv-SE', { month: 'short' }).replace('.', '');
export const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
/** 2026-12-26 -> 26 december (med år om det inte är innevarande år) */
export function dayName(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('sv-SE', { day: 'numeric', month: 'long', ...(y !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
export function addMonths(ym, d) { const [y, m] = ym.split('-').map(Number); const t = new Date(y, m - 1 + d, 1); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0'); }

export function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Kort belopp för axlar: 1 200 000 -> "1,2 mn"
export function axisKr(v) {
  const a = Math.abs(v);
  if (a >= 1e6) return num2.format(Math.round(v / 1e4) / 100) + ' mn';
  if (a >= 1e3) return Math.round(v / 1e3) + ' tkr';
  return Math.round(v) + '';
}
