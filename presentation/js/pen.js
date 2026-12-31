// pen.js
// Laser pointer and pen for the slideshow. Drawings are kept per slide as long as
// the slideshow runs and are never part of the presentation.

import { el } from './ui.js';

export function createPen(host) {
  const canvas = el('canvas.pr-pen'), dot = el('div.pr-laser');
  host.append(canvas, dot);
  const drawings = new Map(); // slide id → [{color, pts: [[x, y] as shares of the slide]}]
  let slide = null, w = 0, h = 0, line = null;
  const pen = { mode: null, color: '#ef4444', show, clear, get lines() { return drawings.get(slide) || []; } };
  const g = canvas.getContext('2d');

  function show(id, width = w, height = h) {
    slide = id; w = width; h = height; line = null;
    const k = devicePixelRatio || 1;
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
    redraw();
  }
  function redraw() {
    const k = devicePixelRatio || 1;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, h);
    g.lineCap = g.lineJoin = 'round';
    g.lineWidth = Math.max(2, w * 0.0035);
    for (const l of pen.lines) {
      g.strokeStyle = l.color;
      g.beginPath();
      l.pts.forEach(([x, y], i) => (i ? g.lineTo(x * w, y * h) : g.moveTo(x * w, y * h)));
      if (l.pts.length === 1) g.lineTo(l.pts[0][0] * w + 0.1, l.pts[0][1] * h);
      g.stroke();
    }
  }
  function clear() { drawings.delete(slide); redraw(); }
  const at = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };

  host.addEventListener('pointerdown', e => {
    if (pen.mode !== 'pen' || !slide || e.button) return;
    line = { color: pen.color, pts: [at(e)] };
    drawings.set(slide, [...pen.lines, line]);
    try { host.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    redraw();
  });
  host.addEventListener('pointermove', e => {
    if (pen.mode === 'laser') { const r = host.getBoundingClientRect(); dot.style.translate = `${e.clientX - r.left}px ${e.clientY - r.top}px`; }
    if (!line) return;
    for (const p of e.getCoalescedEvents?.() || [e]) line.pts.push(at(p));
    redraw();
  });
  for (const ev of ['pointerup', 'pointercancel']) host.addEventListener(ev, () => { line = null; });
  return pen;
}
