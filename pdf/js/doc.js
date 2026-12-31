// doc.js
// The editable document: a list of pages that each point at a page of a source
// PDF (or are blank), plus the objects the user placed on them. Sources never
// change, so undo/redo only needs to snapshot the page list.
//
// Object geometry is stored as fractions (0–1) of the page as PDF.js shows it
// with the page's own /Rotate, top-left origin; ops.frame() maps that to PDF
// space. The extra rotation the user applies (page.rot) is added on export.

import { pdfLib, openPdfjs } from './lib.js';
import { removeContent, redrawImage } from './content.js';
import { pageFonts, FACES } from './faces.js';
import { richLines } from './rich.js';
import { loadDoc, frame, hexColor, unlock, redact, collectGarbage, fontFor, pruneDanglingAnnots } from './ops.js';

let nextId = 1;
export const uid = (p = 'o') => `${p}${Date.now().toString(36)}${(nextId++).toString(36)}`;

export class PasswordNeeded extends Error {
  constructor(wrong) { super('password'); this.wrong = wrong; }
}

export class PdfDoc extends EventTarget {
  constructor(name) {
    super();
    this.id = uid('d');
    this.name = name || 'Untitled.pdf';
    this.sources = new Map();
    this.pages = [];
    this.meta = null;          // edited metadata, applied on export
    this.assets = new Map();   // id -> { bytes, mime, url, w, h }
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.fileHandle = null;
    this.view = { scale: null, scrollTop: 0, mode: 'fit-width' };
  }

  // ─── Sources ────────────────────────────────────────────────────────────────

