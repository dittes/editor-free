// extra.js
// Additional whole-document operations: PDF to PowerPoint, repair, web optimisation,
// image extraction, greyscale, several pages per sheet, page resizing, document
// comparison and helpers for scanning with the camera.

import { pdfLib, fflate, openPdfjs, runQpdf } from './lib.js';
import { loadDoc, renderPages, decodeImageStream, yieldToUi } from './ops.js';

const enc = new TextEncoder();
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const PAGE_SIZES = {
  a3: [841.89, 1190.55], a4: [595.28, 841.89], a5: [419.53, 595.28], letter: [612, 792], legal: [612, 1008],
};

// ─── PDF to PowerPoint ────────────────────────────────────────────────────────

/** Every page becomes one slide showing the page as a sharp image. */
export async function pdfToPptx(bytes, { dpi = 160, onProgress } = {}) {
  const { zipSync } = await fflate();
  const imgs = await renderPages(bytes, { dpi, mime: 'image/jpeg', quality: 0.88, onPage: f => onProgress?.(f * 0.95) });
  const EMU = 12700;
  const first = imgs[0];
  const cx = Math.round(first.widthPt * EMU), cy = Math.round(first.heightPt * EMU);
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const files = {};
  const put = (path, text) => { files[path] = enc.encode(text); };

  put('[Content_Types].xml', `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${imgs.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')}</Types>`);
  put('_rels/.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/></Relationships>`);
  put('ppt/presentation.xml', `${head}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${imgs.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${cx}" cy="${cy}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
  put('ppt/_rels/presentation.xml.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="${REL}/theme" Target="theme/theme1.xml"/>${imgs.map((_, i) => `<Relationship Id="rId${i + 3}" Type="${REL}/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>`);
  const spTree = inner => `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${inner}</p:spTree></p:cSld>`;
  put('ppt/slideMasters/slideMaster1.xml', `${head}<p:sldMaster ${NS}>${spTree('')}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`);
  put('ppt/slideMasters/_rels/slideMaster1.xml.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${REL}/theme" Target="../theme/theme1.xml"/></Relationships>`);
  put('ppt/slideLayouts/slideLayout1.xml', `${head}<p:sldLayout ${NS} type="blank" preserve="1">${spTree('')}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
  put('ppt/slideLayouts/_rels/slideLayout1.xml.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`);
  const clr = (n, v) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`;
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>';
  put('ppt/theme/theme1.xml', `${head}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>${clr('dk2', '44546A')}${clr('lt2', 'E7E6E6')}${clr('accent1', '4472C4')}${clr('accent2', 'ED7D31')}${clr('accent3', 'A5A5A5')}${clr('accent4', 'FFC000')}${clr('accent5', '5B9BD5')}${clr('accent6', '70AD47')}${clr('hlink', '0563C1')}${clr('folHlink', '954F72')}</a:clrScheme><a:fontScheme name="Office"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst>${fill}${fill}${fill}</a:fillStyleLst><a:lnStyleLst>${line}${line}${line}</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>${fill}${fill}${fill}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`);

  imgs.forEach((im, i) => {
    // Fit each page into the slide, centred
    const s = Math.min(cx / (im.widthPt * EMU), cy / (im.heightPt * EMU));
    const w = Math.round(im.widthPt * EMU * s), h = Math.round(im.heightPt * EMU * s);
    const x = Math.round((cx - w) / 2), y = Math.round((cy - h) / 2);
    const pic = `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ${i + 1}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
    put(`ppt/slides/slide${i + 1}.xml`, `${head}<p:sld ${NS}>${spTree(pic)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);
    put(`ppt/slides/_rels/slide${i + 1}.xml.rels`, `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${REL}/image" Target="../media/image${i + 1}.jpeg"/></Relationships>`);
    files[`ppt/media/image${i + 1}.jpeg`] = [im.bytes, { level: 0 }];
  });
  onProgress?.(1);
  return zipSync(files);
}

// ─── Repair and web optimisation (qpdf) ───────────────────────────────────────

/** Rebuild the file structure. qpdf recovers broken cross-reference tables and streams. */
export async function repair(bytes) {
  try {
    return await runQpdf(bytes, (input, output) => ['--object-streams=preserve', input, output]);
  } catch (err) {
    // qpdf exits with warnings on badly damaged files but still writes a result
    if (err?.output?.length) return err.output;
    const { PDFDocument } = await pdfLib();
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false });
    return doc.save();
  }
}

