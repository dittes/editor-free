// viewer.js
// The canvas: draws the scene as SVG and handles every pointer gesture — selecting, moving,
// resizing, connecting, drawing, rearranging trees, panning, zooming and typing.

import { state, emit, on, select, setTool, prefs } from './store.js';
import { el } from './ui.js';
import { t } from './i18n.js';
import { uid } from './doc.js';
import { SHAPES, ports, textBox, LIFE } from './shapes.js';
import { layoutText, LINE, STACK } from './text.js';
import { context, resolve, normalize, growth, subtree } from './tree.js';
import { buildScene, primSVG, labelBox } from './scene.js';
import { routeAll, nearestT, lifeAt } from './route.js';
import { inBox } from './formats.js';

const r = n => Math.round(n * 100) / 100;
const SIDE = { r: 'e', l: 'w', d: 's', u: 'n' };
const isBox = n => !!SHAPES[n.shape]?.container;
const isLife = n => !!SHAPES[n?.shape]?.life;
const isTree = n => !!(n && (n.tree || n.parent));

export class Viewer {
  constructor(root) {
    this.root = root;
    this.doc = null;
    this.zoom = 1; this.px = 0; this.py = 0; this.mode = 'fit';
    this.grid = prefs('grid') !== false;
    this.snap = prefs('snap') !== false;
    this.views = new WeakMap();
    root.innerHTML = '<svg class="world" aria-hidden="true"><g></g></svg><svg class="overlay"></svg>';
    this.svg = root.querySelector('.world');
    this.g = this.svg.firstChild;
    this.over = root.querySelector('.overlay');
    this.items = new Map();
    this.pointers = new Map();
    this.hover = null;
    this.drag = null;
    root.addEventListener('pointerdown', e => this.down(e));
    root.addEventListener('pointermove', e => this.move(e));
    root.addEventListener('pointerup', e => this.up(e));
    root.addEventListener('pointercancel', e => this.up(e, true));
    root.addEventListener('pointerleave', () => { if (!this.drag && this.hover) { this.hover = null; this.drawOverlay(); } });
    root.addEventListener('dblclick', e => this.dbl(e));
    root.addEventListener('wheel', e => this.wheel(e), { passive: false });
    root.addEventListener('contextmenu', e => this.menu(e));
    on('selection', () => { if (this.editing && !state.selection.includes(this.editing.id)) this.finishEditing(); this.drawOverlay(); });
    on('tool', tool => { root.dataset.tool = tool.startsWith('shape:') ? 'shape' : tool; this.drawOverlay(); });
    root.dataset.tool = state.tool;
    new ResizeObserver(() => { if (!this.doc) return; if (this.mode === 'fit') this.fit(); else this.transform(); }).observe(root);
  }

  // ─── Document and view ──────────────────────────────────────────────────────

  setDoc(doc) {
    this.finishEditing();
    if (this.doc) { this.views.set(this.doc, { zoom: this.zoom, px: this.px, py: this.py, mode: this.mode }); this.doc.removeEventListener('change', this.onChange); }
    this.doc = doc;
    this.items.clear(); this.g.replaceChildren(); this.over.replaceChildren();
    this.hover = null; this.drag = null;
    if (!doc) return;
    this.onChange = () => { this.render(); };
    doc.addEventListener('change', this.onChange);
    this.render();
    const v = this.views.get(doc);
    if (v) { Object.assign(this, v); this.transform(); if (v.mode === 'fit') this.fit(); } else requestAnimationFrame(() => this.fit());
  }

  toWorld(cx, cy) { const b = this.root.getBoundingClientRect(); return [(cx - b.left - this.px) / this.zoom, (cy - b.top - this.py) / this.zoom]; }
  toScreen(x, y) { return [x * this.zoom + this.px, y * this.zoom + this.py]; }
  centre() { return [(this.root.clientWidth / 2 - this.px) / this.zoom, (this.root.clientHeight / 2 - this.py) / this.zoom]; }

  transform() {
    this.g.setAttribute('transform', `translate(${r(this.px)} ${r(this.py)}) scale(${this.zoom})`);
    const step = this.zoom < 0.45 ? 100 : this.zoom < 0.9 ? 40 : 20, s = step * this.zoom;
    const bg = this.scene?.bg || '#ffffff';
    this.root.style.backgroundColor = bg;
    this.root.style.backgroundImage = this.grid ? `radial-gradient(circle at 1px 1px, ${this.scene?.ctx.theme.dark ? 'rgba(255,255,255,.16)' : 'rgba(40,50,70,.2)'} 1px, transparent 1.4px)` : 'none';
    this.root.style.backgroundSize = `${s}px ${s}px`;
    this.root.style.backgroundPosition = `${this.px - 1}px ${this.py - 1}px`;
    this.drawOverlay();
    if (this.editing) this.placeEditor();
    emit('zoom');
  }

  zoomTo(z, cx = this.root.clientWidth / 2, cy = this.root.clientHeight / 2) {
    z = Math.max(0.05, Math.min(8, z));
    this.px = cx - (cx - this.px) * (z / this.zoom); this.py = cy - (cy - this.py) * (z / this.zoom);
    this.zoom = z; this.mode = 'custom';
    this.transform();
  }
  zoomStep(d) { const S = [0.05, 0.1, 0.17, 0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4, 6, 8]; this.zoomTo(d > 0 ? S.find(s => s > this.zoom * 1.01) || 8 : [...S].reverse().find(s => s < this.zoom * 0.99) || 0.05); }

  fit(b = null) {
    if (!this.scene) return;
    const own = !b;
    b ||= this.scene.bounds;
    const W = this.root.clientWidth, H = this.root.clientHeight;
    if (!W || !H) return;
    const pad = Math.min(60, W * 0.06);
    this.zoom = b.w && b.h ? Math.max(0.05, Math.min(1.25, (W - 2 * pad) / b.w, (H - 2 * pad) / b.h)) : 1;
    this.px = W / 2 - (b.x + b.w / 2) * this.zoom; this.py = H / 2 - (b.y + b.h / 2) * this.zoom;
    this.mode = own ? 'fit' : 'custom';
    this.transform();
  }