  /** Add a PDF as a source. Throws PasswordNeeded when it is encrypted and no (correct) password was given. */
  async addSource(bytes, name, password, id = uid('s')) {
    const original = bytes;
    bytes = await decryptIfNeeded(bytes, password);
    const wasEncrypted = bytes !== original;
    const pdf = await openPdfjs(bytes);
    const sizes = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const p = await pdf.getPage(i);
      const vp = p.getViewport({ scale: 1 });
      sizes.push({ w: vp.width, h: vp.height });
    }
    const src = { id, name, bytes, pdf, sizes, formDirty: false, wasEncrypted };
    this.sources.set(src.id, src);
    return src;
  }

  pagesFromSource(src, indexes) {
    const list = indexes || src.sizes.map((_, i) => i);
    return list.map(i => ({
      id: uid('p'), src: src.id, index: i, rot: 0,
      w: src.sizes[i].w, h: src.sizes[i].h, objects: [],
    }));
  }

  static blankPage(w = 595.28, h = 841.89) {
    return { id: uid('p'), src: null, index: null, rot: 0, w, h, objects: [] };
  }

  source(page) { return page.src ? this.sources.get(page.src) : null; }

  pageById(id) { return this.pages.find(p => p.id === id); }

  pageIndex(id) { return this.pages.findIndex(p => p.id === id); }

  findObject(id) {
    for (const page of this.pages) {
      const obj = page.objects.find(o => o.id === id);
      if (obj) return { page, obj };
    }
    return null;
  }

  /** Visible size of a page in points, after the user's rotation. */
  displaySize(page) {
    return page.rot % 180 ? { w: page.h, h: page.w } : { w: page.w, h: page.h };
  }

  // ─── Assets (images, signatures) ────────────────────────────────────────────

  addAsset(bytes, mime, w, h) {
    for (const [id, a] of this.assets) {
      if (a.bytes.length === bytes.length && a.mime === mime && sameBytes(a.bytes, bytes)) return id;
    }
    const id = uid('a');
    this.assets.set(id, { bytes, mime, w, h, url: URL.createObjectURL(new Blob([bytes], { type: mime })) });
    return id;
  }

  // ─── History ────────────────────────────────────────────────────────────────

  snapshot() {
    return structuredClone({ pages: this.pages, meta: this.meta });
  }

  /** Run a change as one undoable step. */
  change(label, fn) {
    const before = this.snapshot();
    const result = fn();
    this.undoStack.push({ label, state: before });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.touch(label);
    return result;
  }

  /** Record a state captured earlier (for drags: capture on pointerdown, commit on pointerup). */
  commitFrom(label, before) {
    this.undoStack.push({ label, state: before });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.touch(label);
  }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    this.redoStack.push({ label: step.label, state: this.snapshot() });
    this.restore(step.state);
    return step.label;
  }

  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    this.undoStack.push({ label: step.label, state: this.snapshot() });
    this.restore(step.state);
    return step.label;
  }

  restore(state) {
    this.pages = state.pages;
    this.meta = state.meta;
    this.touch('restore', true);
  }

  touch(reason, structural = true) {
    this.dirty = true;
    this.dispatchEvent(new CustomEvent('change', { detail: { reason, structural } }));
  }

  markSaved() {
    this.dirty = false;
    this.dispatchEvent(new CustomEvent('saved'));
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  // ─── Export ─────────────────────────────────────────────────────────────────

  async sourceBytes(src) {
    if (src.formDirty) {
      try { return await liftFieldValues(await src.pdf.saveDocument()); } catch (err) { console.warn('form save failed', err); }
    }
    return src.bytes;
  }

  /** Build the final PDF from the page list and the objects on it. */
  /** Remove original text and images that objects on this page replace. Returns objId -> image draw to redraw. */
  async removeOriginals(entry, page, ctx) {
    const moved = new Map();
    if (!entry.src) return moved;
    const texts = entry.objects.filter(o => o.type === 'text' && o.cover && o.source === 'text');
    const imgs = entry.objects.filter(o => o.source && typeof o.source === 'object');
    if (!texts.length && !imgs.length) return moved;
    try {
      const f = frame(page);
      const fonts = (await pageFonts(this.sources.get(entry.src), entry.index)).byRes;
      const res = await removeContent(page, texts.map(o => o.cut || [o.cover]), imgs.map(o => o.source), f.toPdf, fonts);
      texts.forEach((o, i) => { if (res.text[i]) ctx.skipCover.add(o.id); });
      for (const o of imgs) {
        const im = res.images.get(`${o.source.name}#${o.source.n}`);
        if (!im) continue;
        ctx.skipCover.add(o.id);
        if (o.type === 'image') moved.set(o.id, im);
      }
    } catch (err) { console.warn('Could not edit the page content; covering instead.', err); }
    return moved;
  }

  async exportBytes({ onProgress, flattenForms = false, only = null } = {}) {
    const lib = await pdfLib();
    const { PDFDocument, degrees } = lib;
    const list = only ? only.map(i => this.pages[i]).filter(Boolean) : this.pages;
    const used = [...new Set(list.map(p => p.src).filter(Boolean))];
    const loaded = new Map();
    for (const id of used) loaded.set(id, await loadDoc(await this.sourceBytes(this.sources.get(id))));

    // Keep the first source as the base so bookmarks, forms, links and metadata survive.
    const baseId = used[0];
    const out = baseId ? loaded.get(baseId) : await PDFDocument.create();
    const basePages = baseId ? out.getPages() : [];
    for (let i = out.getPageCount() - 1; i >= 0; i--) out.removePage(i);

    const usedBase = new Set();
    const placed = [];
    for (let n = 0; n < list.length; n++) {
      const entry = list[n];
      let page;
      if (!entry.src) {
        page = out.addPage([entry.w, entry.h]);
        placed.push(page);
        continue;
      }
      if (entry.src === baseId && !usedBase.has(entry.index)) {
        usedBase.add(entry.index);
        page = basePages[entry.index];
        out.insertPage(n, page);
      } else {
        const [copy] = await out.copyPages(loaded.get(entry.src), [entry.index]);
        page = copy;
        out.insertPage(n, page);
      }
      placed.push(page);
    }

    if (flattenForms) {
      try { const form = out.getForm(); form.updateFieldAppearances(); form.flatten(); } catch { /* no form */ }
      await pruneDanglingAnnots(out);
    }

    const ctx = new DrawContext(out, lib, this);
    const redactions = {};
    for (let n = 0; n < list.length; n++) {
      const entry = list[n];
      const page = placed[n];
      // Edits of the page's own text and images: take the originals out of the content stream
      const moved = await this.removeOriginals(entry, page, ctx);
      for (const obj of entry.objects) {
        if (obj.type === 'redact') (redactions[n] ||= []).push({ x: obj.x, y: obj.y, w: obj.w, h: obj.h });
        else if (moved.has(obj.id)) await redrawImage(page, moved.get(obj.id), pdfRect(page, obj));
        else if (!LATE.has(obj.type)) await ctx.draw(page, obj);
      }
      onProgress?.(0.8 * (n + 1) / list.length);
    }

    if (this.meta) applyMeta(out, this.meta);
    await collectGarbage(out);

    // Notes are real PDF comments; they go in last so redaction cannot strip them,
    // followed by the user's page rotation.
    const finish = async doc => {
      const groups = new Map();   // name -> radio group, shared by its buttons
      const c = new DrawContext(doc, lib, this);
      const pages = doc.getPages();
      for (let i = 0; i < list.length; i++) {
        for (const obj of list[i].objects) {
          if (obj.type === 'note') await c.draw(pages[i], obj);
          else if (obj.type === 'link') addLink(doc, lib, pages, i, obj);
          else if (obj.type === 'field') addField(doc, lib, pages[i], obj, groups);
        }
        const extra = list[i].rot || 0;
        if (extra) pages[i].setRotation(degrees((pages[i].getRotation().angle + extra) % 360));
      }
    };

    if (Object.keys(redactions).length) {
      let bytes = await out.save();
      bytes = await redact(bytes, redactions);
      const again = await loadDoc(bytes);
      await finish(again);
      onProgress?.(1);
      return again.save({ useObjectStreams: false });
    }
    await finish(out);
    onProgress?.(1);
    return out.save({ useObjectStreams: false });
  }

  destroy() {
    for (const src of this.sources.values()) src.pdf.destroy().catch(() => {});
    for (const a of this.assets.values()) URL.revokeObjectURL(a.url);
  }
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 97) if (a[i] !== b[i]) return false;
  return true;
}

