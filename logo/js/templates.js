// templates.js
// Starter templates and the generators behind the Monogram Maker and the
// Curved Text Emblem. Every builder returns { artboard, objects } in the
// normal document format, so the result is fully editable.

import { uid } from './doc.js';
import { ensureFonts, fitText, fitCurved, fontsUsed, font } from './text.js';
import { symbolByName } from './symbols.js';
import { t } from './i18n.js';

export const initials = (name, n = 2) => {
  const words = String(name || '').trim().split(/[\s\-_.]+/).filter(Boolean);
  if (!words.length) return 'AB';
  if (words.length === 1) return words[0].slice(0, n).toUpperCase();
  return words.slice(0, n).map(w => [...w][0]).join('').toUpperCase();
};

// Small builder kit working in artboard px.
function kit(W, H) {
  const fx = v => v / W, fy = v => v / H;
  return {
    W, H,
    rect: (x, y, w, h, fill, extra = {}) => ({ id: uid(), type: 'rect', x: fx(x), y: fy(y), w: fx(w), h: fy(h), fill, ...extra, ...(extra.r !== undefined ? { r: extra.r / W } : {}) }),
    circle: (cx, cy, r, fill, extra = {}) => ({ id: uid(), type: 'circle', x: fx(cx - r), y: fy(cy - r), w: fx(2 * r), h: fy(2 * r), fill, ...extra, ...(extra.sw ? { sw: extra.sw / W } : {}) }),
    poly: (type, cx, cy, r, fill, extra = {}) => ({ id: uid(), type, x: fx(cx - r), y: fy(cy - r), w: fx(2 * r), h: fy(2 * r), fill, ...(type === 'polygon' ? { sides: 6 } : { points: 5, inner: 0.45 }), ...extra, ...(extra.sw ? { sw: extra.sw / W } : {}), ...(extra.r !== undefined ? { r: extra.r / W } : {}) }),
    line: (x1, y1, x2, y2, stroke, sw) => ({ id: uid(), type: 'line', x1: fx(x1), y1: fy(y1), x2: fx(x2), y2: fy(y2), stroke, sw: sw / W, cap: 'round', fill: null }),
    async icon(name, cx, cy, size, fill) {
      const s = await symbolByName(name);
      if (!s) return null;
      return { id: uid(), type: 'icon', icon: s.n, d: s.d, vb: 256, ...(s.rule ? { rule: s.rule } : {}), x: fx(cx - size / 2), y: fy(cy - size / 2), w: fx(size), h: fy(size), fill };
    },
    text(text, font, size, fill, cx, cy, extra = {}) {
      const o = { id: uid(), type: 'text', text, font, size: size / W, ls: extra.ls || 0, lh: 1.2, align: 'center', fill, x: 0, y: 0, w: 0, h: 0, ...extra };
      fitText(o, W, H);
      const ax = extra.anchor === 'left' ? cx : extra.anchor === 'right' ? cx - o.w * W : cx - (o.w * W) / 2;
      o.x = ax / W; o.y = (cy - (o.h * H) / 2) / H;
      delete o.anchor;
      if (extra.anchor) o.align = extra.anchor;
      return o;
    },
    /** Shrink a text object until it fits maxW px. */
    fitWidth(o, maxW) {
      if (o.w * W <= maxW) return o;
      const cx = (o.x + o.w / 2) * W, cy = (o.y + o.h / 2) * H;
      o.size *= maxW / (o.w * W);
      fitText(o, W, H);
      const left = o.align === 'left';
      o.x = left ? o.x : (cx - (o.w * W) / 2) / W; o.y = (cy - (o.h * H) / 2) / H;
      return o;
    },
    curved(text, font, size, fill, cx, cy, radius, side, extra = {}) {
      const o = { id: uid(), type: 'curvedText', text, font, size: size / W, ls: extra.ls ?? 0.14, side, radius: radius / W, arc: 0, fill, x: cx / W, y: cy / H, w: 0, h: 0, ...extra };
      fitCurved(o, W, H);
      return o;
    },
  };
}

