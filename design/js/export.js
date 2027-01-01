// export.js
// Pictures, SVG and PDF from the drawing steps of render.js. Letters are written as outlines, so nobody needs the fonts.

import { build, pageCanvas, intoBleed, makeCanvas, bounds, drawObject } from './render.js';
import { first, rgb, solid, gradientLine } from './paint.js';
import { parsePath } from './path.js';
import { picture } from './pictures.js';
import { pdfLib } from './lib.js';
import { loadFor } from './fonts.js';
import { ready as qrReady } from './qr.js';
import { MM } from './doc.js';

const blobOf = (c, type, q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('canvas'))), type, q));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n3 = v => { const x = Math.round(v * 1000) / 1000; return Object.is(x, -0) ? 0 : x; };

/** Waits for everything a page needs before it is written. */
export async function prepare(doc, pages = doc.pages) {
  const all = pages.flatMap(p => p.objects);
  await loadFor(all);
  await loadFor(all.filter(o => o.type === 'calendar').map(o => ({ ...o, wt: 700 })));
  if (all.some(o => o.type === 'qr')) await qrReady();
}

// ─── Pictures ─────────────────────────────────────────────────────────────────

const MAX_SIDE = 12000, MAX_AREA = 120e6;
/** The largest scale the browser can still draw. */
export const safeScale = (doc, scale) => Math.min(scale, MAX_SIDE / Math.max(doc.w, doc.h), Math.sqrt(MAX_AREA / (doc.w * doc.h)));

export async function rasterBlob(doc, page, { type = 'png', scale = doc.exportScale, quality = 0.92, transparent = false } = {}) {
  await prepare(doc, [page]);
  const clear = transparent && type !== 'jpg', c = pageCanvas(doc, page, safeScale(doc, scale), { q: 'full', bg: !clear, paper: clear ? null : '#ffffff' });
  let blob = await blobOf(c, { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[type], quality);
  if (type === 'png' && doc.print) blob = await withDpi(blob, scale * 96);
  return blob;
}
/** Tells other programs how large a print picture is meant to be. */
async function withDpi(blob, dpi) {
  const b = new Uint8Array(await blob.arrayBuffer()), ppm = Math.round(dpi / 0.0254), chunk = new Uint8Array(21), v = new DataView(chunk.buffer);
  v.setUint32(0, 9); chunk.set([112, 72, 89, 115], 4); v.setUint32(8, ppm); v.setUint32(12, ppm); chunk[16] = 1;
  let crc = ~0; for (let i = 4; i < 17; i++) { crc ^= chunk[i]; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  v.setUint32(17, ~crc >>> 0);
  return new Blob([b.slice(0, 33), chunk, b.slice(33)], { type: 'image/png' });
}

// ─── SVG ──────────────────────────────────────────────────────────────────────

const dataUrl = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });

