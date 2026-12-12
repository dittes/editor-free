// tools.js
// Dialogs for whole-document tasks. Each one previews what it will do before
// it changes anything, and every change is a single undo step:
// new file, formatter (JSON/XML/YAML/CSS), regex replace, sort & deduplicate,
// encoding & line endings, encode/decode/hash, export, go to line.

import { state, saveToolOpts } from './store.js';
import { el, dialog, toast, field, selectEl, segmented, checkboxEl, formatBytes, keyLabel } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { yaml as loadYaml } from './lib.js';
import { renderMarkdown } from './viewer.js';
import { errorText } from './inspector.js';

let app = null;
export function initTools(a) { app = a; }

export const stem = name => name.replace(/\.[^.]+$/, '');
export function withExt(name, ext) {
  if (!ext) return stem(name);
  return `${stem(name) || 'Untitled'}.${ext}`;
}

const debounce = (fn, ms = 120) => { let h = 0; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; };
const preLines = (text, n = 14) => { const ls = text.split('\n'); return ls.slice(0, n).join('\n') + (ls.length > n ? `\n… ${t('{n} more lines', { n: (ls.length - n).toLocaleString() })}` : ''); };
const sizeOf = text => new TextEncoder().encode(text).length;

// ─── New file ─────────────────────────────────────────────────────────────────

const POPULAR = ['plain', 'markdown', 'json', 'html', 'css', 'javascript', 'typescript', 'python', 'sql', 'xml', 'yaml', 'csv', 'shell'];

export async function newFileTool({ language = 'plain' } = {}) {
  let lang = language;
  const name = el('input.input', { type: 'text', value: withExt(t('Untitled'), ops.extFor(lang)), spellcheck: false });
  const grid = el('div.lang-grid', { role: 'radiogroup' });
  const order = [...POPULAR, ...ops.LANGUAGES.map(l => l.id).filter(id => !POPULAR.includes(id))];
  const cards = order.map(id => {
    const L = ops.LANG[id];
    const b = el('button.lang-card', { type: 'button', role: 'radio', 'aria-pressed': String(id === lang), dataset: { id } },
      el('span', { html: icon(id === 'plain' ? 'textFile' : id === 'markdown' ? 'markdown' : 'codeFile', 15) }), el('span', t(L.label)), el('span.lc-ext', ops.extFor(id) ? `.${ops.extFor(id)}` : ''));
    b.addEventListener('click', () => {
      lang = id;
      cards.forEach(c => c.setAttribute('aria-pressed', String(c.dataset.id === id)));
      name.value = withExt(stem(name.value) || t('Untitled'), ops.extFor(id));
    });
    b.addEventListener('dblclick', () => document.querySelector('.dialog .dlg-footer .primary')?.click());
    return b;
  });
  grid.append(...cards);
  const res = await dialog({
    title: 'New file', width: 620,
    body: el('div.stack', field('File name', name), el('div.field', el('span.field-label', t('Language')), grid)),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }],
  });
  if (!res) return null;
  return app.newDoc({ name: name.value.trim() || withExt(t('Untitled'), ops.extFor(lang)), language: lang });
}

// ─── Formatter ────────────────────────────────────────────────────────────────

