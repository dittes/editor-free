// ops.js
// Writes the files. The PDF is drawn with pdf-lib from exactly the elements the editor
// shows, as real text with embedded fonts. It is a PDF/A-3b, the archival format that
// ZUGFeRD / Factur-X requires: colour profile, XMP metadata, and the e-invoice as an
// attached XML file.

import { pdfLib, fontkit, fontFile } from './lib.js';
import { fileName, FEATURES } from './fonts.js';
import { SRGB_ICC } from './icc.js';
import { toCii } from './einvoice.js';
import { textOf } from './doc.js';

export const SOURCE_NAME = 'invoice-studio.json';
export const XML_NAME = 'factur-x.xml';

const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const utf8 = s => new TextEncoder().encode(s);
const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * @param data    the document
 * @param result  laid-out pages (layout.js, print mode)
 * @param opts    { zugferd: embed the e-invoice, source: embed the editable data }
 */
export async function buildPdf(data, result, { zugferd = false, source = true } = {}) {
  const L = await pdfLib();
  const { PDFDocument, PDFName, PDFString, PDFHexString, PDFNumber } = L;
  const pdf = await PDFDocument.create(), ctx = pdf.context;
  pdf.registerFontkit(await fontkit());
  const rgb = c => { const n = parseInt(c.slice(1), 16); return L.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };

  const fonts = new Map(), images = new Map();
  const fontFor = e => {
    const key = fileName(e.fam, e.b, e.i);
    if (!fonts.has(key)) fonts.set(key, fontFile(key).then(b => pdf.embedFont(b, { subset: true, features: FEATURES })));
    return fonts.get(key);
  };

  for (const pg of result.pages) {
    const page = pdf.addPage([pg.w, pg.h]), H = pg.h, all = [...pg.bg, ...pg.els];
    for (let k = 0; k < all.length; k++) {
      const e = all[k];
      if (e.t === 'rect') {
        if (e.r) page.drawSvgPath(roundRect(e.w, e.h, e.r), { x: e.x, y: H - e.y, color: rgb(e.fill), borderWidth: 0 });
        else page.drawRectangle({ x: e.x, y: H - e.y - e.h, width: e.w, height: e.h, color: rgb(e.fill), borderWidth: 0 });
      } else if (e.t === 'line') page.drawLine({ start: { x: e.x1, y: H - e.y1 }, end: { x: e.x2, y: H - e.y2 }, thickness: e.width, color: rgb(e.color) });
      else if (e.t === 'path') page.drawSvgPath(e.d, { x: e.x, y: H - e.y, color: rgb(e.fill), borderWidth: 0 });
      else if (e.t === 'image') {
        if (!images.has(e.src)) { const bytes = b64(e.src.split(',')[1]); images.set(e.src, /^data:image\/png/.test(e.src) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes)); }
        page.drawImage(images.get(e.src), { x: e.x, y: H - e.y - e.h, width: e.w, height: e.h });
      } else if (e.t === 'text') {
        // Runs on one line go into one text object, so text can be copied in reading order
        const run = [];
        while (k < all.length && all[k].t === 'text' && Math.abs(all[k].y - e.y) < 0.01) { if (!all[k].ph && all[k].text) run.push(all[k]); k++; }
        k--;
        if (!run.length) continue;
        const ops = [L.pushGraphicsState(), L.beginText()];
        let px = 0, py = 0, tc = 0;
        for (const r of run) {
          const font = await fontFor(r), c = rgb(r.color);
          page.setFont(font);
          ops.push(L.setFontAndSize(page.fontKey, r.size), L.setFillingRgbColor(c.red, c.green, c.blue));
          if (r.tracking !== tc) { tc = r.tracking; ops.push(L.setCharacterSpacing(tc)); }
          ops.push(L.moveText(r.x - px, H - r.y - py), L.showText(font.encodeText(r.text)));
          px = r.x; py = H - r.y;
        }
        ops.push(L.endText(), L.popGraphicsState());
        page.pushOperators(...ops);
      }
    }
  }

  // ─── Metadata: the same in the document information and in XMP ─────
  const now = new Date(); now.setMilliseconds(0);
  const title = `${textOf(data, 'title')} ${data.meta.number}`.trim(), author = data.seller.name.trim() || 'Invoice Studio', producer = 'Invoice Studio (pdf-lib)';
  pdf.setTitle(title, { showInWindowTitleBar: true });
  pdf.setAuthor(author); pdf.setCreator('Invoice Studio'); pdf.setProducer(producer);
  pdf.setLanguage(data.lang); pdf.setCreationDate(now); pdf.setModificationDate(now);
  const iso = now.toISOString().replace('.000Z', '+00:00');
  const xmp = `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:format>application/pdf</dc:format><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(title)}</rdf:li></rdf:Alt></dc:title><dc:creator><rdf:Seq><rdf:li>${xmlEsc(author)}</rdf:li></rdf:Seq></dc:creator></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>${producer}</pdf:Producer></rdf:Description>
<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>Invoice Studio</xmp:CreatorTool><xmp:CreateDate>${iso}</xmp:CreateDate><xmp:ModifyDate>${iso}</xmp:ModifyDate></rdf:Description>
${zugferd ? FX_XMP : ''}</rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
  pdf.catalog.set(PDFName.of('Metadata'), ctx.register(ctx.stream(utf8(xmp), { Type: 'Metadata', Subtype: 'XML' })));
  const icc = ctx.register(ctx.flateStream(b64(SRGB_ICC), { N: 3 }));
  pdf.catalog.set(PDFName.of('OutputIntents'), ctx.obj([ctx.obj({ Type: 'OutputIntent', S: 'GTS_PDFA1', OutputConditionIdentifier: PDFString.of('sRGB'), Info: PDFString.of('sRGB'), DestOutputProfile: icc })]));

  // ─── Attachments ───────────────────────────────────────────────────
  const files = [];
  if (zugferd) files.push([XML_NAME, utf8(toCii(data, 'en16931')), 'text/xml', 'Alternative', 'Factur-X/ZUGFeRD invoice']);
  if (source) files.push([SOURCE_NAME, utf8(JSON.stringify(data)), 'application/json', 'Source', 'Invoice Studio source (lets you edit this PDF again)']);
  if (files.length) {
    const specs = files.map(([name, bytes, mime, rel, desc]) => {
      const stream = ctx.flateStream(bytes, { Type: 'EmbeddedFile', Subtype: mime, Params: ctx.obj({ Size: PDFNumber.of(bytes.length), ModDate: PDFString.fromDate(now) }) });
      const file = ctx.register(stream);
      return ctx.register(ctx.obj({ Type: 'Filespec', F: PDFString.of(name), UF: PDFHexString.fromText(name), Desc: PDFString.of(desc), AFRelationship: rel, EF: ctx.obj({ F: file, UF: file }) }));
    });
    pdf.catalog.set(PDFName.of('Names'), ctx.obj({ EmbeddedFiles: ctx.obj({ Names: ctx.obj(files.flatMap(([name], i) => [PDFString.of(name), specs[i]])) }) }));
    pdf.catalog.set(PDFName.of('AF'), ctx.obj(specs));
    if (zugferd) pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseAttachments'));
  }
  const id = PDFHexString.of([...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''));
  ctx.trailerInfo.ID = ctx.obj([id, id]);
  return pdf.save({ useObjectStreams: false });
}

function roundRect(w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  const k = r * 0.5523;
  return `M ${r} 0 L ${w - r} 0 C ${w - r + k} 0 ${w} ${r - k} ${w} ${r} L ${w} ${h - r} C ${w} ${h - r + k} ${w - r + k} ${h} ${w - r} ${h} L ${r} ${h} C ${r - k} ${h} 0 ${h - r + k} 0 ${h - r} L 0 ${r} C 0 ${r - k} ${r - k} 0 ${r} 0 Z`;
}

// Names the attached invoice and describes these properties, as PDF/A asks for
const prop = (name, desc) => `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${name}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${desc}</pdfaProperty:description></rdf:li>`;
const FX = 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#';
const FX_XMP = `<rdf:Description rdf:about="" xmlns:fx="${FX}"><fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>${XML_NAME}</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"><pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource"><pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema><pdfaSchema:namespaceURI>${FX}</pdfaSchema:namespaceURI><pdfaSchema:prefix>fx</pdfaSchema:prefix><pdfaSchema:property><rdf:Seq>${prop('DocumentFileName', 'Name of the embedded XML invoice file')}${prop('DocumentType', 'INVOICE')}${prop('Version', 'The actual version of the Factur-X XML schema')}${prop('ConformanceLevel', 'The conformance level of the embedded Factur-X data')}</rdf:Seq></pdfaSchema:property></rdf:li></rdf:Bag></pdfaExtension:schemas></rdf:Description>
`;

/** Shrinks a picked logo and keeps transparency; SVG becomes a sharp bitmap. */
export async function readLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('image')); img.src = url; });
    let w = img.naturalWidth || 600, h = img.naturalHeight || 300;
    const vector = file.type === 'image/svg+xml', k = vector ? 1000 / Math.max(w, h) : Math.min(1, 1000 / Math.max(w, h));
    w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    const png = c.toDataURL('image/png');
    if (png.length < 400000) return png;
    // Photos become JPEG; a logo with transparency stays PNG
    const px = c.getContext('2d').getImageData(0, 0, w, h).data;
    for (let i = 3; i < px.length; i += 4) if (px[i] < 250) return png;
    return c.toDataURL('image/jpeg', 0.9);
  } finally { URL.revokeObjectURL(url); }
}
