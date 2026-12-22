// otf/glyf.js
// TrueType outlines: decode 'glyf' entries into cubic nodes and encode nodes back to
// quadratic splines. Curves that came from a TrueType font convert back exactly.

import { u16, i16, u32, Writer } from './sfnt.js';
import { node, collinear, segments, bounds } from '../outline.js';

export function readLoca(loca, long, n) {
  const out = new Uint32Array(n + 1);
  for (let i = 0; i <= n; i++) out[i] = long ? (i * 4 + 4 <= loca.length ? u32(loca, i * 4) : 0) : (i * 2 + 2 <= loca.length ? u16(loca, i * 2) * 2 : 0);
  return out;
}

/** Raw bytes of one glyph → { contours } | { comps:[{gid, m}] } | { empty } */
export function decodeGlyph(b) {
  if (!b || b.length < 10) return { contours: [], comps: [] };
  const nc = i16(b, 0);
  if (nc < 0) return { contours: [], comps: decodeComposite(b) };
  let at = 10;
  const ends = [];
  for (let i = 0; i < nc; i++, at += 2) ends.push(u16(b, at));
  at += 2 + u16(b, at);
  const n = nc ? ends[nc - 1] + 1 : 0, flags = new Uint8Array(n);
  for (let i = 0; i < n;) {
    const fl = b[at++];
    flags[i++] = fl;
    if (fl & 8) { let r = b[at++]; while (r-- && i < n) flags[i++] = fl; }
  }
  const xs = new Array(n), ys = new Array(n);
  let v = 0;
  for (let i = 0; i < n; i++) { const fl = flags[i]; if (fl & 2) v += fl & 16 ? b[at++] : -b[at++]; else if (!(fl & 16)) { v += i16(b, at); at += 2; } xs[i] = v; }
  v = 0;
  for (let i = 0; i < n; i++) { const fl = flags[i]; if (fl & 4) v += fl & 32 ? b[at++] : -b[at++]; else if (!(fl & 32)) { v += i16(b, at); at += 2; } ys[i] = v; }
  const contours = [];
  let s = 0;
  for (const e of ends) {
    const pts = [];
    for (let i = s; i <= e; i++) pts.push([xs[i], ys[i], flags[i] & 1]);
    s = e + 1;
    if (pts.length > 1) contours.push(quadsToNodes(pts));
  }
  return { contours, comps: [] };
}

function quadsToNodes(pts) {
  // Make implied on-curve points explicit, then raise every quadratic segment to a cubic.
  const full = [];
  pts.forEach((p, i) => {
    full.push(p);
    const q = pts[(i + 1) % pts.length];
    if (!p[2] && !q[2]) full.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 1]);
  });
  const k = full.findIndex(p => p[2]);
  const ring = [...full.slice(k), ...full.slice(0, k)];
  const n = [];
  ring.forEach((p, i) => {
    if (!p[2]) return;
    const nd = node(p[0], p[1]);
    const a = ring[(i + 1) % ring.length], z = ring[(i + ring.length - 1) % ring.length];
    if (!a[2]) { nd.ox = p[0] + 2 / 3 * (a[0] - p[0]); nd.oy = p[1] + 2 / 3 * (a[1] - p[1]); }
    if (!z[2]) { nd.ix = p[0] + 2 / 3 * (z[0] - p[0]); nd.iy = p[1] + 2 / 3 * (z[1] - p[1]); }
    nd.s = collinear(nd);
    n.push(nd);
  });
  return { n };
}