async function decryptIfNeeded(bytes, password) {
  const { PDFDocument } = await pdfLib();
  let encrypted = false;
  try {
    const probe = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    encrypted = probe.isEncrypted;
  } catch { return bytes; /* let PDF.js report the problem */ }
  if (!encrypted) return bytes;
  // Files with only an owner password open without asking.
  try { return await unlock(bytes, password ?? ''); } catch {
    throw new PasswordNeeded(password !== undefined && password !== '');
  }
}

/**
 * PDF.js writes filled-in values onto the widget. When the widget is a kid of a
 * separate field dictionary, also put the value on the field, where other
 * programs (and pdf-lib) look for it.
 */
async function liftFieldValues(bytes) {
  const { PDFDocument, PDFName, PDFDict } = await pdfLib();
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const V = PDFName.of('V'), Parent = PDFName.of('Parent'), Subtype = PDFName.of('Subtype');
  let changed = false;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    if (obj.get(Subtype)?.toString() !== '/Widget') continue;
    const v = obj.get(V);
    const parent = obj.lookup(Parent);
    if (v && parent instanceof PDFDict && parent.get(V)?.toString() !== v.toString()) {
      parent.set(V, v);
      changed = true;
    }
  }
  return changed ? doc.save({ updateFieldAppearances: false }) : bytes;
}

function applyMeta(doc, meta) {
  doc.setTitle(meta.title || '');
  doc.setAuthor(meta.author || '');
  doc.setSubject(meta.subject || '');
  doc.setKeywords((meta.keywords || '').split(',').map(s => s.trim()).filter(Boolean));
  doc.setCreator(meta.creator || '');
  doc.setProducer('PDF Studio');
  doc.setModificationDate(new Date());
}

// ─── Drawing objects into PDF pages ───────────────────────────────────────────

const STD = {
  helvetica: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  times: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  courier: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
};
// Where the first baseline sits in a line box of 1.2em, per family (matches the CSS).
export const BASELINE = { helvetica: 0.947, times: 0.9375, courier: 0.866 };
export const LINE_HEIGHT = 1.2;

