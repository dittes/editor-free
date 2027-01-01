// charts.js
// Live SVG charts drawn from a sheet range: column, bar, line, area,
// pie, donut and scatter. Pure functions, no dependencies.

import { parseRange, key, FErr } from './formula.js';
import { render as formatCell } from './format.js';
import { t } from './i18n.js';
import { pivotChartData } from './pivot.js';
import { KEPT } from './keep.js';

export const CHART_TYPES = [
  ['column', 'Column', 'chartBar'],
  ['bar', 'Bar', 'chartHBar'],
  ['line', 'Line', 'chartLine'],
  ['area', 'Area', 'chartArea'],
  ['pie', 'Pie', 'chartPie'],
  ['donut', 'Donut', 'chartDonut'],
  ['scatter', 'Scatter', 'chartScatter'],
];

export const PALETTES = {
  forest: ['#16a34a', '#0ea5e9', '#f59e0b', '#8b5cf6', '#ef4444', '#14b8a6', '#ec4899', '#64748b'],
  ocean: ['#2563eb', '#06b6d4', '#7c3aed', '#0d9488', '#4f46e5', '#0284c7', '#a855f7', '#475569'],
  sunset: ['#f97316', '#ef4444', '#eab308', '#db2777', '#f59e0b', '#be123c', '#fb7185', '#78716c'],
  mono: ['#14532d', '#166534', '#15803d', '#16a34a', '#22c55e', '#4ade80', '#86efac', '#bbf7d0'],
  pastel: ['#86efac', '#93c5fd', '#fcd34d', '#c4b5fd', '#fca5a5', '#99f6e4', '#f9a8d4', '#cbd5e1'],
};

export const paletteName = k => k[0].toUpperCase() + k.slice(1);

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Reads the chart's range: {categories, series:[{name, values}], fmt, refs}. refs says where they stand:
 * { sheet, cat, names: [range or null], vals: [range] }. chart.full: all points, not only as many as fit a drawing.
 */