/** Linearise ("fast web view"): the first page can be shown before the whole file has downloaded. */
export function linearize(bytes) {
  return runQpdf(bytes, (input, output) => ['--linearize', '--object-streams=generate', input, output]);
}

// ─── Extract images ───────────────────────────────────────────────────────────

/** Every image stored in the PDF, in its original quality where possible. */
export async function extractImages(bytes, onProgress) {
  const lib = await pdfLib();
  const zlib = await fflate();
  const { PDFName, PDFRawStream } = lib;
  const doc = await loadDoc(bytes);
  const ctx = doc.context;
  const out = [];
  const objects = ctx.enumerateIndirectObjects();
  let n = 0;
  for (const [, obj] of objects) {
    n++;
    if (n % 25 === 0) { onProgress?.(n / objects.length); await yieldToUi(); }
    if (!(obj instanceof PDFRawStream)) continue;
    const sub = ctx.lookup(obj.dict.get(PDFName.of('Subtype')));
    if (!(sub instanceof PDFName) || sub.decodeText() !== 'Image') continue;
    const w = ctx.lookup(obj.dict.get(PDFName.of('Width')))?.asNumber?.() || 0;
    const h = ctx.lookup(obj.dict.get(PDFName.of('Height')))?.asNumber?.() || 0;
    if (w < 16 || h < 16) continue; // icons, masks and spacers
    let filter = ctx.lookup(obj.dict.get(PDFName.of('Filter')));
    if (filter?.asArray) filter = filter.size() === 1 ? ctx.lookup(filter.get(0)) : null;
    const fname = filter?.decodeText?.();
    if (fname === 'DCTDecode') { out.push({ bytes: obj.getContents(), ext: 'jpg', w, h }); continue; }
    if (fname === 'JPXDecode') { out.push({ bytes: obj.getContents(), ext: 'jp2', w, h }); continue; }
    try {
      let img = await decodeImageStream(obj, lib, ctx, zlib).catch(() => null);
      if (!img) img = rawPixels(obj, lib, ctx, w, h);
      if (!img) continue;
      const c = new OffscreenCanvas(img.width, img.height);
      if (img instanceof ImageData) c.getContext('2d').putImageData(img, 0, 0); else c.getContext('2d').drawImage(img, 0, 0);
      const blob = await c.convertToBlob({ type: 'image/png' });
      out.push({ bytes: new Uint8Array(await blob.arrayBuffer()), ext: 'png', w, h });
    } catch { /* unsupported encoding */ }
  }
  onProgress?.(1);
  return out;
}

/** Fallback for filter chains (e.g. ASCII85 + Flate): let pdf-lib decode, then read plain RGB or grey pixels. */
function rawPixels(obj, lib, ctx, w, h) {
  const { PDFName, decodePDFRawStream } = lib;
  const cs = ctx.lookup(obj.dict.get(PDFName.of('ColorSpace')));
  const bpc = ctx.lookup(obj.dict.get(PDFName.of('BitsPerComponent')))?.asNumber?.();
  const name = cs?.decodeText?.();
  const comps = name === 'DeviceRGB' ? 3 : name === 'DeviceGray' ? 1 : 0;
  if (!comps || bpc !== 8) return null;
  let data;
  try { data = decodePDFRawStream(obj).decode(); } catch { return null; }
  if (data.length < w * h * comps) return null;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    if (comps === 1) rgba[p] = rgba[p + 1] = rgba[p + 2] = data[i];
    else { rgba[p] = data[i * 3]; rgba[p + 1] = data[i * 3 + 1]; rgba[p + 2] = data[i * 3 + 2]; }
    rgba[p + 3] = 255;
  }
  return new ImageData(rgba, w, h);
}

// ─── Greyscale ────────────────────────────────────────────────────────────────

