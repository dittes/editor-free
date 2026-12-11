// objects.js
// Geometry of the scene objects: boxes, bounds, moving, scaling, rotating and
// turning shapes into path data. All functions take the artboard size W × H in px.

import { parsePath, mapPath, pathBounds, pathToD } from './path.js';
import { fitText, fitCurved, textOutlineD } from './text.js';

export const TYPE_NAMES = {
  rect: 'Rectangle', circle: 'Ellipse', polygon: 'Polygon', star: 'Star', line: 'Line', path: 'Path',
  icon: 'Icon', text: 'Text', curvedText: 'Curved text', group: 'Group',
};
export const TYPE_ICONS = {
  rect: 'rect', circle: 'ellipse', polygon: 'polygon', star: 'star', line: 'line', path: 'pen',
  icon: 'symbol', text: 'text', curvedText: 'curvedText', group: 'group',
};
export const describe = o => TYPE_NAMES[o.type] || 'Object';

const rad = d => (d * Math.PI) / 180;

/** Unrotated box of an object in px. */
export function box(o, W, H) {
  if (o.type === 'line') {
    const x = Math.min(o.x1, o.x2) * W, y = Math.min(o.y1, o.y2) * H;
    return { x, y, w: Math.abs(o.x2 - o.x1) * W, h: Math.abs(o.y2 - o.y1) * H };
  }
  if (o.type === 'group') return groupBounds(o, W, H);
  return { x: o.x * W, y: o.y * H, w: o.w * W, h: o.h * H };
}