const f2 = (b, o) => i16(b, o) / 16384;
function decodeComposite(b) {
  const out = [];
  let at = 10, fl;
  do {
    fl = u16(b, at);
    const gid = u16(b, at + 2); at += 4;
    let dx = 0, dy = 0;
    if (fl & 1) { dx = i16(b, at); dy = i16(b, at + 2); at += 4; } else { dx = b[at] << 24 >> 24; dy = b[at + 1] << 24 >> 24; at += 2; }
    if (!(fl & 2)) { dx = dy = 0; }          // point matching: rare, treated as no offset
    const m = [1, 0, 0, 1, dx, dy];
    if (fl & 8) { m[0] = m[3] = f2(b, at); at += 2; }
    else if (fl & 0x40) { m[0] = f2(b, at); m[3] = f2(b, at + 2); at += 4; }
    else if (fl & 0x80) { m[0] = f2(b, at); m[1] = f2(b, at + 2); m[2] = f2(b, at + 4); m[3] = f2(b, at + 6); at += 8; }
    if (fl & 0x800) { m[4] *= Math.hypot(m[0], m[1]); m[5] *= Math.hypot(m[2], m[3]); }
    out.push({ gid, m });
  } while (fl & 0x20 && at + 4 <= b.length);
  return out;
}

/** Gids a raw composite glyph refers to (empty for simple glyphs). */
export const componentsOf = b => (b && b.length >= 10 && i16(b, 0) < 0 ? decodeComposite(b).map(c => c.gid) : []);

/** Contours → rings of [x, y, onCurve] with quadratic control points. */
export function toQuadRings(contours, tol = 0.5) {
  const rings = [];
  for (const c of contours) {
    if (c.n.length < 2) continue;
    const pts = [];
    for (const [p0, c1, c2, p3, line] of segments(c)) {
      pts.push([p0[0], p0[1], 1]);
      if (line) continue;
      const q1 = [(3 * c1[0] - p0[0]) / 2, (3 * c1[1] - p0[1]) / 2], q2 = [(3 * c2[0] - p3[0]) / 2, (3 * c2[1] - p3[1]) / 2];
      if (Math.hypot(q1[0] - q2[0], q1[1] - q2[1]) < 0.75) { pts.push([(q1[0] + q2[0]) / 2, (q1[1] + q2[1]) / 2, 0]); continue; }
      const e = Math.sqrt(3) / 36 * Math.hypot(p3[0] - 3 * c2[0] + 3 * c1[0] - p0[0], p3[1] - 3 * c2[1] + 3 * c1[1] - p0[1]);
      const n = Math.max(1, Math.min(16, Math.ceil(Math.cbrt(e / tol))));
      const poly = k => [[-p0[k] + 3 * c1[k] - 3 * c2[k] + p3[k]], [3 * p0[k] - 6 * c1[k] + 3 * c2[k]], [3 * c1[k] - 3 * p0[k]], [p0[k]]].map(a => a[0]);
      const X = poly(0), Y = poly(1);
      const at = (P, t) => ((P[0] * t + P[1]) * t + P[2]) * t + P[3], der = (P, t) => (3 * P[0] * t + 2 * P[1]) * t + P[2];
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n, h = (t1 - t0) / 3;
        // best single quadratic for this piece: average of the two one-sided controls
        const mid = P => { const a = at(P, t0), b = at(P, t1), ca = a + der(P, t0) * h, cb = b - der(P, t1) * h; return (3 * ca - a + 3 * cb - b) / 4; };
        pts.push([mid(X), mid(Y), 0]);
        if (i < n - 1) pts.push([at(X, t1), at(Y, t1), 1]);
      }
    }
    // Drop on-curve points that TrueType implies halfway between two controls.
    const R = pts.map(p => [Math.round(p[0]), Math.round(p[1]), p[2]]);
    const ring = R.filter((p, i) => {
      if (!p[2]) return true;
      const a = R[(i + R.length - 1) % R.length], b = R[(i + 1) % R.length], o = pts[i];
      return a[2] || b[2] || R.length < 4 || Math.abs((a[0] + b[0]) / 2 - o[0]) > 0.51 || Math.abs((a[1] + b[1]) / 2 - o[1]) > 0.51;
    });
    const clean = ring.filter((p, i) => { const q = ring[(i + 1) % ring.length]; return ring.length < 3 || !(p[0] === q[0] && p[1] === q[1] && p[2] && q[2]); });
    if (clean.length > 1) rings.push(clean);
  }
  return rings;
}

