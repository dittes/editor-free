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
      push({ str: true, a: at, b: i }, at); continue;
    }
    if (c === 60) { // < hex > or <<
      if (s.charCodeAt(i + 1) === 60) { i += 2; const d = []; stack.push(d); if (!(stack.length > 1) && argStart < 0) argStart = at; continue; }
      const j = s.indexOf('>', i); i = j < 0 ? n : j + 1;
      push({ str: true, a: at, b: i }, at); continue;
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

/** The bytes of a string token, as a latin1 string. */
function stringBytes(s, tok) {
  const raw = s.slice(tok.a, tok.b);
  if (raw[0] === '<') {
    const hex = raw.replace(/[^0-9a-fA-F]/g, '');
    let out = '';
    for (let i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2).padEnd(2, '0'), 16));
    return out;
  }
  const ESC = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
  return raw.slice(1, raw.endsWith(')') ? -1 : undefined)
    .replace(/\\(\r\n|[0-7]{1,3}|[\s\S])|\r\n?/g, (m, e) => (e === undefined ? '\n' : /^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8) & 255) : /^[\r\n]/.test(e) ? '' : ESC[e] ?? e));
}

const hex2 = v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
const rgbHex = (r, g, b) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
/** Colour operands as #rrggbb, or null when only the finished page can tell (CMYK, spot colours, patterns). */
function toHex(a) {
  if (a.some(v => typeof v !== 'number')) return null;
  if (a.length === 1) return rgbHex(a[0], a[0], a[0]);
  if (a.length === 3) return rgbHex(...a);
  return a.length === 4 && !a[0] && !a[1] && !a[2] && a[3] === 1 ? '#000000' : null;
}

/**
 * Text-showing operations and image draws, in PDF user space. Each text has the point where it
 * starts and its colour. When fonts (resource name -> { sure, bytes, widths, dw }) are given it
 * also has its glyphs, so the position stays exact and single letters can be taken out.
 */
export function analyse(s, xobjectKind, fonts = null, plainSpace = () => false) {
  const ops = parseOps(s);
  const texts = [], images = [];
  let g = { ctm: ID, font: null, size: 0, tc: 0, tw: 0, th: 1, rise: 0, mode: 0, fill: '#000000', plain: true }, TL = 0, tm = ID, tlm = ID;
  const stack = [];
  const imgCount = new Map();
  const nextLine = (tx, ty) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm; };
  ops.forEach((o, k) => {
    const a = o.args;
    switch (o.op) {
      case 'q': stack.push({ ...g }); break;
      case 'Q': g = stack.pop() || { ...g, ctm: ID }; break;
      case 'cm': if (a.length === 6) g.ctm = mul(a, g.ctm); break;
      case 'g': case 'rg': case 'k': g.fill = toHex(a); g.plain = true; break;
      case 'cs': g.plain = plainSpace(a[0]?.name); g.fill = g.plain ? '#000000' : null; break;
      case 'sc': case 'scn': g.fill = g.plain ? toHex(a) : null; break;
      case 'Tf': g.font = a[0]?.name ?? null; g.size = a[1] || 0; break;
      case 'Tc': g.tc = a[0] || 0; break;
      case 'Tw': g.tw = a[0] || 0; break;
      case 'Tz': g.th = (a[0] ?? 100) / 100; break;
      case 'Ts': g.rise = a[0] || 0; break;
      case 'Tr': g.mode = a[0] || 0; break;
      case 'BT': tm = tlm = ID; break;
      case 'Tm': if (a.length === 6) tm = tlm = a.slice(); break;
      case 'Td': nextLine(a[0] || 0, a[1] || 0); break;
      case 'TD': TL = -(a[1] || 0); nextLine(a[0] || 0, a[1] || 0); break;
      case 'TL': TL = a[0] || 0; break;
      case 'T*': nextLine(0, -TL); break;
      case '"': g.tw = a[0] || 0; g.tc = a[1] || 0; // falls through
      case "'": nextLine(0, -TL); // falls through
      case 'Tj': case 'TJ': {
        const p = apply(mul(tm, g.ctm), 0, g.rise);
        const text = { k, x: p.x, y: p.y, color: g.mode === 1 || g.mode === 3 ? null : g.fill, hidden: g.mode === 3, op: o.op, size: g.size };
        const font = fonts?.get(g.font);
        if (font?.sure && g.size) {
          const parts = o.op === 'TJ' ? (Array.isArray(a[0]) ? a[0] : []) : [a[a.length - 1]];
          const m = mul(tm, g.ctm);
          let x = 0;
          text.glyphs = [];
          for (const part of parts) {
            if (typeof part === 'number') { x -= part / 1000 * g.size * g.th; text.glyphs.push({ num: part }); continue; }
            if (!part?.str) continue;
            const bytes = stringBytes(s, part);
            for (let i = 0; i < bytes.length; i += font.bytes) {
              const raw = bytes.slice(i, i + font.bytes);
              const code = font.bytes === 2 ? (raw.charCodeAt(0) << 8) | (raw.charCodeAt(1) || 0) : raw.charCodeAt(0);
              const w = (font.widths[font.cids ? font.cids[code] : code] ?? font.dw) / 1000 * g.size;
              const adv = w + g.tc + (font.bytes === 1 && code === 32 ? g.tw : 0);
              const mid = apply(m, x + w * g.th / 2, g.rise);
              text.glyphs.push({ raw, adv, x: mid.x, y: mid.y });
              x += adv * g.th;
            }
          }
          tm = mul([1, 0, 0, 1, x, 0], tm);
        }
        if (o.op === '"') { text.aw = a[0]; text.ac = a[1]; }
        texts.push(text);
        break;
      }
      case 'Do': {
        const name = a[0]?.name;
        if (!name || xobjectKind(name) !== 'Image') break;
        const n = imgCount.get(name) || 0;
        imgCount.set(name, n + 1);
        const ctm = g.ctm;
        const pts = [apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 0, 1), apply(ctm, 1, 1)];
        const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
        images.push({ k, name, n, ctm, rect: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } });
        break;
      }
    }
  });
  return { ops, texts, images };
}