export async function formatTool({ kind } = {}) {
  const doc = app.doc;
  if (!doc) return;
  const ed = app.viewer.activeEditor();
  const source = ed.text;
  const Y = await loadYaml();
  const langOf = () => (['json', 'xml', 'yaml', 'css'].includes(doc.language) ? doc.language : ops.sniffLanguage(source));
  let fmt = kind || langOf();
  if (!['json', 'xml', 'yaml', 'css'].includes(fmt)) fmt = 'json';
  const o = state.opts.format;
  let action = 'pretty';
  let sortKeys = false;
  const status = el('div');
  const preview = el('div.preview-box');
  const sizes = el('div.sum-line');
  let result = null, error = null;

  const run = () => {
    error = null; result = null;
    try {
      if (!source.trim()) throw new ops.FormatError('The text is empty', 1, 1);
      if (fmt === 'json') {
        if (action === 'convert') result = ops.jsonToYaml(Y, source);
        else result = ops.formatJson(source, { indent: o.indent, minify: action === 'minify', sortKeys }) + (action === 'minify' ? '' : '\n');
      } else if (fmt === 'xml') result = ops.formatXml(source, { indent: o.indent, minify: action === 'minify' });
      else if (fmt === 'css') result = ops.formatCss(source, { indent: o.indent, minify: action === 'minify' });
      else if (fmt === 'yaml') {
        if (action === 'convert') result = ops.yamlToJson(Y, source, o.indent);
        else if (action === 'minify') { const e2 = ops.validateYaml(Y, source); if (e2) throw e2; result = JSON.stringify(Y.load(source)) + '\n'; }
        else { const e2 = ops.validateYaml(Y, source); if (e2) throw e2; result = Y.dump(Y.load(source), { lineWidth: -1, noRefs: true, indent: o.indent === 'spaces:4' ? 4 : 2 }); }
      }
    } catch (err) { error = err; }
    if (error) {
      const isFmt = error instanceof ops.FormatError;
      status.replaceChildren(el('div.valid.bad', el('span', { html: icon('info', 15) }),
        el('div', isFmt ? el('b', t('Line {line}, column {col}', { line: error.line, col: error.column })) : null, el('span', isFmt ? errorText(error) : error.message),
          isFmt && source.trim() ? el('button.link-btn', { onclick: () => { document.querySelector('.dialog .dlg-x')?.click(); setTimeout(() => app.actions.goToLine(error.line - 1, error.column - 1), 60); } }, t('Go to the error')) : null)));
      preview.textContent = '';
      resultField.style.display = 'none';
      sizes.textContent = '';
    } else {
      status.replaceChildren(el('div.valid.ok', el('span', { html: icon('check', 15) }), el('div', el('b', t('Valid {lang}', { lang: ops.LANG[fmt].label })))));
      resultField.style.display = '';
      preview.textContent = preLines(result, 16);
      const a = sizeOf(source), b = sizeOf(result);
      sizes.replaceChildren(t('Size'), ': ', el('b', formatBytes(a)), ' → ', el('b', formatBytes(b)), b < a ? el('span.ok-text', ` (−${Math.round((1 - b / a) * 100)} %)`) : '');
    }
    applyBtn()?.toggleAttribute('disabled', !!error);
  };
  const applyBtn = () => document.querySelector('.dialog.fmt-dlg .dlg-footer .primary');
  const actionSeg = () => {
    const opts = [['pretty', 'Pretty-print'], ['minify', 'Minify']];
    if (fmt === 'json') opts.push(['convert', 'Convert to YAML']);
    if (fmt === 'yaml') opts[1] = ['minify', 'Minify (as JSON)'], opts.push(['convert', 'Convert to JSON']);
    if (!opts.some(x => x[0] === action)) action = 'pretty';
    return segmented(opts, action, v => { action = v; run(); });
  };
  const actionWrap = el('div', actionSeg());
  const sortBox = checkboxEl('Sort keys alphabetically', sortKeys, v => { sortKeys = v; run(); });
  const fmtSel = segmented([['json', 'JSON'], ['xml', 'XML'], ['yaml', 'YAML'], ['css', 'CSS']], fmt, v => { fmt = v; actionWrap.replaceChildren(actionSeg()); sortBox.style.display = fmt === 'json' ? '' : 'none'; run(); });
  const indentSeg = segmented([['spaces:2', '2 spaces'], ['spaces:4', '4 spaces'], ['tabs', 'Tabs']], o.indent, v => { o.indent = v; saveToolOpts(); run(); });
  sortBox.style.display = fmt === 'json' ? '' : 'none';
  const resultField = el('div.field', el('span.field-label', t('Result')), preview, sizes);
  const res = await dialog({
    title: 'Format & validate', width: 600, className: 'fmt-dlg',
    body: el('div.stack',
      el('div.row.wrap', fmtSel, el('div.grow'), actionWrap),
      status,
      el('div.row.wrap', el('span.field-label', t('Indentation')), indentSeg, sortBox),
      resultField),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }],
    onOpen: () => run(),
  });
  if (!res || error || result === null) return;
  const field = ed.field;
  const newLang = action === 'convert' ? (fmt === 'json' ? 'yaml' : 'json') : fmt === 'yaml' && action === 'minify' ? 'json' : fmt;
  const label = action === 'convert' ? (fmt === 'json' ? 'JSON → YAML' : 'YAML → JSON') : action === 'minify' ? 'Minify' : 'Format document';
  doc.change(label, d => {
    d[field] = result;
    if (field === 'text') {
      d.language = newLang;
      if (newLang !== fmt || d.untitled) d.name = withExt(d.name, ops.extFor(newLang));
    }
  }, { selection: { start: 0, end: 0 } });
  app.renderChrome();
  toast(t(label) + ' ✓', { kind: 'success', timeout: 1800 });
}

