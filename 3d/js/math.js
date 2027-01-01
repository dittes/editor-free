// math.js
// Small matrix helpers. A part's place in the scene is a 3×3 matrix m (row by row) plus a position p:
// world = m · local + p. Any turning, stretching and mirroring fits into m. No DOM, no three.js.

export const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export const mul = (a, b) => {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return r;
};
export const apply = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export const det = m => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
/** The matrix that undoes m. */
export const inverse = m => { const k = 1 / det(m), [a, b, c, d, e, f, g, h, i] = m; return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map(v => v * k); };
export const diag = (x, y, z) => [x, 0, 0, 0, y, 0, 0, 0, z];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Turn by degrees around an axis (any direction). */
export function turn(axis, deg) {
  const [x, y, z] = unit(axis), a = deg * Math.PI / 180;
  // Quarter turns stay exact, so that a box turned four times is the same box.
  const c = deg % 90 ? Math.cos(a) : Math.round(Math.cos(a)), s = deg % 90 ? Math.sin(a) : Math.round(Math.sin(a)), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}

/** The smallest turn that brings direction a onto direction b. */
export function turnTo(a, b) {
  a = unit(a); b = unit(b);
  const d = dot(a, b);
  if (d > 0.9999999) return I3.slice();
  if (d < -0.9999999) return turn(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]), 180);
  return turn(cross(a, b), Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI);
}

/** Bounding box { min, max } of points (x, y, z, x, …) after m and p; null when there are none. */
export function bounds(pos, m = I3, p = [0, 0, 0]) {
  let a = Infinity, b = Infinity, c = Infinity, d = -Infinity, e = -Infinity, f = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const u = pos[i], v = pos[i + 1], w = pos[i + 2];
    const x = m[0] * u + m[1] * v + m[2] * w, y = m[3] * u + m[4] * v + m[5] * w, z = m[6] * u + m[7] * v + m[8] * w;
    if (x < a) a = x; if (x > d) d = x; if (y < b) b = y; if (y > e) e = y; if (z < c) c = z; if (z > f) f = z;
  }
  return a === Infinity ? null : { min: [a + p[0], b + p[1], c + p[2]], max: [d + p[0], e + p[1], f + p[2]] };
}
export const joinBoxes = list => list.filter(Boolean).reduce((a, b) => (a ? { min: a.min.map((v, i) => Math.min(v, b.min[i])), max: a.max.map((v, i) => Math.max(v, b.max[i])) } : b), null);
export const sizeOf = b => sub(b.max, b.min);
export const centerOf = b => scale(add(b.min, b.max), 0.5);

/** New points: m · v + p. */
export function transformed(pos, m, p) {
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const u = pos[i], v = pos[i + 1], w = pos[i + 2];
    out[i] = m[0] * u + m[1] * v + m[2] * w + p[0];
    out[i + 1] = m[3] * u + m[4] * v + m[5] * w + p[1];
    out[i + 2] = m[6] * u + m[7] * v + m[8] * w + p[2];
  }
  return out;
}
/** Triangles turned around, needed after mirroring. */
export function flipped(idx) {
  const out = new Uint32Array(idx);
  for (let i = 0; i < out.length; i += 3) { const k = out[i + 1]; out[i + 1] = out[i + 2]; out[i + 2] = k; }
  return out;
}
/** A mesh { pos, idx } placed in the scene. */
export const placed = (mesh, m, p) => ({ pos: transformed(mesh.pos, m, p), idx: det(m) < 0 ? flipped(mesh.idx) : mesh.idx });
