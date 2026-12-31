// sidebar.js
// Left sidebar: Slides (thumbnails you can drag to reorder, with a context menu),
// Templates & Themes, and Layouts.

import { state, emit, on } from './store.js';
import { el, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { slideElement } from './render.js';
import { TEMPLATES } from './templates.js';
import { THEMES } from './themes.js';
import { LAYOUTS } from './layouts.js';

// As wide as the panel allows, next to the slide's number
const thumbW = () => Math.max(120, Math.round((parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--side-w')) || 236) - 52));

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    this.rail = rail; this.panel = panel; this.viewer = viewer; this.actions = actions;
    this.tab = localStorage.getItem('slidestudio.sidetab') || 'slides';
    this.doc = null;
    this.thumbCache = new Map(); // slide id → {key, node}
    const tabs = [
      ['slides', 'slides', 'Slides'],
      ['design', 'palette', 'Templates & themes'],
      ['layouts', 'layoutContent', 'Layouts'],
    ];
    for (const [id, ic, label] of tabs) {
      const b = el('button.rail-btn', { role: 'tab', 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(id === this.tab && !document.body.classList.contains('side-collapsed') ? null : id));
      rail.append(b);
    }
    this.views = { slides: el('div.side-view.slides-view'), design: el('div.side-view.design-view'), layouts: el('div.side-view.layouts-view') };
    const head = (title, buttons = []) => el('div.side-head', el('span', t(title)), el('div.grow'),
      ...buttons.map(([ic, tip, fn]) => el('button.icon-btn.sm', { 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: fn })));
    const headers = {
      slides: head('Slides', [['plus', 'New slide', () => actions.newSlide()]]),
      design: head('Templates & themes', [['template', 'Template gallery', () => actions.templateGallery()]]),
      layouts: head('Layouts'),
    };
    for (const id of Object.keys(this.views)) panel.append(el('div.side-pane', { dataset: { pane: id } }, headers[id], this.views[id]));
    on('slide', () => this.markCurrent());
    on('layout', () => this.render());
    on('theme-changed', () => { this.thumbCache.clear(); this.render(); });
    this.show(this.tab);
  }

  show(tab) {
    if (!tab) { document.body.classList.add('side-collapsed'); this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.remove('on')); emit('layout'); return; }
    document.body.classList.remove('side-collapsed');
    this.tab = tab;
    localStorage.setItem('slidestudio.sidetab', tab);
    this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll('.side-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === tab));
    this.render();
    emit('layout');
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.thumbCache.clear();
    this.onChange = e => {
      clearTimeout(this.timer);
      // Typing redraws thumbnails a little later
      this.timer = setTimeout(() => this.render(), e.detail?.fromEdit ? 400 : 60);
    };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  render() {
    if (this.tab === 'slides') this.renderSlides();
    if (this.tab === 'design') this.renderDesign();
    if (this.tab === 'layouts') this.renderLayouts();
  }

  // ─── Slides ────────────────────────────────────────────────────────────────

  thumb(slide) {
    const doc = this.doc;
    const w = thumbW(), key = JSON.stringify([slide, doc.theme, doc.aspect, doc.footer, doc.slides.indexOf(slide), w]);
    const c = this.thumbCache.get(slide.id);
    if (c && c.key === key) return c.node;
    const node = slideElement(slide, doc, w);
    this.thumbCache.set(slide.id, { key, node });
    return node;
  }

  renderSlides() {
    const v = this.views.slides;
    const doc = this.doc;
    if (!doc) { v.replaceChildren(el('p.side-note', t('Open or create a presentation to see its slides here.'))); return; }
    const scroll = v.scrollTop;
    const items = doc.slides.map((s, i) => {
      const item = el(`div.sl-item${s.id === doc.slideId ? '.on' : ''}${s.hidden ? '.hidden' : ''}`, { dataset: { id: s.id }, draggable: 'true', tabindex: 0, role: 'button', 'aria-label': `${t('Slide')} ${i + 1}` },
        el('div.sl-num', String(i + 1), s.hidden ? el('span.sl-hid', { 'data-tip': 'Hidden in the slideshow', html: icon('eyeOff', 12) }) : null),
        el('div.sl-thumb', { style: { width: `${thumbW()}px` } }, this.thumb(s)),
        el('button.icon-btn.sm.sl-more', { 'aria-label': t('More'), 'data-tip': 'More', html: icon('more', 14), onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); showMenu(this.slideMenu(s), r.left, r.bottom + 2); } }));
      item.addEventListener('click', () => { doc.goto(s.id); emit('slide-picked'); });
      item.addEventListener('dblclick', () => this.actions.presentFrom(i));
      item.addEventListener('contextmenu', e => { e.preventDefault(); doc.goto(s.id); showMenu(this.slideMenu(s), e.clientX, e.clientY); });
      item.addEventListener('keydown', e => {
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.actions.deleteSlides([s.id]); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const j = i + (e.key === 'ArrowDown' ? 1 : -1);
          if (e.altKey) { this.actions.moveSlide(s.id, j); return; }
          const n = doc.slides[j];
          if (n) { doc.goto(n.id); requestAnimationFrame(() => v.querySelector(`.sl-item[data-id="${n.id}"]`)?.focus()); }
        }
      });
      // Drag to reorder
      item.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-slide', s.id); e.dataTransfer.effectAllowed = 'move'; item.classList.add('dragging'); });
      item.addEventListener('dragend', () => { item.classList.remove('dragging'); v.querySelectorAll('.drop-before, .drop-after').forEach(n => n.classList.remove('drop-before', 'drop-after')); });
      item.addEventListener('dragover', e => {
        if (![...e.dataTransfer.types].includes('application/x-slide')) return;
        e.preventDefault();
        const r = item.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        v.querySelectorAll('.drop-before, .drop-after').forEach(n => n.classList.remove('drop-before', 'drop-after'));
        item.classList.add(after ? 'drop-after' : 'drop-before');
      });
      item.addEventListener('drop', e => {
        const id = e.dataTransfer.getData('application/x-slide');
        if (!id) return;
        e.preventDefault();
        e.stopPropagation();
        const r = item.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        const from = doc.slides.findIndex(x => x.id === id);
        let to = i + (after ? 1 : 0);
        if (from < to) to--;
        if (from !== to) this.actions.moveSlide(id, to);
      });
      return item;
    });
    v.replaceChildren(el('div.sl-list', ...items), el('button.sl-add', { onclick: () => this.actions.newSlide() }, el('span', { html: icon('plus', 16) }), t('New slide')));
    v.scrollTop = scroll;
    this.markCurrent();
  }

  markCurrent() {
    if (this.tab === 'layouts' && this.doc) { this.renderLayouts(); return; }
    if (this.tab !== 'slides' || !this.doc) return;
    const v = this.views.slides;
    v.querySelectorAll('.sl-item').forEach(n => n.classList.toggle('on', n.dataset.id === this.doc.slideId));
    const cur = v.querySelector('.sl-item.on');
    if (cur) {
      const r = cur.getBoundingClientRect(), pr = v.getBoundingClientRect();
      if (r.top < pr.top || r.bottom > pr.bottom) cur.scrollIntoView({ block: 'nearest' });
    }
  }

  slideMenu(s) {
    const a = this.actions;
    const doc = this.doc;
    const i = doc.slides.indexOf(s);
    return [
      { label: 'New slide', icon: 'plus', key: 'Mod+M', action: () => a.newSlide() },
      { label: 'Duplicate slide', icon: 'duplicate', action: () => a.duplicateSlide(s.id) },
      { label: 'Delete slide', icon: 'trash', action: () => a.deleteSlides([s.id]) },
      '-',
      { label: s.hidden ? 'Show slide' : 'Hide slide', icon: s.hidden ? 'eye' : 'eyeOff', action: () => a.toggleHidden(s.id) },
      { label: 'Layout', icon: 'layoutContent', submenu: LAYOUTS.map(l => ({ label: l.name, icon: l.icon, checked: s.layout === l.id, action: () => a.applyLayout(l.id, s.id) })) },
      { label: 'Transition', submenu: [['none', 'None'], ['fade', 'Fade'], ['slide', 'Slide'], ['zoom', 'Zoom']].map(([v, l]) => ({ label: l, checked: (s.transition || 'none') === v, action: () => a.setTransition(v, [s.id]) })) },
      '-',
      { label: 'Move up', icon: 'chevronUp', action: () => a.moveSlide(s.id, i - 1), disabled: i === 0 },
      { label: 'Move down', icon: 'chevronDown', action: () => a.moveSlide(s.id, i + 1), disabled: i === doc.slides.length - 1 },
      '-',
      { label: 'Present from this slide', icon: 'present', action: () => a.presentFrom(i) },
      { label: 'Export this slide as PNG', icon: 'download', action: () => a.exportSlidePng(s) },
    ];
  }

  // ─── Templates & themes ────────────────────────────────────────────────────

  renderDesign() {
    const v = this.views.design;
    const doc = this.doc;
    const themes = el('div.th-grid', ...THEMES.map(th => {
      const c = th.colors;
      const on = doc && doc.theme.id === th.id;
      return el(`button.th-card${on ? '.on' : ''}`, { onclick: () => this.actions.applyTheme(th.id), 'data-tip': doc ? 'Apply to this presentation' : 'Start a deck with this theme', 'aria-label': t(th.name) },
        el('div.th-prev', { style: { background: c.bg, color: c.text } },
          el('span.th-aa', { style: { fontFamily: `"${th.headingFont}"` } }, 'Aa'),
          el('span.th-dots', ...['accent', 'accent2', 'muted', 'surface'].map(k => el('i', { style: { background: c[k] } })))),
        el('span.th-name', t(th.name)));
    }));
    v.replaceChildren(
      el('div.side-sec',
        el('div.side-sub', t('Themes')),
        themes,
        el('button.btn.block', { onclick: () => this.actions.brandDialog() }, el('span', { html: icon('palette', 16) }), t('Brand colours & fonts…'))),
      el('div.side-sec',
        el('div.side-sub', t('Templates')),
        el('p.side-note', t('Ready-made decks with charts, tables and speaker notes. Each opens in a new tab.')),
        el('div.tpl-list', ...TEMPLATES.map(tpl => el('button.tpl-item', { onclick: () => this.actions.newFromTemplate(tpl.id) },
          el('span.tpl-ic', { html: icon(tpl.icon, 18) }), el('span', el('strong', t(tpl.name)), el('em', t(tpl.desc)))))),
        el('button.btn.block', { onclick: () => this.actions.templateGallery() }, t('Browse with previews…'))));
  }

  // ─── Layouts ───────────────────────────────────────────────────────────────

  renderLayouts() {
    const v = this.views.layouts;
    const doc = this.doc;
    const cur = doc?.slide.layout;
    v.replaceChildren(
      el('p.side-note', t('Click a layout to apply it to the current slide. Text you have written moves into the new places.')),
      el('div.ly-grid', ...LAYOUTS.map(l => el(`div.ly-card${cur === l.id ? '.on' : ''}`,
        el('button.ly-main', { onclick: () => this.actions.applyLayout(l.id), disabled: !doc, 'aria-label': t(l.name) },
          el('span.ly-ic', { html: icon(l.icon, 44) }), el('span.ly-name', t(l.name))),
        el('button.icon-btn.sm.ly-add', { 'data-tip': 'New slide with this layout', 'aria-label': t('New slide with this layout'), html: icon('plus', 14), onclick: () => this.actions.newSlide(l.id) })))));
  }
}

void state;