export function encodeSimple(contours, tol) {
  const rings = toQuadRings(contours, tol);
  if (!rings.length) return { bytes: new Uint8Array(0), points: 0, contours: 0 };
  const pts = rings.flat();
  const w = new Writer(pts.length * 5 + 40);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  w.i16(rings.length, x0, y0, x1, y1);
  let e = -1;
  for (const r of rings) { e += r.length; w.u16(e); }
  w.u16(0);
  const flags = [], xb = new Writer(pts.length * 2), yb = new Writer(pts.length * 2);
  let px = 0, py = 0;
  pts.forEach((p, i) => {
    let fl = p[2] ? 1 : 0;
    if (!i) fl |= 0x40;   // contours may overlap: tells rasterisers to use non-zero winding
    const dx = p[0] - px, dy = p[1] - py;
    if (!dx) fl |= 16; else if (Math.abs(dx) < 256) { fl |= 2 | (dx > 0 ? 16 : 0); xb.u8(Math.abs(dx)); } else xb.i16(dx);
    if (!dy) fl |= 32; else if (Math.abs(dy) < 256) { fl |= 4 | (dy > 0 ? 32 : 0); yb.u8(Math.abs(dy)); } else yb.i16(dy);
    [px, py] = p; flags.push(fl);
  });
  for (let i = 0; i < flags.length;) {
    let r = 1;
    while (i + r < flags.length && flags[i + r] === flags[i] && r < 256) r++;
    if (r > 2) w.u8(flags[i] | 8, r - 1); else for (let k = 0; k < r; k++) w.u8(flags[i]);
    i += r;
  }
  w.bytes(xb.done()).bytes(yb.done()).pad(2);
  return { bytes: w.done(), points: pts.length, contours: rings.length, box: [x0, y0, x1, y1] };
}

/** comps: [{gid, m}], flat: the resolved contours (for the bounding box). */
export function encodeComposite(comps, flat) {
  const b = bounds(flat) || { x0: 0, y0: 0, x1: 0, y1: 0 }, w = new Writer(64);
  const box = [Math.floor(b.x0), Math.floor(b.y0), Math.ceil(b.x1), Math.ceil(b.y1)];
  w.i16(-1, ...box);
  const f = v => Math.max(-32768, Math.min(32767, Math.round(v * 16384)));
  comps.forEach(({ gid, m }, i) => {
    let fl = 0x2 | 0x1000 | (i < comps.length - 1 ? 0x20 : 0);   // args are offsets, unscaled
    const dx = Math.round(m[4]), dy = Math.round(m[5]), small = Math.abs(dx) < 128 && Math.abs(dy) < 128;
    if (!small) fl |= 1;
    const [a, bb, c, d] = m, plain = Math.abs(a - 1) + Math.abs(d - 1) + Math.abs(bb) + Math.abs(c) < 1e-4;
    if (!plain) fl |= Math.abs(bb) + Math.abs(c) < 1e-4 ? (Math.abs(a - d) < 1e-4 ? 8 : 0x40) : 0x80;
    if (!i) fl |= 0x400;
    w.u16(fl, gid);
    if (small) w.u8(dx & 255, dy & 255); else w.i16(dx, dy);
    if (fl & 8) w.i16(f(a)); else if (fl & 0x40) w.i16(f(a), f(d)); else if (fl & 0x80) w.i16(f(a), f(bb), f(c), f(d));
  });
  w.pad(2);
  return { bytes: w.done(), box };
}

/** Point and contour counts of a raw simple glyph, for 'maxp'. */
export function countRaw(b) {
  if (!b || b.length < 10) return [0, 0];
  const nc = i16(b, 0);
  return nc > 0 ? [u16(b, 10 + 2 * (nc - 1)) + 1, nc] : [0, 0];
}
