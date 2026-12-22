// inspector.js
// Right panel: Text (paragraph and character formatting, or the selected picture),
// Design (the look of the whole book) and Book (title, author and other details).

import { state, on } from './store.js';
import { el, segmented, selectEl, slider, colorRow, checkboxEl } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { THEMES, FONT_CHOICES, resolveDesign } from './themes.js';
import { KINDS, GROUPS } from './templates.js';
import { coverUrl } from './page.js';
import { isbnValid } from './check.js';
import { basename } from './xhtml.js';
import { isFontMime } from './epub.js';

export const PARA_STYLES = [['p', 'Paragraph'], ['h1', 'Chapter title'], ['h2', 'Heading'], ['h3', 'Subheading'], ['h4', 'Small heading'], ['noindent', 'No indent'], ['lead', 'Lead paragraph'], ['quote', 'Quote'], ['verse', 'Verse'], ['box', 'Box'], ['pre', 'Preformatted']];
export const BOOK_LANGS = ['en', 'de', 'fr', 'es', 'cs', 'pl', 'it', 'pt', 'nl', 'da', 'sv', 'nb', 'fi', 'hu', 'sk', 'sl', 'hr', 'ro', 'el', 'tr', 'uk', 'ru', 'ar', 'he', 'ja', 'zh', 'ko'];
export const langName = c => { try { const n = new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'language' }).of(c); return n.charAt(0).toUpperCase() + n.slice(1); } catch { return c; } };
export const ROLES = [['aut', 'Author'], ['edt', 'Editor'], ['trl', 'Translator'], ['ill', 'Illustrator'], ['pht', 'Photographer'], ['nrt', 'Narrator'], ['ctb', 'Contributor']];
const ACCENTS = ['#3f3f46', '#7f1d1d', '#8b5e34', '#b45309', '#15803d', '#0f766e', '#1d4ed8', '#6d28d9', '#be185d'];

const sec = (title, ...c) => el('section.insp-sec', title ? el('h3', t(title)) : null, ...c);
const prop = (label, ...c) => el('div.prop', el('span.prop-label', t(label)), ...c);

export class Inspector {
  constructor(root, viewer, actions) {
    Object.assign(this, { root, viewer, actions });
    this.tab = 'text';
    this.sel = { type: 'none' };
    on('selection', s => { const was = this.sel; this.sel = s; if (s.type === 'image' && this.tab !== 'text') this.show('text'); else if (this.tab === 'text') { if (was.type !== s.type || s.type === 'image' && was.src !== s.src) this.render(); else this.sync(); } });
    on('chapter', () => { if (this.tab === 'text') this.render(); });
    on('mode', () => this.render());
  }
  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = e => { if (e.detail?.source === 'inspector' && this.root.contains(document.activeElement)) { this.light(); return; } if (e.detail?.source === 'writer' && this.tab !== 'text') return; if (this.tab === 'text') { this.syncPage(); return; } this.render(); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }
  show(tab) { this.tab = tab; this.render(); }
  change(label, fn, merge = false) { this.doc.change(label, fn, { merge, source: 'inspector' }); }

  render() {
    const { root, doc } = this;
    if (!doc) { root.replaceChildren(); return; }
    const top = root.querySelector('.insp-scroll')?.scrollTop || 0;
    const same = this.last === this.tab;
    this.last = this.tab;
    const tabs = el('div.insp-tabs', { role: 'tablist' }, ...[['text', 'Text'], ['design', 'Design'], ['book', 'Book']].map(([id, label]) => el(`button${this.tab === id ? '.on' : ''}`, { role: 'tab', 'aria-selected': String(this.tab === id), dataset: { tab: id }, onclick: () => this.show(id) }, t(label))));
    const body = el('div.insp-scroll', ...({ text: () => this.textTab(), design: () => this.designTab(), book: () => this.bookTab() }[this.tab]()));
    root.replaceChildren(tabs, body);
    if (same) body.scrollTop = top;
    this.sync();
  }

  // ─── Text ──────────────────────────────────────────────────────────────────

