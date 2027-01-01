// view.js
// The page view: keeps the page in step with the document (both ways), lays it out and zooms it.

import { emit } from './store.js';
import { fromHtml, toHtml, childrenHtml, hydrate, tidy, paraOf, posOf, pointOf, textLen } from './model.js';
import { Pager, PX } from './pager.js';
import { stylesCss } from './styles.js';
import { fontsReady } from './fonts.js';

const WATCH = ['data-r', 'data-p', 'data-s', 'data-i', 'data-t', 'data-w', 'data-c', 'data-f', 'data-k', 'data-n', 'data-toc', 'colspan', 'rowspan'];

export class View {
  constructor(host) {
    this.host = host;
    this.canvas = document.createElement('div'); this.canvas.className = 'canvas';
    this.stage = document.createElement('div'); this.stage.className = 'stage live';
    this.canvas.append(this.stage); host.append(this.canvas);
    this.pager = new Pager(this.stage);
    this.flow = this.pager.flow;
    this.css = document.createElement('style'); document.head.append(this.css);
    this.cache = new WeakMap();         // block → stored HTML
    this.watch = new MutationObserver(list => this.seen(list));
    this.zoom = 1; this.fit = true;
    this.hf = null;                     // header or footer being edited: { el, part, kind, page }
    this.busy = 0;
    let tall = 0;
    new ResizeObserver(() => {
      if (this.fit || this.textView) this.fitWidth(); else this.place();
      // The keyboard of a phone has come up: keep the cursor in sight
      if (host.clientHeight < tall - 100 && this.stage.contains(document.activeElement)) requestAnimationFrame(() => this.reveal(this.caretRect()));
      tall = host.clientHeight;
    }).observe(host);
  }

  // ─── Document → page ───────────────────────────────────────────────────────