const ROSE = '#e11d48', INK = '#18181b', SLATE = '#475569', WHITE = '#ffffff';

export const TEMPLATES = [
  {
    id: 'wordmark-bold', kind: 'Wordmark', name: 'Bold wordmark', fonts: ['archivo-900'], size: [1200, 400],
    async build(k, b) {
      const tx = k.fitWidth(k.text(b.name, 'archivo-900', 170, INK, 590, 200, { ls: -0.02 }), 980);
      const dot = k.circle((tx.x + tx.w) * k.W + 34, (tx.y + tx.h) * k.H - 62, 24, ROSE);
      return [tx, dot];
    },
  },
  {
    id: 'wordmark-script', kind: 'Wordmark', name: 'Script with tagline', fonts: ['pacifico-400', 'poppins-600'], size: [1200, 500],
    async build(k, b) {
      return [k.fitWidth(k.text(b.name, 'pacifico-400', 170, ROSE, 600, 210), 1020), k.text(b.tagline.toUpperCase(), 'poppins-600', 34, SLATE, 600, 380, { ls: 0.32 })];
    },
  },
  {
    id: 'wordmark-serif', kind: 'Wordmark', name: 'Classic serif', fonts: ['dmserif-400', 'poppins-400'], size: [1200, 500],
    async build(k, b) {
      const name = k.fitWidth(k.text(b.name, 'dmserif-400', 150, INK, 600, 215), 980);
      const tag = k.text(b.tagline.toUpperCase(), 'poppins-400', 30, SLATE, 600, 360, { ls: 0.4 });
      const tw = tag.w * k.W;
      return [name, k.line(600 - tw / 2 - 120, 360, 600 - tw / 2 - 30, 360, '#a16207', 3), k.line(600 + tw / 2 + 30, 360, 600 + tw / 2 + 120, 360, '#a16207', 3), tag];
    },
  },
  {
    id: 'monogram-circle', kind: 'Monogram', name: 'Circle monogram', fonts: ['poppins-800'], size: [1000, 1000],
    async build(k, b) { return buildMonogramObjects(k, { initials: b.initials, frame: 'circle', font: 'poppins-800', color: ROSE, fg: WHITE }); },
  },
  {
    id: 'monogram-hex', kind: 'Monogram', name: 'Hexagon monogram', fonts: ['krona-400'], size: [1000, 1000],
    async build(k, b) { return buildMonogramObjects(k, { initials: b.initials, frame: 'hexagon', font: 'krona-400', color: '#0f766e', fg: '#0f766e' }); },
  },
  {
    id: 'monogram-square', kind: 'Monogram', name: 'Gradient square', fonts: ['abril-400'], size: [1000, 1000],
    async build(k, b) {
      const objs = buildMonogramObjects(k, { initials: b.initials, frame: 'rounded', font: 'abril-400', color: '#7c3aed', fg: WHITE });
      objs[0].fill = { type: 'linear', colors: ['#7c3aed', '#e11d48'], angle: 45 };
      return objs;
    },
  },
  {
    id: 'emblem-badge', kind: 'Emblem', name: 'Round badge', fonts: ['poppins-700'], size: [1000, 1000],
    async build(k, b) { return buildEmblemObjects(k, { top: b.name, bottom: b.tagline, center: 'star', ring: 'double', color: INK, accent: ROSE }); },
  },
  {
    id: 'emblem-seal', kind: 'Emblem', name: 'Seal', fonts: ['bebas-400', 'poppins-700'], size: [1000, 1000],
    async build(k, b) {
      const burst = await k.icon('burst', 500, 500, 900, '#ca8a04');
      const inner = k.circle(500, 500, 330, WHITE);
      const ring = k.circle(500, 500, 300, null, { stroke: '#ca8a04', sw: 8 });
      const top = k.curved(b.name.toUpperCase(), 'poppins-700', 52, '#854d0e', 500, 500, 215, 'top', { ls: 0.18 });
      const mid = k.text(b.initials, 'bebas-400', 220, '#854d0e', 500, 520);
      return [burst, inner, ring, top, mid].filter(Boolean);
    },
  },
  {
    id: 'stacked-leaf', kind: 'Stacked', name: 'Icon above name', fonts: ['poppins-700', 'poppins-400'], size: [1000, 1000],
    async build(k, b) {
      const bg = k.circle(500, 360, 190, '#dcfce7');
      const ic = await k.icon('leaf', 500, 360, 230, '#15803d');
      const name = k.fitWidth(k.text(b.name, 'poppins-700', 110, '#14532d', 500, 670), 860);
      const tag = k.text(b.tagline, 'poppins-400', 40, '#4d7c0f', 500, 770, { ls: 0.06 });
      return [bg, ic, name, tag].filter(Boolean);
    },
  },
  {
    id: 'stacked-mountain', kind: 'Stacked', name: 'Outdoor', fonts: ['bebas-400', 'poppins-600'], size: [1000, 1000],
    async build(k, b) {
      const ring = k.circle(500, 380, 220, null, { stroke: '#1e3a8a', sw: 18 });
      const ic = await k.icon('mountains', 500, 395, 300, '#1e3a8a');
      const name = k.fitWidth(k.text(b.name.toUpperCase(), 'bebas-400', 150, '#1e3a8a', 500, 720, { ls: 0.08 }), 860);
      const tag = k.text(b.tagline.toUpperCase(), 'poppins-600', 32, '#f97316', 500, 820, { ls: 0.3 });
      return [ring, ic, name, tag].filter(Boolean);
    },
  },
  {
    id: 'horizontal-app', kind: 'Horizontal', name: 'Icon and name', fonts: ['poppins-700'], size: [1400, 500],
    async build(k, b) {
      const tile = k.rect(90, 90, 320, 320, { type: 'linear', colors: ['#f43f5e', '#be123c'], angle: 90 }, { r: 80 });
      const ic = await k.icon('lightning', 250, 250, 210, WHITE);
      const name = k.fitWidth(k.text(b.name, 'poppins-700', 150, INK, 480, 250, { anchor: 'left' }), 840);
      return [tile, ic, name].filter(Boolean);
    },
  },
  {
    id: 'horizontal-tech', kind: 'Horizontal', name: 'Tech', fonts: ['spacemono-700'], size: [1400, 500],
    async build(k, b) {
      const hex = k.poly('polygon', 250, 250, 175, '#0f172a', { r: 24 });
      const ic = await k.icon('code', 250, 250, 170, '#22d3ee');
      const name = k.fitWidth(k.text(b.name.toLowerCase(), 'spacemono-700', 130, '#0f172a', 480, 250, { anchor: 'left' }), 860);
      return [hex, ic, name].filter(Boolean);
    },
  },
  {
    id: 'retro-sunset', kind: 'Stacked', name: 'Retro sunset', fonts: ['bebas-400', 'poppins-600'], size: [1000, 1000],
    async build(k, b) {
      const sun = await k.icon('stripes-circle', 500, 380, 480, null);
      if (sun) sun.fill = { type: 'linear', colors: ['#facc15', '#ea580c'], angle: 90 };
      const name = k.fitWidth(k.text(b.name.toUpperCase(), 'bebas-400', 170, '#7c2d12', 500, 750, { ls: 0.06 }), 880);
      const tag = k.text(b.tagline.toUpperCase(), 'poppins-600', 30, '#ea580c', 500, 850, { ls: 0.34 });
      return [sun, name, tag].filter(Boolean);
    },
  },
  {
    id: 'coffee-shield', kind: 'Emblem', name: 'Shield crest', fonts: ['alfaslab-400', 'poppins-600'], size: [1000, 1000],
    async build(k, b) {
      const shield = await k.icon('shield-shape', 500, 430, 640, '#3f2a1d');
      const ic = await k.icon('coffee', 500, 380, 250, '#fde68a');
      const name = k.fitWidth(k.text(b.name.toUpperCase(), 'alfaslab-400', 70, '#fde68a', 500, 580), 420);
      const tag = k.text(b.tagline.toUpperCase(), 'poppins-600', 34, '#3f2a1d', 500, 860, { ls: 0.3 });
      return [shield, ic, name, tag].filter(Boolean);
    },
  },
  {
    id: 'app-icon', kind: 'Monogram', name: 'App icon', fonts: [], size: [1024, 1024],
    async build(k) {
      const tile = k.rect(0, 0, 1024, 1024, { type: 'linear', colors: ['#fb7185', '#9f1239'], angle: 135 }, { r: 230 });
      const ic = await k.icon('rocket', 512, 512, 560, WHITE);
      return [tile, ic].filter(Boolean);
    },
  },
  {
    id: 'neon-word', kind: 'Wordmark', name: 'Neon', fonts: ['monoton-400'], size: [1200, 400],
    async build(k, b) {
      const bg = k.rect(0, 0, 1200, 400, '#0b0b12');
      const tx = k.fitWidth(k.text(b.name.toUpperCase(), 'monoton-400', 150, { type: 'linear', colors: ['#22d3ee', '#e879f9'], angle: 0 }, 600, 200), 1060);
      return [bg, tx];
    },
  },
];