// ─── Regex find & replace ─────────────────────────────────────────────────────

export async function regexTool() {
  const doc = app.doc;
  if (!doc) return;
  const ed = app.viewer.activeEditor();
  const text = ed.text;
  const o = state.opts.find;
  const flags = { i: !o.caseSensitive, m: true, s: false, w: false };
  const pat = el('input.input.mono', { type: 'text', placeholder: '(\\w+)@(\\w+)\\.com', spellcheck: false, value: o.regexLast || '' });
  const rep = el('input.input.mono', { type: 'text', placeholder: '$2: $1', spellcheck: false, value: o.replaceLast || '' });
  const summary = el('div.sum-line');
  const groups = el('div.rx-groups');
  const list = el('div.rx-list');
  const err = el('div.err-text');
  let matches = [], re = null;
  const update = debounce(() => {
    err.textContent = ''; pat.classList.remove('bad');
    re = null; matches = [];
    if (pat.value) {
      try { re = ops.buildRegex(pat.value, { regex: true, caseSensitive: !flags.i, wholeWord: flags.w, multiline: flags.m, dotAll: flags.s }); }
      catch (e) { err.textContent = t('Invalid regular expression: {msg}', { msg: e.message.replace(/^Invalid regular expression: /, '') }); pat.classList.add('bad'); }
    }
    if (re) matches = ops.findAll(text, re, 100000);
    const lines = new Set(matches.slice(0, 20000).map(m => ops.lineColAt(text, m.from).line));
    summary.replaceChildren(!pat.value ? t('Type a regular expression to see its matches.') : matches.length ? el('span', el('b', matches.length.toLocaleString()), ' ', t(matches.length === 1 ? 'match' : 'matches'), ' · ', el('b', lines.size.toLocaleString()), ' ', t(lines.size === 1 ? 'line' : 'lines')) : t('No results'));
    const g = matches[0]?.groups;
    groups.replaceChildren(...(g && g.length > 1 ? [t('First match:'), ...[...g].slice(1).map((v, k) => el('span', el('b', `$${k + 1}`), ` = “${(v ?? '').slice(0, 60)}”`)), ...Object.entries(g.groups || {}).map(([k, v]) => el('span', el('b', `$<${k}>`), ` = “${(v ?? '').slice(0, 60)}”`))] : []));
    list.replaceChildren(...matches.slice(0, 100).map(m => {
      const lc = ops.lineColAt(text, m.from);
      const ls = m.from - (lc.column - 1);
      let le = text.indexOf('\n', m.to); if (le < 0) le = text.length;
      const before = text.slice(Math.max(ls, m.from - 40), m.from), after = text.slice(m.to, Math.min(le, m.to + 60));
      const replacement = ops.expandReplacement(m.groups, rep.value, true);
      return el('div.rx-item', el('span.rx-ln', String(lc.line)),
        el('div', el('div.rx-b', before, el('del', text.slice(m.from, m.to) || '∅'), after),
          rep.value || document.activeElement === rep ? el('div.rx-a', before, el('ins', replacement || '∅'), after) : null));
    }));
    list.style.display = matches.length ? '' : 'none';
    const btn = document.querySelector('.dialog.rx-dlg .dlg-footer .primary');
    if (btn) { btn.disabled = !matches.length; btn.textContent = matches.length ? t('Replace {n}', { n: matches.length.toLocaleString() }) : t('Replace all'); }
  }, 80);
  pat.addEventListener('input', update); rep.addEventListener('input', update);
  for (const inp of [pat, rep]) inp.addEventListener('keydown', e => e.stopPropagation());
  const flag = (key, label) => checkboxEl(label, flags[key], v => { flags[key] = v; update(); });
  const res = await dialog({
    title: 'Regex find & replace', width: 640, className: 'rx-dlg',
    body: el('div.stack',
      field('Find (regular expression)', pat),
      field('Replace with', rep, 'Use $1 … $9 or $<name> for groups, $& for the whole match, \\n for a new line.'),
      el('div.rx-flags', flag('i', 'Ignore case'), flag('m', '^ and $ match at line breaks'), flag('s', 'Dot matches line breaks'), flag('w', 'Whole words only')),
      err, summary, groups, list),
    buttons: [{ label: 'Show in editor', value: 'show' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Replace all', value: 'all', primary: true }],
    onOpen: () => { update(); pat.focus(); },
  });
  o.regexLast = pat.value; o.replaceLast = rep.value; saveToolOpts();
  if (res === 'show') {
    o.regex = true; o.caseSensitive = !flags.i; o.wholeWord = flags.w;
    app.viewer.findBar.input.value = pat.value;
    app.viewer.findBar.rep.value = rep.value;
    app.viewer.findBar.open(true, { regex: true });
    app.viewer.findBar.input.value = pat.value;
    app.viewer.findBar.update(true);
    return;
  }
  if (res !== 'all' || !re) return;
  const r = ops.replaceAll(text, re, rep.value, true);
  if (!r.count) return;
  const fieldName = ed.field;
  doc.change('Regex replace', d => { d[fieldName] = r.text; });
  toast(r.count === 1 ? t('Replaced 1 match.') : t('Replaced {n} matches.', { n: r.count.toLocaleString() }), { kind: 'success' });
}

// ─── Sort & deduplicate ───────────────────────────────────────────────────────

export async function sortTool() {
  const doc = app.doc;
  if (!doc) return;
  const ed = app.viewer.activeEditor();
  const { start, end } = ed.getSelection();
  const useSel = end > start && ed.text.slice(start, end).includes('\n');
  const range = useSel ? ed.selectedLineRange() : { from: 0, to: ed.text.length, lines: ed.text.split('\n') };
  let lines = range.lines;
  // a final empty line (file ends with a newline) stays at the end
  const trailing = !useSel && lines.length > 1 && lines[lines.length - 1] === '' ? 1 : 0;
  if (trailing) lines = lines.slice(0, -1);
  const o = state.opts.sort;
  const summary = el('div.sum-line');
  const preview = el('div.preview-box');
  let out = lines;
  const update = () => {
    out = o.order === 'none' ? ops.sortLines(lines, { ...o, order: 'keep' }) : ops.sortLines(lines, o);
    let base = lines.map(l => (o.trim ? l.trim() : l));
    const blanks = o.removeBlank ? base.filter(l => !l.trim()).length : 0;
    if (o.removeBlank) base = base.filter(l => l.trim());
    const dups = o.unique ? base.length - ops.dedupeLines(base, { caseSensitive: o.caseSensitive, trimCompare: o.trim }).length : 0;
    summary.replaceChildren(el('b', lines.length.toLocaleString()), ` ${lines.length === 1 ? t('line') : t('lines')} → `, el('b', out.length.toLocaleString()), ` ${out.length === 1 ? t('line') : t('lines')}`,
      dups > 0 ? ` · ${t('{n} duplicates removed', { n: dups.toLocaleString() })}` : '', blanks > 0 ? ` · ${t('{n} blank lines removed', { n: blanks.toLocaleString() })}` : '');
    preview.textContent = preLines(out.join('\n'), 12);
  };
  const orders = [['az', 'A → Z'], ['za', 'Z → A'], ['natural', 'Natural (file2 before file10)'], ['num', 'Numeric, smallest first'], ['numdesc', 'Numeric, largest first'], ['length', 'By length, shortest first'], ['reverse', 'Reverse the current order'], ['shuffle', 'Shuffle randomly'], ['none', 'Keep the current order']];
  const orderSel = selectEl(orders, o.order, v => { o.order = v; saveToolOpts(); update(); });
  const box = (key, label) => checkboxEl(label, o[key], v => { o[key] = v; saveToolOpts(); update(); });
  const res = await dialog({
    title: 'Sort & deduplicate lines', width: 560,
    body: el('div.stack',
      el('p.dlg-hint', lines.length === 1 ? t('Applies to the one line of the document.') : useSel ? t('Applies to the {n} selected lines.', { n: lines.length.toLocaleString() }) : t('Applies to all {n} lines of the document.', { n: lines.length.toLocaleString() })),
      field('Order', orderSel),
      el('div.stack', { style: { gap: '8px' } }, box('unique', 'Remove duplicate lines (keep the first)'), box('removeBlank', 'Remove blank lines'), box('trim', 'Trim spaces at the start and end of lines'), box('caseSensitive', 'Case-sensitive (“a” and “A” are different)')),
      el('div.field', el('span.field-label', t('Result')), summary, preview)),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }],
    onOpen: update,
  });
  if (!res) return;
  const fieldName = ed.field;
  const joined = out.join('\n') + (trailing ? '\n' : '');
  doc.change('Sort lines', d => { d[fieldName] = d[fieldName].slice(0, range.from) + joined + d[fieldName].slice(range.to); }, { selection: useSel ? { start: range.from, end: range.from + joined.length } : { start: 0, end: 0 } });
  toast(t('{a} lines → {b} lines', { a: lines.length.toLocaleString(), b: out.length.toLocaleString() }), { kind: 'success' });
}

