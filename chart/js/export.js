// export.js
// Turns a drawn chart (a Scene) into files: SVG, PNG, PDF and an interactive web page. No table goes along
// that is not already visible in the chart.

import { toSVG, toCanvas, esc, rectPath, FONT } from './scene.js';
import { live, LIVE_CSS } from './live.js';
import { webFonts, pdfLib, fontkit, pdfFonts } from './lib.js';
import { rgb } from './theme.js';

const enc = s => new TextEncoder().encode(s);
export const safe = s => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 120) || 'chart';
export const stem = s => s.replace(/\.(chart|csv|tsv|txt|tab|json|xlsx|xlsm|xls|xlsb|ods|numbers)$/i, '');

export async function svgFile(sc, label) { return enc(`<?xml version="1.0" encoding="UTF-8"?>\n${toSVG(sc, { css: await webFonts(), label })}\n`); }

export const fontsReady = () => Promise.all([document.fonts.load('400 20px "Chart Inter"'), document.fonts.load('700 20px "Chart Inter"')]);
export async function pngFile(sc, k = 2, type = 'image/png') {
  await fontsReady();
  const c = document.createElement('canvas');
  c.width = Math.round(sc.w * k); c.height = Math.round(sc.h * k);
  const g = c.getContext('2d');
  g.scale(k, k);
  toCanvas(sc, g);
  const blob = await new Promise(r => c.toBlob(r, type, 0.92));
  c.width = c.height = 0;
  if (!blob) throw new Error('canvas');
  return blob;
}

// ─── PDF ──────────────────────────────────────────────────────────────────────

/** One page, as long as an A4 page is high, with real shapes and selectable text. */
export async function pdfFile(sc, title = '') {
  const [L, kit, fonts] = await Promise.all([pdfLib(), fontkit(), pdfFonts()]);
  const doc = await L.PDFDocument.create();
  doc.registerFontkit(kit);
  if (title) doc.setTitle(title);
  doc.setCreator('Chart Studio, editor-free.com'); doc.setProducer('pdf-lib');
  const need = [sc.items.some(i => i.k === 'text' && !i.b), sc.items.some(i => i.k === 'text' && i.b)];
  const font = [];
  for (const i of [0, 1]) font[i] = need[i] ? await doc.embedFont(fonts[i], { subset: true }) : null;
  const k = 841.89 / Math.max(sc.w, sc.h), page = doc.addPage([sc.w * k, sc.h * k]), H = sc.h * k;
  const states = new Map();
  const alpha = v => { if (!states.has(v)) states.set(v, page.node.newExtGState('GS', doc.context.obj({ Type: 'ExtGState', ca: v, CA: v }))); return states.get(v); };
  const { pushGraphicsState: push, popGraphicsState: pop, setGraphicsState, setLineJoin, LineJoinStyle, LineCapStyle } = L, color = h => L.rgb(...rgb(h));

  for (const it of sc.items) {
    if (it.hit) continue;
    const op = it.op ?? 1, gs = op < 1 ? [setGraphicsState(alpha(op))] : [];
    if (it.k === 'text') {
      const f = font[it.b ? 1 : 0], size = it.size * k;
      const known = [...it.txt].every(ch => f.embedder.font.hasGlyphForCodePoint(ch.codePointAt(0)));
      const w = known ? f.widthOfTextAtSize(it.txt, size) : 0, rad = -(it.rot || 0) * Math.PI / 180;
      if (known) {
        const back = it.a === 'middle' ? w / 2 : it.a === 'end' ? w : 0;
        page.drawText(it.txt, { x: it.x * k - back * Math.cos(rad), y: H - it.y * k - back * Math.sin(rad), size, font: f, color: color(it.fill), rotate: L.radians(rad), ...(op < 1 ? { opacity: op } : {}) });
      } else await textPicture(L, doc, page, it, k, H);
      continue;
    }
    const d = it.k === 'path' ? it.d : it.k === 'rect' ? rectPath(it.x, it.y, it.w, it.h, it.r || 0) : `M${it.x - it.r} ${it.y}A${it.r} ${it.r} 0 1 1 ${it.x + it.r} ${it.y}A${it.r} ${it.r} 0 1 1 ${it.x - it.r} ${it.y}Z`;
    const fill = it.fill && it.fill !== 'none', stroke = !!it.stroke;
    if (!fill && !stroke) continue;
    const draw = o => { page.pushOperators(push(), ...gs, ...(it.join === 'round' ? [setLineJoin(LineJoinStyle.Round)] : []), ...o, pop()); };
    const base = { x: 0, y: H, rotate: L.degrees(0), scale: k };
    if (fill) {
      const ops = L.drawSvgPath(d, { ...base, color: color(it.fill), borderWidth: 0 });
      draw(it.even ? ops.map(o => (o.toString() === 'f' ? L.PDFOperator.of('f*') : o)) : ops);
    }
    if (stroke) draw(L.drawSvgPath(d, { ...base, borderColor: color(it.stroke), borderWidth: it.sw ?? 1, borderLineCap: it.cap === 'round' ? LineCapStyle.Round : LineCapStyle.Butt, ...(it.dash ? { borderDashArray: String(it.dash).split(/[ ,]+/).map(Number) } : {}) }));
  }
  return doc.save();
}
/** Letters Inter does not have (Arabic, Chinese, emoji) go in as a sharp picture. */
async function textPicture(L, doc, page, it, k, H) {
  const g = document.createElement('canvas').getContext('2d'), q = 6;
  const set = () => { g.font = `${it.b ? 700 : 400} ${it.size}px ${FONT}`; g.fillStyle = it.fill; g.textBaseline = 'alphabetic'; };
  set();
  const w = g.measureText(it.txt).width + 2, h = it.size * 1.6, c = g.canvas;
  c.width = Math.ceil(w * q); c.height = Math.ceil(h * q);
  g.scale(q, q); set(); g.globalAlpha = it.op ?? 1; g.fillText(it.txt, 1, it.size * 1.15);
  const img = await doc.embedPng(await (await new Promise(r => c.toBlob(r))).arrayBuffer());
  const rad = -(it.rot || 0) * Math.PI / 180, dx = -1 - (it.a === 'middle' ? (w - 2) / 2 : it.a === 'end' ? w - 2 : 0), dy = -(h - it.size * 1.15);
  page.drawImage(img, { x: it.x * k + (dx * Math.cos(rad) - dy * Math.sin(rad)) * k, y: H - it.y * k + (dx * Math.sin(rad) + dy * Math.cos(rad)) * k, width: w * k, height: h * k, rotate: L.radians(rad) });
}

