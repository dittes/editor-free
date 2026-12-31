// nodes.js
// "Edit points" on the artboard: drag the points and handles of a path, add,
// remove, round and sharpen them. The viewer hands its pointer events over
// while this is active.

import { state, emit } from './store.js';
import { contoursOf, setContours, toCommands, splitSegment, nearestSegment, makeCorner, makeSmooth, isSmooth } from './shapes.js';

const key = (c, i) => `${c}:${i}`;
const coarse = () => matchMedia('(pointer: coarse)').matches;

export class NodeEditor {
  constructor(viewer, id) {
    this.v = viewer; this.id = id;
    this.sel = new Set();
    this.read();
  }

  get obj() { return this.v.doc?.get(this.id); }
  read() { this.cs = contoursOf(this.obj, this.v.W, this.v.H); }

  /** The document changed from outside (undo, a colour…): read the points again. */
  refresh() {
    if (this.drag) return;
    const count = this.cs.map(c => c.n.length).join();
    this.read();
    if (count !== this.cs.map(c => c.n.length).join()) { this.sel.clear(); emit('nodes'); }
  }

  selected() { return [...this.sel].map(k => k.split(':').map(Number)).map(([c, i]) => ({ c: this.cs[c], ci: c, i, p: this.cs[c]?.n[i] })).filter(s => s.p); }

  write() {
    if (this.cs.length) setContours(this.obj, this.cs, this.v.W, this.v.H);
  }

  change(label, fn) {
    const doc = this.v.doc, before = doc.snapshot();
    fn();
    this.cs = this.cs.filter(c => c.n.length > 1);
    if (!this.cs.length) { const f = doc.find(this.id); f.list.splice(f.index, 1); this.v.endNodes(); } else this.write();
    doc.commitFrom(label, before);
    emit('nodes');
  }

  // ─── Commands ───────────────────────────────────────────────────────────────

  corner() { this.change('Corner point', () => this.selected().forEach(s => makeCorner(s.p))); }
  smooth() { this.change('Smooth point', () => this.selected().forEach(s => makeSmooth(s.c, s.i))); }
  remove() {
    if (!this.sel.size) return;
    this.change('Delete point', () => {
      const gone = new Set(this.selected().map(s => s.p));
      for (const c of this.cs) c.n = c.n.filter(p => !gone.has(p));
      this.sel.clear();
    });
  }
  add() {
    const s = this.selected()[0];
    if (!s) return;
    const i = !s.c.closed && s.i === s.c.n.length - 1 ? s.i - 1 : s.i;
    this.change('Add point', () => { this.sel = new Set([key(s.ci, splitSegment(s.c, i))]); });
  }
  toggleClosed() {
    const list = this.sel.size ? [...new Set(this.selected().map(s => s.c))] : this.cs;
    this.change('Edit points', () => list.forEach(c => { c.closed = !c.closed; }));
  }
  selectAll() { this.sel = new Set(this.cs.flatMap((c, ci) => c.n.map((p, i) => key(ci, i)))); this.v.drawOverlay(); emit('nodes'); }
  nudge(dx, dy) {
    if (!this.sel.size) return;
    this.change('Move point', () => this.selected().forEach(s => shift(s.p, dx, dy)));
  }

  // ─── Pointer ────────────────────────────────────────────────────────────────

  hit(x, y) {
    const r = (coarse() ? 18 : 8) / this.v.zoom;
    let best = null;
    const test = (px, py, h) => { if (px === null) return; const d = Math.hypot(px - x, py - y) + (h.part === 'p' ? 0 : -0.001); if (d < r && (!best || d < best.d)) best = { ...h, d }; };
    this.cs.forEach((c, ci) => c.n.forEach((p, i) => test(p.x, p.y, { c: ci, i, part: 'p' })));
    for (const { ci, i, p } of this.selected()) { test(p.ix, p.iy, { c: ci, i, part: 'i' }); test(p.ox, p.oy, { c: ci, i, part: 'o' }); }
    return best;
  }

  /** Returns false when the press has nothing to do with the points. */
  down(e, p) {
    const h = this.hit(p.x, p.y);
    const before = this.v.doc.snapshot();
    if (h) {
      const k = key(h.c, h.i);
      if (h.part === 'p') {
        if (e.shiftKey) { if (this.sel.has(k)) this.sel.delete(k); else this.sel.add(k); } else if (!this.sel.has(k)) this.sel = new Set([k]);
      }
      this.drag = { h, start: p, before, cs: structuredClone(this.cs), moved: false, targets: this.targets() };
    } else {
      const near = nearestSegment(this.cs, p.x, p.y);
      if (near.d < (coarse() ? 14 : 6) / this.v.zoom) {
        const N = this.cs[near.c].n.length;
        this.sel = new Set([key(near.c, near.i), key(near.c, (near.i + 1) % N)]);
        this.drag = { h: { ...near, part: 'p' }, start: p, before, cs: structuredClone(this.cs), moved: false, targets: this.targets() };
      } else {
        if (!e.shiftKey) this.sel.clear();
        if (e.pointerType === 'touch') { this.v.drawOverlay(); emit('nodes'); return false; }
        this.drag = { box: { x: p.x, y: p.y, w: 0, h: 0 }, start: p, base: new Set(this.sel) };
      }
    }
    this.v.drawOverlay(); emit('nodes');
    return true;
  }