// ─── Encoding & line endings ──────────────────────────────────────────────────

export async function encodingTool({ andSave = false } = {}) {
  const doc = app.doc;
  if (!doc) return;
  let enc = doc.encoding, eol = doc.eol;
  const crlfLines = doc.lines.length - 1;
  const encList = el('div.choice-list');
  const eolList = el('div.choice-list');
  const warn = el('div');
  const reinterpret = el('div');
  const render = () => {
    encList.replaceChildren(...ops.ENCODINGS.map(([id, label]) => {
      const bytes = ops.encodeText(doc.text, id, eol).length;
      const bad = ops.unencodable(doc.text, id);
      const desc = { 'utf-8': 'Works everywhere. Recommended.', 'utf-8-bom': 'UTF-8 with a byte order mark, for older Windows programs such as Excel.', 'utf-16le': 'Two bytes per character, with a byte order mark. Used by some Windows tools.', 'iso-8859-1': 'Old Western European encoding (Windows-1252). Only for programs that need it.' }[id];
      const input = el('input', { type: 'radio', name: 'enc', value: id, checked: id === enc });
      input.addEventListener('change', () => { enc = id; render(); });
      return el('label.choice', input, el('div', el('b', t(label)), el('span', t(desc))),
        el('div.choice-size', el('b', formatBytes(bytes)), bad.count ? el('span.warn-text', t('{n} lost', { n: bad.count })) : null));
    }));
    eolList.replaceChildren(...[['\n', 'LF (Unix, macOS, Linux)', 'Used by macOS, Linux, Git and the web.'], ['\r\n', 'CRLF (Windows)', 'Used by Windows programs such as Notepad.']].map(([id, label, desc]) => {
      const input = el('input', { type: 'radio', name: 'eol', value: id, checked: id === eol });
      input.addEventListener('change', () => { eol = id; render(); });
      return el('label.choice', input, el('div', el('b', t(label)), el('span', t(desc))), el('div.choice-size', el('b', `${crlfLines.toLocaleString()}×`), el('span', id === '\n' ? '\\n' : '\\r\\n')));
    }));
    const bad = ops.unencodable(doc.text, enc);
    warn.replaceChildren(bad.count ? el('div.valid.bad', el('span', { html: icon('info', 15) }), el('div', el('b', t('{n} characters cannot be stored in this encoding and would be saved as “?”.', { n: bad.count })), el('span', `${t('For example:')} ${bad.sample.join(' ')}`))) : '');
  };
  if (doc.sourceBytes) {
    const sel = selectEl([['', 'Choose an encoding…'], ['utf-8', 'UTF-8'], ['utf-16le', 'UTF-16 LE'], ['iso-8859-1', 'Western (ISO-8859-1)']], '', v => {
      if (!v) return;
      document.querySelector('.dialog .dlg-x')?.click();
      setTimeout(() => app.actions.reopenAs(v), 50);
    });
    reinterpret.append(field('Characters look wrong? Read the file again as', sel, 'This replaces the text with the original file decoded in another encoding (undoable).'));
  }
  const res = await dialog({
    title: 'Encoding & line endings', width: 600,
    body: el('div.stack',
      el('p.dlg-text', t('Now: {enc} · {eol}', { enc: t(ops.encodingLabel(doc.encoding)), eol: ops.eolLabel(doc.eol) }), doc.mixedEol ? el('span.warn-text', ` · ${t('mixed line endings')}`) : ''),
      el('div.field', el('span.field-label', t('Encoding')), encList), warn,
      el('div.field', el('span.field-label', t('Line endings')), eolList),
      reinterpret),
    buttons: [{ label: 'Cancel', value: null }, { label: andSave ? 'Convert and save' : 'Apply', value: 'apply', primary: true }],
    onOpen: render,
  });
  if (!res) return;
  if (enc !== doc.encoding || eol !== doc.eol) {
    doc.change('Change encoding & line endings', d => { d.encoding = enc; d.eol = eol; d.mixedEol = false; });
    toast(t('Will be saved as {enc} · {eol}.', { enc: t(ops.encodingLabel(enc)), eol: ops.eolLabel(eol) }), { kind: 'success' });
  }
  if (andSave) await app.saveAs();
}

