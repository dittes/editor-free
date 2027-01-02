// pages.js
// The strip with small pictures of all pages under the page.

import { el, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { on, emit } from './store.js';
import { pageCanvas } from './render.js';
import { prepare } from './export.js';
import { blankPage } from './doc.js';
import { makeId } from './id.js';

const H = 58;
export class Pages {
  constructor(root, actions) { this.root = root; this.actions = actions; this.doc = null; this.shots = new Map(); on('fonts', () => { this.shots.clear(); this.later(); }); }
  setDoc(doc) {
    for (const n of ['change', 'page']) this.doc?.removeEventListener(n, this.onChange);
    this.doc = doc; this.shots.clear();
    this.onChange = () => this.later();
    for (const n of ['change', 'page']) doc?.addEventListener(n, this.onChange);
    this.render();
  }
  later() { this.marks(); clearTimeout(this.wait); this.wait = setTimeout(() => this.render(), this.doc?.pages.length === this.count ? 250 : 0); }
  marks() { for (const b of this.root.querySelectorAll('.ds-page')) { const on_ = b.dataset.page === this.doc?.pageId; b.classList.toggle('on', on_); b.setAttribute('aria-current', String(on_)); } }
  render() {
    const d = this.doc;
    if (!d) { this.root.replaceChildren(); return; }
    this.count = d.pages.length;
    if (document.body.classList.toggle('many-pages', d.pages.length > 1) !== this.wasMany) { this.wasMany = d.pages.length > 1; emit('layout'); }
    const many = d.pages.length > 1, left = this.list?.scrollLeft || 0, k = Math.min(H / d.h, 110 / d.w);
    const add = el('button.ds-addpage', { type: 'button', 'data-tip': 'Add a page', 'aria-label': t('Add a page'), onclick: () => this.actions.addPage() }, el('span', { html: icon('plus', 16) }), many ? null : el('span', t('Add a page')));
    if (!many) { this.list = null; this.root.replaceChildren(add); return; }
    this.list = el('div.ds-pagelist', { role: 'group', 'aria-label': t('Pages') }, ...d.pages.map((p, i) => {
      const pic = el('span.ds-page-pic', { style: { width: `${Math.round(d.w * k)}px`, height: `${Math.round(d.h * k)}px` } });
      const b = el('button.ds-page', { type: 'button', draggable: true, dataset: { page: p.id }, 'aria-label': t('Page {n}', { n: i + 1 }), onclick: () => d.goto(p.id), oncontextmenu: e => { e.preventDefault(); d.goto(p.id); this.menu(e.clientX, e.clientY); } }, pic, el('small', String(i + 1)));
      b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-page', p.id); e.dataTransfer.effectAllowed = 'move'; });
      b.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('text/x-page')) { e.preventDefault(); b.classList.toggle('drop-b', e.offsetX > b.offsetWidth / 2); b.classList.toggle('drop-a', e.offsetX <= b.offsetWidth / 2); } });
      b.addEventListener('dragleave', () => b.classList.remove('drop-a', 'drop-b'));
      b.addEventListener('drop', e => { const id = e.dataTransfer.getData('text/x-page'); if (!id) return; e.preventDefault(); e.stopPropagation(); const after = b.classList.contains('drop-b'); b.classList.remove('drop-a', 'drop-b'); if (id !== p.id) d.change('Move page', x => { const q = x.pages.splice(x.pages.findIndex(v => v.id === id), 1)[0]; x.pages.splice(x.pages.findIndex(v => v.id === p.id) + (after ? 1 : 0), 0, q); }); });
      return b;
    }), add);
    const more = el('button.icon-btn.sm.ds-pagemore', { type: 'button', 'data-tip': 'This page', 'aria-label': t('This page'), 'data-menu-trigger': '', html: icon('more', 16), onclick: e => { const r = e.currentTarget.getBoundingClientRect(); this.menu(r.left, r.top - 170); } });
    this.root.replaceChildren(this.list, more);
    this.list.scrollLeft = left;
    this.marks();
    this.see?.disconnect();
    this.see = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { this.see.unobserve(e.target); this.shot(d, e.target.dataset.page, e.target.firstChild, k); } }, { root: this.list, rootMargin: '0px 200px' });
    this.list.querySelectorAll('.ds-page').forEach(n => this.see.observe(n));
    const on_ = this.list.querySelector('.on');
    if (on_ && (on_.offsetLeft < this.list.scrollLeft || on_.offsetLeft + on_.offsetWidth > this.list.scrollLeft + this.list.clientWidth)) this.list.scrollLeft = on_.offsetLeft - 60;
  }
  async shot(d, id, box, k) {
    const p = d.pages.find(q => q.id === id), key = p && `${d.w}|${d.h}|${JSON.stringify(p)}`, old = this.shots.get(id);
    if (!p) return;
    if (old?.key === key) { box.replaceChildren(old.canvas); return; }
    if (old) box.replaceChildren(old.canvas);
    await prepare(d, [p]);
    if (this.doc !== d) return;
    const canvas = pageCanvas(d, p, k * Math.min(2, devicePixelRatio || 1), { paper: '#ffffff' });
    this.shots.set(id, { key, canvas });
    box.replaceChildren(canvas);
  }
  menu(x, y) {
    const d = this.doc, i = d.index, A = this.actions;
    showMenu([
      { label: 'Add a page', icon: 'plus', action: () => A.addPage() }, { label: 'Duplicate page', icon: 'duplicate', action: () => A.duplicatePage() }, '-',
      { label: 'Move to the front', action: () => A.movePage(-1), disabled: i === 0 }, { label: 'Move to the back', action: () => A.movePage(1), disabled: i === d.pages.length - 1 }, '-',
      { label: 'Delete page', icon: 'trash', action: () => A.removePage(), disabled: d.pages.length < 2 }], x, y);
  }
}
export function pageActions(doc) {
  const go = (d, id) => d.goto(id);
  return {
    addPage() { const d = doc(), p = blankPage(structuredClone(d.page.bg)); d.change('Add page', x => { x.pages.splice(x.index + 1, 0, p); }); go(d, p.id); },
    duplicatePage() { const d = doc(), p = structuredClone(d.page), g = {}; p.id = makeId('p'); for (const o of p.objects) { o.id = makeId(); if (o.grp) o.grp = g[o.grp] ||= makeId('g'); } d.change('Duplicate page', x => { x.pages.splice(x.index + 1, 0, p); }); go(d, p.id); },
    removePage() { const d = doc(), i = d.index; if (d.pages.length < 2) return; const next = d.pages[i + 1] || d.pages[i - 1], id = d.pageId; d.change('Delete page', x => { x.pages.splice(i, 1); x.pageId = next.id; }); if (d.pageId !== id) { d.select([]); d.dispatchEvent(new CustomEvent('page')); } },
    movePage(dir) { const d = doc(), i = d.index, j = i + dir; if (j < 0 || j >= d.pages.length) return; d.change('Move page', x => { x.pages.splice(j, 0, ...x.pages.splice(i, 1)); }); },
  };
}
