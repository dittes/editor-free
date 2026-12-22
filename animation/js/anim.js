// anim.js
// Movement: easing curves, keyframes and the ready-made in, out and loop animations.

const TAU = Math.PI * 2;
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const bounceOut = p => { const n = 7.5625, d = 2.75; if (p < 1 / d) return n * p * p; if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75; if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375; return n * (p -= 2.625 / d) * p + 0.984375; };

export const EASE = {
  linear: p => p,
  smooth: p => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2),
  in: p => p ** 3,
  out: p => 1 - (1 - p) ** 3,
  back: p => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2,
  bounce: bounceOut,
  elastic: p => (p <= 0 ? 0 : p >= 1 ? 1 : 2 ** (-10 * p) * Math.sin((p * 10 - 0.75) * TAU / 3) + 1),
  hold: () => 0,
};
export const EASINGS = [['smooth', 'Smooth'], ['linear', 'Even speed'], ['in', 'Speed up'], ['out', 'Slow down'], ['back', 'Overshoot'], ['bounce', 'Bounce'], ['elastic', 'Elastic'], ['hold', 'Jump']];

/** What can be animated with keyframes. */
export const PROPS = [['pos', 'Position'], ['scale', 'Size'], ['rot', 'Rotation'], ['opacity', 'Opacity'], ['fill', 'Colour'], ['draw', 'Draw line'], ['blur', 'Blur']];
export const propsOf = l => PROPS.filter(([k]) => (k === 'fill' ? l.type === 'text' || l.type === 'shape' : k === 'draw' ? l.type === 'shape' : true));

