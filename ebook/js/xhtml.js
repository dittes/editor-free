// xhtml.js
// Parsing, serializing and cleaning of e-book content. Chapters are kept as well-formed
// XHTML text; the DOM is only a view of it. Everything here is pure (no app state).

export const NS = {
  html: 'http://www.w3.org/1999/xhtml', ops: 'http://www.idpf.org/2007/ops', xlink: 'http://www.w3.org/1999/xlink',
  svg: 'http://www.w3.org/2000/svg', opf: 'http://www.idpf.org/2007/opf', dc: 'http://purl.org/dc/elements/1.1/',
  ncx: 'http://www.daisy.org/z3986/2005/ncx/', xml: 'http://www.w3.org/XML/1998/namespace',
};

export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
export const stripControl = s => String(s ?? '').replace(CONTROL, '');

const entityBox = new DOMParser().parseFromString('<textarea></textarea>', 'text/html').querySelector('textarea');
const XML_ENTITIES = new Set(['amp', 'lt', 'gt', 'quot', 'apos']);
/** Named HTML entities (&nbsp; &eacute;) are unknown in XML: turn them into characters, and escape stray ampersands. */
export function fixEntities(s) {
  return s.replace(/&(#\d+;|#x[\da-f]+;|[a-z][a-z\d]*;)?/gi, (m, ent) => {
    if (!ent) return '&amp;';
    if (ent[0] === '#') return m;
    const name = ent.slice(0, -1);
    if (XML_ENTITIES.has(name)) return m;
    entityBox.innerHTML = m;
    const ch = entityBox.value;
    return ch === m ? `&amp;${ent}` : esc(ch);
  });
}

export const isParseError = doc => !doc.documentElement || doc.getElementsByTagName('parsererror').length > 0;

export function parseXml(text) {
  const doc = new DOMParser().parseFromString(stripControl(text).replace(/^\ufeff/, '').trimStart(), 'application/xml');
  if (isParseError(doc)) throw new Error('XML');
  return doc;
}

/** Parse a whole XHTML page. Broken markup falls back to the forgiving HTML parser. */
export function parsePage(text) {
  let src = stripControl(text).replace(/^\ufeff/, '').trimStart();
  src = src.replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?[^>]*>/i, '');
  const doc = new DOMParser().parseFromString(fixEntities(src), 'application/xhtml+xml');
  if (!isParseError(doc) && doc.getElementsByTagNameNS(NS.html, 'body').length) return { doc, repaired: false };
  const html = new DOMParser().parseFromString(src.replace(/<\?xml[^>]*\?>/, '').replace(/<(title|script|style|a|p|div|span|i|b|em)(\s[^<>]*)?\/>/gi, '<$1$2></$1>'), 'text/html');
  return { doc: html, repaired: true };
}

/** Parse a chapter body fragment. Returns a <body> element, or null when the markup is not well-formed. */
export function parseBody(html) {
  const doc = new DOMParser().parseFromString(`<html xmlns="${NS.html}" xmlns:epub="${NS.ops}" xmlns:xlink="${NS.xlink}"><body>${fixEntities(stripControl(html))}</body></html>`, 'application/xhtml+xml');
  return isParseError(doc) ? null : doc.getElementsByTagNameNS(NS.html, 'body')[0];
}

/** Why a fragment is not well-formed: { line, message }, or null when it is fine. */
export function bodyError(html) {
  const doc = new DOMParser().parseFromString(`<html xmlns="${NS.html}" xmlns:epub="${NS.ops}" xmlns:xlink="${NS.xlink}"><body>${fixEntities(stripControl(html))}</body></html>`, 'application/xhtml+xml');
  if (!isParseError(doc)) return null;
  const text = doc.getElementsByTagName('parsererror')[0]?.textContent || '';
  const line = +(text.match(/line(?: number)? (\d+)/i)?.[1] || 0);
  const message = (text.match(/column \d+: ([^\n]+)/)?.[1] || text.split('\n').find(l => /error|mismatch|expected/i.test(l)) || '').replace(/Below is a rendering.*/, '').trim();
  return { line, message };
}

const BLOCK_END = /(<\/(?:p|h[1-6]|ul|ol|li|dl|dt|dd|blockquote|div|section|aside|figure|figcaption|table|thead|tbody|tfoot|tr|td|th|pre|header|footer|nav)>|<hr ?\/>)(?=<)/g;

