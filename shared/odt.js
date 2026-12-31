// odt.js (shared by Document Studio and E-book Studio)
// Opens OpenDocument texts (.odt, .ott from LibreOffice, OpenOffice and others) by turning them
// into a Word file in memory, which the editor's reader for Word files then opens like any other. Taken over: styles,
// direct formatting, lists, tables, pictures, links, notes, page size, columns, headers, footers,
// page numbers and the table of contents. Comments, drawings and tracked changes are left out
// (changed text appears as if the changes were accepted).

const td = new TextDecoder(), te = new TextEncoder(), dec = b => td.decode(b), enc = s => te.encode(s);
const esc = s => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function parseXml(s) { const d = new DOMParser().parseFromString(s, 'application/xml'); if (d.getElementsByTagName('parsererror').length) throw new Error('XML'); return d; }
const NS_ATTR = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

const A = (n, name) => n?.getAttribute(name) ?? null;
const kids = (n, name) => [...(n?.children || [])].filter(c => c.nodeName === name);
const kid = (n, name) => kids(n, name)[0] || null;
const PT = { pt: 1, in: 72, cm: 28.3465, mm: 2.83465, px: 0.75, pc: 12 };
/** "2.5cm" → points, or null. */
function pt(v) { const m = /^(-?[\d.]+)(pt|in|cm|mm|px|pc)$/.exec(v || ''); return m ? m[1] * PT[m[2]] : null; }
const tw = p => Math.round(p * 20);
const color = v => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.slice(1).toUpperCase() : null);

const IMG = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', emf: 'image/x-emf', wmf: 'image/x-wmf' };
const NUM = { 1: 'decimal', a: 'lowerLetter', A: 'upperLetter', i: 'lowerRoman', I: 'upperRoman' };
const WORD_ID = { Standard: 'Normal', 'Text body': 'BodyText', Title: 'Title', Subtitle: 'Subtitle', Quotations: 'Quote', Caption: 'Caption', Header: 'Header', Footer: 'Footer', Footnote: 'FootnoteText', Endnote: 'EndnoteText', 'Contents Heading': 'TOCHeading', 'Internet link': 'Hyperlink' };
const WORD_NAME = { Normal: 'Normal', BodyText: 'Body Text', Title: 'Title', Subtitle: 'Subtitle', Quote: 'Quote', Caption: 'caption', Header: 'header', Footer: 'footer', FootnoteText: 'footnote text', EndnoteText: 'endnote text', TOCHeading: 'TOC Heading', Hyperlink: 'Hyperlink' };

/** Is this ZIP an OpenDocument text? files: what unzipSync() returned. */
export const isOdt = files => /^application\/vnd\.oasis\.opendocument\.text(-template|-master)?$/.test(files.mimetype ? dec(files.mimetype).trim() : '') || (!files['word/document.xml'] && /<office:text[\s>]/.test(files['content.xml'] ? dec(files['content.xml'].subarray(0, 2e6)) : ''));
/** Protected with a password? */
export const isLocked = files => /encryption-data/.test(files['META-INF/manifest.xml'] ? dec(files['META-INF/manifest.xml']) : '');

/** The files of an ODT → the bytes of a DOCX. zipSync comes from the editor's own fflate. */
export function odtToDocx(files, zipSync) { return zipSync(new Converter(files).output(), { level: 0 }); }

