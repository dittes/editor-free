// svgpath.js
// SVG path data helpers: parse any path string into absolute M/L/C/Q/Z
// commands, transform them, measure their bounds and write them back out.

const NUM = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

/** Parse path data into absolute commands [{type, x, y, x1, y1, x2, y2}]. Arcs become cubics. */
export function parsePath(d) {
  const out = [];
  const tokens = String(d || '').match(/[a-df-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lcx = 0, lcy = 0, lqx = 0, lqy = 0, prev = '';
  const num = () => parseFloat(tokens[i++]);
  const isNum = () => i < tokens.length && !/^[a-z]$/i.test(tokens[i]);
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i])) cmd = tokens[i++];
    else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (C) {
      case 'M': {
        x = ox + num(); y = oy + num(); sx = x; sy = y;
        out.push({ type: 'M', x, y });
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L': x = ox + num(); y = oy + num(); out.push({ type: 'L', x, y }); break;
      case 'H': x = (rel ? x : 0) + num(); out.push({ type: 'L', x, y }); break;
      case 'V': y = (rel ? y : 0) + num(); out.push({ type: 'L', x, y }); break;
      case 'C': {
        const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num();
        x = ox + num(); y = oy + num();
        out.push({ type: 'C', x1, y1, x2, y2, x, y }); lcx = x2; lcy = y2;
        break;
      }
      case 'S': {
        const r = /[CS]/i.test(prev);
        const x1 = r ? 2 * x - lcx : x, y1 = r ? 2 * y - lcy : y;
        const x2 = ox + num(), y2 = oy + num();
        x = ox + num(); y = oy + num();
        out.push({ type: 'C', x1, y1, x2, y2, x, y }); lcx = x2; lcy = y2;
        break;
      }
      case 'Q': {
        const x1 = ox + num(), y1 = oy + num();
        x = ox + num(); y = oy + num();
        out.push({ type: 'Q', x1, y1, x, y }); lqx = x1; lqy = y1;
        break;
      }
      case 'T': {
        const r = /[QT]/i.test(prev);
        const x1 = r ? 2 * x - lqx : x, y1 = r ? 2 * y - lqy : y;
        x = ox + num(); y = oy + num();
        out.push({ type: 'Q', x1, y1, x, y }); lqx = x1; lqy = y1;
        break;
      }
      case 'A': {
        const rx = num(), ry = num(), rot = num(), large = num(), sweep = num();
        const ex = ox + num(), ey = oy + num();
        out.push(...arcToCubics(x, y, rx, ry, rot, large, sweep, ex, ey));
        x = ex; y = ey;
        break;
      }
      case 'Z': out.push({ type: 'Z' }); x = sx; y = sy; break;
      default: i++;
    }
    prev = cmd;
    if (C === 'Z' && isNum()) cmd = 'L';
  }
  return out;
}

function arcToCubics(x1, y1, rx, ry, angle, large, sweep, x2, y2) {
  if (!rx || !ry) return [{ type: 'L', x: x2, y: y2 }];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = angle * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const sign = large === sweep ? -1 : 1;
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const co = sign * Math.sqrt(Math.max(0, num / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)));
  const cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  let t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const segs = Math.ceil(Math.abs(dt) / (Math.PI / 2));
  const out = [];
  const step = dt / segs, k = 4 / 3 * Math.tan(step / 4);
  const pt = (t) => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const der = (t) => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  for (let s = 0; s < segs; s++) {
    const a = t1 + s * step, b = a + step;
    const [ax, ay] = pt(a), [bx, by] = pt(b), [dax, day] = der(a), [dbx, dby] = der(b);
    out.push({ type: 'C', x1: ax + k * dax, y1: ay + k * day, x2: bx - k * dbx, y2: by - k * dby, x: bx, y: by });
  }
  return out;
}

/** Apply fn(x, y) => [x, y] to every point. */
export function mapPath(cmds, fn) {
  return cmds.map(c => {
    if (c.type === 'Z') return { type: 'Z' };
    const o = { type: c.type };
    [o.x, o.y] = fn(c.x, c.y);
    if (c.type === 'C' || c.type === 'Q') [o.x1, o.y1] = fn(c.x1, c.y1);
    if (c.type === 'C') [o.x2, o.y2] = fn(c.x2, c.y2);
    return o;
  });
}

/** Apply an affine matrix {a,b,c,d,e,f}. */
export const transformPath = (cmds, m) => mapPath(cmds, (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);

function extrema(p0, p1, p2, p3) {
  // roots of the derivative of a cubic Bézier in one dimension
  const a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * (p0 - 2 * p1 + p2), c = p1 - p0;
  const ts = [];
  if (Math.abs(a) < 1e-12) { if (Math.abs(b) > 1e-12) ts.push(-c / b); }
  else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) { const s = Math.sqrt(disc); ts.push((-b + s) / (2 * a), (-b - s) / (2 * a)); }
  }
  return ts.filter(t => t > 0 && t < 1);
}
const cubicAt = (p0, p1, p2, p3, t) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; };

/** Exact bounding box {x, y, w, h} of the commands, or null when empty. */
export function pathBounds(cmds) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let cx = 0, cy = 0, sx = 0, sy = 0;
  const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  for (const c of cmds) {
    if (c.type === 'M') { cx = sx = c.x; cy = sy = c.y; add(cx, cy); continue; }
    if (c.type === 'Z') { cx = sx; cy = sy; continue; }
    if (c.type === 'L') add(c.x, c.y);
    else {
      const [ax1, ay1, ax2, ay2] = c.type === 'Q'
        ? [cx + 2 / 3 * (c.x1 - cx), cy + 2 / 3 * (c.y1 - cy), c.x + 2 / 3 * (c.x1 - c.x), c.y + 2 / 3 * (c.y1 - c.y)]
        : [c.x1, c.y1, c.x2, c.y2];
      add(c.x, c.y);
      for (const t of extrema(cx, ax1, ax2, c.x)) add(cubicAt(cx, ax1, ax2, c.x, t), cubicAt(cy, ay1, ay2, c.y, t));
      for (const t of extrema(cy, ay1, ay2, c.y)) add(cubicAt(cx, ax1, ax2, c.x, t), cubicAt(cy, ay1, ay2, c.y, t));
    }
    cx = c.x; cy = c.y;
  }
  if (x0 === Infinity) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const f = (n, p) => {
  const v = +n.toFixed(p);
  return Object.is(v, -0) ? '0' : String(v);
};

/** Write commands as compact absolute path data with p decimals. */
export function pathToD(cmds, p = 2) {
  let s = '';
  for (const c of cmds) {
    if (c.type === 'Z') { s += 'Z'; continue; }
    s += c.type;
    if (c.type === 'C') s += `${f(c.x1, p)} ${f(c.y1, p)} ${f(c.x2, p)} ${f(c.y2, p)} `;
    if (c.type === 'Q') s += `${f(c.x1, p)} ${f(c.y1, p)} `;
    s += `${f(c.x, p)} ${f(c.y, p)}`;
  }
  return s.replace(/ -/g, '-');
}

export { NUM };