/** Serialize the children of a node as XHTML text, one block per line. */
export function serializeChildren(node) {
  const out = document.implementation.createDocument(NS.html, 'body', null);
  for (const c of node.childNodes) out.documentElement.append(out.importNode(c, true));
  let s = new XMLSerializer().serializeToString(out.documentElement);
  s = s.replace(/^<body[^>]*?\/>$/, '').replace(/^<body[^>]*>/, '').replace(/<\/body>$/, '');
  s = s.replaceAll(` xmlns:epub="${NS.ops}"`, '').replaceAll(` xmlns="${NS.html}"`, '').replaceAll('\u00a0', '&#160;');
  // XMLSerializer may invent prefixes (ns1:type) for namespaced attributes
  s = s.replace(new RegExp(` xmlns:(\\w+)="${NS.ops}" \\1:`, 'g'), ' epub:');
  return stripControl(s).replace(BLOCK_END, '$1\n').trim();
}

/** Canonical text of a fragment (parse + serialize), or null when it is broken. */
export function normalize(html) {
  const b = parseBody(html);
  return b && serializeChildren(b);
}

export const epubType = node => node.getAttributeNS?.(NS.ops, 'type') || node.getAttribute?.('epub:type') || '';
export const setEpubType = (node, v) => { node.removeAttribute('epub:type'); node.setAttributeNS(NS.ops, 'epub:type', v); };

/** Run fn on the parsed body of an XHTML string and return the new string. fn may return false for "no change". */
export function editHtml(html, fn) {
  const body = parseBody(html);
  if (!body) return html;
  return fn(body, body.ownerDocument) === false ? html : serializeChildren(body);
}

export const make = (doc, tag, attrs = {}, ...kids) => {
  const n = doc.createElementNS(NS.html, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === 'epub:type') setEpubType(n, v); else n.setAttribute(k, v);
  }
  n.append(...kids);
  return n;
};

export function rename(node, tag) {
  const n = node.ownerDocument.createElementNS(NS.html, tag);
  for (const a of [...node.attributes]) { if (a.namespaceURI) n.setAttributeNS(a.namespaceURI, a.name, a.value); else n.setAttribute(a.name, a.value); }
  while (node.firstChild) n.append(node.firstChild);
  node.replaceWith(n);
  return n;
}
export function unwrap(node) {
  while (node.firstChild) node.before(node.firstChild);
  node.remove();
}

const addStyle = (n, css) => n.setAttribute('style', `${(n.getAttribute('style') || '').replace(/;?\s*$/, m => (n.getAttribute('style') ? '; ' : ''))}${css}`);
const FONT_SIZE = ['', 'x-small', 'small', 'medium', 'large', 'x-large', 'xx-large', 'xxx-large'];
const len = v => (/^\d+(\.\d+)?$/.test(v) ? `${v}px` : /^[\d.]+(%|px|em|rem|pt)$/.test(v) ? v : null);