class DrawContext {
  constructor(doc, lib, model) {
    this.doc = doc; this.lib = lib; this.model = model;
    this.fonts = new Map(); this.images = new Map();
    this.skipCover = new Set();
  }

  async font(family, bold, italic, text) {
    const { StandardFonts } = this.lib;
    const winAnsi = !/[^\u0000-ÿ€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ\n\r]/.test(text);
    const key = winAnsi ? `${family}-${bold}-${italic}` : `uni-${bold}`;
    if (!this.fonts.has(key)) {
      if (winAnsi) {
        const name = STD[family]?.[(bold ? 1 : 0) + (italic ? 2 : 0)] || 'Helvetica';
        this.fonts.set(key, await this.doc.embedFont(StandardFonts[name]));
      } else {
        this.fonts.set(key, await fontFor(this.doc, text, { bold }));
      }
    }
    return this.fonts.get(key);
  }

  async image(assetId) {
    if (!this.images.has(assetId)) {
      const a = this.model.assets.get(assetId);
      const img = a.mime === 'image/png' ? await this.doc.embedPng(a.bytes) : await this.doc.embedJpg(a.bytes);
      this.images.set(assetId, img);
    }
    return this.images.get(assetId);
  }

  /** Text of the page that was edited: each part in its own font and colour, lines broken as on the screen. */
  async richText(page, o, f) {
    const { PDFName, PDFOperator, PDFHexString, PDFNumber, rgb, degrees, setFillingColor } = this.lib;
    const lh = o.lh || LINE_HEIGHT, size = o.size;
    const boxW = o.w * f.W, lead = (lh - LINE_HEIGHT) * size / 2;
    const fonts = page.node.Resources()?.lookup(PDFName.of('Font'));
    const rad = f.rot * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const ls = (o.ls || 0) * size, ws = (o.ws || 0) * size;
    const indent = o.indent || 0, left = Math.max(0, -indent);
    const fmt = v => +v.toFixed(4);
    for (const [n, line] of richLines(o).entries()) {
      // Pieces in one font: letters the page's own font lacks are set in the closest standard font
      const pieces = [];
      for (const part of line.parts) {
        const s = o.styles[part.style] || o.styles[0], k = size * (s.k || 1);
        let face = s.face ? FACES.get(s.face) : null;
        if (face && !fonts?.has?.(PDFName.of(face.res))) face = null;
        for (const ch of part.text) {
          const own = !!face?.chars.has(ch);
          const prev = pieces[pieces.length - 1];
          const p = prev && prev.s === s && (prev.own === own || ch === ' ') ? prev : { s, k, own, face, text: '', gaps: 0 };
          if (p !== prev) pieces.push(p);
          p.text += ch;
          if (ch === ' ') p.gaps++;
        }
      }
      const spaceIn = new Map();
      for (const p of pieces) {
        p.font = await this.font(p.s.font, p.s.bold, p.s.italic, p.own ? 'x' : p.text);
        const std = p.font.widthOfTextAtSize(' ', p.k);
        spaceIn.set(p, p.face?.chars.has(' ') ? p.face.width(' ') / 1000 * p.k : std);
        p.w = 0;
        for (const ch of p.text) p.w += (ch === ' ' ? spaceIn.get(p) + ws : p.own ? p.face.width(ch) / 1000 * p.k : p.font.widthOfTextAtSize(ch, p.k)) + ls;
      }
      const gaps = pieces.reduce((a, p) => a + p.gaps, 0);
      const lineW = pieces.reduce((a, p) => a + p.w, 0) - (pieces.length ? ls : 0);
      const first = n === 0 ? indent : 0;
      const room = boxW - left - first - lineW;
      const more = o.align === 'justify' && !line.end && gaps && room > 0 ? room / gaps : 0;
      let x = left + first + (o.align === 'center' ? room / 2 : o.align === 'right' ? room : 0);
      const base = lead + n * size * lh + size * o.bl;
      for (const p of pieces) {
        const at = f.toPdf(o.x + x / f.W, o.y + (base - (p.s.rise || 0) * size) / f.H);
        const c = hexColor(p.s.color || '#000000');
        if (p.own) {
          // [<codes> shift <codes>] TJ, spaces included so the text can still be searched
          const arr = this.doc.context.obj([]);
          let hex = '';
          const flush = () => { if (hex) arr.push(PDFHexString.of(hex)); hex = ''; };
          const move = pt => { if (Math.abs(pt) > 0.001) { flush(); arr.push(PDFNumber.of(fmt(-pt * 1000 / p.k))); } };
          for (const ch of p.text) {
            const code = p.face.chars.get(ch);
            if (code !== undefined) hex += code.toString(16).padStart(p.face.bytes * 2, '0');
            if (ch === ' ') move((code === undefined ? spaceIn.get(p) : 0) + ws + more + ls);
            else move(ls);
          }
          flush();
          page.pushOperators(
            PDFOperator.of('q'), setFillingColor(rgb(c.r, c.g, c.b)), PDFOperator.of('BT'),
            PDFOperator.of('Tf', [PDFName.of(p.face.res), PDFNumber.of(fmt(p.k))]),
            PDFOperator.of('Tm', [cos, sin, -sin, cos, at.x, at.y].map(v => PDFNumber.of(fmt(v)))),
            PDFOperator.of('TJ', [arr]), PDFOperator.of('ET'), PDFOperator.of('Q'));
        } else {
          // Word by word, so that widened spaces land where the screen shows them; the space is
          // drawn with its word, so programs that read the text find the words apart
          let wx = 0;
          for (const word of ls ? [...p.text] : p.text.split(/(?<= )/)) {
            if (word) {
              const q = f.toPdf(o.x + (x + wx) / f.W, o.y + (base - (p.s.rise || 0) * size) / f.H);
              page.drawText(word, { ...q, size: p.k, font: p.font, color: rgb(c.r, c.g, c.b), rotate: degrees(f.rot) });
            }
            const bare = word.replace(' ', '');
            wx += (bare ? p.font.widthOfTextAtSize(bare, p.k) + ls * bare.length : 0) + (bare === word ? 0 : spaceIn.get(p) + ws + more + ls);
          }
        }
        x += p.w + p.gaps * more;
      }
    }
  }