class Converter {
  constructor(files) {
    this.files = files;
    const xml = p => (files[p] ? parseXml(dec(files[p])).documentElement : null);
    this.content = xml('content.xml'); this.stylesDoc = xml('styles.xml'); this.meta = null;
    try { this.meta = xml('meta.xml'); } catch { /* not needed */ }
    this.fonts = new Map(); this.named = new Map(); this.auto = { content: new Map(), styles: new Map() }; this.lists = new Map(); this.defaults = {};
    this.layouts = new Map(); this.masters = new Map();
    this.nums = []; this.abstracts = []; this.absOf = new Map(); this.numOf = new Map();
    this.media = new Map(); this.parts = {}; this.notes = { footnote: [], endnote: [] };
    this.rels = []; this.rel = this.rels; this.pic = 0; this.where = 'content';
    for (const [doc, where] of [[this.stylesDoc, 'styles'], [this.content, 'content']]) {
      for (const f of doc?.getElementsByTagName('style:font-face') || []) this.fonts.set(A(f, 'style:name'), (A(f, 'svg:font-family') || A(f, 'style:name')).split(',')[0].replace(/^['"]|['"]$/g, ''));
      for (const [box, map] of [[kid(doc, 'office:styles'), this.named], [kid(doc, 'office:automatic-styles'), this.auto[where]]]) for (const s of box?.children || []) {
        const name = A(s, 'style:name'), fam = A(s, 'style:family');
        if (s.nodeName === 'style:style') map.set(`${fam}|${name}`, s);
        else if (s.nodeName === 'style:default-style') this.defaults[fam] = s;
        else if (s.nodeName === 'text:list-style') this.lists.set(name, s);
        else if (s.nodeName === 'text:outline-style') this.outline = s;
        else if (s.nodeName === 'style:page-layout') this.layouts.set(name, s);
      }
    }
    for (const m of this.stylesDoc?.getElementsByTagName('style:master-page') || []) { this.masters.set(A(m, 'style:name'), m); this.firstMaster ??= A(m, 'style:name'); }
    if (this.masters.has('Standard')) this.firstMaster = 'Standard';
    this.ids = new Map();
  }

  // ─── Properties → Word's elements, kept by name so that later ones replace earlier ones ───

  textProps(n) {
    const o = {}; if (!n) return o;
    const g = k => A(n, k), on = (k, v) => { o[k] = `<w:${k}${v ? '' : ' w:val="0"'}/>`; };
    const font = g('style:font-name') ? this.fonts.get(g('style:font-name')) || g('style:font-name') : (g('fo:font-family') || '').split(',')[0].replace(/^['"]|['"]$/g, '');
    if (font) { const f = esc(font); o.rFonts = `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>`; }
    if (g('fo:font-weight')) on('b', /bold|[6-9]00/.test(g('fo:font-weight')));
    if (g('fo:font-style')) on('i', /italic|oblique/.test(g('fo:font-style')));
    if (g('fo:text-transform')) on('caps', g('fo:text-transform') === 'uppercase');
    if (g('fo:font-variant')) on('smallCaps', g('fo:font-variant') === 'small-caps');
    const strike = g('style:text-line-through-style'); if (strike) { if (g('style:text-line-through-type') === 'double') on('dstrike', true); else on('strike', strike !== 'none'); }
    if (g('text:display')) on('vanish', g('text:display') === 'none');
    if (g('style:use-window-font-color') === 'true') o.color = '<w:color w:val="auto"/>'; else if (color(g('fo:color'))) o.color = `<w:color w:val="${color(g('fo:color'))}"/>`;
    if (g('fo:letter-spacing')) o.spacing = `<w:spacing w:val="${tw(pt(g('fo:letter-spacing')) || 0)}"/>`;
    const size = g('fo:font-size'); if (pt(size)) this.size(o, pt(size)); else if (/%$/.test(size || '')) o.scale = parseFloat(size) / 100;
    const under = g('style:text-underline-style'); if (under) o.u = `<w:u w:val="${under === 'none' ? 'none' : g('style:text-underline-type') === 'double' ? 'double' : { dotted: 'dotted', dash: 'dash', 'long-dash': 'dashLong', wave: 'wave', 'dot-dash': 'dotDash' }[under] || (/bold|thick/.test(g('style:text-underline-width') || '') ? 'thick' : 'single')}"/>`;
    const bg = g('fo:background-color'); if (bg) o.shd = `<w:shd w:val="clear" w:color="auto" w:fill="${color(bg) || 'auto'}"/>`;
    const pos = g('style:text-position'); if (pos) { const m = /^(super|sub|-?[\d.]+%)/.exec(pos), up = m && (m[1] === 'super' || parseFloat(m[1]) > 0), down = m && (m[1] === 'sub' || parseFloat(m[1]) < 0); o.vertAlign = `<w:vertAlign w:val="${up ? 'superscript' : down ? 'subscript' : 'baseline'}"/>`; }
    if (g('fo:language') && g('fo:language') !== 'none') o.lang = `<w:lang w:val="${esc(g('fo:language'))}${g('fo:country') && g('fo:country') !== 'none' ? `-${esc(g('fo:country'))}` : ''}"/>`;
    return o;
  }
  size(o, p) { const v = Math.max(2, Math.round(p * 2)); o.sz = `<w:sz w:val="${v}"/><w:szCs w:val="${v}"/>`; o.pts = p; delete o.scale; }

  border(v, side, pad) {
    if (!v) return '';
    if (v === 'none' || v === 'hidden') return `<w:${side} w:val="nil"/>`;
    const w = pt((v.match(/-?[\d.]+(pt|in|cm|mm|px)/) || [])[0]) ?? 0.5, c = color((v.match(/#[0-9a-f]{6}/i) || [])[0]) || 'auto', kind = { dashed: 'dashed', dotted: 'dotted', double: 'double' }[(v.match(/solid|dashed|dotted|double/) || [])[0]] || 'single';
    return `<w:${side} w:val="${kind}" w:sz="${Math.max(2, Math.round((kind === 'double' ? w / 3 : w) * 8))}" w:space="${Math.min(31, Math.round(pad || 0))}" w:color="${c}"/>`;
  }
  borders(n, tag, pads = true) {
    const all = A(n, 'fo:border'), pad = pt(A(n, 'fo:padding'));
    const s = ['top', 'left', 'bottom', 'right'].map(d => this.border(A(n, `fo:border-${d}`) || all, d, pads ? pt(A(n, `fo:padding-${d}`)) ?? pad : 0)).join('');
    return s ? `<w:${tag}>${s}</w:${tag}>` : '';
  }
  /** Paragraph properties; numbers stay numbers (points) until they are written. */
  paraProps(n, style) {
    const o = {}; const brk = A(n, 'fo:break-before'), after = A(n, 'fo:break-after');
    if (n) {
      const g = k => A(n, k), len = (k, name, base) => { const v = g(k) ?? g('fo:margin'); if (v === null) return; if (pt(v) !== null) o[name] = pt(v); else if (/%$/.test(v) && base) o[name] = parseFloat(v) / 100 * base; };
      len('fo:margin-left', 'left'); len('fo:margin-right', 'right'); len('fo:margin-top', 'before'); len('fo:margin-bottom', 'after');
      if (pt(g('fo:text-indent')) !== null) o.first = pt(g('fo:text-indent'));
      if (g('style:auto-text-indent') === 'true') o.first = 12;
      const al = g('fo:text-align'); if (al) o.jc = { center: 'center', end: 'right', right: 'right', justify: 'both' }[al] || 'left';
      const lh = g('fo:line-height'), least = g('style:line-height-at-least'), more = g('style:line-spacing');
      if (/%$/.test(lh || '')) o.line = `w:line="${Math.round(parseFloat(lh) * 2.4)}" w:lineRule="auto"`; else if (lh === 'normal') o.line = 'w:line="240" w:lineRule="auto"'; else if (pt(lh)) o.line = `w:line="${tw(pt(lh))}" w:lineRule="exact"`; else if (pt(least)) o.line = `w:line="${tw(pt(least))}" w:lineRule="atLeast"`; else if (pt(more)) o.line = `w:line="${Math.round(240 + pt(more) * 20)}" w:lineRule="auto"`;
      const flag = (k, v) => { o[k] = `<w:${k}${v ? '' : ' w:val="0"'}/>`; };
      if (g('fo:keep-with-next')) flag('keepNext', g('fo:keep-with-next') === 'always');
      if (g('fo:keep-together')) flag('keepLines', g('fo:keep-together') === 'always');
      if (g('fo:widows') || g('fo:orphans')) flag('widowControl', +(g('fo:widows') || 0) > 0 || +(g('fo:orphans') || 0) > 0);
      if (g('style:contextual-spacing')) flag('contextualSpacing', g('style:contextual-spacing') === 'true');
      if (brk) flag('pageBreakBefore', brk === 'page');
      if (brk === 'column') o.column = true;
      if (after === 'page') o.breakAfter = true;
      const b = this.borders(n, 'pBdr'); if (b) o.pBdr = b;
      const bg = g('fo:background-color'); if (bg) o.shd = `<w:shd w:val="clear" w:color="auto" w:fill="${color(bg) || 'auto'}"/>`;
      const tabs = kid(n, 'style:tab-stops');
      if (tabs) o.tabs = kids(tabs, 'style:tab-stop').map(s => ({ pos: pt(A(s, 'style:position')) || 0, type: { center: 'center', right: 'right', char: 'decimal' }[A(s, 'style:type')] || 'left', lead: A(s, 'style:leader-style') && A(s, 'style:leader-style') !== 'none' ? { '.': 'dot', '-': 'hyphen', _: 'underscore', '·': 'middleDot' }[A(s, 'style:leader-text')] || (A(s, 'style:leader-style') === 'solid' ? 'underscore' : 'dot') : null }));
    }
    const lv = A(style, 'style:default-outline-level'); if (lv) o.outline = +lv - 1;
    return o;
  }
  /** inherited: what the style says; needed as a negative first line and tabs depend on the indent. */
  pPr(o, { id = null, num = '', sect = '' } = {}, rest = {}) {
    const f = { ...rest, ...o }, ind = ['left', 'right', 'first'].some(k => o[k] !== undefined), sp = ['before', 'after', 'line'].some(k => o[k] !== undefined);
    const tabs = o.tabs?.length ? `<w:tabs>${o.tabs.map(x => `<w:tab w:val="${x.type}"${x.lead ? ` w:leader="${x.lead}"` : ''} w:pos="${tw(x.pos + (f.left || 0))}"/>`).join('')}</w:tabs>` : '';
    const s = [id ? `<w:pStyle w:val="${esc(id)}"/>` : '', o.keepNext, o.keepLines, o.pageBreakBefore, o.widowControl, num, o.pBdr, o.shd, tabs,
      sp ? `<w:spacing${o.before !== undefined ? ` w:before="${tw(o.before)}"` : ''}${o.after !== undefined ? ` w:after="${tw(o.after)}"` : ''}${o.line ? ` ${o.line}` : ''}/>` : '',
      ind ? `<w:ind${o.left !== undefined ? ` w:left="${tw(o.left)}"` : ''}${o.right !== undefined ? ` w:right="${tw(o.right)}"` : ''}${f.first ? (f.first < 0 ? ` w:hanging="${tw(-f.first)}"` : ` w:firstLine="${tw(f.first)}"`) : o.first === 0 ? ' w:firstLine="0"' : ''}/>` : '',
      o.contextualSpacing, o.jc ? `<w:jc w:val="${o.jc}"/>` : '', o.outline >= 0 && o.outline < 9 ? `<w:outlineLvl w:val="${o.outline}"/>` : '', sect].filter(Boolean).join('');
    return s ? `<w:pPr>${s}</w:pPr>` : '';
  }
  rPr(o, extra = '') {
    const s = extra + ['rFonts', 'b', 'i', 'caps', 'smallCaps', 'strike', 'dstrike', 'vanish', 'color', 'spacing', 'sz', 'u', 'shd', 'vertAlign', 'lang'].map(k => o[k] || '').join('');
    return s ? `<w:rPr>${s}</w:rPr>` : '';
  }

  // ─── Styles ────────────────────────────────────────────────────────

  idOf(fam, name) {
    const k = `${fam}|${name}`;
    if (this.ids.has(k)) return this.ids.get(k);
    const s = this.named.get(k), shown = A(s, 'style:display-name') || (name || '').replace(/_([0-9a-f]{2})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    let m = /^Heading (\d)$/.exec(shown), id = m ? `Heading${m[1]}` : (m = /^Contents (\d)$/.exec(shown)) ? `TOC${m[1]}` : WORD_ID[shown] || shown.replace(/[^\p{L}\p{N}]/gu, '') || 'Style';
    if (fam === 'text' && id !== 'Hyperlink') id += 'Char';
    const base = id; for (let i = 2; [...this.ids.values()].includes(id); i++) id = base + i;
    this.ids.set(k, id);
    this.names ||= new Map(); this.names.set(id, (m = /^(Heading|TOC)(\d)$/.exec(id)) ? `${m[1] === 'TOC' ? 'toc' : 'heading'} ${m[2]}` : WORD_NAME[id] || shown);
    return id;
  }
  /** All properties of a named style with those it inherits. */
  resolved(fam, name, depth = 0) {
    const key = `${fam}|${name}`; this.cache ||= new Map();
    if (this.cache.has(key)) return this.cache.get(key);
    const s = this.named.get(key), up = depth < 20 && s && A(s, 'style:parent-style-name');
    const base = up ? this.resolved(fam, up, depth + 1) : fam === 'paragraph' ? this.base() : { p: {}, r: {} };
    const p = this.paraProps(kid(s, 'style:paragraph-properties'), s), r = this.textProps(kid(s, 'style:text-properties'));
    if (r.scale) this.size(r, (base.r.pts || 12) * r.scale);
    const out = { p: { ...base.p, ...p }, r: { ...base.r, ...r }, own: { p, r } };
    this.cache.set(key, out);
    return out;
  }
  base() { return (this.baseProps ||= { p: this.paraProps(kid(this.defaults.paragraph, 'style:paragraph-properties')), r: this.textProps(kid(this.defaults.paragraph, 'style:text-properties')) }); }

  stylesXml() {
    const { p, r } = this.base(); let s = '';
    delete p.outline; if (!r.sz) this.size(r, 12); if (!r.rFonts) r.rFonts = '<w:rFonts w:ascii="Liberation Serif" w:hAnsi="Liberation Serif"/>';
    for (const [k, n] of this.named) {
      const [fam, name] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
      if (fam !== 'paragraph' && fam !== 'text') continue;
      const id = this.idOf(fam, name), own = this.resolved(fam, name).own, up = A(n, 'style:parent-style-name'), next = A(n, 'style:next-style-name');
      const parent = up && this.named.has(`${fam}|${up}`) ? this.idOf(fam, up) : '';
      const list = fam === 'paragraph' && this.headingNum(own.p.outline);
      s += `<w:style w:type="${fam === 'text' ? 'character' : 'paragraph'}"${id === 'Normal' ? ' w:default="1"' : ''} w:styleId="${esc(id)}"><w:name w:val="${esc(this.names.get(id))}"/>${parent && parent !== id ? `<w:basedOn w:val="${esc(parent)}"/>` : ''}${fam === 'paragraph' && next && next !== name && this.named.has(`paragraph|${next}`) ? `<w:next w:val="${esc(this.idOf('paragraph', next))}"/>` : ''}<w:qFormat/>${fam === 'paragraph' ? this.pPr(own.p, { num: list || '' }, this.resolved(fam, name).p) : ''}${this.rPr(own.r)}</w:style>`;
    }
    if (!this.named.has('paragraph|Standard')) s = `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${s}`;
    if (![...this.ids.values()].includes('Hyperlink')) s += '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>';
    return `<w:styles ${NS_ATTR}><w:docDefaults><w:rPrDefault>${this.rPr(r)}</w:rPrDefault><w:pPrDefault>${this.pPr(p)}</w:pPrDefault></w:docDefaults>${s}</w:styles>`;
  }
  /** Headings with numbers, as set in LibreOffice under Tools › Heading Numbering. */
  headingNum(level) {
    if (!(level >= 0) || !this.outline) return '';
    const lv = [...this.outline.children].find(c => +A(c, 'text:level') === level + 1);
    if (!lv || !A(lv, 'style:num-format')) return '';
    if (!this.outlineNum) { this.lists.set('\u0000outline', this.outline); this.outlineNum = this.newNum('\u0000outline'); }
    return `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${this.outlineNum}"/></w:numPr>`;
  }

  // ─── Lists ─────────────────────────────────────────────────────────

  newNum(name) {
    if (!this.absOf.has(name)) {
      this.absOf.set(name, this.abstracts.length);
      const n = this.lists.get(name), by = new Map([...(n?.children || [])].map(c => [+A(c, 'text:level'), c]));
      let s = '';
      for (let i = 0; i < 9; i++) {
        const l = by.get(i + 1), props = kid(l, 'style:list-level-properties'), al = kid(props, 'style:list-level-label-alignment');
        let left = pt(A(al, 'fo:margin-left')), first = pt(A(al, 'fo:text-indent')) ?? 0;
        if (left === null) { const wide = pt(A(props, 'text:min-label-width')) ?? 18; left = (pt(A(props, 'text:space-before')) ?? 18 * i) + wide; first = -wide; }
        const suff = A(al, 'text:label-followed-by'), r = this.textProps(kid(l, 'style:text-properties'));
        let fmt = 'bullet', text = '•';
        if (l?.nodeName === 'text:list-level-style-bullet') { text = A(l, 'text:bullet-char') || '•'; if (/[\ue000-\uf8ff]/.test(text)) { text = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓' }[text] || '•'; delete r.rFonts; } if (/symbol|wingdings|starbats/i.test(r.rFonts || '')) { if (text === '·' || text.charCodeAt(0) === 0xb7) text = '•'; delete r.rFonts; } } else if (l && l.nodeName !== 'text:list-level-style-image') {
          fmt = NUM[A(l, 'style:num-format')] || 'none';
          const show = Math.max(1, +A(l, 'text:display-levels') || 1); text = A(l, 'loext:num-list-format');
          if (!text || !/%\d+%/.test(text)) text = fmt === 'none' ? (A(l, 'style:num-prefix') || '') + (A(l, 'style:num-suffix') || '') : `${A(l, 'style:num-prefix') || ''}${Array.from({ length: Math.min(show, i + 1) }, (_, k) => `%${i + 2 - Math.min(show, i + 1) + k}`).join('.')}${A(l, 'style:num-suffix') || ''}`;
          else text = text.replace(/%(\d+)%/g, '%$1');
        }
        const style = A(l, 'text:style-name'), named = style && this.named.has(`text|${style}`) ? this.resolved('text', style).r : {};
        if (fmt === 'bullet') delete named.rFonts;
        s += `<w:lvl w:ilvl="${i}"><w:start w:val="${+A(l, 'text:start-value') || 1}"/><w:numFmt w:val="${fmt}"/>${suff === 'space' || suff === 'nothing' ? `<w:suff w:val="${suff}"/>` : ''}<w:lvlText w:val="${esc(text)}"/><w:lvlJc w:val="${{ end: 'right', center: 'center' }[A(props, 'fo:text-align')] || 'left'}"/>${this.pPr({ left, first })}${this.rPr({ ...named, ...r })}</w:lvl>`;
      }
      this.abstracts.push(s);
    }
    this.nums.push(this.absOf.get(name));
    return this.nums.length;
  }
  numberingXml() {
    // A second list with the same look starts at 1 again
    const seen = new Set();
    const nums = this.nums.map((a, i) => { const again = seen.has(a); seen.add(a); return `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${a}"/>${again ? Array.from({ length: 9 }, (_, l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="${/<w:start w:val="(\d+)"/.exec(this.abstracts[a].split('<w:lvl ')[l + 1])?.[1] || 1}"/></w:lvlOverride>`).join('') : ''}</w:num>`; }).join('');
    return `<w:numbering ${NS_ATTR}>${this.abstracts.map((s, i) => `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="hybridMultilevel"/>${s}</w:abstractNum>`).join('')}${nums}</w:numbering>`;
  }
  list(n, ctx) {
    const lv = ctx.list ? ctx.list.lv + 1 : 0, name = A(n, 'text:style-name') || ctx.list?.name || '\u0000plain', id = A(n, 'xml:id');
    let num;
    if (ctx.list) num = ctx.list.name === name ? ctx.list.num : this.newNum(name);
    else {
      const go = A(n, 'text:continue-list');
      num = (go && this.numOf.get(go)) || (A(n, 'text:continue-numbering') === 'true' && this.lastNum?.name === name && this.lastNum.num) || this.newNum(name);
      this.lastNum = { name, num };
    }
    if (id) this.numOf.set(id, num);
    let out = '';
    for (const li of n.children) {
      const head = li.nodeName === 'text:list-header'; if (!head && li.nodeName !== 'text:list-item') continue;
      const list = { lv: Math.min(8, lv), num, name, fresh: !head };
      out += this.blocks(li, { ...ctx, list });
    }
    return out;
  }

  // ─── Text ──────────────────────────────────────────────────────────

  autoStyle(fam, name) { return this.auto[this.where].get(`${fam}|${name}`) || null; }
  run(props, inner, extra = '') { return `<w:r>${this.rPr(props, extra)}${inner}</w:r>`; }
  text(s, c) { return s ? this.run(c.r, `<w:t xml:space="preserve">${esc(s)}</w:t>`, c.cs) : ''; }
  field(instr, shown, c) { const e = x => this.run(c.r, x, c.cs); return `${e('<w:fldChar w:fldCharType="begin"/>')}${e(`<w:instrText xml:space="preserve"> ${esc(instr)} </w:instrText>`)}${e('<w:fldChar w:fldCharType="separate"/>')}${this.text(shown || '1', c)}${e('<w:fldChar w:fldCharType="end"/>')}`; }

  /** Inline content; c: { r: properties, cs: character style, before: blocks to put in front }. */
  inline(n, c) {
    let out = '';
    for (const x of n.childNodes) {
      if (x.nodeType === 3) {
        let s = x.data.replace(/[ \t\r\n]+/g, ' '); if (c.st.ws && s[0] === ' ') s = s.slice(1);
        if (s) { c.st.ws = s.endsWith(' '); out += this.text(s, c); }
        continue;
      }
      if (x.nodeType !== 1) continue;
      const solid = () => { c.st.ws = false; };
      switch (x.nodeName) {
        case 'text:s': out += this.text(' '.repeat(Math.min(500, +(A(x, 'text:c') || 1))), c); solid(); break;
        case 'text:tab': out += this.run(c.r, '<w:tab/>', c.cs); solid(); break;
        case 'text:line-break': out += this.run(c.r, '<w:br/>', c.cs); c.st.ws = true; break;
        case 'text:span': out += this.inline(x, this.spanLook(A(x, 'text:style-name'), c)); break;
        case 'text:a': {
          const href = A(x, 'xlink:href') || '', inner = this.inline(x, { ...c, cs: '<w:rStyle w:val="Hyperlink"/>' });
          if (/^(https?|mailto|ftp|tel):/i.test(href)) out += `<w:hyperlink r:id="${this.addRel('hyperlink', href, true)}">${inner}</w:hyperlink>`;
          else out += this.inTocNow || !href.startsWith('#') ? inner : `<w:hyperlink w:anchor="${esc(this.anchor(href))}">${inner}</w:hyperlink>`;
          break;
        }
        case 'text:note': {
          const type = A(x, 'text:note-class') === 'endnote' ? 'endnote' : 'footnote', list = this.notes[type], id = list.length + 1; list.push('');
          const keep = this.rel; this.noteRels ||= { footnote: [], endnote: [] }; this.rel = this.noteRels[type];
          list[id - 1] = this.blocks(kid(x, 'text:note-body'), {}); this.rel = keep;
          out += `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:${type}Reference w:id="${id}"/></w:r>`; solid(); break;
        }
        case 'text:page-number': out += this.field('PAGE', x.textContent, c); solid(); break;
        case 'text:page-count': out += this.field('NUMPAGES', x.textContent, c); solid(); break;
        case 'draw:frame': out += this.frame(x, c); break;
        case 'draw:a': out += this.inline(x, c); break;
        case 'text:bookmark': case 'text:bookmark-start': case 'text:bookmark-end': {
          const name = A(x, 'text:name') || '', id = [...(this.marks ||= new Map()).keys()].includes(name) ? this.marks.get(name) : (this.marks.set(name, this.marks.size + 1), this.marks.size);
          if (/^(__|_Toc)/.test(name)) break;
          if (!x.nodeName.endsWith('-end')) out += `<w:bookmarkStart w:id="${id}" w:name="${esc(this.markName(name))}"/>`;
          if (!x.nodeName.endsWith('-start')) out += `<w:bookmarkEnd w:id="${id}"/>`;
          break;
        }
        case 'office:annotation': case 'office:annotation-end': case 'text:soft-page-break': case 'text:change': case 'text:change-start': case 'text:change-end': case 'draw:custom-shape': case 'draw:line': case 'draw:rect': case 'draw:g': case 'draw:connector': case 'text:toc-mark': case 'office:forms': case 'text:tracked-changes': break;
        default: if (x.childNodes.length) out += this.inline(x, c);   // other fields: their last text
      }
    }
    return out;
  }
  markName(s) { return s.replace(/[^\p{L}\p{N}_]/gu, '_').slice(0, 40); }
  anchor(href) { let s = href.slice(1); try { s = decodeURIComponent(s); } catch { /* as it is */ } return this.markName(s.replace(/\|outline$/, '')); }
  addRel(type, target, external = false) { const id = `rId${this.rel.length + 100}`; this.rel.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`); return id; }

  spanLook(name, c) {
    const s = this.autoStyle('text', name);
    if (!s) return this.named.has(`text|${name}`) ? { ...c, cs: `<w:rStyle w:val="${esc(this.idOf('text', name))}"/>`, r: this.relative({ ...c.r }, this.resolved('text', name).own.r, c) } : c;
    const up = A(s, 'style:parent-style-name');
    return { ...c, cs: up && this.named.has(`text|${up}`) ? `<w:rStyle w:val="${esc(this.idOf('text', up))}"/>` : c.cs, r: this.relative({ ...c.r, ...this.textProps(kid(s, 'style:text-properties')) }, {}, c) };
  }
  relative(r, own, c) { const k = r.scale || own.scale; if (k) this.size(r, (r.pts || c.pts || 12) * k); return r; }

  // ─── Pictures ──────────────────────────────────────────────────────

  frame(f, c) {
    const g = this.autoStyle('graphic', A(f, 'draw:style-name')), props = kid(g, 'style:graphic-properties'), box = kid(f, 'draw:text-box');
    if (box) { c.before?.push(this.blocks(box, {})); return ''; }
    const im = kids(f, 'draw:image').find(i => /\.(png|jpe?g|gif|bmp|webp)$/i.test(A(i, 'xlink:href') || '')) || kid(f, 'draw:image');
    if (!im) return '';
    const href = (A(im, 'xlink:href') || '').replace(/^\.\//, ''), ext = href.split('.').pop().toLowerCase(), data = this.files[href];
    if (!data || !IMG[ext]) return '';
    if (!this.media.has(href)) this.media.set(href, { name: `image${this.media.size + 1}.${ext}`, ext, data });
    const w = pt(A(f, 'svg:width')) || (/%$/.test(A(f, 'style:rel-width') || '') ? this.width * parseFloat(A(f, 'style:rel-width')) / 100 : 200), h = pt(A(f, 'svg:height')) || w * 0.75, k = Math.min(1, this.width * 1.4 / w);
    const cx = Math.round(w * k * 12700), cy = Math.round(h * k * 12700), id = ++this.pic, alt = esc((kid(f, 'svg:desc') || kid(f, 'svg:title'))?.textContent || ''), rid = this.addRel('image', `media/${this.media.get(href).name}`);
    const pic = `<wp:docPr id="${id}" name="${esc(A(f, 'draw:name') || `Picture ${id}`)}" descr="${alt}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${this.media.get(href).name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
    const wrap = A(props, 'style:wrap'), pos = A(props, 'style:horizontal-pos'), at = A(f, 'text:anchor-type');
    c.st.ws = false;
    if (at !== 'as-char' && /^(left|right|parallel|dynamic|biggest)$/.test(wrap || '') && w < this.width * 0.8) {
      const side = pos === 'right' || (pos !== 'left' && pos !== 'center' && (pt(A(f, 'svg:x')) || 0) > this.width / 2) ? 'right' : 'left', gap = d => Math.round((pt(A(props, `fo:margin-${d}`)) ?? 6) * 12700);
      return `<w:r><w:drawing><wp:anchor distT="${gap('top')}" distB="${gap('bottom')}" distL="${gap('left')}" distR="${gap('right')}" simplePos="0" relativeHeight="${id}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:align>${side}</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${Math.round((pt(A(f, 'svg:y')) || 0) * 12700)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:wrapSquare wrapText="bothSides"/>${pic}</wp:anchor></w:drawing></w:r>`;
    }
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>${pic}</wp:inline></w:drawing></w:r>`;
  }

  // ─── Paragraphs, tables, sections ──────────────────────────────────

  para(n, ctx) {
    const name = A(n, 'text:style-name') || 'Standard', auto = this.autoStyle('paragraph', name), parent = auto ? A(auto, 'style:parent-style-name') || 'Standard' : name;
    const style = this.named.has(`paragraph|${parent}`) ? this.resolved('paragraph', parent) : { p: this.base().p, r: this.base().r };
    const own = auto ? this.paraProps(kid(auto, 'style:paragraph-properties'), auto) : {}, id = this.named.has(`paragraph|${parent}`) ? this.idOf('paragraph', parent) : 'Normal';
    const r = auto ? this.textProps(kid(auto, 'style:text-properties')) : {}; if (r.scale) this.size(r, (style.r.pts || 12) * r.scale);
    const c = { r, cs: '', pts: r.pts || style.r.pts || 12, before: [], st: { ws: true } };
    let out = this.inline(n, c), num = '';
    if (n.nodeName === 'text:h') { const lv = Math.min(9, +(A(n, 'text:outline-level') || 1)) - 1; if (style.p.outline !== lv) own.outline = lv; else delete own.outline; }
    const l = ctx.list;
    if (l) {
      if (l.fresh) { num = `<w:numPr><w:ilvl w:val="${l.lv}"/><w:numId w:val="${l.num}"/></w:numPr>`; l.fresh = false; } else if (own.left === undefined) { const lvl = this.abstracts[this.nums[l.num - 1]].split('<w:lvl ')[l.lv + 1]; own.left = (+(/w:left="(-?\d+)"/.exec(lvl)?.[1] || 0)) / 20; own.first ??= 0; }
      // The indent of a list item comes from the list unless the paragraph sets its own
      if (num && !own.left && !own.first) { delete own.left; delete own.first; }
    } else if (n.nodeName === 'text:h' && !A(n, 'text:is-list-header') && !this.headingNum(style.p.outline)) num = this.headingNum(+(A(n, 'text:outline-level') || 1) - 1);
    if (own.column) out = `<w:r><w:br w:type="column"/></w:r>${out}`;
    if (own.breakAfter) out += '<w:r><w:br w:type="page"/></w:r>';
    return `${c.before.join('')}<w:p>${this.pPr(own, { id: id === 'Normal' ? null : id, num }, style.p)}${out}</w:p>`;
  }

  table(t) {
    const props = kid(this.autoStyle('table', A(t, 'table:style-name')), 'style:table-properties'), cols = [];
    const column = c => { const w = pt(A(kid(this.autoStyle('table-column', A(c, 'table:style-name')), 'style:table-column-properties'), 'style:column-width')); for (let i = 0; i < Math.min(63, +(A(c, 'table:number-columns-repeated') || 1)); i++) cols.push(w); };
    const rows = [];
    const walk = (n, head) => { for (const x of n.children) { if (x.nodeName === 'table:table-column') column(x); else if (/^table:table-(columns|header-columns|column-group|rows|row-group)$/.test(x.nodeName)) walk(x, head); else if (x.nodeName === 'table:table-header-rows') walk(x, true); else if (x.nodeName === 'table:table-row') for (let i = 0; i < Math.min(200, +(A(x, 'table:number-rows-repeated') || 1)); i++) rows.push([x, head]); } };
    walk(t, false);
    if (!rows.length) return '';
    const al = A(props, 'table:align') || 'margins', left = pt(A(props, 'fo:margin-left')) ?? 0, rel = parseFloat(A(props, 'style:rel-width'));
    // Between the margins the table follows the page, whatever width was stored
    const full = rel ? this.width * rel / 100 : al === 'margins' ? this.width - left - (pt(A(props, 'fo:margin-right')) ?? 0) : pt(A(props, 'style:width')) || this.width, known = cols.reduce((s, w) => s + (w || 0), 0), rest = cols.filter(w => !w).length;
    const raw = cols.map(w => w || Math.max(20, (full - known) / rest)), fit = (rel || al === 'margins') && full > 40 ? full / raw.reduce((a, b) => a + b, 0) : 1, widths = raw.map(w => w * fit), old = this.width;
    const open = [];   // cells that reach down: column → rows left
    const body = rows.map(([row, head]) => {
      let at = 0, s = '';
      const rp = kid(this.autoStyle('table-row', A(row, 'table:style-name')), 'style:table-row-properties'), least = pt(A(rp, 'style:min-row-height')), exact = pt(A(rp, 'style:row-height'));
      for (const cell of row.children) {
        const covered = cell.nodeName === 'table:covered-table-cell'; if (!covered && cell.nodeName !== 'table:table-cell') continue;
        for (let k = 0; k < Math.min(63, +(A(cell, 'table:number-columns-repeated') || 1)); k++) {
          if (at >= widths.length) break;
          if (covered) { const o = open[at]; if (o?.left > 0) { s += `<w:tc><w:tcPr><w:tcW w:w="${tw(o.w)}" w:type="dxa"/>${o.span > 1 ? `<w:gridSpan w:val="${o.span}"/>` : ''}<w:vMerge/>${o.look}</w:tcPr><w:p/></w:tc>`; o.left--; } at++; continue; }
          const span = Math.min(+(A(cell, 'table:number-columns-spanned') || 1), widths.length - at), down = +(A(cell, 'table:number-rows-spanned') || 1), w = widths.slice(at, at + span).reduce((a, b) => a + b, 0);
          const cp = kid(this.autoStyle('table-cell', A(cell, 'table:style-name')) || this.named.get(`table-cell|${A(cell, 'table:style-name')}`), 'style:table-cell-properties'), bg = color(A(cp, 'fo:background-color')), pad = d => pt(A(cp, `fo:padding-${d}`)) ?? pt(A(cp, 'fo:padding'));
          const mar = ['top', 'left', 'bottom', 'right'].filter(d => pad(d) !== null).map(d => `<w:${d} w:w="${tw(pad(d))}" w:type="dxa"/>`).join(''), va = { middle: 'center', bottom: 'bottom' }[A(cp, 'style:vertical-align')];
          const look = this.borders(cp, 'tcBorders', false) + (bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : '') + (mar ? `<w:tcMar>${mar}</w:tcMar>` : '') + (va ? `<w:vAlign w:val="${va}"/>` : '');
          if (down > 1) open[at] = { left: down - 1, span, w, look };
          this.width = Math.max(20, w - (pad('left') || 0) - (pad('right') || 0));
          const inner = this.blocks(cell, {});
          s += `<w:tc><w:tcPr><w:tcW w:w="${tw(w)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${down > 1 ? '<w:vMerge w:val="restart"/>' : ''}${look}</w:tcPr>${/<\/w:p>$|<w:p\/>$/.test(inner) ? inner : `${inner}<w:p/>`}</w:tc>`;
          this.width = old; at++;
        }
      }
      const trPr = (least || exact ? `<w:trHeight w:val="${tw(least || exact)}" w:hRule="${exact ? 'exact' : 'atLeast'}"/>` : '') + (head ? '<w:tblHeader/>' : '');
      return s ? `<w:tr>${trPr ? `<w:trPr>${trPr}</w:trPr>` : ''}${s}</w:tr>` : '';
    }).join('');
    const brk = A(props, 'fo:break-before') === 'page' ? '<w:p><w:pPr><w:pageBreakBefore/><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>' : '';
    return `${brk}<w:tbl><w:tblPr><w:tblW w:w="${tw(widths.reduce((a, b) => a + b, 0))}" w:type="dxa"/>${al === 'center' || al === 'right' ? `<w:jc w:val="${al}"/>` : ''}${left && al !== 'center' && al !== 'right' ? `<w:tblInd w:w="${tw(left)}" w:type="dxa"/>` : '<w:tblInd w:w="0" w:type="dxa"/>'}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${tw(w)}"/>`).join('')}</w:tblGrid>${body}</w:tbl>`;
  }

  blocks(root, ctx) {
    let out = '', last = '';
    for (const n of root?.children || []) {
      if (ctx.top) this.turn(n);
      let s = '';
      switch (n.nodeName) {
        case 'text:p': case 'text:h': s = this.para(n, ctx); break;
        case 'text:list': s = this.list(n, ctx); break;
        case 'table:table': s = (last === 'table:table' ? '<w:p/>' : '') + this.table(n); break;
        case 'text:table-of-content': s = this.toc(n, ctx); break;
        case 'text:section': s = this.section(n, ctx); break;
        case 'text:illustration-index': case 'text:table-index': case 'text:object-index': case 'text:user-index': case 'text:alphabetical-index': case 'text:bibliography': s = this.blocks(kid(n, 'text:index-body'), { ...ctx, top: false }); break;
        case 'text:index-title': case 'text:numbered-paragraph': s = this.blocks(n, { ...ctx, top: false }); break;
        case 'draw:frame': { const before = [], x = this.frame(n, { r: {}, before, st: {} }); s = before.join('') + (x ? `<w:p>${x}</w:p>` : ''); break; }
        default:
      }
      if (s) last = n.nodeName;
      if (ctx.top) this.body += s; else out += s;
    }
    return out;
  }
  toc(n, ctx) {
    const depth = Math.min(9, +(A(kid(n, 'text:table-of-content-source'), 'text:outline-level') || 3)), was = this.inTocNow; this.inTocNow = true;
    const body = kid(n, 'text:index-body'), title = kid(body, 'text:index-title'); let s = title ? this.blocks(title, { ...ctx, top: false }) : '';
    let list = this.blocks({ children: [...(body?.children || [])].filter(x => x !== title) }, { ...ctx, top: false }); this.inTocNow = was;
    const mark = t => `<w:r><w:fldChar w:fldCharType="${t}"/></w:r>`;
    if (!list) return s;
    list = list.replace(/^(<w:p>(?:<w:pPr>.*?<\/w:pPr>)?)/, `$1${mark('begin')}<w:r><w:instrText xml:space="preserve"> TOC \\o "1-${depth}" \\h </w:instrText></w:r>${mark('separate')}`).replace(/<\/w:p>$/, `${mark('end')}</w:p>`);
    return `<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/><w:docPartUnique/></w:docPartObj></w:sdtPr><w:sdtContent>${s}${list}</w:sdtContent></w:sdt>`;
  }

  // ─── Pages ─────────────────────────────────────────────────────────

  /** A paragraph or table can ask for another kind of page: a new section begins. */
  turn(n) {
    const first = n.nodeName === 'text:list' ? n.getElementsByTagName('text:p')[0] : n.nodeName === 'text:section' || n.nodeName === 'text:table-of-content' ? null : n, name = A(first, 'text:style-name') || A(first, 'table:style-name');
    let s = first && (this.autoStyle('paragraph', name) || this.autoStyle('table', name) || this.named.get(`paragraph|${name}`)), master = A(s, 'style:master-page-name');
    for (let i = 0; !master && s && i < 9; i++) { s = this.named.get(`paragraph|${A(s, 'style:parent-style-name')}`); master = A(s, 'style:master-page-name'); }
    if (!master || !this.masters.has(master)) return;
    if (this.body) this.endSection();
    const start = A(kid(s, 'style:paragraph-properties'), 'style:page-number');
    this.sect = { master, start: /^\d+$/.test(start || '') ? +start : null }; this.width = this.page(master).inner;
  }
  page(master) {
    const m = this.masters.get(master), lay = this.layouts.get(A(m, 'style:page-layout-name')), p = kid(lay, 'style:page-layout-properties'), g = (k, d) => pt(A(p, k)) ?? pt(A(p, 'fo:margin')) ?? d;
    const w = pt(A(p, 'fo:page-width')) || 595.3, h = pt(A(p, 'fo:page-height')) || 841.9, zone = tag => { const has = kid(m, tag === 'header' ? 'style:header' : 'style:footer'), hp = kid(kid(lay, `style:${tag}-style`), 'style:header-footer-properties'); return has && A(has, 'style:display') !== 'false' ? (pt(A(hp, 'svg:height')) ?? (pt(A(hp, 'fo:min-height')) ?? 14)) + (A(hp, 'svg:height') ? pt(A(hp, tag === 'header' ? 'fo:margin-bottom' : 'fo:margin-top')) || 0 : 0) : 0; };
    const t = g('fo:margin-top', 56.7), b = g('fo:margin-bottom', 56.7), l = g('fo:margin-left', 56.7), r = g('fo:margin-right', 56.7), col = kid(p, 'style:columns');
    return { w, h, t: t + zone('header'), b: b + zone('footer'), l, r, hd: t, ft: b, land: A(p, 'style:print-orientation') === 'landscape', cols: +(A(col, 'fo:column-count') || 1), gap: pt(A(col, 'fo:column-gap')) ?? 14, inner: w - l - r };
  }
  part(node, tag) {
    this.partOf ||= new Map();
    if (this.partOf.has(node)) return this.partOf.get(node);
    const [where, rel, width] = [this.where, this.rel, this.width]; this.where = 'styles'; this.rel = [];
    const file = `${tag}${this.partOf.size + 1}.xml`, el = tag === 'header' ? 'hdr' : 'ftr', html = this.blocks(node, {}) || '<w:p/>';
    this.parts[`word/${file}`] = `<w:${el} ${NS_ATTR}>${html}</w:${el}>`; if (this.rel.length) this.parts[`word/_rels/${file}.rels`] = relsXml(this.rel);
    [this.where, this.rel, this.width] = [where, rel, width];
    const id = this.addRel(tag, file); this.partOf.set(node, id);
    return id;
  }
  sectPr({ type = null, cols = null } = {}) {
    const { master, start } = this.sect, m = this.masters.get(master), p = this.page(master), next = A(m, 'style:next-style-name'), turns = next && next !== master && this.masters.has(next), then = turns ? this.masters.get(next) : m;
    let s = '', title = false;
    const add = (node, tag, kind) => { if (node && A(node, 'style:display') !== 'false') s += `<w:${tag}Reference w:type="${kind}" r:id="${this.part(node, tag)}"/>`; };
    for (const tag of ['header', 'footer']) {
      add(kid(then, `style:${tag}`), tag, 'default');
      if (kid(then, `style:${tag}-left`)) { add(kid(then, `style:${tag}-left`), tag, 'even'); this.evenOdd = true; }
      const first = turns ? kid(m, `style:${tag}`) : kid(m, `style:${tag}-first`) || kid(m, `loext:${tag}-first`);
      if (turns || first) { title = true; add(first, tag, 'first'); }
    }
    const fmt = NUM[A(kid(this.layouts.get(A(m, 'style:page-layout-name')), 'style:page-layout-properties'), 'style:num-format')], n = cols || p;
    return `<w:sectPr>${s}${type ? `<w:type w:val="${type}"/>` : ''}<w:pgSz w:w="${tw(p.w)}" w:h="${tw(p.h)}"${p.land ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(p.t)}" w:right="${tw(p.r)}" w:bottom="${tw(p.b)}" w:left="${tw(p.l)}" w:header="${tw(p.hd)}" w:footer="${tw(p.ft)}" w:gutter="0"/>${start !== null || (fmt && fmt !== 'decimal') ? `<w:pgNumType${fmt && fmt !== 'decimal' ? ` w:fmt="${fmt}"` : ''}${start !== null ? ` w:start="${start}"` : ''}/>` : ''}<w:cols w:num="${n.cols}" w:space="${tw(n.gap)}"/>${title ? '<w:titlePg/>' : ''}</w:sectPr>`;
  }
  endSection(o = {}) {
    const s = this.sectPr({ type: this.nextType, ...o }); this.nextType = o.next || null;
    // The section belongs to the last paragraph; after a table it needs one of its own
    const at = this.body.lastIndexOf('<w:p>'), empty = this.body.lastIndexOf('<w:p/>');
    if (this.body.endsWith('</w:p>') && at > empty && !this.body.slice(at).includes('</w:tbl>')) {
      const p = this.body.slice(at); this.body = this.body.slice(0, at) + (p.startsWith('<w:p><w:pPr>') ? p.replace('</w:pPr>', `${s}</w:pPr>`) : p.replace('<w:p>', `<w:p><w:pPr>${s}</w:pPr>`));
    } else this.body += `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${s}</w:pPr></w:p>`;
    this.sect.start = null;
  }
  section(n, ctx) {
    const col = kid(kid(this.autoStyle('section', A(n, 'text:style-name')), 'style:section-properties'), 'style:columns'), count = +(A(col, 'fo:column-count') || 1);
    if (A(n, 'text:display') === 'none') return '';
    if (!ctx.top || count < 2) { if (!ctx.top) return this.blocks(n, ctx); this.blocks(n, ctx); return ''; }
    if (this.body) this.endSection({ next: 'continuous' });
    const gap = pt(A(col, 'fo:column-gap')) ?? (kids(col, 'style:column').length ? (pt(A(kids(col, 'style:column')[0], 'fo:end-indent')) || 0) + (pt(A(kids(col, 'style:column')[1], 'fo:start-indent')) || 0) : 14), old = this.width;
    this.width = (old - gap * (count - 1)) / count; this.blocks(n, ctx); this.width = old;
    this.endSection({ cols: { cols: count, gap }, next: 'continuous' });
    return '';
  }

  // ─── The file ──────────────────────────────────────────────────────

  document() {
    const text = kid(kid(this.content, 'office:body'), 'office:text');
    this.sect = { master: this.firstMaster, start: null }; this.width = this.page(this.firstMaster).inner; this.body = ''; this.nextType = null;
    this.blocks(text, { top: true });
    if (!this.body || /<\/w:tbl>$/.test(this.body)) this.body += '<w:p/>';
    return `<w:document ${NS_ATTR}><w:body>${this.body}${this.sectPr({ type: this.nextType })}</w:body></w:document>`;
  }
  output() {
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', out = {}, put = (p, x) => { out[p] = enc(head + x); };
    const doc = this.document(), styles = this.stylesXml(), has = { footnotes: this.notes.footnote.length, endnotes: this.notes.endnote.length };
    this.rel = this.rels; this.addRel('styles', 'styles.xml'); this.addRel('settings', 'settings.xml');
    if (this.nums.length) { this.addRel('numbering', 'numbering.xml'); put('word/numbering.xml', this.numberingXml()); }
    for (const [file, tag] of [['footnotes', 'footnote'], ['endnotes', 'endnote']]) if (has[file]) {
      this.addRel(file, `${file}.xml`);
      put(`word/${file}.xml`, `<w:${file} ${NS_ATTR}><w:${tag} w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:${tag}><w:${tag} w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:${tag}>${this.notes[tag].map((x, i) => `<w:${tag} w:id="${i + 1}">${(x || '<w:p></w:p>').replace(/<w:p>(<w:pPr>.*?<\/w:pPr>)?/, `<w:p>$1<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:${tag}Ref/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>`)}</w:${tag}>`).join('')}</w:${file}>`);
      if (this.noteRels[tag].length) out[`word/_rels/${file}.xml.rels`] = enc(relsXml(this.noteRels[tag]));
    }
    put('word/document.xml', doc); put('word/styles.xml', styles);
    put('word/settings.xml', `<w:settings ${NS_ATTR}>${this.evenOdd ? '<w:evenAndOddHeaders/>' : ''}<w:defaultTabStop w:val="${tw(pt(A(kid(this.defaults.paragraph, 'style:paragraph-properties'), 'style:tab-stop-distance')) || 35.45)}"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`);
    for (const [p, x] of Object.entries(this.parts)) out[p] = p.endsWith('.rels') ? enc(x) : enc(head + x);
    for (const m of this.media.values()) out[`word/media/${m.name}`] = m.data;
    out['word/_rels/document.xml.rels'] = enc(relsXml(this.rels));
    const g = tag => esc(this.meta?.getElementsByTagName(tag)[0]?.textContent.trim() || '');
    put('docProps/core.xml', `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${g('dc:title')}</dc:title><dc:subject>${g('dc:subject')}</dc:subject><dc:creator>${g('meta:initial-creator') || g('dc:creator')}</dc:creator><cp:keywords>${g('meta:keyword')}</cp:keywords></cp:coreProperties>`);
    out['_rels/.rels'] = enc(relsXml(['<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>', '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>']));
    const W = 'application/vnd.openxmlformats-officedocument.wordprocessingml.', type = p => (/header/.test(p) ? 'header' : /footer/.test(p) ? 'footer' : { document: 'document.main' }[p.slice(5, -4)] || p.slice(5, -4));
    put('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...new Set([...this.media.values()].map(m => m.ext))].map(e => `<Default Extension="${e}" ContentType="${IMG[e]}"/>`).join('')}${Object.keys(out).filter(p => /^word\/\w+\.xml$/.test(p)).map(p => `<Override PartName="/${p}" ContentType="${W}${type(p)}+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
    return out;
  }
}
const relsXml = list => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.join('')}</Relationships>`;