const hex = c => { const n = parseInt(c.slice(1, 7), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const toHex = a => `#${a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
function mix(a, b, p) {
  if (typeof a === 'number') return a + (b - a) * p;
  if (Array.isArray(a)) return a.map((v, i) => v + (b[i] - v) * p);
  if (typeof a === 'string' && typeof b === 'string') { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v + (y[i] - v) * p)); }
  return p < 1 ? a : b;
}

const spline = (p0, p1, p2, p3, u) => 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u ** 3);

/** The value of a property at time t (ms since the layer starts). */
export function valueAt(l, prop, t) {
  const k = l.keys?.[prop];
  if (!k?.length) return l[prop];
  if (t <= k[0].t) return k[0].v;
  const last = k.at(-1);
  if (t >= last.t) return last.v;
  let i = 0;
  while (k[i + 1].t <= t) i++;
  const a = k[i], b = k[i + 1], u = (EASE[a.e] || EASE.smooth)((t - a.t) / (b.t - a.t));
  if (prop === 'pos' && l.curve && k.length > 2 && a.e !== 'hold') {
    const p0 = (k[i - 1] || a).v, p3 = (k[i + 2] || b).v;
    return [0, 1].map(d => spline(p0[d], a.v[d], b.v[d], p3[d], u));
  }
  return mix(a.v, b.v, u);
}

/** Set or replace the keyframe at time t. */
export function putKey(l, prop, t, v, e) {
  const list = (l.keys[prop] ||= []), at = list.find(k => Math.abs(k.t - t) < 1);
  if (at) { at.v = v; if (e) at.e = e; } else { const before = list.filter(k => k.t < t).at(-1); list.push({ t, v, e: e || before?.e || 'smooth' }); list.sort((a, b) => a.t - b.t); }
}

// ─── Ready-made animations ────────────────────────────────────────────────────

// c: { l, w, h (size on the canvas), pos, W, H (canvas) }. p runs 0 → 1 while the layer comes in; out plays it backwards.
const E = EASE;
export const ENTER = {
  fade: { name: 'Fade', f: p => ({ op: p }) },
  zoom: { name: 'Zoom', f: p => ({ op: clamp01(p * 2), s: 0.4 + 0.6 * E.out(p) }) },
  pop: { name: 'Pop', f: p => ({ op: clamp01(p * 5), s: Math.max(0.001, E.back(p)) }) },
  rise: { name: 'Rise', f: (p, c) => ({ op: clamp01(p * 1.6), dy: (1 - E.out(p)) * Math.min(c.H * 0.18, c.h * 0.8 + 20) }) },
  flyLeft: { name: 'From the left', f: (p, c) => ({ dx: -(1 - E.out(p)) * (c.pos[0] + c.w / 2) }) },
  flyRight: { name: 'From the right', f: (p, c) => ({ dx: (1 - E.out(p)) * (c.W - c.pos[0] + c.w / 2) }) },
  flyTop: { name: 'From the top', f: (p, c) => ({ dy: -(1 - E.out(p)) * (c.pos[1] + c.h / 2) }) },
  flyBottom: { name: 'From the bottom', f: (p, c) => ({ dy: (1 - E.out(p)) * (c.H - c.pos[1] + c.h / 2) }) },
  drop: { name: 'Drop', f: (p, c) => ({ dy: -(1 - E.bounce(p)) * (c.pos[1] + c.h / 2) }) },
  elastic: { name: 'Elastic', f: p => ({ op: clamp01(p * 6), s: Math.max(0.001, E.elastic(p)) }) },
  spin: { name: 'Spin in', f: p => ({ op: clamp01(p * 3), s: Math.max(0.001, E.out(p)), rot: -(1 - E.out(p)) * 270 }) },
  flip: { name: 'Flip', f: p => ({ op: clamp01(p * 4), sx: Math.max(0.001, Math.sin(E.out(p) * Math.PI / 2)) }) },
  blur: { name: 'Blur', f: (p, c) => ({ op: p, blur: (1 - E.out(p)) * Math.min(c.W, c.H) * 0.05 }) },
  wipe: { name: 'Wipe', f: p => ({ wipe: E.smooth(p) }) },
  draw: { name: 'Draw line', only: 'shape', f: p => ({ draw: E.smooth(p) }) },
  type: { name: 'Typewriter', only: 'text', f: p => ({ ch: (i, n) => ({ op: i < Math.floor(p * (n + 0.999)) ? 1 : 0 }), caret: p }) },
  letters: { name: 'Letters rise', only: 'text', f: (p, c) => ({ ch: (i, n) => { const q = stagger(p, i, n); return { op: q, dy: (1 - E.out(q)) * c.l.size * 0.7 }; } }) },
  lettersPop: { name: 'Letters pop', only: 'text', f: p => ({ ch: (i, n) => { const q = stagger(p, i, n); return { op: clamp01(q * 4), s: Math.max(0.001, E.back(q)) }; } }) },
  lettersFall: { name: 'Letters fall', only: 'text', f: (p, c) => ({ ch: (i, n) => { const q = stagger(p, i, n); return { op: clamp01(q * 3), dy: -(1 - E.bounce(q)) * c.l.size * 1.4, rot: (1 - q) * (i % 2 ? 25 : -25) }; } }) },
};
function stagger(p, i, n) { const share = n > 1 ? 0.65 : 0; return clamp01((p - share * i / Math.max(1, n - 1)) / (1 - share)); }

// u runs 0 → 1 once per round, a is the strength (1 = normal)
const sin = u => Math.sin(u * TAU);
export const LOOP = {
  pulse: { name: 'Pulse', period: 1200, f: (u, a) => ({ s: 1 + 0.08 * a * (0.5 - Math.cos(u * TAU) / 2) }) },
  heartbeat: { name: 'Heartbeat', period: 1200, f: (u, a) => { const b = x => Math.max(0, 1 - Math.abs(u - x) / 0.09); return { s: 1 + a * (0.16 * E.smooth(b(0.12)) + 0.1 * E.smooth(b(0.34))) }; } },
  float: { name: 'Float', period: 2400, f: (u, a, c) => ({ dy: -sin(u) * a * Math.min(c.W, c.H) * 0.025 }) },
  bounce: { name: 'Bounce', period: 800, f: (u, a, c) => { const y = Math.abs(Math.sin(u * Math.PI)), q = Math.max(0, 1 - y * 4); return { dy: -y * a * Math.max(12, c.h * 0.35), sx: 1 + 0.1 * a * q, sy: 1 - 0.1 * a * q, foot: 1 }; } },
  swing: { name: 'Swing', period: 1600, f: (u, a) => ({ rot: sin(u) * 12 * a, top: 1 }) },
  wiggle: { name: 'Wiggle', period: 600, f: (u, a) => ({ rot: sin(u) * 6 * a }) },
  shake: { name: 'Shake', period: 1000, f: (u, a, c) => { const f = u < 0.5 ? Math.sin(u * Math.PI * 2) : 0; return { dx: Math.sin(u * TAU * 8) * f * a * Math.max(6, c.w * 0.05), rot: Math.sin(u * TAU * 8) * f * 4 * a }; } },
  jelly: { name: 'Jelly', period: 1000, f: (u, a) => ({ sx: 1 + 0.1 * a * sin(u), sy: 1 - 0.1 * a * sin(u), foot: 1 }) },
  spin: { name: 'Spin', period: 3000, f: u => ({ rot: u * 360 }) },
  turn: { name: 'Turn', period: 2000, f: u => { const x = Math.cos(u * TAU); return { sx: Math.abs(x) < 0.02 ? 0.02 : x }; } },
  blink: { name: 'Blink', period: 1000, f: u => ({ op: u < 0.5 ? 1 : 0 }) },
  glow: { name: 'Fade in and out', period: 1600, f: (u, a) => ({ op: 1 - Math.min(1, 0.7 * a) * (0.5 - Math.cos(u * TAU) / 2) }) },
  rainbow: { name: 'Rainbow', period: 2400, f: u => ({ hue: u * 360 }) },
  wave: { name: 'Letter wave', only: 'text', period: 1400, f: (u, a, c) => ({ ch: (i, n) => ({ dy: -sin(u - i / Math.max(6, n)) * c.l.size * 0.16 * a }) }) },
  dance: { name: 'Letter dance', only: 'text', period: 900, f: (u, a) => ({ ch: i => ({ rot: sin(u + i * 0.5) * 9 * a, s: 1 + sin(u * 2 + i * 0.37) * 0.05 * a }) }) },
};
export const fits = (def, l) => !def.only || def.only === l.type;

/** A round that fits a whole number of times into the layer, so the loop has no jump. */
export function roundTime(l) {
  const p = l.anim.loop?.period || 1000, len = l.end - l.start;
  return len / Math.max(1, Math.round(len / p));
}

const NONE = { dx: 0, dy: 0, s: 1, sx: 1, sy: 1, rot: 0, op: 1, blur: 0, hue: 0, wipe: 1, draw: 1 };

/** Everything the ready-made animations add to a layer at time t (ms since the layer starts). */
export function modsAt(l, t, c) {
  const a = l.anim || {}, len = l.end - l.start, m = { ...NONE, chars: [] };
  const add = q => {
    if (!q) return;
    m.dx += q.dx || 0; m.dy += q.dy || 0; m.rot += q.rot || 0; m.blur += q.blur || 0; m.hue += q.hue || 0;
    m.s *= q.s ?? 1; m.sx *= q.sx ?? 1; m.sy *= q.sy ?? 1; m.op *= q.op ?? 1; m.draw = Math.min(m.draw, q.draw ?? 1);
    if (q.wipe != null) m.wipe = Math.min(m.wipe, q.wipe);
    if (q.foot) m.foot = true; if (q.top) m.top = true;
    if (q.ch) m.chars.push(q.ch);
    if (q.caret != null && q.caret < 1) m.caret = true;
  };
  const enter = a.in && ENTER[a.in.id], leave = a.out && ENTER[a.out.id], loop = a.loop && LOOP[a.loop.id];
  if (loop && fits(loop, l)) { const r = roundTime(l); add(loop.f((((t % r) + r) % r) / r, a.loop.amt ?? 1, c)); }
  if (enter && fits(enter, l)) { const d = Math.min(a.in.dur, len); if (t < d) add(enter.f(clamp01(t / d), c)); }
  if (leave && fits(leave, l)) { const d = Math.min(a.out.dur, len), left = len - t; if (left < d) add(leave.f(clamp01(left / d), c)); }
  return m;
}

/** True when a layer changes all the time and has to be sampled at the frame rate. */
export const moves = l => !!(l.anim?.in || l.anim?.out || l.anim?.loop) || Object.values(l.keys || {}).some(k => k.length > 1);

export function hueShift(color, deg) {
  if (!deg || !color) return color;
  const [r, g, b] = hex(color).map(v => v / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0, s = 0, l = (max + min) / 2;
  if (d) { s = d / (1 - Math.abs(2 * l - 1)); h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4; }
  if (s < 0.15) { if (l < 0.12 || l > 0.9) l = 0.55; s = 0.85; }      // black, white and grey get a colour
  h = (h * 60 + deg + 720) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const q = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return toHex(q.map(v => (v + m) * 255));
}
