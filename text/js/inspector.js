// inspector.js
// Right-hand panel with one-click tools. Everything applies to the selection
// when there is one (whole lines for line tools), otherwise to the whole
// document, and each click is a single undo step.
//  - Text & line transforms: case, sort, deduplicate, blank lines, trim,
//    prefix/suffix, join, reverse, number.
//  - Format / encode: validate, pretty-print and minify (JSON, XML, CSS),
//    YAML ↔ JSON, Base64, URL and HTML entities.

import { state, emit, on, saveToolOpts } from './store.js';
import { el, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';

/** A parse error as a translated sentence. */
export function errorText(err) {
  if (!err) return '';
  if (err.raw) return err.message;
  const params = err.params ? Object.fromEntries(Object.entries(err.params).map(([k, v]) => [k, v === ops.END ? t('the end of the text') : v])) : undefined;
  return t(err.message, params);
}

export class Inspector {
  constructor(root, actions) {
    this.root = root; this.actions = actions;
    this.doc = null;
    on('caret', () => this.updateScope());
    on('mode', () => this.render());
    let timer = 0;
    this.later = () => { clearTimeout(timer); timer = setTimeout(() => { this.updateScope(); this.renderValidation(); }, 300); };
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    if (!doc) { this.root.replaceChildren(); return; }
    this.onChange = e => { if (e.detail?.label === 'Change language') this.render(); else this.later(); };
    doc.addEventListener('change', this.onChange);
    this.render();
  }

  scope() {
    const ed = this.actions.activeEditor();
    if (!ed?.doc) return { sel: false };
    const { start, end } = ed.getSelection();
    if (end <= start) return { sel: false };
    const part = ed.text.slice(start, end);
    return { sel: true, chars: [...part].length, lines: part.split('\n').length };
  }

  updateScope() {
    if (!this.scopeEl) return;
    const s = this.scope();
    this.scopeEl.classList.toggle('sel', s.sel);
    this.scopeEl.replaceChildren(el('span', { html: icon(s.sel ? 'select' : 'fileText', 14) }),
      el('span', s.sel ? (s.lines > 1 ? t('Applies to the selection ({n} lines)', { n: s.lines.toLocaleString() }) : t('Applies to the selection ({n} characters)', { n: s.chars.toLocaleString() })) : t('Applies to the whole document')));
  }

  btn(ic, label, fn, { cls = '', tip = null, raw = false } = {}) {
    return el(`button.tbtn${cls ? `.${cls}` : ''}`, { type: 'button', 'data-tip': tip || (raw ? null : label), onclick: () => { try { fn(); } catch (err) { toast(err.message, { kind: 'error', timeout: 6000 }); } } },
      el('span', { html: icon(ic, 15) }), el('span', raw ? label : t(label)));
  }

  render() {
    const doc = this.doc;
    if (!doc) return;
    const a = this.actions;
    const lang = doc.language;
    const T = (label, fn) => () => a.transformText(label, fn);
    const L = (label, fn) => () => a.transformLines(label, fn);
    this.scopeEl = el('div.insp-scope');
    const pfx = state.opts.prefix;
    const prefixIn = el('input.input', { type: 'text', value: pfx.prefix, placeholder: t('Prefix'), 'aria-label': t('Prefix'), spellcheck: false });
    const suffixIn = el('input.input', { type: 'text', value: pfx.suffix, placeholder: t('Suffix'), 'aria-label': t('Suffix'), spellcheck: false });
    for (const inp of [prefixIn, suffixIn]) inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') applyPrefix(); });
    const applyPrefix = () => {
      pfx.prefix = prefixIn.value; pfx.suffix = suffixIn.value; saveToolOpts();
      if (!pfx.prefix && !pfx.suffix) { toast(t('Type a prefix or a suffix first.')); prefixIn.focus(); return; }
      a.transformLines('Add prefix / suffix', lines => ops.prefixSuffix(lines, pfx.prefix, pfx.suffix));
    };
    const fmtLang = ['json', 'xml', 'css', 'yaml', 'html', 'markdown'].includes(lang) ? lang : null;
    this.validEl = el('div');
    const formatButtons = [];
    if (lang === 'json') formatButtons.push(this.btn('pretty', 'Pretty-print JSON', () => a.format('pretty')), this.btn('minify', 'Minify JSON', () => a.format('minify')), this.btn('grid', 'JSON → CSV', () => a.table('csv')), this.btn('sort', 'Sort keys', () => a.format('sortKeys')), this.btn('swap', 'JSON → YAML', () => a.convert('json2yaml')));
    else if (lang === 'xml' || lang === 'html' && false) formatButtons.push(this.btn('pretty', 'Pretty-print XML', () => a.format('pretty')), this.btn('minify', 'Minify XML', () => a.format('minify')));
    else if (lang === 'css') formatButtons.push(this.btn('pretty', 'Pretty-print CSS', () => a.format('pretty')), this.btn('minify', 'Minify CSS', () => a.format('minify')));
    else if (lang === 'yaml') formatButtons.push(this.btn('swap', 'YAML → JSON', () => a.convert('yaml2json')), this.btn('pretty', 'Normalize YAML', () => a.format('pretty')));
    else formatButtons.push(this.btn('braces', 'Format JSON / XML…', () => a.run('format'), { cls: 'wide' }));
    this.root.replaceChildren(...[
      el('div.insp-title', el('span', { html: icon('wand', 18) }), el('span', t('Tools'))),
      this.scopeEl,
      lang !== 'markdown' ? null : el('div.insp-sec', el('h3', t('Markdown')),
        el('div.tgrid', ...[['bold', 'Bold', 'bold'], ['italic', 'Italic', 'italic'], ['typography', 'Heading 1', 'h1'], ['typography', 'Heading 2', 'h2'], ['typography', 'Heading 3', 'h3'], ['strike', 'Strikethrough', 'strike'],
          ['lines', 'Bulleted list', 'list'], ['numbers', 'Numbered list', 'numbered'], ['check', 'Task list', 'tasks'], ['comment', 'Quote', 'quote'],
          ['link', 'Link', 'link'], ['code', 'Code', 'code'], ['grid', 'Table', 'table'], ['line', 'Divider', 'rule']].map(([ic, label, kind]) => this.btn(ic, label, () => a.markdown(kind))))),
      lang !== 'csv' ? null : el('div.insp-sec', el('h3', t('Table')),
        el('div.tgrid', this.btn('braces', 'CSV → JSON', () => a.table('json')), this.btn('markdown', 'CSV → Markdown', () => a.table('markdown'))),
        el('div.prop', el('span.prop-label', t('Change separator')),
          el('div.tgrid', ...[[',', 'Comma'], [';', 'Semicolon'], ['\t', 'Tab']].map(([sep, label]) => el(`button.btn.sm${doc.csvDelim === sep ? '.primary' : ''}`, { type: 'button', onclick: () => a.separator(sep) }, t(label)))))),
      el('div.insp-sec', el('h3', t('Case')),
        el('div.tgrid',
          this.btn('caseIcon', 'UPPERCASE', T('UPPERCASE', ops.CASES.upper), { cls: 'case', raw: true }),
          this.btn('caseIcon', 'lowercase', T('lowercase', ops.CASES.lower), { cls: 'case', raw: true }),
          this.btn('caseIcon', 'Title Case', T('Title Case', ops.CASES.title), { tip: 'Capitalize each word' }),
          this.btn('caseIcon', 'Sentence case', T('Sentence case', ops.CASES.sentence)),
          this.btn('code', 'camelCase', T('camelCase', ops.CASES.camel), { cls: 'case', raw: true }),
          this.btn('code', 'snake_case', T('snake_case', ops.CASES.snake), { cls: 'case', raw: true }),
          this.btn('code', 'kebab-case', T('kebab-case', ops.CASES.kebab), { cls: 'case', raw: true }),
          this.btn('code', 'PascalCase', T('PascalCase', ops.CASES.pascal), { cls: 'case', raw: true }))),
      el('div.insp-sec', el('h3', t('Lines')),
        el('div.tgrid',
          this.btn('sort', 'Sort A–Z', L('Sort A–Z', l => ops.sortLines(l, { order: 'az' }))),
          this.btn('sortDesc', 'Sort Z–A', L('Sort Z–A', l => ops.sortLines(l, { order: 'za' }))),
          this.btn('numbers', 'Sort numerically', L('Sort numerically', l => ops.sortLines(l, { order: 'num' }))),
          this.btn('swap', 'Reverse order', L('Reverse lines', ops.LINE_OPS.reverse)),
          this.btn('dedupe', 'Remove duplicates', L('Remove duplicates', l => ops.dedupeLines(l, { keepBlank: true }))),
          this.btn('filter', 'Remove blank lines', L('Remove blank lines', ops.LINE_OPS.removeBlank)),
          this.btn('trimIcon', 'Trim whitespace', L('Trim whitespace', ops.LINE_OPS.trim)),
          this.btn('trimIcon', 'Trim line ends', L('Trim line ends', ops.LINE_OPS.trimEnd)),
          this.btn('joinLines', 'Join lines', L('Join lines', ops.LINE_OPS.join)),
          this.btn('numbers', 'Number lines', L('Number lines', ops.LINE_OPS.number)),
          this.btn('sort', 'Sort & deduplicate…', () => a.run('sort'), { cls: 'wide' })),
        el('div.prop', el('span.prop-label', t('Prefix / suffix for every line')),
          el('div.ps-row', prefixIn, suffixIn),
          el('button.btn.sm', { onclick: applyPrefix }, t('Add to lines')))),
      el('div.insp-sec', el('h3', t('Format')),
        this.validEl,
        el('div.tgrid', ...formatButtons)),
      el('div.insp-sec', el('h3', t('Encode / decode')),
        el('div.tgrid',
          this.btn('lock', 'Base64 encode', T('Base64 encode', s => ops.base64Encode(s))),
          this.btn('unlock', 'Base64 decode', T('Base64 decode', s => ops.base64Decode(s.trim()))),
          this.btn('link', 'URL encode', T('URL encode', s => ops.urlEncode(s))),
          this.btn('link', 'URL decode', T('URL decode', s => ops.urlDecode(s))),
          this.btn('code', 'Escape HTML', T('Escape HTML', s => ops.htmlEncode(s))),
          this.btn('code', 'Unescape HTML', T('Unescape HTML', s => ops.htmlDecode(s))),
          this.btn('hash', 'Encode, decode & hash…', () => a.run('encode'), { cls: 'wide' }))),
    ].filter(Boolean));
    void fmtLang;
    this.updateScope();
    this.renderValidation();
  }

  async renderValidation() {
    const doc = this.doc;
    if (!doc || !this.validEl) return;
    const lang = doc.language;
    if (!['json', 'xml', 'yaml'].includes(lang) || !doc.text.trim()) { this.validEl.replaceChildren(); return; }
    const res = await this.actions.validate();
    if (res === undefined) { this.validEl.replaceChildren(); return; }
    if (res === null) {
      this.validEl.replaceChildren(el('div.valid.ok', el('span', { html: icon('check', 15) }), el('div', el('b', t('Valid {lang}', { lang: ops.LANG[lang].label })))));
      return;
    }
    this.validEl.replaceChildren(el('div.valid.bad', el('span', { html: icon('info', 15) }),
      el('div', el('b', t('Line {line}, column {col}', { line: res.line, col: res.column })), el('span', errorText(res)),
        el('button.link-btn', { onclick: () => this.actions.goToLine(res.line - 1, res.column - 1) }, t('Go to the error')))));
    emit('validation', res);
  }
}
