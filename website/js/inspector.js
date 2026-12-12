// inspector.js
// Right panel. With an element selected: its content and attributes, then
// visual CSS controls (layout, spacing, size, typography, background and
// border), written either to the element's style="" or to a class rule in the
// site stylesheet (inside a media query when previewing Tablet or Mobile).
// With nothing selected: the site theme tokens and the page's SEO settings.

import { state, on, select } from './store.js';
import { el, segmented, checkboxEl, toast } from './ui.js';
import { selectRaw, tr, withValue } from './widgets.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { describeEl } from './viewer.js';
import { rootVars, setRootVar, ruleDecls, setRuleProp, MEDIA, parseFragment, splitTop } from './ops.js';
import { FONT_STACKS, themeCss } from './blocks.js';

const VAR_LABELS = {
  '--color-primary': 'Primary', '--color-primary-contrast': 'Text on primary', '--color-text': 'Text', '--color-muted': 'Muted text',
  '--color-bg': 'Background', '--color-surface': 'Surface', '--color-border': 'Border', '--color-card': 'Card',
  '--font-heading': 'Headings', '--font-body': 'Body text', '--radius': 'Corner radius', '--max-width': 'Content width',
};
const UNITLESS = new Set(['line-height', 'font-weight', 'opacity', 'z-index', 'flex-grow', 'flex-shrink', 'order', 'aspect-ratio']);

/** "#abc", "rgb(…)" or a name → "#rrggbb" for <input type=color>, or null. */
export function toHex(v) {
  if (!v) return null;
  v = String(v).trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(v)) return `#${v.slice(1).split('').map(c => c + c).join('')}`.toLowerCase();
  const m = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (m) return `#${[m[1], m[2], m[3]].map(x => (+x).toString(16).padStart(2, '0')).join('')}`;
  const c = document.createElement('canvas').getContext('2d');
  c.fillStyle = '#010203';
  c.fillStyle = v;
  const out = c.fillStyle;
  if (out === '#010203' && v !== '#010203') return null;
  if (out.startsWith('#')) return out;
  const m2 = out.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  return m2 ? `#${[m2[1], m2[2], m2[3]].map(x => (+x).toString(16).padStart(2, '0')).join('')}` : null;
}