  textTab() {
    const ch = this.viewer.chapter, w = this.viewer.writer;
    if (!ch) return [];
    const k = KINDS[ch.kind];
    if (ch.kind === 'cover') return [el('p.insp-help', t('This page shows the cover. Design one here or use your own picture.')), sec('', el('button.btn.primary', { onclick: () => this.actions.cover() }, t('Design cover…')), el('button.btn', { onclick: () => this.actions.pickCover() }, t('Use a picture…')))];
    if (ch.kind === 'toc') return [el('p.insp-help', t('This page is made from the table of contents. Change the entries in the sidebar under Contents.')), sec('', el('button.btn', { onclick: () => this.actions.side('toc') }, t('Open contents')))];
    if (state.mode !== 'write') return [el('p.insp-help', t(state.mode === 'code' ? 'You are editing the markup. Switch to Write for formatting tools.' : 'This is how e-readers show the book. Switch to Write to edit it.')), sec('', el('button.btn', { onclick: () => this.actions.mode('write') }, t('Write'))), this.pageSec(ch, k)];
    if (this.sel.type === 'image') return [this.imageSec(), this.pageSec(ch, k)];
    const b = (id, ic, tip, fn, key) => el('button.tog', { 'data-tip': tip, 'data-key': key || null, 'aria-label': t(tip), 'aria-pressed': 'false', dataset: { f: id }, html: icon(ic, 17), onclick: fn, onmousedown: e => e.preventDefault() });
    this.styleBox = el('div.style-list', ...PARA_STYLES.map(([id, label]) => el(`button.style-btn.st-${id}`, { type: 'button', dataset: { style: id }, onmousedown: e => e.preventDefault(), onclick: () => w.setStyle(id) }, t(label))));
    return [
      sec('Paragraph style', this.styleBox),
      sec('Characters', el('div.tog-group.wrap', b('bold', 'bold', 'Bold', () => w.inline('bold'), 'Mod+B'), b('italic', 'italic', 'Italic', () => w.inline('italic'), 'Mod+I'), b('underline', 'underline', 'Underline', () => w.inline('underline'), 'Mod+U'), b('strike', 'strike', 'Strikethrough', () => w.inline('strikethrough')),
        b('smallcaps', 'smallCaps', 'Small caps', () => w.wrapText('Small caps', 'span', { cls: 'ef-smallcaps' })), b('superscript', 'superscript', 'Superscript', () => w.inline('superscript')), b('subscript', 'subscript', 'Subscript', () => w.inline('subscript')), b('code', 'code', 'Code', () => w.wrapText('Code', 'code'))),
      prop('Text colour', colorRow(null, c => w.wrapText('Text colour', 'span', { style: c ? `color: ${c}` : 'none' }), { allowNone: true, palette: ACCENTS }))),
      sec('Alignment', el('div.tog-group', b('al-', 'alignAuto', 'As the design says', () => w.align('')), b('al-left', 'alignLeft', 'Left', () => w.align('left')), b('al-center', 'alignCenter', 'Centre', () => w.align('center')), b('al-right', 'alignRight', 'Right', () => w.align('right')), b('al-justify', 'alignJustify', 'Justify', () => w.align('justify')))),
      this.pageSec(ch, k),
    ];
  }
  pageSec(ch) {
    this.pageInfo = el('p.field-hint');
    const opts = GROUPS.map(([g, label]) => el('optgroup', { label: t(label) }, ...Object.entries(KINDS).filter(([, x]) => x.group === g && !x.special).map(([id, x]) => el('option', { value: id, selected: id === ch.kind }, t(x.label)))));
    const kind = el('select.input', { id: 'pageKind' }, ...opts);
    kind.addEventListener('change', () => this.change('Kind of page', d => { d.chapter(ch.id).kind = kind.value; }));
    return sec('This page', prop('Kind of page', kind), checkboxEl('Show in the contents', ch.inToc, v => this.change('Show in the contents', d => { d.chapter(ch.id).inToc = v; if (!d.toc.auto) { if (!v) d.toc.items = d.toc.items.filter(i => i.path !== ch.path); else if (!d.toc.items.some(i => i.path === ch.path)) { const later = d.chapters.slice(d.chapters.findIndex(c => c.id === ch.id) + 1).map(c => c.path); let at = d.toc.items.findIndex(i => later.includes(i.path)); if (at < 0) at = d.toc.items.length; d.toc.items.splice(at, 0, { label: ch.title, path: ch.path, frag: '', level: 0 }); } } })), this.pageInfo);
  }
  syncPage() {
    const ch = this.viewer.chapter;
    if (this.pageInfo && ch) { const n = this.doc.words(ch); this.pageInfo.textContent = t('{n} words, about {m} min to read', { n: n.toLocaleString(), m: Math.max(1, Math.round(n / 230)) }); }
  }
  light() { this.syncPage(); }

  sync() {
    if (this.tab !== 'text') return;
    this.syncPage();
    const s = this.sel;
    for (const b of this.root.querySelectorAll('.style-btn')) b.classList.toggle('on', s.type === 'text' && b.dataset.style === s.style);
    for (const b of this.root.querySelectorAll('.tog[data-f]')) { const f = b.dataset.f, on_ = s.type === 'text' && (f.startsWith('al-') ? s.align === f.slice(3) : !!s[f]); b.setAttribute('aria-pressed', String(on_)); b.classList.toggle('on', on_); }
  }

