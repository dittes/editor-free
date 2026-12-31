// docx-read.js
// Opens Word files. Text, formatting, styles, lists, tables, pictures, notes, comments, tracked
// changes, headers, footers and sections become the document model. What the editor cannot change
// (charts, shapes, formulas, bookmarks, form fields …) is kept as raw XML in its place, and the XML
// of every block is remembered, so parts you do not touch are written back exactly as they were.

import { fflate } from './lib.js';
import { W, R, dec, enc, esc, parseXml, kid, kids, val, attr, num, flag, all, xmlOf, key, round } from './ox.js';
import { readTheme, readRPr, readPPr, readBorders, colorOf, splitXml } from './props.js';
import { readStyles, findStyle } from './styles.js';
import { readNumbering, symbolChar } from './lists.js';
import { fromHtml, toHtml } from './model.js';
import { uid } from './doc.js';

export const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff', emf: 'image/x-emf', wmf: 'image/x-wmf' };
const SHOWN = /^image\/(png|jpeg|gif|bmp|webp|svg\+xml)$/;
const STRICT = [['http://purl.oclc.org/ooxml/wordprocessingml/main', W], ['http://purl.oclc.org/ooxml/officeDocument/relationships', R], ['http://purl.oclc.org/ooxml/drawingml/', 'http://schemas.openxmlformats.org/drawingml/2006/'], ['http://purl.oclc.org/ooxml/officeDocument/math', 'http://schemas.openxmlformats.org/officeDocument/2006/math']];
const PT = 12700;
export class DocxError extends Error { constructor(code) { super(code); this.code = code; } }

