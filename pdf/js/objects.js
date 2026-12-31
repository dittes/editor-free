// objects.js
// DOM rendering and geometry for the objects users place on pages. The same
// renderer draws the main view and the thumbnails; sizes are in % of the page
// and font sizes use the --scale-factor custom property, so nothing depends on zoom.

import { el } from './ui.js';
import { icon } from './icons.js';
import { renderRuns, styleCss, findBreaks } from './rich.js';

export const FONT_CSS = {
  helvetica: 'Helvetica, Arial, "Liberation Sans", "Nimbus Sans", sans-serif',
  times: '"Times New Roman", Times, "Liberation Serif", "Nimbus Roman", serif',
  courier: '"Courier New", Courier, "Liberation Mono", "Nimbus Mono PS", monospace',
};

const pct = v => `${(v * 100).toFixed(4)}%`;
const svgNS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const n = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, v);
  return n;
}

/** Bounding box in page fractions. */
export function bounds(o, page) {
  switch (o.type) {
    case 'line':
    case 'arrow': {
      const pu = ((o.width || 2) * 3 + 4) / page.w, pv = ((o.width || 2) * 3 + 4) / page.h;
      const x = Math.min(o.x1, o.x2) - pu, y = Math.min(o.y1, o.y2) - pv;
      return { x, y, w: Math.abs(o.x2 - o.x1) + 2 * pu, h: Math.abs(o.y2 - o.y1) + 2 * pv };
    }
    case 'ink': {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of o.points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const pu = ((o.width || 2) / 2 + 2) / page.w, pv = ((o.width || 2) / 2 + 2) / page.h;
      return { x: x0 - pu, y: y0 - pv, w: x1 - x0 + 2 * pu, h: y1 - y0 + 2 * pv };
    }
    case 'highlight':
    case 'underline':
    case 'strike': {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const r of o.rects) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    case 'note':
      return { x: o.x, y: o.y, w: 22 / page.w, h: 22 / page.h };
    default:
      return { x: o.x, y: o.y, w: o.w, h: o.h };
  }
}

export function move(o, du, dv) {
  switch (o.type) {
    case 'line': case 'arrow':
      o.x1 += du; o.x2 += du; o.y1 += dv; o.y2 += dv; break;
    case 'ink':
      o.points = o.points.map(([x, y]) => [x + du, y + dv]); break;
    case 'highlight': case 'underline': case 'strike':
      o.rects = o.rects.map(r => ({ ...r, x: r.x + du, y: r.y + dv })); break;
    default:
      o.x += du; o.y += dv;
  }
}

/** Fit an object from bounding box a to bounding box b. */
export function reshape(o, a, b) {
  const sx = a.w ? b.w / a.w : 1, sy = a.h ? b.h / a.h : 1;
  const mapX = x => b.x + (x - a.x) * sx, mapY = y => b.y + (y - a.y) * sy;
  switch (o.type) {
    case 'ink': o.points = o.points.map(([x, y]) => [mapX(x), mapY(y)]); break;
    case 'text': {
      if (o.wrap && Math.abs(sy - 1) < 1e-6) { o.x = b.x; o.w = b.w; break; }
      if (o.wrap) o.w = b.w;
      o.size = Math.max(4, Math.round(o.size * sy * 10) / 10);
      o.x = b.x; o.y = b.y; o.w = b.w; o.h = b.h; break;
    }
    default: o.x = b.x; o.y = b.y; o.w = b.w; o.h = b.h;
  }
}

export const RESIZABLE = new Set(['link', 'field', 'rect', 'ellipse', 'image', 'whiteout', 'redact', 'stamp', 'ink', 'text']);
export const KEEP_RATIO = new Set(['image', 'text', 'stamp']);