export const MONO_FRAMES = [
  ['circle', 'Circle'], ['ring', 'Ring'], ['rounded', 'Rounded square'], ['square', 'Square'],
  ['hexagon', 'Hexagon'], ['diamond', 'Diamond'], ['shield', 'Shield'], ['none', 'No frame'],
];

function buildMonogramObjects(k, o) {
  const c = 500 * k.W / 1000;
  const S = Math.min(k.W, k.H);
  const cx = k.W / 2, cy = k.H / 2;
  const R = S * 0.42;
  const out = [];
  const filled = ['circle', 'rounded', 'square', 'diamond', 'shield'].includes(o.frame);
  const fg = filled ? o.fg : o.color;
  switch (o.frame) {
    case 'circle': out.push(k.circle(cx, cy, R, o.color)); break;
    case 'ring': out.push(k.circle(cx, cy, R - S * 0.02, null, { stroke: o.color, sw: S * 0.04 })); break;
    case 'rounded': out.push(k.rect(cx - R, cy - R, 2 * R, 2 * R, o.color, { r: R * 0.42 })); break;
    case 'square': out.push(k.rect(cx - R, cy - R, 2 * R, 2 * R, o.color)); break;
    case 'hexagon': out.push(k.poly('polygon', cx, cy, R, null, { stroke: o.color, sw: S * 0.035, join: 'round', r: S * 0.02 })); break;
    case 'diamond': { const d = k.rect(cx - R * 0.72, cy - R * 0.72, R * 1.44, R * 1.44, o.color, { r: R * 0.12 }); d.rot = 45; out.push(d); break; }
    case 'shield': out.push({ id: uid(), type: 'path', x: (cx - R * 0.85) / k.W, y: (cy - R) / k.H, w: (R * 1.7) / k.W, h: (R * 2) / k.H, d: 'M.5 0L1 .13V.47C1 .72.79.91.5 1C.21.91 0 .72 0 .47V.13Z', fill: o.color }); break;
    default: break;
  }
  void c;
  const len = [...(o.initials || '')].length || 1;
  const size = S * (len === 1 ? 0.5 : len === 2 ? 0.4 : 0.3) * (o.frame === 'diamond' ? 0.8 : o.frame === 'hexagon' ? 0.9 : 1);
  const tx = k.text(o.initials || 'AB', o.font, size, fg, cx, cy + (o.frame === 'shield' ? -S * 0.03 : 0), { ls: o.ls ?? 0 });
  k.fitWidth(tx, R * (o.frame === 'none' ? 2 : 1.45));
  out.push(tx);
  return out;
}

