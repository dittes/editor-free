// ops.js
// Pure document operations: file format, SVG import, converting to outlines,
// raster export, ICO packing and the ZIP packs (favicons, colour variants, brand kit).

import { sceneSVG, paintColors } from './render.js';
import { outlineD, box, pathFromAbsolute, describe } from './objects.js';
import { parsePath, transformPath, mapPath } from './path.js';
import { FONTS, FAMILIES, fontFor, ensureFonts, fontsUsed, fitText } from './text.js';
import { uid } from './doc.js';
import { fflate } from './lib.js';

// ─── Native file format: an SVG that also carries the editable scene ─────────

const NS = 'https://editor-free.com/logo';

export function serializeDoc(doc) {
  const json = JSON.stringify({ app: 'logostudio', version: 1, artboard: doc.artboard, objects: doc.objects }).replace(/]]>/g, ']]\\u003e');
  return sceneSVG(doc, { metadata: `<logostudio xmlns="${NS}"><![CDATA[${json}]]></logostudio>` }).svg;
}

/** The editable scene stored in an SVG saved by Logo Studio, or null. */
export function readNative(text) {
  const m = /<logostudio[^>]*><!\[CDATA\[([\s\S]*?)\]\]><\/logostudio>/.exec(text);
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]);
    if (data?.app !== 'logostudio' || !data.artboard || !Array.isArray(data.objects)) return null;
    return data;
  } catch { return null; }
}

// ─── Import any SVG as editable objects ───────────────────────────────────────

const SKIP = new Set(['defs', 'clipPath', 'mask', 'symbol', 'title', 'desc', 'metadata', 'style', 'pattern', 'marker', 'linearGradient', 'radialGradient', 'filter', 'script', 'foreignObject']);

function toHex(css) {
  if (!css || css === 'none' || css === 'transparent') return null;
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (!m) return css.startsWith('#') ? css : null;
  const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  if (a === 0) return null;
  return '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
}

