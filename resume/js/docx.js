// docx.js
// Word files. toDocx writes the resume or cover letter as a real, editable Word document: headings
// are Word headings, bullets are Word lists, and the colours, sizes, columns and margins follow the
// chosen template. linesFromDocx reads any Word resume as lines of text for importers.js.
// A .docx is a zip of XML files; zipping uses the browser's own (de)compression.

import { template } from './templates.js';
import { palette, mix, normUrl, PAGE_SIZES } from './layout.js';
import { processPhoto } from './ops.js';

// ─── Zip ──────────────────────────────────────────────────────────────────────

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function zip(files) {
  const enc = new TextEncoder(), parts = [], dir = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = typeof content === 'string' ? enc.encode(content) : content, data = await through(raw, new CompressionStream('deflate-raw'));
    const n = enc.encode(name), head = new DataView(new ArrayBuffer(26));
    [[0, 20], [2, 0x800], [4, 8], [6, 0], [8, 0x21]].forEach(([o, v]) => head.setUint16(o, v, true));
    head.setUint32(10, crc32(raw), true); head.setUint32(14, data.length, true); head.setUint32(18, raw.length, true); head.setUint16(22, n.length, true);
    const h = new Uint8Array(head.buffer), off = new DataView(new ArrayBuffer(14));
    off.setUint32(10, at, true);
    parts.push(Uint8Array.of(80, 75, 3, 4), h, n, data);
    dir.push(Uint8Array.of(80, 75, 1, 2, 20, 0), h, new Uint8Array(off.buffer), n);
    at += 30 + n.length + data.length;
  }
  const size = dir.reduce((a, p) => a + p.length, 0), end = new DataView(new ArrayBuffer(22)), count = Object.keys(files).length;
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, count, true); end.setUint16(10, count, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Uint8Array(await new Blob([...parts, ...dir, end.buffer]).arrayBuffer());
}

export async function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), dec = new TextDecoder(), out = new Map();
  let e = bytes.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('zip');
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n > 0; n--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nl)), from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    const data = bytes.subarray(from, from + size);
    out.set(name, () => (method ? through(data, new DecompressionStream('deflate-raw')) : Promise.resolve(data)));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

// ─── Writing ──────────────────────────────────────────────────────────────────

const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
/** Fonts that Word has everywhere and that come closest to the ones used here. */
const WORD_FONT = { inter: 'Arial', plex: 'Calibri', sourceSerif: 'Georgia', dejavu: 'Verdana' };
const tw = pt => Math.round(pt * 20), hex = c => c.replace('#', '').toUpperCase();
const dots = level => '●'.repeat(level) + '○'.repeat(5 - level);