// ─── Encode, decode & hash ────────────────────────────────────────────────────

const ENC_MODES = [
  ['b64e', 'Base64 encode'], ['b64d', 'Base64 decode'], ['urle', 'URL encode'], ['urld', 'URL decode'],
  ['htmle', 'HTML entities encode'], ['htmld', 'HTML entities decode'], ['jwt', 'JWT decode'], ['hash', 'Hash (SHA-256 …)'],
];

export async function encodeTool({ mode } = {}) {
  const doc = app.doc;
  const ed = doc ? app.viewer.activeEditor() : null;
  const sel = ed ? ed.getSelection() : { start: 0, end: 0 };
  const initial = ed ? (sel.end > sel.start ? ed.text.slice(sel.start, sel.end) : ed.text.length < 200000 ? ed.text : '') : '';
  const o = state.opts;
  o.encode ??= { mode: 'b64e', urlSafe: false, wholeUrl: false, nonAscii: false };
  if (mode) o.encode.mode = mode;
  const input = el('textarea.input', { rows: 6, spellcheck: false, placeholder: t('Paste text here'), 'aria-label': t('Input') });
  input.value = initial;
  const output = el('textarea.input.out', { rows: 6, readonly: true, spellcheck: false, 'aria-label': t('Output') });
  const outWrap = el('div.field', el('span.field-label', t('Output')), output);
  const special = el('div');
  const err = el('div.err-text');
  const optsRow = el('div.row.wrap');
  let outText = '';
  const modes = el('div.tool-modes', ...ENC_MODES.map(([id, label]) => {
    const b = el('button.chip', { type: 'button', 'aria-pressed': String(id === o.encode.mode), dataset: { id } }, t(label));
    b.addEventListener('click', () => { o.encode.mode = id; saveToolOpts(); modes.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.id === id))); renderOpts(); run(); });
    return b;
  }));
  const renderOpts = () => {
    const m = o.encode.mode;
    optsRow.replaceChildren(...[
      m === 'b64e' ? checkboxEl('URL-safe (Base64URL, no padding)', o.encode.urlSafe, v => { o.encode.urlSafe = v; saveToolOpts(); run(); }) : null,
      m === 'urle' ? checkboxEl('Keep URL structure (: / ? & =)', o.encode.wholeUrl, v => { o.encode.wholeUrl = v; saveToolOpts(); run(); }) : null,
      m === 'htmle' ? checkboxEl('Also encode non-ASCII characters', o.encode.nonAscii, v => { o.encode.nonAscii = v; saveToolOpts(); run(); }) : null,
    ].filter(Boolean));
  };
  let runId = 0;
  const run = debounce(async () => {
    const id = ++runId;
    const m = o.encode.mode, s = input.value;
    err.textContent = '';
    special.replaceChildren();
    outWrap.style.display = '';
    try {
      if (m === 'b64e') outText = ops.base64Encode(s, { url: o.encode.urlSafe });
      else if (m === 'b64d') outText = s.trim() ? ops.base64Decode(s.trim()) : '';
      else if (m === 'urle') outText = ops.urlEncode(s, { component: !o.encode.wholeUrl });
      else if (m === 'urld') outText = ops.urlDecode(s);
      else if (m === 'htmle') outText = ops.htmlEncode(s, { nonAscii: o.encode.nonAscii });
      else if (m === 'htmld') outText = ops.htmlDecode(s);
      else if (m === 'jwt') {
        outWrap.style.display = 'none';
        if (!s.trim()) { outText = ''; return; }
        const j = ops.decodeJwt(s);
        outText = JSON.stringify({ header: j.header, payload: j.payload }, null, 2);
        const when = d => d.toLocaleString();
        special.replaceChildren(el('div.stack',
          el('div.jwt-part', el('h4', t('Header')), el('pre', JSON.stringify(j.header, null, 2))),
          el('div.jwt-part', el('h4', t('Payload')), el('pre', JSON.stringify(j.payload, null, 2))),
          j.times.iat || j.times.exp ? el('div.sum-line', j.times.iat ? `${t('Issued')}: ${when(j.times.iat)}  ` : '', j.times.exp ? el('span', `${t('Expires')}: ${when(j.times.exp)} `, el('b', { className: j.expired ? 'err-text' : 'ok-text' }, j.expired ? t('(expired)') : t('(valid)'))) : '') : null,
          el('p.dlg-hint', t('The signature is not checked. Never paste tokens from production systems into tools you do not trust; this one runs only on your computer.'))));
      } else if (m === 'hash') {
        outWrap.style.display = 'none';
        const algos = ['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'];
        const values = await Promise.all(algos.map(a => ops.hash(s, a)));
        if (id !== runId) return;
        outText = values[2];
        special.replaceChildren(el('div.hash-list', ...algos.map((a, k) => el('div.hash-row', el('b', a), el('code', values[k]),
          el('button.icon-btn.sm', { 'data-tip': 'Copy', html: icon('copy', 15), onclick: () => copyText(values[k]) })))),
        el('p.dlg-hint', t('Hashes of the UTF-8 bytes of the text. MD5 and SHA-1 are not safe for security, only for checksums.')));
      }
    } catch (e) { outText = ''; err.textContent = t(e.message); }
    output.value = outText;
  }, 60);
  input.addEventListener('input', run);
  input.addEventListener('keydown', e => e.stopPropagation());
  renderOpts();
  const buttons = [{ label: 'Copy output', value: 'copy' }];
  if (doc) buttons.push({ label: sel.end > sel.start ? 'Replace selection' : 'Replace document', value: 'insert' });
  buttons.push({ spacer: true }, { label: 'Open in new tab', value: 'tab' }, { label: 'Close', value: null, primary: true });
  for (;;) {
    const res = await dialog({
      title: 'Encode, decode & hash', width: 680,
      body: el('div.stack', modes, el('div.tool-io', field('Input', input), optsRow, err, outWrap, special)),
      buttons, onOpen: () => { run(); input.focus(); },
    });
    if (res === 'copy') { await copyText(outText); continue; }
    if (res === 'tab' && outText) { app.newDoc({ name: withExt(t('Untitled'), o.encode.mode === 'jwt' ? 'json' : 'txt'), text: outText, language: o.encode.mode === 'jwt' ? 'json' : 'plain' }); return; }
    if (res === 'insert' && doc && outText) {
      const fieldName = ed.field;
      const from = sel.end > sel.start ? sel.start : 0, to = sel.end > sel.start ? sel.end : ed.text.length;
      const label = ENC_MODES.find(m => m[0] === o.encode.mode)[1];
      doc.change(label, d => { d[fieldName] = d[fieldName].slice(0, from) + outText + d[fieldName].slice(to); }, { selection: { start: from, end: from + outText.length } });
    }
    return;
  }
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(t('Copied to the clipboard'), { kind: 'success', timeout: 1500 }); }
  catch { toast(t('The browser did not allow copying. Select the text and press {key}.', { key: keyLabel('Mod+C') }), { kind: 'warn' }); }
}