export function chartData(doc, chart) {
  const out = readData(doc, chart);
  if (chart.names) out.series.forEach((s, i) => { s.name = chart.names[i] || s.name; });
  return out;
}
function readData(doc, chart) {
  if (chart.type === 'object') return KEPT.get(chart.xl)?.look?.data || { categories: [], series: [] };
  const pivot = chart.pivot && doc.pivotById(chart.pivot)?.pivot, fromPivot = pivot && !chart.full && pivotChartData(doc, pivot);
  if (fromPivot) return fromPivot;
  let sheet = doc.sheet, ref = chart.range || '';
  const bang = ref.lastIndexOf('!');
  if (bang > 0) {
    const name = ref.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'");
    sheet = doc.sheetByName(name) || doc.sheetById(chart.sheetId) || sheet;
    ref = ref.slice(bang + 1);
  } else if (chart.sheetId) sheet = doc.sheetById(chart.sheetId) || sheet;
  const rg = parseRange(ref);
  if (!rg) return { categories: [], series: [] };
  if (chart.values) return splitData(sheet, rg, parseRange(chart.values.replace(/^.*!/, '')), chart.full);
  const R = chart.full ? rg.r2 : Math.min(rg.r2, rg.r1 + 400), C = chart.full ? rg.c2 : Math.min(rg.c2, rg.c1 + 60);
  const cell = (r, c) => sheet.cells.get(key(r, c));
  const val = (r, c) => { const v = cell(r, c)?.value; return v instanceof FErr ? null : v ?? null; };
  const text = (r, c) => { const x = cell(r, c); return x ? formatCell(x.value, x.fmt).text : ''; };
  const rows = R - rg.r1 + 1, cols = C - rg.c1 + 1;
  // Series run down columns unless there are more columns than rows
  const byRows = chart.seriesBy === 'rows' || (chart.seriesBy !== 'cols' && cols > rows && rows > 1 && rows <= 6);
  const getV = byRows ? (i, j) => val(rg.r1 + j, rg.c1 + i) : (i, j) => val(rg.r1 + i, rg.c1 + j);
  const getT = byRows ? (i, j) => text(rg.r1 + j, rg.c1 + i) : (i, j) => text(rg.r1 + i, rg.c1 + j);
  const n = byRows ? cols : rows, m = byRows ? rows : cols; // n points, m series (incl. category column)
  // Header row: first point is text in a numeric series
  const headRow = n > 1 && [...Array(m).keys()].some(j => typeof getV(0, j) === 'string') && [...Array(m).keys()].some(j => typeof getV(1, j) === 'number');
  const start = headRow ? 1 : 0;
  // Category column: first column holds text (or dates) while others hold numbers
  const firstText = [...Array(n - start).keys()].some(i => typeof getV(start + i, 0) === 'string');
  const catCol = m > 1 && (firstText || chart.type === 'scatter' || isDateFmt(byRows ? cell(rg.r1, rg.c1 + start) : cell(rg.r1 + start, rg.c1)));
  const s0 = catCol ? 1 : 0;
  const categories = [];
  for (let i = start; i < n; i++) categories.push(catCol ? getT(i, 0) : String(i - start + 1));
  const xs = catCol ? [...Array(n - start).keys()].map(i => getV(start + i, 0)) : null;
  const series = [];
  for (let j = s0; j < m; j++) {
    const values = [];
    for (let i = start; i < n; i++) { const v = getV(i, j); values.push(typeof v === 'number' ? v : typeof v === 'boolean' ? +v : null); }
    series.push({ name: headRow ? getT(0, j) || t('Series {n}', { n: j - s0 + 1 }) : t('Series {n}', { n: j - s0 + 1 }), values });
  }
  const fmtCell = byRows ? cell(rg.r1 + s0, rg.c1 + start) : cell(rg.r1 + start, rg.c1 + s0);
  const area = (i1, i2, j) => (byRows ? { r1: rg.r1 + j, c1: rg.c1 + i1, r2: rg.r1 + j, c2: rg.c1 + i2 } : { r1: rg.r1 + i1, c1: rg.c1 + j, r2: rg.r1 + i2, c2: rg.c1 + j });
  const refs = { sheet, cat: catCol ? area(start, n - 1, 0) : null, names: series.map((_, k) => (headRow ? area(0, 0, k + s0) : null)), vals: series.map((_, k) => area(start, n - 1, k + s0)) };
  return { categories, series, xs, fmt: fmtCell?.fmt || null, sheet, refs };
}
/** Labels in one range (a row or a column) and values in another of the same shape. */
function splitData(sheet, L, V, full) {
  if (!V) return { categories: [], series: [] };
  const cell = (r, c) => sheet.cells.get(key(r, c));
  const val = (r, c) => { const v = cell(r, c)?.value; return v instanceof FErr ? null : v ?? null; };
  const text = (r, c) => { const x = cell(r, c); return x ? formatCell(x.value, x.fmt).text : ''; };
  const horiz = L.r1 === L.r2 && L.c2 > L.c1;
  const max = full ? 1e6 : 400, len = horiz ? Math.min(L.c2 - L.c1, max) + 1 : Math.min(L.r2 - L.r1, max) + 1;
  const lab = i => (horiz ? text(L.r1, L.c1 + i) : text(L.r1 + i, L.c1));
  const firstV = horiz ? val(V.r1, V.c1) : val(V.r1, V.c1);
  const head = typeof firstV === 'string' || (lab(0) && typeof (horiz ? val(V.r1, V.c1 + 1) : val(V.r1 + 1, V.c1)) === 'number' && typeof firstV !== 'number');
  const start = head ? 1 : 0;
  const categories = [];
  for (let i = start; i < len; i++) categories.push(lab(i));
  const series = [];
  const count = horiz ? V.r2 - V.r1 + 1 : V.c2 - V.c1 + 1;
  for (let k = 0; k < Math.min(count, full ? 255 : 20); k++) {
    const values = [];
    for (let i = start; i < len; i++) { const v = horiz ? val(V.r1 + k, V.c1 + i) : val(V.r1 + i, V.c1 + k); values.push(typeof v === 'number' ? v : null); }
    const name = head ? (horiz ? text(V.r1 + k, V.c1) : text(V.r1, V.c1 + k)) : '';
    series.push({ name: name || t('Series {n}', { n: k + 1 }), values });
  }
  const fc = horiz ? cell(V.r1, V.c1 + start) : cell(V.r1 + start, V.c1);
  const xs = categories.map((_, i) => (horiz ? val(L.r1, L.c1 + start + i) : val(L.r1 + start + i, L.c1)));
  const area = (r, c, i1, i2) => (horiz ? { r1: r, c1: c + i1, r2: r, c2: c + i2 } : { r1: r + i1, c1: c, r2: r + i2, c2: c });
  const line = k => (horiz ? [V.r1 + k, V.c1] : [V.r1, V.c1 + k]);
  const refs = { sheet, cat: area(L.r1, L.c1, start, len - 1), names: series.map((_, k) => (head ? area(...line(k), 0, 0) : null)), vals: series.map((_, k) => area(...line(k), start, len - 1)) };
  return { categories, series, xs, fmt: fc?.fmt || null, sheet, refs };
}