/** Replace elements and attributes that EPUB 3 (HTML5) no longer allows by their CSS equivalents. */
export function modernise(root) {
  const all = () => [...root.querySelectorAll('*')].filter(n => n.namespaceURI === NS.html);
  for (const n of all()) {
    const tag = n.localName;
    if (tag === 'strike') rename(n, 's');
    else if (tag === 'tt') rename(n, 'code');
    else if (tag === 'acronym') rename(n, 'abbr');
    else if (tag === 'dir') rename(n, 'ul');
    else if (tag === 'big') addStyle(rename(n, 'span'), 'font-size: larger');
    else if (tag === 'center') addStyle(rename(n, 'div'), 'text-align: center');
    else if (tag === 'font') {
      const s = rename(n, 'span');
      if (s.getAttribute('color')) addStyle(s, `color: ${s.getAttribute('color')}`);
      if (s.getAttribute('face')) addStyle(s, `font-family: ${s.getAttribute('face').replace(/"/g, "'")}`);
      const size = s.getAttribute('size');
      if (size) addStyle(s, `font-size: ${/^[+-]/.test(size) ? (size[0] === '+' ? 'larger' : 'smaller') : FONT_SIZE[+size] || 'medium'}`);
      ['color', 'face', 'size'].forEach(a => s.removeAttribute(a));
    } else if (tag === 'o:p') unwrap(n);
  }
  const ids = new Set();
  for (const n of all()) {
    const tag = n.localName;
    const take = name => { const v = n.getAttribute(name); if (v != null) n.removeAttribute(name); return v; };
    if (tag === 'a' && n.hasAttribute('name')) { const v = take('name'); if (!n.id && v) n.id = v; }
    if (n.hasAttribute('align')) {
      const v = take('align').toLowerCase();
      if (tag === 'img' || tag === 'table') { if (v === 'left' || v === 'right') addStyle(n, `float: ${v}`); else if (v === 'center') addStyle(n, 'margin-left: auto; margin-right: auto'); else if (v === 'middle' || v === 'top' || v === 'bottom') addStyle(n, `vertical-align: ${v}`); }
      else if (/^(left|right|center|justify)$/.test(v)) addStyle(n, `text-align: ${v}`);
    }
    if (n.hasAttribute('valign')) { const v = take('valign').toLowerCase(); if (/^(top|middle|bottom|baseline)$/.test(v)) addStyle(n, `vertical-align: ${v}`); }
    if (n.hasAttribute('bgcolor')) addStyle(n, `background-color: ${take('bgcolor')}`);
    if (tag === 'body') { const c = take('text'); if (c) addStyle(n, `color: ${c}`); ['link', 'vlink', 'alink', 'background'].forEach(take); }
    if (n.hasAttribute('nowrap')) { take('nowrap'); addStyle(n, 'white-space: nowrap'); }
    if (tag === 'table') {
      const b = take('border'); if (b && b !== '0') addStyle(n, 'border: 1px solid');
      const cs = take('cellspacing'); if (cs === '0') addStyle(n, 'border-collapse: collapse');
      ['cellpadding', 'summary', 'frame', 'rules'].forEach(take);
    }
    if (tag === 'img') { const b = take('border'); if (b && b !== '0') addStyle(n, `border: ${len(b) || '1px'} solid`); ['hspace', 'vspace', 'longdesc', 'name'].forEach(take); }
    if (tag === 'hr') ['noshade', 'size', 'color'].forEach(take);
    if (tag === 'br') take('clear');
    if (tag === 'ul' || tag === 'li') { const ty = take('type'); if (ty && tag === 'ul') addStyle(n, `list-style-type: ${ty.toLowerCase()}`); }
    if (tag === 'ul' || tag === 'ol' || tag === 'dl') take('compact');
    if (tag === 'td' || tag === 'th') ['axis', 'abbr', 'char', 'charoff'].forEach(take);
    if (/^(td|th|tr|table|col|colgroup|hr|pre|p|div|thead|tbody|tfoot)$/.test(tag)) {
      for (const a of ['width', 'height']) { const v = take(a); const l = v && len(v); if (l) addStyle(n, `${a}: ${l}`); }
      if (/^(tr|col|colgroup|thead|tbody|tfoot)$/.test(tag)) ['char', 'charoff'].forEach(take);
    } else if (/^(img|video|iframe|object|canvas)$/.test(tag)) {
      for (const a of ['width', 'height']) { const v = n.getAttribute(a); if (v != null && !/^\d+$/.test(v)) { take(a); if (len(v)) addStyle(n, `${a}: ${len(v)}`); } }
    }
    if (n.hasAttribute('id')) { const id = n.id; if (!id || /\s/.test(id) || ids.has(id)) n.removeAttribute('id'); else ids.add(id); }
    if (n.getAttribute('style') === '') n.removeAttribute('style');
    if (tag === 'img' && !n.hasAttribute('alt')) n.setAttribute('alt', '');
  }
  return root;
}

// ─── Pasted and imported HTML ────────────────────────────────────────────────