export async function toDocx(data, { title = '' } = {}) {
  const S = data.style, tpl = template(S.templateId), pal = palette(tpl, S), P = data.profile;
  const [PW, PH] = PAGE_SIZES[S.pageSize] || PAGE_SIZES.A4, margin = S.margins * 72 / 25.4, fs = S.fontSize, sp = S.spacing;
  const rels = [['styles', 'styles.xml'], ['numbering', 'numbering.xml'], ['settings', 'settings.xml']], files = {};
  const line = Math.round(240 * S.lineHeight / 1.17);

  // Runs and paragraphs
  const run = (text, o = {}) => text ? `<w:r><w:rPr>${o.style ? `<w:rStyle w:val="${o.style}"/>` : ''}${o.b ? '<w:b/>' : ''}${o.i ? '<w:i/>' : ''}${o.color ? `<w:color w:val="${hex(o.color)}"/>` : ''}${o.size ? `<w:sz w:val="${Math.round(o.size * 2)}"/>` : ''}</w:rPr>${
    String(text).split(/(\n|\t)/).map(x => (x === '\n' ? '<w:br/>' : x === '\t' ? '<w:tab/>' : x ? `<w:t xml:space="preserve">${esc(x)}</w:t>` : '')).join('')}</w:r>` : '';
  const rich = (text, o = {}) => String(text || '').split(/(\*\*[^*]+\*\*)/).map(x => (/^\*\*.+\*\*$/s.test(x) ? run(x.slice(2, -2), { ...o, b: true }) : run(x, o))).join('');
  const link = (text, url, o) => {
    if (!text || !url) return run(text, o);
    rels.push(['hyperlink', url]);
    return `<w:hyperlink r:id="rId${rels.length}">${run(text, o)}</w:hyperlink>`;
  };
  const para = (style, runs, o = {}) => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${o.keep ? '<w:keepNext/>' : ''}${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(o.fill)}"/>` : ''}${
    o.tab ? `<w:tabs><w:tab w:val="right" w:pos="${tw(o.tab)}"/></w:tabs>` : ''}${o.before !== undefined ? `<w:spacing w:before="${tw(o.before)}"/>` : ''}${o.align ? `<w:jc w:val="${o.align}"/>` : ''}</w:pPr>${runs}</w:p>`;
  const join = (list, o) => list.filter(Boolean).join(run('  ·  ', o));

  const twoCol = data.kind === 'resume' && tpl.layout !== 'single', dark = tpl.sideBg === 'accent';
  const sideW = Math.round(PW * (tpl.side || 0.32)), bannerOn = !twoCol && tpl.header === 'banner', centred = !twoCol && tpl.header === 'center';

  const section = (sec, col) => {
    if (sec.visible === false) return '';
    const c = col.colors, out = [], muted = { color: c.muted, size: fs * 0.92 };
    const dates = it => (sec.type === 'certifications' ? it.end : [it.start, it.end].filter(Boolean).join(' – '));
    const items = sec.items.filter(it => it.title || it.org || it.text || it.bullets?.some(Boolean));
    if (!items.length) return '';
    out.push(para(col.side ? 'SideHeading' : 'Heading1', run(sec.title, col.side ? { color: c.accent || pal.accentInk } : {}), {}));
    if (sec.type === 'summary') for (const it of items) out.push(para('Normal', rich(it.text, { color: c.text })));
    else if (sec.type === 'skills') {
      const show = sec.display && sec.display !== 'auto' ? sec.display : tpl.skills;
      if (show === 'inline' || show === 'tags') out.push(para('Normal', run(items.map(i => i.title).join(', '), { color: c.text })));
      else for (const it of items) out.push(show === 'bars' && it.level ? para('Normal', run(it.title, { color: c.text }) + run(`\t${dots(it.level)}`, { color: c.barFg || pal.accent, size: fs * 0.8 }), { tab: col.w }) : para('ListBullet', run(it.title, { color: c.text })));
    } else if (sec.type === 'languages') for (const it of items) out.push(para('Normal', run(it.title, { color: c.text }) + run(it.org ? `${col.side ? ' – ' : '\t'}${it.org}` : '', muted), col.side ? {} : { tab: col.w }));
    else for (const it of items) {
      const d = dates(it), own = { color: c.accent || pal.accentInk }, bullets = (it.bullets || []).filter(Boolean), right = !col.side && tpl.dates !== 'below';
      const where = 'url' in it ? link(it.url, normUrl(it.url), muted) : run(it.location, muted);
      const second = join([run(it.org, own), where, right ? '' : run(d, muted)], muted);
      out.push(para('Heading2', run(it.title, { color: c.text }) + (right && d ? run('\t') + run(d, { ...muted, style: 'Dates' }) : ''), { tab: right ? col.w : 0 }));
      if (second) out.push(para('Normal', second, { keep: bullets.length > 0 }));
      for (const b of bullets) out.push(para('ListBullet', rich(b, { color: c.text })));
    }
    return out.join('');
  };

  // Photo: the same square crop as on the page
  let photo = '';
  if (S.showPhoto && P.photoDataUrl) {
    const url = await processPhoto(P.photoDataUrl, S.photo);
    files['word/media/photo.png'] = new Uint8Array(await (await fetch(url)).arrayBuffer());
    rels.push(['image', 'media/photo.png']);
    const emu = Math.round(fs * 6.6 * 12700);
    photo = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${emu}" cy="${emu}"/><wp:docPr id="1" name="Photo" descr="${esc(P.fullName)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="photo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId${rels.length}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu}" cy="${emu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }
  const contacts = o => [link(P.email, P.email && `mailto:${P.email.trim()}`, o), link(P.phone, P.phone && `tel:${P.phone.replace(/[^\d+]/g, '')}`, o), run(P.location, o), link(P.website, normUrl(P.website), o), link(P.linkedin, normUrl(P.linkedin, 'linkedin'), o)].filter(Boolean);
  const head = { align: centred ? 'center' : '', fill: bannerOn ? pal.accent : '' }, on = bannerOn ? '#ffffff' : '';
  const nameLine = para('Title', run(P.fullName, { color: on || pal.text }), head)
    + (P.title ? para('Subtitle', run(P.title, { color: on || pal.accentInk }), head) : '');
  const photoLine = photo ? para('Normal', photo, twoCol ? {} : head) : '';

  let body;
  if (data.kind === 'coverLetter') {
    const L = data.letter || {}, block = (text, before) => (text ? para('Normal', run(text), { before }) : '');
    body = photoLine + nameLine + para('Contact', join(contacts({ color: on || pal.muted }), { color: on || pal.muted }), head)
      + block(L.date, 24) + block(L.recipient, 14) + (L.subject ? para('Normal', run(L.subject, { b: true }), { before: 18 }) : '') + block(L.greeting, 14)
      + String(L.body || '').split(/\n{2,}/).map(x => (x ? para('Normal', rich(x), { before: 9 }) : '')).join('') + block(L.closing, 16) + block(P.fullName, 28);
  } else if (!twoCol) {
    const col = { w: PW - 2 * margin, colors: pal };
    body = photoLine + nameLine + para('Contact', join(contacts({ color: on || pal.muted }), { color: on || pal.muted }), head) + data.sections.map(s => section(s, col)).join('');
  } else {
    // Two columns: a table with one row, sidebar and main column
    const left = tpl.layout === 'left', pad = 12, c = pal.side, mainW = PW - 2 * margin - sideW;
    const side = { side: true, w: sideW - pad * 2, colors: c }, main = { w: mainW - pad * (left ? 1 : 1), colors: pal };
    const meta = data.meta || {}, muted = { color: c.text, size: fs * 0.92 };
    const sideXml = photoLine + para('SideHeading', run(meta.contact || 'Contact', { color: c.accent || pal.accentInk })) + contacts(muted).map(x => para('Normal', x)).join('') + data.sections.filter(s => s.column === 'side').map(s => section(s, side)).join('');
    const mainXml = nameLine + data.sections.filter(s => s.column !== 'side').map(s => section(s, main)).join('');
    const fill = tpl.sideBg === 'rule' ? '' : dark ? pal.accent : c.bg || mix(pal.accent, '#ffffff', 0.92);
    const cell = (w, xml, shade, l, r) => `<w:tc><w:tcPr><w:tcW w:w="${tw(w)}" w:type="dxa"/>${shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(shade)}"/>` : ''}<w:tcMar><w:top w:w="${shade ? 200 : 0}" w:type="dxa"/><w:left w:w="${tw(l)}" w:type="dxa"/><w:right w:w="${tw(r)}" w:type="dxa"/></w:tcMar></w:tcPr>${xml}</w:tc>`;
    const cells = [cell(sideW, sideXml, fill, pad, pad), cell(mainW, mainXml, '', left ? pad : 0, left ? 0 : pad)];
    if (!left) cells.reverse();
    const widths = left ? [sideW, mainW] : [mainW, sideW];
    body = `<w:tbl><w:tblPr><w:tblW w:w="${tw(PW - 2 * margin)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${tw(w)}"/>`).join('')}</w:tblGrid><w:tr><w:trPr><w:trHeight w:val="${tw(PH - 2 * margin - 8)}" w:hRule="atLeast"/></w:trPr>${cells.join('')}</w:tr></w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>`;
  }

  // Styles
  const H = tpl.heading, caps = ['caps', 'quiet', 'center', 'plain'].includes(H), font = WORD_FONT[S.fontFamily] || 'Arial';
  const hSize = H === 'quiet' ? fs * 0.86 : caps && H !== 'plain' ? fs : fs * 1.14, hColor = H === 'quiet' ? pal.muted : H === 'plain' ? pal.text : pal.accentInk;
  const border = H === 'rule' || H === 'caps' || H === 'center' || H === 'underline' ? `<w:pBdr><w:bottom w:val="single" w:sz="${H === 'underline' ? 12 : 6}" w:space="2" w:color="${hex(H === 'rule' || H === 'center' ? pal.rule : H === 'caps' ? mix(pal.accent, '#ffffff', 0.7) : pal.accent)}"/></w:pBdr>`
    : H === 'bar' ? `<w:pBdr><w:left w:val="single" w:sz="24" w:space="6" w:color="${hex(pal.accent)}"/></w:pBdr>` : '';
  const style = (id, name, ppr, rpr, o = '') => `<w:style w:type="paragraph" w:styleId="${id}"${id === 'Normal' ? ' w:default="1"' : ''}><w:name w:val="${name}"/>${id === 'Normal' ? '' : '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>'}${o}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  const sz = v => `<w:sz w:val="${Math.round(v * 2)}"/>`, space = (b, a) => `<w:spacing w:before="${tw(b)}" w:after="${tw(a)}"/>`;
  const lang = { en: S.pageSize === 'Letter' ? 'en-US' : 'en-GB', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', cs: 'cs-CZ', pl: 'pl-PL' }[data.meta?.lang] || 'en-GB';
  files['word/styles.xml'] = `${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}"/>${sz(fs)}<w:lang w:val="${lang}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="${line}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>${
    style('Normal', 'Normal', '', `<w:color w:val="${hex(pal.text)}"/>`)}${
    style('Title', 'Title', `<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>`, `<w:b/>${tpl.nameCaps ? '<w:caps/>' : ''}${tpl.nameTracking ? `<w:spacing w:val="${tw(fs * tpl.nameScale * tpl.nameTracking * 0.5)}"/>` : ''}${sz(fs * (tpl.nameScale || 2.3))}`)}${
    style('Subtitle', 'Subtitle', space(1, 0), sz(fs * 1.2))}${
    style('Contact', 'Contact', space(4, 2), sz(fs * 0.92))}${
    style('Heading1', 'heading 1', `<w:keepNext/>${border}${H === 'fill' ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(mix(pal.accent, '#ffffff', 0.88))}"/>` : ''}${space(13 * sp, 4 * sp)}${H === 'center' ? '<w:jc w:val="center"/>' : ''}<w:outlineLvl w:val="0"/>`, `<w:b/>${caps ? '<w:caps/>' : ''}<w:color w:val="${hex(hColor)}"/>${caps ? `<w:spacing w:val="${tw(hSize * 0.09)}"/>` : ''}${sz(hSize)}`)}${
    style('SideHeading', 'Side heading', `<w:keepNext/>${space(13 * sp, 3 * sp)}<w:outlineLvl w:val="0"/>`, `<w:b/><w:caps/><w:spacing w:val="${tw(fs * 0.09)}"/>${sz(fs)}`)}${
    style('Heading2', 'heading 2', `<w:keepNext/>${space(6 * sp, 0)}<w:outlineLvl w:val="1"/>`, '<w:b/>')}${
    style('ListBullet', 'List Bullet', `<w:numPr><w:numId w:val="1"/></w:numPr>${space(1.5 * sp, 0)}`, '')}<w:style w:type="character" w:styleId="Dates"><w:name w:val="Dates"/><w:rPr><w:b w:val="0"/></w:rPr></w:style></w:styles>`;
  files['word/numbering.xml'] = `${HEAD}<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${tw(fs * 1.1)}" w:hanging="${tw(fs * 1.1)}"/></w:pPr><w:rPr><w:color w:val="${hex(pal.accentInk)}"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  files['word/settings.xml'] = `${HEAD}<w:settings ${NS}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;
  files['word/document.xml'] = `${HEAD}<w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="${tw(PW)}" w:h="${tw(PH)}"/><w:pgMar w:top="${tw(margin)}" w:right="${tw(margin)}" w:bottom="${tw(margin)}" w:left="${tw(margin)}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', R = 'http://schemas.openxmlformats.org/package/2006/relationships';
  files['word/_rels/document.xml.rels'] = `${HEAD}<Relationships xmlns="${R}">${rels.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${T}/${type}" Target="${esc(target)}"${type === 'hyperlink' ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
  files['docProps/core.xml'] = `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title><dc:creator>${esc(P.fullName)}</dc:creator></cp:coreProperties>`;
  const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  return zip({
    '[Content_Types].xml': `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${type}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${type}.numbering+xml"/><Override PartName="/word/settings.xml" ContentType="${type}.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="${R}"><Relationship Id="rId1" Type="${T}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    ...files,
  });
}

// ─── Reading ──────────────────────────────────────────────────────────────────

const kids = (n, name) => [...(n?.children || [])].filter(c => c.localName === name);
const kid = (n, ...path) => path.reduce((a, name) => kids(a, name)[0], n);
const val = n => n?.getAttribute('w:val');
const isOn = n => !!n && !['0', 'false', 'off'].includes(val(n));

/** The lines of a Word file in reading order: text, size, bold, whether it is a list entry or a heading. Also the photo, if one is near the top. */
export async function linesFromDocx(bytes) {
  const parts = await unzip(bytes);
  const xml = async name => { const f = parts.get(name); return f ? new DOMParser().parseFromString(new TextDecoder().decode(await f()), 'application/xml') : null; };
  const doc = await xml('word/document.xml');
  if (!doc) throw new Error('docx');
  const styles = new Map(), sheet = await xml('word/styles.xml');
  for (const s of kids(sheet?.documentElement, 'style')) styles.set(s.getAttribute('w:styleId'), s);
  const base = +val(kid(sheet?.documentElement, 'docDefaults', 'rPrDefault', 'rPr', 'sz')) || 22;
  const fromStyle = (id, get, depth = 0) => { const s = styles.get(id); if (!s || depth > 9) return undefined; return get(s) ?? fromStyle(val(kid(s, 'basedOn')), get, depth + 1); };

  const out = [];
  let page = 1;
  const readPara = p => {
    const ppr = kid(p, 'pPr'), id = val(kid(ppr, 'pStyle')) || 'Normal';
    const name = (val(kid(styles.get(id), 'name')) || id).toLowerCase();
    const num = kid(ppr, 'numPr') || fromStyle(id, s => kid(s, 'pPr', 'numPr')), bullet = (num && val(kid(num, 'numId')) !== '0') || /^list/.test(name);
    const rows = [{ text: '', bold: 0, size: 0 }], boxes = [];
    const runs = n => {
      for (const c of n.children) {
        if (['hyperlink', 'smartTag', 'ins', 'sdt', 'sdtContent', 'fldSimple'].includes(c.localName)) runs(c);
        else if (c.localName === 'r') {
          const rpr = kid(c, 'rPr'), rs = val(kid(rpr, 'rStyle'));
          const b = kid(rpr, 'b') ?? fromStyle(rs, s => kid(s, 'rPr', 'b')) ?? fromStyle(id, s => kid(s, 'rPr', 'b'));
          const size = (+val(kid(rpr, 'sz')) || +fromStyle(rs, s => val(kid(s, 'rPr', 'sz'))) || +fromStyle(id, s => val(kid(s, 'rPr', 'sz'))) || base) / 2;
          if (isOn(kid(rpr, 'vanish'))) continue;
          for (const x of c.children) {
            let row = rows[rows.length - 1], add = '';
            if (x.localName === 't') add = x.textContent;
            else if (x.localName === 'tab') add = '\t';
            else if (x.localName === 'noBreakHyphen') add = '-';
            else if (x.localName === 'br' || x.localName === 'cr') { if (x.getAttribute('w:type') === 'page') page++; rows.push({ text: '', bold: 0, size: 0 }); }
            else if (x.localName === 'lastRenderedPageBreak') page++;
            else for (const box of x.getElementsByTagName('w:txbxContent')) if (!box.closest('Fallback')) boxes.push(box);
            row.text += add;
            if (isOn(b)) row.bold += add.trim().length;
            if (add.trim()) row.size = Math.max(row.size, size);
          }
        }
      }
    };
    runs(p);
    rows.forEach((r, i) => {
      // A tab keeps title and date apart, like the wide gap in a PDF
      const text = r.text.replace(/\u00a0/g, ' ').replace(/\s*\t\s*/g, ' | ').replace(/ +/g, ' ').replace(/^[ |]+|[ |]+$/g, '').trim();
      if (text) out.push({ text: bullet && i === 0 && !/^[•·▪●]/.test(text) ? `• ${text}` : text, size: r.size, bold: r.bold > text.length / 3, page, x: 0, name: name === 'title', heading: /^(heading 1|side heading|überschrift 1)$/.test(name) });
    });
    boxes.forEach(walk);
  };
  function walk(n) {
    for (const c of n.children) {
      if (c.localName === 'p') readPara(c);
      else if (['tbl', 'tr', 'tc', 'sdt', 'sdtContent', 'body', 'ins', 'hdr'].includes(c.localName)) walk(c);
    }
  }
  // Name and contact details often stand in the page header
  for (const name of [...parts.keys()].filter(k => /^word\/header\d*\.xml$/.test(k)).sort()) walk((await xml(name)).documentElement);
  const seen = new Set(), headers = out.splice(0).filter(l => !seen.has(l.text) && seen.add(l.text));
  walk(kid(doc.documentElement, 'body'));
  return [...headers, ...out];
}