/** Text operation without the glyphs that keep() refuses; what follows on the line stays where it was. */
function withoutGlyphs(t, drop) {
  let out = '', hex = '', shift = 0;
  const flush = () => { if (hex) { out += `<${hex}>`; hex = ''; } };
  const gap = () => { if (Math.abs(shift) > 1e-6) { flush(); out += ` ${+shift.toFixed(3)} `; shift = 0; } };
  for (const gl of t.glyphs) {
    if (gl.num !== undefined) { shift += gl.num; continue; }
    if (drop.has(gl)) { shift -= gl.adv * 1000 / t.size; continue; }
    gap();
    for (const c of gl.raw) hex += c.charCodeAt(0).toString(16).padStart(2, '0');
  }
  gap(); flush();
  const lead = t.op === "'" ? 'T* ' : t.op === '"' ? `${t.aw} Tw ${t.ac} Tc T* ` : '';
  return `${lead}[${out}] TJ`;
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

/** Colour spaces whose numbers are plain grey or RGB values. */
async function plainSpaces(page) {
  const { PDFName, PDFDict, PDFArray, PDFNumber } = await pdfLib();
  const ctx = page.doc.context, res = page.node.Resources();
  const cs = res && ctx.lookup(res.get(PDFName.of('ColorSpace')));
  return name => {
    if (/^(Device|Cal)(Gray|RGB)$/.test(name || '')) return true;
    const v = cs instanceof PDFDict && name ? ctx.lookup(cs.get(PDFName.of(name))) : null;
    if (v instanceof PDFName) return /^\/(Device|Cal)(Gray|RGB)$/.test(v.asString());
    if (!(v instanceof PDFArray)) return false;
    const kind = ctx.lookup(v.get(0))?.asString?.();
    if (kind === '/CalRGB' || kind === '/CalGray') return true;
    const n = kind === '/ICCBased' ? ctx.lookup(ctx.lookup(v.get(1))?.dict?.get(PDFName.of('N'))) : null;
    return n instanceof PDFNumber && n.asNumber() < 4;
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

// ─── Text of a source page ────────────────────────────────────────────────────

/** Names of the fonts the page sets, in order, as written in its resources. */
export async function fontNames(src, index) {
  const page = (await libDoc(src)).getPage(index);
  return parseOps(await readContent(page)).filter(o => o.op === 'Tf').map(o => o.args[0]?.name);
}

const textCache = new Map();

/** Where the page's text operations start and their colours. */
export function pageTexts(src, index) {
  const key = `${src.id}:${index}`;
  if (!textCache.has(key)) {
    textCache.set(key, (async () => {
      const page = (await libDoc(src)).getPage(index);
      const { byRes } = await (await import('./faces.js')).pageFonts(src, index);
      return analyse(await readContent(page), await kindOf(page), byRes, await plainSpaces(page)).texts.map(({ x, y, color, hidden }) => ({ x, y, color, hidden }));
    })().catch(err => { console.warn('pageTexts', err); return []; }));
  }
  return textCache.get(key);
}

// ─── Rewriting a page on export ───────────────────────────────────────────────

/**
 * Remove original content from a placed pdf-lib page.
 * textCuts: per edit a list of page-fraction rectangles; letters whose middle is inside are removed.
 * images: [{ name, n }] image draws to remove. fonts: see analyse().
 * Returns { text: [bool per edit], images: Map key -> image } so callers know what worked.
 */
export async function removeContent(page, textCuts, images, toPdf, fonts) {
  const lib = await pdfLib();
  const s = await readContent(page);
  const { ops, texts, images: found } = analyse(s, await kindOf(page), fonts);
  const drop = new Set(), rewrite = new Map();
  const cuts = textCuts.map(list => list.map(r => {
    const a = toPdf(r.x, r.y), b = toPdf(r.x + r.w, r.y + r.h);
    return { x0: Math.min(a.x, b.x) - 0.3, y0: Math.min(a.y, b.y) - 0.3, x1: Math.max(a.x, b.x) + 0.3, y1: Math.max(a.y, b.y) + 0.3 };
  }));
  const textHit = cuts.map(() => false);
  // Invisible text (a recognised scan) goes too, but the picture under it still needs covering
  const hit = (p, hidden) => {
    let any = false;
    cuts.forEach((list, i) => { if (list.some(r => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1)) { if (!hidden) textHit[i] = true; any = true; } });
    return any;
  };
  for (const tx of texts) {
    if (!tx.glyphs) { if (hit(tx, tx.hidden)) drop.add(tx.k); continue; }
    const gone = new Set(tx.glyphs.filter(g => g.raw !== undefined && hit(g, tx.hidden)));
    if (gone.size) rewrite.set(tx.k, withoutGlyphs(tx, gone));
  }
  const imageHit = new Map();
  for (const want of images) {
    const im = found.find(f => f.name === want.name && f.n === want.n);
    if (im) { drop.add(im.k); imageHit.set(`${want.name}#${want.n}`, im); }
  }
  if (!drop.size && !rewrite.size) return { text: textHit, images: imageHit };

  let out = '', pos = 0;
  ops.forEach((o, k) => {
    if (!drop.has(k) && !rewrite.has(k)) return;
    out += s.slice(pos, o.start) + (rewrite.get(k) ?? '');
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