const KEEP = new Set('p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd blockquote pre code kbd samp strong em b i u s small sub sup a img br hr table caption thead tbody tfoot tr td th colgroup col figure figcaption cite q abbr mark'.split(' '));
const DROP = new Set('script style head title meta link iframe object embed noscript template button input select textarea form svg math canvas audio video xml'.split(' '));
const BLOCKS = 'p,h1,h2,h3,h4,h5,h6,ul,ol,li,dl,dt,dd,blockquote,pre,hr,table,figure,div,section,article,aside,header,footer,main,nav';
const ATTRS = { a: ['href', 'title'], img: ['src', 'alt', 'title'], ol: ['start'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan', 'scope'] };
const INLINE_BLOCK = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE']);

/**
 * Reduce foreign HTML (web pages, Word, Google Docs) to clean, semantic markup.
 * html → a <body> element in an inert document.
 */
export function sanitize(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const walk = node => {
    for (const c of [...node.childNodes]) {
      if (c.nodeType === 8 || c.nodeType === 7) { c.remove(); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.localName;
      if (DROP.has(tag)) { c.remove(); continue; }
      const st = c.getAttribute('style') || '';
      if (/mso-list:\s*ignore/i.test(st) || /display:\s*none/i.test(st)) { c.remove(); continue; }
      walk(c);
      if (!KEEP.has(tag)) {
        let wrap = null;
        if (tag === 'span' || tag === 'font') {
          // Bold and italic that only live in the style attribute (Google Docs)
          if (/font-weight:\s*(bold|[6-9]00)/i.test(st)) wrap = 'strong';
          if (/font-style:\s*italic/i.test(st)) { const e = doc.createElement('em'); while (c.firstChild) e.append(c.firstChild); c.append(e); }
          if (/vertical-align:\s*super/i.test(st)) wrap = 'sup';
          if (/vertical-align:\s*sub/i.test(st)) wrap = 'sub';
          if (/line-through/i.test(st)) wrap = 's';
        } else if (/^(div|section|article|main|header|footer|aside|nav|center|address|details|summary)$/.test(tag) && !c.querySelector(BLOCKS) && c.textContent.trim()) wrap = 'p';
        if (wrap) { const w = doc.createElement(wrap); while (c.firstChild) w.append(c.firstChild); c.replaceWith(w); } else unwrap(c);
        continue;
      }
      // Google Docs wraps everything in <b style="font-weight:normal">
      if ((tag === 'b' || tag === 'strong') && /font-weight:\s*(normal|400)/i.test(st)) { unwrap(c); continue; }
      const align = st.match(/text-align:\s*(center|right)/i)?.[1]?.toLowerCase() || (/^(center|right)$/i.test(c.getAttribute('align') || '') ? c.getAttribute('align').toLowerCase() : '');
      for (const a of [...c.attributes]) if (!(ATTRS[tag] || []).includes(a.name)) c.removeAttribute(a.name);
      if (align && /^(p|h[1-6])$/.test(tag)) c.setAttribute('class', `ef-${align}`);
      if (tag === 'a') { const h = c.getAttribute('href') || ''; if (!/^(https?:|mailto:|tel:)/i.test(h)) { unwrap(c); continue; } }
      if (tag === 'b') rename(c, 'strong');
      if (tag === 'i') rename(c, 'em');
    }
  };
  walk(doc.body);
  // Loose text and inline content at the top level becomes paragraphs
  wrapLoose(doc.body);
  for (const bq of doc.body.querySelectorAll('blockquote')) wrapLoose(bq);
  for (const p of [...doc.body.querySelectorAll('p')]) if (p.querySelector(BLOCKS)) unwrap(p);
  for (const p of [...doc.body.querySelectorAll('p,h1,h2,h3,h4,h5,h6')]) if (!p.textContent.replace(/\u00a0/g, ' ').trim() && !p.querySelector('img')) p.remove();
  for (const n of doc.body.querySelectorAll('strong:empty, em:empty, u:empty, s:empty, a:empty')) n.remove();
  doc.body.normalize();
  return doc.body;
}

function wrapLoose(root) {
  let run = null;
  for (const c of [...root.childNodes]) {
    const block = c.nodeType === 1 && c.matches(BLOCKS);
    if (block) { run = null; continue; }
    if (c.nodeType === 3 && !c.data.trim() && !run) { c.remove(); continue; }
    if (!run) { run = root.ownerDocument.createElement('p'); c.before(run); }
    run.append(c);
  }
}

/** True when a sanitized body holds a single paragraph, which should be pasted inline. */
export const isInlineOnly = body => body.children.length === 1 && INLINE_BLOCK.has(body.firstElementChild.tagName) && body.firstElementChild.tagName === 'P';

// ─── Paths ───────────────────────────────────────────────────────────────────

const safeDecode = s => { try { return decodeURIComponent(s); } catch { return s; } };
export const dirname = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
export const basename = p => p.slice(p.lastIndexOf('/') + 1);
export const isExternal = href => /^[a-z][a-z\d+.-]*:/i.test(href || '') || /^\/\//.test(href || '');

/** Resolve an href found in the file `from` to { path, frag } inside the book. */
export function resolvePath(from, href) {
  const [p, frag = ''] = String(href || '').split('#');
  if (!p) return { path: from, frag: safeDecode(frag) };
  const parts = (p.startsWith('/') ? [] : dirname(from).split('/').filter(Boolean));
  for (const seg of safeDecode(p.split('?')[0]).split('/')) {
    if (seg === '..') parts.pop(); else if (seg && seg !== '.') parts.push(seg);
  }
  return { path: parts.join('/'), frag: safeDecode(frag) };
}

/** The href that leads from file `from` to file `to`. */
export function relativePath(from, to, frag = '') {
  const enc = s => s.split('/').map(x => encodeURIComponent(x).replace(/%2C/g, ',').replace(/%40/g, '@')).join('/');
  const hash = frag ? `#${encodeURIComponent(frag)}` : '';
  if (from === to && hash) return hash;
  const a = dirname(from).split('/').filter(Boolean), b = to.split('/');
  while (a.length && b.length > 1 && a[0] === b[0]) { a.shift(); b.shift(); }
  return enc([...a.map(() => '..'), ...b].join('/')) + hash;
}

const REF_ATTRS = new Set(['href', 'src', 'poster', 'data', 'xlink:href']);

/**
 * Rewrite the references of a page. fn(path, frag, href) gets where a reference inside the book leads
 * and returns a new href, or null to keep it. Returns true when something changed.
 */
export function rewriteRefs(body, from, fn) {
  let hit = false;
  const next = h => { if (!h || isExternal(h)) return null; const r = resolvePath(from, h); return fn(r.path, r.frag, h); };
  for (const n of body.querySelectorAll('*')) {
    for (const a of [...n.attributes]) {
      let to = null;
      if (REF_ATTRS.has(a.name) && (a.name !== 'data' || n.localName === 'object')) to = next(a.value.trim());
      else if (a.name === 'srcset') to = a.value.split(/,\s+/).map(c => { const [u, ...size] = c.trim().split(/\s+/); return [next(u) ?? u, ...size].join(' '); }).join(', ');
      else if (a.name === 'style' && a.value.includes('url(')) to = rewriteCss(a.value, h => next(h));
      if (to != null && to !== a.value) { a.value = to; hit = true; }
    }
  }
  return hit;
}

/** The references of a page after its text moves from the file `from` to the file `to`. */
export const rebase = (html, from, to) => editHtml(html, body => rewriteRefs(body, from, (path, frag, href) => (href.startsWith('#') ? null : path === from && frag ? relativePath(to, to, frag) : relativePath(to, path, frag))));

/** Rewrite every url(...) and @import in a stylesheet. fn(href) → new href or null to keep it. */
export function rewriteCss(css, fn) {
  return css
    .replace(/@import\s+(["'])([^"']+)\1/gi, (m, q, h) => { const r = fn(h); return r == null ? m : `@import ${q}${r}${q}`; })
    .replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (m, q, h) => { const r = fn(h.trim()); return r == null ? m : `url("${r}")`; });
}

// ─── Text ────────────────────────────────────────────────────────────────────

export const TEXT_BLOCKS = 'p,h1,h2,h3,h4,h5,h6,li,dt,dd,td,th,pre,figcaption,blockquote,div,caption,aside,section';
/** Blocks that hold text directly (the unit for searching, counting and plain-text export). */
export function textBlocks(body) {
  return [...body.querySelectorAll(TEXT_BLOCKS)].filter(n => [...n.childNodes].some(c => (c.nodeType === 3 && c.data.trim()) || (c.nodeType === 1 && !c.matches(TEXT_BLOCKS) && c.textContent.trim() && !c.querySelector(TEXT_BLOCKS))));
}
export const headingText = h => h.textContent.replace(/\s+/g, ' ').trim();

const segmenter = 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
const CJK = /[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f]/;
export function countWords(text) {
  if (segmenter && CJK.test(text)) { let n = 0; for (const s of segmenter.segment(text)) if (s.isWordLike) n++; return n; }
  return (text.match(/[\p{L}\p{N}]+(?:['’.\-][\p{L}\p{N}]+)*/gu) || []).length;
}
/** Plain text of an XHTML string, cheap enough to run on every edit. */
export const plainText = html => fixEntities(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<\/(p|h\d|li|td|th|div|figcaption|pre)>|<br ?\/?>/gi, ' ').replace(/<[^>]+>/g, ''))
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
