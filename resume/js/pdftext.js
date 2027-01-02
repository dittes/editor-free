// pdftext.js
// Reads the text of a PDF as lines in reading order, together with what the eye uses to
// understand a resume: size, bold and italic, position, gaps, drawn bullet points and columns.
// parse.js turns these lines into resume data.

import { pdfjs } from './lib.js';
import { isHeading, isLabel, endsOpen } from './parse.js';

const SPLIT = 1.1;           // a gap wider than this (in font sizes) separates two pieces of a row
const ICON = /[\u0000-\u001f\ue000-\uf8ff\u200b-\u200f\ufeff]/g;
const DOT = /^(?:[•·▪●◦‣⁃∙○◆◇■□➢➤►▸▶✓✔❖*–—-]|[\ue000-\uf8ff]|o)$/u;

/** All lines of the document: first the main text of all pages, then the narrow side columns. */
export async function readLines(pdf, onProgress) {
  const main = [], side = [], pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const look = await appearance(page, tc.items).catch(() => ({ font: () => '', dots: [] }));
    pages.push({ no: i, h: page.view[3] - page.view[1], y0: page.view[1], segs: segments(tc.items, look, i) });
    page.cleanup();
    onProgress?.(i / pdf.numPages);
  }
  dropPageLabels(pages);
  for (const p of pages) arrange(p.segs, main, side);
  return [...main, ...side];
}

/** Real font names (they tell bold and italic) and the small filled shapes that serve as bullet points. */
async function appearance(page, items) {
  const { OPS } = await pdfjs(); // through lib.js: the publish step cannot bundle a literal path to it
  const list = await page.getOperatorList();
  const names = new Map(), dots = [], stack = [];
  for (const it of items) {
    if (!names.has(it.fontName)) names.set(it.fontName, (page.commonObjs.has(it.fontName) && page.commonObjs.get(it.fontName)?.name) || '');
  }
  let m = [1, 0, 0, 1, 0, 0];
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  list.fnArray.forEach((fn, i) => {
    const args = list.argsArray[i];
    if (fn === OPS.save) stack.push(m);
    else if (fn === OPS.restore) m = stack.pop() || m;
    else if (fn === OPS.transform) m = mul(m, args);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(m); if (args[0]) m = mul(m, args[0]); } else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() || m;
    else if (fn === OPS.constructPath && args[1].length < 200 && [OPS.fill, OPS.eoFill, OPS.stroke, OPS.closeStroke, OPS.fillStroke].includes(list.fnArray[i + 1])) {
      const [a, b, c, d] = extent(args[0], args[1], OPS), p = mul(m, [1, 0, 0, 1, a, b]), q = mul(m, [1, 0, 0, 1, c, d]);
      const w = Math.abs(p[4] - q[4]), h = Math.abs(p[5] - q[5]);
      if (w > 1 && w < 7 && h > 1 && h < 7 && Math.abs(w - h) < 1) dots.push({ x: Math.min(p[4], q[4]), y: (p[5] + q[5]) / 2 });
    }
  });
  return { font: name => names.get(name) || '', dots };
}

/** Letters set apart, "L E N A", are one word. */
const unspaced = s => (/^(?:\p{L} ){2,}\p{L}$/u.test(s.trim()) ? s.trim().replace(/ /g, '') : s);