const isDateFmt = c => !!c?.fmt && /[dy]/.test(c.fmt) && !/[#0]/.test(c.fmt);

function niceScale(min, max, ticks = 5) {
  if (min === max) { if (min === 0) return { min: 0, max: 1, step: 0.2 }; const d = Math.abs(min) * 0.1; min -= d; max += d; }
  const range = max - min;
  const rough = range / ticks;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step };
}

function shortNum(v, fmt) {
  if (fmt && !/E/.test(fmt) && Math.abs(v) < 1e6) return formatCell(v, fmt).text;
  const a = Math.abs(v);
  if (a >= 1e9) return `${+(v / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${+(v / 1e3).toFixed(1)}K`;
  return String(+v.toFixed(2));
}

/**
 * Renders a chart to an SVG string.
 * opts: {type, title, w, h, legend, palette, stacked, labels, colors}
 */
export function renderChart(data, opts = {}) {
  if (opts.type === 'object') return renderKept(opts);
  const W = Math.max(120, opts.w || 480), H = Math.max(90, opts.h || 300);
  const type = opts.type || 'column';
  const colors = opts.colors?.length ? opts.colors : PALETTES[opts.palette] || PALETTES.forest;
  const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, Roboto, Arial, sans-serif';
  const textC = '#334155', muted = '#64748b', grid = '#e2e8f0';
  const titleH = opts.title ? 30 : 8;
  const series = data.series.filter(s => s.values.some(v => v !== null));
  const pie = type === 'pie' || type === 'donut';
  const legendItems = pie ? data.categories.map((c, i) => [c, colors[i % colors.length]]) : series.map((s, i) => [s.name, colors[i % colors.length]]);
  const showLegend = opts.legend !== false && legendItems.length > (pie ? 0 : 1);
  const legendH = showLegend ? 24 : 0;
  let body = '';
  const out = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family='${font}'>`
    + `<rect width="${W}" height="${H}" rx="8" fill="${opts.bg || '#ffffff'}"/>`
    + (opts.title ? `<text x="${W / 2}" y="21" text-anchor="middle" font-size="14" font-weight="600" fill="#0f172a">${esc(opts.title)}</text>` : '')
    + inner
    + (showLegend ? legend(legendItems, W, H - legendH + 4, textC) : '')
    + '</svg>';
  if (!series.length) return out(`<text x="${W / 2}" y="${H / 2}" text-anchor="middle" font-size="12" fill="${muted}">${esc(t('No numbers in this range'))}</text>`);

  if (pie) {
    const s = series[0];
    const vals = s.values.map(v => Math.max(0, v || 0));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const cx = W / 2, cy = titleH + (H - titleH - legendH) / 2, r = Math.max(10, Math.min(W / 2 - 16, (H - titleH - legendH) / 2 - 8));
    const inner = type === 'donut' ? r * 0.58 : 0;
    let a0 = -Math.PI / 2;
    vals.forEach((v, i) => {
      if (!v) return;
      const a1 = a0 + (v / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad, a) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
      const full = v / total > 0.9999;
      const d = full
        ? `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0` + (inner ? `M${cx - inner} ${cy}a${inner} ${inner} 0 1 1 ${2 * inner} 0a${inner} ${inner} 0 1 1 ${-2 * inner} 0` : '')
        : inner
          ? `M${p(r, a0)}A${r} ${r} 0 ${large} 1 ${p(r, a1)}L${p(inner, a1)}A${inner} ${inner} 0 ${large} 0 ${p(inner, a0)}Z`
          : `M${cx} ${cy}L${p(r, a0)}A${r} ${r} 0 ${large} 1 ${p(r, a1)}Z`;
      body += `<path d="${d}" fill="${colors[i % colors.length]}" stroke="#fff" stroke-width="1.5" fill-rule="evenodd"><title>${esc(data.categories[i])}: ${esc(shortNum(v, data.fmt))}</title></path>`;
      const mid = (a0 + a1) / 2, lr = inner ? (r + inner) / 2 : r * 0.64;
      if (v / total >= 0.05 && opts.labels !== false) body += `<text x="${(cx + lr * Math.cos(mid)).toFixed(1)}" y="${(cy + lr * Math.sin(mid) + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="#fff">${Math.round((v / total) * 100)}%</text>`;
      a0 = a1;
    });
    if (type === 'donut') body += `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="#0f172a">${esc(shortNum(total, data.fmt))}</text>`;
    return out(body);
  }

  // Axes charts
  const horiz = type === 'bar';
  const scatter = type === 'scatter';
  const stacked = !!opts.stacked && (type === 'column' || type === 'bar' || type === 'area');
  const n = data.categories.length;
  let lo = Infinity, hi = -Infinity;
  if (stacked) {
    for (let i = 0; i < n; i++) { let pos = 0, neg = 0; for (const s of series) { const v = s.values[i] || 0; if (v >= 0) pos += v; else neg += v; } hi = Math.max(hi, pos); lo = Math.min(lo, neg); }
  } else for (const s of series) for (const v of s.values) if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (type !== 'line' && type !== 'scatter') { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  const sc = niceScale(lo, hi, Math.max(2, Math.min(6, Math.floor((horiz ? W : H) / 60))));
  const labels = [];
  for (let v = sc.min; v <= sc.max + sc.step / 2; v += sc.step) labels.push(+v.toPrecision(12));
  const labW = Math.max(...labels.map(v => shortNum(v, data.fmt).length)) * 6.4 + 10;
  const catLabW = horiz ? Math.min(W * 0.32, Math.max(...data.categories.map(c => String(c).length)) * 6.4 + 10) : 0;
  const L = horiz ? catLabW + 8 : labW + 6, R = W - 14, T = titleH + 8, B = H - legendH - (horiz ? 22 : 26);
  const pw = Math.max(10, R - L), ph = Math.max(10, B - T);
  const vPos = v => (horiz ? L + ((v - sc.min) / (sc.max - sc.min)) * pw : B - ((v - sc.min) / (sc.max - sc.min)) * ph);
  // Grid and value labels
  for (const v of labels) {
    const p = vPos(v).toFixed(1);
    body += horiz
      ? `<line x1="${p}" y1="${T}" x2="${p}" y2="${B}" stroke="${grid}"/><text x="${p}" y="${B + 15}" text-anchor="middle" font-size="10.5" fill="${muted}">${esc(shortNum(v, data.fmt))}</text>`
      : `<line x1="${L}" y1="${p}" x2="${R}" y2="${p}" stroke="${grid}"/><text x="${L - 6}" y="${+p + 3.5}" text-anchor="end" font-size="10.5" fill="${muted}">${esc(shortNum(v, data.fmt))}</text>`;
  }
  const zero = vPos(Math.max(sc.min, Math.min(sc.max, 0)));
  if (scatter) {
    const xv = (data.xs || []).map(x => (typeof x === 'number' ? x : null));
    const xsValid = xv.filter(x => x !== null);
    const xsc = xsValid.length ? niceScale(Math.min(...xsValid), Math.max(...xsValid), 5) : { min: 0, max: n, step: 1 };
    const xPos = i => L + (((xv[i] ?? i + 1) - xsc.min) / (xsc.max - xsc.min)) * pw;
    for (let v = xsc.min; v <= xsc.max + xsc.step / 2; v += xsc.step) body += `<text x="${(L + ((v - xsc.min) / (xsc.max - xsc.min)) * pw).toFixed(1)}" y="${B + 15}" text-anchor="middle" font-size="10.5" fill="${muted}">${esc(shortNum(+v.toPrecision(12)))}</text>`;
    series.forEach((s, k) => s.values.forEach((v, i) => { if (v !== null) body += `<circle cx="${xPos(i).toFixed(1)}" cy="${vPos(v).toFixed(1)}" r="4" fill="${colors[k % colors.length]}" fill-opacity=".85"><title>${esc(s.name)}: ${esc(shortNum(v, data.fmt))}</title></circle>`; }));
    body += `<line x1="${L}" y1="${B}" x2="${R}" y2="${B}" stroke="#94a3b8"/>`;
    return out(body);
  }
  // Category labels
  const band = (horiz ? ph : pw) / Math.max(1, n);
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((horiz ? ph : pw) / (horiz ? 16 : 48)))));
  data.categories.forEach((c, i) => {
    if (i % every) return;
    const mid = (horiz ? T : L) + band * (i + 0.5);
    const label = String(c).length > 14 ? `${String(c).slice(0, 13)}…` : String(c);
    body += horiz
      ? `<text x="${L - 6}" y="${(mid + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${textC}">${esc(label)}</text>`
      : `<text x="${mid.toFixed(1)}" y="${B + 15}" text-anchor="middle" font-size="10.5" fill="${textC}">${esc(label)}</text>`;
  });
  if (type === 'column' || type === 'bar') {
    const groups = stacked ? 1 : series.length;
    const gap = band * 0.22, bw = (band - gap) / groups;
    const base = new Array(n).fill(0), baseNeg = new Array(n).fill(0);
    series.forEach((s, k) => s.values.forEach((v, i) => {
      if (v === null) return;
      let a, b;
      if (stacked) { const from = v >= 0 ? base[i] : baseNeg[i]; a = vPos(from); b = vPos(from + v); if (v >= 0) base[i] += v; else baseNeg[i] += v; }
      else { a = zero; b = vPos(v); }
      const off = (horiz ? T : L) + band * i + gap / 2 + (stacked ? 0 : bw * k);
      const x = horiz ? Math.min(a, b) : off, y = horiz ? off : Math.min(a, b);
      const w = horiz ? Math.abs(b - a) : bw - 1, h = horiz ? bw - 1 : Math.abs(b - a);
      body += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(0.5, w).toFixed(1)}" height="${Math.max(0.5, h).toFixed(1)}" rx="2" fill="${colors[k % colors.length]}"><title>${esc(data.categories[i])} · ${esc(s.name)}: ${esc(shortNum(v, data.fmt))}</title></rect>`;
    }));
  } else {
    // Line and area
    const base = new Array(n).fill(0);
    const layers = [];
    series.forEach((s, k) => {
      const pts = s.values.map((v, i) => (v === null ? null : [L + band * (i + 0.5), vPos(stacked ? (base[i] += v) : v)]));
      layers.push({ pts, k, s });
    });
    (stacked ? [...layers].reverse() : layers).forEach(({ pts, k }) => {
      const valid = pts.filter(Boolean);
      if (!valid.length) return;
      const path = valid.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
      if (type === 'area') body += `<path d="${path}L${valid.at(-1)[0].toFixed(1)} ${zero.toFixed(1)}L${valid[0][0].toFixed(1)} ${zero.toFixed(1)}Z" fill="${colors[k % colors.length]}" fill-opacity="${stacked ? 0.85 : 0.22}"/>`;
      body += `<path d="${path}" fill="none" stroke="${colors[k % colors.length]}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
    });
    if (type === 'line' && n <= 40) layers.forEach(({ pts, k, s }) => pts.forEach((p, i) => { if (p) body += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3" fill="#fff" stroke="${colors[k % colors.length]}" stroke-width="2"><title>${esc(data.categories[i])} · ${esc(s.name)}: ${esc(shortNum(s.values[i], data.fmt))}</title></circle>`; }));
  }
  body += horiz ? `<line x1="${zero}" y1="${T}" x2="${zero}" y2="${B}" stroke="#94a3b8"/>` : `<line x1="${L}" y1="${zero}" x2="${R}" y2="${zero}" stroke="#94a3b8"/>`;
  return out(body);
}

