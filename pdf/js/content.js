// content.js
// Reads and rewrites a page's content stream so that edits are real, not painted over:
// original text lines that the user edited are taken out of the page, and original
// images can be moved, resized or deleted without re-encoding them.
//
// Only the page's own content stream is touched. Text or images inside form XObjects
// are not listed, and edits there fall back to covering.

import { pdfLib } from './lib.js';

// ─── Bytes <-> latin1 string (keeps every byte as is) ─────────────────────────

function toStr(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return s;
}
function toBytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

// ─── Tokenizer ────────────────────────────────────────────────────────────────

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set('()<>[]{}/%'.split('').map(c => c.charCodeAt(0)));

/** Split content into operations: { op, args, start, end } with source offsets. */
export function parseOps(s) {
  const ops = [];
  let i = 0;
  const n = s.length;
  let args = [], argStart = -1;
  const stack = [];   // open arrays / dicts

  const push = (v, at) => {
    if (stack.length) stack[stack.length - 1].push(v);
    else { if (argStart < 0) argStart = at; args.push(v); }
  };

  while (i < n) {
    const c = s.charCodeAt(i);
    if (WS.has(c)) { i++; continue; }
    if (c === 37) { // % comment
      while (i < n && s.charCodeAt(i) !== 10 && s.charCodeAt(i) !== 13) i++;
      continue;
    }
    const at = i;
    if (c === 40) { // ( string )
      let depth = 1; i++;
      while (i < n && depth) {
        const d = s.charCodeAt(i);
        if (d === 92) i += 2;
        else { if (d === 40) depth++; else if (d === 41) depth--; i++; }
      }
      push({ str: true }, at); continue;
    }
    if (c === 60) { // < hex > or <<
      if (s.charCodeAt(i + 1) === 60) { i += 2; const d = []; stack.push(d); if (!(stack.length > 1) && argStart < 0) argStart = at; continue; }
      const j = s.indexOf('>', i); i = j < 0 ? n : j + 1;
      push({ str: true }, at); continue;
    }
    if (c === 62 && s.charCodeAt(i + 1) === 62) { i += 2; const d = stack.pop(); push(d || [], at); continue; }
    if (c === 91) { i++; stack.push([]); if (stack.length === 1 && argStart < 0) argStart = at; continue; }
    if (c === 93) { i++; const a = stack.pop(); push(a || [], at); continue; }
    if (c === 47) { // /Name
      i++;
      while (i < n && !WS.has(s.charCodeAt(i)) && !DELIM.has(s.charCodeAt(i))) i++;
      push({ name: s.slice(at + 1, i) }, at); continue;
    }
    // number or operator
    while (i < n && !WS.has(s.charCodeAt(i)) && !DELIM.has(s.charCodeAt(i))) i++;
    if (i === at) { i++; continue; } // stray delimiter
    const word = s.slice(at, i);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) { push(Number(word), at); continue; }
    if (word === 'true' || word === 'false' || word === 'null') { push(word, at); continue; }
    if (stack.length) { push(word, at); continue; }
    if (word === 'ID') {
      // Inline image data runs until whitespace + EI + whitespace
      let j = i + 1;
      for (;;) {
        j = s.indexOf('EI', j);
        if (j < 0) { j = n; break; }
        const before = s.charCodeAt(j - 1), after = s.charCodeAt(j + 2);
        if (WS.has(before) && (j + 2 >= n || WS.has(after) || DELIM.has(after))) break;
        j += 2;
      }
      i = Math.min(n, j + 2);
      ops.push({ op: 'BI…EI', args: [], start: argStart < 0 ? at : argStart, end: i });
      args = []; argStart = -1;
      continue;
    }
    if (word === 'BI') { argStart = at; continue; }
    ops.push({ op: word, args, start: argStart < 0 ? at : argStart, end: i });
    args = []; argStart = -1;
  }
  return ops;
}

// ─── Walking the page with a graphics state ───────────────────────────────────

