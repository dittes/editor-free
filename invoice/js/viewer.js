// viewer.js
// The WYSIWYG page view. Pages come from the layout engine and are drawn as SVG with
// the same fonts and positions as the PDF. Text, numbers and dates are edited right
// on the page; items can be added, dragged and removed in place.

import { state, emit, on, select } from './store.js';
import { el, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { layout } from './layout.js';
import { FAMILIES, loadFor, measure, missingLetters } from './fonts.js';
import { VAT_RATES } from './doc.js';
import { UNITS, unitName, countryList, words, pct, countryName } from './labels.js';
import { qrReady } from './giro.js';
import { dock, isPhone, bringIntoView } from '../../shared/phone.js';
import { fieldLabel } from './labels-form.js';

const PX = 4 / 3;            // CSS pixels per point at 100 %
const SVGNS = 'http://www.w3.org/2000/svg';
const PAD = 28;

const logos = new Map();
async function logoOf(data) {
  const src = data.logo;
  if (!src) return null;
  if (!logos.has(src)) {
    if (logos.size > 8) logos.clear();
    logos.set(src, new Promise(r => { const i = new Image(); i.onload = () => r({ src, w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => r(null); i.src = src; }));
  }
  return logos.get(src);
}

const allText = data => { const { logo, ...rest } = data; void logo; const out = []; const walk = v => { if (typeof v === 'string') out.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); }; walk(rest); return `${out.join('')}${countryName(data.buyer.country, data.lang)}${Object.values(words).map(w => w[data.lang]).join('')}`; };
export const lettersMissing = data => missingLetters(data.style.font, allText(data));

/** Make sure fonts, logo and QR library are ready, then lay out. */
export async function prepareLayout(data, opts = {}) {
  const [logo] = await Promise.all([logoOf(data), loadFor(opts.style?.font || data.style.font, allText(data)), qrReady()]);
  return layout(data, { ...opts, logo });
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function pageSvg(page, { hideBind = null, thumb = false } = {}) {
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${page.w} ${page.h}`);
  svg.setAttribute('class', 'rp-svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = [`<rect width="${page.w}" height="${page.h}" fill="#fff"/>`, ...[...page.bg, ...page.els].map(e => svgEl(e, hideBind, thumb))].join('');
  return svg;
}

function svgEl(e, hideBind, thumb) {
  if (e.t === 'rect') return `<rect x="${e.x}" y="${e.y}" width="${Math.max(0, e.w)}" height="${Math.max(0, e.h)}" rx="${e.r || 0}" fill="${e.fill}"/>`;
  if (e.t === 'line') return `<line x1="${e.x1}" y1="${e.y1}" x2="${e.x2}" y2="${e.y2}" stroke="${e.color}" stroke-width="${e.width}"/>`;
  if (e.t === 'image') return `<image x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" href="${esc(e.src)}"/>`;
  if (e.t === 'path') return `<path transform="translate(${e.x} ${e.y})" d="${e.d}" fill="${e.fill}" shape-rendering="crispEdges"/>`;
  const len = e.w > 0.5 && !thumb ? ` textLength="${e.w.toFixed(3)}" lengthAdjust="spacing"` : '';
  return `<text x="${e.x.toFixed(3)}" y="${e.y.toFixed(3)}" font-family="${esc(FAMILIES[e.fam].css)}" font-size="${e.size}" font-weight="${e.b ? 700 : 400}" font-style="${e.i ? 'italic' : 'normal'}" fill="${e.color}"${e.tracking ? ` letter-spacing="${e.tracking}"` : ''}${len}${e.bind ? ` data-bind="${esc(e.bind)}"` : ''}${hideBind && e.bind === hideBind ? ' visibility="hidden"' : ''}>${esc(e.text)}</text>`;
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
    this.editor = null;      // { bind, input, before, page, multi, type }
    this.seq = 0;
    new ResizeObserver(() => { if (this.mode !== 'custom') this.applyFit(); }).observe(root);
    root.addEventListener('scroll', () => this.trackCurrent(), { passive: true });
    this.bindPointer();
    this.bindPinch();
    on('selection', () => this.paintSelection());
  }

  setDoc(doc) {
    this.finishEditing();
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => this.schedule();
    doc?.addEventListener('change', this.onChange);
    this.pagesEl.replaceChildren();
    this.result = null;
    if (doc) { this.mode = 'fit-width'; this.render().then(() => { this.applyFit(); this.root.scrollTop = 0; }); }
  }

  schedule() { this.raf ||= requestAnimationFrame(() => { this.raf = 0; this.render(); }); }

  async render() {
    const doc = this.doc, seq = ++this.seq;
    if (!doc) return;
    let res;
    try { res = await prepareLayout(doc.data, { edit: !this.preview }); } catch (err) { console.error(err); return; }
    if (seq !== this.seq || doc !== this.doc) return;
    this.result = res;
    this.draw();
    emit('rendered', res);
  }

  get scale() { return this.zoom * PX; }
  get pageCount() { return this.result?.pages.length || 0; }
  get isEditing() { return !!this.editor; }

  /** The text stays visible on the page while it is edited below it. */
  get hidden() { return this.editor && !this.editor.docked ? this.editor.bind : null; }

  draw() {
    const res = this.result;
    if (!res) return;
    const s = this.scale, els = [...this.pagesEl.querySelectorAll(':scope > .rpage')];
    res.pages.forEach((page, i) => {
      let pe = els[i];
      if (!pe) { pe = el('div.rpage', el('div.rp-ui')); this.pagesEl.append(pe); }
      pe.style.width = `${page.w * s}px`;
      pe.style.height = `${page.h * s}px`;
      const svg = pageSvg(page, { hideBind: this.hidden }), old = pe.querySelector('svg.rp-svg');
      if (old) old.replaceWith(svg); else pe.prepend(svg);
      this.drawUi(pe.querySelector('.rp-ui'), page, i);
    });
    for (const extra of els.slice(res.pages.length)) extra.remove();
    this.root.classList.toggle('preview', this.preview);
    this.positionEditor();
    this.paintSelection();
    this.showHover(this.hover, true);
    emit('zoom', this.zoom);
  }

  /** Areas to click, in percent of the page. */
  drawUi(ui, page, index) {
    const order = { item: 0, area: 1, logo: 2, add: 2, field: 3 };
    ui.replaceChildren(...[...page.blocks].sort((a, b) => order[a.kind] - order[b.kind]).map(b => {
      const n = el(`${b.kind === 'add' || (b.kind === 'logo' && b.empty) ? 'button' : 'div'}.rb.rb-${b.kind}`, { style: { left: `${b.x / page.w * 100}%`, top: `${b.y / page.h * 100}%`, width: `${b.w / page.w * 100}%`, height: `${b.h / page.h * 100}%` } });
      n.block = b; n.pageIndex = index;
      if (b.bind) n.dataset.bind = b.bind;
      if (b.kind === 'field' && b.bind === this.editor?.bind) n.classList.add('editing');
      if (b.kind === 'item') n.dataset.item = b.item;
      if (b.kind === 'add') n.append(el('span', { html: icon('plus', 12) }), t('Add item'));
      if (b.kind === 'logo' && b.empty) n.append(el('span', { html: icon('image', 12) }), t('Add logo'));
      if (n.tagName === 'BUTTON') { n.type = 'button'; n.classList.toggle('empty', true); n.style.fontSize = `${Math.max(5, 7.5 * this.scale)}px`; }
      return n;
    }));
  }

  paintSelection() {
    const s = state.selection;
    for (const n of this.pagesEl.querySelectorAll('.rb.selected')) n.classList.remove('selected');
    if (s?.item) for (const n of this.pagesEl.querySelectorAll(`.rb-item[data-item="${s.item}"]`)) n.classList.add('selected');
  }

  // ─── Zoom & scrolling ───────────────────────────────────────────────

  applyFit() {
    if (!this.doc) return;
    const p = this.result?.pages[0], w = p?.w || 595, h = p?.h || 842;
    const mobile = document.body.classList.contains('mobile');
    const availW = this.root.clientWidth - (mobile ? 16 : PAD * 2 + 40), availH = this.root.clientHeight - PAD * 2;
    if (availW <= 0) return;
    let z = availW / (w * PX);
    if (this.mode === 'fit-page') z = Math.min(z, availH / (h * PX));
    if (this.mode === 'fit-width' && !mobile) z = Math.min(z, 1.5);
    this.setZoom(z, false);
  }
  fit(mode) { this.mode = mode; this.applyFit(); }
  zoomTo(z, anchor) { this.mode = 'custom'; this.setZoom(z, true, anchor); }
  zoomStep(dir) {
    const steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
    const next = dir > 0 ? steps.find(s => s > this.zoom + 0.01) : [...steps].reverse().find(s => s < this.zoom - 0.01);
    if (next) this.zoomTo(next);
  }
  setZoom(z, keep = true, anchor) {
    z = Math.max(0.2, Math.min(5, z));
    const r = this.root;
    if (Math.abs(z - this.zoom) < 0.001 && this.result) { emit('zoom', z); return; }
    const ax = anchor ? anchor.x : r.clientWidth / 2, ay = anchor ? anchor.y : r.clientHeight / 2;
    const fx = (r.scrollLeft + ax) / Math.max(1, r.scrollWidth), fy = (r.scrollTop + ay) / Math.max(1, r.scrollHeight);
    this.zoom = z;
    this.draw();
    if (keep) { r.scrollLeft = fx * r.scrollWidth - ax; r.scrollTop = fy * r.scrollHeight - ay; }
    emit('zoom', z);
  }
  scrollToIndex(i) {
    const pe = this.pagesEl.querySelectorAll('.rpage')[i];
    if (!pe) return;
    this.root.scrollTo({ top: pe.offsetTop - 16, behavior: 'smooth' });
    this.current = i; emit('page', i);
  }
  trackCurrent() {
    const mid = this.root.scrollTop + this.root.clientHeight / 2;
    let best = 0;
    this.pagesEl.querySelectorAll('.rpage').forEach((p, i) => { if (p.offsetTop <= mid) best = i; });
    if (best !== this.current) { this.current = best; emit('page', best); }
  }
  setPreview(v) { this.finishEditing(); this.preview = v; this.showHover(null); this.render(); }

  // ─── Pointer ────────────────────────────────────────────────────────

  bindPointer() {
    const pe = this.pagesEl;
    const itemAt = e => document.elementsFromPoint(e.clientX, e.clientY).find(n => n.classList?.contains('rb-item'))?.block.item || null;
    pe.addEventListener('pointermove', e => {
      if (this.drag || e.pointerType === 'touch' || e.target.closest('.hov-ui')) return;
      this.showHover(itemAt(e));
    });
    pe.addEventListener('pointerleave', () => { if (!this.drag) this.showHover(null); });
    pe.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('.hov-ui, .inline-ed')) return;
      const rb = e.target.closest('.rb'), b = rb?.block;
      if (!b || this.preview) { if (e.target.closest('.rpage')) { this.finishEditing(); select(null); } return; }
      if (b.kind === 'field') { e.preventDefault(); this.startEditing(b.bind, { at: e, page: rb.pageIndex, node: rb }); return; }
      this.finishEditing();
      if (b.kind === 'item') { select('item', b.item); return; }
      if (b.kind === 'area') { emit('focusfield', { sec: b.sec, bind: b.bind }); return; }
      if (b.kind === 'logo' && !b.empty) select('design');
    });
    pe.addEventListener('click', e => {
      const b = e.target.closest('.rb')?.block;
      if (b?.kind === 'add') emit('additem', null);
      if (b?.kind === 'logo' && b.empty) emit('logo');
    });
    pe.addEventListener('dblclick', e => { const b = e.target.closest('.rb')?.block; if (b?.kind === 'logo' && !b.empty) emit('logo'); });
    pe.addEventListener('contextmenu', e => {
      if (e.target.closest('.inline-ed') || this.preview) return;
      const item = itemAt(e);
      if (!item) return;
      e.preventDefault();
      this.finishEditing();
      select('item', item);
      emit('itemmenu', { x: e.clientX, y: e.clientY, item });
    });
  }

  /** Grip and buttons on the item under the pointer. */
  showHover(item, force = false) {
    if (!force && item === this.hover) return;
    this.hover = item;
    this.pagesEl.querySelectorAll('.hov-ui').forEach(n => n.remove());
    this.pagesEl.querySelectorAll('.rb.hover').forEach(n => n.classList.remove('hover'));
    if (!item || !this.doc?.item(item) || this.preview) return;
    const blocks = [...this.pagesEl.querySelectorAll(`.rb-item[data-item="${item}"]`)];
    if (!blocks.length) return;
    blocks.forEach(b => b.classList.add('hover'));
    const grip = el('div.hov-ui.hov-grip', { 'data-tip': 'Drag to reorder', html: icon('grip', 14) });
    grip.addEventListener('pointerdown', ev => this.startDrag(ev, item));
    const btn = (ic, tip, type) => { const b = el('button.hov-btn', { type: 'button', 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 14) }); b.addEventListener('pointerdown', e => e.stopPropagation()); b.addEventListener('click', e => { e.stopPropagation(); emit(type, item); }); return b; };
    const bar = el('div.hov-ui.hov-bar', btn('plus', 'Add item below', 'additem'), btn('duplicate', 'Duplicate', 'dupitem'), btn('trash', 'Delete item', 'delitem'));
    const r = blocks[0].getBoundingClientRect(), base = this.pagesEl.getBoundingClientRect(), x = r.left - base.left, y = r.top - base.top;
    for (const n of [grip, bar]) { n.style.position = 'absolute'; this.pagesEl.append(n); }
    grip.style.left = `${x - grip.offsetWidth - 1}px`; grip.style.top = `${y + 2}px`;
    bar.style.left = `${x + r.width - bar.offsetWidth}px`; bar.style.top = `${y - bar.offsetHeight + 2}px`;
  }

  startDrag(e, item) {
    e.preventDefault(); e.stopPropagation();
    this.finishEditing();
    const doc = this.doc, list = doc.data.items, from = list.findIndex(i => i.id === item);
    const sibs = list.map((it, i) => ({ i, els: [...this.pagesEl.querySelectorAll(`.rb-item[data-item="${it.id}"]`)] })).filter(s => s.els.length);
    const marker = el('div.drop-line');
    this.pagesEl.append(marker);
    this.pagesEl.classList.add('dragging');
    this.drag = true;
    let target = from;
    const move = ev => {
      let best = null;
      for (const s of sibs) {
        const a = s.els[0].getBoundingClientRect(), z = s.els[s.els.length - 1].getBoundingClientRect(), mid = (a.top + z.bottom) / 2, dist = Math.abs(ev.clientY - mid);
        if (!best || dist < best.dist) best = { i: s.i, dist, before: ev.clientY < mid, a, z };
      }
      target = best.before ? best.i : best.i + 1;
      const b = this.pagesEl.getBoundingClientRect();
      marker.style.cssText = `left:${best.a.left - b.left}px;top:${(best.before ? best.a.top : best.z.bottom) - b.top - 1}px;width:${best.a.width}px`;
    };
    const up = ev => {
      for (const [n, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) removeEventListener(n, f);
      marker.remove(); this.pagesEl.classList.remove('dragging'); this.drag = false;
      const to = target > from ? target - 1 : target;
      if (ev.type === 'pointerup' && to !== from) doc.change('Move item', d => { const [it] = d.items.splice(from, 1); d.items.splice(to, 0, it); });
      select('item', item);
    };
    for (const [n, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) addEventListener(n, f);
  }

  // ─── Inline editing ─────────────────────────────────────────────────

  fieldBlock(bind, page = null) {
    const pages = this.result?.pages || [];
    const list = page === null ? pages.map((_, i) => i) : [page, ...pages.keys()];
    for (const i of list) { const b = pages[i]?.blocks.find(x => x.kind === 'field' && x.bind === bind); if (b) return { block: b, page: i }; }
    return null;
  }

  /** Text and number fields in reading order, for Tab. */
  fieldOrder() {
    const out = [];
    for (const p of this.result?.pages || []) for (const e of p.els) if (e.bind && !out.includes(e.bind) && this.fieldBlock(e.bind)?.block.type !== 'choice') out.push(e.bind);
    return out;
  }

  caretAt(bind, pageIndex, ev) {
    const page = this.result.pages[pageIndex], r = this.pagesEl.querySelectorAll('.rpage')[pageIndex].getBoundingClientRect();
    const x = (ev.clientX - r.left) / this.scale, y = (ev.clientY - r.top) / this.scale;
    let best = null;
    for (const e of page.els) {
      if (e.t !== 'text' || e.bind !== bind) continue;
      if (e.ph) return 0;
      const d = Math.max(0, e.y - e.size - y, y - e.y - e.size * 0.3) * 4 + Math.max(0, e.x - x, x - e.x - e.w);
      if (!best || d < best.d) best = { e, d };
    }
    if (!best) return null;
    const e = best.e;
    let pos = 0, acc = e.x;
    for (const ch of e.text) { const w = measure(ch, e.fam, e.b, e.i, e.size, e.tracking); if (x < acc + w / 2) break; acc += w; pos += ch.length; }
    return (e.src || 0) + pos;
  }

  startEditing(bind, { at = null, page = null, node = null, all = false } = {}) {
    const doc = this.doc;
    if (!doc || this.preview) return;
    if (this.editor?.bind === bind) return;
    if (this.inForm?.()) { emit('formfield', bind); return; }
    const caret = at ? this.caretAt(bind, page, at) : null;
    this.finishEditing({ next: true });
    const found = this.fieldBlock(bind, page);
    if (!found) { dock.close(); return; }
    const type = found.block.type;
    if (bind.startsWith('item.')) select('item', bind.split('.')[1]);
    if (type === 'choice') { this.choose(bind, node || this.pagesEl.querySelector(`.rb-field[data-bind="${bind}"]`)); return; }
    if (bind === 'meta.from') { dock.close(); emit('focusfield', { sec: 'doc', bind }); return; }
    const multi = type === 'text' && found.block.multi;
    const input = el(multi ? 'textarea.inline-ed' : 'input.inline-ed', { spellcheck: type === 'text', autocomplete: 'off', 'aria-label': t('Edit text') });
    if (!multi) input.type = type === 'date' ? 'date' : 'text';
    if (type === 'num') input.inputMode = 'decimal';
    if (type === 'date') input.classList.add('date');
    const value = doc.inputValue(bind);
    input.value = value;
    const docked = isPhone();
    this.editor = { bind, input, before: doc.snapshot(), page: found.page, multi, type, value, docked };
    state.editing = bind;
    if (docked) {
      const go = dir => { const order = this.fieldOrder(), to = order[order.indexOf(bind) + dir]; if (to) this.startEditing(to); };
      dock.open({ label: fieldLabel(bind), node: input, prev: () => go(-1), next: () => go(1), all: () => emit('openform', bind), done: () => this.finishEditing() });
    } else {
      this.pagesEl.append(input);
      this.pagesEl.querySelectorAll(`text[data-bind="${bind}"]`).forEach(n => n.setAttribute('visibility', 'hidden'));
    }
    this.pagesEl.querySelectorAll(`.rb-field[data-bind="${bind}"]`).forEach(n => n.classList.add('editing'));
    this.positionEditor();
    input.focus({ preventScroll: true });
    if (type !== 'date') {
      if (type === 'num' || all) input.select();
      else { const p = Math.max(0, Math.min(value.length, caret ?? value.length)); input.setSelectionRange(p, p); }
    } else if (at) try { input.showPicker?.(); } catch { /* not allowed here */ }
    input.addEventListener('input', () => { doc.live(() => doc.set(bind, input.value)); this.positionEditor(); });
    input.addEventListener('keydown', e => this.editorKey(e));
    input.addEventListener('blur', () => setTimeout(() => { if (this.editor?.input === input && document.activeElement !== input && document.hasFocus()) this.finishEditing(); }, 0));
    if (!docked) input.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  /** Start editing a field that exists only after the next render. */
  async editAfterRender(bind) { await this.render(); this.startEditing(bind, { all: true }); }

  /** Units, VAT rates and countries are picked from a menu. */
  choose(bind, node) {
    dock.close();
    const doc = this.doc, lang = doc.data.lang, cur = doc.get(bind);
    const pick = v => () => { doc.change('Edit field', () => doc.set(bind, v)); emit('edited', bind); };
    let items;
    if (/unit$/.test(bind)) items = Object.keys(UNITS).map(c => ({ label: unitName(c, lang), raw: true, checked: c === cur, action: pick(c) }));
    else if (/vat$/.test(bind)) {
      const rates = [...new Set([...(VAT_RATES[doc.data.seller.country] || [20, 10, 5, 0]), cur])].sort((a, b) => b - a);
      items = [...rates.map(r => ({ label: pct(r, lang), raw: true, checked: r === cur, action: pick(r) })), '-', { label: 'Other rate…', action: () => emit('otherrate', bind) }, { label: 'No VAT…', action: () => emit('focusfield', { sec: 'tax', bind: 'taxMode' }) }];
    } else items = countryList(lang).map(([c, name]) => ({ label: name, raw: true, checked: c === cur, action: pick(c) }));
    const r = node.getBoundingClientRect();
    showMenu(items, r.left, r.bottom + 2);
  }

  positionEditor() {
    const ed = this.editor;
    if (!ed || !this.result) return;
    const found = this.fieldBlock(ed.bind, ed.page);
    if (!found) return;
    if (ed.docked) { ed.page = found.page; if (!ed.shown) { ed.shown = true; requestAnimationFrame(() => bringIntoView(this.root, this.pagesEl.querySelector('.rb-field.editing'))); } return; }
    const { block: b, page } = found, pe = this.pagesEl.querySelectorAll('.rpage')[page];
    if (!pe) return;
    ed.page = page;
    const s = this.scale, st = b.st, i = ed.input, lh = st.size * st.lh * s;
    Object.assign(i.style, { fontFamily: `"${FAMILIES[st.fam].css}", "${FAMILIES.dejavu.css}"`, fontWeight: st.b ? '700' : '400', fontStyle: st.i ? 'italic' : 'normal', fontSize: `${st.size * s}px`, lineHeight: `${lh}px`, letterSpacing: `${(st.tracking || 0) * s}px`, color: st.color, textAlign: b.align });
    const top = pe.offsetTop + b.y * s;
    i.style.top = `${top}px`;
    if (ed.multi) {
      i.style.left = `${pe.offsetLeft + b.ex * s - 1}px`;
      i.style.width = `${b.ew * s + 2}px`;
      i.style.height = '0px';
      i.style.height = `${Math.max(i.scrollHeight, lh)}px`;
      return;
    }
    const w = ed.type === 'date' ? Math.max(118, st.size * s * 9) : Math.max(measure(i.value || ' ', st.fam, st.b, st.i, st.size, st.tracking) * s + 14, 46);
    i.style.width = `${w}px`;
    i.style.height = `${lh}px`;
    const left = pe.offsetLeft + b.x * s, right = left + b.w * s;
    i.style.left = `${b.align === 'right' ? right - w + 1 : b.align === 'center' ? (left + right - w) / 2 : pe.offsetLeft + b.ex * s - 1}px`;
    i.style.color = b.bind === 'text.title' && st.color === '#ffffff' ? '#ffffff' : st.color;
  }

  editorKey(e) {
    const ed = this.editor;
    if (!ed) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.finishEditing(); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      const order = this.fieldOrder(), k = order.indexOf(ed.bind), next = k + (e.shiftKey ? -1 : 1);
      this.finishEditing();
      this.render().then(() => { const o = order[next]; if (o) this.startEditing(o, { all: true }); });
      return;
    }
    if (e.key === 'Enter' && !e.isComposing && (!ed.multi || (!e.shiftKey && /\.name$/.test(ed.bind)))) {
      e.preventDefault(); e.stopPropagation();
      if (e.metaKey || e.ctrlKey) { this.finishEditing(); if (ed.bind.startsWith('item.')) emit('additem', ed.bind.split('.')[1]); return; }
      this.finishEditing();
    }
  }

  /** `next`: another field follows at once, so the dock and the keyboard stay. */
  finishEditing({ next = false } = {}) {
    const ed = this.editor;
    if (!ed) return;
    this.editor = null;
    state.editing = null;
    const v = ed.input.value;
    if (!ed.docked) ed.input.remove(); else if (!next) dock.close();
    if (this.doc) {
      if (v !== ed.value) this.doc.live(() => this.doc.set(ed.bind, v));
      this.doc.commitFrom('Edit text', ed.before);
      if (v !== ed.value) emit('edited', ed.bind);
    }
    this.pagesEl.querySelectorAll('text[visibility="hidden"]').forEach(n => n.removeAttribute('visibility'));
    this.pagesEl.querySelectorAll('.rb-field.editing').forEach(n => n.classList.remove('editing'));
  }

  // ─── Touch: pinch to zoom ───────────────────────────────────────────

  bindPinch() {
    let pinch = null;
    const dist = t2 => Math.hypot(t2[0].clientX - t2[1].clientX, t2[0].clientY - t2[1].clientY);
    this.root.addEventListener('touchstart', e => {
      if (e.touches.length !== 2 || !this.doc) return;
      const r = this.root.getBoundingClientRect(), T = e.touches;
      pinch = { d: dist(T), z: this.zoom, anchor: { x: (T[0].clientX + T[1].clientX) / 2 - r.left, y: (T[0].clientY + T[1].clientY) / 2 - r.top } };
    }, { passive: true });
    this.root.addEventListener('touchmove', e => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const z = pinch.z * dist(e.touches) / pinch.d;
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