  /** Scrolls just enough to show a node. */
  reveal(id) {
    const n = this.doc?.get(id);
    if (!n || n.x === undefined) return;
    const m = 40, W = this.root.clientWidth, H = this.root.clientHeight;
    const [x0, y0] = this.toScreen(n.x, n.y), [x1, y1] = this.toScreen(n.x + n.w, n.y + n.h);
    let dx = 0, dy = 0;
    if (x1 > W - m) dx = W - m - x1; if (x0 + dx < m) dx = m - x0;
    if (y1 > H - m) dy = H - m - y1; if (y0 + dy < m) dy = m - y0;
    if (dx || dy) { this.px += dx; this.py += dy; this.mode = 'custom'; this.transform(); }
  }

  toggleGrid() { this.grid = !this.grid; prefs('grid', this.grid); this.transform(); }
  toggleSnap() { this.snap = !this.snap; prefs('snap', this.snap); }

  // ─── Drawing ────────────────────────────────────────────────────────────────

  render() {
    if (!this.doc) return;
    const scene = this.scene = buildScene(this.doc.data, { editing: this.editing?.id, growthOf: growth });
    const seen = new Set(), z = 14;
    let prev = null;
    for (const it of scene.items) {
      seen.add(it.id);
      let html = it.prims.map(primSVG).join('');
      if (it.kind === 'node') {
        const n = it.node;
        if (isBox(n)) html += `<path d="${SHAPES[n.shape].path(n.w, n.h)}" transform="translate(${n.x} ${n.y})" class="hit-line" stroke-width="10"/><rect x="${n.x}" y="${n.y}" width="${n.shape === 'lane' ? 110 : n.w}" height="${n.shape === 'lane' ? n.h : 34}" class="hit-area"/>`;
        else if (isLife(n)) html += `<rect x="${r(n.x)}" y="${r(n.y)}" width="${n.w}" height="${LIFE}" class="hit-area"/><rect x="${r(n.x + n.w / 2 - 7)}" y="${r(n.y + LIFE)}" width="14" height="${r(Math.max(0, n.h - LIFE))}" class="hit-area"/>`;
        else html += `<rect x="${r(n.x)}" y="${r(n.y)}" width="${n.w}" height="${n.h}" class="hit-area"/>`;
      }
      if (it.kind === 'edge') html += `<path d="${it.prims[0].d}" class="hit-line" stroke-width="${z}"/>`;
      let v = this.items.get(it.id);
      if (!v) { v = { g: document.createElementNS('http://www.w3.org/2000/svg', 'g'), html: '' }; v.g.dataset.id = it.id; v.g.setAttribute('class', `i-${it.kind}`); this.items.set(it.id, v); }
      if (v.html !== html) { v.g.innerHTML = html; v.html = html; }
      const next = prev ? prev.nextSibling : this.g.firstChild;
      if (next !== v.g) this.g.insertBefore(v.g, next);
      prev = v.g;
    }
    for (const [id, v] of this.items) if (!seen.has(id)) { v.g.remove(); this.items.delete(id); }
    const bg = this.root.style.backgroundColor;
    if (this.lastBg !== scene.bg || !bg) { this.lastBg = scene.bg; this.transform(); return; }
    this.drawOverlay();
    if (this.editing) this.placeEditor();
  }

  selectedNodes() { return this.doc ? this.doc.nodes.filter(n => state.selection.includes(n.id)) : []; }
  selectedEdges() { return this.doc ? this.doc.edges.filter(e => state.selection.includes(e.id)) : []; }