export function center(o, W, H) {
  const b = box(o, W, H);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

/** Corners of the (rotated) box in px. */
export function corners(o, W, H) {
  const b = box(o, W, H);
  const pts = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
  if (!o.rot || o.type === 'group' || o.type === 'line') return pts;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, c = Math.cos(rad(o.rot)), s = Math.sin(rad(o.rot));
  return pts.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
}

/** Axis-aligned bounds of the rotated object in px. */
export function aabb(o, W, H) {
  if (o.type === 'group') return groupBounds(o, W, H);
  const pts = corners(o, W, H);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function unionBounds(list, W, H) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of list) {
    const b = aabb(o, W, H);
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  if (x0 === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function groupBounds(g, W, H) { return unionBounds(g.children || [], W, H); }

/** Does the point (px) hit the object? Uses the rotated box, with a little slack for thin lines. */
export function hitTest(o, px, py, W, H, slack = 4) {
  if (o.type === 'group') return o.children.some(c => !c.hidden && hitTest(c, px, py, W, H, slack));
  if (o.type === 'line') {
    const ax = o.x1 * W, ay = o.y1 * H, bx = o.x2 * W, by = o.y2 * H;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) <= Math.max(slack, (o.sw || 0) * W / 2 + slack / 2);
  }
  const b = box(o, W, H);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const c = Math.cos(rad(-(o.rot || 0))), s = Math.sin(rad(-(o.rot || 0)));
  const lx = cx + (px - cx) * c - (py - cy) * s, ly = cy + (px - cx) * s + (py - cy) * c;
  const pad = Math.max(slack, b.w < 8 || b.h < 8 ? slack * 2 : 0);
  return lx >= b.x - pad && lx <= b.x + b.w + pad && ly >= b.y - pad && ly <= b.y + b.h + pad;
}

// ─── Transforms (all mutate) ──────────────────────────────────────────────────

/** Move by fractions of the artboard. */
export function moveBy(o, du, dv) {
  if (o.type === 'group') { o.children.forEach(c => moveBy(c, du, dv)); return; }
  if (o.type === 'line') { o.x1 += du; o.x2 += du; o.y1 += dv; o.y2 += dv; return; }
  o.x += du; o.y += dv;
}

/** Scale about an anchor (px) by sx, sy. Text keeps its proportions. */
export function scaleAbout(o, ax, ay, sx, sy, W, H) {
  if (o.type === 'group') { o.children.forEach(c => scaleAbout(c, ax, ay, sx, sy, W, H)); return; }
  if (o.type === 'line') {
    o.x1 = (ax + (o.x1 * W - ax) * sx) / W; o.x2 = (ax + (o.x2 * W - ax) * sx) / W;
    o.y1 = (ay + (o.y1 * H - ay) * sy) / H; o.y2 = (ay + (o.y2 * H - ay) * sy) / H;
    if (o.sw) o.sw *= Math.sqrt(Math.abs(sx * sy));
    return;
  }
  const b = box(o, W, H);
  const cx = ax + (b.x + b.w / 2 - ax) * sx, cy = ay + (b.y + b.h / 2 - ay) * sy;
  let w = b.w * Math.abs(sx), h = b.h * Math.abs(sy);
  if (o.type === 'text' || o.type === 'curvedText') {
    const k = Math.min(Math.abs(sx), Math.abs(sy));
    o.size *= k;
    if (o.radius) o.radius *= k;
    w = b.w * k; h = b.h * k;
  } else if (o.rot && Math.abs(Math.abs(sx) - Math.abs(sy)) > 1e-6) {
    // a rotated object scaled unevenly: approximate in its own frame
    const r = rad(o.rot), c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
    w = b.w * (Math.abs(sx) * c + Math.abs(sy) * s); h = b.h * (Math.abs(sy) * c + Math.abs(sx) * s);
  }
  if (o.sw) o.sw *= Math.sqrt(Math.abs(sx * sy));
  if (sx < 0) o.flipX = !o.flipX;
  if (sy < 0) o.flipY = !o.flipY;
  o.x = (cx - w / 2) / W; o.y = (cy - h / 2) / H; o.w = w / W; o.h = h / H;
}

/** Rotate about a point (px) by deg. */
export function rotateAbout(o, px, py, deg, W, H) {
  if (o.type === 'group') { o.children.forEach(c => rotateAbout(c, px, py, deg, W, H)); return; }
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
  const rot = (x, y) => [px + (x - px) * c - (y - py) * s, py + (x - px) * s + (y - py) * c];
  if (o.type === 'line') {
    const [x1, y1] = rot(o.x1 * W, o.y1 * H), [x2, y2] = rot(o.x2 * W, o.y2 * H);
    Object.assign(o, { x1: x1 / W, y1: y1 / H, x2: x2 / W, y2: y2 / H });
    return;
  }
  const b = box(o, W, H);
  const [cx, cy] = rot(b.x + b.w / 2, b.y + b.h / 2);
  o.x = (cx - b.w / 2) / W; o.y = (cy - b.h / 2) / H;
  o.rot = normAngle((o.rot || 0) + deg);
}

export const normAngle = a => { let r = ((a % 360) + 360) % 360; if (r > 180) r -= 360; return Math.round(r * 100) / 100; };

/** Mirror about a vertical (axis 'x') or horizontal line through c (px). */
export function flipAbout(o, axis, c, W, H) {
  if (o.type === 'group') { o.children.forEach(ch => flipAbout(ch, axis, c, W, H)); return; }
  if (o.type === 'line') {
    if (axis === 'x') { o.x1 = (2 * c - o.x1 * W) / W; o.x2 = (2 * c - o.x2 * W) / W; } else { o.y1 = (2 * c - o.y1 * H) / H; o.y2 = (2 * c - o.y2 * H) / H; }
    return;
  }
  const b = box(o, W, H);
  if (axis === 'x') { o.x = (2 * c - (b.x + b.w)) / W; o.flipX = !o.flipX; } else { o.y = (2 * c - (b.y + b.h)) / H; o.flipY = !o.flipY; }
  if (o.rot) o.rot = normAngle(-o.rot);
}

/** Re-measure text boxes after a property change. */
export function refit(o, W, H) {
  if (o.type === 'text') fitText(o, W, H);
  else if (o.type === 'curvedText') fitCurved(o, W, H);
  else if (o.type === 'group') o.children.forEach(c => refit(c, W, H));
}

// ─── Shape outlines ───────────────────────────────────────────────────────────

export function polygonPoints(o, b) {
  const n = Math.max(3, Math.round(o.sides || 6));
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    pts.push([Math.cos(a), Math.sin(a)]);
  }
  return fitPoints(pts, b);
}

export function starPoints(o, b) {
  const n = Math.max(3, Math.round(o.points || 5));
  const inner = o.inner ?? 0.48;
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 ? inner : 1;
    pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return fitPoints(pts, b);
}

// Stretch unit-circle points so the shape fills its box exactly.
function fitPoints(pts, b) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return pts.map(([x, y]) => [b.x + ((x - x0) / (x1 - x0)) * b.w, b.y + ((y - y0) / (y1 - y0)) * b.h]);
}

const ptsD = pts => pts.map((p, i) => `${i ? 'L' : 'M'}${r2(p[0])} ${r2(p[1])}`).join('') + 'Z';
export const r2 = n => { const v = Math.round(n * 100) / 100; return Object.is(v, -0) ? 0 : v; };

