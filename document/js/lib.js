// lib.js
// Lazy loaders for the self-hosted libraries and fonts. Nothing here leaves this origin.

const V = new URL('../vendor', import.meta.url).href;
const SHARED = new URL('../../shared/vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const fflate = once(() => import(`${V}/fflate/fflate.js`));
export const marked = once(async () => (await import(`${V}/marked/marked.esm.js`)).marked);
export const pdfLib = once(() => import(`${SHARED}/pdf-lib/pdf-lib.esm.min.js`));
export const fontkit = once(() => new Promise((resolve, reject) => {
  if (window.fontkit) { resolve(window.fontkit); return; }
  const s = document.createElement('script');
  s.src = `${SHARED}/pdf-lib/fontkit.umd.min.js?v=2`;
  s.onload = () => resolve(window.fontkit);
  s.onerror = () => reject(new Error('fontkit'));
  document.head.append(s);
}));

export const fontUrl = file => `${V}/fonts/${file}.ttf`;
const fontCache = new Map();
export function fontBytes(file) {
  if (!fontCache.has(file)) {
    const p = fetch(fontUrl(file)).then(r => { if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.arrayBuffer(); }).then(b => alignGlyphs(new Uint8Array(b)));
    p.catch(() => fontCache.delete(file));
    fontCache.set(file, p);
  }
  return fontCache.get(file);
}

/**
 * Returns the TrueType file with every glyph padded to four bytes.
 * Font subsets store glyph positions divided by two or rounded, so glyphs of odd length would
 * shift all letters after them and disappear from the PDF.
 */
export function alignGlyphs(src) {
  const v = new DataView(src.buffer, src.byteOffset, src.byteLength), n = v.getUint16(4), tables = [];
  for (let i = 0; i < n; i++) { const p = 12 + i * 16; tables.push({ tag: String.fromCharCode(...src.subarray(p, p + 4)), p, off: v.getUint32(p + 8), len: v.getUint32(p + 12) }); }
  const by = tag => tables.find(x => x.tag === tag), glyf = by('glyf'), loca = by('loca'), head = by('head');
  if (!glyf || !loca || !head) return src;
  const long = v.getInt16(head.off + 50) === 1, count = loca.len / (long ? 4 : 2);
  const at = i => (long ? v.getUint32(loca.off + i * 4) : v.getUint16(loca.off + i * 2) * 2);
  let odd = false;
  for (let i = 0; i < count && !odd; i++) odd = at(i) % 4 !== 0;
  if (!odd) return src;
  const parts = [], pos = new Uint32Array(count);
  let len = 0;
  for (let i = 0; i < count - 1; i++) {
    pos[i] = len;
    const a = at(i), b = at(i + 1);
    if (b > a) { parts.push([len, src.subarray(glyf.off + a, glyf.off + b)]); len += (b - a + 3) & ~3; }
  }
  pos[count - 1] = len;
  const g = new Uint8Array(len), l = new Uint8Array(count * 4), lv = new DataView(l.buffer);
  for (const [o, d] of parts) g.set(d, o);
  for (let i = 0; i < count; i++) lv.setUint32(i * 4, pos[i]);
  const h = src.slice(head.off, head.off + head.len);
  new DataView(h.buffer).setInt16(50, 1);
  const data = x => (x === glyf ? g : x === loca ? l : x === head ? h : src.subarray(x.off, x.off + x.len));
  let total = 12 + n * 16;
  for (const x of tables) total += (data(x).length + 3) & ~3;
  const out = new Uint8Array(total), ov = new DataView(out.buffer);
  out.set(src.subarray(0, 12 + n * 16));
  let o = 12 + n * 16;
  for (const x of tables) { const d = data(x); out.set(d, o); ov.setUint32(x.p + 8, o); ov.setUint32(x.p + 12, d.length); o += (d.length + 3) & ~3; }
  return out;
}
