// viewer.js
// The WYSIWYG page view. Pages come from the layout engine and are drawn as SVG
// with the same fonts and positions as the exported PDF. Text is edited right on
// the page; entries and bullets can be added, dragged and removed in place.

import { state, emit, on, select } from './store.js';
import { el, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { layout } from './layout.js';
import { FAMILIES, loadFamily, familyReady, measure } from './fonts.js';
import { parseBind, HAS_BULLETS, newItem, uid, FIELDS, PROFILE_FIELDS, LETTER_FIELDS } from './doc.js';
import { processPhoto } from './ops.js';
import { dock, isPhone, bringIntoView } from '../../shared/phone.js';

const PX = 4 / 3;            // CSS pixels per point at 100 %
const SVGNS = 'http://www.w3.org/2000/svg';
const PAD = 28;

const photoCache = new Map();
export async function photoFor(data) {
  const p = data.profile.photoDataUrl;
  if (!p || !data.style.showPhoto) return null;
  const key = JSON.stringify([p.length, p.slice(-64), data.style.photo]);
  if (!photoCache.has(key)) {
    if (photoCache.size > 8) photoCache.clear();
    photoCache.set(key, processPhoto(p, data.style.photo).catch(() => p));
  }
  return photoCache.get(key);
}

/** Make sure fonts and the cropped photo are ready, then lay out. */
export async function prepareLayout(data, opts = {}) {
  const tplFont = opts.templateId ? (await import('./templates.js')).template(opts.templateId).font : null;
  await loadFamily(tplFont || data.style.fontFamily);
  if (!familyReady('inter')) await loadFamily('inter');
  const photo = await photoFor(data);
  return layout(data, { ...opts, photo });
}

/** Render laid-out page elements into an <svg>. */
export function pageSvg(page, { hideBind = null, thumb = false } = {}) {
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${page.w} ${page.h}`);
  svg.setAttribute('class', 'rp-svg');
  svg.setAttribute('aria-hidden', 'true');
  const parts = [`<rect x="0" y="0" width="${page.w}" height="${page.h}" fill="#fff"/>`];
  for (const e of [...page.bg, ...page.els]) parts.push(svgEl(e, hideBind, thumb));
  svg.innerHTML = parts.join('');
  return svg;
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function svgEl(e, hideBind, thumb) {
  if (e.t === 'rect') return `<rect x="${e.x}" y="${e.y}" width="${Math.max(0, e.w)}" height="${Math.max(0, e.h)}" rx="${e.r || 0}" fill="${e.fill}"/>`;
  if (e.t === 'line') return `<line x1="${e.x1}" y1="${e.y1}" x2="${e.x2}" y2="${e.y2}" stroke="${e.color}" stroke-width="${e.width}"/>`;
  if (e.t === 'image') return `<image x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" href="${esc(e.src)}" preserveAspectRatio="xMidYMid slice"/>`;
  if (e.t === 'text') {
    const fam = FAMILIES[e.fam]?.css || FAMILIES.inter.css;
    const hidden = hideBind && e.bind === hideBind ? ' visibility="hidden"' : '';
    const len = e.w > 0.5 && !thumb ? ` textLength="${e.w.toFixed(3)}" lengthAdjust="spacing"` : '';
    const tr = e.tracking ? ` letter-spacing="${e.tracking}"` : '';
    const bind = e.bind ? ` data-bind="${esc(e.bind)}"` : '';
    return `<text x="${e.x.toFixed(3)}" y="${e.y.toFixed(3)}" font-family="${esc(fam)}" font-size="${e.size}" font-weight="${e.b ? 700 : 400}" font-style="${e.i ? 'italic' : 'normal'}" fill="${e.color}"${tr}${len}${bind}${hidden}${e.ph ? ' class="ph"' : ''}>${esc(e.text)}</text>`;
  }
  return '';
}

export class Viewer {
  constructor(root) {
    this.root = root;
    this.doc = null;
    this.zoom = 1;
    this.mode = 'fit-width';
    this.current = 0;
    this.preview = false;
    this.result = null;
    this.pagesEl = el('div.rpages');
    this.root.append(this.pagesEl);
    this.editor = null;      // { bind, input, before, page }
    this.renderSeq = 0;
    this.hover = null;

    this.ro = new ResizeObserver(() => { if (this.mode !== 'custom') this.applyFit(); });
    this.ro.observe(this.root);
    this.root.addEventListener('scroll', () => this.trackCurrent(), { passive: true });
    this.bindPointer();
    this.bindPinch();
    on('selection', () => this.paintSelection());
  }

  setDoc(doc) {
    this.finishEditing();
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = e => { if (!e.detail?.live || this.editor) this.schedule(); else this.schedule(); };
    doc?.addEventListener('change', this.onChange);
    this.pagesEl.replaceChildren();
    this.result = null;
    if (doc) { this.mode = 'fit-width'; this.render().then(() => { this.applyFit(); this.root.scrollTop = 0; }); }
  }

  schedule() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); });
  }

  async render() {
    const doc = this.doc;
    if (!doc) return;
    const seq = ++this.renderSeq;
    let res;
    try {
      res = await prepareLayout(doc.data, { mode: this.preview ? 'print' : 'edit' });
    } catch (err) { console.error(err); return; }
    if (seq !== this.renderSeq || doc !== this.doc) return;
    this.result = res;
    this.draw();
    emit('rendered', res);
  }

  get scale() { return this.zoom * PX; }

  draw() {
    const res = this.result;
    if (!res) return;
    const s = this.scale;
    // On phones the text stays visible on the page while it is edited below it
    const hideBind = (!this.editor?.docked && this.editor?.bind) || null;
    const els = [...this.pagesEl.querySelectorAll(':scope > .rpage')];
    res.pages.forEach((page, i) => {
      let pe = els[i];
      if (!pe) { pe = el('div.rpage', { dataset: { index: i } }, el('div.rp-ui')); this.pagesEl.append(pe); }
      pe.style.width = `${page.w * s}px`;
      pe.style.height = `${page.h * s}px`;
      const svg = pageSvg(page, { hideBind });
      const old = pe.querySelector('svg');
      if (old) old.replaceWith(svg); else pe.prepend(svg);
      this.drawUi(pe.querySelector('.rp-ui'), page, i);
    });
    for (const extra of els.slice(res.pages.length)) extra.remove();
    this.root.dataset.pages = res.pages.length;
    this.root.classList.toggle('preview', this.preview);
    this.positionEditor();
    this.paintSelection();
    this.showHover(this.hover, true);
    emit('zoom', this.zoom);
  }

  /** Hit areas for fields, entries and headings (percent of the page). */
  drawUi(ui, page, index) {
    const pct = (v, total) => `${(v / total) * 100}%`;
    const nodes = [];
    const order = { section: 0, heading: 1, header: 1, item: 2, bullet: 3, level: 4, photo: 4, field: 5 };
    for (const b of [...page.blocks].sort((a, z) => (order[a.kind] ?? 0) - (order[z.kind] ?? 0))) {
      if (!['field', 'item', 'heading', 'header', 'bullet', 'level', 'photo', 'section'].includes(b.kind)) continue;
      const n = el(`div.rb.rb-${b.kind}`, { style: { left: pct(b.x, page.w), top: pct(b.y, page.h), width: pct(b.w, page.w), height: pct(b.h, page.h) } });
      n.block = b; n.pageIndex = index;
      if (b.kind === 'field') { n.dataset.bind = b.bind; if (b.bind === this.editor?.bind) n.classList.add('editing'); }
      if (b.kind === 'item') n.dataset.key = `${b.sec}|${b.item}`;
      if (b.kind === 'section' || b.kind === 'heading') n.dataset.sec = b.sec;
      if (b.kind === 'bullet') n.dataset.key = `b:${b.sec}:${b.item}:${b.n}`;
      nodes.push(n);
    }
    ui.replaceChildren(...nodes);
  }

  paintSelection() {
    const s = state.selection;
    for (const n of this.pagesEl.querySelectorAll('.rb.selected')) n.classList.remove('selected');
    if (!s) return;
    if (s.item) for (const n of this.pagesEl.querySelectorAll(`.rb-item[data-key="${CSS.escape(`${s.sec}|${s.item}`)}"]`)) n.classList.add('selected');
    else if (s.sec === 'profile') for (const n of this.pagesEl.querySelectorAll('.rb-header')) n.classList.add('selected');
    else for (const n of this.pagesEl.querySelectorAll(`.rb-section[data-sec="${CSS.escape(s.sec)}"]`)) n.classList.add('selected');
  }

  // ─── Zoom & scrolling ───────────────────────────────────────────────

  pageSize() { const p = this.result?.pages[0]; return p ? [p.w, p.h] : [595.28, 841.89]; }

  applyFit() {
    if (!this.doc) return;
    const [w, h] = this.pageSize();
    const mobile = document.body.classList.contains('mobile');
    const pad = mobile ? 16 : PAD * 2 + 40;
    const availW = this.root.clientWidth - pad, availH = this.root.clientHeight - PAD * 2;
    if (availW <= 0) return;
    let z = availW / (w * PX);
    if (this.mode === 'fit-page') z = Math.min(z, availH / (h * PX));
    if (this.mode === 'fit-width' && !mobile) z = Math.min(z, 1.6);
    this.setZoom(z, false);
  }

  fit(mode) { this.mode = mode; this.applyFit(); }

  zoomTo(z, anchor) { this.mode = 'custom'; this.setZoom(z, true, anchor); }

  zoomStep(dir) {
    const steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
    const z = this.zoom;
    const next = dir > 0 ? steps.find(s => s > z + 0.01) : [...steps].reverse().find(s => s < z - 0.01);
    if (next) this.zoomTo(next);
  }

  setZoom(z, keepCenter = true, anchor) {
    z = Math.max(0.2, Math.min(5, z));
    if (Math.abs(z - this.zoom) < 0.001 && this.result) { emit('zoom', z); return; }
    const r = this.root;
    const ax = anchor ? anchor.x : r.clientWidth / 2, ay = anchor ? anchor.y : r.clientHeight / 2;
    const fx = (r.scrollLeft + ax) / Math.max(1, r.scrollWidth), fy = (r.scrollTop + ay) / Math.max(1, r.scrollHeight);
    this.zoom = z;
    this.draw();
    if (keepCenter) { r.scrollLeft = fx * r.scrollWidth - ax; r.scrollTop = fy * r.scrollHeight - ay; }
    emit('zoom', z);
  }

  scrollToIndex(i) {
    const pe = this.pagesEl.children[i];
    if (!pe) return;
    this.root.scrollTo({ top: pe.offsetTop - 16, behavior: 'smooth' });
    this.current = i; emit('page', i);
  }

  trackCurrent() {
    const mid = this.root.scrollTop + this.root.clientHeight / 2;
    let best = 0;
    [...this.pagesEl.children].forEach((p, i) => { if (p.offsetTop <= mid) best = i; });
    if (best !== this.current) { this.current = best; emit('page', best); }
  }

  get pageCount() { return this.result?.pages.length || 0; }

  setPreview(on_) {
    this.finishEditing();
    this.preview = on_;
    this.render();
  }

  // ─── Pointer: hover, select, edit, drag ────────────────────────────

  bindPointer() {
    const pe = this.pagesEl;
    pe.addEventListener('pointermove', e => {
      if (this.drag || e.pointerType === 'touch') return;
      const rb = e.target.closest?.('.rb, .hov');
      if (!rb) { if (!e.target.closest('.hov-ui')) this.showHover(null); return; }
      if (rb.closest('.hov-ui')) return;
      const key = this.hoverKeyAt(e);
      this.showHover(key);
    });
    pe.addEventListener('pointerleave', e => { if (!e.relatedTarget?.closest?.('.hov-ui')) this.showHover(null); });
    pe.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('.hov-ui, .inline-ed')) return;
      const rb = e.target.closest('.rb');
      if (!rb) {
        if (e.target.closest('.rpage')) { this.finishEditing(); select(null); }
        return;
      }
      const b = rb.block;
      if (b.kind === 'field') {
        e.preventDefault();
        this.startEditing(b.bind, { at: e, page: rb.pageIndex });
        return;
      }
      if (b.kind === 'level') {
        e.preventDefault();
        const r = rb.getBoundingClientRect();
        const lvl = Math.max(1, Math.min(5, Math.ceil(((e.clientX - r.left) / r.width) * 5)));
        this.finishEditing();
        this.doc.change('Change level', () => { const it = this.doc.item(b.sec, b.item); if (it) it.level = lvl; });
        select(b.sec, b.item);
        return;
      }
      this.finishEditing();
      if (b.kind === 'photo' || b.kind === 'header') { select('profile'); return; }
      const item = this.itemAt(e);
      if (item) { select(item.sec, item.item); return; }
      if (b.kind === 'heading' || b.kind === 'section') { select(b.sec); return; }
      select(null);
    });
    pe.addEventListener('dblclick', e => {
      const rb = e.target.closest('.rb');
      if (rb?.block?.kind === 'photo') emit('photo');
    });
    pe.addEventListener('contextmenu', e => {
      const rb = e.target.closest('.rb');
      if (!rb || e.target.closest('.inline-ed')) return;
      e.preventDefault();
      const item = this.itemAt(e);
      if (item) { select(item.sec, item.item); emit('itemmenu', { x: e.clientX, y: e.clientY, ...item }); return; }
      const sec = rb.block.sec;
      if (sec) { select(sec); emit('sectionmenu', { x: e.clientX, y: e.clientY, sec }); }
    });
  }

  itemAt(e) {
    const els = document.elementsFromPoint(e.clientX, e.clientY);
    const it = els.find(n => n.classList?.contains('rb-item'));
    return it ? { sec: it.block.sec, item: it.block.item } : null;
  }

  hoverKeyAt(e) {
    const els = document.elementsFromPoint(e.clientX, e.clientY);
    const it = els.find(n => n.classList?.contains('rb-item'));
    const bl = els.find(n => n.classList?.contains('rb-bullet'));
    const hd = els.find(n => n.classList?.contains('rb-heading'));
    if (it) return { key: `${it.block.sec}|${it.block.item}`, bullet: bl ? bl.dataset.key : null };
    if (hd) return { key: `sec:${hd.block.sec}` };
    return null;
  }

  /** Hover affordances: drag grip and buttons on entries and headings. */
  showHover(h, force = false) {
    const key = h?.key ? `${h.key}#${h.bullet || ''}` : null;
    if (!force && key === this.hoverSig) return;
    this.hoverSig = key;
    this.hover = h;
    this.pagesEl.querySelectorAll('.hov-ui').forEach(n => n.remove());
    this.pagesEl.querySelectorAll('.rb.hover').forEach(n => n.classList.remove('hover'));
    const doc = this.doc;
    if (!h || !doc || this.preview) return;
    const sel = state.selection;
    if (h.key.startsWith('sec:')) {
      const secId = h.key.slice(4);
      const sec = doc.section(secId);
      const head = this.pagesEl.querySelector(`.rb-heading[data-sec="${CSS.escape(secId)}"]`);
      if (!sec || !head) return;
      head.classList.add('hover');
      const bar = el('div.hov-ui.hov-bar',
        btn('plus', 'Add entry', () => emit('additem', { sec: secId })),
        btn('eyeOff', 'Hide section', () => doc.change('Hide section', () => { sec.visible = false; })),
        btn('more', 'More', ev => { const r = ev.currentTarget.getBoundingClientRect(); emit('sectionmenu', { x: r.left, y: r.bottom + 4, sec: secId }); }));
      this.place(bar, head, 'right-top');
      return;
    }
    const [secId, itemId] = h.key.split('|');
    const sec = doc.section(secId);
    const item = doc.item(secId, itemId);
    if (!sec || !item) return;
    const blocks = [...this.pagesEl.querySelectorAll(`.rb-item[data-key="${CSS.escape(h.key)}"]`)];
    if (!blocks.length) return;
    blocks.forEach(b => b.classList.add('hover'));
    const first = blocks[0], last = blocks[blocks.length - 1];
    if (sec.type !== 'summary') {
      const grip = el('div.hov-ui.hov-grip', { 'data-tip': 'Drag to reorder', html: icon('grip', 14) });
      grip.addEventListener('pointerdown', ev => this.startDrag(ev, 'item', { sec: secId, item: itemId }));
      this.place(grip, first, 'left');
      const bar = el('div.hov-ui.hov-bar',
        btn('plus', 'Add entry below', () => emit('additem', { sec: secId, after: itemId })),
        btn('duplicate', 'Duplicate', () => emit('dupitem', { sec: secId, item: itemId })),
        btn('trash', 'Delete', () => emit('delitem', { sec: secId, item: itemId })));
      this.place(bar, first, 'right-top');
    }
    if (HAS_BULLETS.has(sec.type)) {
      const add = el('button.hov-ui.hov-add', { type: 'button', 'data-tip': 'Add bullet', 'aria-label': t('Add bullet') }, el('span', { html: icon('plus', 12) }), el('span.hov-add-label', t('Add bullet')));
      add.addEventListener('pointerdown', ev => ev.stopPropagation());
      add.addEventListener('click', () => this.addBullet(secId, itemId, (item.bullets || []).length));
      const lastBullet = [...this.pagesEl.querySelectorAll(`.rb-bullet[data-key^="${CSS.escape(`b:${secId}:${itemId}:`)}"]`)].pop();
      this.place(add, lastBullet || last, 'margin');
      if (h.bullet) {
        const bEl = this.pagesEl.querySelector(`.rb-bullet[data-key="${CSS.escape(h.bullet)}"]`);
        if (bEl) {
          const g = el('div.hov-ui.hov-grip.small', { 'data-tip': 'Drag to reorder', html: icon('grip', 12) });
          g.addEventListener('pointerdown', ev => this.startDrag(ev, 'bullet', { sec: secId, item: itemId, n: bEl.block.n }));
          this.place(g, bEl, 'bullet');
        }
      }
    }
    void sel;
  }

  place(node, target, where) {
    const pe = target.closest('.rpage');
    const r = target.getBoundingClientRect(), base = this.pagesEl.getBoundingClientRect();
    const x = r.left - base.left, y = r.top - base.top;
    node.style.position = 'absolute';
    this.pagesEl.append(node);
    const nr = node.getBoundingClientRect();
    if (where === 'left') { node.style.left = `${x - nr.width - 4}px`; node.style.top = `${y + 1}px`; }
    if (where === 'bullet') { node.style.left = `${x - nr.width + 2}px`; node.style.top = `${y + Math.max(0, (r.height - nr.height) / 2)}px`; }
    if (where === 'right-top') { node.style.left = `${Math.min(x + r.width - nr.width, pe.offsetLeft + pe.offsetWidth - nr.width - 4)}px`; node.style.top = `${y - nr.height - 3}px`; }
    if (where === 'margin') { node.style.left = `${x - nr.width - 4}px`; node.style.top = `${y + r.height - nr.height}px`; }
    if (where === 'below') { node.style.left = `${x + 10}px`; node.style.top = `${y + r.height + 1}px`; }
    node.addEventListener('pointerleave', e => { if (!e.relatedTarget?.closest?.('.rb, .hov-ui')) this.showHover(null); });
  }

  addBullet(secId, itemId, at, text = '') {
    this.finishEditing();
    this.doc.change('Add bullet', () => { const it = this.doc.item(secId, itemId); it.bullets ||= []; it.bullets.splice(at, 0, text); });
    select(secId, itemId);
    this.editAfterRender(`b:${secId}:${itemId}:${at}`);
  }

  /** Start editing a field that only exists after the next render (new bullet, new entry). */
  async editAfterRender(bind, caret = 0) {
    this.startEditing(bind, { caret, pending: true });
    await this.render();
  }

  /** Drag an entry or a bullet to a new position (drop marker between siblings). */
  startDrag(e, kind, what) {
    e.preventDefault(); e.stopPropagation();
    const doc = this.doc;
    const sec = doc.section(what.sec);
    const sibs = kind === 'item'
      ? sec.items.map((it, i) => ({ i, els: [...this.pagesEl.querySelectorAll(`.rb-item[data-key="${CSS.escape(`${sec.id}|${it.id}`)}"]`)] }))
      : (doc.item(what.sec, what.item).bullets || []).map((_, i) => ({ i, els: [...this.pagesEl.querySelectorAll(`.rb-bullet[data-key="${CSS.escape(`b:${what.sec}:${what.item}:${i}`)}"]`)] }));
    const from = kind === 'item' ? sec.items.findIndex(i => i.id === what.item) : what.n;
    const marker = el('div.drop-line');
    this.pagesEl.append(marker);
    this.pagesEl.classList.add('dragging');
    this.drag = true;
    let target = from;
    const base = () => this.pagesEl.getBoundingClientRect();
    const move = ev => {
      let best = null;
      for (const s of sibs) {
        if (!s.els.length) continue;
        const r1 = s.els[0].getBoundingClientRect(), r2 = s.els[s.els.length - 1].getBoundingClientRect();
        const mid = (r1.top + r2.bottom) / 2;
        const dist = Math.abs(ev.clientY - mid) + (ev.clientY < r1.top - 200 || ev.clientY > r2.bottom + 200 ? 1000 : 0);
        if (!best || dist < best.dist) best = { s, dist, before: ev.clientY < mid, r1, r2 };
      }
      if (!best) return;
      target = best.before ? best.s.i : best.s.i + 1;
      const b = base();
      const y = (best.before ? best.r1.top - 3 : best.r2.bottom + 2) - b.top;
      marker.style.cssText = `left:${best.r1.left - b.left}px;top:${y}px;width:${best.r1.width}px`;
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      marker.remove(); this.pagesEl.classList.remove('dragging'); this.drag = false;
      let to = target > from ? target - 1 : target;
      if (to === from) return;
      doc.change(kind === 'item' ? 'Reorder entries' : 'Reorder bullets', () => {
        const list = kind === 'item' ? doc.section(what.sec).items : doc.item(what.sec, what.item).bullets;
        const [x] = list.splice(from, 1);
        list.splice(to, 0, x);
      });
      if (kind === 'item') select(what.sec, what.item);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  // ─── Inline editing ─────────────────────────────────────────────────

  fieldBlock(bind) {
    if (!this.result) return null;
    for (let i = 0; i < this.result.pages.length; i++) {
      const b = this.result.pages[i].blocks.find(x => x.kind === 'field' && x.bind === bind);
      if (b) return { block: b, page: i };
    }
    return null;
  }

  /** Field binds in reading order (for Tab / Shift+Tab). */
  fieldOrder() {
    const out = [];
    for (const p of this.result?.pages || []) for (const e of p.els) if (e.bind && !out.includes(e.bind)) out.push(e.bind);
    return out;
  }

  caretFromPoint(bind, pageIndex, ev) {
    const page = this.result.pages[pageIndex];
    const pe = this.pagesEl.children[pageIndex];
    const r = pe.getBoundingClientRect();
    const x = (ev.clientX - r.left) / this.scale, y = (ev.clientY - r.top) / this.scale;
    const els = page.els.filter(e => e.t === 'text' && e.bind === bind);
    if (!els.length || els[0].ph) return 0;
    let best = null;
    for (const e of els) {
      const dy = y < e.y - e.size ? e.y - e.size - y : y > e.y + e.size * 0.3 ? y - e.y - e.size * 0.3 : 0;
      const dx = x < e.x ? e.x - x : x > e.x + e.w ? x - e.x - e.w : 0;
      const d = dy * 4 + dx;
      if (!best || d < best.d) best = { e, d };
    }
    const e = best.e;
    const chars = [...e.text];
    let pos = 0, acc = 0;
    for (let k = 0; k < chars.length; k++) {
      const cw = measure(chars[k], e.fam, e.b, e.i, e.size, e.tracking);
      if (x < e.x + acc + cw / 2) break;
      acc += cw; pos += chars[k].length;
    }
    return (e.src || 0) + pos;
  }

  startEditing(bind, { at = null, caret = null, page = null, pending = false } = {}) {
    const doc = this.doc;
    if (!doc || this.preview) return;
    if (this.editor?.bind === bind) { if (at) this.setCaret(this.caretFromPoint(bind, page ?? this.editor.page, at)); return; }
    if (this.inForm?.()) { emit('formfield', bind); return; }
    this.finishEditing({ next: true });
    const found = this.fieldBlock(bind) || (pending ? { block: null, page: 0 } : null);
    if (!found) { dock.close(); return; }
    const info = parseBind(bind);
    if (info.kind === 'item' || info.kind === 'bullet') select(info.sec, info.item);
    else if (info.kind === 'sectionTitle') select(info.sec);
    else if (info.kind === 'profile') select('profile');
    else if (info.kind === 'letter') select('letter');
    const b = found.block || { multi: false };
    const multi = b.multi || info.kind === 'bullet' || (info.kind === 'letter' && ['recipient', 'body'].includes(info.field)) || (info.kind === 'item' && info.field === 'text');
    const input = el(multi ? 'textarea.inline-ed' : 'input.inline-ed', { spellcheck: true, autocomplete: 'off', 'aria-label': t('Edit text') });
    if (!multi) input.type = 'text';
    input.value = doc.get(bind);
    const caretPos = at && found.block ? this.caretFromPoint(bind, found.page, at) : caret ?? input.value.length;
    const docked = isPhone();
    if (!found.block && !docked) input.style.opacity = '0';
    this.editor = { bind, input, before: doc.snapshot(), page: found.page, multi, info, docked };
    state.editing = bind;
    if (docked) {
      const go = dir => { const order = this.fieldOrder(), to = order[order.indexOf(bind) + dir]; if (to) this.startEditing(to); };
      dock.open({ label: this.labelOf(info), node: input, prev: () => go(-1), next: () => go(1), all: () => emit('openform', bind), done: () => this.finishEditing() });
    } else {
      this.pagesEl.append(input);
      this.pagesEl.querySelectorAll(`text[data-bind="${CSS.escape(bind)}"]`).forEach(n => n.setAttribute('visibility', 'hidden'));
    }
    this.pagesEl.querySelectorAll(`.rb-field[data-bind="${CSS.escape(bind)}"]`).forEach(n => n.classList.add('editing'));
    this.positionEditor();
    input.focus({ preventScroll: true });
    this.setCaret(caretPos);
    input.addEventListener('input', () => {
      doc.live(() => doc.set(bind, input.value));
    });
    input.addEventListener('keydown', e => this.editorKey(e));
    input.addEventListener('blur', () => setTimeout(() => { if (this.editor?.input === input && document.activeElement !== input) this.finishEditing(); }, 0));
    emit('editing', bind);
  }

  /** What a field is called. */
  labelOf(info) {
    const list = info.kind === 'profile' ? PROFILE_FIELDS : info.kind === 'letter' ? LETTER_FIELDS : info.kind === 'item' ? FIELDS[this.doc.section(info.sec)?.type] || FIELDS.custom : [];
    return t(info.kind === 'bullet' ? 'Bullet points' : info.kind === 'sectionTitle' ? 'Title' : list.find(f => f[0] === info.field)?.[1] || 'Edit text');
  }

  setCaret(pos) {
    const i = this.editor?.input;
    if (!i) return;
    const p = Math.max(0, Math.min(i.value.length, pos));
    try { i.setSelectionRange(p, p); } catch { /* ignore */ }
  }

  positionEditor() {
    const ed = this.editor;
    if (!ed || !this.result) return;
    const found = this.fieldBlock(ed.bind);
    if (!found) return;
    if (ed.docked) { ed.page = found.page; if (!ed.shown) { ed.shown = true; requestAnimationFrame(() => bringIntoView(this.root, this.pagesEl.querySelector('.rb-field.editing'))); } return; }
    const { block: b, page } = found;
    const pe = this.pagesEl.children[page];
    if (!pe) return;
    ed.page = page;
    ed.input.style.opacity = '';
    const s = this.scale, st = b.st;
    const fam = FAMILIES[st.fam]?.css || FAMILIES.inter.css;
    const i = ed.input;
    Object.assign(i.style, {
      fontFamily: `"${fam}"`, fontWeight: st.b ? '700' : '400', fontStyle: st.i ? 'italic' : 'normal',
      fontSize: `${st.size * s}px`, lineHeight: `${st.size * st.lh * s}px`, letterSpacing: `${(st.tracking || 0) * s}px`,
      color: st.color, textTransform: st.upper ? 'uppercase' : 'none', textAlign: b.align || 'left',
    });
    const left = pe.offsetLeft + b.ex * s, top = pe.offsetTop + b.y * s;
    if (ed.multi) {
      i.style.width = `${b.ew * s + 2}px`;
      i.style.left = `${left - 1}px`;
      i.style.top = `${top}px`;
      i.style.height = '0px';
      i.style.height = `${Math.max(i.scrollHeight, st.size * st.lh * s)}px`;
    } else {
      const textW = measure(i.value || ' ', st.fam, st.b, st.i, st.size, st.tracking) * s;
      const w = Math.max(textW + 14, 40);
      i.style.width = `${w}px`;
      i.style.height = `${st.size * st.lh * s}px`;
      i.style.top = `${top}px`;
      i.style.left = `${b.align === 'right' ? pe.offsetLeft + (b.x + b.w) * s - w + 1 : b.align === 'center' ? pe.offsetLeft + (b.x + b.w / 2) * s - w / 2 : left - 1}px`;
    }
  }

  editorKey(e) {
    const ed = this.editor;
    const i = ed.input;
    const doc = this.doc;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.finishEditing(); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      const order = this.fieldOrder();
      const k = order.indexOf(ed.bind);
      const next = order[(k + (e.shiftKey ? -1 : 1) + order.length) % order.length];
      this.finishEditing();
      if (next) this.startEditing(next, { caret: 0 });
      return;
    }
    if (ed.info.kind === 'bullet') {
      const { sec, item, n } = ed.info;
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const pos = i.selectionStart;
        const head = i.value.slice(0, pos), tail = i.value.slice(i.selectionEnd);
        const before = ed.before;
        this.editor = null; state.editing = null; i.remove();
        doc.set(ed.bind, head);
        doc.item(sec, item).bullets.splice(n + 1, 0, tail);
        doc.commitFrom('New bullet', before);
        this.editAfterRender(`b:${sec}:${item}:${n + 1}`, 0);
        return;
      }
      if (e.key === 'Backspace' && i.selectionStart === 0 && i.selectionEnd === 0) {
        e.preventDefault();
        const list = doc.item(sec, item).bullets;
        const before = ed.before;
        this.editor = null; state.editing = null; i.remove();
        if (n === 0) {
          dock.close();
          if (!i.value) { list.splice(0, 1); doc.commitFrom('Delete bullet', before); }
          else doc.commitFrom('Edit text', before);
          this.render();
          return;
        }
        const prevLen = list[n - 1].length;
        list[n - 1] += i.value;
        list.splice(n, 1);
        doc.commitFrom(i.value ? 'Join bullets' : 'Delete bullet', before);
        this.editAfterRender(`b:${sec}:${item}:${n - 1}`, prevLen);
        return;
      }
    }
    if (e.key === 'Enter' && !ed.multi) { e.preventDefault(); this.finishEditing(); return; }
    if ((e.metaKey || e.ctrlKey) && (e.key === 'b' || e.key === 'B') && ed.multi) {
      e.preventDefault();
      const a = i.selectionStart, z = i.selectionEnd;
      const sel = i.value.slice(a, z);
      const wrapped = /^\*\*.*\*\*$/.test(sel) ? sel.slice(2, -2) : `**${sel || t('bold text')}**`;
      i.setRangeText(wrapped, a, z, 'select');
      i.dispatchEvent(new Event('input'));
    }
    requestAnimationFrame(() => this.positionEditor());
  }

  /** `next`: another field follows at once, so the dock and the keyboard stay. */
  finishEditing({ next = false } = {}) {
    const ed = this.editor;
    if (!ed) return;
    this.editor = null;
    state.editing = null;
    const doc = this.doc;
    const v = ed.input.value;
    if (!ed.docked) ed.input.remove(); else if (!next) dock.close();
    if (doc) {
      if (doc.get(ed.bind) !== v) doc.live(() => doc.set(ed.bind, v));
      doc.commitFrom('Edit text', ed.before);
    }
    this.pagesEl.querySelectorAll('text[visibility="hidden"]').forEach(n => n.removeAttribute('visibility'));
    this.pagesEl.querySelectorAll('.rb-field.editing').forEach(n => n.classList.remove('editing'));
    emit('editing', null);
  }

  get isEditing() { return !!this.editor; }

  // ─── Touch: pinch to zoom ───────────────────────────────────────────

  bindPinch() {
    let pinch = null;
    const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    this.root.addEventListener('touchstart', e => {
      if (e.touches.length !== 2 || !this.doc) return;
      const r = this.root.getBoundingClientRect();
      pinch = { d: dist(e.touches[0], e.touches[1]), z: this.zoom, anchor: { x: (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, y: (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top } };
    }, { passive: true });
    this.root.addEventListener('touchmove', e => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const z = pinch.z * dist(e.touches[0], e.touches[1]) / pinch.d;
      if (Math.abs(z - this.zoom) > 0.02) this.zoomTo(z, pinch.anchor);
    }, { passive: false });
    this.root.addEventListener('touchend', () => { pinch = null; });
    this.root.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey) || !this.doc) return;
      e.preventDefault();
      const r = this.root.getBoundingClientRect();
      this.zoomTo(this.zoom * Math.exp(-e.deltaY / 300), { x: e.clientX - r.left, y: e.clientY - r.top });
    }, { passive: false });
  }
}

function btn(ic, tip, fn) {
  const b = el('button.hov-btn', { type: 'button', 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 14) });
  b.addEventListener('pointerdown', e => e.stopPropagation());
  b.addEventListener('click', e => { e.stopPropagation(); fn(e); });
  return b;
}

void uid; void newItem; void showMenu;
