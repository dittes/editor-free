// path.js
// Movement along a path: a clip travels along a line while it is shown.
//
//   clip.path = { pts: [[x, y], …], curve, ease, turn, size, start, dur }
//
// The points are distances from the clip's own place (its centre), as fractions of the frame, so moving
// the clip moves its path along. start: seconds after the clip begins, dur: seconds the way takes
// (null: until the clip ends), size: how large the clip is at the end, turn: it points where it goes.
// Preview and export both ask placed() where the clip is.

export const EASES = [['', 'Even'], ['both', 'Soft start and end'], ['in', 'Soft start'], ['out', 'Soft end']];
export const READY_PATHS = [['left', 'In from the left'], ['right', 'In from the right'], ['top', 'In from above'], ['bottom', 'In from below'], ['across', 'Across the picture'], ['arc', 'Arc'], ['wave', 'Wave'], ['circle', 'Circle']];
export const newPath = pts => ({ pts, curve: true, ease: 'both', turn: false, size: 1, start: 0, dur: null });
export const hasPath = c => c.path?.pts?.length > 1;

const STEPS = 20;       // straight pieces per section of a curve
const easeOf = (e, p) => (e === 'both' ? p * p * (3 - 2 * p) : e === 'in' ? p * p : e === 'out' ? p * (2 - p) : p);

/** The centre of a clip without its path, in fractions of the frame. */
export function centreOf(c) {
  const tr = c.transform;
  return c.kind === 'text' ? [tr.x, tr.y] : [tr.x + tr.w / 2, tr.y + tr.h / 2];
}

/** The line through the points, as many short straight pieces: [[x, y, section], …]. aspect: width / height of the frame. */
export function pathLine(path, aspect = 16 / 9) {
  const P = path.pts, n = P.length;
  if (!path.curve || n < 3) return P.map((p, i) => [p[0], p[1], Math.min(i, n - 2)]);
  const dist = (a, b) => Math.sqrt(Math.max(1e-6, Math.hypot((a[0] - b[0]) * aspect, a[1] - b[1])));   // centripetal: no loops at close points
  const closed = Math.hypot((P[0][0] - P[n - 1][0]) * aspect, P[0][1] - P[n - 1][1]) < 1e-3;
  const at = i => (i < 0 ? (closed ? P[n - 2] : null) : i >= n ? (closed ? P[1] : null) : P[i]);
  /** Direction of the curve at point i, per unit of the way there. */
  const slope = (i, k) => {
    const a = at(i - 1), b = P[i], c = at(i + 1);
    if (!a) return (c[k] - b[k]) / dist(b, c);
    if (!c) return (b[k] - a[k]) / dist(a, b);
    const d1 = dist(a, b), d2 = dist(b, c);
    return ((b[k] - a[k]) / d1) * (d2 / (d1 + d2)) + ((c[k] - b[k]) / d2) * (d1 / (d1 + d2));
  };
  const out = [[...P[0], 0]];
  for (let i = 0; i < n - 1; i++) {
    const a = P[i], b = P[i + 1], d = dist(a, b), m = [0, 1].map(k => [slope(i, k) * d, slope(i + 1, k) * d]);
    for (let s = 1; s <= STEPS; s++) {
      const u = s / STEPS, u2 = u * u, u3 = u2 * u;
      out.push([...[0, 1].map(k => (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * m[k][0] + (3 * u2 - 2 * u3) * b[k] + (u3 - u2) * m[k][1]), i]);
    }
  }
  return out;
}

/** The place after the share p (0…1) of the way, at an even pace: {x, y, angle in degrees}. */
export function pointAt(path, p, aspect = 16 / 9) {
  const L = pathLine(path, aspect), len = L.slice(1).map((b, i) => Math.hypot((b[0] - L[i][0]) * aspect, b[1] - L[i][1]));
  let left = Math.max(0, Math.min(1, p)) * len.reduce((s, v) => s + v, 0), i = 0;
  while (i < len.length - 1 && (left > len[i] || len[i] < 1e-9)) left -= len[i++];
  const a = L[i], b = L[i + 1], f = len[i] > 1e-9 ? Math.min(1, left / len[i]) : 0;
  return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, angle: Math.atan2(b[1] - a[1], (b[0] - a[0]) * aspect) * 180 / Math.PI };
}