/** The box around a drawn path: [x0, y0, x1, y1]. */
function extent(ops, v, OPS) {
  const xs = [], ys = [];
  let i = 0;
  const points = n => { for (; n > 0; n--) { xs.push(v[i++]); ys.push(v[i++]); } };
  for (const op of ops) {
    if (op === OPS.rectangle) { const [x, y, w, h] = v.slice(i, i + 4); i += 4; xs.push(x, x + w); ys.push(y, y + h); } else points({ [OPS.moveTo]: 1, [OPS.lineTo]: 1, [OPS.curveTo]: 3, [OPS.curveTo2]: 2, [OPS.curveTo3]: 2 }[op] || 0);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Pieces of text that stand together, without the wide gaps in between. */
function segments(items, look, page) {
  const rows = [], ways = [0, 0, 0, 0], way = ([a, b]) => (Math.abs(a) >= Math.abs(b) ? (a >= 0 ? 0 : 2) : b > 0 ? 1 : 3);
  for (const it of items) ways[way(it.transform)] += it.str.length;
  // A page that was scanned or saved sideways: turn it upright first
  const [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][ways.indexOf(Math.max(...ways))];
  const turn = ([a, b, c, d, x, y]) => [a * cos + b * sin, b * cos - a * sin, c * cos + d * sin, d * cos - c * sin, x * cos + y * sin, y * cos - x * sin];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const [a, b, c, d, x, y] = turn(it.transform);
    if (Math.abs(b) > Math.abs(a)) continue; // turned text, for example a name along the edge
    const size = Math.hypot(c, d) || it.height || 10, font = look.font(it.fontName).replace(/^[A-Z]{6}\+/, '');
    const part = { x, y, w: it.width || 0, str: unspaced(it.str.normalize('NFC').replace(/\u00a0/g, ' ')), size, bold: /bold|black|heavy|semibd|demi|extrabd|[-,]bd?$|cmbx|sfbx|bx\d+$|medi$/i.test(font), italic: /ital|obliq|slanted|cmti|cmsl|sfti|[-,]i$|[-,]bi$/i.test(font) };
    let row = null;
    for (let i = rows.length - 1; i >= 0 && i > rows.length - 60; i--) if (Math.abs(rows[i].y - y) < Math.min(rows[i].size, size) * 0.4) { row = rows[i]; break; }
    if (!row) rows.push(row = { y, size, parts: [] });
    row.parts.push(part);
    if (size > row.size) { row.size = size; row.y = y; }
  }
  const out = [];
  for (const r of rows) {
    r.parts.sort((a, b) => a.x - b.x);
    // Letters set apart one by one ("E X P E R I E N C E"): judge gaps by their usual width
    const single = r.parts.filter(p => p.str.trim().length === 1).length > r.parts.length * 0.7 && r.parts.length > 4;
    const gaps = r.parts.slice(1).map((p, i) => p.x - r.parts[i].x - r.parts[i].w).sort((a, b) => a - b), usual = single ? Math.max(0, gaps[gaps.length >> 1]) : 0;
    let seg = null;
    for (const p of r.parts) {
      const gap = seg ? p.x - seg.right : 0;
      if (seg && gap < -p.w * 0.8 && seg.text.endsWith(p.str)) continue; // the same text twice, to look bold
      if (!seg || gap > (SPLIT * p.size + usual) || (DOT.test(seg.text.trim()) && gap > 0.5)) { seg = { x: p.x, right: p.x, y: r.y, page, size: 0, text: '', runs: [] }; out.push(seg); } else if (gap > p.size * 0.15 + usual * 1.3 && !/\s$/.test(seg.text)) { seg.text += ' '; seg.runs[seg.runs.length - 1].text += ' '; }
      const last = seg.runs[seg.runs.length - 1];
      if (last && last.bold === p.bold && last.italic === p.italic && Math.abs(last.size - p.size) < 0.6) last.text += p.str;
      else seg.runs.push({ text: p.str, bold: p.bold, italic: p.italic, size: p.size });
      seg.text += p.str;
      seg.right = Math.max(seg.right, p.x + p.w);
    }
  }
  return clean(out, sin || cos < 0 ? [] : look.dots);
}

/** Bullets become a flag of the text they belong to; icons go. */
function clean(segs, dots) {
  const out = [], marks = [];
  for (const s of segs) {
    s.size = Math.max(...s.runs.filter(r => r.text.trim().length > 1 || s.text.length < 3 || s.runs.length < 2).map(r => r.size), 0) || s.runs[0].size;
    if (DOT.test(s.text.trim())) { marks.push({ x: s.x, y: s.y, own: true }); continue; }
    const lead = s.text.match(/^\s*([•▪●◦‣⁃∙○◆◇■□➢➤►▸▶✓✔❖\uf0a7\uf0b7\uf0d8\uf0fc]|[·*–—-](?=\s))\s*(?=\S)/u);
    if (lead && !/^[○●•]+$/.test(s.text.replace(/\s/g, ''))) { s.bullet = true; cut(s, lead[0].length); }
    if (new RegExp(`^\\s*${ICON.source}`, 'u').test(s.text)) s.icon = true;
    // Icons stand before contact details; they separate them from each other
    for (const r of s.runs) r.text = r.text.replace(ICON, ' | ');
    s.text = s.text.replace(ICON, ' | ').replace(/^[\s|]+|[\s|]+$/g, '').replace(/\s+/g, ' ').replace(/\|(?: \|)+/g, '|');
    if (s.text) out.push(s);
  }
  for (const s of out) {
    const near = (d, up) => d.x < s.x && s.x - d.x < s.size * 3 && d.y - s.y > -s.size * up && d.y - s.y < s.size * 0.75;
    if (dots.some(d => near(d, 0.05)) || marks.some(d => near(d, 0.3))) s.bullet = true;
    s.bold = weight(s, 'bold'); s.italic = weight(s, 'italic');
  }
  return out;
}
function cut(s, n) { s.text = s.text.slice(n); for (const r of s.runs) { const k = Math.min(n, r.text.length); r.text = r.text.slice(k); n -= k; if (!n) break; } s.runs = s.runs.filter(r => r.text); }
const weight = (s, key) => s.runs.filter(r => r[key]).reduce((a, r) => a + r.text.trim().length, 0) > s.text.length * 0.5;

/** Page numbers, and lines repeated at the top or bottom of every page. */
function dropPageLabels(pages) {
  const seen = new Map(), key = (s, p) => `${Math.round(s.y - p.y0)}:${s.text.replace(/\d+/g, '#')}`;
  const edge = (s, p) => s.y - p.y0 < p.h * 0.08 || s.y - p.y0 > p.h * 0.92;
  for (const p of pages) for (const s of p.segs) if (edge(s, p)) seen.set(key(s, p), (seen.get(key(s, p)) || 0) + 1);
  for (const p of pages) {
    p.segs = p.segs.filter(s => !(edge(s, p) && (((p.no > 1 || s.y - p.y0 < p.h / 2) && seen.get(key(s, p)) > 1)
      || /^(?:(?:page|seite|página|pagina|strana|strona|s\.|p\.)\s*)?\d{1,2}(?:\s*(?:\/|of|von|de|sur|z|ze|-)\s*\d{1,2})?$/i.test(s.text) || /^(last updated|stand:)/i.test(s.text))));
  }
}

const chars = list => list.reduce((a, s) => a + s.text.length, 0);

/** Split a page into its columns; rows of a table ("2019 – 2021 | Engineer") stay together. */
function arrange(segs, main, side, depth = 0) {
  if (!segs.length) return;
  segs.sort((a, b) => b.y - a.y || a.x - b.x);
  const found = depth < 6 ? gutters(segs) : [];
  const cols = found.find(g => g.cols);
  if (cols) {
    const { top, bottom, x } = cols, mid = segs.filter(s => s.y <= top && s.y >= bottom);
    const L = mid.filter(s => s.x < x), R = mid.filter(s => s.x >= x);
    arrange(segs.filter(s => s.y > top), main, side, depth + 1);
    const into = (part, to) => { const at = to.length; arrange(part, to, side, depth + 1); if (to[at] && cols.heads) to[at].column = true; };
    const narrow = cols.heads && chars(L) < chars(R) ? L : R;
    if (!cols.heads) { into(L, main); into(R, main); } else { into(narrow === L ? R : L, main); into(narrow, side); }
    arrange(segs.filter(s => s.y < bottom), main, side, depth + 1);
    return;
  }
  const label = found.find(g => g.label === 'left');
  if (label) joinLabels(segs, label);
  emit(segs, main);
}

/** Vertical strips without any text, best first. */
function gutters(segs) {
  const height = segs[0].y - segs[segs.length - 1].y, out = [], xs = [...new Set(segs.map(s => Math.floor(s.x) - 2))];
  for (const x of xs) {
    let run = [];
    const close = () => {
      const L = run.filter(s => s.x < x), R = run.filter(s => s.x >= x);
      if (L.length > 2 && R.length > 2 && Math.min(chars(L), chars(R)) > 25) out.push(judge(x, run, L, R, height));
      run = [];
    };
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].x < x && segs[i].right > x - 4) { const y = segs[i].y; while (run.length && run[run.length - 1].y - y < 1) run.pop(); close(); while (segs[i + 1] && y - segs[i + 1].y < 1) i++; } else run.push(segs[i]);
    }
    close();
  }
  return out.sort((a, b) => b.heads - a.heads || b.score - a.score);
}