export const EMBLEM_RINGS = [['double', 'Double ring'], ['single', 'Single ring'], ['solid', 'Solid disc'], ['dashed', 'Dashed ring']];
export const EMBLEM_CENTERS = [['star', 'Star'], ['initials', 'Initials'], ['coffee', 'Coffee'], ['leaf', 'Leaf'], ['mountains', 'Mountains'], ['anchor', 'Anchor'], ['crown', 'Crown'], ['heart', 'Heart'], ['camera', 'Camera'], ['rocket', 'Rocket']];

async function buildEmblemObjects(k, o) {
  const S = Math.min(k.W, k.H);
  const cx = k.W / 2, cy = k.H / 2;
  const out = [];
  const solid = o.ring === 'solid';
  const ink = solid ? (o.fg || '#ffffff') : o.color;
  if (solid) out.push(k.circle(cx, cy, S * 0.47, o.color));
  if (o.ring === 'double' || o.ring === 'single' || o.ring === 'dashed') {
    const outer = k.circle(cx, cy, S * 0.46, null, { stroke: o.color, sw: S * 0.022 });
    if (o.ring === 'dashed') { outer.dash = 'dash'; outer.sw = (S * 0.014) / k.W; }
    out.push(outer);
  }
  if (o.ring === 'double' || solid) out.push(k.circle(cx, cy, S * 0.3, null, { stroke: solid ? ink : o.color, sw: S * 0.008 }));
  const R = S * 0.33;
  if (o.top) out.push(k.curved(o.top.toUpperCase(), o.font || 'poppins-700', S * 0.062, ink, cx, cy, R, 'top', { ls: 0.16 }));
  if (o.bottom) out.push(k.curved(o.bottom.toUpperCase(), o.font2 || o.font || 'poppins-700', S * 0.045, ink, cx, cy, R, 'bottom', { ls: 0.22 }));
  // little stars between the top and bottom text
  for (const side of [-1, 1]) {
    const st = k.poly('star', cx + side * S * 0.37, cy, S * 0.025, o.accent || ink);
    out.push(st);
  }
  if (o.center === 'initials') out.push(k.fitWidth(k.text(o.initials || 'AB', o.font || 'poppins-700', S * 0.2, o.accent || ink, cx, cy), S * 0.4));
  else {
    const ic = await k.icon(o.center || 'star', cx, cy, S * 0.3, o.accent || ink);
    if (ic) out.push(ic);
  }
  return out;
}