/** Rounded polygon path (corner radius r px) through the points. */
function roundedPolyD(pts, r) {
  if (!r) return ptsD(pts);
  const n = pts.length;
  let d = '';
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
    const v1 = [p0[0] - p1[0], p0[1] - p1[1]], v2 = [p2[0] - p1[0], p2[1] - p1[1]];
    const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const a = [p1[0] + (v1[0] / l1) * rr, p1[1] + (v1[1] / l1) * rr];
    const b = [p1[0] + (v2[0] / l2) * rr, p1[1] + (v2[1] / l2) * rr];
    d += `${i ? 'L' : 'M'}${r2(a[0])} ${r2(a[1])}Q${r2(p1[0])} ${r2(p1[1])} ${r2(b[0])} ${r2(b[1])}`;
  }
  return d + 'Z';
}

/** Corner radius of a rect / polygon / star in px. */
export const cornerPx = (o, W) => (o.r || 0) * W;

/** Path data in artboard px for any object (before rotation/flip). Text needs its font loaded. */
export function outlineD(o, W, H) {
  const b = box(o, W, H);
  switch (o.type) {
    case 'rect': {
      const r = Math.min(cornerPx(o, W), b.w / 2, b.h / 2);
      if (!r) return `M${r2(b.x)} ${r2(b.y)}H${r2(b.x + b.w)}V${r2(b.y + b.h)}H${r2(b.x)}Z`;
      const k = 0.5523 * r;
      const x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
      return pathToD(parsePath(`M${x0 + r} ${y0}H${x1 - r}C${x1 - r + k} ${y0} ${x1} ${y0 + r - k} ${x1} ${y0 + r}V${y1 - r}C${x1} ${y1 - r + k} ${x1 - r + k} ${y1} ${x1 - r} ${y1}H${x0 + r}C${x0 + r - k} ${y1} ${x0} ${y1 - r + k} ${x0} ${y1 - r}V${y0 + r}C${x0} ${y0 + r - k} ${x0 + r - k} ${y0} ${x0 + r} ${y0}Z`));
    }
    case 'circle': {
      const rx = b.w / 2, ry = b.h / 2, cx = b.x + rx, cy = b.y + ry, kx = 0.5523 * rx, ky = 0.5523 * ry;
      return pathToD(parsePath(`M${cx} ${cy - ry}C${cx + kx} ${cy - ry} ${cx + rx} ${cy - ky} ${cx + rx} ${cy}C${cx + rx} ${cy + ky} ${cx + kx} ${cy + ry} ${cx} ${cy + ry}C${cx - kx} ${cy + ry} ${cx - rx} ${cy + ky} ${cx - rx} ${cy}C${cx - rx} ${cy - ky} ${cx - kx} ${cy - ry} ${cx} ${cy - ry}Z`));
    }
    case 'polygon': return roundedPolyD(polygonPoints(o, b), cornerPx(o, W));
    case 'star': return roundedPolyD(starPoints(o, b), cornerPx(o, W));
    case 'line': return `M${r2(o.x1 * W)} ${r2(o.y1 * H)}L${r2(o.x2 * W)} ${r2(o.y2 * H)}`;
    case 'path': return pathToD(absolutePath(o, W, H));
    case 'icon': {
      const vb = o.vb || 256;
      return pathToD(mapPath(parsePath(o.d), (x, y) => [b.x + (x / vb) * b.w, b.y + (y / vb) * b.h]));
    }
    case 'text': case 'curvedText': return textOutlineD(o, W, H);
    default: return '';
  }
}

/** Commands of a path object in artboard px. Its d is stored in unit box coordinates. */
export function absolutePath(o, W, H) {
  const b = box(o, W, H);
  return mapPath(parsePath(o.d), (u, v) => [b.x + u * b.w, b.y + v * b.h]);
}

/** Build a path object's geometry from commands in artboard px. */
export function pathFromAbsolute(cmds, W, H) {
  const bb = pathBounds(cmds) || { x: 0, y: 0, w: 1, h: 1 };
  const w = Math.max(bb.w, 0.01), h = Math.max(bb.h, 0.01);
  const d = pathToD(mapPath(cmds, (x, y) => [(x - bb.x) / w, (y - bb.y) / h]), 5);
  return { x: bb.x / W, y: bb.y / H, w: w / W, h: h / H, d };
}

/** Is this object a closed shape (fill makes sense)? */
export const fillable = o => o.type !== 'line';