/** Pages become greyscale images (for printing or to make colour content uniform). */
export async function grayscale(bytes, { dpi = 150, onProgress } = {}) {
  const { PDFDocument } = await pdfLib();
  const pdf = await openPdfjs(bytes);
  const out = await PDFDocument.create();
  for (let i = 0; i < pdf.numPages; i++) {
    const page = await pdf.getPage(i + 1);
    const vp = page.getViewport({ scale: dpi / 72 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: c, viewport: vp }).promise;
    const data = c.getImageData(0, 0, canvas.width, canvas.height);
    const d = data.data;
    for (let p = 0; p < d.length; p += 4) d[p] = d[p + 1] = d[p + 2] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    c.putImageData(data, 0, 0);
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.85));
    const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const w = vp.width * 72 / dpi, h = vp.height * 72 / dpi;
    out.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
    canvas.width = canvas.height = 0;
    page.cleanup();
    onProgress?.((i + 1) / pdf.numPages);
    await yieldToUi();
  }
  await pdf.destroy();
  return out.save();
}

// ─── Several pages per sheet ──────────────────────────────────────────────────

const GRIDS = { 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3], 16: [4, 4] };

export async function nUp(bytes, { perSheet = 2, size = 'a4', margin = 18, gap = 10, border = false } = {}) {
  const { PDFDocument, degrees, rgb } = await pdfLib();
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const pages = src.getPages();
  const embedded = await out.embedPages(pages);
  let [cols, rows] = GRIDS[perSheet] || [2, 1];
  // Two or six per sheet look best on a landscape sheet with portrait pages
  let [W, H] = PAGE_SIZES[size] || PAGE_SIZES.a4;
  const firstLandscape = pages[0] && sizeOf(pages[0]).w > sizeOf(pages[0]).h;
  if ((perSheet === 2 || perSheet === 6) !== firstLandscape) [W, H] = [H, W];
  if (W > H && rows > cols) [cols, rows] = [rows, cols];
  if (H > W && cols > rows) [cols, rows] = [rows, cols];
  const cellW = (W - 2 * margin - (cols - 1) * gap) / cols;
  const cellH = (H - 2 * margin - (rows - 1) * gap) / rows;
  for (let i = 0; i < embedded.length; i += perSheet) {
    const sheet = out.addPage([W, H]);
    for (let k = 0; k < perSheet && i + k < embedded.length; k++) {
      const e = embedded[i + k], pg = pages[i + k];
      const { w, h, rot } = sizeOf(pg);
      const s = Math.min(cellW / w, cellH / h);
      const col = k % cols, row = Math.floor(k / cols);
      const cx = margin + col * (cellW + gap) + (cellW - w * s) / 2;
      const cy = H - margin - row * (cellH + gap) - (cellH - h * s) / 2 - h * s;
      // Embedded pages ignore /Rotate, so turn them here
      const opts = { xScale: s, yScale: s, rotate: degrees(-rot) };
      if (rot === 90) Object.assign(opts, { x: cx, y: cy + h * s });
      else if (rot === 180) Object.assign(opts, { x: cx + w * s, y: cy + h * s });
      else if (rot === 270) Object.assign(opts, { x: cx + w * s, y: cy });
      else Object.assign(opts, { x: cx, y: cy });
      sheet.drawPage(e, opts);
      if (border) sheet.drawRectangle({ x: cx, y: cy, width: w * s, height: h * s, borderColor: rgb(0.75, 0.75, 0.75), borderWidth: 0.5 });
    }
  }
  return out.save();
}

function sizeOf(page) {
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const { width, height } = page.getSize();
  return rot === 90 || rot === 270 ? { w: height, h: width, rot } : { w: width, h: height, rot };
}

// ─── Change page size ─────────────────────────────────────────────────────────

