// formats.js
// Palette files in and out: code (CSS, SCSS, Tailwind, JSON, design tokens), Adobe .ase and
// .aco, GIMP .gpl, plain lists, and the swatch sheet as SVG, PNG and PDF.

import { contrast, formatColor, findColors, parseColor, hexToRgb, rgbToHex, labToRgb, cmykToRgb, hsvToRgb, rgbToHsv, scale, STEPS, inkOn, rgbToOklab, oklabToRgb } from './color.js';
import { pdfLib, fontkit, monoFont } from './lib.js';

export const stem = name => String(name || 'palette').replace(/\.[a-z0-9]{1,8}$/i, '') || 'palette';
export const safe = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'palette';

/** Variable names: the user's own colour names, otherwise color-1, color-2 … Always unique, with shades also name-50 … name-950. */
export function varNames(doc, shades = false) {
  const used = new Set(), all = n => (shades ? [n, ...STEPS.map(s => `${n}-${s}`)] : [n]);
  return doc.colors.map((c, i) => {
    let base = c.name ? safe(c.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') : '';
    if (!base || /^\d/.test(base)) base = `color-${base || i + 1}`;
    let n = base, k = 2;
    while (all(n).some(x => used.has(x))) n = `${base}-${k++}`;
    all(n).forEach(x => used.add(x));
    return n;
  });
}

// ─── Code ─────────────────────────────────────────────────────────────────────

/** [name, hex] rows; with shades every colour becomes name-50 … name-950. */
function rows(doc, shades, names = varNames(doc, shades)) {
  return doc.colors.flatMap((c, i) => [[names[i], c.hex], ...(shades ? scale(c.hex).colors.map((h, k) => [`${names[i]}-${STEPS[k]}`, h]) : [])]);
}
const q = JSON.stringify;

export const CODE = {
  css: { label: 'CSS variables', ext: 'css', mime: 'text/css', shades: true, fmt: true,
    make: (d, o) => `:root {\n${rows(d, o.shades).map(([n, h]) => `  --${n}: ${formatColor(h, o.fmt)};`).join('\n')}\n}\n` },
  scss: { label: 'SCSS variables', ext: 'scss', mime: 'text/x-scss', shades: true, fmt: true,
    make: (d, o) => `${rows(d, o.shades).map(([n, h]) => `$${n}: ${formatColor(h, o.fmt)};`).join('\n')}\n` },
  tailwind: { label: 'Tailwind CSS theme', ext: 'css', mime: 'text/css', shades: true, fmt: true,
    make: (d, o) => `@theme {\n${rows(d, o.shades).map(([n, h]) => `  --color-${n.replace(/^color-/, 'palette-')}: ${formatColor(h, o.fmt)};`).join('\n')}\n}\n` },
  json: { label: 'JSON', ext: 'json', mime: 'application/json', shades: true, fmt: true,
    make: (d, o) => `{\n${rows(d, o.shades).map(([n, h]) => `  ${q(n)}: ${q(formatColor(h, o.fmt))}`).join(',\n')}\n}\n` },
  tokens: { label: 'Design tokens', ext: 'tokens.json', mime: 'application/json', shades: true,
    make: (d, o) => `${JSON.stringify({ color: { $type: 'color', ...Object.fromEntries(rows(d, o.shades).map(([n, h]) => [n, { $value: { colorSpace: 'srgb', components: hexToRgb(h).map(v => +v.toFixed(4)), hex: h.toLowerCase() } }])) } }, null, 2)}\n` },
  text: { label: 'Plain list', ext: 'txt', mime: 'text/plain', shades: true, fmt: true,
    make: (d, o) => `${rows(d, o.shades).map(([, h]) => formatColor(h, o.fmt)).join('\n')}\n` },
  gpl: { label: 'GIMP, Inkscape and Krita (.gpl)', ext: 'gpl', mime: 'application/x-gimp-palette', shades: true,
    make: (d, o) => `GIMP Palette\nName: ${stem(d.name)}\nColumns: ${o.shades ? 12 : Math.min(d.colors.length, 16)}\n#\n${rows(d, o.shades, d.colors.map(c => d.label(c))).map(([n, h]) => `${hexToRgb(h).map(v => String(Math.round(v * 255)).padStart(3)).join(' ')}\t${n}`).join('\n')}\n` },
};

// ─── Adobe Swatch Exchange and Photoshop swatches ─────────────────────────────

class Writer {
  constructor() { this.b = []; }
  u8(...v) { this.b.push(...v); }
  u16(v) { this.b.push(v >> 8 & 255, v & 255); }
  u32(v) { this.b.push(v >>> 24, v >> 16 & 255, v >> 8 & 255, v & 255); }
  f32(v) { const d = new DataView(new ArrayBuffer(4)); d.setFloat32(0, v); for (let i = 0; i < 4; i++) this.b.push(d.getUint8(i)); }
  str(s) { for (let i = 0; i < s.length; i++) this.u16(s.charCodeAt(i)); this.u16(0); }
  ascii(s) { for (const c of s) this.b.push(c.charCodeAt(0)); }
  get bytes() { return new Uint8Array(this.b); }
}
const nameOf = (doc, c) => c.name || `${doc.label(c)} ${c.hex}`;

export function toASE(doc) {
  const w = new Writer();
  w.ascii('ASEF'); w.u16(1); w.u16(0); w.u32(doc.colors.length + 2);
  const block = (type, fill) => { const b = new Writer(); fill(b); w.u16(type); w.u32(b.b.length); w.b.push(...b.b); };
  const title = stem(doc.name);
  block(0xc001, b => { b.u16(title.length + 1); b.str(title); });
  for (const c of doc.colors) {
    block(0x0001, b => { const n = nameOf(doc, c); b.u16(n.length + 1); b.str(n); b.ascii('RGB '); hexToRgb(c.hex).forEach(v => b.f32(v)); b.u16(0); });
  }
  block(0xc002, () => {});
  return w.bytes;
}

export function toACO(doc) {
  const w = new Writer();
  for (const v of [1, 2]) {
    w.u16(v); w.u16(doc.colors.length);
    for (const c of doc.colors) {
      w.u16(0); hexToRgb(c.hex).forEach(x => w.u16(Math.round(x * 255) * 257)); w.u16(0);
      if (v === 2) { const n = nameOf(doc, c); w.u32(n.length + 1); w.str(n); }
    }
  }
  return w.bytes;
}

function readASE(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = [];
  let p = 12;
  while (p + 6 <= d.byteLength) {
    const type = d.getUint16(p), len = d.getUint32(p + 2), end = p + 6 + len;
    if (type === 1 && end <= d.byteLength) {
      let i = p + 6;
      const n = d.getUint16(i); i += 2;
      let name = '';
      for (let k = 0; k < n; k++, i += 2) { const c = d.getUint16(i); if (c) name += String.fromCharCode(c); }
      const model = String.fromCharCode(...bytes.subarray(i, i + 4)).trim(); i += 4;
      const f = k => d.getFloat32(i + k * 4);
      const rgb = model === 'RGB' ? [f(0), f(1), f(2)] : model === 'CMYK' ? cmykToRgb([f(0), f(1), f(2), f(3)]) : model === 'LAB' ? labToRgb([f(0) * 100, f(1), f(2)]) : model === 'Gray' ? [f(0), f(0), f(0)] : null;
      if (rgb) out.push({ hex: rgbToHex(rgb), name });
    }
    p = end;
  }
  return out;
}

function readACO(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const read = (p, v) => {
    const n = d.getUint16(p + 2), out = [];
    p += 4;
    for (let i = 0; i < n && p + 10 <= d.byteLength; i++) {
      const sp = d.getUint16(p), [a, b, c, e] = [2, 4, 6, 8].map(o => d.getUint16(p + o));
      const s16 = x => (x > 32767 ? x - 65536 : x);
      p += 10;
      let name = '';
      if (v === 2) { const len = d.getUint32(p); p += 4; for (let k = 0; k < len; k++, p += 2) { const ch = d.getUint16(p); if (ch) name += String.fromCharCode(ch); } }
      const rgb = sp === 0 ? [a / 65535, b / 65535, c / 65535] : sp === 1 ? hsvToRgb({ h: a / 65535 * 360, s: b / 65535, v: c / 65535 })
        : sp === 2 ? cmykToRgb([a, b, c, e].map(x => 1 - x / 65535)) : sp === 7 ? labToRgb([a / 100, s16(b) / 100, s16(c) / 100]) : sp === 8 ? Array(3).fill(1 - a / 10000) : null;
      if (rgb) out.push({ hex: rgbToHex(rgb), name });
    }
    return { out, p };
  };
  const one = read(0, 1);
  if (one.p + 4 < d.byteLength && d.getUint16(one.p) === 2) { const two = read(one.p, 2).out; if (two.length) return two; }
  return one.out;
}

// ─── Procreate ────────────────────────────────────────────────────────────────

/** .swatches: a zip file with Swatches.json, colours as hue, saturation and brightness from 0 to 1, 30 at most. */
export const PROCREATE_MAX = 30;
export function toSwatches(doc) {
  const swatches = doc.colors.slice(0, PROCREATE_MAX).map(c => { const { h, s, v } = rgbToHsv(hexToRgb(c.hex)); return { hue: h / 360, saturation: s, brightness: v, alpha: 1, colorSpace: 0 }; });
  const data = new TextEncoder().encode(JSON.stringify([{ name: stem(doc.name), swatches }])), file = 'Swatches.json';
  let crc = -1;
  for (const b of data) { crc ^= b; for (let k = 0; k < 8; k++) crc = crc >>> 1 ^ (crc & 1 ? 0xedb88320 : 0); }
  // One stored file: local header, data, directory, end record (little endian)
  const w = new Writer(), le = (v, n) => { for (let i = 0; i < n; i++) w.u8(v >>> 8 * i & 255); };
  const head = () => { le(20, 2); le(0x800, 2); le(0, 2); le(0, 2); le(0x21, 2); le(~crc >>> 0, 4); le(data.length, 4); le(data.length, 4); le(file.length, 2); le(0, 2); };
  le(0x04034b50, 4); head(); w.ascii(file); for (const b of data) w.u8(b);
  const dir = w.b.length;
  le(0x02014b50, 4); le(20, 2); head(); le(0, 2); le(0, 2); le(0, 2); le(0, 4); le(0, 4); w.ascii(file);
  const size = w.b.length - dir;
  le(0x06054b50, 4); le(0, 4); le(1, 2); le(1, 2); le(size, 4); le(dir, 4); le(0, 2);
  return w.bytes;
}

export async function readSwatches(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && d.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip file');
  for (let p = d.getUint32(end + 16, true), n = d.getUint16(end + 10, true); n > 0; n--) {
    const len = d.getUint16(p + 28, true), name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + len));
    if (/(^|\/)Swatches\.json$/i.test(name)) {
      const at = d.getUint32(p + 42, true), from = at + 30 + d.getUint16(at + 26, true) + d.getUint16(at + 28, true), raw = bytes.subarray(from, from + d.getUint32(p + 20, true));
      const text = d.getUint16(p + 10, true) ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : new TextDecoder().decode(raw);
      const json = JSON.parse(text), sets = Array.isArray(json) ? json : [json];
      return { name: String(sets[0]?.name || ''), colors: sets.flatMap(s => s.swatches || []).filter(c => c && Number.isFinite(c.hue)).map(c => ({ hex: rgbToHex(hsvToRgb({ h: c.hue * 360 % 360, s: c.saturation, v: c.brightness })), name: '' })) };
    }
    p += 46 + len + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  throw new Error('no swatches inside');
}