export async function svgText(doc, page, { background = true } = {}) {
  await prepare(doc, [page]);
  const defs = []; let uid = 0;
  const paint = (p, box) => {
    if (!p || typeof p === 'string') return p || 'none';
    const id = `g${++uid}`, g = gradientLine(p, box || [0, 0, 1, 1]), stops = p.s.map(([o, c]) => `<stop offset="${n3(o)}" stop-color="${c}"/>`).join('');
    defs.push(p.t === 'radial' ? `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n3(g.cx)}" cy="${n3(g.cy)}" r="${n3(g.r)}">${stops}</radialGradient>` : `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n3(g.x1)}" y1="${n3(g.y1)}" x2="${n3(g.x2)}" y2="${n3(g.y2)}">${stops}</linearGradient>`);
    return `url(#${id})`;
  };
  const step = async n => {
    const op = n.op !== undefined && n.op < 1 ? ` opacity="${n3(n.op)}"` : '';
    if (n.k === 'g') {
      let a = (n.m ? ` transform="matrix(${n.m.map(n3).join(' ')})"` : '') + op, inner = '';
      for (const k of n.kids) inner += await step(k);
      if (n.clip) { const id = `c${++uid}`; defs.push(`<clipPath id="${id}"><path d="${n.clip}"${n.rule === 'evenodd' ? ' clip-rule="evenodd"' : ''}/></clipPath>`); inner = `<g clip-path="url(#${id})">${inner}</g>`; }
      return `<g${a}>${inner}</g>`;
    }
    if (n.k === 'i') {
      const plain = !n.adj || picture(n.asset, n.adj, 'full') === n.asset.full;
      const src = await dataUrl(plain && /^image\/(png|jpeg|webp|gif)$/.test(n.asset.mime) ? new Blob([n.asset.bytes], { type: n.asset.mime }) : await blobOf(picture(n.asset, n.adj, 'full'), 'image/png'));
      return `<image href="${src}" x="${n3(n.x)}" y="${n3(n.y)}" width="${n3(n.w)}" height="${n3(n.h)}" preserveAspectRatio="none"${op}/>`;
    }
    if (n.k === 's') return `<text x="${n.x}" y="${n.y}" font-family="system-ui, sans-serif" font-size="${n3(n.size)}" font-weight="${n.wt}"${n.a ? ` transform="rotate(${n3(n.a * 180 / Math.PI)} ${n.x} ${n.y})"` : ''} fill="${n.fill}"${op}>${esc(n.text)}</text>`;
    return `<path d="${n.d}" fill="${paint(n.fill, n.box)}"${n.rule === 'evenodd' ? ' fill-rule="evenodd"' : ''}${n.stroke && n.sw ? ` stroke="${paint(n.stroke, n.box)}" stroke-width="${n3(n.sw)}"${n.dash ? ` stroke-dasharray="${n.dash.map(n3).join(' ')}"` : ''} stroke-linecap="${n.cap || 'butt'}" stroke-linejoin="${n.join || 'miter'}"` : ''}${op}/>`;
  };
  let body = background && page.bg ? `<rect width="${n3(doc.w)}" height="${n3(doc.h)}" fill="${paint(page.bg, [0, 0, doc.w, doc.h])}"/>` : '';
  for (const o of page.objects) {
    if (o.hidden) continue;
    const s = await step(build(o, doc)), words = o.type === 'text' && o.text.trim() ? s.replace('<g', `<g aria-label="${esc(o.text.trim().replace(/\s+/g, ' '))}"`) : s;
    if (o.shadow) { const id = `f${++uid}`; defs.push(`<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="${n3(o.shadow.x)}" dy="${n3(o.shadow.y)}" stdDeviation="${n3(o.shadow.b / 2)}" flood-color="${o.shadow.c}" flood-opacity="${o.shadow.o ?? 0.35}"/></filter>`); body += `<g filter="url(#${id})">${words}</g>`; } else body += words;
  }
  const size = doc.print ? `width="${n3(doc.w / MM)}mm" height="${n3(doc.h / MM)}mm"` : `width="${n3(doc.w)}" height="${n3(doc.h)}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n3(doc.w)} ${n3(doc.h)}" ${size}><title>${esc(doc.name || '')}</title>${defs.length ? `<defs>${defs.join('')}</defs>` : ''}<clipPath id="page"><path d="M0 0H${n3(doc.w)}V${n3(doc.h)}H0Z"/></clipPath><g clip-path="url(#page)">${body}</g></svg>`;
}

// ─── PDF ──────────────────────────────────────────────────────────────────────

const col = c => rgb(c).map(v => n3(v / 255)).join(' ');
function pathOps(d) {
  let out = '', x = 0, y = 0;
  for (const c of parsePath(d)) {
    if (c.type === 'Z') { out += 'h\n'; continue; }
    if (c.type === 'C') out += `${n3(c.x1)} ${n3(c.y1)} ${n3(c.x2)} ${n3(c.y2)} ${n3(c.x)} ${n3(c.y)} c\n`;
    else if (c.type === 'Q') out += `${n3(x + 2 / 3 * (c.x1 - x))} ${n3(y + 2 / 3 * (c.y1 - y))} ${n3(c.x + 2 / 3 * (c.x1 - c.x))} ${n3(c.y + 2 / 3 * (c.y1 - c.y))} ${n3(c.x)} ${n3(c.y)} c\n`;
    else out += `${n3(c.x)} ${n3(c.y)} ${c.type === 'M' ? 'm' : 'l'}\n`;
    x = c.x; y = c.y;
  }
  return out;
}

class Writer {
  constructor(L, pdf) { this.L = L; this.pdf = pdf; this.images = new Map(); this.states = new Map(); }

