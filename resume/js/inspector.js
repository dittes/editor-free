// inspector.js
// Right-hand properties panel. With nothing selected it shows the design
// (template, typography, colour, page, photo). With an entry, a section or the
// header selected it shows a form for it — the same data you can edit on the page.

import { state, emit, on, select } from './store.js';
import { el, colorRow, slider, selectEl, segmented, checkboxEl, field } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { FAMILIES } from './fonts.js';
import { TEMPLATES, ACCENTS, template } from './templates.js';
import { SECTION_TYPES, FIELDS, HAS_BULLETS, PROFILE_FIELDS, LETTER_FIELDS } from './doc.js';
import { stats } from './ops.js';

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    on('selection', () => this.render());
    on('rendered', () => this.renderInfo());
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = e => { if (!this.busy && !e.detail?.live) this.render(); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  /** An input that edits the document live and records one undo step when it loses focus. */
  bindText(input, get, set, label = 'Edit text') {
    const doc = this.doc;
    input.value = get();
    let before = null;
    input.addEventListener('focus', () => { before = doc.snapshot(); });
    input.addEventListener('input', () => { this.busy = true; doc.live(() => set(input.value)); this.busy = false; });
    input.addEventListener('change', () => { if (before) { this.busy = true; doc.commitFrom(label, before); this.busy = false; before = doc.snapshot(); } });
    input.addEventListener('blur', () => { if (before) { this.busy = true; doc.commitFrom(label, before); this.busy = false; before = null; } });
    return input;
  }

  /** A slider that previews live and records one undo step on release. */
  sliderFor(min, max, step, get, set, label, fmt) {
    const doc = this.doc;
    let before = null;
    return slider(min, max, step, get(), (v, final) => {
      before ||= doc.snapshot();
      this.busy = true;
      doc.live(() => set(v));
      if (final) { doc.commitFrom(label, before); before = null; }
      this.busy = false;
    }, fmt);
  }

  change(label, fn) { this.busy = true; this.doc.change(label, fn); this.busy = false; }

  render() {
    const doc = this.doc;
    this.root.replaceChildren();
    if (!doc) return;
    const s = state.selection;
    if (s?.sec === 'profile') return this.renderProfile();
    if (s?.item) {
      const sec = doc.section(s.sec), item = doc.item(s.sec, s.item);
      if (sec && item) return this.renderItem(sec, item);
    }
    if (s?.sec && doc.section(s.sec)) return this.renderSection(doc.section(s.sec));
    if (doc.kind === 'coverLetter' && s?.sec === 'letter') return this.renderLetter();
    this.renderDesign();
  }

  title(ic, text, back = true, raw = false) {
    return el('div.insp-title', el('span', { html: icon(ic, 18) }), el('span', raw ? text : t(text)), el('div.grow'),
      back ? el('button.icon-btn.sm', { 'data-tip': 'Back to design', 'aria-label': t('Back to design'), html: icon('close', 15), onclick: () => select(null) }) : null);
  }

  sec(title, ...children) { return el('div.insp-sec', title ? el('h3', t(title)) : null, ...children); }

  // ─── Design ─────────────────────────────────────────────────────────

  renderDesign() {
    const doc = this.doc;
    const st = doc.style;
    const tp = template(st.templateId);
    const fontSel = selectEl(Object.entries(FAMILIES).map(([k, f]) => [k, f.label]), st.fontFamily, v => this.change('Change font', d => { d.style.fontFamily = v; }));
    [...fontSel.options].forEach(o => { o.style.fontFamily = `"${FAMILIES[o.value].css}"`; });
    const tplSel = selectEl(TEMPLATES.map(x => [x.id, x.name]), st.templateId, v => this.actions.setTemplate(v));
    this.root.append(
      this.title('palette', 'Design', false),
      el('p.insp-help', t(doc.kind === 'coverLetter' ? 'Click any text on the page to edit it. The letter uses the same design as your resume.' : 'Click any text on the page to edit it. Hover an entry for handles to add, move or delete it.')),
      this.sec('Template',
        field('Template', tplSel),
        el('button.btn.block', { onclick: () => this.actions.showTemplates() }, el('span', { html: icon('template', 16) }), t('Browse templates'))),
      this.sec('Typography',
        field('Font', fontSel),
        field('Font size', this.sliderFor(8, 12.5, 0.5, () => st.fontSize, v => { doc.data.style.fontSize = v; }, 'Change font size', v => `${v} pt`)),
        field('Line spacing', this.sliderFor(1.1, 1.8, 0.05, () => st.lineHeight, v => { doc.data.style.lineHeight = v; }, 'Change line spacing', v => v.toFixed(2))),
        field('Section spacing', this.sliderFor(0.5, 1.8, 0.1, () => st.spacing, v => { doc.data.style.spacing = v; }, 'Change spacing', v => `${Math.round(v * 100)} %`))),
      this.sec('Accent colour',
        colorRow(st.accentColor, v => this.change('Change colour', d => { d.style.accentColor = v; }), { palette: ACCENTS })),
      this.sec('Page',
        segmented([['A4', 'A4'], ['Letter', 'US Letter']], st.pageSize, v => this.change('Change page size', d => { d.style.pageSize = v; })),
        field('Margins', this.sliderFor(8, 30, 1, () => st.margins, v => { doc.data.style.margins = v; }, 'Change margins', v => `${v} mm`)),
        el('button.btn.block', { onclick: () => this.actions.fitOnePage() }, el('span', { html: icon('fit', 16) }), t('Fit to one page'))),
      this.photoSection(),
      this.sec('Document', el('dl.info', { id: 'docInfo' })),
    );
    void tp;
    this.renderInfo();
  }

  renderInfo() {
    const box = this.root.querySelector('#docInfo');
    if (!box || !this.doc) return;
    const s = stats(this.doc.data);
    const tp = template(this.doc.style.templateId);
    box.replaceChildren(
      el('dt', t('Pages')), el('dd', String(this.viewer.pageCount || 1)),
      el('dt', t('Words')), el('dd', String(s.words)),
      el('dt', t('Layout')), el('dd', t(tp.layout === 'single' ? 'One column' : 'Two columns')),
    );
  }

  photoSection() {
    const doc = this.doc;
    const st = doc.style;
    const has = !!doc.profile.photoDataUrl;
    const box = this.sec('Photo',
      checkboxEl('Show photo', st.showPhoto && has, v => { if (v && !has) { this.actions.pickPhoto(); return; } this.change(v ? 'Show photo' : 'Hide photo', d => { d.style.showPhoto = v; }); }),
      el('div.row', el('button.btn.sm', { onclick: () => this.actions.pickPhoto() }, t(has ? 'Replace photo…' : 'Add photo…')),
        has ? el('button.btn.sm', { onclick: () => this.change('Remove photo', d => { d.profile.photoDataUrl = ''; d.style.showPhoto = false; }) }, t('Remove')) : null));
    if (has && st.showPhoto) {
      box.append(
        el('div.photo-prev', el('img', { src: doc.profile.photoDataUrl, alt: '' })),
        field('Roundness', this.sliderFor(0, 50, 1, () => st.photo.radius, v => { doc.data.style.photo.radius = v; }, 'Change photo', v => `${v * 2} %`)),
        field('Zoom', this.sliderFor(1, 3, 0.05, () => st.photo.zoom, v => { doc.data.style.photo.zoom = v; }, 'Change photo', v => `${Math.round(v * 100)} %`)),
        field('Horizontal position', this.sliderFor(-1, 1, 0.05, () => st.photo.x, v => { doc.data.style.photo.x = v; }, 'Change photo', v => `${Math.round(v * 100)}`)),
        field('Vertical position', this.sliderFor(-1, 1, 0.05, () => st.photo.y, v => { doc.data.style.photo.y = v; }, 'Change photo', v => `${Math.round(v * 100)}`)));
      const img = box.querySelector('.photo-prev img');
      const upd = () => { const p = doc.style.photo; img.style.borderRadius = `${p.radius}%`; img.style.objectPosition = `${50 + p.x * 50}% ${50 + p.y * 50}%`; img.style.transform = `scale(${p.zoom})`; };
      upd();
      if (this.photoUpd) this.doc.removeEventListener('change', this.photoUpd);
      this.photoUpd = upd;
      doc.addEventListener('change', upd);
    }
    if (has && st.showPhoto) box.append(el('p.field-hint', t('Leave out the photo for jobs in the US, UK and Canada.')));
    return box;
  }

  // ─── Header ─────────────────────────────────────────────────────────

  renderProfile() {
    const doc = this.doc;
    const inputs = PROFILE_FIELDS.map(([k, label]) => field(label, this.bindText(el('input.input', { type: k === 'email' ? 'email' : k === 'phone' ? 'tel' : 'text', autocomplete: { fullName: 'name', email: 'email', phone: 'tel', title: 'organization-title' }[k] || 'off' }), () => doc.profile[k], v => { doc.data.profile[k] = v; }, 'Edit personal details')));
    this.root.append(this.title('user', 'Personal details'), this.sec(null, ...inputs), this.photoSection());
  }

  renderLetter() {
    const doc = this.doc;
    const inputs = LETTER_FIELDS.map(([k, label, kind]) => field(label, this.bindText(kind === 'multi' ? el('textarea.input', { rows: k === 'body' ? 10 : 4 }) : el('input.input', { type: 'text' }), () => doc.data.letter?.[k] || '', v => { doc.data.letter[k] = v; }, 'Edit letter')));
    this.root.append(this.title('letter', 'Cover letter'), this.sec(null, ...inputs));
  }

  // ─── Section ────────────────────────────────────────────────────────

  renderSection(sec) {
    const doc = this.doc;
    const def = SECTION_TYPES[sec.type] || SECTION_TYPES.custom;
    const tp = template(doc.style.templateId);
    const parts = [
      field('Title', this.bindText(el('input.input', { type: 'text' }), () => sec.title, v => { doc.section(sec.id).title = v; }, 'Rename section')),
      checkboxEl('Show this section', sec.visible, v => this.change(v ? 'Show section' : 'Hide section', () => { doc.section(sec.id).visible = v; })),
    ];
    if (tp.layout !== 'single' && sec.type !== 'summary') {
      parts.push(field('Column', segmented([['main', 'Main column'], ['side', 'Sidebar']], sec.column, v => this.change('Move section', () => { doc.section(sec.id).column = v; }))));
    }
    if (sec.type === 'skills') {
      parts.push(field('Show as', selectEl([['auto', 'Template default'], ['inline', 'Comma list'], ['list', 'Bulleted list'], ['bars', 'Level bars'], ['tags', 'Tags']], sec.display || 'auto', v => this.change('Change skills style', () => { doc.section(sec.id).display = v; }))));
    }
    const items = el('div.item-list', ...sec.items.map((it, k) => el('button.item-row', { type: 'button', onclick: () => select(sec.id, it.id) },
      el('span', `${k + 1}.`), el('span.grow', (sec.type === 'summary' ? (it.text || '').slice(0, 40) : it.title) || t('Untitled')), el('span', { html: icon('chevronRight', 14) }))));
    this.root.append(
      this.title(def.icon, 'Section'),
      this.sec(null, ...parts),
      this.sec('Entries', items,
        el('button.btn.block', { onclick: () => emit('additem', { sec: sec.id }) }, el('span', { html: icon('plus', 16) }), t('Add entry'))),
      this.sec('Arrange', el('div.row',
        el('button.btn.sm', { onclick: () => this.actions.moveSection(sec.id, -1) }, el('span', { html: icon('arrowUp', 14) }), t('Move up')),
        el('button.btn.sm', { onclick: () => this.actions.moveSection(sec.id, 1) }, el('span', { html: icon('arrowDown', 14) }), t('Move down'))),
        el('button.btn.sm.danger-text', { onclick: () => this.actions.deleteSection(sec.id) }, el('span', { html: icon('trash', 14) }), t('Delete section'))),
    );
  }

  // ─── Entry ──────────────────────────────────────────────────────────

  renderItem(sec, item) {
    const doc = this.doc;
    const def = SECTION_TYPES[sec.type] || SECTION_TYPES.custom;
    const fields = (FIELDS[sec.type] || FIELDS.custom).map(([k, label, ph, kind]) => {
      if (kind === 'level') {
        return field(label, segmented([[0, '–'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']], item.level || 0, v => this.change('Change level', () => { doc.item(sec.id, item.id).level = v; })));
      }
      const input = kind === 'multi' ? el('textarea.input', { rows: 6, placeholder: t(ph || '') }) : el('input.input', { type: 'text', placeholder: k === 'end' && ['experience', 'education', 'projects', 'custom'].includes(sec.type) ? t('Present') : '' });
      return field(label, this.bindText(input, () => doc.item(sec.id, item.id)?.[k] ?? '', v => { const it = doc.item(sec.id, item.id); if (it) it[k] = v; }, 'Edit entry'));
    });
    const dates = fields.filter((_, i) => ['start', 'end'].includes((FIELDS[sec.type] || [])[i]?.[0]));
    const rest = fields.filter(f => !dates.includes(f));
    const parts = [...rest];
    if (dates.length === 2) parts.push(el('div.row.two', ...dates));
    else parts.push(...dates);
    this.root.append(this.title(def.icon, sec.title || t(def.title), true, true), this.sec(null, ...parts));
    if (HAS_BULLETS.has(sec.type)) {
      const list = el('div.bullets');
      (item.bullets || []).forEach((b, n) => {
        const ta = this.bindText(el('textarea.input', { rows: 2 }), () => doc.item(sec.id, item.id)?.bullets?.[n] ?? '', v => { const it = doc.item(sec.id, item.id); if (it) it.bullets[n] = v; }, 'Edit bullet');
        list.append(el('div.bullet-row', el('span.bullet-dot', '•'), ta,
          el('button.icon-btn.xs', { 'data-tip': 'Remove bullet', 'aria-label': t('Remove bullet'), html: icon('close', 13), onclick: () => this.change('Delete bullet', () => doc.item(sec.id, item.id).bullets.splice(n, 1)) })));
      });
      this.root.append(this.sec('Bullet points', list,
        el('button.btn.block', { onclick: () => this.viewer.addBullet(sec.id, item.id, (item.bullets || []).length) }, el('span', { html: icon('plus', 16) }), t('Add bullet')),
        el('p.field-hint', t('Tip: start with a strong verb and add a number. Wrap words in **double asterisks** for bold.'))));
    }
    this.root.append(this.sec('Arrange', el('div.row',
      el('button.btn.sm', { onclick: () => this.actions.moveItem(sec.id, item.id, -1) }, el('span', { html: icon('arrowUp', 14) }), t('Move up')),
      el('button.btn.sm', { onclick: () => this.actions.moveItem(sec.id, item.id, 1) }, el('span', { html: icon('arrowDown', 14) }), t('Move down'))),
      el('div.row',
        el('button.btn.sm', { onclick: () => emit('dupitem', { sec: sec.id, item: item.id }) }, el('span', { html: icon('duplicate', 14) }), t('Duplicate')),
        el('button.btn.sm.danger-text', { onclick: () => emit('delitem', { sec: sec.id, item: item.id }) }, el('span', { html: icon('trash', 14) }), t('Delete')))));
  }

  focusFirst() { this.root.querySelector('input, textarea')?.focus(); }
}