  async setDoc(doc) {
    this.flush?.();
    if (this.doc) this.doc.viewScroll = [this.host.scrollLeft, this.host.scrollTop];
    this.doc?.removeEventListener('change', this.onDoc);
    this.leaveHf?.(true);
    this.doc = doc;
    this.watch.disconnect();
    this.flow.replaceChildren();
    if (!doc) return;
    this.onDoc = e => this.changed(e.detail);
    doc.addEventListener('change', this.onDoc);
    doc.viewState = () => this.viewState();
    this.pager.setDoc(doc);
    this.styles = null; this.lists = null;
    this.stage.classList.add('loading');
    this.flow.lang = doc.meta.language || document.documentElement.lang || 'en';
    this.sync();
    this.watch.observe(this.flow, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: WATCH });
    const job = this.job = (async () => {
      await fontsReady(this.stage);
      if (this.doc !== doc) return;
      this.layout();
      await fontsReady(this.stage); // headers and notes may bring other fonts
      if (this.doc !== doc) return;
      this.pager.heights.clear(); this.layout();
      if (this.fit) this.fitWidth();
      this.stage.classList.remove('loading');
      const [x, y] = doc.viewScroll || [0, 0];
      this.host.scrollTo(x || this.host.scrollLeft, y);
      emit('shown');
    })();
    return job;
  }

  changed(detail) {
    if (this.busy) return;
    const hf = detail.undo && this.hf, at = document.activeElement, note = detail.undo && at?.classList.contains('note') && this.stage.contains(at) ? at.dataset.note : '';
    if (note) at.blur(); // what has the focus is not drawn again
    if (hf) this.leaveHf(true);
    const restyled = this.sync();
    if (detail.undo) this.restoreView(detail.view);
    this.after(restyled);
    if (note && this.doc.notes[note]) this.openNote?.(note);
  }
  /** Lay out after a change; new fonts are waited for first. */
  after(restyled = false) {
    if (restyled) fontsReady(this.stage).then(() => { this.pager.heights.clear(); this.pager.tabCache?.clear(); this.pager.markW?.clear(); this.layout(); });
    this.layout();
  }

  /** Bring the page to the state of the document, touching only what differs. Returns true when styles changed. */
  sync() {
    const { doc, flow, pager } = this;
    const restyle = this.styles !== doc.styles || this.lists !== doc.lists;
    if (restyle) {
      this.css.textContent = stylesCss(doc, '.doc');
      this.styles = doc.styles; this.lists = doc.lists;
      pager.heights.clear(); pager.tabCache?.clear(); pager.docStamp = (pager.docStamp || 0) + 1; pager.numStyles = null;
    }
    this.seen(this.watch.takeRecords());
    for (const c of flow.querySelectorAll('.colpart')) c.replaceWith(...c.childNodes);
    const old = new Map([...flow.children].filter(s => s.dataset.sec).map(s => [s.dataset.sec, s]));
    let at = flow.firstElementChild;
    for (const s of doc.body) {
      let el = old.get(s.sec);
      if (!el) { el = document.createElement('section'); el.dataset.sec = s.sec; }
      old.delete(s.sec);
      if (el !== at) flow.insertBefore(el, at); else at = at.nextElementSibling;
      this.syncBlocks(el, s.blocks);
    }
    for (const el of old.values()) el.remove();
    if (restyle) { pager.clear(); hydrate(flow, doc); }
    return restyle;
  }
  syncBlocks(el, blocks) {
    const have = [...el.children];
    let a = 0, b = have.length, y = blocks.length;
    while (a < b && a < y && this.htmlOf(have[a]) === blocks[a]) a++;
    while (b > a && y > a && this.htmlOf(have[b - 1]) === blocks[y - 1]) { b--; y--; }
    if (a === b && a === y) return;
    for (const n of have.slice(a, b)) n.remove();
    const f = fromHtml(blocks.slice(a, y).join('')), fresh = [...f.children];
    el.insertBefore(f, have[b] || null);
    fresh.forEach(n => hydrate(n, this.doc));
  }

  // ─── Page → document ───────────────────────────────────────────────────────

  blockOf(n) { while (n && n.parentElement && !(n.parentElement.dataset?.sec || n.parentElement.className === 'colpart')) n = n.parentElement; return n?.parentElement ? n : null; }
  seen(list) { for (const m of list) { const b = this.blockOf(m.target); if (b) this.cache.delete(b); } }
  htmlOf(b) {
    let h = this.cache.get(b);
    if (h === undefined) { h = toHtml(b); this.cache.set(b, h); }
    return h;
  }
  /** Store what the page shows in the document. */
  read() {
    const { doc } = this;
    this.seen(this.watch.takeRecords());
    const was = new Map(doc.body.map(s => [s.sec, s]));
    let same = true;
    const body = this.pager.sections().map(el => {
      const blocks = this.pager.blocks(el).map(b => this.htmlOf(b)).filter(Boolean), o = was.get(el.dataset.sec);
      if (o && o.blocks.length === blocks.length && o.blocks.every((x, i) => x === blocks[i])) return o;
      same = false;
      return { sec: el.dataset.sec, blocks };
    });
    if (!same || body.length !== doc.body.length || body.some((s, i) => s !== doc.body[i])) doc.body = body;
    if (doc.sections.length !== body.length || doc.sections.some((s, i) => s.id !== body[i].sec)) doc.sections = body.map(b => doc.section(b.sec)).filter(Boolean);
    if (this.hf?.el.isConnected) { const { part, el } = this.hf, html = childrenHtml(el); if (doc.parts[part] && doc.parts[part].html !== html) doc.parts = { ...doc.parts, [part]: { ...doc.parts[part], html } }; }
    for (const el of this.stage.querySelectorAll('.note[data-dirty]')) { const id = el.dataset.note, html = childrenHtml(el); delete el.dataset.dirty; if (doc.notes[id] && doc.notes[id].html !== html) doc.notes = { ...doc.notes, [id]: { ...doc.notes[id], html } }; }
  }

  // ─── Layout and zoom ───────────────────────────────────────────────────────

  /** Phones: show the text as wide as the screen instead of whole pages. */
  setTextView(on) {
    if (this.textView === on) return;
    this.textView = on;
    this.leaveHf?.();
    if (on) this.zoom = this.textZoom ||= 1.1; else this.fit = true;
    this.pager.heights.clear(); this.pager.tabCache?.clear();
    this.layout();
    this.host.scrollTo(0, 0);
    if (!on) this.fitWidth(); else emit('zoom');
  }
  /** Runs `job` with real pages, whatever is on the screen. */
  paged(job) {
    if (!this.textView || this.inPages) return job();
    const top = this.host.scrollTop, back = () => { this.inPages = false; this.pager.heights.clear(); this.layout(); this.host.scrollTop = top; };
    this.inPages = true; this.pager.heights.clear(); this.layout();
    let r;
    try { r = job(); } catch (err) { back(); throw err; }
    if (r?.then) return r.finally(back);
    back();
    return r;
  }

  layout() {
    if (!this.doc || !this.flow.firstElementChild) return;
    this.pager.textWidth = this.textView && !this.inPages ? Math.max(200, this.host.clientWidth / this.zoom) : 0;
    this.pager.textHeight = this.host.clientHeight / this.zoom;
    clearTimeout(this.timer); this.timer = 0;
    const t = performance.now();
    this.pager.zoom = this.zoom;
    this.scale();   // what is measured must already have the zoom it is divided by
    this.pager.layout(); this.pager.render();
    this.cost = performance.now() - t;
    this.place();
    emit('layout');
  }
  /** Lay out soon: at once in short documents, in a pause in long ones. */
  soon(force = false) {
    if (force) this.force = true;
    if (this.timer) { if (this.cost < 25) return; clearTimeout(this.timer); }
    this.timer = setTimeout(() => {
      this.timer = 0;
      if (!this.force && this.pager.unchanged()) return;
      this.force = false;
      if (this.composing) { this.soon(true); return; }
      this.layout();
    }, this.cost > 25 ? Math.min(150 + this.cost * 4, 900) : 0);
  }
  scale() { this.stage.style.transform = this.zoom === 1 ? '' : `scale(${this.zoom})`; }
  place() {
    if (!this.doc) return;
    const z = this.zoom, w = (this.pager.width || 0) * z, h = (this.pager.height || 0) * z;
    this.scale();
    this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`;
  }
  setZoom(z, keep = true) {
    z = Math.max(0.25, Math.min(4, z));
    if (this.textView) {
      // Larger letters, and the lines break again at the edge of the screen
      const { host } = this, at = host.scrollTop / Math.max(1, host.scrollHeight);
      this.zoom = this.textZoom = Math.max(0.6, Math.min(3, z));
      this.layout(); host.scrollTop = at * host.scrollHeight;
      emit('zoom');
      return;
    }
    const { host } = this, mid = (host.scrollTop + host.clientHeight / 2 - 22) / this.zoom, midX = (host.scrollLeft + host.clientWidth / 2) / this.zoom;
    this.zoom = z; this.pager.zoom = z;
    this.place();
    if (keep) { host.scrollTop = mid * z + 22 - host.clientHeight / 2; if (this.canvas.offsetWidth > host.clientWidth) host.scrollLeft = midX * z - host.clientWidth / 2; }
    emit('zoom');
  }
  zoomTo(z) { this.fit = false; this.setZoom(z); }
  zoomStep(d) { const S = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4]; this.zoomTo(d > 0 ? S.find(s => s > this.zoom + 0.01) || 4 : S.findLast(s => s < this.zoom - 0.01) || 0.25); }
  fitWidth() {
    this.fit = true;
    if (!this.doc) return;
    if (this.textView) { if (!this.inPages && Math.abs(this.pager.textWidth - Math.max(200, this.host.clientWidth / this.zoom)) > 0.5) this.layout(); return; }
    const page = this.currentPage(), w = page?.w || this.pager.width || 794, room = this.host.clientWidth - (this.host.clientWidth < 700 ? 16 : 56);
    if (room > 100) this.setZoom(Math.min(room / w, this.host.clientWidth < 700 ? 1.5 : 1));
    if (page && this.pager.width > w + 2) this.host.scrollLeft = (page.x + w / 2) * this.zoom + this.stage.parentElement.offsetLeft + this.stage.offsetLeft - this.host.clientWidth / 2;
  }
  fitPage() { if (this.textView) return; this.fit = false; const p = this.currentPage(); if (p) { this.setZoom(Math.min((this.host.clientHeight - 40) / p.h, (this.host.clientWidth - 40) / p.w)); this.goPage(p.i); } }

  currentPage() {
    const y = (this.host.scrollTop + this.host.clientHeight * 0.4 - 22) / this.zoom;
    return this.pager.pages.length ? this.pager.pageAt(y) : null;
  }
  goPage(i) { const p = this.pager.pages[Math.max(0, Math.min(i, this.pager.pages.length - 1))]; if (p) this.host.scrollTo({ top: p.y * this.zoom + 8 }); }
  /** Bring a rectangle on the screen into view. */
  reveal(rect, near = 60) {
    if (!rect) return;
    const h = this.host.getBoundingClientRect();
    if (rect.top < h.top + 10) this.host.scrollTop -= h.top - rect.top + near; else if (rect.bottom > h.bottom - 20) this.host.scrollTop += rect.bottom - h.bottom + near;
    if (rect.left < h.left + 4) this.host.scrollLeft -= h.left - rect.left + 40; else if (rect.left > h.right - 10) this.host.scrollLeft += rect.left - h.right + 40;
  }
  show(node) { if (!node) return; const r = node.getBoundingClientRect(), h = this.host.getBoundingClientRect(); if (r.top < h.top + 20 || r.top > h.bottom - 80) this.host.scrollTop += r.top - h.top - Math.min(120, h.height / 4); }

  // ─── Where the cursor is, in a form that survives undo ─────────────────────

  roots() { return [this.flow, this.hf?.el].filter(Boolean); }
  allParas(root = this.flow) { return [...root.querySelectorAll('p')].filter(p => !p.closest('.toc, .ends')); }
  viewState() {
    const s = getSelection();
    if (!s.rangeCount || !this.flow.contains(s.focusNode)) return null;
    const a = this.near(s.anchorNode, s.anchorOffset), b = s.isCollapsed ? a : this.near(s.focusNode, s.focusOffset);
    if (!a || !b) return null;
    const ps = this.allParas(), ia = ps.indexOf(a.p);
    return ia < 0 ? null : [ia, a.o, b === a ? ia : ps.indexOf(b.p), b.o];
  }
  restoreView(v) {
    if (!v) return;
    const ps = this.allParas(), p = i => ps[Math.max(0, Math.min(i, ps.length - 1))];
    if (!ps.length) return;
    const a = p(v[0]), b = p(v[2]);
    this.select({ p: a, o: Math.min(v[1], textLen(a)) }, { p: b, o: Math.min(v[3], textLen(b)) });
  }
  /** The nearest text position to any place in the page. */
  near(node, off) {
    let p = paraOf(node);
    if (p && !p.closest('.toc, .ends')) return posOf(node, off);
    const root = this.rootOf(node);
    if (!root) return null;
    const ps = this.allParas(root);
    if (!ps.length) return null;
    const r = document.createRange(); r.setStart(node, off);
    p = ps.find(x => r.comparePoint(x, 0) >= 0);
    return p ? { p, o: 0 } : { p: ps.at(-1), o: textLen(ps.at(-1)) };
  }
  rootOf(node) { const n = node?.nodeType === 1 ? node : node?.parentElement; return n?.closest?.('.hf.editing, .note, .flow') || null; }
  select(a, b = a, { focus = true } = {}) {
    const root = this.rootOf(a.p), s = getSelection();
    if (!root) return;
    if (focus && document.activeElement !== root) { this.moving = true; root.focus({ preventScroll: true }); this.moving = false; }
    const x = pointOf(a, a === b ? -1 : 1), y = a === b ? x : pointOf(b, -1);
    s.setBaseAndExtent(x[0], x[1], y[0], y[1]);
    this.selection?.(); // remember it now, the event comes later
  }
  caretRect() {
    const s = getSelection();
    if (!s.rangeCount) return null;
    const r = document.createRange(); r.setStart(s.focusNode, s.focusOffset);
    const c = r.getClientRects()[0];
    if (c) return c;
    const pos = this.near(s.focusNode, s.focusOffset);
    if (!pos) return null;
    const n = s.focusNode.nodeType === 1 ? s.focusNode.childNodes[s.focusOffset] || s.focusNode.lastChild : null;
    return (n?.nodeType === 1 ? n : pos.p).getBoundingClientRect();
  }
}
export { tidy, PX };