  drawOverlay() {
    if (!this.doc || !this.scene) { this.over.replaceChildren(); return; }
    const z = this.zoom, out = [], { ctx, routes } = this.scene, d = this.drag;
    const rect = (n, cls, m = 0) => { const [x, y] = this.toScreen(n.x, n.y); return `<rect x="${r(x - m)}" y="${r(y - m)}" width="${r(n.w * z + 2 * m)}" height="${r(n.h * z + 2 * m)}" class="${cls}" rx="2"/>`; };
    const nodes = this.selectedNodes().filter(n => !ctx.hidden(n.id)), edges = this.selectedEdges();
    const quiet = this.editing || (d && d.type !== 'move' && d.type !== 'resize');
    for (const n of nodes) out.push(rect(n, nodes.length > 1 ? 'sel-item' : 'sel-box', 2));
    if (nodes.length > 1) { const b = this.box(nodes); out.push(rect(b, 'sel-box', 5)); }
    if (nodes.length === 1 && !edges.length && !quiet && !nodes[0].locked) {
      const n = nodes[0], [x, y] = this.toScreen(n.x, n.y), w = n.w * z, h = n.h * z, tree = isTree(n);
      const H = tree ? [['e', w, h / 2], ['w', 0, h / 2]] : [['nw', 0, 0], ['n', w / 2, 0], ['ne', w, 0], ['e', w, h / 2], ['se', w, h], ['s', w / 2, h], ['sw', 0, h], ['w', 0, h / 2]];
      const small = Math.min(w, h) < 26;
      for (const [k, a, b] of H) {
        if (k.length === 1 && !tree && (small || w < 40 || h < 40)) continue;
        const ox = k.includes('w') ? -2 : k.includes('e') ? 2 : 0, oy = k.includes('n') ? -2 : k.includes('s') ? 2 : 0, q = this.coarse ? 7 : 4;
        out.push(`<rect x="${r(x + a + ox - q)}" y="${r(y + b + oy - q)}" width="${2 * q}" height="${2 * q}" rx="2" class="grip h-${k}" data-h="${k}"/>`);
      }
    }
    // Connection points of the shape under the pointer (or the selected one on touch screens)
    if (!this.editing && (!d || d.type === 'connect') && (state.tool === 'select' || state.tool === 'connect')) {
      const n = this.hover && ctx.byId.get(this.hover);
      if (n && !n.locked && !ctx.hidden(n.id)) {
        if (d) for (const [side, p] of Object.entries(this.portsOf(n))) out.push(`<circle cx="${r(p[0])}" cy="${r(p[1])}" r="${d.port === side ? 7 : 4.5}" class="port target${d.port === side ? ' on' : ''}"/>`);
        else for (const { side, x, y, plus, at } of this.portDots(n)) {
          const a = { n: 0, e: 90, s: 180, w: 270 }[side];
          out.push(`<g class="port" data-port="${side}" data-node="${n.id}"${at === undefined ? '' : ` data-at="${r(at)}"`} transform="translate(${r(x)} ${r(y)})"><circle r="${this.coarse ? 18 : 13}" class="port-hit"/><circle r="8.5"/>${plus ? '<path d="M0 -4V4M-4 0H4"/>' : `<path d="M0 4V-3.6M-3.2 -0.6L0 -3.8L3.2 -0.6" transform="rotate(${a})"/>`}</g>`);
        }
      }
    }
    for (const e of edges) {
      const q = routes.get(e.id);
      if (!q) continue;
      const pts = q.pts.map(p => this.toScreen(...p));
      out.push(`<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${r(p[0])} ${r(p[1])}`).join('')}" class="edge-sel"/>`);
      if (edges.length > 1 || nodes.length || e.locked) continue;
      if (!q.curve && (e.route || 'ortho') === 'ortho') for (let i = 1; i < pts.length - 2; i++) {
        const [a, b] = [pts[i], pts[i + 1]], v = Math.abs(a[0] - b[0]) < 1;
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 18) continue;
        let cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
        if (e.text) { // keep clear of the label, which has its own drag
          const l = labelBox(e, q), [x0, y0] = this.toScreen(l.x, l.y), [x1, y1] = this.toScreen(l.x + l.w, l.y + l.h);
          if (cx + 9 > x0 && cx - 9 < x1 && cy + 9 > y0 && cy - 9 < y1) {
            if (v) { const lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]); cy = y0 - lo > hi - y1 ? (lo + y0) / 2 : (hi + y1) / 2; } else { const lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]); cx = x0 - lo > hi - x1 ? (lo + x0) / 2 : (hi + x1) / 2; }
          }
        }
        out.push(`<rect x="${r(cx - (v ? 3.5 : 9))}" y="${r(cy - (v ? 9 : 3.5))}" width="${v ? 7 : 18}" height="${v ? 18 : 7}" rx="3.5" class="grip seg ${v ? 'ew' : 'ns'}" data-seg="${i}"/>`);
      }
      for (const [k, p] of [['a', pts[0]], ['b', pts.at(-1)]]) out.push(`<circle cx="${r(p[0])}" cy="${r(p[1])}" r="${this.coarse ? 9 : 5.5}" class="grip pt" data-end="${k}"/>`);
      if (e.text && !this.editing) { const l = labelBox(e, q), [x, y] = this.toScreen(l.x, l.y); out.push(`<rect x="${r(x)}" y="${r(y)}" width="${r(l.w * z)}" height="${r(l.h * z)}" rx="4" class="label-box" data-label="1"/>`); }
    }
    if (d?.guides) for (const g of d.guides) {
      const [x, y] = this.toScreen(g.x ?? 0, g.y ?? 0);
      if (g.x !== undefined) { const [, a] = this.toScreen(0, g.a), [, b] = this.toScreen(0, g.b); out.push(`<path d="M${r(x)} ${r(a)}V${r(b)}" class="guide"/>`); } else { const [a] = this.toScreen(g.a, 0), [b] = this.toScreen(g.b, 0); out.push(`<path d="M${r(a)} ${r(y)}H${r(b)}" class="guide"/>`); }
    }
    if (d?.type === 'marquee' || d?.type === 'draw') { const b = d.rect; if (b) out.push(rect(b, d.type === 'draw' ? 'sel-box' : 'marquee')); }
    if (d?.type === 'connect') {
      if (d.target) out.push(rect(ctx.byId.get(d.target), 'drop-target', 4));
      const q = routeAll({ nodes: this.doc.nodes, edges: [d.edge] }, ctx).get(d.edge.id);
      if (q) out.push(`<path d="${q.pts.map((p, i) => { const s = this.toScreen(...p); return `${i ? 'L' : 'M'}${r(s[0])} ${r(s[1])}`; }).join('')}" class="edge-new"/>`);
    }
    if (d?.type === 'tree' && d.ghost) {
      const n = ctx.byId.get(d.id);
      out.push(rect({ x: n.x + d.dx, y: n.y + d.dy, w: n.w, h: n.h }, 'ghost'));
      if (d.drop) {
        const q = ctx.byId.get(d.drop.id), vert = ['l', 'r'].includes(growth(q, ctx));
        if (d.drop.pos === 'in') out.push(rect(q, 'drop-target', 4));
        else { const before = d.drop.pos === 'before', [x, y] = this.toScreen(q.x + (vert ? 0 : before ? -6 : q.w + 6), q.y + (vert ? (before ? -4 : q.h + 4) : 0)); out.push(vert ? `<path d="M${r(x)} ${r(y)}h${r(q.w * z)}" class="drop-line"/>` : `<path d="M${r(x)} ${r(y)}v${r(q.h * z)}" class="drop-line"/>`); }
      }
    }
    if (d?.badge) { const [x, y] = d.badge.at; out.push(`<g class="size-badge" transform="translate(${r(x)} ${r(y)})"><rect x="-38" y="0" width="76" height="20" rx="5"/><text x="0" y="14" text-anchor="middle">${d.badge.s}</text></g>`); }
    this.over.innerHTML = out.join('');
  }

  portsOf(n) { const st = resolve(n, this.scene.ctx), q = ports(st.shape, n.w, n.h); return Object.fromEntries(Object.entries(q).map(([k, p]) => [k, this.toScreen(n.x + p[0], n.y + p[1])])); }

  /** Where the hover arrows sit, in screen px. Topics of a tree get a plus on the side they grow to. */
  portDots(n) {
    const { ctx } = this.scene, q = this.portsOf(n), D = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] }, off = this.coarse ? 26 : 19;
    let sides = isBox(n) ? [] : ['n', 'e', 's', 'w'], plus = false;
    if (isLife(n)) { // the arrows follow the pointer down the line: a message can start at any height
      const at = lifeAt(n, this.lifeY ?? undefined), [sx, sy] = this.toScreen(n.x + n.w / 2, n.y + at);
      return ['e', 'w'].map(side => ({ side, plus, at, x: sx + D[side][0] * off, y: sy }));
    }
    if (isTree(n)) { plus = true; sides = n.tree?.layout === 'mind' ? ['e', 'w'] : [SIDE[growth(n, ctx)]]; if (n.collapsed) sides = []; }
    return sides.map(side => ({ side, plus, x: q[side][0] + D[side][0] * off, y: q[side][1] + D[side][1] * off }));
  }

  box(nodes) { const x = Math.min(...nodes.map(n => n.x)), y = Math.min(...nodes.map(n => n.y)); return { x, y, w: Math.max(...nodes.map(n => n.x + n.w)) - x, h: Math.max(...nodes.map(n => n.y + n.h)) - y }; }

  // ─── Pointer ────────────────────────────────────────────────────────────────

  hit(e) { const g = e.target.closest?.('.world [data-id]'); return g ? g.dataset.id : null; }

  /** The topmost shape at a world position, not counting `skip`. */
  nodeAt(x, y, skip = new Set(), m = 0) {
    const { ctx } = this.scene, list = this.doc.nodes.filter(n => !skip.has(n.id) && !ctx.hidden(n.id));
    const at = n => isLife(n) ? (y >= n.y - m && y <= n.y + LIFE + m && x >= n.x - m && x <= n.x + n.w + m) || (Math.abs(x - n.x - n.w / 2) <= 9 + m && y > n.y && y <= n.y + n.h + m) : x >= n.x - m && x <= n.x + n.w + m && y >= n.y - m && y <= n.y + n.h + m;
    return [...list].reverse().find(n => !isBox(n) && at(n)) || [...list].reverse().find(n => isBox(n) && at(n) && (x < n.x + 12 || x > n.x + n.w - 12 || y < n.y + 34 || y > n.y + n.h - 12)) || null;
  }

  down(e) {
    if (!this.doc) return;
    if (e.target.closest('.inline-text')) return;
    this.coarse = e.pointerType === 'touch';
    this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.pointers.size === 2) { this.cancel(); const [a, b] = [...this.pointers.values()]; this.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: this.zoom, c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return; }
    if (this.editing) this.finishEditing();
    this.root.focus({ preventScroll: true });
    if (e.button === 2) return;
    this.root.setPointerCapture(e.pointerId);
    const [x, y] = this.toWorld(e.clientX, e.clientY);
    const base = { sx: e.clientX, sy: e.clientY, x, y, moved: false, id: null };
    const { tool } = state;
    const pan = () => { this.drag = { ...base, type: 'pan', px: this.px, py: this.py }; this.root.classList.add('panning'); };
    if (e.button === 1 || this.spaceDown || tool === 'hand') { e.preventDefault(); return pan(); }

    const h = e.target.closest?.('.overlay [data-h], .overlay [data-end], .overlay [data-seg], .overlay [data-port], .overlay [data-label]');
    if (h) {
      const ds = h.dataset;
      if (ds.port) { this.startConnect(base, ds.at ? { id: ds.node, at: +ds.at } : { id: ds.node, p: ds.port }, ds.port); return; }
      const before = this.doc.snapshot();
      if (ds.h) { const n = this.selectedNodes()[0]; this.drag = { ...base, type: 'resize', h: ds.h, id: n.id, before, start: { x: n.x, y: n.y, w: n.w, h: n.h } }; return; }
      const edge = this.selectedEdges()[0];
      if (ds.label) { this.drag = { ...base, type: 'label', id: edge.id, before }; return; }
      if (ds.end) { const q = structuredClone(edge); delete q.pts; this.drag = { ...base, type: 'connect', edge: q, end: ds.end, reconnect: edge.id }; return; }
      this.drag = { ...base, type: 'seg', id: edge.id, i: +ds.seg, before, pts: this.scene.routes.get(edge.id) };
      return;
    }

    const id = this.hit(e);
    if (id?.[0] === '+') { this.actions.toggleCollapse(id.slice(1)); return; }
    if (tool.startsWith('shape:') || tool === 'text') { this.drag = { ...base, type: 'draw', shape: tool === 'text' ? 'text' : tool.slice(6) }; return; }
    if (tool === 'connect') {
      const n = this.nodeAt(x, y, new Set(), 4 / this.zoom);
      this.startConnect(base, n ? { id: n.id, ...(isLife(n) ? { at: r(lifeAt(n, y - n.y)) } : this.nearPort(n, e)) } : { x: r(x), y: r(y) });
      return;
    }

    const obj = id && id[0] !== '~' ? this.doc.get(id) : id?.[0] === '~' ? this.doc.get(id.slice(1)) : null;
    if (!obj) {
      if (this.coarse) { this.tapEmpty = true; return pan(); }
      if (!e.shiftKey) select(null);
      this.drag = { ...base, type: 'marquee', keep: e.shiftKey ? [...state.selection] : [] };
      return;
    }
    const ids = this.withGroup(obj);
    const was = state.selection.includes(obj.id);
    if (e.shiftKey || e.ctrlKey || e.metaKey) { select(was ? state.selection.filter(q => !ids.includes(q)) : [...state.selection, ...ids]); if (was) return; } else if (!was) select(ids);
    this.drag = { ...base, type: 'press', id: obj.id, was, alt: e.altKey };
  }

  withGroup(o) { return o.group ? this.doc.nodes.filter(n => n.group === o.group).map(n => n.id) : [o.id]; }

  nearPort(n, e) {
    if (isLife(n)) return {};
    const b = this.root.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top;
    for (const [side, p] of Object.entries(this.portsOf(n))) if (Math.hypot(p[0] - mx, p[1] - my) < (this.coarse ? 24 : 13)) return { p: side };
    return {};
  }

  startConnect(base, a, quick) {
    this.drag = { ...base, type: 'connect', quick, end: 'b', edge: { id: uid('e'), ...this.edgeDefaults(), a, b: { x: base.x, y: base.y } } };
    if (a.at !== undefined) this.drag.edge.route = 'straight';
    if (!quick && !a.id) this.drag.free = true;
    this.drawOverlay();
  }

  edgeDefaults() { return { route: 'ortho', end: 'arrow', ...(prefs('edge') || {}) }; }

  move(e) {
    if (!this.doc) return;
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()], c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], rb = this.root.getBoundingClientRect();
      this.px += c[0] - this.pinch.c[0]; this.py += c[1] - this.pinch.c[1]; this.pinch.c = c;
      this.zoomTo(this.pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / this.pinch.d, c[0] - rb.left, c[1] - rb.top);
      return;
    }
    const d = this.drag, [x, y] = this.toWorld(e.clientX, e.clientY);
    if (!d) { this.track(e, x, y); return; }
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < (this.coarse ? 8 : 4)) return;
    const first = !d.moved;
    d.moved = true;
    this['on_' + d.type]?.(e, d, x, y, first);
  }

  /** Which shape shows its connection arrows: the one under the pointer, with some margin around it. */
  track(e, x, y) {
    if (e.pointerType === 'touch' || !this.scene) return;
    let id = null;
    if (state.tool === 'select' || state.tool === 'connect') {
      const n = this.nodeAt(x, y);
      if (n) id = n.id;
      else if (this.hover) { const h = this.scene.ctx.byId.get(this.hover), m = 34 / this.zoom; if (h && x > h.x - m && x < h.x + h.w + m && y > h.y - m && y < h.y + h.h + m) id = this.hover; }
    }
    const life = id && this.scene.ctx.byId.get(id), ly = isLife(life) ? y - life.y : null, shift = ly !== null && Math.abs(ly - (this.lifeY ?? -99)) > 3 / this.zoom && Math.abs(x - life.x - life.w / 2) < 12;
    if (shift) this.lifeY = ly;
    if (id !== this.hover || shift) { this.hover = id; this.drawOverlay(); }
  }

  on_pan(e, d) { this.tapEmpty = false; this.px = d.px + e.clientX - d.sx; this.py = d.py + e.clientY - d.sy; this.mode = 'custom'; this.transform(); }

  on_marquee(e, d, x, y) {
    d.rect = { x: Math.min(x, d.x), y: Math.min(y, d.y), w: Math.abs(x - d.x), h: Math.abs(y - d.y) };
    const b = d.rect, { ctx, routes } = this.scene;
    const over = n => n.x < b.x + b.w && n.x + n.w > b.x && n.y < b.y + b.h && n.y + n.h > b.y;
    const nodes = this.doc.nodes.filter(n => !ctx.hidden(n.id) && (isBox(n) ? inBox(n, b) : over(n)));
    const edges = this.doc.edges.filter(q => { const p = routes.get(q.id)?.pts; return p && p.every(v => v[0] >= b.x && v[0] <= b.x + b.w && v[1] >= b.y && v[1] <= b.y + b.h); });
    select([...d.keep, ...nodes.flatMap(n => this.withGroup(n)), ...edges.map(q => q.id)]);
  }

  on_draw(e, d, x, y) {
    let w = Math.abs(x - d.x), h = Math.abs(y - d.y);
    if (e.shiftKey) w = h = Math.max(w, h);
    d.rect = { x: x < d.x ? d.x - w : d.x, y: y < d.y ? d.y - h : d.y, w, h };
    d.badge = { s: `${Math.round(w)} × ${Math.round(h)}`, at: this.toScreen(d.rect.x + w / 2, d.rect.y + h).map((v, i) => v + (i ? 8 : 0)) };
    this.drawOverlay();
  }

  /** The drag threshold was passed on a selected object: decide what moves. */
  on_press(e, d, x, y) {
    const o = this.doc.get(d.id), { ctx } = this.scene;
    if (!o || o.locked) { this.drag = null; return; }
    const before = this.doc.snapshot();
    if (o.parent && !state.selection.some(id => this.doc.get(id)?.tree && ctx.info.get(o.id).root?.id === id)) {
      this.drag = { ...d, type: 'tree', before };
      return this.on_tree(e, this.drag, x, y);
    }
    if (e.altKey || d.alt) this.actions.duplicate({ inPlace: true });
    const c2 = context(this.doc.data), set = new Set(state.selection);
    const move = new Set();
    for (const id of set) {
      const n = c2.byId.get(id);
      if (!n || n.locked) continue;
      const root = c2.info.get(id).root;
      if (root && root.id !== id) continue;
      move.add(id);
      if (isBox(n)) for (const q of this.doc.nodes) if (q !== n && !q.parent && !q.locked && inBox(q, n)) move.add(q.id);
    }
    const nodes = [...move].map(id => c2.byId.get(id));
    const all = new Set(nodes.flatMap(n => (n.tree ? subtree(n.id, c2) : [n.id])));
    const edges = this.doc.edges.filter(q => set.has(q.id) || (q.pts && all.has(q.a.id) && all.has(q.b.id)));
    if (!nodes.length && edges.length === 1 && edges[0].a.at !== undefined && edges[0].b.at !== undefined) { const q = edges[0]; this.drag = { ...d, type: 'msg', before, q: q.id, a: q.a.at, b: q.b.at }; return this.on_msg(e, this.drag, x, y); }
    if (!nodes.length && !edges.some(q => !q.a.id || !q.b.id)) { this.drag = null; return; }
    this.drag = { ...d, type: 'move', before, all, box: nodes.length ? this.box([...all].map(id => c2.byId.get(id)).filter(n => !c2.hidden(n.id))) : null,
      items: nodes.map(n => ({ n, x: n.x, y: n.y })), edges: edges.map(q => ({ q, a: { ...q.a }, b: { ...q.b }, pts: q.pts && structuredClone(q.pts), whole: (all.has(q.a.id) || !q.a.id) && (all.has(q.b.id) || !q.b.id) })) };
    this.on_move(e, this.drag, x, y);
  }

  on_move(e, d, x, y) {
    let dx = x - d.x, dy = y - d.y;
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    d.guides = [];
    if (d.box && !(e.ctrlKey || e.metaKey)) [dx, dy] = this.snapMove(d, dx, dy);
    for (const { n, x: a, y: b } of d.items) { n.x = r(a + dx); n.y = r(b + dy); }
    for (const it of d.edges) {
      for (const k of ['a', 'b']) if (!it[k].id) { it.q[k].x = r(it[k].x + dx); it.q[k].y = r(it[k].y + dy); }
      if (it.pts && it.whole) it.q.pts = it.pts.map(p => [r(p[0] + dx), r(p[1] + dy)]);
    }
    this.doc.cached = undefined;
    normalize(this.doc.data);
    this.render();
    emit('objchange');
  }

  /** Snap the moving box to the edges and centres of other shapes, otherwise to the grid. */
  snapMove(d, dx, dy) {
    const tol = 6 / this.zoom, b = { x: d.box.x + dx, y: d.box.y + dy, w: d.box.w, h: d.box.h };
    const { ctx } = this.scene;
    const others = this.doc.nodes.filter(n => !d.all.has(n.id) && !ctx.hidden(n.id));
    let bx = null, by = null;
    for (const n of others) {
      if (this.snap) {
        for (const p of [0, 0.5, 1]) for (const q of [0, 0.5, 1]) {
          if ((p === 0.5) !== (q === 0.5)) continue;
          const vx = n.x + n.w * q - (b.x + b.w * p), vy = n.y + n.h * q - (b.y + b.h * p);
          if (Math.abs(vx) < tol && (!bx || Math.abs(vx) < Math.abs(bx.v) - 0.01)) bx = { v: vx, at: n.x + n.w * q };
          if (Math.abs(vy) < tol && (!by || Math.abs(vy) < Math.abs(by.v) - 0.01)) by = { v: vy, at: n.y + n.h * q };
        }
      }
    }
    const G = 10;
    dx += bx ? bx.v : this.grid && this.snap ? Math.round(b.x / G) * G - b.x : 0;
    dy += by ? by.v : this.grid && this.snap ? Math.round(b.y / G) * G - b.y : 0;
    const m = { x: d.box.x + dx, y: d.box.y + dy, w: b.w, h: b.h };
    const lines = (at, k) => {
      const s = k === 'x' ? 'w' : 'h', o = k === 'x' ? 'y' : 'x', os = k === 'x' ? 'h' : 'w';
      const on = [...others.filter(n => [0, 0.5, 1].some(q => Math.abs(n[k] + n[s] * q - at) < 0.1)), m];
      d.guides.push({ [k]: at, a: Math.min(...on.map(n => n[o])) - 8, b: Math.max(...on.map(n => n[o] + n[os])) + 8 });
    };
    if (bx) lines(bx.at, 'x');
    if (by) lines(by.at, 'y');
    return [dx, dy];
  }

  on_resize(e, d, x, y) {
    const n = this.doc.get(d.id), s = d.start, k = d.h, tree = isTree(n);
    let dx = x - d.x, dy = y - d.y;
    const g = this.grid && this.snap && !(e.ctrlKey || e.metaKey) ? v => Math.round(v / 10) * 10 : v => Math.round(v);
    const keep = (e.shiftKey !== ['image', 'icon', 'connector'].includes(n.shape)) && k.length === 2, sym = e.altKey ? 2 : 1;
    let x0 = s.x, y0 = s.y, x1 = s.x + s.w, y1 = s.y + s.h;
    if (k.includes('e')) x1 = g(x1 + dx); if (k.includes('w')) x0 = g(x0 + dx);
    if (k.includes('s')) y1 = g(y1 + dy); if (k.includes('n')) y0 = g(y0 + dy);
    let w = Math.max(12, x1 - x0), h = Math.max(12, y1 - y0);
    if (sym === 2) { if (k.length === 2 || 'ew'.includes(k)) w = Math.max(12, s.w + (w - s.w) * 2); if (k.length === 2 || 'ns'.includes(k)) h = Math.max(12, s.h + (h - s.h) * 2); }
    if (keep) { const q = Math.max(w / s.w, h / s.h); w = Math.round(s.w * q); h = Math.round(s.h * q); }
    if (tree) { n.mw = Math.max(50, sym === 2 || !n.parent ? s.w + (w - s.w) * (sym === 2 ? 1 : 2) : w); } else {
      n.w = w; n.h = h;
      n.x = sym === 2 ? s.x + (s.w - w) / 2 : k.includes('w') ? s.x + s.w - w : s.x;
      n.y = sym === 2 ? s.y + (s.h - h) / 2 : k.includes('n') ? s.y + s.h - h : s.y;
    }
    this.doc.cached = undefined;
    normalize(this.doc.data);
    d.badge = { s: `${Math.round(n.w)} × ${Math.round(n.h)}`, at: this.toScreen(n.x + n.w / 2, n.y + n.h).map((v, i) => v + (i ? 12 : 0)) };
    this.render();
    emit('objchange');
  }

  on_tree(e, d, x, y) {
    const { ctx } = this.scene, n = ctx.byId.get(d.id);
    d.dx = x - d.x; d.dy = y - d.y; d.ghost = true;
    const own = new Set(subtree(d.id, ctx)), q = this.nodeAt(x, y, own, 8);
    d.drop = null;
    if (q && isTree(q)) {
      const g = growth(q, ctx), vert = g === 'l' || g === 'r', f = vert ? (y - q.y) / q.h : (x - q.x) / q.w;
      d.drop = { id: q.id, pos: q.parent && f < 0.28 ? 'before' : q.parent && f > 0.72 ? 'after' : 'in', left: x < q.x + q.w / 2 };
    } else if (!q) {
      const near = this.doc.nodes.some(o => !own.has(o.id) && x > o.x - 50 && x < o.x + o.w + 50 && y > o.y - 40 && y < o.y + o.h + 40);
      d.away = !near && Math.hypot(d.dx, d.dy) > 90;
    }
    this.drawOverlay();
  }

  on_connect(e, d, x, y) {
    const other = d.end === 'b' ? d.edge.a : d.edge.b;
    let n = this.nodeAt(x, y, new Set(), 8 / this.zoom);
    if (n && n.id === other.id && Math.hypot(x - d.x, y - d.y) < 30) n = null;
    const near = n ? this.nearPort(n, e) : {};
    d.target = n?.id || null; d.port = near.p || null;
    this.hover = d.target;
    if (isLife(n)) {
      // level with the other end when it is close: messages are usually horizontal
      const from = isLife(this.doc.get(other.id)) && other.at !== undefined ? this.doc.get(other.id) : null, flat = from && from.y + other.at;
      const py = from && from !== n && Math.abs(y - flat) < 14 / this.zoom ? flat : y;
      d.edge[d.end] = { id: n.id, at: r(lifeAt(n, py - n.y)) };
      if (from || !other.id) d.edge.route = 'straight';
    } else d.edge[d.end] = n ? { id: n.id, ...near } : { x: r(x), y: r(y) };
    this.drawOverlay();
  }

  /** A message moves up and down its lifelines. */
  on_msg(e, d, x, y) {
    const q = this.doc.get(d.q), A = this.doc.get(q.a.id), B = this.doc.get(q.b.id);
    let dy = y - d.y;
    if (this.grid && this.snap && !(e.ctrlKey || e.metaKey)) dy = Math.round((A.y + d.a + dy) / 10) * 10 - A.y - d.a;
    const lo = LIFE + 4 - Math.min(d.a, d.b), hi = Math.min(A.h - d.a, B.h - d.b);
    dy = Math.max(lo, Math.min(hi, dy));
    q.a.at = r(d.a + dy); q.b.at = r(d.b + dy);
    this.doc.cached = undefined;
    this.render();
  }

  on_label(e, d, x, y) {
    const o = this.doc.get(d.id);
    let lt = nearestT(this.scene.routes.get(d.id).pts, x, y);
    if (Math.abs(lt - 0.5) < 0.03) lt = 0.5;
    o.lt = Math.round(lt * 1000) / 1000;
    if (o.lt === 0.5) delete o.lt;
    this.doc.cached = undefined;
    this.render();
  }

  on_seg(e, d, x, y) {
    const o = this.doc.get(d.id), pts = d.pts.pts.map(p => [...p]), a = pts[d.i], b = pts[d.i + 1], v = Math.abs(a[0] - b[0]) < 0.5 ? 0 : 1;
    let p = v ? y : x;
    if (this.grid && this.snap && !(e.ctrlKey || e.metaKey)) p = Math.round(p / 10) * 10;
    a[v] = p; b[v] = p;
    o.pts = pts.slice(1, -1).map(q => q.map(r));
    for (const [k, side] of [['a', d.pts.a], ['b', d.pts.b]]) if (o[k].id && side) o[k].p = side;
    this.doc.cached = undefined;
    this.render();
  }

  up(e, cancelled) {
    this.pointers.delete(e.pointerId);
    if (this.pinch) { if (this.pointers.size < 2) this.pinch = null; this.drag = null; return; }
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.root.classList.remove('panning');
    if (cancelled) { if (d.before) { this.doc.restore(d.before); this.doc.emitChange(); } this.drawOverlay(); return; }
    const [x, y] = this.toWorld(e.clientX, e.clientY);
    const LABEL = { msg: 'Move', move: 'Move', resize: 'Resize', label: 'Move label', seg: 'Change route' };
    if (d.type === 'pan') { if (!d.moved && this.tapEmpty) select(null); this.tapEmpty = false; } else if (LABEL[d.type]) { if (d.moved) this.doc.commitFrom(LABEL[d.type], d.before); else if (d.type === 'label') this.startEditing(d.id); } else if (d.type === 'press') {
      const o = this.doc.get(d.id);
      if (d.was && !e.shiftKey && !e.ctrlKey && !e.metaKey && o) {
        const ids = this.withGroup(o);
        if (ids.length === 1 || state.selection.length > ids.length) select(state.selection.length > ids.length ? ids : [o.id]);
        if (this.coarse && state.selection.length === 1 && performance.now() - (this.lastTap?.t || 0) < 450 && this.lastTap.id === o.id) this.startEditing(o.id);
      }
      this.lastTap = { t: performance.now(), id: d.id };
      if (this.coarse) this.hover = d.id;
    } else if (d.type === 'draw') this.finishDraw(d, x, y);
    else if (d.type === 'connect') this.finishConnect(d, x, y);
    else if (d.type === 'tree') this.finishTree(d, x, y);
    this.drawOverlay();
  }

  cancel() { const d = this.drag; this.drag = null; this.root.classList.remove('panning'); if (d?.before) { this.doc.restore(d.before); this.doc.emitChange(); } this.drawOverlay(); return !!d; }

  finishDraw(d, x, y) {
    const s = SHAPES[d.shape], big = d.rect && d.rect.w > 14 && d.rect.h > 14;
    const b = big ? d.rect : { x: x - s.w / 2, y: y - s.h / 2, w: s.w, h: s.h };
    setTool('select');
    this.actions.addShape(d.shape, null, { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) });
  }

  finishConnect(d, x, y) {
    const { ctx } = this.scene, doc = this.doc;
    if (d.reconnect) {
      if (!d.moved) return;
      doc.change('Reconnect', () => { const o = doc.get(d.reconnect); o[d.end] = d.edge[d.end]; if (d.edge.route) o.route = d.edge.route; delete o.pts; });
      return;
    }
    const from = d.edge.a.id && ctx.byId.get(d.edge.a.id);
    if (!d.moved) {
      if (d.quick && from) { if (isTree(from)) this.actions.addChild(from.id, { side: d.quick === 'w' ? 'l' : 'r' }); else this.actions.quickAdd(from.id, d.quick); } else if (from) select(from.id);
      return;
    }
    if (d.target) {
      if (d.target === d.edge.a.id && Math.hypot(x - d.x, y - d.y) < 40) return;
      // the start side was only a suggestion: let the router pick it, unless the user aimed for a point
      if (d.quick && !d.port && d.edge.a.at === undefined) d.edge.a = { id: d.edge.a.id };
      doc.change('Add connector', () => doc.edges.push(d.edge));
      select(d.edge.id);
      if (d.edge.a.at !== undefined && d.edge.b.at !== undefined) this.startEditing(d.edge.id);
    } else if (from && !isTree(from)) this.actions.quickAdd(from.id, d.quick || null, { x, y, edge: d.edge });
    else if (Math.hypot(x - d.x, y - d.y) > 12) { doc.change('Add connector', () => doc.edges.push(d.edge)); select(d.edge.id); }
    if (state.tool === 'connect' && !d.target) setTool('select');
  }

  finishTree(d) {
    const doc = this.doc;
    if (d.drop) this.actions.moveTopic(d.id, d.drop.id, d.drop.pos, d.drop.left ? 'l' : 'r');
    else if (d.away) this.actions.detachTopic(d.id, d.dx, d.dy);
    void doc;
  }

  dbl(e) {
    // The canvas has captured the pointer, so ask what is really there
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (!this.doc || !target || state.tool === 'hand' || target.closest('.inline-text, [data-port]')) return;
    const id = this.hit({ target });
    // The first click has selected the object, so the second one can hit one of its handles
    if (target.closest('.overlay [data-label], .overlay [data-seg], .overlay [data-end], .overlay [data-h]')) { if (state.selection.length === 1) this.startEditing(state.selection[0]); return; }
    if (id && !'+~'.includes(id[0])) { const o = this.doc.get(id); if (o && !o.locked) { select(id); this.startEditing(id); } return; }
    if (id || state.tool !== 'select') return;
    const [x, y] = this.toWorld(e.clientX, e.clientY), s = SHAPES.round;
    this.actions.addShape('round', null, { x: Math.round(x - s.w / 2), y: Math.round(y - s.h / 2), w: s.w, h: s.h });
  }

  wheel(e) {
    if (!this.doc) return;
    e.preventDefault();
    const b = this.root.getBoundingClientRect(), k = e.deltaMode === 1 ? 16 : 1;
    if (e.ctrlKey || e.metaKey) { this.zoomTo(this.zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY * k)) * 0.008), e.clientX - b.left, e.clientY - b.top); return; }
    this.px -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k; this.py -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k;
    this.mode = 'custom';
    this.transform();
  }

  menu(e) {
    if (!this.doc || e.target.closest('.inline-text')) return;
    e.preventDefault();
    const id = this.hit(e), o = id && !'+~'.includes(id[0]) ? this.doc.get(id) : null;
    this.menuAt = this.toWorld(e.clientX, e.clientY);
    if (o) { if (!state.selection.includes(o.id)) select(this.withGroup(o)); emit('objmenu', { x: e.clientX, y: e.clientY }); } else emit('canvasmenu', { x: e.clientX, y: e.clientY });
  }

  // ─── Typing ─────────────────────────────────────────────────────────────────

  /** Edit the text of a node or a connector in place. merge: part of the undo step that created it. */
  startEditing(id, { all = true, replace, merge = false } = {}) {
    const o = this.doc?.get(id);
    if (!o || o.locked) return;
    this.finishEditing();
    if (this.scene.ctx.hidden(id)) return;
    const area = el('textarea.inline-text', { spellcheck: 'false', 'aria-label': t('Text') });
    area.value = replace ?? (o.text || '');
    this.editing = { id, area, before: this.doc.snapshot(), was: o.text || '', merge };
    if (!state.selection.includes(id) || state.selection.length > 1) select(id);
    this.root.append(area);
    const live = () => { const n = this.doc.get(id); if (!n) return; n.text = area.value; this.doc.cached = undefined; normalize(this.doc.data); this.render(); };
    area.addEventListener('input', live);
    area.addEventListener('blur', () => { if (this.editing?.area === area) this.finishEditing(); });
    area.addEventListener('keydown', e => {
      e.stopPropagation();
      const tree = isTree(this.doc.get(id));
      const done = e.key === 'Escape' || (e.key === 'Enter' && !e.isComposing && ((tree && !e.shiftKey) || e.ctrlKey || e.metaKey));
      if (done) { e.preventDefault(); this.finishEditing(); this.root.focus({ preventScroll: true }); return; }
      if (e.key === 'Tab') { e.preventDefault(); this.finishEditing(); this.root.focus({ preventScroll: true }); if (tree) this.actions.addChild(id); }
    });
    if (replace !== undefined) live();
    this.render();
    area.focus({ preventScroll: true });
    if (all && replace === undefined) area.select(); else area.setSelectionRange(area.value.length, area.value.length);
    emit('editing', id);
  }

  placeEditor() {
    const { id, area } = this.editing, o = this.doc.get(id), z = this.zoom, { ctx, routes } = this.scene;
    if (!o) return;
    let box, st;
    const css = { textAlign: 'center' };
    if (o.a) {
      const q = routes.get(id);
      if (!q) return;
      const l = labelBox(o, q);
      st = { size: o.size || 13, bold: o.bold, italic: o.italic, color: o.color || ctx.theme.ink, align: 'center' };
      const w = Math.max(l.w, 60);
      box = [l.x + l.w / 2 - w / 2, l.y + 2, w, l.h - 4];
      css.background = ctx.theme.bg;
    } else {
      st = resolve(o, ctx);
      const b = textBox(st.shape, o.w, o.h);
      if (st.def.table) { box = [o.x + b[0], o.y + b[1], b[2], Math.max(b[3], (String(o.text).split('\n').length) * st.size * LINE)]; css.background = 'var(--surface)'; st.color = 'var(--text)'; } else {
        const lay = layoutText(o.text || ' ', st, b[2]), top = st.valign === 'top' || ['icon', 'image'].includes(st.shape) ? b[1] : st.valign === 'bottom' ? b[1] + b[3] - lay.h : b[1] + (b[3] - lay.h) / 2;
        const plain = layoutText(o.text || ' ', { ...st, card: false }, b[2]).h;
        box = [o.x + b[0], o.y + top, b[2], Math.max(lay.h, plain)];
      }
      if (['icon', 'image', 'actor'].includes(st.shape)) st.color = ctx.theme.ink;
      css.textAlign = st.align;
    }
    const [x, y] = this.toScreen(box[0], box[1]);
    Object.assign(area.style, { left: `${x - 1}px`, top: `${y}px`, width: `${box[2] * z + 3}px`, height: `${box[3] * z + 2}px`, fontSize: `${st.size * z}px`, lineHeight: LINE, fontFamily: STACK, fontWeight: st.bold && !st.card ? 700 : 400, fontStyle: st.italic ? 'italic' : 'normal', color: st.color, caretColor: st.color, background: 'transparent', ...css });
    area.scrollTop = 0;
  }

  finishEditing() {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    ed.area.remove();
    const o = this.doc.get(ed.id);
    if (o) {
      o.text = ed.area.value.replace(/\s+$/, '');
      if (o.a && !o.text) delete o.text;
      if (o.shape === 'text' && !o.text && !isTree(o)) { this.doc.nodes.splice(this.doc.nodes.indexOf(o), 1); select(null); }
      if (ed.merge) { normalize(this.doc.data); this.doc.emitChange({ label: 'Edit text' }); } else this.doc.commitFrom('Edit text', ed.before);
    }
    this.render();
    emit('editing', null);
  }
}