/** Clip c as it is at time t: itself, or a copy with the place, size and direction that its path gives it. */
export function placed(c, t, aspect) {
  if (!hasPath(c) || !c.transform) return c;
  const path = c.path, local = t - c.timelineStart, whole = (c.outSec - c.inSec) / (c.speed || 1) - path.start;
  const p = easeOf(path.ease, Math.max(0, Math.min(1, (local - path.start) / Math.max(0.01, path.dur ?? whole))));
  const at = pointAt(path, p, aspect), g = 1 + ((path.size ?? 1) - 1) * p, tr = { ...c.transform };
  tr.x += at.x; tr.y += at.y;
  if (path.turn) tr.rotation = (tr.rotation || 0) + at.angle;
  const out = { ...c, transform: tr };
  if (g !== 1) {
    if (c.kind === 'text') { tr.w *= g; out.style = { ...c.style, size: c.style.size * g }; }
    else { tr.x += tr.w * (1 - g) / 2; tr.y += tr.h * (1 - g) / 2; tr.w *= g; tr.h *= g; }
  }
  return out;
}

/** Both halves of a clip that is cut after `cut` of its `dur` seconds go on along the same path at the same pace. */
export function splitPath(left, right, cut, dur) {
  if (!left.path) return;
  const whole = left.path.dur ?? Math.max(0.01, dur - left.path.start);
  left.path = { ...left.path, dur: whole };
  right.path = { ...right.path, dur: whole, start: right.path.start - cut };
}

/** A path from the list above for a clip whose box (x, y, w, h in fractions of the frame) is known. */
export function readyPath(id, box) {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2, fly = pt => ({ ...newPath([pt, [0, 0]]), ease: 'out', dur: 1 });
  const ring = Array.from({ length: 9 }, (_, i) => { const a = i / 8 * 2 * Math.PI - Math.PI / 2; return [Math.cos(a) * 0.17, (Math.sin(a) + 1) * 0.28]; });
  ring[8] = [...ring[0]];
  return {
    left: () => fly([-(cx + box.w / 2), 0]), right: () => fly([1 - cx + box.w / 2, 0]),
    top: () => fly([0, -(cy + box.h / 2)]), bottom: () => fly([0, 1 - cy + box.h / 2]),
    across: () => ({ ...newPath([[-(cx + box.w / 2), 0], [1 - cx + box.w / 2, 0]]), ease: '' }),
    arc: () => newPath([[-0.3, 0.15], [0, -0.15], [0.3, 0.15]]),
    wave: () => newPath([[-0.36, 0], [-0.18, -0.14], [0, 0], [0.18, 0.14], [0.36, 0]]),
    circle: () => ({ ...newPath(ring.map(([x, y]) => [x, y - 0.28])), ease: '' }),
  }[id]();
}

/** A hand-drawn line with only the points it needs. tol: how far it may stray, in heights of the frame. */
export function simplify(pts, aspect, tol = 0.012, most = 16) {
  const far = (p, a, b) => {
    const dx = (b[0] - a[0]) * aspect, dy = b[1] - a[1], l = dx * dx + dy * dy, px = (p[0] - a[0]) * aspect, py = p[1] - a[1];
    const u = l ? Math.max(0, Math.min(1, (px * dx + py * dy) / l)) : 0;
    return Math.hypot(px - u * dx, py - u * dy);
  };
  const go = list => {
    let best = 0, at = 0;
    for (let i = 1; i < list.length - 1; i++) { const d = far(list[i], list[0], list.at(-1)); if (d > best) { best = d; at = i; } }
    return best > tol ? [...go(list.slice(0, at + 1)).slice(0, -1), ...go(list.slice(at))] : [list[0], list.at(-1)];
  };
  const out = go(pts);
  return out.length > most ? simplify(pts, aspect, tol * 1.5, most) : out;
}
