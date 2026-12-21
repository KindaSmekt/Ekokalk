// Hjälpfunktioner: formatering, DOM, enkla SVG-diagram.
const kr0 = new Intl.NumberFormat('sv-SE', { style: 'currency', currency: 'SEK', maximumFractionDigits: 0 });
const num1 = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 });
export const kr = v => kr0.format(Math.round(v || 0));
export const pct = v => num1.format(v || 0) + ' %';
export const n = v => { const x = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return isFinite(x) ? x : 0; };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
// Lokalt datum (inte UTC), så att dygnet byts vid midnatt svensk tid.
export const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
export const thisMonth = () => today().slice(0, 7);
export const monthName = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('sv-SE', { month: 'long', year: 'numeric' }); };
export const shortMonth = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('sv-SE', { month: 'short' }); };
export function addMonths(ym, d) { const [y, m] = ym.split('-').map(Number); const t = new Date(y, m - 1 + d, 1); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0'); }

export function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2200);
}

export function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Komprimerad axel: 1 200 000 -> "1,2 mn"
export function axisKr(v) {
  const a = Math.abs(v);
  if (a >= 1e6) return num1.format(v / 1e6) + ' mn';
  if (a >= 1e3) return Math.round(v / 1e3) + ' tkr';
  return Math.round(v) + '';
}
function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const f = v / p; return ([1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find(x => x >= f)) * p; }

/** Linjediagram. series: [{name, values:[...], cls}], labels: [...] */
export function lineChart({ labels, series, height = 240, area = [] }) {
  const W = 640, H = height, L = 56, R = 22, T = 12, B = 28;
  const all = series.flatMap(s => s.values).concat(area.flatMap(s => s.values));
  const max = niceMax(Math.max(0, ...all)), min = Math.min(0, ...all);
  const x = i => L + (labels.length <= 1 ? 0 : i * (W - L - R) / (labels.length - 1));
  const y = v => T + (H - T - B) * (1 - (v - min) / (max - min || 1));
  let g = '';
  for (let k = 0; k <= 4; k++) { const v = min + (max - min) * k / 4; g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${axisKr(v)}</text>`; }
  const step = Math.ceil(labels.length / 8);
  labels.forEach((l, i) => { const lastI = labels.length - 1; if ((i % step === 0 && lastI - i >= step / 2) || i === lastI) g += `<text class="ax" x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>`; });
  for (const s of area) { const pts = s.values.map((v, i) => `${x(i)},${y(v)}`).join(' '); g += `<polygon class="area ${s.cls || ''}" points="${x(0)},${y(0)} ${pts} ${x(s.values.length - 1)},${y(0)}"/>`; }
  for (const s of series) g += `<polyline class="line ${s.cls || ''}" points="${s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>`;
  const legend = [...area, ...series].map(s => `<span class="lg"><i class="sw ${s.cls || ''}"></i>${esc(s.name)}</span>`).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg><div class="legend">${legend}</div></div>`;
}

/** Grupperat stapeldiagram. groups: labels, series: [{name, values, cls}] */
export function barChart({ labels, series, height = 200 }) {
  const W = 640, H = height, L = 56, R = 8, T = 10, B = 26;
  const max = niceMax(Math.max(1, ...series.flatMap(s => s.values)));
  const gw = (W - L - R) / labels.length, bw = Math.min(28, gw * 0.8 / series.length);
  const y = v => T + (H - T - B) * (1 - v / max);
  let g = '';
  for (let k = 0; k <= 4; k++) { const v = max * k / 4; g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${axisKr(v)}</text>`; }
  labels.forEach((l, i) => {
    const cx = L + gw * i + gw / 2, x0 = cx - bw * series.length / 2;
    series.forEach((s, j) => { const v = s.values[i] || 0; g += `<rect class="bar ${s.cls}" x="${x0 + j * bw + 1}" y="${y(v)}" width="${bw - 2}" height="${Math.max(0, y(0) - y(v))}" rx="2"><title>${esc(s.name)}: ${kr(v)}</title></rect>`; });
    g += `<text class="ax" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>`;
  });
  const legend = series.map(s => `<span class="lg"><i class="sw ${s.cls}"></i>${esc(s.name)}</span>`).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg><div class="legend">${legend}</div></div>`;
}