  async image(canvas, key) {
    if (!this.images.has(key)) this.images.set(key, (async () => {
      const x = canvas.getContext('2d'), p = x.getImageData(0, 0, canvas.width, canvas.height).data;
      let clear = false; for (let i = 3; i < p.length; i += 4) if (p[i] < 255) { clear = true; break; }
      const bytes = new Uint8Array(await (await blobOf(canvas, clear ? 'image/png' : 'image/jpeg', 0.94)).arrayBuffer());
      return (clear ? await this.pdf.embedPng(bytes) : await this.pdf.embedJpg(bytes)).ref;
    })());
    return this.images.get(key);
  }
  alpha(v) {
    const k = n3(v);
    if (!this.states.has(k)) this.states.set(k, this.pdf.context.register(this.pdf.context.obj({ Type: 'ExtGState', ca: k, CA: k })));
    return this.states.get(k);
  }
  shading(p, box, mask = false) {
    const { context: X } = this.pdf, g = gradientLine(p, box), s = p.s.length > 1 ? p.s : [[0, p.s[0][1]], [1, p.s[0][1]]];
    const part = (a, b) => X.obj({ FunctionType: 2, Domain: [0, 1], C0: mask ? [solid(a)] : rgb(a).map(v => v / 255), C1: mask ? [solid(b)] : rgb(b).map(v => v / 255), N: 1 });
    const fns = s.slice(1).map((q, i) => part(s[i][1], q[1]));
    const fn = fns.length === 1 ? fns[0] : X.obj({ FunctionType: 3, Domain: [0, 1], Functions: fns, Bounds: s.slice(1, -1).map(q => q[0]), Encode: fns.flatMap(() => [0, 1]) });
    return X.register(X.obj({ ShadingType: p.t === 'radial' ? 3 : 2, ColorSpace: mask ? 'DeviceGray' : 'DeviceRGB', Coords: p.t === 'radial' ? [g.cx, g.cy, 0, g.cx, g.cy, g.r] : [g.x1, g.y1, g.x2, g.y2], Function: fn, Extend: [true, true] }));
  }

  /** Graphics state that lets a gradient fade out where its colours are see-through. */
  fade(p, box, [x, y, w, h]) {
    const { context: X } = this.pdf, G = X.register(X.flateStream('/S sh\n', { Type: 'XObject', Subtype: 'Form', BBox: [x, y, x + w, y + h], Resources: { Shading: { S: this.shading(p, box, true) } }, Group: { S: 'Transparency', CS: 'DeviceGray' } }));
    return X.register(X.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G } }));
  }

  /** One page of the design as a reusable drawing (form), in units with y pointing down. */
  async form(doc, page, bleed) {
    const X = this.pdf.context, res = { XObject: {}, ExtGState: {}, Shading: {} }, resRef = X.nextRef();
    let n = 0, out = '';
    const name = (kind, ref) => { const k = `${kind[0]}${++n}`; res[kind][k] = ref; return k; };
    const fillWith = (p, box, d, rule) => {
      if (typeof p === 'string') return `${col(p)} rg\n${d}${rule === 'evenodd' ? 'f*' : 'f'}\n`;
      const fade = p.s.some(q => solid(q[1]) < 1) ? `/${name('ExtGState', this.fade(p, box, [box[0] - 1e4, box[1] - 1e4, box[2] + 2e4, box[3] + 2e4]))} gs\n` : '';
      return `q\n${d}${rule === 'evenodd' ? 'W*' : 'W'} n\n${fade}/${name('Shading', this.shading(p, box || [0, 0, 1, 1]))} sh\nQ\n`;
    };
    const step = async (k, a) => {
      if (k.op !== undefined) a *= k.op;
      if (k.k === 'g') {
        let s = 'q\n';
        if (k.m) s += `${k.m.map(v => Math.round(v * 1e5) / 1e5).join(' ')} cm\n`;
        if (k.clip) s += `${pathOps(k.clip)}${k.rule === 'evenodd' ? 'W*' : 'W'} n\n`;
        for (const c of k.kids) s += await step(c, a);
        return `${s}Q\n`;
      }
      let s = a < 1 ? `q\n/${name('ExtGState', this.alpha(a))} gs\n` : '';
      if (k.k === 'i') {
        const c = picture(k.asset, k.adj, 'full'), ref = await this.image(c, `${k.asset.id}${JSON.stringify(k.adj || '')}`);
        s += `q\n${n3(k.w)} 0 0 ${n3(-k.h)} ${n3(k.x)} ${n3(k.y + k.h)} cm\n/${name('XObject', ref)} Do\nQ\n`;
      } else {
        const d = pathOps(k.d);
        if (k.fill) s += fillWith(k.fill, k.box, d, k.rule);
        if (k.stroke && k.sw) s += `${col(first(k.stroke))} RG\n${n3(k.sw)} w\n${k.cap === 'round' ? 1 : 0} J\n${{ round: 1, bevel: 2 }[k.join] || 0} j\n[${(k.dash || []).map(n3).join(' ')}] 0 d\n${d}S\n`;
      }
      return a < 1 ? `${s}Q\n` : s;
    };
    const B = bleed, W = doc.w, H = doc.h, hasSys = k => k.k === 's' || (k.kids || []).some(hasSys);
    out += `${n3(-B)} ${n3(-B)} ${n3(W + 2 * B)} ${n3(H + 2 * B)} re W n\n`;
    if (page.bg) out += fillWith(page.bg, [0, 0, W, H], `${n3(-B)} ${n3(-B)} ${n3(W + 2 * B)} ${n3(H + 2 * B)} re\n`);
    for (const raw of page.objects) {
      if (raw.hidden) continue;
      const o = B ? intoBleed(raw, doc, B) : raw, node = build(o, doc), picturesOnly = hasSys(node);
      if (o.shadow || picturesOnly) {      // soft shadows and letters from the computer's fonts are written as a picture
        const b = bounds([o]), far = (o.shadow ? o.shadow.b * 2 + Math.hypot(o.shadow.x, o.shadow.y) : 0) + 6 + (o.sw || 0) * 2 + (o.size || 0) * 0.3, r = { x: Math.max(-B, b.x - far), y: Math.max(-B, b.y - far) };
        r.w = Math.min(W + B, b.x + b.w + far) - r.x; r.h = Math.min(H + B, b.y + b.h + far) - r.y;
        if (r.w > 0 && r.h > 0) {
          const k = Math.min(picturesOnly ? 300 / 96 * (doc.print ? 1 : 0.7) : 1.5, 5000 / Math.max(r.w, r.h)), c = makeCanvas(r.w * k, r.h * k), x = c.getContext('2d');
          x.setTransform(k, 0, 0, k, -r.x * k, -r.y * k);
          drawObject(x, o, doc, 'full', { shadowOnly: !picturesOnly });
          out += `q\n${n3(r.w)} 0 0 ${n3(-r.h)} ${n3(r.x)} ${n3(r.y + r.h)} cm\n/${name('XObject', await this.image(c, `s${++n}`))} Do\nQ\n`;
        }
        if (picturesOnly) continue;
      }
      if (node.op < 1 && node.kids.length + (node.kids[0]?.kids?.length || 0) > 1) {      // see-through as a whole, not part by part
        const inner = X.register(X.flateStream(await step({ ...node, op: 1 }, 1), { Type: 'XObject', Subtype: 'Form', BBox: [-B, -B, W + B, H + B], Resources: resRef, Group: { S: 'Transparency', CS: 'DeviceRGB' } }));
        out += `q\n/${name('ExtGState', this.alpha(node.op))} gs\n/${name('XObject', inner)} Do\nQ\n`;
      } else out += await step(node, 1);
    }
    X.assign(resRef, X.obj(res));
    return X.register(X.flateStream(out, { Type: 'XObject', Subtype: 'Form', BBox: [-B, -B, W + B, H + B], Resources: resRef, Group: { S: 'Transparency', CS: 'DeviceRGB' } }));
  }
}