// ─── The plotted values as a table ────────────────────────────────────────────

/** What the hints show, as rows: { head: [name, …], rows: [[…]] }. */
export function valueTable(sc, T, max = 3000) {
  const cols = [], rows = [], seen = new Map();
  for (const it of sc.items) {
    if (!it.tip || it.tip.t === T('Trend line')) continue;
    const { t, r = [] } = it.tip, key = r.length > 1 || it.cross ? `${t}\u0000${JSON.stringify(r.map(q => q.slice(0, 2)))}` : null;
    if (key && seen.has(key)) continue;
    if (key) seen.set(key, 1);
    // Bars of one group each have their own hint; they share a row.
    let row = r.length === 1 ? rows.find(q => q[0] === t && !q.whole && q[1 + cols.indexOf(r[0][0])] === undefined) : null;
    if (!row) { if (rows.length >= max) break; row = [t]; row.whole = r.length > 1; rows.push(row); }
    for (const [name, value] of r) { let i = cols.indexOf(name); if (i < 0) i = cols.push(name) - 1; row[i + 1] = value; }
  }
  return { head: ['', ...cols], rows: rows.map(r => ['', ...cols].map((_, i) => r[i] ?? '')) };
}
/** "1.234,5 €" back to a number for sorting. */
function sortKey(s, lang) {
  if (!/\d/.test(s)) return null;
  const dec = (1.5).toLocaleString(lang === 'en' ? 'en-US' : lang)[1];
  const m = /[-−]?[\d.,'’\s\u00a0\u202f]*\d/.exec(s); if (!m) return null;
  const v = parseFloat(m[0].replace('−', '-').replace(dec === ',' ? /[.\s\u00a0\u202f'’]/g : /[,\s\u00a0\u202f'’]/g, '').replace(',', '.'));
  return Number.isNaN(v) ? null : v;
}
/** Plain numbers, written so that Excel in the reader's language opens them as numbers. */
export function csvFile(sc, T, lang) {
  const comma = lang !== 'en', write = v => (typeof v === 'number' ? String(+v.toPrecision(12)).replace('.', comma ? ',' : '.') : v);
  let { head, rows } = sc.f ? { head: ['', ...sc.f.series.map(s => s.name)], rows: sc.f.cats.map((c, i) => [c.label, ...sc.f.series.map(s => s.v[i] ?? '')]) } : valueTable(sc, T);
  if (!sc.f) {
    const nums = head.map((_, i) => i > 0 && rows.every(r => !r[i] || /^[^\p{L}\d]*[-−]?[\d.,'’\s\u00a0\u202f]+[^\d]{0,8}$/u.test(r[i])));
    rows = rows.map(r => r.map((v, i) => (nums[i] && v ? sortKey(v, lang) ?? v : v)));
  }
  // A cell that starts like a formula must stay text in a spreadsheet.
  const q = v => { let s = write(v); if (typeof v === 'string' && /^[=+@\t-]/.test(s)) s = `'${s}`; return /[",;\n]/.test(s) && !(typeof v === 'number' && comma) ? `"${s.replace(/"/g, '""')}"` : s; };
  return enc(`\uFEFF${[head, ...rows].map(r => r.map(q).join(comma ? ';' : ',')).join('\r\n')}\r\n`);
}

// ─── Interactive web page ─────────────────────────────────────────────────────

/** Sorts a table by a click on its headings; runs inside the exported page. */
function sortable(table) {
  const body = table.tBodies[0], first = [...body.rows];
  let by = 0, down = false;
  [...table.tHead.rows[0].cells].forEach((th, i) => th.firstChild.addEventListener('click', () => {
    down = by === i ? !down : i > 0; by = i;
    const val = r => r.cells[i].dataset.v;
    const list = i ? [...first].sort((a, b) => { const x = val(a), y = val(b); if (x === undefined || y === undefined) return (x === undefined) - (y === undefined); return down ? y - x : x - y; }) : down ? [...first].reverse() : first;
    body.append(...list);
    [...th.parentNode.cells].forEach((c, k) => c.setAttribute('aria-sort', k === i ? (down ? 'descending' : 'ascending') : 'none'));
  }));
}

export async function htmlFile(sc, { title, lang, T, theme: th }) {
  const tab = valueTable(sc, T), css = await webFonts(), label = title || T('Chart');
  const cell = (s, i) => { const v = i ? sortKey(s, lang) : null; return `<${i ? 'td' : 'th scope="row"'}${v === null ? '' : ` data-v="${v}"`}>${esc(s)}</${i ? 'td' : 'th'}>`; };
  const table = tab.rows.length ? `<details><summary>${esc(T('Show the values as a table'))}</summary><div class="scroll"><table><thead><tr>${tab.head.map(h => `<th scope="col"><button type="button">${esc(h || T('Name'))}</button></th>`).join('')}</tr></thead><tbody>${tab.rows.map(r => `<tr>${r.map(cell).join('')}</tr>`).join('')}</tbody></table></div></details>` : '';
  const script = `(${live})(document.querySelector('.chart'),document.querySelector('.chart svg'));const table=document.querySelector('table');if(table)(${sortable})(table);`;
  return enc(`<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; img-src data:">
<title>${esc(label)}</title>
<style>${css}
body{margin:0;padding:clamp(8px,3vw,40px);background:${th.bg};color:${th.ink};font:15px/1.5 "Chart Inter",Inter,system-ui,sans-serif}
main{max-width:${Math.round(sc.w * 1.15)}px;margin:0 auto}
.chart{position:relative}.chart svg{display:block;width:100%;height:auto}[data-leg]{cursor:pointer}
details{margin-top:20px}summary{cursor:pointer;color:${th.ink2}}.scroll{overflow-x:auto;max-height:70vh}
table{border-collapse:collapse;margin-top:10px;font-size:14px;font-variant-numeric:tabular-nums}th,td{padding:6px 14px 6px 0;border-bottom:1px solid ${th.grid};text-align:right;white-space:nowrap}th:first-child{text-align:left}tbody th{font-weight:400}
thead th{position:sticky;top:0;background:${th.bg}}thead button{all:unset;cursor:pointer;font-weight:700}thead button:focus-visible{outline:2px solid ${th.base}}th[aria-sort=ascending] button::after{content:" ↑"}th[aria-sort=descending] button::after{content:" ↓"}
${LIVE_CSS}
@media print{details{display:none}}</style>
</head>
<body>
<main>
<div class="chart">${toSVG(sc, { live: true, label, fluid: true })}</div>
${table}
</main>
<script>${script.replace(/<\/(script)/gi, '<\\/$1')}</script>
</body>
</html>
`);
}