  imageSec() {
    const w = this.viewer.writer, s = this.sel;
    const alt = el('textarea.input', { rows: 3, placeholder: t('What does the picture show?'), name: 'alt' });
    alt.value = s.alt; alt.disabled = s.decorative;
    alt.addEventListener('input', () => w.updateImage({ alt: alt.value }, true));
    const cap = el('input.input', { type: 'text', name: 'caption', value: s.caption });
    cap.addEventListener('input', () => w.updateImage({ caption: cap.value }, true));
    const dec = checkboxEl('Only decoration, no description needed', s.decorative, v => { w.updateImage({ decorative: v }); alt.disabled = v; if (v) alt.value = ''; });
    return el('div',
      sec('Picture', el('div.img-info', el('span.ellipsis', basename(s.src || '')), el('span.muted', s.natural[0] ? `${s.natural[0]} × ${s.natural[1]} px` : '')),
        prop('Description for blind readers', alt), dec, prop('Caption', cap)),
      sec('Layout', prop('Position', segmented([['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], s.place, v => w.updateImage({ place: v }))),
        prop('Width', slider(10, 100, 5, s.width || 100, v => w.updateImage({ width: v }, true), v => (v === 100 ? t('Full') : `${v} %`)))),
      sec('', el('div.row.wrap', el('button.btn.sm', { onclick: () => this.actions.replaceSelected() }, t('Replace…')), el('button.btn.sm', { onclick: () => this.actions.useAsCover(this.viewer.writer.image?.getAttribute('data-ebs-a-src'), true) }, t('Use as cover')), el('button.btn.sm', { onclick: () => w.removeImage() }, t('Delete')))));
  }

  // ─── Design ────────────────────────────────────────────────────────────────

  designTab() {
    const { doc } = this, d = doc.design, r = resolveDesign(d);
    const set = (k, v, merge = false) => { this.change('Design', x => { x.design = { ...x.design, [k]: v }; }, merge); if (!merge) this.render(); };
    const hasOriginal = doc.sourceVersion !== 3 || doc.design.theme === 'original' || doc.chapters.some(c => c.css.length) || [...doc.resources.values()].some(x => x.mime === 'text/css');
    const cards = [...(hasOriginal ? [{ id: 'original', name: 'As in the file', desc: 'Keep the styles this book came with' }] : []), ...THEMES].map(th => {
      const c = el(`button.th-card.th-${th.id}`, { type: 'button', 'aria-pressed': String(d.theme === th.id), dataset: { theme: th.id }, onclick: () => { this.change('Design', x => { x.design = { ...x.design, theme: th.id, font: '', headingFont: '', paragraphs: '', align: '', lineHeight: 0, dropCaps: null, headingAlign: '', accent: '', ornament: '' }; }); this.render(); } },
        el('span.th-aa', { style: { color: th.accent || '' } }, th.id === 'original' ? '…' : 'Aa'), el('span.th-text', el('strong', t(th.name)), el('span', t(th.desc))));
      return c;
    });
    const css = el('button.btn.sm', { onclick: () => this.actions.editCss() }, t('Edit own styles (CSS)…'));
    if (!r) return [sec('Book design', el('div.th-list', ...cards)), el('p.insp-help', t('Choosing another design replaces the look of the whole book. You can always come back.')), sec('', css)];
    const fonts = [...FONT_CHOICES, ...[...doc.resources.values()].filter(x => isFontMime(x.mime)).map(x => [`custom:${x.path}`, basename(x.path).replace(/\.\w+$/, '')])];
    return [
      sec('Book design', el('div.th-list', ...cards)),
      sec('Fonts', prop('Text', selectEl(fonts, r.font, v => set('font', v))), prop('Headings', selectEl(fonts, r.headingFont, v => set('headingFont', v))), el('button.btn.sm', { onclick: () => this.actions.addFont() }, t('Add your own font…'))),
      sec('Paragraphs', prop('Separate paragraphs by', segmented([['indent', 'Indent'], ['space', 'Spacing']], r.paragraphs, v => set('paragraphs', v))), prop('Text alignment', segmented([['left', 'Left'], ['justify', 'Justify']], r.align, v => set('align', v))), prop('Line spacing', slider(1.2, 2, 0.05, r.lineHeight, v => set('lineHeight', v, true), v => v.toFixed(2)))),
      sec('Chapter openings', prop('Title position', segmented([['left', 'Left'], ['center', 'Centre']], r.headingAlign, v => set('headingAlign', v))), checkboxEl('Large first letter (drop cap)', !!r.dropCaps, v => set('dropCaps', v))),
      sec('Details', prop('Accent colour', colorRow(r.accent, c => set('accent', c, true), { palette: ACCENTS })), prop('Scene break', selectEl([['stars', '* * *'], ['dots', '• • •'], ['leaf', '❦'], ['line', 'Line'], ['space', 'Blank space']], r.ornament, v => set('ornament', v)))),
      el('p.insp-help', t('Readers can still change font and size on their device.')),
      sec('', css),
    ];
  }

  // ─── Book ──────────────────────────────────────────────────────────────────

  bookTab() {
    const { doc } = this, m = doc.meta;
    const input = (key, { type = 'text', rows = 0, ph = '', get = v => v } = {}) => {
      const n = rows ? el('textarea.input', { rows, name: key, placeholder: ph }) : el('input.input', { type, name: key, placeholder: ph });
      n.value = m[key] ?? '';
      n.addEventListener('input', () => this.change('Book details', d => d.setMeta({ [key]: get(n.value) }), true));
      return n;
    };
    const cover = el('div.bk-cover');
    coverUrl(doc).then(u => cover.replaceChildren(u ? el('img', { src: u, alt: t('Cover') }) : el('span.muted', t('No cover yet'))));
    cover.addEventListener('click', () => this.actions.cover());
    const people = el('div.bk-people', ...m.creators.map((c, i) => {
      const name = el('input.input', { value: c.name, placeholder: t('Name'), name: `creator${i}` });
      name.addEventListener('input', () => this.change('Book details', d => d.setMeta({ creators: d.meta.creators.map((x, k) => (k === i ? { ...x, name: name.value } : x)) }), true));
      return el('div.row', name, selectEl(ROLES, c.role, v => this.change('Book details', d => d.setMeta({ creators: d.meta.creators.map((x, k) => (k === i ? { ...x, role: v } : x)) }))),
        el('button.icon-btn.sm', { 'data-tip': 'Remove', 'aria-label': t('Remove'), html: icon('close', 14), onclick: () => { this.change('Book details', d => d.setMeta({ creators: d.meta.creators.filter((_, k) => k !== i) })); this.render(); } }));
    }));
    const lang = el('input.input', { name: 'language', list: 'bookLangs', autocapitalize: 'off', spellcheck: 'false' });
    lang.value = m.language;
    lang.addEventListener('change', () => this.change('Book details', d => d.setMeta({ language: lang.value.trim() || 'en' })));
    const isbn = input('isbn', { ph: '978-…' }), err = el('div.field-err', { hidden: true }, t('This ISBN is not valid.'));
    const chk = () => { err.hidden = !isbn.value.trim() || isbnValid(isbn.value); };
    isbn.addEventListener('input', chk); chk();
    const subj = el('input.input', { name: 'subjects', placeholder: t('Crime, Berlin, 1920s') });
    subj.value = m.subjects.join(', ');
    subj.addEventListener('input', () => this.change('Book details', d => d.setMeta({ subjects: subj.value.split(/[,;]/).map(s => s.trim()).filter(Boolean) }), true));
    const n = doc.totalWords;
    return [
      sec('Cover', cover, el('div.row.wrap', el('button.btn.sm', { onclick: () => this.actions.cover() }, t('Design cover…')), el('button.btn.sm', { onclick: () => this.actions.pickCover() }, t('Use a picture…')))),
      sec('Title and people', prop('Title', input('title')), prop('Subtitle', input('subtitle')), prop('Author and others', people), el('button.btn.sm', { id: 'addPerson', onclick: () => { this.change('Book details', d => d.setMeta({ creators: [...d.meta.creators, { name: '', role: d.meta.creators.length ? 'edt' : 'aut', fileAs: '' }] })); this.render(); this.root.querySelector('.bk-people .row:last-child input')?.focus(); } }, t('Add a person'))),
      sec('For shops and libraries', prop('Language', lang, el('datalist', { id: 'bookLangs' }, ...BOOK_LANGS.map(c => el('option', { value: c }, langName(c))))), prop('Description', input('description', { rows: 5 })), prop('Keywords', subj), prop('Publisher', input('publisher')),
        el('div.row', prop('Series', input('series')), prop('Volume', input('seriesIndex', { get: v => v.trim().replace(',', '.') }))), prop('Publication date', input('date', { type: /^\d{4}(-\d\d-\d\d)?$/.test(m.date) && m.date.length === 4 ? 'text' : 'date' })), prop('ISBN', isbn, err), prop('Rights', input('rights')),
        prop('Reading direction', selectEl([['', 'Automatic'], ['ltr', 'Left to right'], ['rtl', 'Right to left']], m.direction, v => this.change('Book details', d => d.setMeta({ direction: v }))))),
      sec('Statistics', el('dl.info.small', el('dt', t('Words')), el('dd', n.toLocaleString()), el('dt', t('Printed pages, about')), el('dd', Math.max(1, Math.round(n / 280)).toLocaleString()), el('dt', t('Reading time, about')), el('dd', n < 13800 ? t('{n} min', { n: Math.max(1, Math.round(n / 230)) }) : t('{n} h', { n: (n / 13800).toFixed(1) })), el('dt', t('Pictures')), el('dd', String(doc.images.length)))),
    ];
  }
}