function gradientPaint(svgDoc, ref) {
  const id = ref.match(/url\(["']?#([^"')]+)/)?.[1];
  let g = id && svgDoc.getElementById(id);
  if (!g) return null;
  let stopsEl = g;
  for (let k = 0; k < 5 && !stopsEl.querySelector('stop'); k++) {
    const href = stopsEl.getAttribute('href') || stopsEl.getAttribute('xlink:href');
    const next = href && svgDoc.getElementById(href.slice(1));
    if (!next) break;
    stopsEl = next;
  }
  const colors = [...stopsEl.querySelectorAll('stop')].map(s => toHex(getComputedStyle(s).stopColor) || toHex(s.getAttribute('stop-color')) || '#000000');
  if (!colors.length) return null;
  if (colors.length === 1) return colors[0];
  const type = g.tagName.toLowerCase().includes('radial') ? 'radial' : 'linear';
  const num = (a, d) => { const v = g.getAttribute(a); if (v === null) return d; return v.endsWith('%') ? parseFloat(v) / 100 : parseFloat(v); };
  const angle = type === 'linear' ? Math.round(Math.atan2(num('y2', 0) - num('y1', 0), num('x2', 1) - num('x1', 0)) * 180 / Math.PI) : 0;
  return { type, colors: [colors[0], colors[colors.length - 1]], angle };
}

/**
 * Parse an SVG file into { artboard, objects, skipped }. Shapes become editable
 * rectangles, ellipses, lines, paths and text; transforms are applied.
 */
export function importSVG(text) {
  const parsed = new DOMParser().parseFromString(text, 'image/svg+xml');
  const src = parsed.documentElement;
  if (!src || src.nodeName.toLowerCase() !== 'svg' || parsed.querySelector('parsererror')) throw new Error('not-svg');
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:10px;height:10px;overflow:hidden;opacity:0;pointer-events:none';
  const svg = document.importNode(src, true);
  host.append(svg);
  document.body.append(host);
  try {
    let vb = svg.viewBox?.baseVal;
    let W = vb?.width, H = vb?.height, ox = vb?.x || 0, oy = vb?.y || 0;
    if (!W || !H) {
      W = parseFloat(svg.getAttribute('width')) || 0; H = parseFloat(svg.getAttribute('height')) || 0;
      if (!W || !H) { const bb = svg.getBBox(); W = bb.width + bb.x || 1000; H = bb.height + bb.y || 1000; }
      ox = 0; oy = 0;
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    }
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    svg.setAttribute('preserveAspectRatio', 'none');
    // Keep the artboard a sensible editing size, scaling tiny icons (24×24) up
    const k = Math.max(W, H) < 400 ? 1000 / Math.max(W, H) : Math.max(W, H) > 4000 ? 4000 / Math.max(W, H) : 1;
    const AW = Math.round(W * k), AH = Math.round(H * k);
    const rootInv = svg.getScreenCTM().inverse();
    let skipped = 0;

    const style = el => getComputedStyle(el);
    const matrixOf = el => {
      const m = rootInv.multiply(el.getScreenCTM());
      return { a: m.a * k, b: m.b * k, c: m.c * k, d: m.d * k, e: (m.e) * k, f: (m.f) * k };
    };
    const scaleOf = m => Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));

    const paintOf = (val, el) => {
      if (!val || val === 'none') return null;
      if (val.startsWith('url(')) return gradientPaint(parsed, val) || null;
      return toHex(val);
    };

    const common = (el, o, m) => {
      const cs = style(el);
      const fill = paintOf(cs.fill, el);
      const stroke = paintOf(cs.stroke, el);
      const op = parseFloat(cs.opacity || 1) * (stroke ? 1 : parseFloat(cs.fillOpacity || 1));
      o.fill = o.type === 'line' ? null : fill;
      if (stroke && parseFloat(cs.strokeWidth) > 0) {
        o.stroke = stroke;
        o.sw = (parseFloat(cs.strokeWidth) * scaleOf(m)) / AW;
        if (cs.strokeLinecap && cs.strokeLinecap !== 'butt') o.cap = cs.strokeLinecap;
        if (cs.strokeLinejoin && cs.strokeLinejoin !== 'miter') o.join = cs.strokeLinejoin;
        if (cs.strokeDasharray && cs.strokeDasharray !== 'none') o.dash = 'dash';
      }
      if (cs.fillRule === 'evenodd') o.rule = 'evenodd';
      if (op < 0.999) o.opacity = Math.round(op * 100) / 100;
      return o;
    };

    const asPath = (el, cmds, m) => {
      const abs = transformPath(cmds, m);
      if (!abs.length) return null;
      return common(el, { id: uid(), type: 'path', ...pathFromAbsolute(abs, AW, AH) }, m);
    };

    const axisAligned = m => Math.abs(m.b) < 1e-9 && Math.abs(m.c) < 1e-9 && m.a > 0 && m.d > 0;
    // rotation + uniform scale (no skew, no mirror): shapes stay editable shapes with a rotation
    const similar = m => Math.abs(m.a - m.d) < 1e-6 * Math.max(1, Math.abs(m.a)) && Math.abs(m.b + m.c) < 1e-6 * Math.max(1, Math.abs(m.b)) && m.a * m.d - m.b * m.c > 0;
    const rotated = (m, type, x, y, w, h) => {
      const s = Math.hypot(m.a, m.b), cx = x + w / 2, cy = y + h / 2;
      const px = m.a * cx + m.c * cy + m.e, py = m.b * cx + m.d * cy + m.f;
      const W2 = w * s, H2 = h * s;
      return { id: uid(), type, x: (px - W2 / 2) / AW, y: (py - H2 / 2) / AH, w: W2 / AW, h: H2 / AH, rot: Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI * 100) / 100 };
    };
    const n = (el, a) => parseFloat(el.getAttribute(a)) || 0;
    const len = (el, a, rel) => { const v = el.getAttribute(a) || '0'; return v.endsWith('%') ? (parseFloat(v) / 100) * rel : parseFloat(v) || 0; };

    const convert = el => {
      const tag = el.tagName.replace(/^.*:/, '');
      // Inkscape and other programs keep their own notes between the shapes; those have no place on the page
      if (SKIP.has(tag) || !(el instanceof SVGGraphicsElement)) return [];
      const cs = style(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return [];
      if (tag === 'g' || tag === 'a' || tag === 'svg' || tag === 'switch') {
        const kids = [...el.children].flatMap(convert);
        if (kids.length > 1 && tag === 'g') return [{ id: uid(), type: 'group', name: el.getAttribute('id') || undefined, children: kids }];
        return kids;
      }
      const m = matrixOf(el);
      try {
        switch (tag) {
          case 'path': return [asPath(el, parsePath(el.getAttribute('d')), m)].filter(Boolean);
          case 'rect': {
            const x = len(el, 'x', W), y = len(el, 'y', H), w = len(el, 'width', W), h = len(el, 'height', H);
            if (!w || !h) return [];
            const rx = len(el, 'rx', W) || len(el, 'ry', H);
            if (axisAligned(m)) {
              const o = { id: uid(), type: 'rect', x: (m.a * x + m.e) / AW, y: (m.d * y + m.f) / AH, w: (m.a * w) / AW, h: (m.d * h) / AH };
              if (rx) o.r = (rx * m.a) / AW;
              return [common(el, o, m)];
            }
            if (similar(m)) { const o = rotated(m, 'rect', x, y, w, h); if (rx) o.r = (rx * Math.hypot(m.a, m.b)) / AW; return [common(el, o, m)]; }
            return [asPath(el, parsePath(`M${x} ${y}h${w}v${h}h${-w}z`), m)];
          }
          case 'circle': case 'ellipse': {
            const cx = len(el, 'cx', W), cy = len(el, 'cy', H);
            const rx = tag === 'circle' ? len(el, 'r', Math.min(W, H)) : len(el, 'rx', W), ry = tag === 'circle' ? rx : len(el, 'ry', H);
            if (!rx || !ry) return [];
            if (!axisAligned(m) && similar(m)) { const o = rotated(m, 'circle', cx - rx, cy - ry, 2 * rx, 2 * ry); if (rx === ry) delete o.rot; return [common(el, o, m)]; }
            if (axisAligned(m)) return [common(el, { id: uid(), type: 'circle', x: (m.a * (cx - rx) + m.e) / AW, y: (m.d * (cy - ry) + m.f) / AH, w: (2 * rx * m.a) / AW, h: (2 * ry * m.d) / AH }, m)];
            return [asPath(el, parsePath(`M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`), m)];
          }
          case 'line': {
            const p = (x, y) => [(m.a * x + m.c * y + m.e) / AW, (m.b * x + m.d * y + m.f) / AH];
            const [x1, y1] = p(n(el, 'x1'), n(el, 'y1')), [x2, y2] = p(n(el, 'x2'), n(el, 'y2'));
            return [common(el, { id: uid(), type: 'line', x1, y1, x2, y2 }, m)];
          }
          case 'polyline': case 'polygon': {
            const nums = (el.getAttribute('points') || '').match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi)?.map(Number) || [];
            if (nums.length < 4) return [];
            let d = `M${nums[0]} ${nums[1]}`;
            for (let i = 2; i + 1 < nums.length; i += 2) d += `L${nums[i]} ${nums[i + 1]}`;
            if (tag === 'polygon') d += 'Z';
            return [asPath(el, parsePath(d), m)];
          }
          case 'text': {
            const content = el.textContent.replace(/\s+/g, ' ').trim();
            if (!content) return [];
            const bb = el.getBBox();
            const famName = (cs.fontFamily || '').split(',')[0].replace(/["']/g, '').trim().toLowerCase();
            const family = FAMILIES.find(f => f.toLowerCase() === famName) || 'Poppins';
            const def = fontFor(family, parseInt(cs.fontWeight, 10) || 400);
            const size = (parseFloat(cs.fontSize) || 16) * scaleOf(m);
            const cx = m.a * (bb.x + bb.width / 2) + m.c * (bb.y + bb.height / 2) + m.e;
            const cy = m.b * (bb.x + bb.width / 2) + m.d * (bb.y + bb.height / 2) + m.f;
            const o = common(el, { id: uid(), type: 'text', text: content, font: def.id, size: size / AW, ls: 0, align: 'center', x: cx / AW, y: cy / AH, w: 0, h: 0 }, m);
            o._center = [cx / AW, cy / AH];
            return [o];
          }
          default:
            skipped++;
            return [];
        }
      } catch (err) {
        console.warn('SVG import', tag, err);
        skipped++;
        return [];
      }
    };

    const objects = [...svg.children].flatMap(convert);
    return { artboard: { width: AW, height: AH, bgType: 'transparent', bgColors: ['#ffffff', '#f1f5f9'], bgAngle: 90 }, objects, skipped, origin: [ox, oy] };
  } finally {
    host.remove();
  }
}

/** Finish imported text objects once fonts are loaded (measure their boxes). */
export async function finishImportedText(objects, W, H) {
  const texts = [];
  const walk = list => list.forEach(o => { if (o.type === 'text') texts.push(o); if (o.children) walk(o.children); });
  walk(objects);
  if (!texts.length) return;
  await ensureFonts(texts.map(o => o.font));
  for (const o of texts) {
    fitText(o, W, H);
    if (o._center) { o.x = o._center[0] - o.w / 2; o.y = o._center[1] - o.h / 2; delete o._center; }
  }
}

// ─── Outlines ─────────────────────────────────────────────────────────────────

/** A path object with the same look as o (rotation and flips baked in). */
export function toPathObject(o, W, H) {
  const d = outlineD(o, W, H);
  if (!d) return null;
  let cmds = parsePath(d);
  if (o.rot || o.flipX || o.flipY) {
    const b = box(o, W, H);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const r = ((o.rot || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const fx = o.flipX ? -1 : 1, fy = o.flipY ? -1 : 1;
    cmds = mapPath(cmds, (x, y) => {
      const dx = (x - cx) * fx, dy = (y - cy) * fy;
      return [cx + dx * c - dy * s, cy + dx * s + dy * c];
    });
  }
  const p = { id: o.id, type: 'path', name: o.name || (o.text ? String(o.text).slice(0, 40) : undefined), ...pathFromAbsolute(cmds, W, H) };
  for (const k of ['fill', 'stroke', 'sw', 'cap', 'join', 'dash', 'opacity', 'hidden', 'locked']) if (o[k] !== undefined) p[k] = o[k];
  if (o.type === 'line') { p.fill = null; }
  if (o.type === 'text' || o.type === 'curvedText') p.rule = 'nonzero';
  return p;
}

/** Replace every text object (in a tree) by outlines. Returns how many were converted. */
export function outlineTexts(list, W, H) {
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (o.children) n += outlineTexts(o.children, W, H);
    else if (o.type === 'text' || o.type === 'curvedText') {
      const p = toPathObject(o, W, H);
      if (p) { list[i] = p; n++; }
    }
  }
  return n;
}

export function countTexts(list) {
  return list.reduce((n, o) => n + (o.children ? countTexts(o.children) : (o.type === 'text' || o.type === 'curvedText') ? 1 : 0), 0);
}

// ─── Colours ──────────────────────────────────────────────────────────────────

/** Every distinct colour used by the document, most used first. */
export function docColors(doc) {
  const count = new Map();
  const add = c => { if (c && /^#[0-9a-f]{6}$/i.test(c)) { const k = c.toLowerCase(); count.set(k, (count.get(k) || 0) + 1); } };
  for (const o of doc.all()) { paintColors(o.fill).forEach(add); paintColors(o.stroke).forEach(add); }
  if (doc.artboard.bgType !== 'transparent') (doc.artboard.bgType === 'solid' ? [doc.artboard.bgColors[0]] : doc.artboard.bgColors).forEach(add);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
}

// ─── Raster export ────────────────────────────────────────────────────────────

export async function prepare(doc) {
  await ensureFonts(fontsUsed(doc.objects));
}

export function svgToImage(svg) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('The image could not be drawn.')); };
    img.src = url;
  });
}