function judge(x, run, L, R, page) {
  const g = { x, top: run[0].y, bottom: run[run.length - 1].y, score: Math.min(chars(L), chars(R)), heads: false, cols: false, label: '' };
  const share = (list, f) => list.filter(f).length / list.length, same = (a, list) => list.some(b => Math.abs(a.y - b.y) < a.size * 0.4);
  const isH = s => isHeading(s.text), hL = L.some(isH), hR = R.some(isH);
  const tag = s => isH(s) || isLabel(s.text);
  // Side by side on the page at all? Otherwise it is only an indent
  const overlap = Math.min(L[0].y, R[0].y) - Math.max(L[L.length - 1].y, R[R.length - 1].y);
  if (overlap < L[0].size * 3) return g;
  const pair = L.some(a => !isH(a) && isLabel(a.text) && R.some(b => isLabel(b.text) && Math.abs(a.y - b.y) < 2)) && !hR;
  if (pair) g.label = ''; else if (!(hL && hR) && share(L, s => same(s, R)) > 0.9 && share(R, s => same(s, L)) > 0.7) g.label = 'left';
  else if (share(L, tag) >= 0.6 || (share(L, s => tag(s) || s.text.length < 30) > 0.95 && share(L, tag) > 0.3 && !hR)) g.label = 'left';
  else if (share(R, tag) >= 0.6) g.label = 'right';
  else if (!hL && !hR && share(L, s => same(s, R)) > 0.7 && share(R, s => same(s, L)) > 0.4) g.label = 'left';
  else if (!hR && share(R, s => same(s, L)) > 0.8 && chars(R) / R.length < 30) g.label = 'right';
  if (!g.label) {
    g.cols = true;
    g.heads = (hL && hR) || ((hL || hR) && overlap > page * 0.5);
    if (!g.heads && (hL || hR)) {
      // Two entries side by side in one section: only as far as they stand beside each other
      const [few, many] = hL ? [R, L] : [L, R], start = few[0].y + 1;
      const next = many.find(s => s.y < start - 2 && isH(s)), end = Math.max(few[few.length - 1].y, next ? next.y + 1 : -Infinity);
      const beside = many.filter(s => s.y <= start && s.y >= end);
      // Row by row ("German    Fluent") it is one table, not two columns
      Object.assign(g, { top: start, bottom: end, cols: beside.length > 0 && (pair || share(beside, s => same(s, few)) < 0.8) });
    }
  }
  return g;
}