/** A picture, shape or special chart from an Excel file: shown as well as possible and kept as it is. */
function renderKept(o) {
  const e = KEPT.get(o.xl), w = Math.max(1, o.w || 200), h = Math.max(1, o.h || 120);
  if (e?.look) return renderChart(e.look.data, { ...e.look, w, h });
  const box = inner => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family='system-ui, sans-serif'>${inner}</svg>`;
  if (e?.src) return box(`<image href="${e.src}" width="${w}" height="${h}" preserveAspectRatio="none"/>`);
  return box(`<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="4" fill="#f1f5f9" fill-opacity=".85" stroke="#94a3b8" stroke-dasharray="4 3"/>`
    + (w > 60 && h > 20 ? `<text x="${w / 2}" y="${h / 2 + 4}" text-anchor="middle" font-size="11" fill="#475569">${esc(String(o.title || t('Shape')).slice(0, Math.floor(w / 6.5)))}</text>` : ''));
}

function legend(items, W, y, color) {
  const widths = items.map(([t]) => Math.min(130, String(t).length * 6.4 + 22));
  const total = widths.reduce((a, b) => a + b, 0);
  let x = Math.max(8, (W - total) / 2);
  let s = '';
  items.forEach(([t, c], i) => {
    if (x + widths[i] > W - 4) return;
    const label = String(t).length > 18 ? `${String(t).slice(0, 17)}…` : t;
    s += `<rect x="${x.toFixed(1)}" y="${y + 4}" width="10" height="10" rx="2.5" fill="${c}"/><text x="${(x + 14).toFixed(1)}" y="${y + 13}" font-size="11" fill="${color}">${esc(label)}</text>`;
    x += widths[i];
  });
  return s;
}

/** SVG → PNG bytes at the given pixel ratio (browser only). */
export async function svgToPng(svg, w, h, ratio = 2) {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('SVG could not be drawn')); img.src = url; });
    const c = document.createElement('canvas');
    c.width = Math.round(w * ratio); c.height = Math.round(h * ratio);
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  } finally { URL.revokeObjectURL(url); }
}