  async draw(page, o) {
    const { rgb, degrees, BlendMode, LineCapStyle, PDFName, PDFString, PDFHexString } = this.lib;
    const f = frame(page);
    const col = hex => { const c = hexColor(hex || '#000000'); return rgb(c.r, c.g, c.b); };
    const P = (u, v) => f.toPdf(u, v);
    const rotate = degrees(f.rot);
    const opacity = o.opacity ?? 1;
    // An SVG path in visible-page points, y down; drawSvgPath flips y, so feed it PDF coords with y negated.
    const svg = pts => pts;
    const toSvgXY = (u, v) => { const p = P(u, v); return `${p.x.toFixed(2)} ${(-p.y).toFixed(2)}`; };

    if (o.cover && !this.skipCover.has(o.id)) {
      const c = o.cover;
      page.drawRectangle({ ...P(c.x, c.y + c.h), width: c.w * f.W, height: c.h * f.H, rotate, color: col(c.fill || '#ffffff') });
    }

    switch (o.type) {
      case 'erase': break;
      case 'rect':
      case 'whiteout': {
        const fill = o.type === 'whiteout' ? (o.fill || '#ffffff') : o.fill;
        page.drawRectangle({
          ...P(o.x, o.y + o.h), width: o.w * f.W, height: o.h * f.H, rotate,
          color: fill ? col(fill) : undefined,
          opacity: fill ? (o.type === 'whiteout' ? 1 : opacity) : undefined,
          borderColor: o.type === 'rect' && o.stroke ? col(o.stroke) : undefined,
          borderWidth: o.type === 'rect' && o.stroke ? (o.width || 1.5) : 0,
          borderOpacity: opacity,
        });
        break;
      }
      case 'ellipse': {
        const c = P(o.x + o.w / 2, o.y + o.h / 2);
        const swap = f.rot % 180 !== 0;
        page.drawEllipse({
          x: c.x, y: c.y,
          xScale: (swap ? o.h * f.H : o.w * f.W) / 2,
          yScale: (swap ? o.w * f.W : o.h * f.H) / 2,
          color: o.fill ? col(o.fill) : undefined, opacity: o.fill ? opacity : undefined,
          borderColor: o.stroke ? col(o.stroke) : undefined, borderWidth: o.stroke ? (o.width || 1.5) : 0,
          borderOpacity: opacity,
        });
        break;
      }
      case 'line':
      case 'arrow': {
        let d = `M ${toSvgXY(o.x1, o.y1)} L ${toSvgXY(o.x2, o.y2)}`;
        if (o.type === 'arrow') {
          const ax = o.x1 * f.W, ay = o.y1 * f.H, bx = o.x2 * f.W, by = o.y2 * f.H;
          const ang = Math.atan2(by - ay, bx - ax);
          const len = Math.max(8, (o.width || 2) * 4.5);
          for (const s of [-1, 1]) {
            const hx = bx - len * Math.cos(ang + s * 0.45), hy = by - len * Math.sin(ang + s * 0.45);
            d += ` M ${toSvgXY(bx / f.W, by / f.H)} L ${toSvgXY(hx / f.W, hy / f.H)}`;
          }
        }
        page.drawSvgPath(d, {
          x: 0, y: 0, borderColor: col(o.stroke), borderWidth: o.width || 2,
          borderOpacity: opacity, borderLineCap: LineCapStyle.Round,
        });
        break;
      }
      case 'ink': {
        if (o.points.length < 2) break;
        let d = `M ${toSvgXY(...o.points[0])}`;
        for (let i = 1; i < o.points.length - 1; i++) {
          const [x0, y0] = o.points[i], [x1, y1] = o.points[i + 1];
          d += ` Q ${toSvgXY(x0, y0)} ${toSvgXY((x0 + x1) / 2, (y0 + y1) / 2)}`;
        }
        d += ` L ${toSvgXY(...o.points[o.points.length - 1])}`;
        page.drawSvgPath(d, {
          x: 0, y: 0, borderColor: col(o.stroke), borderWidth: o.width || 2,
          borderOpacity: opacity, borderLineCap: LineCapStyle.Round,
          blendMode: opacity < 1 ? BlendMode.Multiply : undefined,
        });
        break;
      }
      case 'highlight':
      case 'underline':
      case 'strike': {
        for (const r of o.rects) {
          if (o.type === 'highlight') {
            page.drawRectangle({
              ...P(r.x, r.y + r.h), width: r.w * f.W, height: r.h * f.H, rotate,
              color: col(o.color), opacity: o.opacity ?? 0.4, blendMode: BlendMode.Multiply,
            });
          } else {
            const v = o.type === 'underline' ? r.y + r.h * 0.94 : r.y + r.h * 0.55;
            const th = Math.max(0.6, r.h * f.H * 0.07);
            page.drawLine({ start: P(r.x, v), end: P(r.x + r.w, v), thickness: th, color: col(o.color), opacity: 1 });
          }
        }
        break;
      }
      case 'text': {
        if (o.fill) {
          page.drawRectangle({ ...P(o.x, o.y + o.h), width: o.w * f.W, height: o.h * f.H, rotate, color: col(o.fill), opacity });
        }
        const text = o.text.replace(/\t/g, '    ');
        if (!text.trim()) break;
        if (o.runs) { await this.richText(page, o, f); break; }
        const family = o.font || 'helvetica';
        const font = await this.font(family, o.bold, o.italic, text);
        const size = o.size;
        const pad = (o.pad || 0);
        const boxW = o.w * f.W - 2 * pad;
        const lh = o.lh || LINE_HEIGHT;
        const lines = o.wrap ? wrapLines(text, font, size, boxW * 1.01) : text.split('\n');
        // CSS centres the font's glyphs in the line box; the extra leading is split above and below
        const lead = (lh - LINE_HEIGHT) * size / 2;
        lines.forEach((line, n) => {
          if (!line) return;
          const lw = font.widthOfTextAtSize(line, size);
          const dx = o.align === 'center' ? (boxW - lw) / 2 : o.align === 'right' ? boxW - lw : 0;
          const u = o.x + (pad + dx) / f.W;
          const v = o.y + (pad + lead + n * size * lh + size * (BASELINE[family] || 0.947)) / f.H;
          page.drawText(line, { ...P(u, v), size, font, color: col(o.color), rotate, opacity });
        });
        break;
      }
      case 'stamp': {
        const W = o.w * f.W, H = o.h * f.H;
        const r = Math.min(W, H) * 0.18;
        const bw = Math.max(1.5, H * 0.06);
        // Rounded border as a path in visible points
        const pts = (x, y) => toSvgXY(o.x + x / f.W, o.y + y / f.H);
        const i = bw / 2;
        const d = `M ${pts(r, i)} L ${pts(W - r, i)} Q ${pts(W - i, i)} ${pts(W - i, r)} L ${pts(W - i, H - r)} Q ${pts(W - i, H - i)} ${pts(W - r, H - i)} L ${pts(r, H - i)} Q ${pts(i, H - i)} ${pts(i, H - r)} L ${pts(i, r)} Q ${pts(i, i)} ${pts(r, i)} Z`;
        page.drawSvgPath(d, { x: 0, y: 0, borderColor: col(o.color), borderWidth: bw, borderOpacity: opacity, color: o.fill ? col(o.fill) : undefined, opacity: o.fill ? 0.12 : undefined });
        const lines = o.sub ? [o.text, o.sub] : [o.text];
        const font = await this.font('helvetica', true, false, lines.join(''));
        const mainSize = Math.min(H * (o.sub ? 0.42 : 0.55), (W - 4 * bw) / Math.max(1, font.widthOfTextAtSize(o.text, 1)));
        const subSize = o.sub ? Math.min(H * 0.2, (W - 4 * bw) / Math.max(1, font.widthOfTextAtSize(o.sub, 1))) : 0;
        const total = mainSize * 0.72 + (o.sub ? subSize * 0.72 + H * 0.08 : 0);
        let top = (H - total) / 2;
        const put = (s, size) => {
          const lw = font.widthOfTextAtSize(s, size);
          const base = top + size * 0.72;
          page.drawText(s, { ...P(o.x + (W - lw) / 2 / f.W, o.y + base / f.H), size, font, color: col(o.color), rotate, opacity });
          top = base + H * 0.08;
        };
        put(o.text, mainSize);
        if (o.sub) put(o.sub, subSize);
        break;
      }
      case 'image': {
        const img = await this.image(o.asset);
        page.drawImage(img, { ...P(o.x, o.y + o.h), width: o.w * f.W, height: o.h * f.H, rotate, opacity });
        break;
      }
      case 'note': {
        const a = P(o.x, o.y), b = P(o.x + 22 / f.W, o.y + 22 / f.H);
        const c = hexColor(o.color || '#ffd43b');
        const annot = this.doc.context.obj({
          Type: 'Annot', Subtype: 'Text',
          Rect: [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)],
          Contents: PDFHexString.fromText(o.text || ''),
          T: PDFHexString.fromText(o.author || ''),
          M: PDFString.fromDate(new Date(o.date || Date.now())),
          C: [c.r, c.g, c.b], Name: 'Comment', F: 4, Open: false,
        });
        const ref = this.doc.context.register(annot);
        const annots = page.node.lookup(PDFName.of('Annots'));
        if (annots) annots.push(ref);
        else page.node.set(PDFName.of('Annots'), this.doc.context.obj([ref]));
        break;
      }
    }
    void svg;
  }
}

