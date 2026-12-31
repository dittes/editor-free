// sheet.js
// The handwriting sheet: a page to print, fill in by hand and photograph or scan.
// Four corner marks give the position, a row of squares between the upper two gives
// the page number. What stands in which box is fixed for good, so a sheet that was
// printed long ago still works. Never change PAGES or the measures: add pages instead.

import { pdfLib } from './lib.js';
import { traceMask, transform, bounds, fixDirections, roundContours, area } from './outline.js';

/** Page number → [id, label, characters]. */
export const PAGES = {
  1: ['letters', 'Letters, digits and punctuation', 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,;:!?\'"()-/&@+=%€'],
  2: ['west', 'Special letters, accents and quotes', '´`^¨~ˇ°¸˛˝˙˘‘’‹›–—•…ßẞÆæŒœØøŁłĐđÞþÐðıŋ¡¿*<>[]{}|\\_§£¥¢©®™·×÷−±½¼¾²³¹µ$#'],
  3: ['greek', 'Greek', 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρσςτυφχψω΄·'],
  4: ['cyrillic', 'Cyrillic', 'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюяІіЇїЄєҐґ'],
};

// Millimetres on A4, measured from the upper left corner of the page
const W = 210, H = 297, MARK = 9, MX = [16, 194], MY = [16, 281];
const COLS = 8, ROWS = 10, GX = 15, GY = 28, CW = 22.5, CH = 24;
const BASE = 17.6, CAP = 11.6, XH = 8.2;                    // baseline from the top of a box, letter heights
const CODE_X = 40, CODE_STEP = 8, CODE = 4.5;               // 1, four bits of the page number, parity, 0, 1
const codeOf = n => { const b = [n & 8, n & 4, n & 2, n & 1].map(v => (v ? 1 : 0)); return [1, ...b, b.reduce((a, v) => a ^ v, 1), 0, 1]; };
const cellAt = i => [GX + (i % COLS) * CW, GY + Math.floor(i / COLS) * CH];
const chars = n => [...PAGES[n][2]];

// ─── Printing ─────────────────────────────────────────────────────────────────

/** A small picture of a character in the system's own font, so that every script has a label. */
async function labelImage(pdf, ch) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const ctx = cv.getContext('2d');
  ctx.font = '600 44px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#8a8f99';
  ctx.fillText(ch, 32, 46);
  return pdf.embedPng(cv.toDataURL('image/png'));
}

/** text: { title, steps } in the user's language. Returns PDF bytes. */
export async function sheetPDF(pages, text) {
  const P = await pdfLib(), pdf = await P.PDFDocument.create(), mm = 72 / 25.4;
  pdf.setTitle(text.title);
  const black = P.rgb(0, 0, 0), line = P.rgb(0.84, 0.86, 0.9), guide = P.rgb(0.8, 0.9, 1);
  const note = document.createElement('canvas');
  for (const n of pages) {
    const page = pdf.addPage([W * mm, H * mm]);
    const rect = (x, y, w, h, color) => page.drawRectangle({ x: x * mm, y: (H - y - h) * mm, width: w * mm, height: h * mm, color });
    const stroke = (x0, y0, x1, y1, color, thickness = 0.4) => page.drawLine({ start: { x: x0 * mm, y: (H - y0) * mm }, end: { x: x1 * mm, y: (H - y1) * mm }, color, thickness });
    for (const x of MX) for (const y of MY) {
      rect(x - MARK / 2, y - MARK / 2, MARK, MARK, black);
      rect(x - MARK * 5 / 14, y - MARK * 5 / 14, MARK * 5 / 7, MARK * 5 / 7, P.rgb(1, 1, 1));
      rect(x - MARK * 3 / 14, y - MARK * 3 / 14, MARK * 3 / 7, MARK * 3 / 7, black);
    }
    codeOf(n).forEach((b, i) => { if (b) rect(CODE_X + i * CODE_STEP - CODE / 2, MY[0] - CODE / 2, CODE, CODE, black); });
    note.width = 1000; note.height = 150;
    const ctx = note.getContext('2d');
    ctx.fillStyle = '#5b606b'; ctx.font = '600 30px system-ui, sans-serif'; ctx.textBaseline = 'top';
    wrapText(ctx, text.steps, 980, 36);
    page.drawImage(await pdf.embedPng(note.toDataURL('image/png')), { x: 104 * mm, y: (H - MY[0] - 5.6) * mm, width: 82 * mm, height: 12.3 * mm });
    const list = chars(n);
    for (let i = 0; i < list.length; i++) {
      const [x, y] = cellAt(i);
      for (const g of [BASE, BASE - XH, BASE - CAP]) stroke(x + 1, y + g, x + CW - 1, y + g, guide, g === BASE ? 0.7 : 0.35);
      stroke(x, y, x + CW, y, line); stroke(x, y + CH, x + CW, y + CH, line); stroke(x, y, x, y + CH, line); stroke(x + CW, y, x + CW, y + CH, line);
      page.drawImage(await labelImage(pdf, list[i]), { x: (x + 0.4) * mm, y: (H - y - 4.4) * mm, width: 4.2 * mm, height: 4.2 * mm });
    }
  }
  return pdf.save();
}
function wrapText(ctx, text, width, lh) {
  let line = '', y = 0;
  for (const w of text.split(' ')) { if (line && ctx.measureText(`${line} ${w}`).width > width) { ctx.fillText(line, 0, y); line = w; y += lh; } else line = line ? `${line} ${w}` : w; }
  ctx.fillText(line, 0, y);
}