/** Build the DOM for an object. `page` gives the page size in points. */
export function renderObject(o, page, { thumb = false, assets = null } = {}) {
  const b = bounds(o, page);
  const node = el(`div.obj.t-${o.type}`, { dataset: { id: o.id } });
  Object.assign(node.style, { left: pct(b.x), top: pct(b.y), width: pct(b.w), height: pct(b.h) });
  if (o.opacity !== undefined && o.opacity < 1 && !['highlight'].includes(o.type)) node.style.opacity = o.opacity;
  const W = b.w * page.w, H = b.h * page.h; // in points

  switch (o.type) {
    case 'rect':
    case 'ellipse': {
      const sw = o.stroke ? (o.width || 2) : 0;
      const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
      const attrs = { fill: o.fill || 'none', stroke: o.stroke || 'none', 'stroke-width': sw };
      if (o.type === 'rect') svg.append(svgEl('rect', { x: sw / 2, y: sw / 2, width: Math.max(0, W - sw), height: Math.max(0, H - sw), ...attrs }));
      else svg.append(svgEl('ellipse', { cx: W / 2, cy: H / 2, rx: Math.max(0, W / 2 - sw / 2), ry: Math.max(0, H / 2 - sw / 2), ...attrs }));
      node.append(svg);
      break;
    }
    case 'line':
    case 'arrow': {
      const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}` });
      const lx = u => (u - b.x) * page.w, ly = v => (v - b.y) * page.h;
      const x1 = lx(o.x1), y1 = ly(o.y1), x2 = lx(o.x2), y2 = ly(o.y2);
      let d = `M${x1} ${y1}L${x2} ${y2}`;
      if (o.type === 'arrow') {
        const ang = Math.atan2(y2 - y1, x2 - x1), len = Math.max(8, (o.width || 2) * 4.5);
        for (const s of [-1, 1]) d += `M${x2} ${y2}L${x2 - len * Math.cos(ang + s * 0.45)} ${y2 - len * Math.sin(ang + s * 0.45)}`;
      }
      svg.append(svgEl('path', { d, stroke: 'transparent', 'stroke-width': Math.max(10, (o.width || 2) + 8), fill: 'none', class: 'hit' }));
      svg.append(svgEl('path', { d, stroke: o.stroke, 'stroke-width': o.width || 2, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      node.append(svg);
      break;
    }
    case 'ink': {
      const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
      const pts = o.points.map(([x, y]) => [(x - b.x) * page.w, (y - b.y) * page.h]);
      svg.append(svgEl('path', { d: smoothPath(pts), stroke: o.stroke, 'stroke-width': o.width || 2, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': null }));
      node.append(svg);
      if (o.opacity < 1) node.style.mixBlendMode = 'multiply';
      break;
    }
    case 'highlight':
    case 'underline':
    case 'strike': {
      for (const r of o.rects) {
        const part = el('div.mark');
        Object.assign(part.style, {
          left: pct((r.x - b.x) / b.w), top: pct((r.y - b.y) / b.h),
          width: pct(r.w / b.w), height: pct(r.h / b.h),
        });
        part.style.setProperty('--c', o.color);
        if (o.type === 'highlight') part.style.opacity = o.opacity ?? 0.45;
        node.append(part);
      }
      break;
    }
    case 'whiteout':
      node.style.background = o.fill || '#fff';
      break;
    case 'redact':
      node.append(el('span.redact-label', 'REDACT'));
      break;
    case 'text': {
      node.classList.add('text-obj');
      Object.assign(node.style, {
        width: o.wrap ? pct(b.w) : 'max-content', height: 'auto', minWidth: '4px',
        whiteSpace: o.wrap ? 'pre-wrap' : '', overflowWrap: o.wrap ? 'break-word' : '',
        lineHeight: o.lh ? String(o.lh) : '',
        fontFamily: FONT_CSS[o.font] || FONT_CSS.helvetica,
        fontSize: `calc(var(--scale-factor) * ${o.size}px)`,
        fontWeight: o.bold ? '700' : '400', fontStyle: o.italic ? 'italic' : 'normal',
        color: o.color, textAlign: o.align || 'left',
        background: o.fill || 'transparent',
      });
      const content = el('div.text-content');
      if (o.wrap) content.style.whiteSpace = 'pre-wrap';
      if (o.runs) {
        Object.assign(content.style, styleCss(o.styles[0], FONT_CSS), {
          // Same letters and widths as in the file: no kerning, no ligatures, no rounding
          fontKerning: 'none', fontVariantLigatures: 'none', textRendering: 'geometricPrecision', hyphens: 'manual',
          fontSynthesis: 'none',
          wordSpacing: o.ws ? `${o.ws}em` : '', letterSpacing: o.ls ? `${o.ls}em` : '',
          textIndent: o.indent ? `calc(var(--scale-factor) * ${o.indent}px)` : '',
          paddingLeft: o.indent < 0 ? `calc(var(--scale-factor) * ${-o.indent}px)` : '',
        });
        renderRuns(o, content, FONT_CSS, el);
      } else content.textContent = o.text;
      if (!o.text) content.append(el('br'));
      node.append(content);
      break;
    }
    case 'stamp': {
      const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
      const bw = Math.max(1.5, H * 0.06), r = Math.min(W, H) * 0.18;
      svg.append(svgEl('rect', { x: bw / 2, y: bw / 2, width: W - bw, height: H - bw, rx: r, ry: r, fill: o.color, 'fill-opacity': 0.08, stroke: o.color, 'stroke-width': bw }));
      const mainSize = H * (o.sub ? 0.42 : 0.55);
      const subSize = H * 0.2;
      const total = mainSize * 0.72 + (o.sub ? subSize * 0.72 + H * 0.08 : 0);
      const top = (H - total) / 2;
      const attrs = { x: W / 2, 'text-anchor': 'middle', fill: o.color, 'font-family': 'Helvetica, Arial, sans-serif', 'font-weight': 700, lengthAdjust: 'spacingAndGlyphs' };
      const main = svgEl('text', { ...attrs, y: top + mainSize * 0.72, 'font-size': mainSize });
      main.textContent = o.text;
      svg.append(main);
      if (o.sub) {
        const sub = svgEl('text', { ...attrs, y: top + mainSize * 0.72 + H * 0.08 + subSize * 0.72, 'font-size': subSize });
        sub.textContent = o.sub;
        svg.append(sub);
      }
      node.append(svg);
      if (!thumb) requestAnimationFrame(() => fitSvgText(svg, W, bw));
      break;
    }
    case 'image': {
      const img = el('img', { src: assets?.get(o.asset)?.url || '', alt: '', draggable: false });
      node.append(img);
      break;
    }
    case 'erase': break;
    case 'link':
      node.append(el('span.link-badge', { html: icon('link', 12) }));
      node.title = o.url || (o.dest ? `→ ${o.dest}` : '');
      break;
    case 'field': {
      node.classList.add(`f-${o.kind}`);
      if (o.kind === 'check') node.innerHTML = icon('checkbox', 14);
      else if (o.kind === 'radio') { node.append(el('span.radio-dot')); node.title = `${o.name}: ${o.value}`; }
      else if (o.kind === 'select') node.append(el('span.field-name', `${o.options?.[0] || o.name}`), el('span.field-caret', { html: icon('chevronDown', 12) }));
      else node.append(el('span.field-name', o.kind === 'sig' ? `✍ ${o.name}` : o.name));
      break;
    }
    case 'note': {
      node.style.setProperty('--c', o.color || '#ffd43b');
      node.innerHTML = icon('note', 24);
      node.title = o.text || '';
      break;
    }
  }
  return node;
}

function fitSvgText(svg, W, bw) {
  for (const t of svg.querySelectorAll('text')) {
    try {
      const len = t.getComputedTextLength();
      const max = W - 4 * bw;
      if (len > max) t.setAttribute('textLength', max);
    } catch { /* not in the DOM */ }
  }
}

export function smoothPath(pts) {
  if (!pts.length) return '';
  if (pts.length < 3) return `M${pts[0][0]} ${pts[0][1]}` + pts.slice(1).map(p => `L${p[0]} ${p[1]}`).join('') + (pts.length === 1 ? `l0.01 0` : '');
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    d += `Q${x0} ${y0} ${(x0 + x1) / 2} ${(y0 + y1) / 2}`;
  }
  const last = pts[pts.length - 1];
  return d + `L${last[0]} ${last[1]}`;
}

/** Cover rectangle for "edit existing text" objects, drawn under the new text. */
export function renderCover(o) {
  const c = o.cover;
  const node = el('div.obj.cover', { dataset: { id: o.id } });
  Object.assign(node.style, { left: pct(c.x), top: pct(c.y), width: pct(c.w), height: pct(c.h), background: c.fill || '#fff' });
  return node;
}

/** Measure a text object in points (at scale 1) so its box matches what the browser draws. */
let measurer = null;
export function measureText(o, page) {
  if (!measurer) {
    measurer = el('div.measure', { style: { position: 'absolute', left: '-10000px', top: '0', visibility: 'hidden', '--scale-factor': '1' } });
    document.body.append(measurer);
  }
  const node = renderObject(o, { w: 1000, h: 1000 });
  node.style.position = 'absolute';
  node.style.left = '0'; node.style.top = '0';
  if (o.wrap && page) node.style.width = `${o.w * page.w}px`;
  measurer.replaceChildren(node);
  const r = node.getBoundingClientRect();
  return { w: r.width, h: r.height, node };
}

/** Size a text object's box to its content (wrapping boxes keep their width). */
export function fitText(o, page) {
  const m = measureText(o, page);
  if (!o.wrap) {
    // Text of the page keeps its centre or right edge while it grows
    if (o.runs && o.w && o.align === 'center') o.x += (o.w - m.w / page.w) / 2;
    if (o.runs && o.w && o.align === 'right') o.x += o.w - m.w / page.w;
    o.w = m.w / page.w;
  }
  o.h = m.h / page.h;
  if (o.runs && o.wrap) o.brk = findBreaks(m.node.querySelector('.text-content'));
}

export function describe(o) {
  return {
    text: 'Text', rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', ink: 'Drawing',
    highlight: 'Highlight', underline: 'Underline', strike: 'Strikethrough', whiteout: 'Whiteout',
    redact: 'Redaction', erase: 'Removed image', link: 'Link', field: 'Form field', stamp: 'Stamp', image: o.signature ? 'Signature' : 'Image', note: 'Note',
  }[o.type] || o.type;
}