const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const apply = (m, x, y) => ({ x: x * m[0] + y * m[2] + m[4], y: x * m[1] + y * m[3] + m[5] });
const ID = [1, 0, 0, 1, 0, 0];

/** Text-showing operations (with the point where each starts) and image draws, in PDF user space. */
export function analyse(s, xobjectKind) {
  const ops = parseOps(s);
  const texts = [], images = [];
  let ctm = ID, stack = [], tm = ID, tlm = ID, TL = 0;
  const imgCount = new Map();
  const nextLine = (tx, ty) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm; };
  ops.forEach((o, k) => {
    const a = o.args;
    switch (o.op) {
      case 'q': stack.push(ctm); break;
      case 'Q': ctm = stack.pop() || ID; break;
      case 'cm': if (a.length === 6) ctm = mul(a, ctm); break;
      case 'BT': tm = tlm = ID; break;
      case 'Tm': if (a.length === 6) tm = tlm = a.slice(); break;
      case 'Td': nextLine(a[0] || 0, a[1] || 0); break;
      case 'TD': TL = -(a[1] || 0); nextLine(a[0] || 0, a[1] || 0); break;
      case 'TL': TL = a[0] || 0; break;
      case 'T*': nextLine(0, -TL); break;
      case "'": case '"': nextLine(0, -TL); // falls through
      case 'Tj': case 'TJ': {
        const p = apply(mul(tm, ctm), 0, 0);
        texts.push({ k, x: p.x, y: p.y });
        break;
      }
      case 'Do': {
        const name = a[0]?.name;
        if (!name || xobjectKind(name) !== 'Image') break;
        const n = imgCount.get(name) || 0;
        imgCount.set(name, n + 1);
        const pts = [apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 0, 1), apply(ctm, 1, 1)];
        const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
        images.push({ k, name, n, ctm, rect: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } });
        break;
      }
    }
  });
  return { ops, texts, images };
}

// ─── pdf-lib page helpers ─────────────────────────────────────────────────────

async function readContent(page) {
  const lib = await pdfLib();
  const { PDFArray, PDFRawStream, decodePDFRawStream } = lib;
  const ctx = page.doc.context;
  let contents = page.node.get(lib.PDFName.of('Contents'));
  if (!contents) return '';
  contents = ctx.lookup(contents);
  const streams = contents instanceof PDFArray ? contents.asArray().map(r => ctx.lookup(r)) : [contents];
  const parts = [];
  for (const st of streams) {
    if (!st) continue;
    let bytes;
    if (st instanceof PDFRawStream) bytes = decodePDFRawStream(st).decode();
    else if (st.getUnencodedContents) bytes = st.getUnencodedContents();
    else if (st.getContents) bytes = st.getContents();
    if (bytes) parts.push(toStr(bytes));
  }
  return parts.join('\n');
}

async function kindOf(page) {
  const lib = await pdfLib();
  const { PDFName, PDFDict } = lib;
  const ctx = page.doc.context;
  const res = page.node.Resources();
  const xo = res && ctx.lookup(res.get(PDFName.of('XObject')));
  return name => {
    if (!(xo instanceof PDFDict)) return null;
    const obj = ctx.lookup(xo.get(PDFName.of(name)));
    const sub = obj?.dict?.get(PDFName.of('Subtype'));
    return sub ? sub.asString().slice(1) : null;
  };
}

/** Same mapping as ops.frame(), the other way round: PDF point -> page fraction. */
export function fromPdf(page, x, y) {
  const box = page.getCropBox();
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const fx = (x - box.x) / box.width, fy = (y - box.y) / box.height;
  switch (rot) {
    case 90: return { u: fy, v: fx };
    case 180: return { u: 1 - fx, v: fy };
    case 270: return { u: 1 - fy, v: 1 - fx };
    default: return { u: fx, v: 1 - fy };
  }
}

function fracRect(page, r) {
  const a = fromPdf(page, r.x0, r.y0), b = fromPdf(page, r.x1, r.y1);
  return { x: Math.min(a.u, b.u), y: Math.min(a.v, b.v), w: Math.abs(a.u - b.u), h: Math.abs(a.v - b.v) };
}

