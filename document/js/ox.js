// ox.js
// Small helpers for the XML inside Word files.

export const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const td = new TextDecoder(), te = new TextEncoder();
export const dec = b => td.decode(b);
export const enc = s => te.encode(s);
export const esc = s => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function parseXml(s) {
  const d = new DOMParser().parseFromString(s, 'application/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error('XML');
  return d;
}
/** Namespace prefixes every document part written here declares. */
export const NS = {
  w: W, r: R,
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  m: 'http://schemas.openxmlformats.org/officeDocument/2006/math',
  mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
  v: 'urn:schemas-microsoft-com:vml', o: 'urn:schemas-microsoft-com:office:office', w10: 'urn:schemas-microsoft-com:office:word',
  wps: 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape', wpg: 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup',
  wpc: 'http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas', wp14: 'http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing',
  w14: 'http://schemas.microsoft.com/office/word/2010/wordml', w15: 'http://schemas.microsoft.com/office/word/2012/wordml',
};
export const NS_ATTR = `${Object.entries(NS).map(([k, u]) => `xmlns:${k}="${u}"`).join(' ')} mc:Ignorable="w14 w15 wp14"`;
/** <w:document …> start tag: the prefixes of the original plus the standard ones. */
export function rootTag(name, origin) {
  if (!origin) return `<${name} ${NS_ATTR}>`;
  const have = new Map([...origin.attributes].map(a => [a.name, a.value]));
  for (const [k, u] of Object.entries(NS)) if (!have.has(`xmlns:${k}`)) have.set(`xmlns:${k}`, u);
  return `<${name} ${[...have].map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}>`;
}

export const kids = (n, name) => { const out = []; for (let c = n?.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) out.push(c); return out; };
export const kid = (n, name) => { for (let c = n?.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) return c; return null; };
export const attr = (n, a = 'val') => (n ? n.getAttributeNS(W, a) ?? n.getAttribute(`w:${a}`) : null);
export const val = (n, a = 'val') => attr(n, a) ?? '';
export const num = (n, a = 'val') => { const v = attr(n, a); if (v == null || v === '') return null; const x = parseFloat(v); if (Number.isNaN(x)) return null; return /pt$/.test(v) ? x * 20 : /in$/.test(v) ? x * 1440 : /cm$/.test(v) ? x * 566.93 : /mm$/.test(v) ? x * 56.693 : x; };
export const flag = n => (n ? !/^(0|false|off|none)$/.test(attr(n) ?? '1') : undefined);
export const all = (n, name) => [...(n?.getElementsByTagNameNS('*', name) || [])];

const ser = new XMLSerializer();
/** Serialise a node without the namespace declarations its document root already has. */
export function xmlOf(node, root = node.ownerDocument.documentElement) {
  let s = ser.serializeToString(node);
  if (node === root) return s;
  for (const a of root.attributes) if (a.name.startsWith('xmlns:')) s = s.replaceAll(` ${a.name}="${a.value}"`, '');
  return s;
}
/** Parse a fragment written by xmlOf. */
export const fragment = xml => parseXml(`<x ${NS_ATTR}>${xml}</x>`).documentElement;

/** Join child elements in the order the schema asks for. Each part is an XML string starting with <w:name. */
export function ordered(parts, order) {
  const at = s => { const m = s.match(/^<(?:\w+:)?(\w+)/), i = order.indexOf(m?.[1]); return i < 0 ? order.length - 3 : i; };
  return parts.filter(Boolean).map((s, i) => [at(s), i, s]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]).join('');
}
export const canon = o => { const out = {}; for (const k of Object.keys(o).sort()) if (o[k] !== undefined && o[k] !== null) out[k] = o[k]; return out; };
export const key = o => { const c = canon(o || {}); return Object.keys(c).length ? JSON.stringify(c) : ''; };
export const parse = s => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };
export const round = (n, d = 2) => { const f = 10 ** d; return Math.round(n * f) / f; };
export const tw = pt => Math.round(pt * 20);