/**
 * Render the document to an image file.
 * opts: width, height (px), padding (fraction), background (bool), bgColor, variant, format ('png'|'jpeg'|'webp'), quality
 */
export async function rasterize(doc, opts = {}) {
  await prepare(doc);
  const W = Math.max(1, Math.round(opts.width || doc.artboard.width)), H = Math.max(1, Math.round(opts.height || doc.artboard.height));
  const format = opts.format || 'png';
  let bgColor = opts.bgColor;
  if (format === 'jpeg' && !bgColor && (opts.background === false || doc.artboard.bgType === 'transparent')) bgColor = '#ffffff';
  const { svg } = sceneSVG(doc, { width: W, height: H, padding: opts.padding || 0, background: opts.background !== false, bgColor, variant: opts.variant });
  const img = await svgToImage(svg);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  g.drawImage(img, 0, 0, W, H);
  const blob = await new Promise(r => canvas.toBlob(r, `image/${format}`, opts.quality ?? 0.92));
  if (!blob) throw new Error('The image could not be created.');
  return new Uint8Array(await blob.arrayBuffer());
}

/** Size of an image for a target long edge, keeping the artboard's proportions. */
export function fitSize(doc, longEdge) {
  const { width, height } = doc.artboard;
  const k = longEdge / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

// ─── ICO ──────────────────────────────────────────────────────────────────────

/** Pack PNG images into one .ico file (PNG-compressed entries, Windows Vista and later). */
export function packIco(images) {
  const header = 6, entry = 16;
  let offset = header + entry * images.length;
  const total = offset + images.reduce((n, i) => n + i.bytes.length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint16(0, 0, true); v.setUint16(2, 1, true); v.setUint16(4, images.length, true);
  images.forEach((img, k) => {
    const p = header + k * entry;
    out[p] = img.size >= 256 ? 0 : img.size;
    out[p + 1] = img.size >= 256 ? 0 : img.size;
    out[p + 2] = 0; out[p + 3] = 0;
    v.setUint16(p + 4, 1, true);     // colour planes
    v.setUint16(p + 6, 32, true);    // bits per pixel
    v.setUint32(p + 8, img.bytes.length, true);
    v.setUint32(p + 12, offset, true);
    out.set(img.bytes, offset);
    offset += img.bytes.length;
  });
  return out;
}

// ─── Packs ────────────────────────────────────────────────────────────────────

const enc = s => new TextEncoder().encode(s);

export function slug(name) {
  return (String(name || 'logo').replace(/\.[a-z0-9]+$/i, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'logo');
}

/** Square favicon and app icon set. opts: padding, background ('transparent'|colour), appBg (colour for Apple/Android icons), name, onProgress */
export async function faviconPack(doc, opts = {}) {
  const pad = opts.padding ?? 0.08;
  const transparent = !opts.background || opts.background === 'transparent';
  const bg = transparent ? undefined : opts.background;
  const appBg = opts.appBg || bg || '#ffffff';
  const sq = (size, extra = {}) => rasterize(doc, { width: size, height: size, padding: pad, background: !transparent, bgColor: bg, ...extra });
  const files = [];
  const step = (i, n) => opts.onProgress?.(i / n);
  const ico = [];
  const sizes = [16, 32, 48];
  for (let i = 0; i < sizes.length; i++) { ico.push({ size: sizes[i], bytes: await sq(sizes[i]) }); step(i + 1, 9); }
  files.push({ name: 'favicon.ico', bytes: packIco(ico) });
  files.push({ name: 'favicon-16x16.png', bytes: ico[0].bytes });
  files.push({ name: 'favicon-32x32.png', bytes: ico[1].bytes });
  files.push({ name: 'apple-touch-icon.png', bytes: await sq(180, { padding: Math.max(pad, 0.1), bgColor: appBg, background: true }) }); step(5, 9);
  files.push({ name: 'android-chrome-192x192.png', bytes: await sq(192, { padding: Math.max(pad, 0.1), bgColor: appBg, background: true }) }); step(6, 9);
  files.push({ name: 'android-chrome-512x512.png', bytes: await sq(512, { padding: Math.max(pad, 0.1), bgColor: appBg, background: true }) }); step(7, 9);
  files.push({ name: 'icon-maskable-512x512.png', bytes: await sq(512, { padding: 0.2, bgColor: appBg, background: true }) }); step(8, 9);
  const s = Math.max(doc.artboard.width, doc.artboard.height);
  files.push({ name: 'icon.svg', bytes: enc(sceneSVG(doc, { width: s, height: s, padding: pad, background: !transparent, bgColor: bg }).svg) });
  const name = opts.name || 'App';
  files.push({ name: 'site.webmanifest', bytes: enc(JSON.stringify({
    name, short_name: name.slice(0, 12),
    icons: [
      { src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    theme_color: appBg, background_color: appBg, display: 'standalone',
  }, null, 2)) });
  files.push({ name: 'favicon-snippet.html', bytes: enc([
    '<link rel="icon" href="/favicon.ico" sizes="48x48">',
    '<link rel="icon" href="/icon.svg" type="image/svg+xml">',
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">',
    '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    '<link rel="manifest" href="/site.webmanifest">',
    '',
  ].join('\n')) });
  step(9, 9);
  return files;
}

export const VARIANTS = [
  { id: 'color', label: 'Full colour', variant: null },
  { id: 'black', label: 'Black', variant: '#000000' },
  { id: 'white', label: 'White', variant: '#ffffff' },
];

/** Full colour, pure black and pure white versions as SVG and PNG. opts: sizes (long edges), background, outline */
export async function colorVariants(doc, opts = {}) {
  const sizes = opts.sizes || [1024];
  const base = opts.base || slug(doc.name);
  const files = [];
  const n = VARIANTS.length * (1 + sizes.length);
  let i = 0;
  for (const v of VARIANTS) {
    const bgOn = v.id === 'color' && opts.background !== false;
    await prepare(doc);
    files.push({ name: `${base}-${v.id}.svg`, bytes: enc(sceneSVG(doc, { variant: v.variant, background: bgOn }).svg) });
    opts.onProgress?.(++i / n);
    for (const size of sizes) {
      const dim = fitSize(doc, size);
      files.push({ name: `${base}-${v.id}-${size}.png`, bytes: await rasterize(doc, { ...dim, variant: v.variant, background: bgOn }) });
      opts.onProgress?.(++i / n);
    }
  }
  return files;
}

/** Everything a brand needs, in folders. */
export async function brandKit(doc, opts = {}) {
  const name = opts.name || doc.name.replace(/\.[a-z0-9]+$/i, '');
  const base = slug(name);
  const files = [];
  const prog = (a, b) => f => opts.onProgress?.(a + (b - a) * f);
  const variants = await colorVariants(doc, { sizes: [512, 1024, 2048], base, background: opts.background, onProgress: prog(0, 0.6) });
  files.push(...variants.map(f => ({ ...f, name: `logo/${f.name}` })));
  const fav = await faviconPack(doc, { padding: 0.08, background: 'transparent', appBg: opts.appBg, name, onProgress: prog(0.6, 0.9) });
  files.push(...fav.map(f => ({ ...f, name: `favicon/${f.name}` })));
  // Social profile picture: the logo centred on a square with the brand colour or white
  const colors = docColors(doc);
  const profileBg = opts.appBg || '#ffffff';
  files.push({ name: `social/${base}-profile-400.png`, bytes: await rasterize(doc, { width: 400, height: 400, padding: 0.16, bgColor: profileBg, background: true }) });
  files.push({ name: `social/${base}-cover-1500x500.png`, bytes: await rasterize(doc, { width: 1500, height: 500, padding: 0.18, bgColor: profileBg, background: true }) });
  opts.onProgress?.(0.96);
  files.push({ name: 'colors/colors.css', bytes: enc(`:root {\n${colors.map((c, i) => `  --brand-${i + 1}: ${c};`).join('\n')}\n}\n`) });
  files.push({ name: 'colors/colors.json', bytes: enc(JSON.stringify(colors.map((c, i) => ({ name: `brand-${i + 1}`, hex: c, rgb: hexToRgb(c) })), null, 2)) });
  files.push({ name: 'colors/palette.svg', bytes: enc(paletteSVG(colors)) });
  files.push({ name: `source/${base}.logo.svg`, bytes: enc(serializeDoc(doc)) });
  files.push({ name: 'README.txt', bytes: enc(opts.readme || '') });
  opts.onProgress?.(1);
  return files;
}

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function paletteSVG(colors) {
  const w = 160;
  const cells = colors.map((c, i) => `<rect x="${i * w}" y="0" width="${w}" height="160" fill="${c}"/><text x="${i * w + 12}" y="190" font-family="sans-serif" font-size="16" fill="#333">${c}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.max(1, colors.length) * w} 210" width="${Math.max(1, colors.length) * w}" height="210"><rect width="100%" height="100%" fill="#fff"/>${cells}</svg>`;
}

export async function zip(files) {
  const { zipSync } = await fflate();
  const entries = {};
  for (const f of files) entries[f.name] = [f.bytes, { level: /\.(png|zip)$/i.test(f.name) ? 0 : 6 }];
  return zipSync(entries);
}

export { describe, FONTS };
