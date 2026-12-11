// text.js
// Bundled fonts and text layout. Text is always drawn as glyph outlines
// (opentype.js), so what you see on the artboard is exactly what is exported.

import { opentype, fontUrl } from './lib.js';
import { emit } from './store.js';
import { mapPath, pathToD } from './path.js';

// All fonts are SIL Open Font License (Google Fonts) and cover Czech and Polish.
export const FONTS = [
  { id: 'poppins-400', family: 'Poppins', weight: 400, file: 'Poppins-Regular.ttf', kind: 'Sans' },
  { id: 'poppins-600', family: 'Poppins', weight: 600, file: 'Poppins-SemiBold.ttf', kind: 'Sans' },
  { id: 'poppins-700', family: 'Poppins', weight: 700, file: 'Poppins-Bold.ttf', kind: 'Sans' },
  { id: 'poppins-800', family: 'Poppins', weight: 800, file: 'Poppins-ExtraBold.ttf', kind: 'Sans' },
  { id: 'archivo-900', family: 'Archivo Black', weight: 900, file: 'ArchivoBlack-Regular.ttf', kind: 'Sans' },
  { id: 'krona-400', family: 'Krona One', weight: 400, file: 'KronaOne-Regular.ttf', kind: 'Sans' },
  { id: 'bebas-400', family: 'Bebas Neue', weight: 400, file: 'BebasNeue-Regular.ttf', kind: 'Display' },
  { id: 'righteous-400', family: 'Righteous', weight: 400, file: 'Righteous-Regular.ttf', kind: 'Display' },
  { id: 'audiowide-400', family: 'Audiowide', weight: 400, file: 'Audiowide-Regular.ttf', kind: 'Display' },
  { id: 'bungee-400', family: 'Bungee', weight: 400, file: 'Bungee-Regular.ttf', kind: 'Display' },
  { id: 'blackops-400', family: 'Black Ops One', weight: 400, file: 'BlackOpsOne-Regular.ttf', kind: 'Display' },
  { id: 'monoton-400', family: 'Monoton', weight: 400, file: 'Monoton-Regular.ttf', kind: 'Display' },
  { id: 'abril-400', family: 'Abril Fatface', weight: 400, file: 'AbrilFatface-Regular.ttf', kind: 'Serif' },
  { id: 'dmserif-400', family: 'DM Serif Display', weight: 400, file: 'DMSerifDisplay-Regular.ttf', kind: 'Serif' },
  { id: 'alfaslab-400', family: 'Alfa Slab One', weight: 400, file: 'AlfaSlabOne-Regular.ttf', kind: 'Serif' },
  { id: 'pacifico-400', family: 'Pacifico', weight: 400, file: 'Pacifico-Regular.ttf', kind: 'Script' },
  { id: 'lobster-400', family: 'Lobster', weight: 400, file: 'Lobster-Regular.ttf', kind: 'Script' },
  { id: 'greatvibes-400', family: 'Great Vibes', weight: 400, file: 'GreatVibes-Regular.ttf', kind: 'Script' },
  { id: 'spacemono-400', family: 'Space Mono', weight: 400, file: 'SpaceMono-Regular.ttf', kind: 'Mono' },
  { id: 'spacemono-700', family: 'Space Mono', weight: 700, file: 'SpaceMono-Bold.ttf', kind: 'Mono' },
];

export const FAMILIES = [...new Set(FONTS.map(f => f.family))];
export const fontDef = id => FONTS.find(f => f.id === id) || FONTS[2];
export const familyFonts = family => FONTS.filter(f => f.family === family);
/** The font of `family` closest to `weight`. */
export function fontFor(family, weight = 400) {
  const list = familyFonts(family);
  if (!list.length) return FONTS[2];
  return list.reduce((best, f) => (Math.abs(f.weight - weight) < Math.abs(best.weight - weight) ? f : best), list[0]);
}

const loaded = new Map();   // id -> opentype Font
const pending = new Map();  // id -> Promise
let notifyTimer = 0;

export function ensureFont(id) {
  const def = fontDef(id);
  if (loaded.has(def.id)) return Promise.resolve(loaded.get(def.id));
  if (!pending.has(def.id)) {
    pending.set(def.id, (async () => {
      const [ot, buf] = await Promise.all([opentype(), fetch(fontUrl(def.file)).then(r => { if (!r.ok) throw new Error(`Font ${def.file}`); return r.arrayBuffer(); })]);
      const font = ot.parse(buf);
      loaded.set(def.id, font);
      // also register it for CSS (font picker previews and inline text editing)
      try {
        const face = new FontFace(cssFamily(def.id), buf.slice(0));
        await face.load();
        document.fonts.add(face);
      } catch { /* previews fall back to system fonts */ }
      clearTimeout(notifyTimer);
      notifyTimer = setTimeout(() => emit('fonts'), 0);
      return font;
    })().catch(err => { pending.delete(def.id); throw err; }));
  }
  return pending.get(def.id);
}

export const ensureFonts = ids => Promise.all([...new Set(ids)].map(ensureFont));

/** The parsed font if loaded; otherwise starts loading it and returns null. */
export function font(id) {
  const def = fontDef(id);
  const f = loaded.get(def.id);
  if (!f) ensureFont(def.id).catch(err => console.warn(err));
  return f || null;
}

export const cssFamily = id => `ls-${fontDef(id).id}`;

/** Fonts used anywhere in a list of objects (deep). */
export function fontsUsed(objects) {
  const ids = [];
  const walk = list => list.forEach(o => { if (o.font) ids.push(o.font); if (o.children) walk(o.children); });
  walk(objects);
  return ids;
}

