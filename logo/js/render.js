// render.js
// Turns the scene graph into SVG markup. The same code draws the artboard in
// the editor and writes exported files, so the result is exactly what you see.

import { box, outlineD, polygonPoints, starPoints, cornerPx, r2, absolutePath } from './objects.js';
import { pathToD } from './path.js';
import { layoutText, fontDef, font as getFont } from './text.js';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export { esc };

/** Paint value: null, '#hex' or {type:'linear'|'radial', colors:[a,b], angle}. */
export const paintColors = p => (!p ? [] : typeof p === 'string' ? [p] : p.colors || []);
export const firstColor = p => paintColors(p)[0] || null;

function gradientDef(p, id) {
  const stops = (p.colors || []).map((c, i, a) => `<stop offset="${a.length > 1 ? r2(i / (a.length - 1)) : 0}" stop-color="${c}"/>`).join('');
  if (p.type === 'radial') return `<radialGradient id="${id}" cx=".5" cy=".5" r=".5">${stops}</radialGradient>`;
  const a = ((p.angle ?? 90) * Math.PI) / 180, c = Math.cos(a) / 2, s = Math.sin(a) / 2;
  return `<linearGradient id="${id}" x1="${r2(0.5 - c)}" y1="${r2(0.5 - s)}" x2="${r2(0.5 + c)}" y2="${r2(0.5 + s)}">${stops}</linearGradient>`;
}

/** Attribute value for a paint, adding gradient definitions to ctx.defs. */
function paint(p, id, ctx, solidOnly) {
  if (!p) return 'none';
  if (ctx.variant) return ctx.variant;
  if (typeof p === 'string') return p;
  if (solidOnly || !p.colors?.length) return p.colors?.[0] || 'none';
  if (p.colors.length === 1) return p.colors[0];
  ctx.defs.push(gradientDef(p, id));
  return `url(#${id})`;
}

function transformAttr(o, W, H) {
  if (!o.rot && !o.flipX && !o.flipY) return '';
  const b = box(o, W, H);
  const cx = r2(b.x + b.w / 2), cy = r2(b.y + b.h / 2);
  let t = o.rot ? `rotate(${r2(o.rot)} ${cx} ${cy})` : '';
  if (o.flipX || o.flipY) t += `${t ? ' ' : ''}translate(${cx} ${cy}) scale(${o.flipX ? -1 : 1} ${o.flipY ? -1 : 1}) translate(${-cx} ${-cy})`;
  return ` transform="${t}"`;
}

function styleAttrs(o, ctx, { noFill = false } = {}) {
  const W = ctx.W;
  const id = `${ctx.prefix}${o.id}`;
  let s = '';
  const fill = noFill ? 'none' : paint(o.fill, `${id}-f`, ctx);
  s += ` fill="${fill}"`;
  if (o.rule === 'evenodd') s += ' fill-rule="evenodd"';
  if (o.stroke && o.sw > 0) {
    const sw = o.sw * W;
    s += ` stroke="${paint(o.stroke, `${id}-s`, ctx, o.type === 'line')}" stroke-width="${r2(sw)}"`;
    let cap = o.cap;
    if (o.dash === 'dash') s += ` stroke-dasharray="${r2(sw * 3)} ${r2(sw * 2)}"`;
    if (o.dash === 'dot') { s += ` stroke-dasharray="0 ${r2(sw * 2)}"`; cap = 'round'; }
    if (cap && cap !== 'butt') s += ` stroke-linecap="${cap}"`;
    if (o.join && o.join !== 'miter') s += ` stroke-linejoin="${o.join}"`;
    if (o.type === 'text' || o.type === 'curvedText') s += ' paint-order="stroke"';
  }
  if (o.opacity !== undefined && o.opacity < 1) s += ` opacity="${r2(o.opacity)}"`;
  return s;
}

/** SVG markup of one object. ctx: { W, H, defs[], variant, liveText, prefix, editor } */
export function objectSVG(o, ctx) {
  if (o.hidden && !ctx.showHidden) return '';
  const { W, H } = ctx;
  const data = ctx.editor ? ` data-id="${o.id}"` : '';
  const tr = transformAttr(o, W, H);
  const b = box(o, W, H);
  switch (o.type) {
    case 'group': {
      const inner = o.children.map(c => objectSVG(c, ctx)).join('');
      const op = o.opacity !== undefined && o.opacity < 1 ? ` opacity="${r2(o.opacity)}"` : '';
      return `<g${data}${op}>${inner}</g>`;
    }
    case 'rect': {
      const r = Math.min(cornerPx(o, W), b.w / 2, b.h / 2);
      return `<rect${data} x="${r2(b.x)}" y="${r2(b.y)}" width="${r2(b.w)}" height="${r2(b.h)}"${r ? ` rx="${r2(r)}"` : ''}${styleAttrs(o, ctx)}${tr}/>`;
    }
    case 'circle': {
      const rx = b.w / 2, ry = b.h / 2;
      if (Math.abs(rx - ry) < 0.01) return `<circle${data} cx="${r2(b.x + rx)}" cy="${r2(b.y + ry)}" r="${r2(rx)}"${styleAttrs(o, ctx)}${tr}/>`;
      return `<ellipse${data} cx="${r2(b.x + rx)}" cy="${r2(b.y + ry)}" rx="${r2(rx)}" ry="${r2(ry)}"${styleAttrs(o, ctx)}${tr}/>`;
    }
    case 'polygon': case 'star': {
      if (!o.r) {
        const pts = (o.type === 'star' ? starPoints : polygonPoints)(o, b);
        return `<polygon${data} points="${pts.map(p => `${r2(p[0])},${r2(p[1])}`).join(' ')}"${styleAttrs(o, ctx)}${tr}/>`;
      }
      return `<path${data} d="${outlineD(o, W, H)}"${styleAttrs(o, ctx)}${tr}/>`;
    }
    case 'line':
      return `<line${data} x1="${r2(o.x1 * W)}" y1="${r2(o.y1 * H)}" x2="${r2(o.x2 * W)}" y2="${r2(o.y2 * H)}"${styleAttrs(o, ctx, { noFill: true })}/>`;
    case 'path':
      return `<path${data} d="${pathToD(absolutePath(o, W, H))}"${styleAttrs(o, ctx)}${tr}/>`;
    case 'icon':
      return `<path${data} d="${outlineD(o, W, H)}"${styleAttrs(o, ctx)}${tr}/>`;
    case 'text': case 'curvedText': {
      if (ctx.liveText) return liveTextSVG(o, ctx, data, tr);
      const d = outlineD(o, W, H);
      if (d === null) { ctx.pendingFonts = true; return ''; }
      if (!d) return '';
      return `<path${data} d="${d}"${styleAttrs(o, ctx)}${tr}/>`;
    }
    default: return '';
  }
}

