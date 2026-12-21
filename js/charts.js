// SVG-diagram som ritas i verklig bredd, så att texten aldrig skalas ner. Man trycker, drar eller använder
// piltangenterna för att läsa av ett värde. role=slider gör avläsningen tillgänglig för skärmläsare.
import { esc, kr, axisKr } from './util.js';

const specs = new Map();
let seq = 0;

/** Linjediagram. o: { label, points: [långt namn], ticks: [kort namn], series: [{ name, values, cls, end }], area: [...], band: [låg, hög] } */
export const lineChart = o => shell({ height: 240, ...o, type: 'line' });
/** Stapeldiagram i grupper. o.extra: serier som bara visas i avläsningen. */
export const barChart = o => shell({ height: 200, ...o, type: 'bar' });

function shell(o) {
  const id = 'c' + (++seq);
  o.sel = o.points.length - 1;
  specs.set(id, o);
  const legend = [...(o.area || []), ...o.series].map(s => `<span class="lg"><i class="sw ${o.type} ${s.cls}"></i>${esc(s.name)}</span>`).join('');
  return `<div class="chart" data-chart="${id}"><p class="readout" aria-hidden="true"></p>
    <div class="plot" tabindex="0" role="slider" aria-label="${esc(o.label)}" aria-valuemin="0" aria-valuemax="${o.sel}"></div>
    <div class="legend">${legend}</div></div>`;
}

function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const f = v / p; return ([1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find(x => x >= f)) * p; }

function draw(root) {
  const o = specs.get(root.dataset.chart), plot = root.querySelector('.plot');
  if (!o) return;
  const W = plot.clientWidth; if (!W) return;
  const fs = parseFloat(getComputedStyle(plot).fontSize), H = Math.max(o.height, fs * 12);
  const line = o.type === 'line', count = o.points.length;
  const ends = line ? o.series.filter(s => s.end) : [];
  const L = fs * 4.4, R = ends.length ? fs * 4.6 : fs, T = fs, B = fs * 2.2;
  const all = [...o.series, ...(o.area || [])].flatMap(s => s.values);
  const max = niceMax(Math.max(1, ...all)), min = Math.min(0, ...all);
  const gw = (W - L - R) / count;
  const x = i => line ? L + (count <= 1 ? 0 : i * (W - L - R) / (count - 1)) : L + gw * (i + .5);
  const y = v => T + (H - T - B) * (1 - (v - min) / (max - min || 1));
  const pts = vals => vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  let g = '';
  for (let k = 0; k <= 4; k++) { const v = min + (max - min) * k / 4; g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${L - 6}" y="${y(v) + fs * .35}" text-anchor="end">${axisKr(v)}</text>`; }
  const step = Math.max(1, Math.ceil(count * fs * (Math.max(...o.ticks.map(t => t.length)) * .55 + .9) / (W - L - R)));
  o.ticks.forEach((l, i) => { const last = count - 1; if ((i % step === 0 && last - i >= step * .8) || i === last) g += `<text class="ax" x="${x(i)}" y="${H - fs * .5}" text-anchor="middle">${esc(l)}</text>`; });
  const s = o.sel;
  if (line) {
    for (const a of o.area || []) g += `<polygon class="area ${a.cls}" points="${x(0)},${y(0)} ${pts(a.values)} ${x(count - 1)},${y(0)}"/>`;
    if (o.band) g += `<polygon class="band" points="${pts(o.band[1])} ${o.band[0].map((v, i) => `${x(i)},${y(v)}`).reverse().join(' ')}"/>`;
    for (const r of o.series) g += `<polyline class="line ${r.cls}" points="${pts(r.values)}"/>`;
    g += `<line class="cur" x1="${x(s)}" x2="${x(s)}" y1="${T}" y2="${y(min)}"/>`;
    for (const r of o.series) g += `<circle class="dot ${r.cls}" cx="${x(s)}" cy="${y(r.values[s])}" r="4"/>`;
    // Slutvärden vid linjerna, isärflyttade så att de inte krockar
    const lab = ends.map(r => ({ r, y: y(r.values.at(-1)) })).sort((a, b) => a.y - b.y);
    lab.forEach((l, i) => { if (i && l.y - lab[i - 1].y < fs * 1.25) l.y = lab[i - 1].y + fs * 1.25; });
    const over = lab.length ? lab.at(-1).y - (H - B) : 0;
    lab.forEach(l => { g += `<text class="end" x="${W - R + 8}" y="${l.y - Math.max(0, over) + fs * .35}">${axisKr(l.r.values.at(-1))}</text>`; });
  } else {
    const bw = Math.min(28, gw * .8 / o.series.length);
    g += `<rect class="hl" x="${x(s) - gw / 2}" y="${T}" width="${gw}" height="${H - T - B}"/>`;
    for (let i = 0; i < count; i++) o.series.forEach((r, j) => { const v = r.values[i] || 0; g += `<rect class="col ${r.cls}" x="${x(i) - bw * o.series.length / 2 + j * bw + 1}" y="${y(v)}" width="${bw - 2}" height="${Math.max(0, y(0) - y(v))}"/>`; });
  }
  plot.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${g}</svg>`;
  const items = [...o.series, ...(o.area || []), ...(o.extra || [])];
  root.querySelector('.readout').innerHTML = `<b>${esc(o.points[s])}</b>${items.map(r => `<span>${esc(r.name)} <b>${kr(r.values[s])}</b></span>`).join('')}`;
  plot.setAttribute('aria-valuenow', s);
  plot.setAttribute('aria-valuetext', `${o.points[s]}: ${items.map(r => `${r.name} ${kr(r.values[s])}`).join(', ')}`);
  o.at = px => Math.max(0, Math.min(count - 1, line ? Math.round((px - L) / ((W - L - R) / Math.max(1, count - 1))) : Math.floor((px - L) / gw)));
}

const ro = new ResizeObserver(es => es.forEach(e => draw(e.target)));
function pick(root, i) { const o = specs.get(root.dataset.chart); if (o && i !== o.sel) { o.sel = i; draw(root); } }

/** Ritar alla diagram i root och kopplar avläsningen. Körs efter varje sidritning. */
export function mountCharts(root) {
  ro.disconnect();
  const live = new Set();
  root.querySelectorAll('[data-chart]').forEach(c => {
    live.add(c.dataset.chart); draw(c); ro.observe(c);
    const plot = c.querySelector('.plot'), o = specs.get(c.dataset.chart);
    const move = e => pick(c, o.at(e.clientX - plot.getBoundingClientRect().left));
    plot.addEventListener('pointerdown', move);
    plot.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || e.buttons) move(e); });
    plot.addEventListener('keydown', e => {
      const i = { ArrowRight: o.sel + 1, ArrowUp: o.sel + 1, ArrowLeft: o.sel - 1, ArrowDown: o.sel - 1, Home: 0, End: o.points.length - 1 }[e.key];
      if (i == null) return;
      e.preventDefault(); pick(c, Math.max(0, Math.min(o.points.length - 1, i)));
    });
  });
  for (const k of specs.keys()) if (!live.has(k)) specs.delete(k);
}
