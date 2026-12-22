// docx-write.js
// Saves Word files. A file that was opened is changed as little as possible: its package stays, blocks
// that were not edited are written back exactly as they were, and only parts with changes are rebuilt.

import { fflate } from './lib.js';
import { W, R, dec, enc, esc, parseXml, kid, kids, all, val, attr, rootTag, fragment, xmlOf, ordered, key, parse, tw, NS } from './ox.js';
import { rpOf, ppOf, writeRPr, writePPr, writeBorder, splitXml } from './props.js';
import { styleXml, findStyle } from './styles.js';
import { absXml, numXml } from './lists.js';
import { fromHtml, isRun, isFiller, grid } from './model.js';
import { MIME, relsPath } from './docx-read.js';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
const RT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
export const DOCX_MIME = `${CT}document`;
const PT = 12700;

export async function writeDocx(doc) {
  const { zipSync } = await fflate();
  const files = new Writer(doc).write(), out = {};
  const names = Object.keys(files).sort((a, b) => (a === '[Content_Types].xml' ? -1 : b === '[Content_Types].xml' ? 1 : a === '_rels/.rels' ? -1 : b === '_rels/.rels' ? 1 : 0));
  for (const n of names) if (!n.endsWith('/')) out[n] = [files[n], { level: /\.(png|jpe?g|gif|webp)$/i.test(n) ? 0 : 6 }];
  return zipSync(out);
}

class Writer {
  constructor(doc) {
    this.doc = doc;
    this.o = doc.origin;
    this.files = this.o ? { ...this.o.files } : {};
    this.main = this.o?.main || 'word/document.xml';
    this.relMap = new Map();
    this.rev = 900000; this.drawId = 5000;
    this.raw = k => doc.rawXml(k);
  }
  xml(p) { return this.files[p] ? parseXml(dec(this.files[p])) : null; }
  put(p, s) { this.files[p] = enc(s.startsWith('<?xml') ? s : XML + s); }

  // ─── Relationships ─────────────────────────────────────────────────────────

  rels(part) {
    if (!this.relMap.has(part)) this.relMap.set(part, { list: [...(this.xml(relsPath(part))?.getElementsByTagName('Relationship') || [])].map(r => ({ id: r.getAttribute('Id'), type: r.getAttribute('Type'), target: r.getAttribute('Target'), ext: r.getAttribute('TargetMode') === 'External' })), touched: false });
    return this.relMap.get(part);
  }
  rel(part, type, target, ext = false) {
    const r = this.rels(part), full = type.startsWith('http') ? type : RT + type;
    const to = ext ? target : relative(part, target);
    const hit = r.list.find(x => x.type === full && x.ext === ext && (x.target === to || x.target === `/${target}`));
    if (hit) return hit.id;
    let n = r.list.length + 1; while (r.list.some(x => x.id === `rId${n}`)) n++;
    r.list.push({ id: `rId${n}`, type: full, target: to, ext }); r.touched = true;
    return `rId${n}`;
  }

  // ─── The package ───────────────────────────────────────────────────────────

