// docx.js
// The book as a Word file. The book is laid out once in a hidden frame, exactly as for print, and read back from there:
// that way every book keeps its look, whether the design comes from this app or from the book's own stylesheets.
// Headings, lists, tables, footnotes, links and pictures become the real thing in Word, and what most paragraphs of one
// kind have in common becomes the Word style, so the look can be changed in one place.

import { fflate } from './lib.js';
import { toHtml, PAGE_SIZES } from './exporters.js';

const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const mm = v => Math.round(v * 56.6929), tw = px => Math.round(px * 15), emu = px => Math.max(1, Math.round(px * 9525));
const num = v => parseFloat(v) || 0;

/** "rgb(…)" to a hex colour; '' when it is (nearly) see-through. */
function hex(c) {
  const m = String(c).match(/[\d.]+/g);
  if (!m || (m[3] !== undefined && +m[3] < 0.1)) return '';
  return m.slice(0, 3).map(x => Math.round(+x).toString(16).padStart(2, '0')).join('').toUpperCase();
}

// Named styles: id → [name in Word, outline level]
const STYLES = {
  Normal: ['Normal'], Title: ['Title'], Subtitle: ['Subtitle'],
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(n => [`Heading${n}`, [`heading ${n}`, n - 1]])),
  Quote: ['Quote'], Verse: ['Verse'], ListParagraph: ['List Paragraph'], Caption: ['caption'], Code: ['Code'], TableText: ['Table Text'],
  TOCHeading: ['TOC Heading'], TOC1: ['toc 1'], TOC2: ['toc 2'], TOC3: ['toc 3'], FootnoteText: ['footnote text'],
};
const P_ORDER = ['keepNext', 'pageBreakBefore', 'numPr', 'pBdr', 'shd', 'bidi', 'spacing', 'ind', 'jc'];
const R_ORDER = ['rFonts', 'b', 'i', 'caps', 'smallCaps', 'strike', 'color', 'sz', 'u', 'vertAlign'];
const onOff = v => (v ? '' : ' w:val="0"');
const rTag = {
  rFonts: v => `<w:rFonts w:ascii="${esc(v)}" w:hAnsi="${esc(v)}" w:eastAsia="${esc(v)}" w:cs="${esc(v)}"/>`,
  b: v => `<w:b${onOff(v)}/><w:bCs${onOff(v)}/>`, i: v => `<w:i${onOff(v)}/><w:iCs${onOff(v)}/>`,
  caps: v => `<w:caps${onOff(v)}/>`, smallCaps: v => `<w:smallCaps${onOff(v)}/>`, strike: v => `<w:strike${onOff(v)}/>`,
  color: v => `<w:color w:val="${v}"/>`, sz: v => `<w:sz w:val="${v}"/><w:szCs w:val="${v}"/>`,
  u: v => `<w:u w:val="${v ? 'single' : 'none'}"/>`, vertAlign: v => `<w:vertAlign w:val="${v || 'baseline'}"/>`,
};
const pTag = {
  keepNext: v => `<w:keepNext${onOff(v)}/>`, pageBreakBefore: v => (v ? '<w:pageBreakBefore/>' : ''),
  numPr: v => (v ? `<w:numPr><w:ilvl w:val="${v[1]}"/><w:numId w:val="${v[0]}"/></w:numPr>` : ''),
  pBdr: v => (v ? `<w:pBdr>${v}</w:pBdr>` : ''), shd: v => (v ? `<w:shd w:val="clear" w:color="auto" w:fill="${v}"/>` : ''),
  bidi: v => `<w:bidi${onOff(v)}/>`,
  spacing: v => `<w:spacing w:before="${v[0]}" w:after="0" w:line="${v[1]}" w:lineRule="atLeast"/>`,
  ind: v => `<w:ind w:left="${v[0]}" w:right="${v[1]}" ${v[2] < 0 ? `w:hanging="${-v[2]}"` : `w:firstLine="${v[2]}"`}/>`,
  jc: v => `<w:jc w:val="${v}"/>`,
};
const props = (o, order, tags, base = {}) => order.filter(k => k in o && JSON.stringify(o[k]) !== JSON.stringify(base[k])).map(k => tags[k](o[k])).join('');

const loaded = img => (img.complete ? null : new Promise(r => { img.onload = img.onerror = r; }));