const isColorVar = (name, value) => /color|colour|bg|background|text|border|surface|accent|primary/i.test(name) && !!toHex(value) && !/font|radius|width/.test(name);

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    this.target = 'inline';
    this.open = new Set(['content', 'layout', 'spacing', 'type', 'fill', 'colors', 'fonts', 'page']);
    on('selection', () => this.render());
    on('viewport', () => this.render());
    on('pageload', () => this.render());
    on('editing', () => this.render());
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => { if (!this.busy) this.renderSoon(); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  renderSoon() {
    // do not rebuild the panel under the user's fingers while they type in it
    if (this.root.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) { this.stale = true; return; }
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.render());
  }

  render() {
    this.stale = false;
    const d = this.doc;
    if (!d) { this.root.replaceChildren(); return; }
    const n = state.selection;
    if (n && n.isConnected && this.viewer.ready) this.renderElement(n);
    else this.renderSite();
  }

  /** Run a model change without rebuilding the panel. */
  quiet(fn) { this.busy = true; try { fn(); } finally { this.busy = false; } }

  section(id, title, ...children) {
    const isOpen = this.open.has(id);
    const head = el('button.insp-head', { type: 'button', 'aria-expanded': String(isOpen), onclick: () => { if (this.open.has(id)) this.open.delete(id); else this.open.add(id); this.render(); } },
      el('span', { html: icon(isOpen ? 'chevronDown' : 'chevronRight', 12) }), el('h3', t(title)));
    return el(`div.insp-sec.fold${isOpen ? '' : '.closed'}`, { dataset: { sec: id } }, head, isOpen ? children : null);
  }

  // ─── Nothing selected: theme and page ─────────────────────────────────────────

  renderSite() {
    const d = this.doc;
    const vars = rootVars(d.css);
    const setVar = (name, value) => this.quiet(() => d.change('Change theme', () => { d.css = setRootVar(d.css, name, value); }, { merge: `var${name}` }));
    const colorRows = vars.filter(v => isColorVar(v.name, v.value)).map(v => this.colorField(t(VAR_LABELS[v.name] || v.name), v.value, val => setVar(v.name, val), { name: v.name }));
    const fontRows = vars.filter(v => /^--font/.test(v.name)).map(v => {
      const opts = tr(FONT_STACKS);
      if (!opts.some(o => o[0] === v.value)) opts.unshift([v.value, v.value.split(',')[0].replace(/["']/g, '')]);
      const s = selectRaw(opts, v.value, val => setVar(v.name, val));
      [...s.options].forEach((o, i) => { o.style.fontFamily = opts[i][0]; });
      return this.prop(t(VAR_LABELS[v.name] || v.name), s);
    });
    const otherRows = vars.filter(v => !isColorVar(v.name, v.value) && !/^--font/.test(v.name)).map(v => this.prop(t(VAR_LABELS[v.name] || v.name), this.text(v.value, val => setVar(v.name, val), { mono: true })));
    const page = d.page;
    const setPage = (label, fn, key) => this.quiet(() => d.change(label, fn, { merge: key }));
    const counter = (input, lo, hi) => {
      const c = el('span.counter');
      const upd = () => { const n = input.value.trim().length; c.textContent = `${n}`; c.className = `counter ${n === 0 ? '' : n < lo || n > hi ? 'warn' : 'ok'}`; };
      input.addEventListener('input', upd); upd();
      return c;
    };
    const title = this.text(page.title, v => setPage('Change page title', () => { d.page.title = v; }, 'title'));
    const desc = withValue(el('textarea.input', { rows: 3 }), page.meta.description || '');
    desc.addEventListener('input', () => setPage('Change description', () => { d.page.meta.description = desc.value; }, 'desc'));
    const body = parseFragment(page.bodyHtml);
    const stats = [
      [t('Sections'), String(this.viewer.ready ? this.viewer.container().children.length : body.children.length)],
      [t('Words'), String(body.textContent.trim().split(/\s+/).filter(Boolean).length)],
      [t('Images'), String(body.querySelectorAll('img').length)],
      [t('Pages'), String(d.pages.length)],
    ];
    this.root.replaceChildren(...[
      el('div.insp-title', el('span', { html: icon('palette', 18) }), el('span', t(d.kind === 'email' ? 'E-mail theme' : 'Site theme'))),
      el('p.insp-help', t('Select an element on the page to style it. These settings change the whole site.')),
      vars.length ? null : el('div.insp-sec', el('p.insp-note', t('This page has no theme colours yet. Add a set of CSS variables to change colours and fonts in one place.')),
        el('button.btn', { onclick: () => d.change('Add theme', () => { d.css = `${themeCss()}\n\n${d.css}`; }) }, t('Add theme colours'))),
      colorRows.length ? this.section('colors', 'Colours', ...colorRows) : null,
      fontRows.length ? this.section('fonts', 'Fonts', ...fontRows) : null,
      otherRows.length ? this.section('tokens', 'Sizes', ...otherRows) : null,
      this.section('page', d.kind === 'email' ? 'E-mail' : 'Page',
        this.prop(t('File name'), this.text(page.filename, v => this.actions.renamePageTo(page.id, v), { commitOnChange: true, mono: true })),
        this.prop(el('span.row.spread', el('span', t(d.kind === 'email' ? 'Subject' : 'Title')), counter(title, 30, 60)), title),
        d.kind === 'email' ? null : this.prop(el('span.row.spread', el('span', t('Description')), counter(desc, 120, 160)), desc),
        this.prop(t('Language'), this.text(d.lang, v => setPage('Change language', () => { d.lang = v.trim() || 'en'; }, 'lang'), { mono: true, placeholder: 'en' })),
        d.kind === 'email' ? null : el('button.btn.block', { onclick: () => this.actions.run('seo') }, el('span', { html: icon('seo', 15) }), el('span', t('SEO & social preview…')))),
      this.section('stats', 'Overview', el('dl.info.small', ...stats.flatMap(([k, v]) => [el('dt', k), el('dd', v)]))),
    ].filter(Boolean));
  }

  // ─── Element selected ───────────────────────────────────────────────────────

  renderElement(n) {
    const d = this.doc;
    const v = this.viewer;
    const isBody = n === v.body;
    const classes = isBody ? [] : [...n.classList];
    if (this.target !== 'inline' && !classes.includes(this.target.slice(1))) this.target = 'inline';
    const media = this.target !== 'inline' && d.viewport !== 'desktop' ? MEDIA[d.viewport] : null;
    const cs = v.win.getComputedStyle(n);
    const ruleVals = this.target === 'inline' ? null : ruleDecls(d.css, this.target, media);
    const get = prop => (this.target === 'inline' ? n.style.getPropertyValue(prop) + (n.style.getPropertyPriority(prop) ? ' !important' : '') : ruleVals[prop] || '');
    const set = (prop, value, label = 'Change style') => {
      value = String(value ?? '').trim();
      if (value && !UNITLESS.has(prop) && /^-?\d*\.?\d+$/.test(value) && value !== '0') value += 'px';
      this.quiet(() => {
        if (this.target === 'inline') {
          v.commit(label, () => {
            const imp = /!important$/.test(value);
            if (value) n.style.setProperty(prop, value.replace(/\s*!important$/, ''), imp ? 'important' : '');
            else n.style.removeProperty(prop);
            if (!n.getAttribute('style')?.trim()) n.removeAttribute('style');
          }, { merge: `style:${prop}` });
        } else d.change(label, () => { d.css = setRuleProp(d.css, this.target, prop, value, media); }, { merge: `rule:${this.target}:${prop}:${media}` });
      });
      v.updateOverlay();
      this.refreshComputed(n);
    };
    this.get = get; this.set = set; this.cs = cs; this.el = n;
    const input = (prop, opts = {}) => this.text(get(prop), val => set(prop, val), { placeholder: shortVal(cs.getPropertyValue(prop)), prop, ...opts });

    // header
    const head = el('div.insp-title',
      el('span', { html: icon(isBody ? 'page' : 'container', 18) }),
      el('span.insp-el', isBody ? 'body' : describeEl(n)),
      el('div.grow'),
      isBody ? null : el('button.icon-btn.sm', { 'data-tip': 'Select parent', html: icon('parent', 15), onclick: () => this.actions.selectParent() }),
      isBody ? null : el('button.icon-btn.sm', { 'data-tip': 'Delete', html: icon('trash', 15), onclick: () => this.actions.deleteSelection() }),
      el('button.icon-btn.sm', { 'data-tip': 'Deselect', 'aria-label': t('Deselect'), html: icon('close', 15), onclick: () => select(null) }));

    // where the styles go
    const targetOpts = [['inline', t('This element')], ...classes.map(c => [`.${c}`, `.${c}`])];
    const targetRow = classes.length ? el('div.insp-target',
      el('span.prop-label', t('Apply styles to')),
      selectRaw(targetOpts, this.target, val => { this.target = val; this.render(); }),
      el('p.insp-note', this.target === 'inline'
        ? t('Only this element changes, at every screen size.')
        : media ? t('Every element with this class changes, on {size} screens and smaller.', { size: t(d.viewport === 'tablet' ? 'tablet' : 'phone') }) : t('Every element with this class changes, on all pages.'))) : null;
    if (!classes.length && !isBody && d.viewport !== 'desktop') {
      // inline styles cannot target one screen size
    }

    this.root.replaceChildren(head, el('div.insp-scroll', targetRow,
      this.contentSection(n),
      this.layoutSection(n, cs, get, set, input),
      this.spacingSection(n, cs, get, set),
      this.sizeSection(input),
      this.typeSection(n, cs, get, set, input),
      this.fillSection(n, cs, get, set, input),
      isBody ? null : el('div.insp-sec', el('div.row.wrap',
        el('button.btn.sm', { onclick: () => this.actions.duplicate() }, el('span', { html: icon('duplicate', 14) }), el('span', t('Duplicate'))),
        n.hasAttribute('style') ? el('button.btn.sm', { onclick: () => v.commit('Clear styles', () => n.removeAttribute('style')) }, el('span', { html: icon('clearFormat', 14) }), el('span', t('Clear inline styles'))) : null,
        el('button.btn.sm', { onclick: () => this.actions.copyHtml() }, el('span', { html: icon('code', 14) }), el('span', t('Copy HTML')))))));
  }

  refreshComputed(n) {
    // update placeholders that show the computed value
    const cs = this.viewer.win.getComputedStyle(n);
    for (const inp of this.root.querySelectorAll('input[data-prop]')) inp.placeholder = shortVal(cs.getPropertyValue(inp.dataset.prop));
  }

  contentSection(n) {
    const v = this.viewer, d = this.doc;
    const tag = n.localName;
    const rows = [];
    const attr = (name, label, opts = {}) => this.prop(t(label), this.text(n.getAttribute(name) ?? '', val => this.quiet(() => v.commit(`Change ${name}`, () => { if (val === '' && !opts.keepEmpty) n.removeAttribute(name); else n.setAttribute(name, val); }, { merge: `attr:${name}` })), { mono: opts.mono, placeholder: opts.placeholder, commitOnChange: opts.commitOnChange }));
    // simple text, editable here too (handy on phones)
    const onlyText = n !== v.body && n.childNodes.length && [...n.childNodes].every(c => c.nodeType === 3) && !['style', 'script', 'textarea'].includes(tag);
    if (onlyText) {
      const ta = withValue(el('textarea.input', { rows: Math.min(5, Math.max(1, Math.ceil(n.textContent.length / 32))) }), n.textContent.trim());
      ta.addEventListener('input', () => this.quiet(() => v.commit('Edit text', () => { n.textContent = ta.value; }, { merge: 'text' })));
      rows.push(this.prop(t('Text'), ta));
    } else if (v.canEditText(n)) rows.push(el('p.insp-note', t('Double-click the text on the page to edit it.')));
    if (tag === 'a') {
      const href = n.getAttribute('href') || '';
      const targets = [['', t('Choose…')], ...d.pages.map(p => [p.filename, `${t('Page')}: ${p.filename}`]), ...[...v.body.querySelectorAll('[id]')].map(x => [`#${x.id}`, `${t('Section')}: #${x.id}`])];
      const pick = selectRaw(targets, targets.some(o => o[0] === href) ? href : '', val => { if (val) this.quiet(() => v.commit('Change link', () => n.setAttribute('href', val))); this.render(); });
      rows.push(attr('href', 'Link', { mono: true, placeholder: 'https://', commitOnChange: true }), pick);
      rows.push(checkboxEl('Open in a new tab', n.getAttribute('target') === '_blank', on_ => v.commit('Change link', () => { if (on_) { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener'); } else { n.removeAttribute('target'); if (n.getAttribute('rel') === 'noopener') n.removeAttribute('rel'); } })));
    }
    if (tag === 'img') {
      const src = n.getAttribute('data-ws-src') || n.getAttribute('src') || '';
      const cur = d.assets.find(a => d.assetUrl(a) === src);
      const opts = [['', t('Other address')], ...d.assets.filter(a => a.mime.startsWith('image/')).map(a => [a.filename, a.filename])];
      rows.push(this.prop(t('Image'), el('div.row', selectRaw(opts, cur?.filename || '', val => { const a = d.assetByName(val); if (a) this.quiet(() => v.commit('Change image', () => n.setAttribute('src', d.assetUrl(a)))); this.render(); }),
        el('button.btn.sm', { onclick: () => this.actions.replaceImage(n) }, t('Upload…')))));
      if (!cur) rows.push(this.prop(t('Address'), this.text(src.startsWith('blob:') ? '' : src, val => this.quiet(() => v.commit('Change image', () => n.setAttribute('src', val))), { mono: true, commitOnChange: true })));
      const alt = attr('alt', 'Alternative text', { keepEmpty: true, placeholder: t('Describe the image') });
      rows.push(alt);
      if (!n.hasAttribute('alt')) rows.push(el('p.insp-note.warn', t('Add alternative text for screen readers and search engines.')));
      rows.push(el('div.row', attr('width', 'Width', { mono: true }), attr('height', 'Height', { mono: true })));
    }
    if (['input', 'textarea', 'select'].includes(tag)) {
      rows.push(attr('name', 'Name', { mono: true }), attr('placeholder', 'Placeholder'));
      rows.push(checkboxEl('Required', n.hasAttribute('required'), on_ => v.commit('Change field', () => n.toggleAttribute('required', on_))));
    }
    if (tag === 'form') rows.push(attr('action', 'Send to (action)', { mono: true, placeholder: 'mailto:you@example.com' }));
    if (tag === 'details') rows.push(checkboxEl('Open', n.open, on_ => v.commit('Change open', () => n.toggleAttribute('open', on_))));
    if (['video', 'audio', 'iframe', 'source'].includes(tag)) rows.push(attr('src', 'Address', { mono: true, commitOnChange: true }));
    if (n !== v.body) {
      rows.push(el('div.row', attr('id', 'ID', { mono: true, commitOnChange: true }), attr('class', 'Classes', { mono: true, commitOnChange: true })));
      if (/^h[1-6]$/.test(tag) || tag === 'p') {
        const levels = tr([['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['h4', 'Heading 4'], ['p', 'Paragraph']]);
        rows.push(this.prop(t('Type'), selectRaw(levels, tag, val => this.actions.changeTag(n, val))));
      }
    }
    return this.section('content', n === v.body ? 'Page body' : 'Content', ...rows);
  }

  layoutSection(n, cs, get, set, input) {
    const display = get('display') || '';
    const comp = cs.display;
    const rows = [this.prop(t('Display'), selectRaw([['', `${t('Default')} (${comp})`], ...tr([['block', 'Block'], ['flex', 'Flex'], ['grid', 'Grid'], ['inline-block', 'Inline block'], ['inline', 'Inline'], ['none', 'Hidden']])], display, val => { set('display', val); this.render(); }))];
    const eff = display || comp;
    if (eff.includes('flex')) {
      rows.push(this.prop(t('Direction'), segmented([['row', 'Row', 'arrowRight'], ['column', 'Column', 'arrowDown']], (get('flex-direction') || cs.flexDirection).startsWith('column') ? 'column' : 'row', val => set('flex-direction', val))));
      rows.push(el('div.row',
        this.prop(t('Justify'), selectRaw(tr([['', '—'], ['flex-start', 'Start'], ['center', 'Centre'], ['flex-end', 'End'], ['space-between', 'Space between'], ['space-around', 'Space around']]), get('justify-content'), val => set('justify-content', val))),
        this.prop(t('Align'), selectRaw(tr([['', '—'], ['stretch', 'Stretch'], ['flex-start', 'Start'], ['center', 'Centre'], ['flex-end', 'End'], ['baseline', 'Baseline']]), get('align-items'), val => set('align-items', val)))));
      rows.push(el('div.row', this.prop(t('Gap'), input('gap')), this.prop(t('Wrap'), selectRaw(tr([['', '—'], ['wrap', 'Wrap'], ['nowrap', 'No wrap']]), get('flex-wrap'), val => set('flex-wrap', val)))));
    }
    if (eff.includes('grid')) {
      const cols = get('grid-template-columns');
      const m = cols.match(/^repeat\((\d+),\s*1fr\)$/);
      rows.push(this.prop(t('Columns'), segmented([['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']], m ? m[1] : cols === '1fr' ? '1' : '', val => { set('grid-template-columns', val === '1' ? '1fr' : `repeat(${val}, 1fr)`); this.render(); })));
      rows.push(el('div.row', this.prop(t('Gap'), input('gap')), this.prop(t('Align'), selectRaw(tr([['', '—'], ['start', 'Start'], ['center', 'Centre'], ['end', 'End'], ['stretch', 'Stretch']]), get('align-items'), val => set('align-items', val)))));
    }
    return this.section('layout', 'Layout', ...rows);
  }

  spacingSection(n, cs, get, set) {
    const box = (kind, cls) => {
      const sides = ['top', 'right', 'bottom', 'left'];
      return sides.map(s => {
        const prop = `${kind}-${s}`;
        const inp = el(`input.input.box-in.${cls}-${s}`, { value: get(prop), placeholder: shortVal(cs.getPropertyValue(prop)), 'aria-label': `${t(kind === 'margin' ? 'Margin' : 'Padding')} ${t(s)}`, dataset: { prop } });
        inp.addEventListener('change', () => set(prop, inp.value));
        inp.addEventListener('keydown', e => stepKey(e, inp, () => set(prop, inp.value)));
        return inp;
      });
    };
    const model = el('div.box-model',
      el('span.box-tag.m', t('Margin')), ...box('margin', 'bm'),
      el('div.box-pad', el('span.box-tag.p', t('Padding')), ...box('padding', 'bp'), el('div.box-core', `${Math.round(this.el.offsetWidth || 0)} × ${Math.round(this.el.offsetHeight || 0)}`)));
    const presets = el('div.row.wrap.presets', ...[['0', 'None'], ['0.5rem', 'S'], ['1rem', 'M'], ['2rem', 'L'], ['4rem', 'XL']].map(([val, label]) =>
      el('button.chip', { type: 'button', 'data-tip': 'Padding on all sides', onclick: () => { this.quiet(() => {}); set('padding', val); this.render(); } }, t(label))));
    return this.section('spacing', 'Spacing', model, el('div.row.spread', el('span.prop-label', t('Padding')), presets));
  }

  sizeSection(input) {
    return this.section('size', 'Size',
      el('div.row', this.prop(t('Width'), input('width')), this.prop(t('Max width'), input('max-width'))),
      el('div.row', this.prop(t('Height'), input('height')), this.prop(t('Min height'), input('min-height'))));
  }

  typeSection(n, cs, get, set, input) {
    const fonts = [['', t('Default')], ['var(--font-heading)', t('Theme: headings')], ['var(--font-body)', t('Theme: body text')], ...tr(FONT_STACKS)];
    const cur = get('font-family');
    if (cur && !fonts.some(f => f[0] === cur)) fonts.push([cur, cur.split(',')[0].replace(/["']/g, '')]);
    const fam = selectRaw(fonts, cur, val => set('font-family', val));
    const weight = selectRaw([['', `${t('Default')} (${cs.fontWeight})`], ...tr([['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold'], ['900', 'Black']])], get('font-weight'), val => set('font-weight', val));
    const align = segmented([['left', 'Left', 'alignLeft'], ['center', 'Centre', 'alignCenter'], ['right', 'Right', 'alignRight']], get('text-align') || (['start', 'left'].includes(cs.textAlign) ? 'left' : cs.textAlign), val => set('text-align', val));
    return this.section('type', 'Typography',
      this.prop(t('Font'), fam),
      el('div.row', this.prop(t('Size'), input('font-size')), this.prop(t('Weight'), weight)),
      el('div.row', this.prop(t('Line height'), input('line-height')), this.prop(t('Letter spacing'), input('letter-spacing'))),
      this.colorField(t('Text colour'), get('color') || cs.color, val => set('color', val), { set: !!get('color'), clear: () => { set('color', ''); this.render(); } }),
      el('div.row', this.prop(t('Align'), align), this.prop(t('Case'), selectRaw(tr([['', '—'], ['uppercase', 'UPPERCASE'], ['lowercase', 'lowercase'], ['capitalize', 'Capitalize'], ['none', 'None']]), get('text-transform'), val => set('text-transform', val)))));
  }

  fillSection(n, cs, get, set, input) {
    const d = this.doc;
    const bgImg = get('background-image');
    const imgs = d.assets.filter(a => a.mime.startsWith('image/'));
    const curImg = imgs.find(a => bgImg.includes(`assets/${a.filename}`) || bgImg.includes(d.assetUrl(a)));
    const shadows = tr([['', '—'], ['none', 'None'], ['0 1px 3px rgba(0,0,0,.12)', 'Small'], ['0 8px 24px rgba(0,0,0,.12)', 'Medium'], ['0 24px 60px -12px rgba(0,0,0,.25)', 'Large']]);
    const op = get('opacity') || cs.opacity;
    const opIn = el('input.slider', { type: 'range', min: 0, max: 1, step: 0.05, value: op });
    const opOut = el('span.slider-val', `${Math.round(op * 100)} %`);
    opIn.addEventListener('input', () => { opOut.textContent = `${Math.round(opIn.value * 100)} %`; set('opacity', opIn.value === '1' ? '' : opIn.value); });
    return this.section('fill', 'Background & border',
      this.colorField(t('Background'), get('background-color') || cs.backgroundColor, val => set('background-color', val), { set: !!get('background-color'), clear: () => { set('background-color', ''); this.render(); }, transparent: cs.backgroundColor === 'rgba(0, 0, 0, 0)' && !get('background-color') }),
      imgs.length ? this.prop(t('Background image'), selectRaw([['', '—'], ...imgs.map(a => [a.filename, a.filename])], curImg?.filename || '', val => {
        if (!val) { set('background-image', ''); set('background-size', ''); this.render(); return; }
        // the preview shows the image through its blob: URL; the saved page gets assets/… again
        set('background-image', this.target === 'inline' ? `url("${d.assetUrl(d.assetByName(val))}")` : `url("assets/${val}")`);
        if (!get('background-size')) set('background-size', 'cover');
        if (!get('background-position')) set('background-position', 'center');
        this.render();
      })) : null,
      el('div.row', this.prop(t('Border'), input('border-width', { placeholder: shortVal(cs.borderTopWidth) })), this.prop(t('Style'), selectRaw(tr([['', '—'], ['none', 'None'], ['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']]), get('border-style'), val => set('border-style', val)))),
      this.colorField(t('Border colour'), get('border-color') || cs.borderTopColor, val => set('border-color', val), { set: !!get('border-color'), clear: () => { set('border-color', ''); this.render(); } }),
      el('div.row', this.prop(t('Corner radius'), input('border-radius')), this.prop(t('Shadow'), selectRaw(shadows, shadows.some(s => s[0] === get('box-shadow')) ? get('box-shadow') : '', val => set('box-shadow', val)))),
      this.prop(t('Opacity'), el('div.slider-row', opIn, opOut)));
  }

  // ─── Small builders ─────────────────────────────────────────────────────────

  prop(label, control) {
    return el('label.prop', typeof label === 'string' ? el('span.prop-label', label) : label, control);
  }

  /** Text input that writes on input (merged into one undo step) or on change. */
  text(value, onCommit, { placeholder = '', mono = false, prop = null, commitOnChange = false } = {}) {
    const inp = el(`input.input${mono ? '.mono' : ''}`, { value: value ?? '', placeholder, spellcheck: false, dataset: prop ? { prop } : {} });
    if (commitOnChange) inp.addEventListener('change', () => onCommit(inp.value));
    else if (prop) {
      inp.addEventListener('change', () => onCommit(inp.value));
      inp.addEventListener('keydown', e => stepKey(e, inp, () => onCommit(inp.value)));
    } else inp.addEventListener('input', () => onCommit(inp.value));
    inp.addEventListener('blur', () => { if (this.stale) this.renderSoon(); });
    return inp;
  }

  colorField(label, value, onChange, { set = true, clear = null, transparent = false, name = null } = {}) {
    const hex = toHex(value) || '#000000';
    const well = el('input.color-well', { type: 'color', value: hex, 'aria-label': label });
    const txt = el('input.input.mono', { value: set ? (value || '') : '', placeholder: transparent ? t('none') : shortVal(value), spellcheck: false });
    well.addEventListener('input', () => { txt.value = well.value; onChange(well.value); });
    txt.addEventListener('change', () => { const h = toHex(txt.value); if (h) well.value = h; onChange(txt.value); });
    const sw = el('span.color-chip', { style: { '--c': transparent ? 'transparent' : (set ? value : value) } }, well);
    if (transparent) sw.classList.add('none');
    return el('div.prop', el('span.prop-label', label), el('div.color-row', sw, txt, clear && set ? el('button.icon-btn.xs', { type: 'button', 'data-tip': 'Remove', 'aria-label': t('Remove'), html: icon('close', 13), onclick: clear }) : null), name ? el('span.field-hint.mono', name) : null);
  }
}

function shortVal(v) {
  v = String(v || '').trim();
  if (v.length > 26) v = `${v.slice(0, 24)}…`;
  return v.replace(/(\d+\.\d{2})\d+/g, '$1');
}

/** Arrow keys step a number with a unit (Shift: ×10). */
function stepKey(e, inp, commit) {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  const v = inp.value || inp.placeholder;
  const m = String(v).match(/^(-?\d*\.?\d+)([a-z%]*)$/i);
  if (!m) return;
  e.preventDefault();
  const step = (e.shiftKey ? 10 : 1) * (m[2] === 'rem' || m[2] === 'em' ? 0.1 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
  const num = Math.round((parseFloat(m[1]) + step) * 100) / 100;
  inp.value = `${num}${m[2] || (num ? 'px' : '')}`;
  commit();
}

void splitTop; void toast;