/** An object's box as a PDF-space rectangle on a placed page. */
function pdfRect(page, o) {
  const f = frame(page);
  const a = f.toPdf(o.x, o.y), b = f.toPdf(o.x + o.w, o.y + o.h);
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

/** Break text into lines that fit a width, the way the editor's text boxes wrap (pre-wrap). */
function wrapLines(text, font, size, width) {
  const out = [];
  for (const para of text.split('\n')) {
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      if (!w) continue;
      const test = line + w;
      if (line && !/^\s+$/.test(w) && font.widthOfTextAtSize(test, size) > width) {
        out.push(line.replace(/\s+$/, ''));
        line = w;
      } else line = test;
    }
    out.push(line.replace(/\s+$/, ''));
  }
  return out;
}

// Comments, links and form fields are added after redaction so they survive it.
const LATE = new Set(['note', 'link', 'field']);

function addLink(doc, lib, pages, i, o) {
  const { PDFName, PDFString } = lib;
  const page = pages[i];
  const r = pdfRect(page, o);
  const dict = { Type: 'Annot', Subtype: 'Link', Rect: [r.x0, r.y0, r.x1, r.y1], Border: [0, 0, 0], F: 4 };
  if (o.url) {
    const url = /^[a-z][a-z0-9+.-]*:/i.test(o.url) ? o.url : (o.url.includes('@') && !o.url.includes('/') ? `mailto:${o.url}` : `https://${o.url}`);
    dict.A = { Type: 'Action', S: 'URI', URI: PDFString.of(url) };
  } else if (o.dest && pages[o.dest - 1]) {
    dict.Dest = [pages[o.dest - 1].ref, PDFName.of('Fit')];
  } else return;
  const ref = doc.context.register(doc.context.obj(dict));
  page.node.addAnnot(ref);
}

