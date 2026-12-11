// sidebar.js
// Left sidebar: Templates (live thumbnails of your own resume), Sections (reorder,
// show/hide, add) and the ATS check with job-description keyword matching.

import { state, emit, on, select } from './store.js';
import { el, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { TEMPLATES } from './templates.js';
import { SECTION_TYPES } from './doc.js';
import { prepareLayout, pageSvg } from './viewer.js';
import { audit, keywords, matchKeywords } from './ats.js';

export class Sidebar {
  constructor({ rail, panel, viewer, actions }) {
    this.rail = rail; this.panel = panel; this.viewer = viewer; this.actions = actions;
    this.tab = localStorage.getItem('resumestudio.sidetab') || 'templates';
    this.doc = null;
    this.jd = localStorage.getItem('resumestudio.jd') || '';
    const tabs = [['templates', 'template', 'Templates'], ['sections', 'sections', 'Sections'], ['ats', 'ats', 'ATS Check']];
    for (const [id, ic, label] of tabs) {
      const b = el('button.rail-btn', { role: 'tab', 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(id === this.tab && !document.body.classList.contains('side-collapsed') ? null : id));
      rail.append(b);
    }
    this.views = { templates: el('div.side-view.tpl-view'), sections: el('div.side-view.sec-view'), ats: el('div.side-view.ats-view') };
    const heads = {
      templates: this.header('Templates'),
      sections: this.header('Sections', [['plus', 'Add section', ev => this.addMenu(ev.currentTarget)]]),
      ats: this.header('ATS Check'),
    };
    for (const id of Object.keys(this.views)) panel.append(el('div.side-pane', { dataset: { pane: id } }, heads[id], this.views[id]));
    on('selection', () => { if (this.tab === 'sections') this.markSelected(); });
    on('rendered', () => this.refreshSoon());
    this.show(this.tab);
  }

  header(title, buttons = []) {
    return el('div.side-head', el('span', t(title)), el('div.grow'),
      ...buttons.map(([ic, tip, fn]) => el('button.icon-btn.sm', { 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: fn, 'data-menu-trigger': '' })));
  }

  show(tab) {
    if (!tab) { document.body.classList.add('side-collapsed'); this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.remove('on')); emit('layout'); return; }
    document.body.classList.remove('side-collapsed');
    this.tab = tab;
    localStorage.setItem('resumestudio.sidetab', tab);
    this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll('.side-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === tab));
    this.refresh();
    emit('layout');
  }

  setDoc(doc) {
    this.doc = doc;
    this.thumbKey = null;
    this.refresh();
  }

  refreshSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), this.tab === 'templates' ? 500 : 150);
  }

  refresh() {
    if (!this.doc) return;
    if (document.body.classList.contains('side-collapsed') && !document.body.classList.contains('side-open')) return;
    if (this.tab === 'templates') this.renderTemplates();
    if (this.tab === 'sections') this.renderSections();
    if (this.tab === 'ats') this.renderAts();
  }

  // ─── Templates ──────────────────────────────────────────────────────

  async renderTemplates() {
    const doc = this.doc;
    const view = this.views.templates;
    const cur = doc.style.templateId;
    if (!view.firstChild || view.dataset.doc !== doc.id) {
      view.dataset.doc = doc.id;
      view.replaceChildren(el('p.side-note', t('Your content in every template. Click one to switch; nothing is lost.')),
        el('div.tpl-grid', ...TEMPLATES.map(tp => {
          const card = el('button.tpl-card.s-item', { type: 'button', dataset: { id: tp.id }, title: t(tp.desc), onclick: () => this.actions.setTemplate(tp.id) },
            el('div.tpl-thumb', el('div.tpl-spin')),
            el('div.tpl-name', t(tp.name)),
            el('div.tpl-desc', t(tp.desc)));
          return card;
        })));
    }
    view.querySelectorAll('.tpl-card').forEach(c => c.classList.toggle('on', c.dataset.id === cur));
    const key = JSON.stringify({ d: doc.data.profile, s: doc.data.sections, k: doc.kind, l: doc.data.letter, p: doc.style.pageSize, ph: doc.style.showPhoto });
    if (key === this.thumbKey) return;
    this.thumbKey = key;
    const seq = (this.thumbSeq = (this.thumbSeq || 0) + 1);
    for (const tp of TEMPLATES) {
      if (seq !== this.thumbSeq || this.doc !== doc) return;
      try {
        const res = await prepareLayout(doc.data, { mode: 'print', templateId: tp.id, maxPages: 1 });
        const box = view.querySelector(`.tpl-card[data-id="${tp.id}"] .tpl-thumb`);
        if (box) {
          const svg = pageSvg(res.pages[0], { thumb: true });
          box.replaceChildren(svg);
          box.style.aspectRatio = `${res.pages[0].w} / ${res.pages[0].h}`;
          if (res.pages.length > 1) box.append(el('span.tpl-pages', t('{n} pages', { n: res.pages.length })));
        }
      } catch (err) { console.warn(err); }
      await new Promise(r => setTimeout(r, 0));
    }
  }

  // ─── Sections ───────────────────────────────────────────────────────

  renderSections() {
    const doc = this.doc;
    const view = this.views.sections;
    if (doc.kind === 'coverLetter') {
      view.replaceChildren(el('div.empty-note', el('div', { html: icon('letter', 28) }), el('p', t('A cover letter has no sections. Click any text on the page to edit it.'))));
      return;
    }
    const twoCol = ['left', 'right'].includes((TEMPLATES.find(x => x.id === doc.style.templateId) || {}).layout);
    const list = el('div.sec-list', { role: 'list' });
    doc.sections.forEach((s, i) => {
      const def = SECTION_TYPES[s.type] || SECTION_TYPES.custom;
      const row = el('div.sec-row.s-item', { role: 'listitem', dataset: { id: s.id }, tabindex: 0 },
        el('span.sec-grip', { html: icon('grip', 14), 'data-tip': 'Drag to reorder' }),
        el('span.sec-ic', { html: icon(def.icon, 16) }),
        el('span.sec-title', s.title || t(def.title)),
        twoCol && s.type !== 'summary' ? el('span.sec-col', { 'data-tip': s.column === 'side' ? 'In the sidebar' : 'In the main column' }, t(s.column === 'side' ? 'Side' : 'Main')) : null,
        el('span.sec-count', String(s.items.length)),
        el('button.icon-btn.xs.sec-eye', { 'data-tip': s.visible ? 'Hide section' : 'Show section', 'aria-label': t(s.visible ? 'Hide section' : 'Show section'), html: icon(s.visible ? 'eye' : 'eyeOff', 15), onclick: e => { e.stopPropagation(); this.actions.toggleSection(s.id); } }),
        el('button.icon-btn.xs', { 'data-tip': 'More', 'aria-label': t('More'), 'data-menu-trigger': '', html: icon('more', 15), onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); emit('sectionmenu', { x: r.left, y: r.bottom + 2, sec: s.id }); } }));
      if (!s.visible) row.classList.add('hidden-sec');
      row.addEventListener('click', () => { select(s.id); this.actions.revealSection(s.id); });
      row.addEventListener('keydown', e => {
        if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); this.actions.moveSection(s.id, e.key === 'ArrowUp' ? -1 : 1); requestAnimationFrame(() => this.views.sections.querySelector(`[data-id="${s.id}"]`)?.focus()); }
        if (e.key === 'Enter') { select(s.id); this.actions.revealSection(s.id); }
      });
      row.addEventListener('contextmenu', e => { e.preventDefault(); select(s.id); emit('sectionmenu', { x: e.clientX, y: e.clientY, sec: s.id }); });
      row.querySelector('.sec-grip').addEventListener('pointerdown', e => this.dragSection(e, row, i));
      list.append(row);
    });
    view.replaceChildren(list,
      el('button.btn.block.add-sec', { 'data-menu-trigger': '', onclick: e => this.addMenu(e.currentTarget) }, el('span', { html: icon('plus', 16) }), t('Add section')),
      el('p.side-note', t('Drag sections to change their order. Hidden sections stay in your file but are not printed.')));
    this.markSelected();
  }

  markSelected() {
    const s = state.selection;
    this.views.sections.querySelectorAll('.sec-row').forEach(r => r.classList.toggle('on', !!s && r.dataset.id === s.sec));
  }

  addMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    showMenu(this.actions.addSectionItems(), r.left, r.bottom + 4);
  }

  dragSection(e, row, from) {
    e.preventDefault();
    const list = row.parentElement;
    const rows = [...list.children];
    row.classList.add('dragging');
    let to = from;
    const marker = el('div.sec-drop');
    list.append(marker);
    const move = ev => {
      let best = rows.length;
      for (let k = 0; k < rows.length; k++) { const r = rows[k].getBoundingClientRect(); if (ev.clientY < r.top + r.height / 2) { best = k; break; } }
      to = best;
      const lr = list.getBoundingClientRect();
      const ref = rows[Math.min(best, rows.length - 1)].getBoundingClientRect();
      marker.style.top = `${(best < rows.length ? ref.top : ref.bottom) - lr.top - 1}px`;
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      row.classList.remove('dragging'); marker.remove();
      const target = to > from ? to - 1 : to;
      if (target !== from) this.actions.reorderSection(from, target);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  // ─── ATS check ──────────────────────────────────────────────────────

  renderAts() {
    const doc = this.doc;
    const view = this.views.ats;
    const res = audit(doc.data, { pages: this.viewer.pageCount || 1, lang: doc.data.meta?.lang || LANG });
    const ring = el('div.ats-ring', { style: { '--p': res.score }, dataset: { level: res.score >= 80 ? 'good' : res.score >= 55 ? 'ok' : 'low' } }, el('strong', String(res.score)), el('span', '/ 100'));
    const checks = el('ul.ats-list', ...res.checks.map(c => {
      const params = { ...(c.params || {}) };
      if (Array.isArray(params.list)) params.list = params.list.map(x => t(x)).join(', ');
      return el(`li.ats-item.${c.status}`, el('span.ats-ic', { html: icon(c.status === 'pass' ? 'okCircle' : c.status === 'warn' ? 'warnTri' : 'failCircle', 16) }),
        el('div', el('strong', t(c.title)), el('p', t(c.detail, params)),
          c.params?.examples ? el('ul.ats-ex', ...c.params.examples.map(x => el('li', `“${x.replace(/\*\*/g, '').slice(0, 90)}${x.length > 90 ? '…' : ''}”`))) : null));
    }));
    let jdBox = view.querySelector('textarea.jd');
    const focused = document.activeElement === jdBox;
    if (!jdBox) {
      jdBox = el('textarea.input.jd', { rows: 6, placeholder: t('Paste the job description here…'), spellcheck: false });
      jdBox.value = this.jd;
      jdBox.addEventListener('input', () => { this.jd = jdBox.value; localStorage.setItem('resumestudio.jd', this.jd); clearTimeout(this.jdTimer); this.jdTimer = setTimeout(() => this.renderKeywords(), 250); });
    }
    this.kwBox = this.kwBox || el('div.kw');
    view.replaceChildren(
      el('div.ats-head', ring, el('div', el('strong', t(res.score >= 80 ? 'Ready for applicant tracking systems' : res.score >= 55 ? 'Good, with a few things to improve' : 'Needs work before you apply')), el('p.muted', t('Checked on this computer. Nothing is uploaded.')))),
      checks,
      el('div.side-sub', { id: 'tailor' }, el('h3', t('Tailor to a job')), el('p.side-note', t('Paste a job ad to see which of its keywords your resume already uses.'))),
      jdBox, this.kwBox);
    this.renderKeywords();
    if (focused) jdBox.focus();
  }

  renderKeywords() {
    const box = this.kwBox;
    if (!box || !this.doc) return;
    if (!this.jd.trim()) { box.replaceChildren(); return; }
    const res = matchKeywords(this.doc.data, keywords(this.jd));
    const found = res.filter(r => r.found).length;
    box.replaceChildren(
      el('div.kw-sum', el('strong', t('{found} of {total} keywords found', { found, total: res.length })), el('div.kw-bar', el('div', { style: { width: `${res.length ? (found / res.length) * 100 : 0}%` } }))),
      el('ul.kw-list', ...res.map(r => el(`li.kw-item${r.found ? '.found' : ''}`,
        el('span.kw-ic', { html: icon(r.found ? 'check' : 'close', 13) }), el('span.kw-word', r.keyword),
        r.found ? null : el('button.link-btn', { onclick: () => this.actions.addSkill(r.keyword) }, t('Add to skills'))))),
      el('p.side-note', t('Only add keywords that are true for you. Weave the rest into your bullet points.')));
  }

  focusJobDescription() {
    this.show('ats');
    requestAnimationFrame(() => { const b = this.views.ats.querySelector('textarea.jd'); b?.scrollIntoView({ block: 'center' }); b?.focus(); });
  }
}