/** Scale every page onto a standard paper size, keeping its orientation. Links and form fields move with the page. */
export async function resizePages(bytes, { size = 'a4' } = {}) {
  const lib = await pdfLib();
  const { PDFDocument, PDFName, PDFArray, PDFNumber, pushGraphicsState, popGraphicsState, concatTransformationMatrix } = lib;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const [A, B] = PAGE_SIZES[size] || PAGE_SIZES.a4;
  for (const page of doc.getPages()) {
    const box = page.getCropBox();
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    const visW = rot % 180 ? box.height : box.width, visH = rot % 180 ? box.width : box.height;
    // Target in the page's own (unrotated) axes, matching its visible orientation
    let [tw, th] = visW > visH ? [B, A] : [A, B];
    if (rot % 180) [tw, th] = [th, tw];
    const s = Math.min(tw / box.width, th / box.height);
    const dx = (tw - box.width * s) / 2 - box.x * s, dy = (th - box.height * s) / 2 - box.y * s;
    const m = [s, 0, 0, s, dx, dy];
    // Prepend the transform to the page content and close it at the end
    const ctx = doc.context;
    const pre = ctx.register(ctx.contentStream([pushGraphicsState(), concatTransformationMatrix(...m)]));
    const post = ctx.register(ctx.contentStream([popGraphicsState()]));
    const contents = page.node.get(PDFName.of('Contents'));
    const arr = ctx.obj([]);
    arr.push(pre);
    const resolved = contents && ctx.lookup(contents);
    if (resolved instanceof PDFArray) resolved.asArray().forEach(r => arr.push(r)); else if (contents) arr.push(contents);
    arr.push(post);
    page.node.set(PDFName.of('Contents'), arr);
    // Move links and fields along with the content
    const annots = page.node.Annots();
    if (annots) {
      for (const ref of annots.asArray()) {
        const a = ctx.lookup(ref);
        const rect = a?.get?.(PDFName.of('Rect'));
        if (!rect) continue;
        const r = ctx.lookup(rect).asArray().map(n => n.asNumber());
        a.set(PDFName.of('Rect'), ctx.obj([r[0] * s + dx, r[1] * s + dy, r[2] * s + dx, r[3] * s + dy].map(v => PDFNumber.of(v))));
      }
    }
    page.setMediaBox(0, 0, tw, th);
    page.setCropBox(0, 0, tw, th);
    for (const key of ['BleedBox', 'TrimBox', 'ArtBox']) page.node.delete(PDFName.of(key));
  }
  return doc.save();
}

// ─── Compare two documents ────────────────────────────────────────────────────

/** Words of a document with their page and position (in page fractions). */
export async function documentWords(bytes, onProgress) {
  const pdf = await openPdfjs(bytes);
  const lib = await import('./lib.js').then(m => m.pdfjs());
  const words = [];
  for (let i = 0; i < pdf.numPages; i++) {
    const page = await pdf.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const tx = lib.Util.transform(vp.transform, it.transform);
      const size = Math.hypot(tx[2], tx[3]);
      const total = Math.abs(it.width) || 1;
      // Split runs into words; spread the run's width over its characters
      const re = /\S+/g;
      let m;
      while ((m = re.exec(it.str))) {
        const x0 = tx[4] + (m.index / it.str.length) * total;
        const w = (m[0].length / it.str.length) * total;
        words.push({ t: m[0], page: i, x: x0 / vp.width, y: (tx[5] - size * 0.85) / vp.height, w: w / vp.width, h: (size * 1.1) / vp.height });
      }
    }
    page.cleanup();
    onProgress?.((i + 1) / pdf.numPages);
  }
  const pages = pdf.numPages;
  await pdf.destroy();
  return { words, pages };
}

/** Myers diff on two word lists. Returns runs: { op: '=', '-', '+', a: [i0, i1), b: [j0, j1) }. */
export function diffWords(A, B) {
  const a = A.map(w => w.t), b = B.map(w => w.t);
  // Trim the common start and end, which is most of a typical revision
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length, eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const runs = [];
  if (s) runs.push({ op: '=', a: [0, s], b: [0, s] });
  const mid = myers(a.slice(s, ea), b.slice(s, eb));
  for (const r of mid) runs.push({ op: r.op, a: [r.a[0] + s, r.a[1] + s], b: [r.b[0] + s, r.b[1] + s] });
  if (ea < a.length) runs.push({ op: '=', a: [ea, a.length], b: [eb, b.length] });
  return runs;
}