// ─── Straight text ────────────────────────────────────────────────────────────

/**
 * Layout of a text object at a given artboard width W (px).
 * Returns { width, height, lines: [{ x, baseline, width, glyphs: [{glyph, x}] }], size } or null if the font is not loaded yet.
 */
export function layoutText(o, W) {
  const f = font(o.font);
  if (!f) return null;
  const size = o.size * W;
  const lh = (o.lh || 1.2) * size;
  const scale = size / f.unitsPerEm;
  const asc = f.ascender * scale, desc = f.descender * scale;
  const half = (lh - (asc - desc)) / 2;
  const ls = (o.ls || 0);
  const lines = String(o.text ?? '').split('\n').map((line, i) => {
    const glyphs = [];
    let end = f.forEachGlyph(line, 0, 0, size, { kerning: true, letterSpacing: ls }, (glyph, gx) => glyphs.push({ glyph, x: gx }));
    if (line.length) end -= ls * size; // no tracking after the last letter
    return { glyphs, width: Math.max(0, end), baseline: i * lh + half + asc };
  });
  const width = Math.max(size * 0.05, ...lines.map(l => l.width));
  const align = o.align || 'left';
  for (const l of lines) l.x = align === 'center' ? (width - l.width) / 2 : align === 'right' ? width - l.width : 0;
  return { width, height: lines.length * lh, lines, size, lh };
}

/** Path data (artboard px) of a text object, before rotation and flipping. */
export function textPathD(o, W, H) {
  const lay = layoutText(o, W);
  if (!lay) return null;
  const ox = o.x * W, oy = o.y * H;
  let d = '';
  for (const l of lay.lines) {
    for (const g of l.glyphs) {
      const p = g.glyph.getPath(ox + l.x + g.x, oy + l.baseline, lay.size);
      if (p.commands.length) d += pathToD(p.commands, 2);
    }
  }
  return d;
}

/** Keep w/h of a text object in sync with its content. anchor: where the box stays put. */
export function fitText(o, W, H) {
  const lay = layoutText(o, W);
  if (!lay) return false;
  const w = lay.width / W, h = lay.height / H;
  const align = o.align || 'left';
  if (o.w) {
    if (align === 'center') o.x += (o.w - w) / 2;
    else if (align === 'right') o.x += o.w - w;
    o.y += (o.h - h) / 2;
  }
  o.w = w; o.h = h;
  return true;
}

// ─── Text on a circle ─────────────────────────────────────────────────────────
// A curvedText object sits on a circle of radius `radius` (× W) centred in its
// box. side "top" reads clockwise over the top, "bottom" reads left to right
// along the bottom, letters upright, so two of them make a classic badge.

function curvedGlyphs(o, W) {
  const f = font(o.font);
  if (!f) return null;
  const size = o.size * W;
  const scale = size / f.unitsPerEm;
  const ls = o.ls || 0;
  const glyphs = [];
  let end = f.forEachGlyph(String(o.text ?? ''), 0, 0, size, { kerning: true, letterSpacing: ls }, (glyph, gx) => glyphs.push({ glyph, x: gx, adv: glyph.advanceWidth * scale }));
  if (glyphs.length) end -= ls * size;
  const cap = (f.tables.os2?.sCapHeight || f.ascender * 0.7) * scale;
  return { glyphs, total: end, size, cap, asc: f.ascender * scale, desc: f.descender * scale };
}

/** Half the side of the square box around a curved text, in px. */
export function curvedExtent(o, W) {
  const g = curvedGlyphs(o, W);
  const R = o.radius * W;
  if (!g) return R + o.size * W;
  return o.side === 'bottom' ? R + g.cap + Math.max(0, -g.desc) : R + g.asc;
}

export function curvedPathD(o, W, H) {
  const g = curvedGlyphs(o, W);
  if (!g) return null;
  const cx = (o.x + o.w / 2) * W, cy = (o.y + o.h / 2) * H;
  const bottom = o.side === 'bottom';
  const R = o.radius * W + (bottom ? g.cap : 0);
  const offset = ((o.arc || 0) * Math.PI) / 180;
  let d = '';
  for (const gl of g.glyphs) {
    const mid = gl.x + gl.adv / 2;
    const s = (mid - g.total / 2) / Math.max(R, 1);
    const theta = bottom ? Math.PI / 2 - s + offset : -Math.PI / 2 + s + offset;
    const rot = bottom ? theta - Math.PI / 2 : theta + Math.PI / 2;
    const px = cx + R * Math.cos(theta), py = cy + R * Math.sin(theta);
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const p = gl.glyph.getPath(-gl.adv / 2, 0, g.size);
    if (!p.commands.length) continue;
    const cmds = mapPath(p.commands, (x, y) => [px + x * cos - y * sin, py + x * sin + y * cos]);
    d += pathToD(cmds, 2);
  }
  return d;
}

/** Keep the box of a curved text square around its circle, centred where it was. */
export function fitCurved(o, W, H) {
  const half = curvedExtent(o, W);
  const cx = o.x + (o.w || 0) / 2, cy = o.y + (o.h || 0) / 2;
  o.w = (2 * half) / W; o.h = (2 * half) / H;
  o.x = cx - o.w / 2; o.y = cy - o.h / 2;
}

/** Outline glyph commands (artboard px) of any text object, for "convert to path". */
export function textOutlineD(o, W, H) {
  return o.type === 'curvedText' ? curvedPathD(o, W, H) : textPathD(o, W, H);
}
