// curves.js
// The tone curve editor of Photo Studio and Drawing Studio: one curve for the brightness and one per colour channel.

import { el, segmented } from './ui.js';
import { t } from './i18n.js';

const LINE = [[0, 0], [1, 1]];
const CHANNELS = [['rgb', 'All'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']];
const INK = { rgb: 'var(--text)', r: '#e03131', g: '#2f9e44', b: '#1c7ed6' };
export const CURVE_PRESETS = [
  ['Straight', null],
  ['More contrast', [[0, 0], [0.25, 0.18], [0.75, 0.83], [1, 1]]],
  ['Less contrast', [[0, 0.06], [0.25, 0.3], [0.75, 0.71], [1, 0.95]]],
  ['Faded', [[0, 0.13], [0.3, 0.31], [0.75, 0.78], [1, 0.94]]],
  ['Lighter', [[0, 0], [0.45, 0.57], [1, 1]]],
  ['Darker', [[0, 0], [0.55, 0.43], [1, 1]]],
];
const isLine = p => p.length === 2 && p.every(([x, y]) => Math.abs(x - y) < 0.004);
let channel = 'rgb';                                  // stays chosen while the panel is rebuilt

/** A tone curve through points [x, y] (0–1, sorted by x) as a table of 256 values. Never overshoots between two points. */
export function curveTable(points) {
  const n = points.length, out = new Float32Array(256);
  const dx = [], m = [], tan = [];
  for (let i = 0; i < n - 1; i++) { dx.push(Math.max(1e-6, points[i + 1][0] - points[i][0])); m.push((points[i + 1][1] - points[i][1]) / dx[i]); }
  for (let i = 0; i < n; i++) tan.push(i === 0 ? m[0] : i === n - 1 ? m[n - 2] : m[i - 1] * m[i] <= 0 ? 0 : 2 / (1 / m[i - 1] + 1 / m[i]));
  for (let v = 0, i = 0; v < 256; v++) {
    const x = v / 255;
    if (x <= points[0][0]) { out[v] = points[0][1] * 255; continue; }
    if (x >= points[n - 1][0]) { out[v] = points[n - 1][1] * 255; continue; }
    while (x > points[i + 1][0]) i++;
    const h = dx[i], u = (x - points[i][0]) / h, u2 = u * u, u3 = u2 * u;
    const y = (2 * u3 - 3 * u2 + 1) * points[i][1] + (u3 - 2 * u2 + u) * h * tan[i] + (3 * u2 - 2 * u3) * points[i + 1][1] + (u3 - u2) * h * tan[i + 1];
    out[v] = Math.max(0, Math.min(1, y)) * 255;
  }
  return out;
}

/** All curves with one of them replaced; null when nothing is left of them. */
export function withCurve(curve, ch, points) {
  const next = { ...(curve || {}) };
  if (!points || isLine(points)) delete next[ch]; else next[ch] = points;
  return Object.keys(next).length ? next : null;
}

/**
 * @param {object} o  get() → adjustments.curve, histogram() → {rgb, r, g, b} of 64 counts or null,
 *                    live(curve) while dragging, commit(curve) when done
 */
export function curveEditor({ get, live, commit, histogram }) {
  const box = el('div.curve-box', { role: 'group', 'aria-label': t('Tone curve') });
  const wrap = el('div.curve', segmented(CHANNELS, channel, v => { channel = v; draw(); }), box,
    el('p.insp-help.flush', t('Click the curve to add a point and drag it. Double-click a point to remove it.')));
  const points = () => get()?.[channel] || LINE;

  function draw(active = -1) {
    const pts = points(), table = curveTable(pts), hist = histogram?.()?.[channel];
    let d = '';
    for (let v = 0; v < 256; v += 3) d += `${d ? 'L' : 'M'}${(v / 255 * 100).toFixed(2)} ${(100 - table[v] / 2.55).toFixed(2)}`;
    const max = hist ? Math.max(1, [...hist].sort((a, b) => b - a)[2]) : 1;
    const bars = hist ? `<path d="M0 100${[...hist].map((n, i) => `L${(i / 63 * 100).toFixed(1)} ${(100 - Math.min(1, n / max) * 78).toFixed(1)}`).join('')}L100 100Z" class="curve-hist"/>` : '';
    box.style.setProperty('--ink', INK[channel]);
    box.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${bars}<path d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100M0 100L100 0" class="curve-grid"/><path d="${d}" class="curve-line"/></svg>`;
    pts.forEach(([x, y], i) => box.append(el(`button.curve-pt${i === active ? '.on' : ''}`, {
      type: 'button', dataset: { i }, style: { left: `${x * 100}%`, top: `${(1 - y) * 100}%` },
      'aria-label': t('Point {n}: {x} to {y}', { n: i + 1, x: Math.round(x * 255), y: Math.round(y * 255) }),
    })));
  }

  const moved = (pts, i, x, y) => {
    const lo = i ? pts[i - 1][0] + 0.02 : 0, hi = i < pts.length - 1 ? pts[i + 1][0] - 0.02 : 1;
    return pts.map((p, j) => (j === i ? [Math.max(lo, Math.min(hi, x)), Math.max(0, Math.min(1, y))] : p));
  };
  const at = e => { const r = box.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height]; };

  let lastTap = { i: -1, time: 0 };
  box.addEventListener('pointerdown', e => {
    if (e.button) return;
    e.preventDefault();
    let pts = points().map(p => [...p]);
    const [x, y] = at(e), r = box.getBoundingClientRect(), reach = e.pointerType === 'touch' ? 24 : 12;
    const near = (q, i) => Math.hypot((q[0] - x) * r.width, (q[1] - y) * r.height) < reach ? i : -1;
    let i = pts.map(near).find(v => v >= 0) ?? -1;
    if (i >= 0 && lastTap.i === i && e.timeStamp - lastTap.time < 400 && i > 0 && i < pts.length - 1) {
      pts.splice(i, 1); lastTap = { i: -1, time: 0 };
      commit(withCurve(get(), channel, pts)); draw(); return;
    }
    lastTap = { i, time: e.timeStamp };
    if (i < 0) {
      if (pts.length >= 10) return;
      i = pts.findIndex(p => p[0] > x); if (i < 0) i = pts.length;
      const near2 = pts.some(p => Math.abs(p[0] - x) < 0.02);
      if (near2) return;
      pts.splice(i, 0, [x, Math.max(0, Math.min(1, y))]);
      live(withCurve(get(), channel, pts));
      lastTap = { i, time: e.timeStamp };
    }
    draw(i);
    box.querySelector(`[data-i="${i}"]`)?.focus({ preventScroll: true });
    box.setPointerCapture(e.pointerId);
    const move = ev => { const [mx, my] = at(ev); pts = moved(pts, i, mx, my); live(withCurve(get(), channel, pts)); draw(i); };
    const up = () => {
      box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up);
      commit(withCurve(get(), channel, pts));
    };
    box.addEventListener('pointermove', move); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  });
  // Arrow keys move the focused point, Delete removes it
  box.addEventListener('keydown', e => {
    const i = Number(e.target.dataset?.i ?? -1);
    if (i < 0) return;
    let pts = points().map(p => [...p]);
    const s = e.shiftKey ? 0.05 : 0.01, dir = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key];
    if (dir) pts = moved(pts, i, pts[i][0] + dir[0], pts[i][1] + dir[1]);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && i > 0 && i < pts.length - 1) pts.splice(i, 1);
    else return;
    e.preventDefault(); e.stopPropagation();
    commit(withCurve(get(), channel, pts));
    draw(i);
    box.querySelector(`[data-i="${Math.min(i, pts.length - 1)}"]`)?.focus({ preventScroll: true });
  });
  wrap.append(el('div.curve-presets', ...CURVE_PRESETS.map(([label, pts]) => el('button.chip', { type: 'button', onclick: () => { channel = 'rgb'; commit(withCurve(get(), 'rgb', pts)); } }, t(label)))));
  draw();
  return wrap;
}