export const PAPERS = { a4: [210, 297, 'A4'], a3: [297, 420, 'A3'], letter: [215.9, 279.4, 'Letter'] };
/** How many copies fit on a sheet and where (in units). */
export function sheetPlan(doc, paper, { margin = 8, gap = 0 } = {}) {
  const fit = (pw, ph) => { const c = Math.floor((pw - 2 * margin * MM + gap) / (doc.w + gap)), r = Math.floor((ph - 2 * margin * MM + gap) / (doc.h + gap)); return { pw, ph, c: Math.max(0, c), r: Math.max(0, r) }; };
  const [a, b] = PAPERS[paper].map(v => v * MM), up = fit(a, b), side = fit(b, a), p = side.c * side.r > up.c * up.r ? side : up;
  const x0 = (p.pw - p.c * doc.w - (p.c - 1) * gap) / 2, y0 = (p.ph - p.r * doc.h - (p.r - 1) * gap) / 2;
  return { ...p, count: p.c * p.r, cells: Array.from({ length: p.c * p.r }, (_, i) => ({ x: x0 + (i % p.c) * (doc.w + gap), y: y0 + Math.floor(i / p.c) * (doc.h + gap) })) };
}

/**
 * opts: pages (default all), bleed (mm), marks (cut marks), sheet: { paper, fill: 'same' | 'each', duplex }
 * duplex: odd pages are fronts, even pages backs; backs are mirrored so they meet their fronts.
 */