// ─── Reading a photo or scan ──────────────────────────────────────────────────

function pixels(bmp, side) {
  const k = Math.min(1, side / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(bmp, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
  // Blue ink is as good as black, so take the darkest of red and green.
  for (let i = 0; i < g.length; i++) g[i] = Math.min(px[i * 4], px[i * 4 + 1], (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / 3);
  return { w, h, g };
}

/** Dark connected areas after comparing every pixel with its surroundings. */
function blobs({ w, h, g }) {
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += g[y * w + x]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row; } }
  const r = Math.round(Math.max(w, h) / 24), dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    const mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    dark[y * w + x] = g[y * w + x] < mean * 0.72 ? 1 : 0;
  }
  const out = [], stack = new Int32Array(w * h);
  for (let s = 0; s < dark.length; s++) {
    if (dark[s] !== 1) continue;
    let top = 0, n = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = s; dark[s] = 2;
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w;
      n++; sx += x; sy += y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const j of [x && i - 1, x < w - 1 && i + 1, y && i - w, y < h - 1 && i + w]) if (j !== false && dark[j] === 1) { dark[j] = 2; stack[top++] = j; }
    }
    if (n > 20) out.push({ n, x: sx / n, y: sy / n, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return out;
}

/** Centres of the four ring-shaped corner marks, or null. */
function findMarks(img) {
  const all = blobs(img), max = Math.max(img.w, img.h);
  const rings = [];
  for (const a of all) {
    if (a.w < 8 || a.w > max / 8 || a.w / a.h < 0.6 || a.w / a.h > 1.65 || a.n / (a.w * a.h) > 0.72) continue;
    const s = (a.w + a.h) / 2;
    const core = all.find(b => b !== a && b.w > s * 0.25 && b.w < s * 0.65 && b.h > s * 0.25 && b.h < s * 0.65 && Math.hypot(a.x - b.x, a.y - b.y) < s * 0.13);
    if (core) rings.push({ x: (a.x + core.x) / 2, y: (a.y + core.y) / 2, s });
  }
  if (rings.length < 4) return null;
  // Of all candidates, the four of about one size that span the largest area
  let best = null;
  const list = rings.sort((a, b) => b.s - a.s).slice(0, 12);
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) for (let c = b + 1; c < list.length; c++) for (let d = c + 1; d < list.length; d++) {
    const q = [list[a], list[b], list[c], list[d]];
    if (q[0].s > q[3].s * 1.9) continue;
    const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4;
    q.sort((p, r) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(r.y - cy, r.x - cx));
    let ar = 0; q.forEach((p, i) => { const r = q[(i + 1) % 4]; ar += p.x * r.y - r.x * p.y; });
    if (!best || ar > best.ar) best = { ar, q };
  }
  return best && best.q;
}

/** Projective map that takes the four from-points to the four to-points: (x, y) → [X, Y]. */
function homography(from, to) {
  const A = [];
  from.forEach(([x, y], i) => { const [X, Y] = to[i]; A.push([x, y, 1, 0, 0, 0, -x * X, -y * X, X], [0, 0, 0, x, y, 1, -x * Y, -y * Y, Y]); });
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    if (Math.abs(A[c][c]) < 1e-12) return null;
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k]; }
  }
  const v = A.map((r, i) => r[8] / r[i]);
  return (x, y) => { const d = v[6] * x + v[7] * y + 1; return [(v[0] * x + v[1] * y + v[2]) / d, (v[3] * x + v[4] * y + v[5]) / d]; };
}

const PX = 14;                                              // pixels per millimetre when a box is cut out