// <text> output that stays editable in other programs (needs the font installed there).
function liveTextSVG(o, ctx, data, tr) {
  const { W, H } = ctx;
  const def = fontDef(o.font);
  const size = o.size * W;
  const fam = `font-family="${esc(def.family)}, sans-serif" font-weight="${def.weight}" font-size="${r2(size)}"${o.ls ? ` letter-spacing="${r2(o.ls * size)}"` : ''}`;
  if (o.type === 'curvedText') {
    const f = getFont(o.font);
    const cap = f ? (f.tables.os2?.sCapHeight || f.ascender * 0.7) * size / f.unitsPerEm : size * 0.7;
    const b = box(o, W, H);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const bottom = o.side === 'bottom';
    const R = o.radius * W + (bottom ? cap : 0);
    const pid = `${ctx.prefix}${o.id}-arc`;
    ctx.defs.push(`<path id="${pid}" d="M${r2(cx - R)} ${r2(cy)}A${r2(R)} ${r2(R)} 0 0 ${bottom ? 0 : 1} ${r2(cx + R)} ${r2(cy)}"/>`);
    const rot = o.arc ? ` transform="rotate(${r2(o.arc)} ${r2(cx)} ${r2(cy)})"` : '';
    return `<g${data}${tr}><text ${fam} text-anchor="middle"${styleAttrs(o, ctx)}${rot}><textPath href="#${pid}" startOffset="50%">${esc(o.text)}</textPath></text></g>`;
  }
  const lay = layoutText(o, W);
  const b = box(o, W, H);
  const align = o.align || 'left';
  const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
  const ax = align === 'center' ? b.x + b.w / 2 : align === 'right' ? b.x + b.w : b.x;
  const lines = String(o.text).split('\n');
  const lh = (o.lh || 1.2) * size;
  const tspans = lines.map((line, i) => {
    const base = lay ? lay.lines[i].baseline : i * lh + size * 0.9;
    return `<tspan x="${r2(ax)}" y="${r2(b.y + base)}">${esc(line) || ' '}</tspan>`;
  }).join('');
  return `<text${data} ${fam} text-anchor="${anchor}"${styleAttrs(o, ctx)}${tr}>${tspans}</text>`;
}

export function backgroundSVG(ab, ctx, x = 0, y = 0, w = ab.width, h = ab.height) {
  if (!ab.bgType || ab.bgType === 'transparent') return '';
  const p = ab.bgType === 'solid' ? ab.bgColors[0] : { type: ab.bgType, colors: ab.bgColors, angle: ab.bgAngle };
  const fill = ctx.bgVariant || paint(p, `${ctx.prefix}bg`, { ...ctx, variant: null });
  return `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" fill="${fill}"/>`;
}

/**
 * Complete SVG document.
 * opts: variant (null | colour for one-colour versions), background (bool), liveText (bool),
 *       width/height (output size, default artboard), padding (fraction of the shorter side),
 *       bgColor (force a solid background), title, metadata (string placed in <metadata>).
 */
export function sceneSVG(doc, opts = {}) {
  const ab = doc.artboard;
  const W = ab.width, H = ab.height;
  const ctx = { W, H, defs: [], variant: opts.variant || null, liveText: !!opts.liveText, prefix: opts.prefix || '' };
  const content = doc.objects.map(o => objectSVG(o, ctx)).join('');
  const outW = opts.width || W, outH = opts.height || H;
  let bg = '';
  if (opts.bgColor) bg = `<rect width="${r2(outW)}" height="${r2(outH)}" fill="${opts.bgColor}"/>`;
  else if (opts.background !== false) bg = backgroundSVG(ab, ctx, 0, 0, outW, outH);
  let body = content;
  if (outW !== W || outH !== H || opts.padding) {
    const pad = (opts.padding || 0) * Math.min(outW, outH);
    const k = Math.min((outW - 2 * pad) / W, (outH - 2 * pad) / H);
    const tx = (outW - W * k) / 2, ty = (outH - H * k) / 2;
    body = `<g transform="translate(${r2(tx)} ${r2(ty)}) scale(${+k.toFixed(6)})">${content}</g>`;
  }
  const head = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(outW)} ${r2(outH)}" width="${r2(outW)}" height="${r2(outH)}">`;
  const title = opts.title ? `<title>${esc(opts.title)}</title>` : '';
  const meta = opts.metadata ? `<metadata>${opts.metadata}</metadata>` : '';
  const defs = ctx.defs.length ? `<defs>${ctx.defs.join('')}</defs>` : '';
  return { svg: `${head}${title}${meta}${defs}${bg}${body}</svg>`, pendingFonts: !!ctx.pendingFonts };
}