function uniqueName(form, base) {
  let name = (base || 'Field').replace(/\./g, '_');
  let n = 2;
  while (form.getFieldMaybe(name)) name = `${base}_${n++}`;
  return name;
}

function addField(doc, lib, page, o, groups) {
  const { rgb, PDFName, PDFString } = lib;
  const form = doc.getForm();
  const r = pdfRect(page, o);
  const box = { x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0 };
  if (o.kind === 'radio') {
    let g = groups.get(o.name);
    if (!g) groups.set(o.name, g = form.createRadioGroup(uniqueName(form, o.name)));
    const used = g.getOptions();
    let value = o.value || 'Option', n = 2;
    while (used.includes(value)) value = `${o.value || 'Option'} ${n++}`;
    g.addOptionToPage(value, page, { ...box, borderColor: rgb(0.35, 0.4, 0.5), borderWidth: 1 });
    return;
  }
  const name = uniqueName(form, o.name);
  if (o.kind === 'select') {
    const f = form.createDropdown(name);
    f.addToPage(page, { ...box, borderColor: rgb(0.6, 0.65, 0.75), borderWidth: 0.75, backgroundColor: rgb(0.94, 0.96, 1) });
    f.setOptions(o.options?.length ? o.options : ['–']);
    f.setFontSize(Math.max(7, Math.min(12, box.height * 0.55)));
  } else if (o.kind === 'text') {
    const f = form.createTextField(name);
    if (o.multiline) f.enableMultiline();
    f.addToPage(page, { ...box, borderColor: rgb(0.6, 0.65, 0.75), borderWidth: 0.75, backgroundColor: rgb(0.94, 0.96, 1) });
    f.setFontSize(o.multiline ? 10 : 0);
  } else if (o.kind === 'check') {
    form.createCheckBox(name).addToPage(page, { ...box, borderColor: rgb(0.35, 0.4, 0.5), borderWidth: 1 });
  } else {
    // Signature field: an empty /Sig field that signing apps fill in
    const ctx = doc.context;
    const widget = ctx.obj({
      Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: PDFString.of(name), F: 4,
      Rect: [r.x0, r.y0, r.x1, r.y1], P: page.ref, MK: { BC: [0.6, 0.65, 0.75] }, Border: [0, 0, 1],
    });
    const ref = ctx.register(widget);
    page.node.addAnnot(ref);
    form.acroForm.addField(ref);
    form.acroForm.dict.set(PDFName.of('SigFlags'), ctx.obj(1));
  }
}