/** A label on the left that needs several lines ("2019 –" / "2021", "Work" / "experience", a place below the dates) goes with its first line. */
function joinLabels(segs, { x, top, bottom }) {
  let prev = null;
  for (const s of [...segs]) {
    if (s.x >= x || s.y > top || s.y < bottom) continue;
    const near = prev && prev.last - s.y < s.size * 1.9 && prev.page === s.page;
    if (near && (endsOpen(prev.text) || (!isHeading(prev.text) && isHeading(`${prev.text} ${s.text}`)))) { prev.text += ` ${s.text}`; prev.runs.push({ text: ' ' }, ...s.runs); prev.last = s.y; segs.splice(segs.indexOf(s), 1); continue; }
    if (near && isLabel(prev.text) && !isHeading(prev.text) && !isHeading(s.text) && !/\d{4}/.test(s.text)) { s.y = prev.y; s.place = true; prev.last -= s.size * 1.4; continue; }
    s.last = s.y; prev = s;
    // Set a little lower than the line it belongs to
    if (isLabel(s.text) && !segs.some(o => o.x >= x && Math.abs(o.y - s.y) < s.size * 0.4)) {
      const over = segs.filter(o => o.x >= x && o.y > s.y && o.y - s.y < s.size * 2.6 && !o.bullet && (o.bold || o.runs[0].bold)).pop();
      if (over) s.y = over.y;
    }
  }
}

function emit(segs, out) {
  const rows = [];
  segs.sort((a, b) => b.y - a.y || a.x - b.x);
  for (const s of segs) {
    const row = rows[rows.length - 1];
    // Pieces beside each other may stand a little higher or lower
    const reach = row && (row.segs.every(o => s.x > o.right + 2 || s.right < o.x - 2) ? 0.55 : 0.4);
    if (row && Math.abs(row.y - s.y) < Math.min(s.size, row.segs[0].size) * reach) row.segs.push(s); else rows.push({ y: s.y, segs: [s] });
  }
  const edge = Math.max(...segs.map(s => s.right));
  for (const r of rows) {
    r.segs.sort((a, b) => a.x - b.x);
    // A heading beside its text becomes a line of its own
    const parts = r.segs.length > 1 && isHeading(r.segs[0].text) ? [[r.segs[0]], r.segs.slice(1)] : [r.segs];
    for (const p of parts) out.push({ text: p.map(s => s.text).join(' | '), segs: p, x: p[0].x, right: p[p.length - 1].right, edge, y: r.y, page: p[0].page, size: Math.max(...p.map(s => s.size)), bold: p[0].bold, icon: !!p[0].icon, bullet: !!p[0].bullet || (p.length > 1 && !!p[1].bullet && isLabel(p[0].text) === false && p[0].text.length < 2) });
  }
}