// ─── Export ───────────────────────────────────────────────────────────────────

export async function exportTool() {
  const doc = app.doc;
  if (!doc) return;
  const isMd = doc.language === 'markdown';
  const isDiff = doc.viewMode === 'diff';
  let kind = isDiff ? 'patch' : isMd ? 'html' : 'text';
  const name = el('input.input', { type: 'text', spellcheck: false });
  const nameFor = k => (k === 'patch' ? withExt(doc.name, 'diff') : k === 'html' ? withExt(doc.name, 'html') : doc.name);
  name.value = nameFor(kind);
  const bytesOf = async k => {
    if (k === 'text') return ops.encodeText(doc.text, doc.encoding, doc.eol);
    if (k === 'patch') return new TextEncoder().encode(app.viewer.diff.patch());
    const body = await renderMarkdown(doc.text);
    return new TextEncoder().encode(ops.markdownHtmlDocument(body, ops.markdownTitle(doc.text, stem(doc.name))));
  };
  const options = [['text', 'Text file', t('{enc} · {eol} line endings', { enc: t(ops.encodingLabel(doc.encoding)), eol: ops.eolLabel(doc.eol) })]];
  if (isMd) options.push(['html', 'HTML page', t('The rendered Markdown as a standalone web page with styles.')]);
  if (isDiff || doc.diffRightText) options.push(['patch', 'Unified diff (.diff)', t('The differences as a patch that git apply and patch understand.')]);
  const list = el('div.choice-list');
  const sizes = {};
  for (const [k] of options) sizes[k] = (await bytesOf(k)).length;
  list.append(...options.map(([k, label, desc]) => {
    const input = el('input', { type: 'radio', name: 'exp', value: k, checked: k === kind });
    input.addEventListener('change', () => { kind = k; name.value = nameFor(k); });
    return el('label.choice', input, el('div', el('b', t(label)), el('span', desc)), el('div.choice-size', el('b', formatBytes(sizes[k]))));
  }));
  if (isDiff && !doc.diffRightText && !doc.text) { toast(t('There is nothing to compare yet.'), { kind: 'warn' }); return; }
  const res = await dialog({
    title: 'Export', width: 520,
    body: el('div.stack', list, field('File name', name)),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }],
  });
  if (!res) return;
  const bytes = await bytesOf(kind);
  if (kind === 'patch' && !bytes.length) { toast(t('The texts are identical, so the patch is empty.'), { kind: 'warn' }); return; }
  const mime = kind === 'html' ? 'text/html' : kind === 'patch' ? 'text/x-diff' : 'text/plain';
  await app.saveBytesAs(bytes, name.value.trim() || nameFor(kind), mime);
}

// ─── Go to line ───────────────────────────────────────────────────────────────

export async function gotoLineTool() {
  const doc = app.doc;
  if (!doc) return;
  const ed = app.viewer.activeEditor();
  const n = ed.lineCount;
  const cur = ed.posAt(ed.getSelection().end);
  const input = el('input.input', { type: 'text', inputmode: 'numeric', value: `${cur.line + 1}`, placeholder: `1–${n}` });
  const res = await dialog({
    title: 'Go to line', width: 340,
    body: el('label.field', el('span.field-label', t('Line (1–{n}), optionally :column', { n: n.toLocaleString() })), input),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Go', value: true, primary: true }],
    onOpen: () => input.select(),
    validate: () => /^\s*\d+\s*([:,]\s*\d+\s*)?$/.test(input.value),
  });
  if (!res) return;
  const [l, c] = input.value.split(/[:,]/).map(x => parseInt(x, 10));
  app.actions.goToLine(Math.max(0, Math.min(n, l) - 1), Math.max(0, (c || 1) - 1));
}