const readGPL = text => text.split(/\r?\n/).map(l => l.match(/^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/)).filter(Boolean)
  .map(m => ({ hex: rgbToHex(m.slice(1, 4).map(v => +v / 255)), name: /^(untitled)?$/i.test((m[4] || '').trim()) ? '' : m[4].trim() }));

export const TEXT_EXT = /\.(css|scss|sass|less|txt|csv|json|gpl|svg|html?|xml|js|ts|md|palette)$/i;
export const PALETTE_EXT = /\.(ase|aco|swatches|palette|gpl|css|scss|sass|less|txt|csv|json|svg|html?|xml|js|ts|md)$/i;

/** Reads a palette file. Returns { native } for our own files, otherwise { colors: [{ hex, name }] }. */
export function readPalette(bytes, name) {
  if (/\.ase$/i.test(name) || String.fromCharCode(...bytes.subarray(0, 4)) === 'ASEF') return { colors: readASE(bytes) };
  if (/\.aco$/i.test(name)) return { colors: readACO(bytes) };
  const text = new TextDecoder().decode(bytes);
  if (/^\uFEFF?GIMP Palette/.test(text)) return { colors: readGPL(text) };
  if (/^\s*\{/.test(text)) {
    try { const j = JSON.parse(text); if (j.app === 'colorstudio' && Array.isArray(j.colors)) return { native: j }; } catch { /* read as text */ }
  }
  // Our own swatch sheet names its colours, so its text and outline colours stay out.
  const own = text.match(/<metadata id="colorstudio">([^<]*)</);
  if (own) {
    try {
      const colors = JSON.parse(decodeURIComponent(own[1])).map(c => ({ hex: parseColor(c.hex), name: String(c.name || '') })).filter(c => c.hex);
      if (colors.length) return { colors };
    } catch { /* read as text */ }
  }
  const hexes = findColors(text, { rank: /\.(svg|html?|css|scss|sass|less)$/i.test(name) });
  if (hexes.length) return { colors: hexes.map(hex => ({ hex, name: '' })) };
  // Lists without # or with colour names, one per line or comma.
  return { colors: text.length > 20000 ? [] : text.split(/[\n,;]+/).map(parseColor).filter(Boolean).map(hex => ({ hex, name: '' })) };
}

// ─── Swatch sheet: one layout, three outputs ──────────────────────────────────

const W = 1200, PAD = 60, GAP = 16;

/** Rectangles and texts of the sheet, in units of a 1200 wide page. */
export function sheet(doc, { shades = false } = {}) {
  const items = [], n = doc.colors.length, cols = n <= 5 ? n : n <= 12 ? Math.min(6, Math.ceil(n / 2)) : 8;
  const w = (W - 2 * PAD - GAP * (cols - 1)) / cols, h = n <= 5 ? 300 : 190, text = (x, y, s, size, color, weight = 400) => items.push({ text: s, x, y, size, color, weight });
  const cut = (s, size, max) => { const m = Math.floor(max / (size * 0.62)); return s.length > m ? `${s.slice(0, Math.max(1, m - 1))}…` : s; };
  text(PAD, 92, cut(stem(doc.name), 34, W - 2 * PAD), 34, '#1C1C21', 700);
  let y = 130;
  const fs = cols > 6 ? 15 : 17;
  doc.colors.forEach((c, i) => {
    const x = PAD + (i % cols) * (w + GAP), top = y + Math.floor(i / cols) * (h + 100);
    // Colours close to the white page get a thin outline.
    const pale = contrast(c.hex, '#FFFFFF') < 1.2 ? 1 : 0;
    if (pale) items.push({ rect: [x, top, w, h], r: 14, fill: '#D9D9E0' });
    items.push({ rect: [x + pale, top + pale, w - 2 * pale, h - 2 * pale], r: 14 - pale, fill: c.hex });
    text(x, top + h + 28, c.hex, fs + 1, '#1C1C21', 700);
    text(x, top + h + 50, cut(formatColor(c.hex, 'rgb').slice(4, -1), 13, w), 13, '#5D5D68');
    text(x, top + h + 70, cut(doc.label(c), 13, w), 13, '#5D5D68');
  });
  y += Math.ceil(n / cols) * (h + 100);
  if (shades) {
    const sw = (W - 2 * PAD) / STEPS.length;
    y += 10;
    for (const c of doc.colors) {
      scale(c.hex).colors.forEach((hex, i) => {
        items.push({ rect: [PAD + i * sw, y, sw + (i < 10 ? 0.6 : 0), 64], fill: hex });
        text(PAD + i * sw + 10, y + 26, String(STEPS[i]), 13, inkOn(hex), 700);
        text(PAD + i * sw + 10, y + 46, hex, 13, inkOn(hex));
      });
      y += 80;
    }
  }
  return { w: W, h: y + 24, items };
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FONT = '-apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const r2 = v => +v.toFixed(2);

export function sheetSVG(doc, opts) {
  const s = sheet(doc, opts);
  const body = s.items.map(i => (i.rect
    ? `<rect x="${r2(i.rect[0])}" y="${r2(i.rect[1])}" width="${r2(i.rect[2])}" height="${r2(i.rect[3])}"${i.r ? ` rx="${i.r}"` : ''} fill="${i.fill}"/>`
    : `<text x="${r2(i.x)}" y="${r2(i.y)}" font-size="${i.size}" font-weight="${i.weight}" fill="${i.color}">${esc(i.text)}</text>`)).join('\n  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s.w} ${r2(s.h)}" width="${s.w}" height="${r2(s.h)}" font-family="${esc(FONT)}">\n  <metadata id="colorstudio">${encodeURIComponent(JSON.stringify(doc.colors.map(c => ({ hex: c.hex, name: c.name || '' }))))}</metadata>\n  <rect width="100%" height="100%" fill="#FFFFFF"/>\n  ${body}\n</svg>\n`;
}

export async function sheetPNG(doc, opts, k = 2) {
  const s = sheet(doc, opts), c = Object.assign(document.createElement('canvas'), { width: s.w * k, height: Math.round(s.h * k) }), g = c.getContext('2d');
  g.scale(k, k);
  g.fillStyle = '#fff'; g.fillRect(0, 0, s.w, s.h);
  for (const i of s.items) {
    if (i.rect) { g.fillStyle = i.fill; g.beginPath(); g.roundRect(...i.rect, i.r || 0); g.fill(); }
    else { g.fillStyle = i.color; g.font = `${i.weight} ${i.size}px ${FONT}`; g.fillText(i.text, i.x, i.y); }
  }
  return new Promise(r => c.toBlob(r, 'image/png'));
}

export async function sheetPDF(doc, opts) {
  const { PDFDocument, rgb } = await pdfLib();
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(await fontkit());
  const font = await pdf.embedFont(await monoFont(), { subset: true });
  pdf.setTitle(stem(doc.name));
  const s = sheet(doc, opts), land = s.h / s.w < 1, page = pdf.addPage(land ? [841.89, 595.28] : [595.28, 841.89]);
  const { width, height } = page.getSize(), k = Math.min(width / s.w, height / s.h), ox = (width - s.w * k) / 2;
  const col = hex => rgb(...hexToRgb(hex));
  for (const i of s.items) {
    if (i.rect) {
      const [x, y, w, h] = i.rect, r = i.r || 0;
      if (r) page.drawSvgPath(`M${r} 0H${w - r}Q${w} 0 ${w} ${r}V${h - r}Q${w} ${h} ${w - r} ${h}H${r}Q0 ${h} 0 ${h - r}V${r}Q0 0 ${r} 0Z`, { x: ox + x * k, y: height - y * k, scale: k, color: col(i.fill) });
      else page.drawRectangle({ x: ox + x * k, y: height - (y + h) * k, width: w * k, height: h * k, color: col(i.fill) });
    } else {
      // The monospaced PDF font is wider than the screen font.
      page.drawText(i.text, { x: ox + i.x * k, y: height - i.y * k, size: i.size * k * 0.88, font, color: col(i.color) });
    }
  }
  return pdf.save();
}

/** Small preview for the list of recent palettes. */
export function thumbSVG(hexes) {
  const w = 200 / hexes.length;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 130" width="200" height="130">${hexes.map((h, i) => `<rect x="${r2(i * w)}" width="${r2(w + 0.5)}" height="130" fill="${h}"/>`).join('')}</svg>`;
}

// ─── Gradients ────────────────────────────────────────────────────────────────

export function gradientCSS(g, hexes) {
  const list = hexes.length > 1 ? hexes : [hexes[0], hexes[0]], sp = g.smooth ? 'in oklab' : '';
  const j = (...p) => p.filter(Boolean).join(' ');
  if (g.type === 'radial') return `radial-gradient(${j('circle at center', sp)}, ${list.join(', ')})`;
  if (g.type === 'conic') return `conic-gradient(${j(`from ${g.angle}deg`, sp)}, ${[...list, list[0]].join(', ')})`;
  return `linear-gradient(${j(`${g.angle}deg`, sp)}, ${list.join(', ')})`;
}

/** Evenly spaced stops; smooth gradients get extra in-between stops so every program shows them alike. */
function stops(g, hexes) {
  const list = g.type === 'conic' ? [...hexes, hexes[0]] : hexes.length > 1 ? hexes : [hexes[0], hexes[0]];
  const sub = g.smooth ? 12 : 1, out = [];
  list.forEach((h, i) => {
    if (i === list.length - 1) { out.push([1, h]); return; }
    const a = rgbToOklab(hexToRgb(h)), b = rgbToOklab(hexToRgb(list[i + 1]));
    for (let k = 0; k < sub; k++) out.push([(i + k / sub) / (list.length - 1), k ? rgbToHex(oklabToRgb(a.map((v, n) => v + (b[n] - v) * k / sub))) : h]);
  });
  return out;
}
const line = (angle, w, h) => {
  const a = angle * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a), len = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  return [w / 2 - dx * len, h / 2 - dy * len, w / 2 + dx * len, h / 2 + dy * len];
};

export function gradientSVG(g, hexes, w = 1920, h = 1080) {
  const st = stops(g, hexes).map(([o, c]) => `<stop offset="${+o.toFixed(4)}" stop-color="${c}"/>`).join('');
  const def = g.type === 'radial' ? `<radialGradient id="g" gradientUnits="userSpaceOnUse" cx="${w / 2}" cy="${h / 2}" r="${r2(Math.hypot(w, h) / 2)}">${st}</radialGradient>`
    : (([a, b, c, d]) => `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${a}" y1="${b}" x2="${c}" y2="${d}">${st}</linearGradient>`)(line(g.angle, w, h).map(r2));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs>${def}</defs><rect width="${w}" height="${h}" fill="url(#g)"/></svg>\n`;
}

export function gradientPNG(g, hexes, w = 1920, h = 1080) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d');
  const f = g.type === 'radial' ? x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2)
    : g.type === 'conic' ? x.createConicGradient((g.angle - 90) * Math.PI / 180, w / 2, h / 2) : x.createLinearGradient(...line(g.angle, w, h));
  for (const [o, col] of stops(g, hexes)) f.addColorStop(o, col);
  x.fillStyle = f; x.fillRect(0, 0, w, h);
  return new Promise(r => c.toBlob(r, 'image/png'));
}