export async function pdfBytes(doc, { pages = doc.pages, bleed = 0, marks = false, sheet = null, onProgress } = {}) {
  await prepare(doc, pages);
  const L = await pdfLib(), pdf = await L.PDFDocument.create(), W = new Writer(L, pdf), K = 0.75, B = bleed * MM;
  pdf.setTitle(doc.name || 'Design'); pdf.setCreator('Design Studio (editor-free.com)'); pdf.setProducer('editor-free.com');
  const forms = [];
  for (const [i, p] of pages.entries()) { forms.push(await W.form(doc, p, B)); onProgress?.((i + 1) / pages.length * 0.9); if (i % 4 === 3) await new Promise(r => setTimeout(r)); }
  const add = (w, h, content, used, boxes = {}) => {
    const page = pdf.addPage([w * K, h * K]), X = pdf.context;
    page.node.set(L.PDFName.of('Resources'), X.obj({ XObject: used }));
    page.node.set(L.PDFName.of('Contents'), X.register(X.flateStream(`q\n${K} 0 0 ${-K} 0 ${n3(h * K)} cm\n${content}Q\n`)));
    for (const [k, b] of Object.entries(boxes)) page.node.set(L.PDFName.of(k), X.obj(b.map(v => n3(v * K))));
  };
  const cutMarks = (x, y, w, h, off, len) => { let s = '0 0 0 RG\n0.35 w\n[] 0 d\n'; for (const [X, dx] of [[x, -1], [x + w, 1]]) for (const [Y, dy] of [[y, -1], [y + h, 1]]) s += `${n3(X + dx * off)} ${n3(Y)} m ${n3(X + dx * (off + len))} ${n3(Y)} l S\n${n3(X)} ${n3(Y + dy * off)} m ${n3(X)} ${n3(Y + dy * (off + len))} l S\n`; return s; };
  if (sheet) {
    const gap = B * 2, plan = sheetPlan(doc, sheet.paper, { margin: marks ? 8 : 5, gap });
    if (!plan.count) throw new Error('too large for the sheet');
    const sides = sheet.duplex && forms.length > 1 ? [forms.filter((_, i) => i % 2 === 0), forms.filter((_, i) => i % 2 === 1)] : [forms], jobs = [];
    const n = sides[0].length, lists = sheet.fill === 'same' ? times(n, i => times(plan.count, () => i)) : times(Math.ceil(n / plan.count), s => times(Math.min(plan.count, n - s * plan.count), i => s * plan.count + i));
    for (const list of lists) sides.forEach((side, back) => jobs.push(list.map((i, k) => ({ f: side[i], k, back }))));
    for (const job of jobs) {
      let s = ''; const used = {};
      for (const { f, k, back } of job) {
        if (!f) continue;
        const col_ = k % plan.c, c = plan.cells[back ? k - col_ + (plan.c - 1 - col_) : k], id = `P${forms.indexOf(f)}`;
        used[id] = f;
        s += `q\n1 0 0 1 ${n3(c.x)} ${n3(c.y)} cm\n/${id} Do\nQ\n`;
      }
      if (marks) { // only outside of the designs
        const x0 = plan.cells[0].x, y0 = plan.cells[0].y, last = plan.cells.at(-1), x1 = last.x + doc.w, y1 = last.y + doc.h, o = B + 4, l = 14;
        s += '0 0 0 RG\n0.35 w\n';
        for (let c = 0; c < plan.c; c++) for (const X of [plan.cells[c].x, plan.cells[c].x + doc.w]) s += `${n3(X)} ${n3(y0 - o)} m ${n3(X)} ${n3(y0 - o - l)} l S\n${n3(X)} ${n3(y1 + o)} m ${n3(X)} ${n3(y1 + o + l)} l S\n`;
        for (let r = 0; r < plan.r; r++) for (const Y of [plan.cells[r * plan.c].y, plan.cells[r * plan.c].y + doc.h]) s += `${n3(x0 - o)} ${n3(Y)} m ${n3(x0 - o - l)} ${n3(Y)} l S\n${n3(x1 + o)} ${n3(Y)} m ${n3(x1 + o + l)} ${n3(Y)} l S\n`;
      }
      add(plan.pw, plan.ph, s, used);
    }
  } else {
    for (const f of forms) {
      const m = marks ? 24 : 0, x = B + m, w = doc.w + 2 * x, h = doc.h + 2 * x;
      add(w, h, `q\n1 0 0 1 ${n3(x)} ${n3(x)} cm\n/P Do\nQ\n${marks ? cutMarks(x, x, doc.w, doc.h, B + 3, m - 6) : ''}`, { P: f }, B || m ? { TrimBox: [x, x, x + doc.w, x + doc.h], BleedBox: [m, m, w - m, h - m] } : {});
    }
  }
  onProgress?.(1);
  return pdf.save();
}
const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