const brandDefaults = b => ({ name: b?.name?.trim() || t('Brand Name'), tagline: b?.tagline?.trim() || t('Est. 2026'), initials: b?.initials || initials(b?.name?.trim() || t('Brand Name')) });

export async function buildTemplate(tpl, brand) {
  const [W, H] = tpl.size;
  await ensureFonts(tpl.fonts.length ? tpl.fonts : ['poppins-700']);
  let objects = await tpl.build(kit(W, H), brandDefaults(brand));
  // text measures itself while being built, so any font the list missed is loaded and the template built again
  const missing = [...new Set(fontsUsed(objects))].filter(id => !font(id));
  if (missing.length) { await ensureFonts(missing); objects = await tpl.build(kit(W, H), brandDefaults(brand)); }
  return { artboard: { width: W, height: H, bgType: 'transparent', bgColors: ['#ffffff', '#f1f5f9'], bgAngle: 90 }, objects };
}

export async function buildMonogram(opts) {
  await ensureFonts([opts.font]);
  const k = kit(1000, 1000);
  return { artboard: { width: 1000, height: 1000, bgType: 'transparent', bgColors: ['#ffffff', '#f1f5f9'], bgAngle: 90 }, objects: buildMonogramObjects(k, opts) };
}

export async function buildEmblem(opts) {
  await ensureFonts([opts.font || 'poppins-700', opts.font2 || opts.font || 'poppins-700']);
  const k = kit(1000, 1000);
  return { artboard: { width: 1000, height: 1000, bgType: 'transparent', bgColors: ['#ffffff', '#f1f5f9'], bgAngle: 90 }, objects: await buildEmblemObjects(k, opts) };
}