  write() {
    const { doc } = this;
    if (!this.o) this.base();
    this.used = new Set();
    this.anchors();
    const root = this.o && this.xml(this.main).documentElement, bg = root && kid(root, 'background');
    this.part = this.main;
    let body = '';
    doc.body.forEach((s, i) => {
      const sec = doc.section(s.sec) || doc.sections.at(-1), sect = this.sectPr(sec), last = i === doc.body.length - 1;
      const xml = this.withControls(s.blocks);
      if (last) {
        if (!/^<p/.test(s.blocks.at(-1) || '')) xml.push('<w:p/>');
        body += xml.join('') + sect;
      } else {
        if (!/^<p/.test(s.blocks.at(-1) || '') || xml.at(-1).startsWith('<w:sdt')) xml.push('<w:p/>');
        xml.push(withSect(xml.pop(), sect));
        body += xml.join('');
      }
    });
    this.put(this.main, `${rootTag('w:document', root)}${bg ? xmlOf(bg, root) : ''}<w:body>${body}</w:body></w:document>`);
    this.headers(); this.notes(); this.comments(); this.styles(); this.numbering(); this.settings(); this.core();
    for (const [part, r] of this.relMap) if (r.touched) this.put(relsPath(part), `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${r.list.map(x => `<Relationship Id="${x.id}" Type="${esc(x.type)}" Target="${esc(x.target)}"${x.ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`);
    this.types();
    return this.files;
  }

  base() {
    this.put('_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RT}officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${RT}extended-properties" Target="docProps/app.xml"/></Relationships>`);
    this.put('docProps/app.xml', '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Document Studio</Application></Properties>');
    this.put('word/settings.xml', `<w:settings xmlns:w="${W}"><w:zoom w:percent="100"/><w:defaultTabStop w:val="${tw(this.doc.tabStop)}"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/><w:compatSetting w:name="overrideTableStyleFontSizeAndJustification" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/><w:compatSetting w:name="enableOpenTypeFeatures" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/><w:compatSetting w:name="doNotFlipMirrorIndents" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/></w:compat>${this.doc.meta.language ? `<w:themeFontLang w:val="${esc(this.doc.meta.language)}"/>` : ''}</w:settings>`);
    this.rel(this.main, 'styles', 'word/styles.xml'); this.rel(this.main, 'settings', 'word/settings.xml');
    this.files['[Content_Types].xml'] = enc(`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`);
  }

  types() {
    const d = this.xml('[Content_Types].xml'), root = d.documentElement, ns = root.namespaceURI;
    const over = new Map([...root.getElementsByTagName('Override')].map(o => [o.getAttribute('PartName').toLowerCase(), o])), defs = new Map([...root.getElementsByTagName('Default')].map(o => [o.getAttribute('Extension').toLowerCase(), o]));
    const want = { document: `${CT}document.main+xml`, header: `${CT}header+xml`, footer: `${CT}footer+xml`, styles: `${CT}styles+xml`, numbering: `${CT}numbering+xml`, settings: `${CT}settings+xml`, footnotes: `${CT}footnotes+xml`, endnotes: `${CT}endnotes+xml`, comments: `${CT}comments+xml`, commentsExtended: `${CT}commentsExtended+xml` };
    for (const p of Object.keys(this.files)) {
      if (p === '[Content_Types].xml' || p.endsWith('/')) continue;
      const ext = p.split('.').pop().toLowerCase(), at = `/${p}`.toLowerCase();
      if (MIME[ext]) { if (!defs.has(ext) && !over.has(at)) { const n = d.createElementNS(ns, 'Default'); n.setAttribute('Extension', ext); n.setAttribute('ContentType', MIME[ext]); root.prepend(n); defs.set(ext, n); } continue; }
      if (over.has(at) || !/^word\//.test(p) || ext !== 'xml') continue;
      const type = want[p.split('/').pop().replace(/\d*\.xml$/, '')];
      if (type) { const n = d.createElementNS(ns, 'Override'); n.setAttribute('PartName', `/${p}`); n.setAttribute('ContentType', type); root.append(n); }
    }
    const m = over.get(`/${this.main}`.toLowerCase());
    if (m && /template/.test(m.getAttribute('ContentType'))) m.setAttribute('ContentType', want.document); // .dotx is saved as a normal document
    this.files['[Content_Types].xml'] = enc(XML + new XMLSerializer().serializeToString(root));
  }

  headers() {
    const { doc } = this, live = new Set(doc.sections.flatMap(s => [...Object.values(s.hdr), ...Object.values(s.ftr)]));
    for (const [path, p] of Object.entries(doc.parts)) {
      if (!live.has(path) || p.was === p.html && this.files[path]) continue;
      this.part = path;
      const foot = doc.sections.some(s => Object.values(s.ftr).includes(path)), tag = foot ? 'w:ftr' : 'w:hdr', old = this.xml(path)?.documentElement;
      this.put(path, `${rootTag(tag, old)}${this.content(p.html)}</${tag}>`);
    }
    this.part = this.main;
  }

  notes() {
    const { doc } = this, refs = new Set([...doc.html.matchAll(/data-n="([^"]+)"/g)].map(m => m[1]));
    for (const [type, k, tag] of [['footnote', 'f', 'footnotes'], ['endnote', 'e', 'endnotes']]) {
      const list = Object.entries(doc.notes).filter(([id, n]) => n.type === type && refs.has(id));
      const path = this.o?.paths[tag] || `word/${tag}.xml`, old = this.xml(path)?.documentElement;
      if (!list.length && !old) continue;
      if (old && list.every(([, n]) => n.was === n.html)) continue;
      const sep = old ? kids(old, type).filter(x => /separator|continuation/i.test(val(x, 'type'))).map(x => xmlOf(x, old)).join('') : `<w:${type} w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></w:${type}><w:${type} w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:${type}>`;
      this.part = path;
      const ref = findStyle(doc.styles, 'FootnoteReference');
      const xml = list.map(([id, n]) => {
        if (n.xml && n.was === n.html) return n.xml;
        const mark = `<w:r><w:rPr>${ref ? `<w:rStyle w:val="${esc(ref)}"/>` : ''}<w:vertAlign w:val="superscript"/></w:rPr><w:${type}Ref/></w:r>`;
        const inner = this.content(n.html).replace(/^(<w:p(?:\s[^>]*)?>)(<w:pPr>[\s\S]*?<\/w:pPr>)?/, (_, a, b = '') => a + b + mark);
        return `<w:${type} w:id="${id.slice(k.length)}">${inner}</w:${type}>`;
      }).join('');
      this.put(path, `${rootTag(`w:${tag}`, old)}${sep}${xml}</w:${tag}>`);
      this.part = this.main;
      this.rel(this.main, tag, path);
      if (!old) { const s = this.xml(this.o?.paths.settings || 'word/settings.xml'); if (s && !kid(s.documentElement, `${type}Pr`)) { this.setting(s, `${type}Pr`, `<w:${type}Pr><w:${type} w:id="-1"/><w:${type} w:id="0"/></w:${type}Pr>`); this.put(this.o?.paths.settings || 'word/settings.xml', new XMLSerializer().serializeToString(s.documentElement)); } }
    }
  }

  comments() {
    const { doc } = this, ids = Object.keys(doc.comments);
    if (doc.comments === doc.firstComments || !ids.length && !this.o?.paths.comments) return;
    const path = this.o?.paths.comments || 'word/comments.xml', ex = this.o?.paths.commentsExtended || 'word/commentsExtended.xml', pid = id => (0x10000000 + (+id || 0) * 7919 % 0x5fffffff).toString(16).toUpperCase().padStart(8, '0');
    const old = this.xml(path)?.documentElement, name = findStyle(doc.styles, 'CommentText');
    void name;
    const xml = ids.map(id => { const c = doc.comments[id], ps = (c.text || '').split('\n'); return `<w:comment w:id="${id}" w:author="${esc(c.author || '')}"${c.date ? ` w:date="${esc(c.date)}"` : ''} w:initials="${esc(c.initials || (c.author || '').split(/\s+/).map(x => x[0] || '').join('').slice(0, 3))}">${ps.map((p, i) => `<w:p${i === ps.length - 1 ? ` w14:paraId="${pid(id)}"` : ''}>${i ? '' : '<w:r><w:annotationRef/></w:r>'}<w:r><w:t xml:space="preserve">${esc(p)}</w:t></w:r></w:p>`).join('')}</w:comment>`; }).join('');
    this.put(path, `${rootTag('w:comments', old)}${xml}</w:comments>`);
    this.put(ex, `<w15:commentsEx xmlns:w15="${NS.w15}" xmlns:mc="${NS.mc}" mc:Ignorable="w15">${ids.map(id => { const c = doc.comments[id]; return `<w15:commentEx w15:paraId="${pid(id)}"${c.parent && doc.comments[c.parent] ? ` w15:paraIdParent="${pid(c.parent)}"` : ''} w15:done="${c.done ? 1 : 0}"/>`; }).join('')}</w15:commentsEx>`);
    this.rel(this.main, 'comments', path);
    this.rel(this.main, 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended', ex);
  }

  styles() {
    const { doc } = this, path = this.o?.paths.styles || 'word/styles.xml', d = this.xml(path), S = doc.styles;
    if (!d) {
      const rp = writeRPr(S.defaults.rp, this.raw), pp = writePPr(S.defaults.pp, { raw: this.raw });
      this.put(path, `${rootTag('w:styles')}<w:docDefaults><w:rPrDefault><w:rPr>${rp}${doc.meta.language ? `<w:lang w:val="${esc(doc.meta.language)}"/>` : ''}</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>${pp}</w:pPr></w:pPrDefault></w:docDefaults>${Object.values(S.map).map(s => styleXml(s, this.raw, S.normal)).join('')}</w:styles>`);
      this.rel(this.main, 'styles', path);
      return;
    }
    const root = d.documentElement, have = new Map(kids(root, 'style').map(s => [val(s, 'styleId'), s]));
    let hit = false;
    for (const s of Object.values(S.map)) {
      if (have.has(s.id) && !s.mod) continue;
      const n = d.importNode(fragment(styleXml(s, this.raw, S.normal)).firstElementChild, true);
      if (have.has(s.id)) have.get(s.id).replaceWith(n); else root.append(n);
      hit = true;
    }
    for (const [id, n] of have) if (!S.map[id] && /^(paragraph|character|table)$/.test(attr(n, 'type') || '')) { n.remove(); hit = true; }
    if (hit) this.put(path, new XMLSerializer().serializeToString(root));
  }

  numbering() {
    const { doc } = this, path = this.o?.paths.numbering || 'word/numbering.xml', d = this.xml(path), L = doc.lists;
    const abs = Object.entries(L.abs).filter(([, a]) => !a.xml), nums = Object.entries(L.nums).filter(([, n]) => !n.xml);
    if (!abs.length && !nums.length) return;
    const a = abs.map(([id, x]) => absXml(id, x, this.raw)).join(''), n = nums.map(([id, x]) => numXml(id, x)).join('');
    if (!d) { this.put(path, `${rootTag('w:numbering')}${a}${n}</w:numbering>`); this.rel(this.main, 'numbering', path); return; }
    const root = d.documentElement, first = kid(root, 'num'), tail = kid(root, 'numIdMacAtCleanup');
    for (const x of [...fragment(a).children]) root.insertBefore(d.importNode(x, true), first || tail);
    for (const x of [...fragment(n).children]) root.insertBefore(d.importNode(x, true), tail);
    this.put(path, new XMLSerializer().serializeToString(root));
  }

  setting(d, name, xml) {
    const order = 'writeProtection view zoom removePersonalInformation removeDateAndTime doNotDisplayPageBoundaries displayBackgroundShape printPostScriptOverText printFractionalCharacterWidth printFormsData embedTrueTypeFonts embedSystemFonts saveSubsetFonts saveFormsData mirrorMargins alignBordersAndEdges bordersDoNotSurroundHeader bordersDoNotSurroundFooter gutterAtTop hideSpellingErrors hideGrammaticalErrors activeWritingStyle proofState formsDesign attachedTemplate linkStyles stylePaneFormatFilter stylePaneSortMethod documentType mailMerge revisionView trackRevisions doNotTrackMoves doNotTrackFormatting documentProtection autoFormatOverride styleLockTheme styleLockQFSet defaultTabStop autoHyphenation consecutiveHyphenLimit hyphenationZone doNotHyphenateCaps showEnvelope summaryLength clickAndTypeStyle defaultTableStyle evenAndOddHeaders bookFoldRevPrinting bookFoldPrinting bookFoldPrintingSheets drawingGridHorizontalSpacing drawingGridVerticalSpacing displayHorizontalDrawingGridEvery displayVerticalDrawingGridEvery doNotUseMarginsForDrawingGridOrigin drawingGridHorizontalOrigin drawingGridVerticalOrigin doNotShadeFormData noPunctuationKerning characterSpacingControl printTwoOnOne strictFirstAndLastChars noLineBreaksAfter noLineBreaksBefore savePreviewPicture doNotValidateAgainstSchema saveInvalidXml ignoreMixedContent alwaysShowPlaceholderText doNotDemarcateInvalidXml saveXmlDataOnly useXSLTWhenSaving saveThroughXslt showXMLTags alwaysMergeEmptyNamespace updateFields hdrShapeDefaults footnotePr endnotePr compat docVars rsids mathPr attachedSchema themeFontLang clrSchemeMapping'.split(' ');
    const root = d.documentElement, at = order.indexOf(name), next = [...root.children].find(c => { const i = order.indexOf(c.localName); return i < 0 || i > at; });
    kid(root, name)?.remove();
    if (xml) root.insertBefore(d.importNode(fragment(xml).firstElementChild, true), next?.isConnected === false ? null : next || null);
  }
  settings() {
    const { doc } = this, path = this.o?.paths.settings || 'word/settings.xml', d = this.xml(path);
    if (!d) return;
    let hit = false;
    for (const [name, on] of [['trackRevisions', doc.track], ['evenAndOddHeaders', doc.evenOdd]]) { const n = kid(d.documentElement, name), is = !!n && !/^(0|false|off)$/.test(attr(n) ?? '1'); if (is !== !!on) { this.setting(d, name, on ? `<w:${name}/>` : ''); hit = true; } }
    if (hit) this.put(path, new XMLSerializer().serializeToString(d.documentElement));
  }

  core() {
    const m = this.doc.meta, old = this.xml('docProps/core.xml'), g = nm => all(old?.documentElement, nm)[0]?.textContent || '', now = new Date().toISOString().slice(0, 19) + 'Z';
    this.put('docProps/core.xml', `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(m.title)}</dc:title><dc:subject>${esc(m.subject)}</dc:subject><dc:creator>${esc(m.author)}</dc:creator><cp:keywords>${esc(m.keywords)}</cp:keywords><dc:description>${esc(m.description)}</dc:description>${m.language ? `<dc:language>${esc(m.language)}</dc:language>` : ''}${g('category') ? `<cp:category>${esc(g('category'))}</cp:category>` : ''}<dcterms:created xsi:type="dcterms:W3CDTF">${esc(g('created') || now)}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);
    if (this.o && !old) { const r = this.xml('_rels/.rels'), root = r.documentElement; if (![...root.children].some(x => /core-properties$/.test(x.getAttribute('Type')))) { const n = r.createElementNS(root.namespaceURI, 'Relationship'); n.setAttribute('Id', 'rIdCore'); n.setAttribute('Type', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties'); n.setAttribute('Target', 'docProps/core.xml'); root.append(n); this.put('_rels/.rels', new XMLSerializer().serializeToString(root)); } const c = this.xml('[Content_Types].xml'), ct = c.documentElement; const o = c.createElementNS(ct.namespaceURI, 'Override'); o.setAttribute('PartName', '/docProps/core.xml'); o.setAttribute('ContentType', 'application/vnd.openxmlformats-package.core-properties+xml'); ct.append(o); this.put('[Content_Types].xml', new XMLSerializer().serializeToString(ct)); }
  }

  // ─── Sections ──────────────────────────────────────────────────────────────

  sectPr(s) {
    if (s.xml && !s.mod) return s.xml;
    const ref = (kind, tag, type) => Object.entries(s[kind]).map(([v, path]) => `<w:${tag} w:type="${v}" r:id="${this.rel(this.main, type, path)}"/>`).join('');
    const keep = s.xml ? [...fragment(s.xml).firstElementChild.children].filter(c => !/^(headerReference|footerReference|type|pgSz|pgMar|cols|titlePg|pgNumType)$/.test(c.localName)).map(c => xmlOf(c)) : ['<w:docGrid w:linePitch="360"/>'];
    const own = [
      s.type !== 'nextPage' && `<w:type w:val="${s.type}"/>`,
      `<w:pgSz w:w="${tw(s.w)}" w:h="${tw(s.h)}"${s.w > s.h ? ' w:orient="landscape"' : ''}/>`,
      `<w:pgMar w:top="${tw(s.mt)}" w:right="${tw(s.mr)}" w:bottom="${tw(s.mb)}" w:left="${tw(s.ml)}" w:header="${tw(s.hd)}" w:footer="${tw(s.ft)}" w:gutter="${tw(s.gut || 0)}"/>`,
      (s.start != null || s.fmt) && `<w:pgNumType${s.fmt ? ` w:fmt="${s.fmt}"` : ''}${s.start != null ? ` w:start="${s.start}"` : ''}/>`,
      `<w:cols${s.cols > 1 ? ` w:num="${s.cols}"` : ''}${s.line ? ' w:sep="1"' : ''} w:space="${tw(s.gap)}"/>`, s.title && '<w:titlePg/>',
    ];
    const xml = ordered([...own, ...keep], 'footnotePr endnotePr type pgSz pgMar paperSrc pgBorders lnNumType pgNumType cols formProt vAlign noEndnote titlePg textDirection bidi rtlGutter docGrid printerSettings sectPrChange'.split(' '));
    return `<w:sectPr>${ref('hdr', 'headerReference', 'header')}${ref('ftr', 'footerReference', 'footer')}${xml}</w:sectPr>`;
  }

  // ─── Blocks ────────────────────────────────────────────────────────────────

  /** Where each comment starts and ends, over the whole document. */
  anchors() {
    this.cmLast = new Map(); this.cmOpen = new Set(); this.cmDone = new Set();
    let i = 0;
    for (const s of this.doc.body) for (const b of s.blocks) { for (const m of b.matchAll(/&quot;cm&quot;:&quot;([\d,]+)&quot;/g)) for (const id of m[1].split(',')) this.cmLast.set(id, i++); }
    this.cmAt = 0;
    this.replies = id => Object.entries(this.doc.comments).filter(([k, c]) => c.parent === id && !this.cmLast.has(k)).map(x => x[0]);
  }
  /** XML of the blocks, with the content controls of the opened file around the blocks that belong to them. */
  withControls(blocks) {
    const idx = b => b.match(/^<(?:p|table|div)[^>]* data-o="(\d+)"/)?.[1], ctl = blocks.map(b => this.doc.originals[idx(b)]?.sdt), out = [];
    for (let i = 0; i < blocks.length; i++) {
      const sdt = ctl[i];
      if (!sdt || this.used.has(sdt)) { out.push(this.block(blocks[i])); continue; }
      let end = ctl.lastIndexOf(sdt);
      for (let k = i; k <= end; k++) if (ctl[k] && ctl[k] !== sdt) end = k - 1;
      this.used.add(sdt);
      const own = blocks.slice(i, end + 1);
      const same = own.length === sdt.count && own.every((b, k) => { const n = sdt.first + k; return +idx(b) === n && !/&quot;cm&quot;:/.test(b) && b.replace(` data-o="${n}"`, '') === this.doc.originals[n].html; });
      // Edited text would be replaced by the bound data again when Word opens the file, and is no placeholder any more
      const pr = sdt.pr.replace(/<(w\d*):(dataBinding|showingPlcHdr)\b[^>]*?(\/>|>[\s\S]*?<\/\1:\2>)/g, '');
      out.push(same ? sdt.xml : `<w:sdt>${pr}${sdt.end}<w:sdtContent>${own.map(b => this.block(b)).join('')}</w:sdtContent></w:sdt>`);
      i = end;
    }
    return out;
  }
  block(html) {
    const m = html.match(/^<(?:p|table|div)[^>]* data-o="(\d+)"/);
    if (m && !/&quot;cm&quot;:/.test(html)) { const o = this.doc.originals[+m[1]]; if (o?.xml && !this.used.has(m[1]) && html.replace(` data-o="${m[1]}"`, '') === o.html) { this.used.add(m[1]); return o.xml; } }
    return this.content(html);
  }
  content(html) { return [...fromHtml(html).children].map(n => this.node(n)).join(''); }
  node(n) {
    if (n.localName === 'p') return this.para(n);
    if (n.localName === 'table') return this.table(n);
    if (n.dataset.toc) return this.toc(n);
    if (n.dataset.k) return this.raw(n.dataset.k);
    return '';
  }

  para(p, { before = '', after = '' } = {}) {
    const pp = ppOf(p), style = p.dataset.s === this.doc.styles.normal ? '' : p.dataset.s, pba = pp.pba;
    const pPr = writePPr(pp, { style, raw: this.raw });
    return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${before}${this.runs(p)}${pba ? '<w:r><w:br w:type="page"/></w:r>' : ''}${after}</w:p>`;
  }

  runs(p) {
    let out = '', link = null, group = '';
    const close = () => { if (link !== null) { out += link.startsWith('#') ? `<w:hyperlink w:anchor="${esc(link.slice(1))}" w:history="1">${group}</w:hyperlink>` : `<w:hyperlink r:id="${this.rel(this.part, 'hyperlink', link, true)}" w:history="1">${group}</w:hyperlink>`; group = ''; link = null; } };
    const add = s => { if (link !== null) group += s; else out += s; };
    for (const n of p.childNodes) {
      if (n.nodeType !== 1 || isFiller(n)) continue;
      const rp = rpOf(n), cms = rp.cm ? String(rp.cm).split(',') : [];
      if ((rp.l || null) !== link) { close(); if (rp.l) link = rp.l; }
      for (const id of cms) if (!this.cmOpen.has(id)) { this.cmOpen.add(id); if (this.doc.comments[id]) add([id, ...this.replies(id)].map(i => `<w:commentRangeStart w:id="${i}"/>`).join('')); }
      let x = this.inline(n, rp);
      if (rp.ins && x) x = `<w:ins w:id="${this.rev++}" w:author="${esc(rp.ins.a || '')}"${rp.ins.d ? ` w:date="${esc(rp.ins.d)}"` : ''}>${x}</w:ins>`;
      if (rp.del && x) x = `<w:del w:id="${this.rev++}" w:author="${esc(rp.del.a || '')}"${rp.del.d ? ` w:date="${esc(rp.del.d)}"` : ''}>${x}</w:del>`;
      add(x);
      for (const id of cms) {
        const last = this.cmLast.get(id) === this.cmAt++;
        if (last && this.doc.comments[id]) { close(); add([id, ...this.replies(id)].map(i => `<w:commentRangeEnd w:id="${i}"/><w:r><w:commentReference w:id="${i}"/></w:r>`).join('')); }
      }
    }
    close();
    return out;
  }

  inline(n, rp) {
    const props = writeRPr(rp, this.raw), pr = props ? `<w:rPr>${props}</w:rPr>` : '', r = s => `<w:r>${pr}${s}</w:r>`, T = rp.del ? 'delText' : 't';
    if (isRun(n)) return n.textContent.split('\u00ad').map(s => (s ? r(`<w:${T} xml:space="preserve">${esc(s)}</w:${T}>`) : '')).join(r('<w:softHyphen/>'));
    if (n.localName === 'br') return r('<w:br/>');
    if (n.localName === 'img') return this.image(n, pr);
    switch (n.dataset.a) {
      case 'tab': return r('<w:tab/>');
      case 'fn': { const id = n.dataset.n, note = this.doc.notes[id]; return note ? r(`<w:${note.type}Reference w:id="${id.slice(1)}"/>`) : ''; }
      case 'fld': {
        const o = parse(n.dataset.f), text = n.textContent;
        if (o.k && this.doc.raw.get(o.k)?.text === text) return this.raw(o.k);
        return `${r('<w:fldChar w:fldCharType="begin"/>')}${r(`<w:instrText xml:space="preserve"> ${esc(o.i)} </w:instrText>`)}${r('<w:fldChar w:fldCharType="separate"/>')}${r(`<w:${T} xml:space="preserve">${esc(text)}</w:${T}>`)}${r('<w:fldChar w:fldCharType="end"/>')}`;
      }
      default: { const k = this.doc.raw.get(n.dataset.k); return k && (!k.part || k.part === this.part || !/r:(id|embed|link|pict|dm|lo|qs|cs)=/.test(k.xml)) ? k.xml : ''; }
    }
  }

  // ─── Contents ──────────────────────────────────────────────────────────────

  toc(d) {
    const o = parse(d.dataset.toc), ps = [...d.children].filter(x => x.localName === 'p'), title = o.t && ps.length ? this.para(ps.shift()) : '';
    const begin = `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${esc(o.i)} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>`, end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
    const body = ps.length ? ps.map((p, i) => this.para(p, { before: i ? '' : begin, after: i === ps.length - 1 ? end : '' })).join('') : `<w:p>${begin}${end}</w:p>`;
    return o.s ? `<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/><w:docPartUnique/></w:docPartObj></w:sdtPr><w:sdtContent>${title}${body}</w:sdtContent></w:sdt>` : title + body;
  }

  // ─── Pictures ──────────────────────────────────────────────────────────────

  mediaPath(id) {
    const m = this.doc.media.get(id);
    if (!m) return null;
    if (m.path && this.files[m.path]) return m.path;
    this.newMedia ||= new Map();
    if (!this.newMedia.has(id)) {
      const ext = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg' }[m.mime] || 'png';
      let k = 1; while (Object.keys(this.files).some(f => f.startsWith(`word/media/image${k}.`))) k++;
      this.files[`word/media/image${k}.${ext}`] = m.data;
      this.newMedia.set(id, `word/media/image${k}.${ext}`);
    }
    return this.newMedia.get(id);
  }
  image(n, pr) {
    const d = parse(n.dataset.i), { k, ...now } = d, raw = k && this.doc.raw.get(k);
    if (raw && raw.part === this.part) {
      if (raw.sig === key(now)) return raw.xml;
      const was = parse(raw.sig), same = (a, b) => { const x = { ...a }, y = { ...b }; for (const o of [x, y]) { delete o.w; delete o.h; } return key(x) === key(y); };
      if (same(was, now) && raw.xml.includes('extent')) return raw.xml.replace(/(<(?:wp:extent|a:ext)\b[^>]*?)cx="\d+"\s+cy="\d+"/g, `$1cx="${Math.round(now.w * PT)}" cy="${Math.round(now.h * PT)}"`);
    }
    const path = this.mediaPath(d.m);
    if (!path) return '';
    const rid = this.rel(this.part, 'image', path), id = this.drawId++, cx = Math.round(d.w * PT), cy = Math.round(d.h * PT), alt = esc(d.alt || '');
    const crop = d.cr ? `<a:srcRect ${['l', 't', 'r', 'b'].map((s, i) => `${s}="${Math.round(d.cr[i] * 1e5)}"`).join(' ')}/>` : '';
    const g = `<a:graphic xmlns:a="${NS.a}"><a:graphicData uri="${NS.pic}"><pic:pic xmlns:pic="${NS.pic}"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id - 4999}" descr="${alt}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/>${crop}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm${d.rot ? ` rot="${Math.round(d.rot * 60000)}"` : ''}><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
    const doc = `<wp:docPr id="${id}" name="Picture ${id - 4999}" descr="${alt}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${NS.a}" noChangeAspect="1"/></wp:cNvGraphicFramePr>`;
    let x;
    if (!d.wr || d.wr === 'inline') x = `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>${doc}${g}</wp:inline>`; else {
      const di = (d.di || [0, 9, 0, 9]).map(v => Math.round(v * PT)), side = d.wr === 'left' || d.wr === 'right';
      const pos = (tag, from, al, off) => `<wp:${tag} relativeFrom="${from}">${al ? `<wp:align>${al}</wp:align>` : `<wp:posOffset>${Math.round((off || 0) * PT)}</wp:posOffset>`}</wp:${tag}>`;
      const h = side ? pos('positionH', 'column', d.x ? '' : d.wr, d.x) : d.wr === 'top' ? pos('positionH', 'column', d.x ? '' : d.al || 'left', d.x) : pos('positionH', d.xr === 'page' ? 'page' : 'column', d.xa, d.x);
      const v = pos('positionV', d.yr === 'page' ? 'page' : d.yr === 'margin' ? 'margin' : 'paragraph', d.ya, side || d.wr === 'top' ? 0 : d.y);
      const wrap = side ? '<wp:wrapSquare wrapText="bothSides"/>' : d.wr === 'top' ? '<wp:wrapTopAndBottom/>' : '<wp:wrapNone/>';
      x = `<wp:anchor distT="${di[0]}" distB="${di[2]}" distL="${di[3]}" distR="${di[1]}" simplePos="0" relativeHeight="${251658240 + id}" behindDoc="${d.wr === 'behind' ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>${h}${v}<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${wrap}${doc}${g}</wp:anchor>`;
    }
    return `<w:r>${pr}<w:drawing>${x}</w:drawing></w:r>`;
  }

  // ─── Tables ────────────────────────────────────────────────────────────────

  table(n) {
    const d = parse(n.dataset.t), cols = [...n.querySelectorAll(':scope > colgroup > col')].map(c => +c.dataset.w || 40), raw = k => (k ? splitXml(this.raw(k)) : []);
    const mar = (m, tag) => m && `<w:${tag}>${['top', 'left', 'bottom', 'right'].map((k, i) => { const v = m[[0, 3, 2, 1][i]]; return v == null ? '' : `<w:${k} w:w="${tw(v)}" w:type="dxa"/>`; }).join('')}</w:${tag}>`;
    const bd = (b, tag) => b && `<w:${tag}>${['top:t', 'left:l', 'bottom:b', 'right:r', 'insideH:h', 'insideV:v'].map(x => writeBorder(x.split(':')[0], b[x.split(':')[1]])).join('')}</w:${tag}>`;
    const pct = d.w?.t === 'pct', look = d.look ?? 0x4a0;
    const tblPr = ordered([
      d.sty && `<w:tblStyle w:val="${esc(d.sty)}"/>`, pct ? `<w:tblW w:w="${Math.round(d.w.v * 50)}" w:type="pct"/>` : `<w:tblW w:w="${tw(cols.reduce((a, b) => a + b, 0))}" w:type="dxa"/>`,
      d.al && `<w:jc w:val="${d.al}"/>`, d.ind && `<w:tblInd w:w="${tw(d.ind)}" w:type="dxa"/>`, bd(d.bd, 'tblBorders'), '<w:tblLayout w:type="fixed"/>', mar(d.mar, 'tblCellMar'),
      `<w:tblLook w:val="${look.toString(16).padStart(4, '0').toUpperCase()}" w:firstRow="${look & 32 ? 1 : 0}" w:lastRow="${look & 64 ? 1 : 0}" w:firstColumn="${look & 128 ? 1 : 0}" w:lastColumn="${look & 256 ? 1 : 0}" w:noHBand="${look & 512 ? 1 : 0}" w:noVBand="${look & 1024 ? 1 : 0}"/>`, ...raw(d.x),
    ], 'tblStyle tblpPr tblOverlap bidiVisual tblStyleRowBandSize tblStyleColBandSize tblW jc tblCellSpacing tblInd tblBorders shd tblLayout tblCellMar tblLook tblCaption tblDescription tblPrChange'.split(' '));
    const { cells, map } = grid(n), info = new Map(cells.map(c => [c.td, c]));
    const rows = [...n.rows].map((tr, r) => {
      const w = parse(tr.dataset.w), tp = [w.cant && '<w:cantSplit/>', w.h && `<w:trHeight w:val="${tw(w.h)}"${w.hr === 'exact' ? ' w:hRule="exact"' : ''}/>`, w.head && '<w:tblHeader/>', ...raw(w.x)].filter(Boolean).join('');
      let xml = '';
      for (let c = 0; c < cols.length;) {
        const td = map[r]?.[c];
        if (!td) { xml += `<w:tc><w:tcPr><w:tcW w:w="${tw(cols[c])}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`; c++; continue; }
        const g = info.get(td), cd = parse(td.dataset.c), first = g.r === r, width = cols.slice(c, c + g.cs).reduce((a, b) => a + b, 0);
        const pr = ordered([`<w:tcW w:w="${tw(width)}" w:type="dxa"/>`, g.cs > 1 && `<w:gridSpan w:val="${g.cs}"/>`, g.rs > 1 && (first ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>'), bd(cd.bd, 'tcBorders'), cd.shd && `<w:shd w:val="clear" w:color="auto" w:fill="${/^#/.test(cd.shd) ? cd.shd.slice(1).toUpperCase() : 'auto'}"/>`, mar(cd.mar, 'tcMar'), cd.va && `<w:vAlign w:val="${cd.va}"/>`, ...raw(cd.x)], 'cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark'.split(' '));
        const kidsHtml = first ? [...td.children] : [];
        xml += `<w:tc><w:tcPr>${pr}</w:tcPr>${kidsHtml.map(x => this.node(x)).join('')}${first && kidsHtml.at(-1)?.localName === 'p' ? '' : '<w:p/>'}</w:tc>`;
        c += g.cs;
      }
      return `<w:tr>${tp ? `<w:trPr>${tp}</w:trPr>` : ''}${xml}</w:tr>`;
    }).join('');
    return `<w:tbl><w:tblPr>${tblPr}</w:tblPr><w:tblGrid>${cols.map(c => `<w:gridCol w:w="${tw(c)}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;
  }
}

function withSect(p, sect) {
  if (/^<w:p(\s[^>]*)?\/>$/.test(p)) return `${p.slice(0, -2)}><w:pPr>${sect}</w:pPr></w:p>`;
  const open = p.match(/^<w:p(?:\s[^>]*)?>/)[0], rest = p.slice(open.length);
  if (rest.startsWith('<w:pPr/>')) return `${open}<w:pPr>${sect}</w:pPr>${rest.slice(8)}`;
  if (!rest.startsWith('<w:pPr>')) return `${open}<w:pPr>${sect}</w:pPr>${rest}`;
  const end = rest.indexOf('</w:pPr>'), inner = rest.slice(7, end), ch = inner.indexOf('<w:pPrChange');
  return `${open}<w:pPr>${ch < 0 ? inner + sect : inner.slice(0, ch) + sect + inner.slice(ch)}${rest.slice(end)}`;
}
function relative(part, target) {
  const a = part.split('/').slice(0, -1), b = target.split('/');
  while (a.length && b.length && a[0] === b[0]) { a.shift(); b.shift(); }
  return '../'.repeat(a.length) + b.join('/');
}
void R;