// ─── Listing images for the editor ────────────────────────────────────────────

const docCache = new WeakMap();

async function libDoc(src) {
  if (!docCache.has(src)) {
    docCache.set(src, (async () => {
      const { PDFDocument } = await pdfLib();
      return PDFDocument.load(src.bytes, { ignoreEncryption: true, updateMetadata: false });
    })());
  }
  return docCache.get(src);
}

const imageCache = new Map();

/** Images drawn by a source page, as page fractions. Full-page backgrounds (scans) are left out. */
export async function pageImages(src, index) {
  const key = `${src.id}:${index}`;
  if (!imageCache.has(key)) {
    imageCache.set(key, (async () => {
      try {
        const doc = await libDoc(src);
        const page = doc.getPage(index);
        const { images } = analyse(await readContent(page), await kindOf(page));
        return images.map(im => ({ name: im.name, n: im.n, frac: fracRect(page, im.rect) }))
          .filter(im => im.frac.w > 0.004 && im.frac.h > 0.004 && im.frac.w * im.frac.h < 0.85);
      } catch (err) {
        console.warn('pageImages', err);
        return [];
      }
    })());
  }
  return imageCache.get(key);
}

// ─── Rewriting a page on export ───────────────────────────────────────────────

/**
 * Remove original content from a placed pdf-lib page.
 * textRects: page-fraction rectangles; text runs that start inside them are removed.
 * images: [{ name, n }] image draws to remove.
 * Returns { text: [bool per rect], images: Map key -> ctm } so callers know what worked.
 */
export async function removeContent(page, textRects, images, toPdf) {
  const lib = await pdfLib();
  const s = await readContent(page);
  const { ops, texts, images: found } = analyse(s, await kindOf(page));
  const drop = new Set();
  const pdfRects = textRects.map(r => {
    const a = toPdf(r.x, r.y), b = toPdf(r.x + r.w, r.y + r.h);
    return { x0: Math.min(a.x, b.x) - 0.5, y0: Math.min(a.y, b.y) - 0.5, x1: Math.max(a.x, b.x) + 0.5, y1: Math.max(a.y, b.y) + 0.5 };
  });
  const textHit = pdfRects.map(() => false);
  for (const tx of texts) {
    pdfRects.forEach((r, i) => {
      if (tx.x >= r.x0 && tx.x <= r.x1 && tx.y >= r.y0 && tx.y <= r.y1) { drop.add(tx.k); textHit[i] = true; }
    });
  }
  const imageHit = new Map();
  for (const want of images) {
    const im = found.find(f => f.name === want.name && f.n === want.n);
    if (im) { drop.add(im.k); imageHit.set(`${want.name}#${want.n}`, im); }
  }
  if (!drop.size) return { text: textHit, images: imageHit };

  let out = '', pos = 0;
  ops.forEach((o, k) => {
    if (!drop.has(k)) return;
    out += s.slice(pos, o.start);
    pos = o.end;
  });
  out += s.slice(pos);
  const stream = page.doc.context.flateStream(toBytes(out));
  page.node.set(lib.PDFName.of('Contents'), page.doc.context.register(stream));
  return { text: textHit, images: imageHit };
}

/** Draw an original image XObject again, mapped from its old bounding box to a new one (PDF space). */
export async function redrawImage(page, im, newRect) {
  const lib = await pdfLib();
  const { pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = lib;
  const r = im.rect;
  const sx = (newRect.x1 - newRect.x0) / ((r.x1 - r.x0) || 1);
  const sy = (newRect.y1 - newRect.y0) / ((r.y1 - r.y0) || 1);
  // user -> user: x' = nx0 + (x - ox0) * sx
  const T = [sx, 0, 0, sy, newRect.x0 - r.x0 * sx, newRect.y0 - r.y0 * sy];
  const m = mul(im.ctm, T);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m), drawObject(im.name), popGraphicsState());
}