export async function readDocx(bytes) {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new DocxError('old'); // .doc, or an encrypted .docx
  const { unzipSync, zipSync } = await fflate();
  let files;
  try { files = unzipSync(bytes); } catch { throw new DocxError('damaged'); }
  if (files.mimetype || files['content.xml']) {
    const { isOdt, isLocked, odtToDocx } = await import('../../shared/odt.js');
    if (isLocked(files)) throw new DocxError('old');
    if (!isOdt(files)) throw new DocxError('notword');
    let made; try { made = odtToDocx(files, zipSync); } catch (err) { console.warn(err); throw new DocxError('damaged'); }
    return readDocx(made);
  }
  for (const [name, data] of Object.entries(files)) {
    if (!/\.(xml|rels)$/i.test(name) || data.length > 6e7) continue;
    if (data.length > 200 && dec(data.subarray(0, 4000)).includes('purl.oclc.org/ooxml')) { let s = dec(data); for (const [a, b] of STRICT) s = s.replaceAll(a, b); files[name] = enc(s.replace(/ w:conformance="strict"/, '')); }
  }
  const xml = p => { try { return files[p] ? parseXml(dec(files[p])) : null; } catch { return null; } };
  const main = [...(xml('_rels/.rels')?.getElementsByTagName('Relationship') || [])].find(r => /\/officeDocument$/.test(r.getAttribute('Type')))?.getAttribute('Target')?.replace(/^\//, '') || 'word/document.xml';
  const doc = xml(main);
  if (!doc || kid(doc.documentElement, 'body') === null) throw new DocxError('notword');
  return new Reader(files, main, doc, xml).read();
}

const resolvePath = (base, target) => { if (target.startsWith('/')) return target.slice(1); const out = base.split('/').slice(0, -1); for (const s of target.split('/')) { if (s === '..') out.pop(); else if (s !== '.') out.push(s); } return out.join('/'); };
export const relsPath = part => part.replace(/([^/]+)$/, '_rels/$1.rels');

class Reader {
  constructor(files, main, doc, xml) {
    Object.assign(this, { files, main, doc, xml });
    this.raw = new Map(); this.media = new Map(); this.byPath = new Map(); this.crops = [];
    this.originals = []; this.warn = new Set();
  }
  rels(part) {
    const m = new Map();
    for (const r of this.xml(relsPath(part))?.getElementsByTagName('Relationship') || []) m.set(r.getAttribute('Id'), { type: (r.getAttribute('Type') || '').split('/').pop(), target: r.getAttribute('TargetMode') === 'External' ? r.getAttribute('Target') : resolvePath(part, r.getAttribute('Target') || ''), external: r.getAttribute('TargetMode') === 'External' });
    return m;
  }
  addRaw(xml, info = {}) { const k = `k${this.raw.size + 1}`; this.raw.set(k, { xml, part: this.ctx?.part || this.main, ...info }); return k; }

  read() {
    const { doc, main, xml } = this, rels = this.rels(main), of = type => [...rels.values()].find(r => r.type === type && !r.external)?.target;
    const keep = s => this.addRaw(s);
    this.theme = readTheme(xml(of('theme')));
    this.styles = readStyles(xml(of('styles')), this.theme, keep);
    this.lists = readNumbering(xml(of('numbering')), this.theme, keep);
    const settings = xml(of('settings'))?.documentElement;
    const mode = [...all(settings, 'compatSetting')].find(c => val(c, 'name') === 'compatibilityMode');
    const paths = { styles: of('styles'), numbering: of('numbering'), settings: of('settings'), footnotes: of('footnotes'), endnotes: of('endnotes'), comments: of('comments'), commentsExtended: of('commentsExtended') };

    this.keepOriginals = true;
    this.ctx = { part: main, rels, cms: new Set(), fields: [] };
    const body = kid(doc.documentElement, 'body'), sections = [], out = [];
    let blocks = [];
    this.onSection = s => { const sec = this.section(s, rels); sections.push(sec); out.push({ sec: sec.id, blocks }); blocks = []; };
    for (const b of this.blocks(body, true)) { if (b.sect) this.onSection(b.sect); else blocks.push(b.html); }
    const last = kid(body, 'sectPr');
    if (blocks.length || !out.length || last) { if (!blocks.length && out.length && !last) void 0; else { const sec = this.section(last, rels); sections.push(sec); out.push({ sec: sec.id, blocks: blocks.length ? blocks : ['<p></p>'] }); } }
    this.keepOriginals = false;

    const notes = {}, parts = {}, comments = {};
    for (const [path, tag, k, type] of [[paths.footnotes, 'footnote', 'f', 'footnote'], [paths.endnotes, 'endnote', 'e', 'endnote']]) {
      const d = path && xml(path);
      if (!d) continue;
      this.ctx = { part: path, rels: this.rels(path), cms: new Set(), fields: [] };
      for (const x of kids(d.documentElement, tag)) { if (/separator|continuation/i.test(val(x, 'type'))) continue; notes[`${k}${val(x, 'id')}`] = { type, html: this.canonical(this.blocks(x).map(b => b.html || '').join('')) || '<p></p>', xml: xmlOf(x) }; }
      for (const n of Object.values(notes)) n.was = n.html;
    }
    for (const sec of sections) for (const kind of ['hdr', 'ftr']) for (const path of Object.values(sec[kind])) {
      if (parts[path]) continue;
      const d = xml(path);
      if (!d) { parts[path] = { html: '<p></p>' }; continue; }
      this.ctx = { part: path, rels: this.rels(path), cms: new Set(), fields: [] };
      const html = this.canonical(this.blocks(d.documentElement).map(b => b.html || '').join('')) || '<p></p>';
      parts[path] = { html, was: html };
    }
    const cx = new Map([...all(xml(paths.commentsExtended)?.documentElement, 'commentEx')].map(c => { const g = n => c.getAttribute(`w15:${n}`); return [g('paraId'), { parent: g('paraIdParent'), done: g('done') === '1' }]; }));
    const byPara = new Map();
    for (const c of kids(xml(paths.comments)?.documentElement, 'comment')) {
      const id = val(c, 'id'), ps = all(c, 'p'), pid = ps.at(-1)?.getAttribute('w14:paraId');
      comments[id] = { author: val(c, 'author'), initials: val(c, 'initials'), date: val(c, 'date'), text: ps.map(p => all(p, 't').map(x => x.textContent).join('')).join('\n') };
      if (pid) byPara.set(pid, id);
    }
    for (const [pid, id] of byPara) { const e = cx.get(pid); if (e?.done) comments[id].done = true; if (e?.parent && byPara.has(e.parent)) comments[id].parent = byPara.get(e.parent); }

    const core = xml('docProps/core.xml'), g = nm => all(core?.documentElement, nm)[0]?.textContent.trim() || '';
    const bg = kid(doc.documentElement, 'background');
    return {
      body: out, sections, styles: this.styles, lists: this.lists, notes, comments, parts, media: this.media, raw: this.raw, originals: this.originals, crops: this.crops, warnings: [...this.warn],
      meta: { title: g('title'), author: g('creator'), subject: g('subject'), keywords: g('keywords'), description: g('description'), language: g('language') },
      evenOdd: !!flag(kid(settings, 'evenAndOddHeaders')), track: !!flag(kid(settings, 'trackRevisions')), tabStop: (num(kid(settings, 'defaultTabStop')) || 720) / 20, compat: +val(mode) || 12,
      background: bg && flag(kid(settings, 'displayBackgroundShape')) ? (colorOf(bg, this.theme, 'color') || '').replace('auto', '') : '',
      origin: { files: this.files, main, paths },
    };
  }
  canonical(html) { return [...fromHtml(html).children].map(toHtml).join(''); }

  section(s, rels) {
    const g = (n, a, d) => { const v = num(n, a); return v == null ? d : v / 20; }, sz = kid(s, 'pgSz'), mar = kid(s, 'pgMar'), cols = kid(s, 'cols'), pn = kid(s, 'pgNumType');
    const sec = { id: uid('s'), type: val(kid(s, 'type')) || 'nextPage', w: g(sz, 'w', 595.3), h: g(sz, 'h', 841.9), mt: g(mar, 'top', 72), mr: g(mar, 'right', 72), mb: g(mar, 'bottom', 72), ml: g(mar, 'left', 72), hd: g(mar, 'header', 35.4), ft: g(mar, 'footer', 35.4), gut: g(mar, 'gutter', 0), cols: Math.max(num(cols, 'num') || kids(cols, 'col').length || 1, 1), gap: g(cols, 'space', 36), hdr: {}, ftr: {} };
    if (sec.w - sec.ml - sec.mr < 40) { sec.ml = sec.mr = Math.max(0, (sec.w - 100) / 4); }
    if (flag(kid(s, 'titlePg'))) sec.title = true;
    if (cols && flag({ getAttributeNS: () => attr(cols, 'sep') ?? '0' })) sec.line = true;
    if (num(pn, 'start') != null) sec.start = num(pn, 'start');
    if (attr(pn, 'fmt')) sec.fmt = val(pn, 'fmt');
    for (const [tag, kind] of [['headerReference', 'hdr'], ['footerReference', 'ftr']]) for (const r of kids(s, tag)) { const rel = rels.get(r.getAttributeNS(R, 'id')); if (rel) sec[kind][val(r, 'type') || 'default'] = rel.target; }
    if (s) sec.xml = xmlOf(s);
    return sec;
  }

  // ─── Blocks ────────────────────────────────────────────────────────────────

  /** Body, cell, note or header content → [{ html } | { sect }] */
  *blocks(root, top = false) {
    let toc = null;
    const out = (html, xml, clean = true) => {
      if (!html) return { html: '' };
      if (!top || !clean) return { html: top ? this.canonical(html) : html };
      html = this.canonical(html);
      this.originals.push({ html, xml });
      return { html: html.replace(/^<(p|table|div)/, `<$1 data-o="${this.originals.length - 1}"`).replace(/^<(p|table|div) data-o="(\d+)"([^>]*)>/, '<$1$3 data-o="$2">') };
    };
    for (const n of [...root.children]) {
      const depth = this.fieldDepth(n);
      if (toc) {
        toc.nodes.push(n); toc.depth += depth.net;
        if (toc.depth <= 0) { yield this.toc(toc.nodes, toc.instr, false, out); toc = null; }
        continue;
      }
      if (depth.toc && depth.net > 0 && n.localName === 'p') { toc = { nodes: [n], depth: depth.net, instr: depth.toc }; continue; }
      if (n.localName === 'p') {
        if (depth.toc) { yield this.toc([n], depth.toc, false, out); continue; }
        const p = this.para(n), sect = kid(kid(n, 'pPr'), 'sectPr');
        const parts = p.parts;
        let x = null;
        if (parts.length === 1 && top) { if (sect) { const c = n.cloneNode(true); kid(kid(c, 'pPr'), 'sectPr').remove(); x = xmlOf(c, n.ownerDocument.documentElement); } else x = xmlOf(n); }
        for (const h of parts) yield out(h, x, parts.length === 1);
        if (sect && top) yield { sect };
      } else if (n.localName === 'tbl') yield out(this.table(n), top ? xmlOf(n) : '');
      else if (n.localName === 'sdt') {
        const gallery = all(kid(n, 'sdtPr'), 'docPartGallery')[0];
        if (/table of contents/i.test(val(gallery)) || depth.toc) yield this.toc([n], depth.toc || 'TOC \\o "1-3" \\h \\z \\u', true, out);
        else { this.warn.add('controls'); yield* top ? this.control(n) : this.plain(kid(n, 'sdtContent') || n, top); }
      } else if (/^(customXml|smartTag|ins|moveTo)$/.test(n.localName)) yield* this.plain(n, top);
      else if (n.localName === 'altChunk') yield out(`<div data-k="${this.addRaw(xmlOf(n))}"></div>`, xmlOf(n));
      else if (/^(oMathPara|oMath)$/.test(n.localName)) yield out(`<p>${this.rawAtom(n, 'formula')}</p>`, '', false);
      else if (/^(bookmarkStart|bookmarkEnd|commentRangeStart|commentRangeEnd)$/.test(n.localName)) { if (n.localName === 'commentRangeStart') this.ctx.cms.add(val(n, 'id')); if (n.localName === 'commentRangeEnd') this.ctx.cms.delete(val(n, 'id')); }
    }
    if (toc) yield* this.plain({ children: toc.nodes }, top, true);
  }
  /** A content control around whole paragraphs: its blocks are editable and remember the control they belong to. */
  *control(n) {
    const list = [...this.plain(kid(n, 'sdtContent') || n, true)].filter(b => b.sect || b.html);
    if (!list.length) { yield { html: `<div data-k="${this.addRaw(xmlOf(n))}"></div>` }; return; }
    if (list.some(b => b.sect)) { yield* list; return; }
    const sdt = { xml: xmlOf(n), pr: kid(n, 'sdtPr') ? xmlOf(kid(n, 'sdtPr')) : '', end: kid(n, 'sdtEndPr') ? xmlOf(kid(n, 'sdtEndPr')) : '', first: this.originals.length, count: list.length };
    for (const { html } of list) { this.originals.push({ html, sdt }); yield { html: html.replace(/^<(p|table|div)([^>]*)>/, `<$1$2 data-o="${this.originals.length - 1}">`) }; }
  }
  *plain(root, top, noToc) { void noToc; const b = this.keepOriginals; for (const n of [...root.children]) { if (n.localName === 'p') { const p = this.para(n), s = kid(kid(n, 'pPr'), 'sectPr'); for (const h of p.parts) yield { html: top ? this.canonical(h) : h }; if (s && top) yield { sect: s }; } else if (n.localName === 'tbl') yield { html: top ? this.canonical(this.table(n)) : this.table(n) }; else if (/^(sdt|sdtContent|customXml|ins)$/.test(n.localName)) yield* this.plain(n.localName === 'sdt' ? kid(n, 'sdtContent') || n : n, top); } void b; }

  fieldDepth(n) {
    let net = 0, toc = '';
    if (!n.getElementsByTagNameNS) return { net, toc };
    const chars = n.getElementsByTagNameNS(W, 'fldChar');
    for (const c of chars) { const t = val(c, 'fldCharType'); if (t === 'begin') net++; else if (t === 'end') net--; }
    for (const i of n.getElementsByTagNameNS(W, 'instrText')) if (/^\s*TOC\b/.test(i.textContent)) { toc = i.textContent.trim(); break; }
    for (const i of n.getElementsByTagNameNS(W, 'fldSimple')) if (/^\s*TOC\b/.test(val(i, 'instr'))) toc = val(i, 'instr').trim();
    return { net, toc };
  }
  toc(nodes, instr, sdt, out) {
    const ps = [];
    const walk = n => { for (const c of n.children) { if (c.localName === 'p') ps.push(c); else if (/^(sdt|sdtContent|customXml)$/.test(c.localName)) walk(c); } };
    for (const n of nodes) if (n.localName === 'p') ps.push(n); else walk(kid(n, 'sdtContent') || n);
    this.inToc = true; const f = this.ctx.fields; this.ctx.fields = [];
    const html = ps.map(p => this.para(p).parts.join('')).join('');
    this.inToc = false; this.ctx.fields = f;
    const name = ps[0] && val(kid(kid(ps[0], 'pPr'), 'pStyle')), titled = name && findStyle(this.styles, 'TOCHeading') === name;
    return out(`<div data-toc="${esc(key({ i: instr, ...(sdt ? { s: 1 } : {}), ...(titled ? { t: 1 } : {}) }))}">${html}</div>`, nodes.map(n => xmlOf(n)).join(''));
  }

  // ─── Paragraphs ────────────────────────────────────────────────────────────

  para(n) {
    const pPr = kid(n, 'pPr'), keep = s => this.addRaw(s), pp = readPPr(pPr, this.theme, keep), style = val(kid(pPr, 'pStyle')) || this.styles.normal;
    const items = [];
    this.inline(n, items, {});
    for (const f of this.ctx.fields) f.at = -1; // the field goes on in the next paragraph: its text stays plain
    const parts = [];
    let cur = '', count = 0;
    const flush = more => { const o = { ...pp, ...more }; parts.push(`<p data-s="${esc(style)}"${key(o) ? ` data-p="${esc(key(o))}"` : ''}>${cur}</p>`); cur = ''; count = 0; };
    const merged = [];
    for (const it of items) { const l = merged.at(-1); if (it.t !== undefined && l?.t !== undefined && l.k === it.k) l.t += it.t; else merged.push({ ...it }); }
    const pages = merged.filter(x => x.page).length;
    if (!pages) { for (const it of merged) cur += it.t !== undefined ? `<span data-r="${esc(it.k)}">${esc(it.t)}</span>` : it.html; flush(); } else {
      let first = true, before = false;
      for (const it of merged) {
        if (it.page) { if (first && !count) { before = true; } else flush({ ...(before ? { pb: 1 } : {}), ...(first ? {} : { sb: 0 }), pba: 1 }); if (count === 0 && !(first && before)) before = false; first = false; continue; }
        cur += it.t !== undefined ? `<span data-r="${esc(it.k)}">${esc(it.t)}</span>` : it.html;
        if (it.t !== undefined ? it.t : !it.zero) count++;
      }
      if (count || !parts.length) flush(before && parts.length === 0 ? (count ? { pb: 1 } : { pba: 1 }) : {}); else if (cur) { parts[parts.length - 1] = parts.at(-1).replace(/<\/p>$/, `${cur}</p>`); }
    }
    return { parts };
  }

  /** Runs, fields, links and marks inside a paragraph → items { t, k } | { html } | { page } */
  inline(node, items, more) {
    const { ctx } = this;
    for (const c of node.children) {
      const nm = c.localName;
      if (nm === 'r') this.run(c, items, more);
      else if (nm === 'hyperlink') {
        const rel = ctx.rels.get(c.getAttributeNS(R, 'id')), a = val(c, 'anchor'), l = rel?.external ? rel.target + (a ? `#${a}` : '') : a ? `#${a}` : '';
        this.inline(c, items, l ? { ...more, l } : more);
      } else if (nm === 'ins' || nm === 'moveTo') this.inline(c, items, { ...more, ins: { a: val(c, 'author'), d: val(c, 'date') } });
      else if (nm === 'del' || nm === 'moveFrom') this.inline(c, items, { ...more, del: { a: val(c, 'author'), d: val(c, 'date') } });
      else if (nm === 'sdt') this.inline(kid(c, 'sdtContent') || c, items, more);
      else if (/^(smartTag|customXml|dir|bdo|sdtContent)$/.test(nm)) this.inline(c, items, more);
      else if (nm === 'fldSimple') { const sub = []; this.inline(c, sub, more); this.field(val(c, 'instr'), sub, items, xmlOf(c)); } else if (nm === 'commentRangeStart') ctx.cms.add(val(c, 'id'));
      else if (nm === 'commentRangeEnd') ctx.cms.delete(val(c, 'id'));
      else if (nm === 'bookmarkStart' || nm === 'bookmarkEnd' || nm === 'permStart' || nm === 'permEnd') { if (val(c, 'name') !== '_GoBack' && !this.inToc) items.push({ html: `<span data-a="z" data-k="${this.addRaw(xmlOf(c), { kind: 'mark', name: val(c, 'name'), id: val(c, 'id') })}"></span>`, zero: true }); } else if (nm === 'oMath' || nm === 'oMathPara') items.push({ html: this.rawAtom(c, 'formula') });
    }
  }

  run(r, items, more) {
    const { ctx } = this, rp = { ...readRPr(kid(r, 'rPr'), this.theme, s => this.addRaw(s)), ...more };
    if (ctx.cms.size) rp.cm = [...ctx.cms].join(',');
    const k = key(rp), dr = k ? ` data-r="${esc(k)}"` : '';
    const text = s => { if (s) items.push({ t: s, k }); };
    const each = root => {
      for (const c of root.children) {
        const nm = c.localName;
        const f = ctx.fields.at(-1);
        if (nm === 'fldChar') {
          const ty = val(c, 'fldCharType');
          if (ty === 'begin') ctx.fields.push({ instr: '', at: null, ff: kid(c, 'ffData') ? r : null, from: r, begin: items.length });
          else if (ty === 'separate' && f) f.at = items.length;
          else if (ty === 'end' && f) { ctx.fields.pop(); if (f.at !== -1) { const sub = f.at == null ? [] : items.splice(f.at); this.field(f.instr, sub, items, f.ff ? this.span(f.from, r) : '', k); } }
          continue;
        }
        if (nm === 'instrText' || nm === 'delInstrText') { if (f) f.instr += c.textContent; continue; }
        if (f && f.at == null) continue;
        switch (nm) {
          case 't': case 'delText': text(c.textContent.replace(/[\n\t]/g, ' ')); break;
          case 'tab': case 'ptab': items.push({ html: `<span data-a="tab"${dr}></span>` }); break;
          case 'br': case 'cr': { const ty = val(c, 'type'); if (ty === 'page') items.push({ page: true }); else if (ty === 'column') items.push({ html: `<span data-a="z" data-k="${this.addRaw('<w:r><w:br w:type="column"/></w:r>', { kind: 'column' })}"></span>`, zero: true }); else items.push({ html: `<br${dr}>` }); break; }
          case 'noBreakHyphen': text('\u2011'); break;
          case 'softHyphen': text('\u00ad'); break;
          case 'sym': text(symbolChar(parseInt(val(c, 'char'), 16) || 0x2022)); break;
          case 'footnoteReference': items.push({ html: `<span data-a="fn" data-n="f${val(c, 'id')}"${dr}></span>` }); break;
          case 'endnoteReference': items.push({ html: `<span data-a="fn" data-n="e${val(c, 'id')}"${dr}></span>` }); break;
          case 'drawing': case 'pict': case 'object': items.push(this.drawing(c, c, dr)); break;
          case 'AlternateContent': { const pick = kid(c, 'Choice') || kid(c, 'Fallback'), d = pick && [...pick.children].find(x => /^(drawing|pict|object)$/.test(x.localName)); if (d) items.push(this.drawing(d, c, dr)); else if (pick) each(pick); break; }
          default:
        }
      }
    };
    each(r);
  }
  span(a, b) { let s = ''; for (let n = a; n; n = n.nextElementSibling) { s += xmlOf(n); if (n === b) break; } return s; }

  field(instr, sub, items, raw, k0 = '') {
    instr = instr.trim();
    const kind = instr.split(/\s+/)[0].toUpperCase();
    if (kind === 'HYPERLINK') {
      const url = instr.match(/HYPERLINK\s+"([^"]+)"/i)?.[1] || '', a = instr.match(/\\l\s+"([^"]+)"/i)?.[1], l = url + (a ? `#${a}` : '');
      for (const s of sub) { if (s.t !== undefined && l) s.k = key({ ...JSON.parse(s.k || '{}'), l }); items.push(s); }
      return;
    }
    if (this.inToc || /^(TOC|INDEX|INCLUDEPICTURE|INCLUDETEXT|IF|BIBLIOGRAPHY|EMBED|SHAPE)$/.test(kind) || sub.some(s => s.html && !s.zero && !/data-a="(tab|z)"|^<br/.test(s.html))) { items.push(...sub); return; }
    const text = sub.map(s => s.t ?? '').join(''), k = sub.find(s => s.t !== undefined)?.k ?? k0;
    if (!kind) { items.push(...sub); return; }
    const o = { i: instr }; if (raw) o.k = this.addRaw(raw, { kind: 'field', text });
    items.push({ html: `<span data-a="fld" data-f="${esc(key(o))}"${k ? ` data-r="${esc(k)}"` : ''}>${esc(text)}</span>` });
  }

  // ─── Pictures and shapes ───────────────────────────────────────────────────

  rawAtom(n, kind, info = {}, outer = n) {
    const inRun = !/^oMath/.test(n.localName);
    const text = kind === 'formula' ? formula(n) : info.html;
    return `<span data-a="raw" data-k="${this.addRaw(inRun ? `<w:r>${xmlOf(outer)}</w:r>` : xmlOf(outer), { kind, ...info, html: text })}"></span>`;
  }
  position(a) {
    if (a?.localName !== 'anchor') return null;
    const d = {}, o = { wr: 'front' }, h = kid(a, 'positionH'), v = kid(a, 'positionV'), wrap = [...a.children].find(c => /^wrap/.test(c.localName)), w = +kid(a, 'extent')?.getAttribute('cx') / PT || 0;
    void d;
    const off = n => { const p = kid(n, 'posOffset'); return p ? round(+p.textContent / PT) : undefined; };
    const hf = h?.getAttribute('relativeFrom'), vf = v?.getAttribute('relativeFrom'), xa = kid(h, 'align')?.textContent, ya = kid(v, 'align')?.textContent;
    o.x = off(h) || 0; o.y = off(v) || 0;
    o.xr = /page|leftMargin/.test(hf || '') ? 'page' : 'col'; o.yr = /^page$|^topMargin$/.test(vf || '') ? 'page' : vf === 'margin' ? 'margin' : 'para';
    if (xa) o.xa = xa === 'outside' ? 'right' : xa === 'inside' ? 'left' : xa;
    if (ya) o.ya = ya;
    const nm = wrap?.localName;
    if (nm === 'wrapTopAndBottom') { o.wr = 'top'; o.al = xa === 'center' || xa === 'right' ? xa : 'left'; } else if (nm && nm !== 'wrapNone') { o.wr = xa === 'right' || (!xa && o.x + w / 2 > (o.xr === 'page' ? 300 : 230)) ? 'right' : 'left'; if (o.xr === 'page' || xa) o.x = 0; } else o.wr = a.getAttribute('behindDoc') === '1' ? 'behind' : 'front';
    o.di = ['distT', 'distR', 'distB', 'distL'].map(k => round((+a.getAttribute(k) || 0) / PT));
    return o;
  }
  drawing(n, outer, dr) {
    const box = kid(n, 'inline') || kid(n, 'anchor'), ext = kid(box, 'extent'), info = {};
    if (ext) { info.w = round(+ext.getAttribute('cx') / PT); info.h = round(+ext.getAttribute('cy') / PT); } else { const s = all(n, 'shape')[0]?.getAttribute('style') || '', g = k => { const m = s.match(new RegExp(`(?:^|;)${k}:([\\d.]+)(pt|in|px)?`)); return m ? +m[1] * ({ in: 72, px: 0.75 }[m[2]] || 1) : 0; }; info.w = g('width'); info.h = g('height'); }
    const pos = this.position(box); if (pos) info.pos = pos;
    const pics = all(n, 'blip'), vml = all(n, 'imagedata'), uri = all(box, 'graphicData')[0]?.getAttribute('uri') || '';
    const simple = /\/picture$/.test(uri) ? pics.length === 1 : !box && vml.length === 1 && n.localName === 'pict' && !all(n, 'txbxContent').length;
    if (simple) {
      const svg = all(pics[0], 'svgBlip')[0], id = (svg || pics[0] || vml[0]).getAttributeNS(R, pics[0] ? 'embed' : 'id'), m = this.image(id) || (svg && this.image(pics[0].getAttributeNS(R, 'embed')));
      if (m) {
        const d = { m, w: info.w || 100, h: info.h || 100 };
        const pr = kid(box, 'docPr'), alt = pr?.getAttribute('descr'); if (alt) d.alt = alt;
        if (pos) Object.assign(d, pos);
        const src = all(n, 'srcRect')[0], cr = src && ['l', 't', 'r', 'b'].map(k => Math.max(0, Math.min(0.95, (parseFloat(src.getAttribute(k)) || 0) / 1e5)));
        if (cr?.some(x => x > 0.0005)) { d.cr = cr; this.crops.push([m, cr]); }
        const rot = +all(n, 'xfrm')[0]?.getAttribute('rot') / 60000; if (rot) d.rot = rot;
        const sig = key(d); d.k = this.addRaw(`<w:r>${xmlOf(outer)}</w:r>`, { kind: 'picture', sig });
        const link = this.ctx.rels.get(all(pr, 'hlinkClick')[0]?.getAttributeNS(R, 'id')); void link;
        return { html: `<img data-i="${esc(key(d))}"${dr}>` };
      }
    }
    if (!info.w && !info.h && !all(n, 't').length) return { html: `<span data-a="z" data-k="${this.addRaw(`<w:r>${xmlOf(outer)}</w:r>`)}"></span>`, zero: true };
    const tx = all(n, 'txbxContent')[0], kind = /chart/.test(uri) ? 'chart' : /diagram/.test(uri) ? 'smartart' : tx ? 'textbox' : pics.length || vml.length ? 'picture' : n.localName === 'object' ? 'object' : 'shape';
    if (tx) info.html = all(tx, 'p').map(p => all(p, 't').map(t => t.textContent).join('')).join('\n').trim();
    this.warn.add(kind === 'textbox' ? 'textbox' : 'objects');
    return { html: this.rawAtom(n, kind, info, outer) };
  }
  image(id) {
    const rel = this.ctx.rels.get(id);
    if (!rel || rel.external) return null;
    if (this.byPath.has(rel.target)) return this.byPath.get(rel.target);
    const data = this.files[rel.target], mime = MIME[rel.target.split('.').pop().toLowerCase()];
    if (!data || !SHOWN.test(mime || '')) return null;
    const k = `m${this.media.size + 1}`;
    this.media.set(k, { mime, data, path: rel.target });
    this.byPath.set(rel.target, k);
    return k;
  }

  // ─── Tables ────────────────────────────────────────────────────────────────

  table(n) {
    const pr = kid(n, 'tblPr'), keep = [], d = {};
    const mar = m => (m ? ['top', 'right', 'bottom', 'left'].map(k => { const x = kid(m, k) || (k === 'left' ? kid(m, 'start') : k === 'right' ? kid(m, 'end') : null); return x ? (num(x, 'w') || 0) / 20 : null; }) : undefined);
    for (const c of pr?.children || []) switch (c.localName) {
      case 'tblStyle': d.sty = val(c); break;
      case 'tblW': { const ty = val(c, 'type'), v = num(c, 'w') || 0; if (ty === 'pct' || /%$/.test(val(c, 'w'))) d.w = { t: 'pct', v: /%$/.test(val(c, 'w')) ? parseFloat(val(c, 'w')) : v / 50 }; break; }
      case 'jc': { const j = val(c); if (j === 'center') d.al = 'center'; else if (/right|end/.test(j)) d.al = 'right'; break; }
      case 'tblInd': if (num(c, 'w')) d.ind = num(c, 'w') / 20; break;
      case 'tblBorders': d.bd = readBorders(c, this.theme); break;
      case 'tblCellMar': d.mar = mar(c); break;
      case 'tblLook': d.look = attr(c) ? parseInt(val(c), 16) : ['firstRow:32', 'lastRow:64', 'firstColumn:128', 'lastColumn:256', 'noHBand:512', 'noVBand:1024'].reduce((s, x) => { const [a, v] = x.split(':'); return s + (val(c, a) === '1' ? +v : 0); }, 0); break;
      case 'tblLayout': if (val(c, 'type') === 'fixed') d.lay = 'fixed'; break;
      default: keep.push(xmlOf(c));
    }
    if (d.look === undefined) d.look = 0;
    if (keep.length) d.x = this.addRaw(keep.join(''));
    let cols = kids(kid(n, 'tblGrid'), 'gridCol').map(c => (num(c, 'w') || 0) / 20);
    const unwrap = (root, name) => [...root.children].flatMap(c => (c.localName === name ? [c] : /^(sdt|sdtContent|customXml|ins)$/.test(c.localName) ? unwrap(c.localName === 'sdt' ? kid(c, 'sdtContent') || c : c, name) : []));
    const rows = [], open = [];
    for (const tr of unwrap(n, 'tr')) {
      const tp = kid(tr, 'trPr'), w = {}, extra = []; let c = 0;
      const cells = [];
      for (const x of tp?.children || []) switch (x.localName) {
        case 'trHeight': if (num(x)) { w.h = num(x) / 20; if (val(x, 'hRule') === 'exact') w.hr = 'exact'; } break;
        case 'tblHeader': if (flag(x)) w.head = 1; break;
        case 'cantSplit': if (flag(x)) w.cant = 1; break;
        case 'gridBefore': { const g = num(x) || 0; if (g) cells.push({ d: { bd: { t: { s: 'none' }, l: { s: 'none' }, b: { s: 'none' } } }, cs: g, rs: 1, html: '<p></p>' }); c += g; break; }
        case 'gridAfter': case 'cnfStyle': case 'wBefore': case 'wAfter': case 'ins': case 'del': case 'trPrChange': break;
        default: extra.push(xmlOf(x));
      }
      if (extra.length) w.x = this.addRaw(extra.join(''));
      for (const tc of unwrap(tr, 'tc')) {
        const cp = kid(tc, 'tcPr'), o = {}, ex = [], cs = num(kid(cp, 'gridSpan')) || 1, vm = kid(cp, 'vMerge');
        for (const x of cp?.children || []) switch (x.localName) {
          case 'tcW': case 'gridSpan': case 'vMerge': case 'cnfStyle': case 'tcPrChange': break;
          case 'tcBorders': o.bd = readBorders(x, this.theme); break;
          case 'shd': { const v = colorOf(x, this.theme, 'fill', 'fill'); if (v) o.shd = v; break; }
          case 'tcMar': o.mar = mar(x); break;
          case 'vAlign': if (/center|bottom/.test(val(x))) o.va = val(x); break;
          default: ex.push(xmlOf(x));
        }
        if (ex.length) o.x = this.addRaw(ex.join(''));
        if (cols.length < c + cs) while (cols.length < c + cs) cols.push(Math.max((num(kid(cp, 'tcW'), 'w') || 1440) / 20 / cs, 10));
        if (vm && val(vm) !== 'restart' && open[c]) { open[c].rs++; c += cs; continue; }
        const cell = { d: o, cs, rs: 1, html: [...this.blocks(tc)].map(b => b.html || '').join('') || '<p></p>' };
        if (vm) open[c] = cell; else open[c] = null;
        for (let i = 1; i < cs; i++) open[c + i] = null;
        cells.push(cell); c += cs;
      }
      rows.push({ w, cells });
    }
    if (cols.every(c => !c)) cols = cols.map(() => 451 / cols.length);
    const attrStr = (k, o) => (key(o) ? ` ${k}="${esc(key(o))}"` : '');
    return `<table${attrStr('data-t', d)}><colgroup>${cols.map(w => `<col data-w="${round(w)}">`).join('')}</colgroup><tbody>${rows.map(r => `<tr${attrStr('data-w', r.w)}>${r.cells.map(c => `<td${attrStr('data-c', c.d)}${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}>${c.html}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
}

/** Office formulas as one line of text, for display. The formula itself is kept. */
function formula(n) {
  const k = nm => kid(n, nm), T = x => (x ? [...x.children].map(formula).join('') : ''), wrap = s => (s.length > 1 ? `(${s})` : s);
  switch (n.localName) {
    case 't': return n.textContent;
    case 'f': return `${wrap(T(k('num')))}/${wrap(T(k('den')))}`;
    case 'sSup': return `${T(k('e'))}^${wrap(T(k('sup')))}`;
    case 'sSub': return `${T(k('e'))}_${wrap(T(k('sub')))}`;
    case 'sSubSup': return `${T(k('e'))}_${wrap(T(k('sub')))}^${wrap(T(k('sup')))}`;
    case 'rad': return `√${wrap(T(k('e')))}`;
    case 'd': return `(${kids(n, 'e').map(T).join('; ')})`;
    case 'nary': { const c = [...(kid(k('naryPr'), 'chr')?.attributes || [])][0]?.value || '∫'; return `${c}${T(k('sub')) ? `_${wrap(T(k('sub')))}` : ''}${T(k('sup')) ? `^${wrap(T(k('sup')))}` : ''} ${T(k('e'))}`; }
    default: return /Pr$/.test(n.localName) ? '' : T(n);
  }
}
void splitXml;