/**
 * Read a filled-in sheet. Returns { page, cells: [{ ch, ink, w, h }] } with ink 0–255 per pixel,
 * or null when the picture shows no sheet.
 */
export async function readSheet(file) {
  const bmp = await createImageBitmap(file);
  const small = pixels(bmp, 1500), marks = findMarks(small);
  if (!marks) { bmp.close(); return null; }
  const img = pixels(bmp, 4200), k = img.w / small.w;
  bmp.close();
  const at = (x, y) => {
    x = Math.max(0, Math.min(img.w - 1.001, x)); y = Math.max(0, Math.min(img.h - 1.001, y));
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, o = j * img.w + i, g = img.g;
    return (g[o] * (1 - fx) + g[o + 1] * fx) * (1 - fy) + (g[o + img.w] * (1 - fx) + g[o + img.w + 1] * fx) * fy;
  };
  const corners = [[MX[0], MY[0]], [MX[1], MY[0]], [MX[1], MY[1]], [MX[0], MY[1]]];
  for (let turn = 0; turn < 4; turn++) {
    const map = homography(corners, corners.map((_, i) => { const p = marks[(i + turn) % 4]; return [(p.x + 0.5) * k - 0.5, (p.y + 0.5) * k - 0.5]; }));
    if (!map) continue;
    const level = (x, y) => { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += at(...map(x + i, y + j)); return s / 9; };
    const bits = Array.from({ length: 8 }, (_, i) => { const x = CODE_X + i * CODE_STEP; return level(x, MY[0]) < (level(x - CODE_STEP / 2, MY[0]) + level(x + CODE_STEP / 2, MY[0])) / 2 * 0.65 ? 1 : 0; });
    const n = Object.keys(PAGES).find(p => codeOf(+p).join() === bits.join());
    if (!n) continue;
    const list = chars(+n), top = 4.6, side = 0.9, bottom = 0.8;
    const cells = list.map((ch, i) => {
      const [x, y] = cellAt(i), w = Math.round((CW - side * 2) * PX), h = Math.round((CH - top - bottom) * PX), raw = new Float32Array(w * h);
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) raw[r * w + c] = at(...map(x + side + (c + 0.5) / PX, y + top + (r + 0.5) / PX));
      return { ch, w, h, ink: inkOf(raw, w, h) };
    });
    return { page: +n, cells };
  }
  return null;
}

/** Darkness relative to the paper around it, so that shadows on a photo do not matter. */
function inkOf(raw, w, h) {
  const T = 28, gw = Math.ceil(w / T), gh = Math.ceil(h / T), paper = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const v = [];
    for (let y = gy * T; y < Math.min(h, (gy + 1) * T); y += 2) for (let x = gx * T; x < Math.min(w, (gx + 1) * T); x += 2) v.push(raw[y * w + x]);
    v.sort((a, b) => a - b);
    paper[gy * gw + gx] = v[Math.floor(v.length * 0.85)];
  }
  const all = [...paper].sort((a, b) => a - b), typical = all[Math.floor(all.length * 0.7)];
  for (let i = 0; i < paper.length; i++) paper[i] = Math.max(paper[i], typical * 0.75);   // a tile full of ink is not dark paper
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = Math.max(0, Math.min(gw - 1.001, x / T - 0.5)), fy = Math.max(0, Math.min(gh - 1.001, y / T - 0.5)), i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j;
    const o = j * gw + i, p = (paper[o] * (1 - a) + paper[o + 1] * a) * (1 - b) + (paper[o + gw] * (1 - a) + paper[o + gw + 1] * a) * b;
    out[y * w + x] = Math.max(0, Math.min(255, (1 - raw[y * w + x] / p) * 255));
  }
  return out;
}

/** One box as contours in font units, standing on the baseline as written. Empty when nothing was written. */
export function cellContours(cell, metrics, { level = 0.36, outerCW = true } = {}) {
  const { w, h, ink } = cell, k = metrics.capHeight / (CAP * PX);
  const cs = traceMask(ink, w, h, { level: Math.round(level * 255), error: 1.1, minArea: 26, corner: 62 });
  const base = h - (BASE - 4.6) * PX;                         // baseline above the lower edge of the cut-out
  // Specks far away from the writing are dust
  const total = cs.reduce((s, c) => s + Math.max(0, Math.abs(area(c))), 0);
  if (total < 60) return [];
  const out = roundContours(transform(cs, [k, 0, 0, k, 0, -base * k])).filter(c => Math.abs(area(c)) > 60);
  const b = bounds(out);
  return b ? fixDirections(transform(out, [1, 0, 0, 1, -b.x0, 0]), outerCW) : [];
}