/** Lay the book out in a frame that nobody sees. */
async function frameFor(html, width) {
  const f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-same-origin'); f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
  f.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;height:1000px;border:0;visibility:hidden;`;
  const ready = new Promise(r => { f.onload = r; });
  // Margins stay inside their page here, or the space above a title would be lost
  f.srcdoc = html.replace('</style>', '\n.book-page { display: flow-root; }\n</style>');
  document.body.append(f);
  await ready;
  await Promise.race([Promise.all([f.contentDocument.fonts.ready, ...[...f.contentDocument.images].map(loaded)]), new Promise(r => setTimeout(r, 15000))]);
  return f;
}

/** { data, name, mime } */
export async function docxFile(book, name, { size = 'a5', numbers = true, cover = true } = {}) {
  const [, , pw, ph] = PAGE_SIZES.find(s => s[0] === size) || PAGE_SIZES[0];
  const side = pw < 170 ? 16 : 24, top = pw < 170 ? 18 : 25, px = 96 / 25.4;
  const colW = (pw - 2 * side) * px, colH = (ph - 2 * top) * px;
  const frame = await frameFor(await toHtml(book, { embed: false, print: { size, numbers: false, cover } }), Math.round(colW));
  try { return { data: await build(frame, { book, pw, ph, side, top, colW, colH, numbers }), name: `${name}.docx`, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }; } finally { frame.remove(); }
}

async function build(frame, { book, pw, ph, side, top, colW, colH, numbers }) {
  const doc = frame.contentDocument, win = frame.contentWindow, cs = (n, p) => win.getComputedStyle(n, p);
  const media = new Map(), links = new Map(), lists = [], notes = [], marks = new Map();
  let picId = 0;

  // ── Fonts: a book's own font files are not on the reader's computer, the next name in the list usually is ──
  const own = new Set([...doc.fonts].map(f => f.family.replace(/["']/g, '').toLowerCase()));
  const GENERIC = { serif: 'Times New Roman', 'sans-serif': 'Arial', monospace: 'Courier New', 'helvetica neue': 'Arial', helvetica: 'Arial', 'system-ui': 'Arial', cursive: 'Comic Sans MS', fantasy: 'Impact' };
  const fontNames = new Map();
  const fontOf = fam => {
    if (!fontNames.has(fam)) {
      const all = fam.split(',').map(s => s.trim().replace(/^["']|["']$/g, '')), f = all.find(x => !own.has(x.toLowerCase())) || 'Georgia';
      fontNames.set(fam, GENERIC[f.toLowerCase()] || f);
    }
    return fontNames.get(fam);
  };

  // ── Pictures ──
  async function picture(node) {
    let src = node.currentSrc || node.src;
    if (node.localName === 'svg') {
      const inner = node.querySelectorAll('image');
      if (inner.length === 1 && !node.querySelector('path, text, rect, circle')) src = inner[0].getAttribute('href');
      else {
        const c = node.cloneNode(true), r = node.getBoundingClientRect();
        c.setAttribute('width', r.width); c.setAttribute('height', r.height); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(c))}`;
      }
    }
    if (!src || /^https?:/.test(src)) return null; // pictures from the web are never fetched
    if (!media.has(src)) {
      let data = null, ext = '';
      try {
        const blob = await (await fetch(src)).blob();
        data = new Uint8Array(await blob.arrayBuffer());
        ext = data[0] === 0x89 && data[1] === 0x50 ? 'png' : data[0] === 0xff && data[1] === 0xd8 ? 'jpeg' : data[0] === 0x47 && data[1] === 0x49 ? 'gif' : '';
        if (!ext) { // Word does not know WebP, AVIF and most SVG files
          const img = new Image(); img.src = src; await img.decode();
          const r = node.getBoundingClientRect(), k = Math.min(3, 2400 / Math.max(1, r.width, r.height)), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(Math.max(r.width * k, 1))); c.height = Math.max(1, Math.round(Math.max(r.height * k, 1)));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          data = new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/png'))).arrayBuffer()); ext = 'png';
        }
      } catch { data = null; }
      media.set(src, data && { id: `rIdP${media.size + 1}`, file: `image${media.size + 1}.${ext}`, data });
    }
    return media.get(src);
  }
  const graphic = (m, w, h, alt) => {
    const id = ++picId;
    return [`<wp:docPr id="${id}" name="Picture ${id}" descr="${esc(alt)}"/>`, `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${m.file}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${m.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`];
  };
  async function inlinePicture(node) {
    const m = await picture(node), r = node.getBoundingClientRect();
    if (!m || !r.width || !r.height) return '';
    const k = Math.min(1, colW / r.width, (colH * 0.92) / r.height), w = r.width * k, h = r.height * k;
    const [pr, g] = graphic(m, w, h, node.getAttribute('alt') || node.getAttribute('aria-label') || '');
    return `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${emu(w)}" cy="${emu(h)}"/>${pr}${g}</wp:inline></w:drawing>`;
  }

  // ── Links, bookmarks and notes ──
  const wanted = new Set([...doc.querySelectorAll('a[href^="#"]')].map(a => decodeURIComponent(a.getAttribute('href').slice(1))));
  const typeOf = n => `${n.getAttribute('epub:type') || ''} ${n.getAttribute('role') || ''}`;
  const noteFor = new Map(), isNote = new Set();
  for (const a of doc.querySelectorAll('a[href^="#"]')) {
    if (!a.classList.contains('ef-noteref') && !/noteref/.test(typeOf(a))) continue;
    let n = doc.getElementById(decodeURIComponent(a.getAttribute('href').slice(1)));
    if (n && /^(a|span|sup)$/.test(n.localName)) n = n.closest('aside, li, p, div');
    if (n && n.localName !== 'section' && !n.contains(a) && n.textContent.length < 20000) { noteFor.set(a, n); isNote.add(n); }
  }
  const markName = id => { if (!marks.has(id)) marks.set(id, `b${marks.size + 1}`); return marks.get(id); };
  let markId = 0;
  const bookmark = id => { const k = ++markId; return `<w:bookmarkStart w:id="${k}" w:name="${markName(id)}"/><w:bookmarkEnd w:id="${k}"/>`; };

  // ── Paragraphs ──
  const out = { list: [] };        // where finished blocks go: paragraphs as objects, everything else as XML
  let bottom = 0, breakNext = false, waiting = []; // lower edge of the last block, page break and bookmarks before the next one

  const runOf = (n, base) => {
    const s = cs(n), r = { rFonts: fontOf(s.fontFamily), b: num(s.fontWeight) >= 600, i: /italic|oblique/.test(s.fontStyle), caps: s.textTransform === 'uppercase', smallCaps: /small-caps/.test(s.fontVariantCaps), strike: false, color: hex(s.color) || '000000', sz: Math.max(8, Math.round(num(s.fontSize) * 1.5)), u: false, vertAlign: '' };
    for (let p = n; p && p !== base.parentElement; p = p.parentElement) {
      const q = p === n ? s : cs(p);
      if (/line-through/.test(q.textDecorationLine)) r.strike = true;
      if (/underline/.test(q.textDecorationLine)) r.u = true;
      if (p !== base && /^(super|sub)$/.test(q.verticalAlign)) { r.vertAlign = q.verticalAlign === 'super' ? 'superscript' : 'subscript'; r.sz = Math.round(num(cs(p.parentElement).fontSize) * 1.5); }
      if (p === base) break;
    }
    return r;
  };
  const BLOCK = /^(block|list-item|flex|grid|flow-root|table)$/;
  const hidden = n => cs(n).display === 'none' || /pagebreak/.test(typeOf(n)) /* page numbers of a printed edition */ || /^(script|style|template|head|title|audio|video)$/.test(n.localName);
  const isBlock = n => n.nodeType === 1 && (BLOCK.test(cs(n).display) || (cs(n).float !== 'none' && !/^(img|svg)$/.test(n.localName))) && n.localName !== 'img' && n.localName !== 'svg' && n.localName !== 'math';
  const hasBlocks = n => [...n.children].some(c => !hidden(c) && (isBlock(c) || (!/^(img|svg|math)$/.test(c.localName) && hasBlocks(c))));

  /** Text and pictures of inline nodes as a list of { t, r } | { x } pieces, blanks as a browser shows them. */
  async function inline(nodes, base, inNote) {
    const parts = [];
    const walk = async (n, link) => {
      if (n.nodeType === 3) {
        const p = n.parentElement, ws = cs(p).whiteSpace, keep = /pre|break-spaces/.test(ws) && ws !== 'pre-line';
        if (n.data) parts.push({ t: keep ? n.data : n.data.replace(/[ \t\r\n\f]+/g, ' '), keep, r: runOf(p, base), link });
        return;
      }
      if (n.nodeType !== 1 || hidden(n)) return;
      if (isNote.has(n) && !inNote) return;
      if (n.id && wanted.has(n.id) && !isNote.has(n)) parts.push({ x: bookmark(n.id) });
      if (n.localName === 'br') { parts.push({ x: '<w:r><w:br/></w:r>', br: true }); return; }
      if (n.localName === 'img' || n.localName === 'svg') { const d = await inlinePicture(n); if (d) parts.push({ x: `<w:r>${d}</w:r>`, link, pic: true }); return; }
      if (n.localName === 'a') {
        if (inNote && (/backlink/.test(typeOf(n)) || (n.getAttribute('href') || '').startsWith('#'))) return;
        if (noteFor.has(n) && !inNote) {
          const r = { ...runOf(n.parentElement, base), vertAlign: 'superscript', u: false };
          notes.push(await noteBody(noteFor.get(n)));
          const last = parts[parts.length - 1]; if (last?.t && !last.keep) last.t = last.t.replace(/ $/, '');
          parts.push({ note: notes.length + 1, r }); return;
        }
        const h = n.getAttribute('href') || '';
        if (h.startsWith('#') && h.length > 1) link = { anchor: markName(decodeURIComponent(h.slice(1))) };
        else if (/^(https?|mailto|tel):/i.test(h)) { if (!links.has(h)) links.set(h, `rIdL${links.size + 1}`); link = { id: links.get(h) }; }
      }
      for (const c of n.childNodes) await walk(c, link);
    };
    for (const n of nodes) await walk(n, null);
    // Blanks at line ends and doubled blanks disappear
    let blank = true;
    for (const p of parts) {
      if (p.br) { blank = true; continue; }
      if (p.t === undefined) { if (p.pic || p.note) blank = false; continue; }
      if (p.keep) { blank = false; continue; }
      if (blank) p.t = p.t.replace(/^ /, '');
      if (p.t) blank = p.t.endsWith(' ');
    }
    for (let i = parts.length - 1, end = true; i >= 0 && end; i--) { if (parts[i].t !== undefined) { if (!parts[i].keep) parts[i].t = parts[i].t.replace(/ $/, ''); end = !parts[i].t; } else end = !(parts[i].pic || parts[i].note || parts[i].br); }
    while (parts.length && parts[parts.length - 1].br) parts.pop();
    return parts.filter(p => p.t !== '');
  }

  function styleFor(n, ctx) {
    const h = n.closest('h1, h2, h3, h4, h5, h6');
    if (ctx.note) return 'FootnoteText';
    if (n.closest('.bk-title')) return 'Title';
    if (n.closest('.bk-subtitle')) return 'Subtitle';
    if (n.closest('.ef-toc')) return h ? 'TOCHeading' : `TOC${Math.min(3, Math.max(1, ctx.level + 1))}`;
    if (h && !ctx.cell) return `Heading${h.localName[1]}`;
    if (ctx.cell) return 'TableText';
    if (n.closest('figcaption, caption')) return 'Caption';
    if (n.closest('pre')) return 'Code';
    if (n.closest('.ef-verse')) return 'Verse';
    if (ctx.level >= 0) return 'ListParagraph';
    if (n.closest('blockquote')) return 'Quote';
    return 'Normal';
  }

  function borders(n, section) {
    let xml = '', fill = '';
    for (let p = n; p && p !== section && !/^(td|th|li)$/.test(p.localName); p = p.parentElement) {
      const s = cs(p);
      if (!fill) fill = hex(s.backgroundColor);
      if (!xml) xml = ['Top', 'Left', 'Bottom', 'Right'].map(k => { const w = num(s[`border${k}Width`]); return w && s[`border${k}Style`] !== 'none' ? `<w:${k.toLowerCase()} w:val="single" w:sz="${Math.max(2, Math.round(w * 6))}" w:space="${Math.min(24, Math.round(num(s[`padding${k}`]) * 0.75))}" w:color="${hex(s[`border${k}Color`]) || 'auto'}"/>` : ''; }).join('');
    }
    return [xml, fill];
  }

  async function paragraph(nodes, base, ctx) {
    const parts = await inline(nodes, base, ctx.note);
    if (!parts.some(p => p.t !== undefined || p.pic || p.note || p.br)) { waiting.push(...parts.map(p => p.x || '')); return; }
    const range = doc.createRange(); range.setStartBefore(nodes[0]); range.setEndAfter(nodes[nodes.length - 1]);
    const box = base.getBoundingClientRect(), s = cs(base), whole = nodes.length === base.childNodes.length, r = whole ? box : range.getBoundingClientRect();
    const inner = { l: box.left + num(s.paddingLeft) + num(s.borderLeftWidth), r: box.right - num(s.paddingRight) - num(s.borderRightWidth) };
    const style = styleFor(base, ctx), list = ctx.item && !ctx.item.used ? ctx.item : null;
    if (list) list.used = true;
    const first = num(s.textIndent), [pBdr, shd] = borders(base, ctx.section);
    const rtl = s.direction === 'rtl', align = { center: 'center', right: rtl ? 'left' : 'right', end: 'right', justify: 'both', left: rtl ? 'right' : 'left', '-webkit-center': 'center' }[s.textAlign] || 'left';
    const single = !parts.some(p => p.t !== undefined || p.note);
    const p = {
      keepNext: /^(Heading|Title|TOCHeading)/.test(style), numPr: list?.num || null, pBdr, shd, bidi: rtl,
      spacing: [Math.max(0, Math.min(3600, tw(r.top - bottom))), tw(num(s.lineHeight) || num(s.fontSize) * 1.2)],
      ind: [Math.max(0, tw(inner.l - ctx.left)), Math.max(0, tw(ctx.right - inner.r)), list?.num ? -Math.min(400, Math.max(280, tw(num(s.fontSize)) * 1.4 | 0)) : single ? 0 : tw(first)],
      jc: align,
    };
    if (rtl) p.ind = [p.ind[1], p.ind[0], p.ind[2]];
    if (breakNext) { p.pageBreakBefore = true; breakNext = false; }
    bottom = Math.max(bottom, r.bottom);
    out.list.push({ style, p, base: runOf(base, base), before: waiting.join(''), parts });
    waiting = [];
  }

  async function blocks(node, ctx) {
    let run = [];
    const flush = async () => { if (run.length && run.some(n => n.nodeType === 1 || n.data.trim())) await paragraph(run, node, ctx); run = []; };
    for (const c of [...node.childNodes]) {
      if (c.nodeType !== 1 && c.nodeType !== 3) continue;
      if (c.nodeType === 3) { run.push(c); continue; }
      if (hidden(c) || (isNote.has(c) && !ctx.note)) continue;
      if (!isBlock(c) && (/^(img|svg|math|br)$/.test(c.localName) || !hasBlocks(c))) { run.push(c); continue; }
      await flush();
      if (c.id && wanted.has(c.id)) waiting.push(bookmark(c.id));
      await block(c, ctx);
    }
    await flush();
  }

  async function block(c, ctx) {
    const tag = c.localName;
    if (tag === 'hr') {
      const r = c.getBoundingClientRect(), text = c.classList.contains('ef-pagebreak') ? '' : (cs(c, '::before').content || '').replace(/^"|"$/g, '');
      if (c.classList.contains('ef-pagebreak')) { breakNext = true; return; }
      const line = !text || text === 'none' || text === 'normal' ? num(cs(c).borderTopWidth) > 0 : false, s = cs(c), run = runOf(c, c);
      const color = hex(line ? s.borderTopColor : cs(c, '::before').color) || '808080', gap = Math.max(0, r.top - bottom), inset = line ? Math.max(0, tw((colW - r.width) / 2)) : 0;
      out.list.push({ style: 'Normal', p: { keepNext: false, numPr: null, pBdr: line ? `<w:top w:val="single" w:sz="6" w:space="1" w:color="${color}"/>` : '', shd: '', bidi: false, spacing: [tw(gap), tw(Math.max(r.height, num(s.fontSize)))], ind: [inset, inset, 0], jc: 'center' }, base: run, before: waiting.join(''), parts: line || !text || /^(none|normal)$/.test(text) ? [] : [{ t: text, r: { ...run, color } }] });
      waiting = []; bottom = Math.max(bottom, r.bottom);
      return;
    }
    if (tag === 'table' || cs(c).display === 'table') { if (c.rows) return table(c, ctx); }
    if (tag === 'ul' || tag === 'ol') {
      const level = Math.min(8, ctx.level + 1);
      let n = c.start || 1, id = 0, kind = '';
      for (const li of c.children) {
        if (li.localName !== 'li') { if (!hidden(li)) await block(li, { ...ctx, level, item: null }); continue; }
        if (hidden(li) || (isNote.has(li) && !ctx.note)) { n++; continue; }
        const type = cs(li).listStyleType, fmt = { none: '', disc: 'bullet', circle: 'bullet', square: 'bullet', 'lower-alpha': 'lowerLetter', 'lower-latin': 'lowerLetter', 'upper-alpha': 'upperLetter', 'upper-latin': 'upperLetter', 'lower-roman': 'lowerRoman', 'upper-roman': 'upperRoman' }[type] ?? (tag === 'ol' ? 'decimal' : 'bullet');
        if (li.hasAttribute('value') && li.value !== n) { n = li.value; kind = ''; }
        const sign = type === 'none' ? '' : fmt === 'bullet' ? `bullet ${type}` : fmt;
        if (sign && sign !== kind) { lists.push({ fmt, sign: { circle: '○', square: '▪' }[type] || '•', start: n, level }); id = lists.length; }
        kind = sign; n++;
        if (li.id && wanted.has(li.id)) waiting.push(bookmark(li.id));
        await blocks(li, { ...ctx, level, item: sign ? { num: [id, level], used: false } : null });
      }
      return;
    }
    await blocks(c, ctx);
  }

  async function table(t, ctx) {
    if (t.caption) await blocks(t.caption, { ...ctx, item: null });
    const rows = [...t.rows].filter(r => !hidden(r) && r.cells.length);
    if (!rows.length) return;
    // Column edges from the layout; cells that span rows leave a mark in the rows below
    const box = t.getBoundingClientRect(), grid = [];
    rows.forEach((r, y) => { let x = 0; grid[y] ||= []; for (const c of r.cells) { while (grid[y][x]) x++; for (let j = 0; j < c.rowSpan && y + j < rows.length; j++) for (let i = 0; i < c.colSpan; i++) (grid[y + j] ||= [])[x + i] = { c, first: j === 0, lead: i === 0, x }; x += c.colSpan; } });
    const n = Math.max(...grid.map(g => g.length)), widths = Array(n).fill(0);
    for (const g of grid) for (let x = 0; x < n; x++) if (g[x] && g[x].c.colSpan === 1) widths[x] = Math.max(widths[x], g[x].c.getBoundingClientRect().width);
    for (let x = 0; x < n; x++) if (!widths[x]) widths[x] = box.width / n;
    const k = Math.min(1, colW / widths.reduce((a, b) => a + b, 0)), saved = [out.list, bottom, waiting];
    let xml = '';
    const gap = Math.max(0, box.top - bottom);
    for (let y = 0; y < rows.length; y++) {
      const head = rows[y].parentElement.localName === 'thead';
      xml += `<w:tr><w:trPr><w:cantSplit/>${head ? '<w:tblHeader/>' : ''}</w:trPr>`;
      for (let x = 0; x < n;) {
        const g = grid[y][x];
        if (!g) { xml += `<w:tc><w:tcPr><w:tcW w:w="${tw(widths[x] * k)}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`; x++; continue; }
        const span = Math.min(g.c.colSpan, n - x), w = widths.slice(x, x + span).reduce((a, b) => a + b, 0) * k, s = cs(g.c), r = g.c.getBoundingClientRect();
        const edge = ['Top', 'Left', 'Bottom', 'Right'].map(d => { const bw = num(s[`border${d}Width`]); return bw && s[`border${d}Style`] !== 'none' ? `<w:${d.toLowerCase()} w:val="single" w:sz="${Math.max(2, Math.round(bw * 6))}" w:space="0" w:color="${hex(s[`border${d}Color`]) || 'auto'}"/>` : ''; }).join('');
        const fill = hex(s.backgroundColor) || hex(cs(rows[y]).backgroundColor);
        const mar = ['Top', 'Left', 'Bottom', 'Right'].map(d => `<w:${d.toLowerCase()} w:w="${tw(num(s[`padding${d}`]))}" w:type="dxa"/>`).join('');
        out.list = []; waiting = [];
        if (g.first) {
          bottom = r.top + num(s.paddingTop) + num(s.borderTopWidth);
          if (/middle|bottom/.test(s.verticalAlign)) { const f = g.c.querySelector('p, div, ul, ol') || null; const q = doc.createRange(); q.selectNodeContents(f || g.c); bottom = Math.max(bottom, q.getBoundingClientRect().top); }
          await blocks(g.c, { ...ctx, cell: true, item: null, level: -1, left: r.left + num(s.paddingLeft) + num(s.borderLeftWidth), right: r.right - num(s.paddingRight) - num(s.borderRightWidth) });
        }
        const list = out.list, last = list[list.length - 1];
        xml += `<w:tc><w:tcPr><w:tcW w:w="${tw(w)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${g.c.rowSpan > 1 ? `<w:vMerge${g.first ? ' w:val="restart"' : ''}/>` : ''}${edge ? `<w:tcBorders>${edge}</w:tcBorders>` : ''}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}<w:tcMar>${mar}</w:tcMar>${/middle|bottom/.test(s.verticalAlign) ? `<w:vAlign w:val="${s.verticalAlign === 'middle' ? 'center' : 'bottom'}"/>` : ''}</w:tcPr>`;
        xml += '\u0001' + (tableCells.push(last && !(typeof last === 'string') ? list : [...list, '<w:p/>']) - 1) + '\u0001</w:tc>';
        x += span;
      }
      xml += '</w:tr>';
    }
    [out.list, bottom, waiting] = saved;
    const left = Math.max(0, tw(box.left - ctx.left));
    // An empty line carries the distance above, and a page break when one is due
    if (gap > 4 || breakNext || waiting.length || typeof out.list[out.list.length - 1] === 'string') { out.list.push(`<w:p><w:pPr>${breakNext ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="0" w:after="0" w:line="${Math.max(20, tw(gap))}" w:lineRule="exact"/></w:pPr>${waiting.join('')}</w:p>`); breakNext = false; waiting = []; }
    out.list.push(`<w:tbl><w:tblPr><w:tblW w:w="${tw(widths.reduce((a, b) => a + b, 0) * k)}" w:type="dxa"/><w:tblInd w:w="${left}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${tw(w * k)}"/>`).join('')}</w:tblGrid>${xml}</w:tbl>`);
    bottom = Math.max(bottom, box.bottom);
  }
  const tableCells = [];

  async function noteBody(n) {
    const saved = [out.list, bottom, waiting, breakNext], r = n.getBoundingClientRect();
    out.list = []; waiting = []; breakNext = false; bottom = r.top;
    const ctx = { note: true, level: -1, item: null, section: n.closest('section'), left: r.left, right: r.right };
    if (hasBlocks(n)) await blocks(n, ctx); else await paragraph([...n.childNodes], n, ctx);
    const list = out.list;
    [out.list, bottom, waiting, breakNext] = saved;
    // The number typed at the start is replaced by Word's own
    const p = list[0]?.parts?.find(x => x.t !== undefined);
    if (p) p.t = p.t.replace(/^\s*[[(]?(\d{1,4}|\*|†|↩|↑)[\])]?[.:]?\s+/, '').replace(/^\s*[↩↑]\s*/, '');
    return list;
  }

  // ── The whole book ──
  let coverXml = '', tocAt = null;
  for (const sec of doc.querySelectorAll('section.book-page')) {
    if (sec.classList.contains('book-cover')) {
      const img = sec.querySelector('img'), m = img && await picture(img);
      if (!m) continue;
      const W = pw * 96 / 25.4, H = ph * 96 / 25.4, k = Math.min(W / (img.naturalWidth || W), H / (img.naturalHeight || H)), w = (img.naturalWidth || W) * k, h = (img.naturalHeight || H) * k;
      const [pr, g] = graphic(m, w, h, img.alt);
      coverXml = `<w:p><w:pPr><w:sectPr>${pageXml()}</w:sectPr></w:pPr>${sec.id && wanted.has(sec.id) ? bookmark(sec.id) : ''}<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${Math.round((W - w) / 2 * 9525)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${Math.round((H - h) / 2 * 9525)}</wp:posOffset></wp:positionV><wp:extent cx="${emu(w)}" cy="${emu(h)}"/><wp:wrapNone/>${pr}${g}</wp:anchor></w:drawing></w:r></w:p>`;
      continue;
    }
    const s = cs(sec), r = sec.getBoundingClientRect(), from = out.list.length;
    bottom = r.top; breakNext = out.list.length > 0;
    if (sec.id && wanted.has(sec.id)) waiting.push(bookmark(sec.id));
    await blocks(sec, { section: sec, level: -1, item: null, left: r.left + num(s.paddingLeft), right: r.right - num(s.paddingRight) });
    if (sec.classList.contains('ef-toc') && !tocAt) { const a = out.list.findIndex((x, i) => i >= from && /^TOC\d/.test(x.style)); if (a >= 0) tocAt = [a, out.list.length - 1]; }
  }
  if (waiting.length) out.list.push(`<w:p>${waiting.join('')}</w:p>`);

  // ── Styles: the most common value of each property among the paragraphs that use the style ──
  const all = [...out.list, ...tableCells.flat(), ...notes.flat()].filter(x => typeof x === 'object'), used = {};
  const common = (list, get) => { const c = new Map(); let best = null, top1 = 0; for (const x of list) { const v = get(x), key = JSON.stringify(v), k = (c.get(key) || 0) + 1; c.set(key, k); if (k > top1) { top1 = k; best = v; } } return best; };
  for (const id of new Set(['Normal', ...all.map(x => x.style)])) {
    const list = all.filter(x => x.style === id);
    if (!list.length) { const b = all[0]?.base || { rFonts: 'Georgia', sz: 21 }; used[id] = { p: {}, r: { rFonts: b.rFonts, sz: b.sz, color: '000000' } }; continue; }
    used[id] = { p: Object.fromEntries(['keepNext', 'pBdr', 'shd', 'bidi', 'spacing', 'ind', 'jc'].map(k => [k, common(list, x => x.p[k])])), r: Object.fromEntries(R_ORDER.map(k => [k, common(list, x => x.base[k])])) };
  }
  const stylesXml = `${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:lang w:val="${esc(book.meta.language || 'en')}"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>${Object.entries(used).map(([id, u]) => { const [nm, lvl] = STYLES[id]; return `<w:style w:type="paragraph"${id === 'Normal' ? ' w:default="1"' : /^(Verse|Code|TableText)$/.test(id) ? ' w:customStyle="1"' : ''} w:styleId="${id}"><w:name w:val="${nm}"/>${id === 'Normal' ? '' : '<w:basedOn w:val="Normal"/>'}${/^Heading|^Title|^Subtitle/.test(id) ? '<w:next w:val="Normal"/>' : ''}<w:qFormat/><w:pPr>${props(u.p, P_ORDER, pTag).replace(/(<w:jc [^>]*>)?$/, m => m + (lvl === undefined ? '' : `<w:outlineLvl w:val="${lvl}"/>`))}</w:pPr><w:rPr>${props(u.r, R_ORDER, rTag)}</w:rPr></w:style>`; }).join('')}</w:styles>`;

  const runXml = (r, style, content) => { const pr = props(r, R_ORDER, rTag, used[style].r); return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${content}</w:r>`; };
  const textXml = t => t.split(/(\n|\t)/).map(x => (x === '\n' ? '<w:br/>' : x === '\t' ? '<w:tab/>' : x ? `<w:t xml:space="preserve">${esc(x)}</w:t>` : '')).join('');
  const paraXml = (x, extra = ['', '']) => {
    if (typeof x === 'string') return x;
    const u = used[x.style], ppr = `${x.style === 'Normal' ? '' : `<w:pStyle w:val="${x.style}"/>`}${props({ ...x.p, pageBreakBefore: !!x.p.pageBreakBefore }, P_ORDER, { ...pTag, pBdr: v => (v ? pTag.pBdr(v) : ''), shd: v => (v ? pTag.shd(v) : '<w:shd w:val="clear" w:color="auto" w:fill="auto"/>') }, { pageBreakBefore: false, numPr: null, ...u.p })}`;
    let body = '';
    for (let i = 0; i < x.parts.length; i++) {
      const p = x.parts[i];
      // Neighbouring pieces that look the same become one
      if (p.t !== undefined) while (x.parts[i + 1]?.t !== undefined && x.parts[i + 1].link === p.link && JSON.stringify(x.parts[i + 1].r) === JSON.stringify(p.r)) p.t += x.parts[++i].t;
      const xml = p.t !== undefined ? runXml(p.r, x.style, textXml(p.t)) : p.note ? runXml(p.r, x.style, `<w:footnoteReference w:id="${p.note}"/>`) : p.x;
      body += p.link ? `<w:hyperlink ${p.link.id ? `r:id="${p.link.id}"` : `w:anchor="${p.link.anchor}"`} w:history="1">${xml}</w:hyperlink>` : xml;
    }
    return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${extra[0]}${x.before}${body}${extra[1]}</w:p>`;
  };
  const cells = xml => xml.replace(/\u0001(\d+)\u0001/g, (_, i) => tableCells[i].map(x => cells(paraXml(x))).join(''));
  const fld = t => `<w:r><w:fldChar w:fldCharType="${t}"/></w:r>`;
  const bodyXml = out.list.map((x, i) => cells(paraXml(x, tocAt ? [i === tocAt[0] ? `${fld('begin')}<w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText></w:r>${fld('separate')}` : '', i === tocAt[1] ? fld('end') : ''] : undefined))).join('\n');
  function pageXml() { return `<w:type w:val="nextPage"/><w:pgSz w:w="${mm(pw)}" w:h="${mm(ph)}"/><w:pgMar w:top="${mm(top)}" w:right="${mm(side)}" w:bottom="${mm(top)}" w:left="${mm(side)}" w:header="${mm(8)}" w:footer="${mm(8)}" w:gutter="0"/>`; }
  const tail = typeof out.list[out.list.length - 1] === 'string' ? '<w:p/>' : '';
  const documentXml = `${HEAD}<w:document ${NS}><w:body>${coverXml}${bodyXml}${tail}<w:sectPr>${numbers ? '<w:footerReference w:type="default" r:id="rIdF"/>' : ''}${pageXml()}</w:sectPr></w:body></w:document>`;

  const numberingXml = `${HEAD}<w:numbering ${NS}>${lists.map((l, i) => `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="hybridMultilevel"/>${Array.from({ length: 9 }, (_, v) => `<w:lvl w:ilvl="${v}"><w:start w:val="${v === l.level ? l.start : 1}"/><w:numFmt w:val="${l.fmt}"/><w:lvlText w:val="${l.fmt === 'bullet' ? l.sign : `%${v + 1}.`}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 * (v + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('')}</w:abstractNum>`).join('')}${lists.map((_, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${i}"/></w:num>`).join('')}</w:numbering>`;
  const footnotesXml = `${HEAD}<w:footnotes ${NS}><w:footnote w:type="separator" w:id="0"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="1"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${notes.map((n, i) => { const ref = '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>'; return `<w:footnote w:id="${i + 2}">${n.length ? n.map((x, j) => cells(paraXml(x, j ? undefined : [ref, '']))).join('') : `<w:p>${ref}</w:p>`}</w:footnote>`; }).join('')}</w:footnotes>`;
  const font = used.Normal.r;
  const footerXml = `${HEAD}<w:ftr ${NS}><w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:ind w:left="0" w:right="0" w:firstLine="0"/><w:jc w:val="center"/></w:pPr>${['begin', 'i', 'separate', 't', 'end'].map(t => `<w:r><w:rPr>${rTag.rFonts(font.rFonts)}<w:color w:val="555555"/><w:sz w:val="18"/></w:rPr>${t === 'i' ? '<w:instrText xml:space="preserve"> PAGE </w:instrText>' : t === 't' ? '<w:t>1</w:t>' : `<w:fldChar w:fldCharType="${t}"/>`}</w:r>`).join('')}</w:p></w:ftr>`;

  const m = book.meta, now = new Date().toISOString().replace(/\.\d+Z/, 'Z'), pics = [...media.values()].filter(Boolean), enc = s => new TextEncoder().encode(s);
  const rels = [['rIdS', 'styles', 'styles.xml'], ['rIdN', 'numbering', 'numbering.xml'], ['rIdT', 'settings', 'settings.xml'], ['rIdO', 'footnotes', 'footnotes.xml'], ...(numbers ? [['rIdF', 'footer', 'footer1.xml']] : []), ...pics.map(p => [p.id, 'image', `media/${p.file}`])];
  const web = [...links].map(([h, id]) => `<Relationship Id="${id}" Type="${REL}hyperlink" Target="${esc(h)}" TargetMode="External"/>`).join('');
  const relsXml = (list, more = '') => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, t, to]) => `<Relationship Id="${id}" Type="${REL}${t}" Target="${to}"/>`).join('')}${more}</Relationships>`;
  const type = (n, t) => `<Override PartName="/${n}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${t}+xml"/>`;
  const files = {
    '[Content_Types].xml': `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${['png', 'jpeg', 'gif'].map(e => `<Default Extension="${e}" ContentType="image/${e}"/>`).join('')}${type('word/document.xml', 'document.main')}${type('word/styles.xml', 'styles')}${type('word/numbering.xml', 'numbering')}${type('word/settings.xml', 'settings')}${type('word/footnotes.xml', 'footnotes')}${numbers ? type('word/footer1.xml', 'footer') : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    'docProps/core.xml': `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(m.title || '')}</dc:title><dc:creator>${esc(m.creators.filter(c => c.role === 'aut').map(c => c.name).join(', '))}</dc:creator><dc:language>${esc(m.language || '')}</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
    'word/document.xml': documentXml, 'word/styles.xml': stylesXml, 'word/numbering.xml': numberingXml, 'word/footnotes.xml': footnotesXml,
    'word/settings.xml': `${HEAD}<w:settings ${NS}><w:footnotePr><w:footnote w:id="0"/><w:footnote w:id="1"/></w:footnotePr><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
    'word/_rels/document.xml.rels': relsXml(rels, web),
    'word/_rels/footnotes.xml.rels': relsXml(pics.map(p => [p.id, 'image', `media/${p.file}`]), web),
    ...(numbers ? { 'word/footer1.xml': footerXml } : {}),
  };
  const zip = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, enc(v)]));
  for (const p of pics) zip[`word/media/${p.file}`] = [p.data, { level: 0 }];
  return (await fflate()).zipSync(zip);
}