  targets() {
    const t = this.v.snapTargets(new Set([this.id]));
    this.cs.forEach((c, ci) => c.n.forEach((p, i) => { if (!this.sel.has(key(ci, i))) { t.xs.push(p.x); t.ys.push(p.y); } }));
    return t;
  }

  move(e, p) {
    const d = this.drag, v = this.v;
    if (!d) return;
    if (d.box) {
      const b = d.box = { x: Math.min(d.start.x, p.x), y: Math.min(d.start.y, p.y), w: Math.abs(p.x - d.start.x), h: Math.abs(p.y - d.start.y) };
      this.sel = new Set(d.base);
      this.cs.forEach((c, ci) => c.n.forEach((q, i) => { if (q.x >= b.x && q.x <= b.x + b.w && q.y >= b.y && q.y <= b.y + b.h) this.sel.add(key(ci, i)); }));
      v.drawOverlay();
      return;
    }
    let dx = p.x - d.start.x, dy = p.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) * v.zoom < 3) return;
    d.moved = true;
    this.cs = structuredClone(d.cs);
    v.guides = [];
    const n = this.cs[d.h.c].n[d.h.i];
    if (d.h.part === 'p') {
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      if (!e.metaKey && !e.ctrlKey) { dx += v.snap([n.x + dx], d.targets.xs, 'x'); dy += v.snap([n.y + dy], d.targets.ys, 'y'); }
      this.selected().forEach(s => shift(s.p, dx, dy));
    } else {
      const [ax, ay, bx, by] = d.h.part === 'i' ? ['ix', 'iy', 'ox', 'oy'] : ['ox', 'oy', 'ix', 'iy'];
      const smooth = isSmooth(n) && !e.altKey;
      n[ax] += dx; n[ay] += dy;
      if (smooth) {   // the opposite handle turns along and keeps its length
        const len = Math.hypot(n[bx] - n.x, n[by] - n.y), l = Math.hypot(n[ax] - n.x, n[ay] - n.y) || 1;
        n[bx] = n.x - ((n[ax] - n.x) / l) * len; n[by] = n.y - ((n[ay] - n.y) / l) * len;
      }
    }
    this.write();
    v.render();
    emit('objchange');
  }

  up(cancelled) {
    const d = this.drag;
    this.drag = null;
    this.v.guides = [];
    if (!d) return;
    if (d.moved && cancelled) { this.v.doc.restore(d.before); this.read(); this.v.render(); return; }
    if (d.moved) this.v.doc.commitFrom(d.h.part === 'p' ? 'Move point' : 'Bend curve', d.before);
    this.v.drawOverlay(); emit('nodes');
  }

  /** Double-click: on the outline adds a point, on a point switches corner and curve, elsewhere finishes. */
  double(p) {
    const h = this.hit(p.x, p.y);
    if (h?.part === 'p') {
      this.sel = new Set([key(h.c, h.i)]);
      const q = this.cs[h.c].n[h.i];
      if (q.ix === null && q.ox === null) this.smooth(); else this.corner();
      return;
    }
    const near = nearestSegment(this.cs, p.x, p.y);
    if (near.d < 8 / this.v.zoom) this.change('Add point', () => { this.sel = new Set([key(near.c, splitSegment(this.cs[near.c], near.i, near.t))]); });
    else this.v.endNodes();
  }

  svg(S) {
    const f = (x, y) => S(x, y).map(v => v.toFixed(1)).join(' ');
    let s = `<path class="pen-path" d="${toCommands(this.cs).map(c => (c.type === 'Z' ? 'Z' : c.type === 'C' ? `C${f(c.x1, c.y1)} ${f(c.x2, c.y2)} ${f(c.x, c.y)}` : `${c.type}${f(c.x, c.y)}`)).join('')}"/>`;
    const r = coarse() ? 6 : 4;
    for (const { p } of this.selected()) for (const [hx, hy] of [[p.ix, p.iy], [p.ox, p.oy]]) {
      if (hx === null) continue;
      const [x, y] = S(p.x, p.y), [a, b] = S(hx, hy);
      s += `<line class="pen-tan" x1="${x}" y1="${y}" x2="${a}" y2="${b}"/><circle class="pen-ctl" cx="${a}" cy="${b}" r="${r - 0.5}"/>`;
    }
    this.cs.forEach((c, ci) => c.n.forEach((p, i) => {
      const [x, y] = S(p.x, p.y), on = this.sel.has(key(ci, i)) ? ' first' : '';
      s += isSmooth(p) ? `<circle class="pen-node${on}" cx="${x}" cy="${y}" r="${r}"/>` : `<rect class="pen-node${on}" x="${x - r}" y="${y - r}" width="${r * 2}" height="${r * 2}"/>`;
    }));
    if (this.drag?.box) { const b = this.drag.box, [x, y] = S(b.x, b.y); s += `<rect class="marquee" x="${x}" y="${y}" width="${b.w * this.v.zoom}" height="${b.h * this.v.zoom}"/>`; }
    return s;
  }
}

function shift(p, dx, dy) {
  p.x += dx; p.y += dy;
  if (p.ix !== null) { p.ix += dx; p.iy += dy; }
  if (p.ox !== null) { p.ox += dx; p.oy += dy; }
}
void state;