function myers(a, b) {
  const N = a.length, M = b.length, MAX = N + M;
  if (!N && !M) return [];
  if (!N) return [{ op: '+', a: [0, 0], b: [0, M] }];
  if (!M) return [{ op: '-', a: [0, N], b: [0, 0] }];
  if (N * M > 4e7) {
    // Too large to diff word by word: report everything as changed
    return [{ op: '-', a: [0, N], b: [0, 0] }, { op: '+', a: [N, N], b: [0, M] }];
  }
  const V = new Int32Array(2 * MAX + 2);
  const trace = [];
  let found = false;
  for (let d = 0; d <= MAX && !found; d++) {
    trace.push(V.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && V[MAX + k - 1] < V[MAX + k + 1])) ? V[MAX + k + 1] : V[MAX + k - 1] + 1;
      let y = x - k;
      while (x < N && y < M && a[x] === b[y]) { x++; y++; }
      V[MAX + k] = x;
      if (x >= N && y >= M) { found = true; break; }
    }
  }
  // Walk back through the trace
  const edits = [];
  let x = N, y = M;
  for (let d = trace.length - 1; d >= 0; d--) {
    const Vd = trace[d];
    const k = x - y;
    const prevK = (k === -d || (k !== d && Vd[MAX + k - 1] < Vd[MAX + k + 1])) ? k + 1 : k - 1;
    const prevX = Vd[MAX + prevK], prevY = prevX - prevK;
    while (x > prevX && y > prevY) { edits.push(['=', x - 1, y - 1]); x--; y--; }
    if (d > 0) { if (x === prevX) edits.push(['+', x, y - 1]); else edits.push(['-', x - 1, y]); }
    x = prevX; y = prevY;
  }
  edits.reverse();
  const runs = [];
  for (const [op, i, j] of edits) {
    const last = runs[runs.length - 1];
    if (last && last.op === op) { if (op !== '+') last.a[1] = i + 1; if (op !== '-') last.b[1] = j + 1; continue; }
    runs.push({ op, a: [op === '+' ? i : i, op === '+' ? i : i + 1], b: [op === '-' ? j : j, op === '-' ? j : j + 1] });
  }
  return runs;
}

// ─── Scanning helpers ─────────────────────────────────────────────────────────

/** Find the sheet of paper in a photo: the bright region that stands out from the background. */
export function detectPaper(canvas) {
  const S = 220;
  const scale = Math.min(1, S / Math.max(canvas.width, canvas.height));
  const w = Math.max(1, Math.round(canvas.width * scale)), h = Math.max(1, Math.round(canvas.height * scale));
  const c = new OffscreenCanvas(w, h);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(canvas, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h);
  const hist = new Array(256).fill(0);
  for (let i = 0; i < w * h; i++) { const v = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; lum[i] = v; hist[v | 0]++; }
  // Otsu threshold
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = w * h - wB; if (!wF) break;
    sumB += i * hist[i];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) { best = between; thr = i; }
  }
  const rowHit = new Array(h).fill(0), colHit = new Array(w).fill(0);
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) if (lum[yy * w + xx] > thr) { rowHit[yy]++; colHit[xx]++; }
  const rows = rowHit.map(v => v > w * 0.35), cols = colHit.map(v => v > h * 0.35);
  const first = a => a.indexOf(true), last = a => a.lastIndexOf(true);
  let x0 = first(cols), x1 = last(cols), y0 = first(rows), y1 = last(rows);
  if (x0 < 0 || y0 < 0 || (x1 - x0) < w * 0.3 || (y1 - y0) < h * 0.3) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h };
}

/** Apply a scan look: 'color' keeps colours but lifts the paper to white, 'gray' and 'bw' for text documents. */
export function enhanceScan(src, crop, mode) {
  const sx = Math.round(crop.x * src.width), sy = Math.round(crop.y * src.height);
  const sw = Math.max(1, Math.round(crop.w * src.width)), sh = Math.max(1, Math.round(crop.h * src.height));
  const scale = Math.min(1, 2400 / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (mode === 'original') return c;
  const img = x.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  // Estimate paper white from the brightest 10 %
  const hist = new Array(256).fill(0);
  for (let p = 0; p < d.length; p += 16) hist[(0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]) | 0]++;
  const total = hist.reduce((a, b) => a + b, 0);
  let acc = 0, white = 255;
  for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > total * 0.1) { white = Math.max(120, i); break; } }
  const k = 255 / white;
  for (let p = 0; p < d.length; p += 4) {
    let r = Math.min(255, d[p] * k), g = Math.min(255, d[p + 1] * k), b = Math.min(255, d[p + 2] * k);
    if (mode === 'gray' || mode === 'bw') {
      let v = 0.299 * r + 0.587 * g + 0.114 * b;
      // Push towards paper white and ink black
      v = mode === 'bw' ? (v > 165 ? 255 : v < 110 ? 0 : (v - 110) * (255 / 55)) : Math.min(255, Math.max(0, (v - 30) * 1.15));
      r = g = b = v;
    }
    d[p] = r; d[p + 1] = g; d[p + 2] = b;
  }
  x.putImageData(img, 0, 0);
  return c;
}
