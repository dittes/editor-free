// sidebar.js
// Left sidebar with three panes:
//  - Outline: Markdown headings, JSON/YAML keys, CSS rules, code symbols.
//  - Find results: every match across all open tabs, click to jump.
//  - Stats & info: words, characters, lines, reading time; the file's
//    language, encoding, line endings and indentation (all switchable).

import { state, emit, on, saveToolOpts } from './store.js';
import { el, selectEl, segmented, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { indentLabel } from './doc.js';

const KIND_ICON = { heading: 'typography', key: 'key', object: 'braces', array: 'bracket', section: 'braces', rule: 'code', at: 'code', element: 'code', function: 'code', method: 'code', class: 'braces' };

export class Sidebar {
  constructor({ rail, panel, actions }) {
    this.rail = rail; this.panel = panel; this.actions = actions;
    this.tab = localStorage.getItem('textstudio.sidetab') || 'outline';
    if (!['outline', 'find', 'info'].includes(this.tab)) this.tab = 'outline';
    this.doc = null;
    const tabs = [['outline', 'outline', 'Outline'], ['find', 'search', 'Find results'], ['info', 'stats', 'Stats & info']];
    for (const [id, ic, label] of tabs) {
      const b = el('button.rail-btn', { role: 'tab', 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(id === this.tab && !document.body.classList.contains('side-collapsed') ? null : id));
      rail.append(b);
    }
    this.views = { outline: el('div.side-view.outline-view'), find: el('div.side-view.find-view'), info: el('div.side-view.info-view') };
    this.headers = {
      outline: this.header('Outline'),
      find: this.header('Find results'),
      info: this.header('Stats & info'),
    };
    for (const id of Object.keys(this.views)) panel.append(el('div.side-pane', { dataset: { pane: id } }, this.headers[id], this.views[id]));
    this.buildFind();
    this.olFilter = el('input.input.ol-filter', { type: 'search', placeholder: t('Filter'), 'aria-label': t('Filter') });
    this.olFilter.addEventListener('input', () => this.renderOutline());
    this.olList = el('div.ol-list');
    this.views.outline.append(this.olFilter, this.olList);
    let timer = 0;
    this.later = () => { clearTimeout(timer); timer = setTimeout(() => this.refresh(), 250); };
    on('caret', () => { if (this.tab === 'outline') this.markOutline(); if (this.tab === 'info') this.renderSelStats(); });
    on('find-all', q => { this.show('find'); if (document.body.classList.contains('mobile')) document.body.classList.add('side-open'); this.findInput.value = q || this.findInput.value; this.runFind(); this.findInput.focus(); });
    on('docs', () => { if (this.tab === 'find') this.runFind(); });
    this.show(this.tab);
  }

  header(title, buttons = []) {
    return el('div.side-head', el('span', t(title)), el('div.grow'),
      ...buttons.map(([ic, tip, fn]) => el('button.icon-btn.sm', { 'data-tip': tip, html: icon(ic, 16), onclick: fn })));
  }

  show(tab) {
    if (!tab) { document.body.classList.add('side-collapsed'); this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.remove('on')); emit('layout'); return; }
    document.body.classList.remove('side-collapsed');
    this.tab = tab;
    localStorage.setItem('textstudio.sidetab', tab);
    this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll('.side-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === tab));
    this.refresh();
    emit('layout');
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    if (doc) {
      this.onChange = () => this.later();
      doc.addEventListener('change', this.onChange);
    }
    this.refresh();
  }

  refresh() {
    if (this.tab === 'outline') this.renderOutline();
    if (this.tab === 'find') this.runFind();
    if (this.tab === 'info') this.renderInfo();
  }

  // ─── Outline ──────────────────────────────────────────────────────────────

  renderOutline() {
    const doc = this.doc;
    if (!doc) { this.olList.replaceChildren(); return; }
    const items = ops.outline(doc.language, doc.text);
    const q = this.olFilter.value.trim().toLowerCase();
    const shown = q ? items.filter(it => it.text.toLowerCase().includes(q)) : items;
    this.olFilter.style.display = items.length > 8 ? '' : 'none';
    if (!items.length) {
      const msg = doc.language === 'json' && doc.text.trim() ? 'The outline appears when the JSON is valid.'
        : ['plain', 'csv'].includes(doc.language) ? 'Plain text has no outline. Markdown headings, JSON keys and code symbols appear here.'
          : 'No headings or symbols found.';
      this.olList.replaceChildren(el('div.side-empty', t(msg)));
      this.items = [];
      return;
    }
    this.items = shown;
    this.olList.replaceChildren(...shown.map(it => {
      const row = el(`div.ol-item.h${Math.min(it.level, 6)}`, { style: { paddingLeft: `${8 + (Math.min(it.level, 6) - 1) * 14}px` }, dataset: { line: it.line }, title: it.text },
        el('span.ol-ic', { html: icon(KIND_ICON[it.kind] || 'code', 14) }),
        el('span.ol-t', it.text),
        el('span.ol-ln', String(it.line + 1)));
      row.addEventListener('click', () => { this.actions.goToLine(it.line); if (document.body.classList.contains('mobile')) emit('close-sheets'); });
      return row;
    }));
    this.markOutline();
  }

  markOutline() {
    if (!this.doc || !this.items?.length) return;
    const line = this.doc.posAt(this.doc.selection.end).line;
    let cur = null;
    for (const it of this.items) if (it.line <= line) cur = it.line;
    this.olList.querySelectorAll('.ol-item').forEach(n => n.classList.toggle('on', +n.dataset.line === cur));
  }

  // ─── Find in all open files ───────────────────────────────────────────────

  buildFind() {
    const o = state.opts.find;
    this.findInput = el('input.input.fr-query', { type: 'search', placeholder: t('Search all open files'), 'aria-label': t('Search all open files'), spellcheck: false });
    const tog = (key, label, txt) => {
      const b = el('button.fb-tog', { type: 'button', 'data-tip': label, 'aria-label': t(label), 'aria-pressed': String(!!o[key]) }, txt);
      b.addEventListener('click', () => { o[key] = !o[key]; b.setAttribute('aria-pressed', String(o[key])); saveToolOpts(); this.runFind(); });
      return b;
    };
    this.findTogs = [tog('caseSensitive', 'Match case', 'Aa'), tog('wholeWord', 'Whole word', 'W̲'), tog('regex', 'Regular expression', '.*')];
    this.findSum = el('div.fr-sum');
    this.findList = el('div.fr-list');
    let timer = 0;
    this.findInput.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => this.runFind(), 150); });
    this.findInput.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') this.findList.querySelector('.fr-hit')?.click(); });
    this.views.find.append(this.findInput, el('div.fr-opts', ...this.findTogs), this.findSum, this.findList);
  }

  runFind() {
    const q = this.findInput.value;
    state.search = q;
    const o = state.opts.find;
    this.findTogs.forEach((b, i) => b.setAttribute('aria-pressed', String(!![o.caseSensitive, o.wholeWord, o.regex][i])));
    if (!q) { this.findSum.textContent = ''; this.findList.replaceChildren(el('div.side-empty', t('Type to search every open tab. Click a result to jump to it.'))); return; }
    let re;
    try { re = ops.buildRegex(q, o); } catch (err) { this.findSum.textContent = t('Invalid regular expression: {msg}', { msg: err.message.replace(/^Invalid regular expression: /, '') }); this.findList.replaceChildren(); return; }
    const MAX = 2000;
    let total = 0, files = 0;
    const nodes = [];
    for (const doc of state.docs) {
      const ms = ops.findAll(doc.text, re, MAX);
      if (!ms.length) continue;
      files++;
      total += ms.length;
      const head = el('div.fr-doc', el('span', { html: icon('fileText', 14) }), el('span', doc.name), el('span.fr-n', ms.length >= MAX ? `${MAX}+` : String(ms.length)));
      head.addEventListener('click', () => this.actions.activateDoc(doc));
      nodes.push(head);
      for (const m of ms.slice(0, 500)) {
        const pos = doc.posAt(m.from);
        const lineText = doc.lines[pos.line] || '';
        const from = Math.max(0, pos.col - 30);
        const len = Math.min(m.to - m.from, lineText.length - pos.col);
        const hit = el('div.fr-hit', { title: lineText.slice(0, 300) },
          el('span.fr-ln', String(pos.line + 1)),
          el('span.fr-tx', from > 0 ? '…' : '', lineText.slice(from, pos.col).trimStart(), el('mark', lineText.slice(pos.col, pos.col + Math.max(len, 0)) || '⏎'), lineText.slice(pos.col + Math.max(len, 0), pos.col + Math.max(len, 0) + 120)));
        hit.addEventListener('click', () => {
          this.findList.querySelectorAll('.fr-hit.on').forEach(n => n.classList.remove('on'));
          hit.classList.add('on');
          this.actions.revealMatch(doc, m.from, m.to);
          if (document.body.classList.contains('mobile')) emit('close-sheets');
        });
        nodes.push(hit);
      }
    }
    this.findSum.textContent = total ? (files === 1 ? t('{n} results in 1 file', { n: total.toLocaleString() }) : t('{n} results in {f} files', { n: total.toLocaleString(), f: files })) : t('No results');
    this.findList.replaceChildren(...nodes);
  }

  // ─── Stats and file info ──────────────────────────────────────────────────

  renderInfo() {
    const doc = this.doc;
    const v = this.views.info;
    if (!doc) { v.replaceChildren(); return; }
    const s = ops.textStats(doc.text);
    const card = (value, label) => el('div.st-card', el('b', typeof value === 'number' ? value.toLocaleString() : value), el('span', t(label)));
    this.selBox = el('div');
    const bytes = ops.encodeText(doc.text, doc.encoding, doc.eol).length;
    const change = (label, patch) => doc.change(label, d => Object.assign(d, patch));
    const langSel = selectEl(ops.LANGUAGES.map(l => [l.id, l.label]), doc.language, v2 => change('Change language', { language: v2 }));
    langSel.setAttribute('aria-label', t('Language'));
    const encSel = selectEl(ops.ENCODINGS, doc.encoding, v2 => this.actions.setEncoding(v2));
    encSel.setAttribute('aria-label', t('Encoding'));
    const indSel = selectEl([['spaces:2', 'Spaces: 2'], ['spaces:4', 'Spaces: 4'], ['tabs', 'Tabs']], doc.indent, v2 => change('Change indentation', { indent: v2 }));
    indSel.setAttribute('aria-label', t('Indentation'));
    const bad = ops.unencodable(doc.text, doc.encoding);
    v.replaceChildren(
      el('div.st-grid',
        card(s.words, 'Words'), card(s.chars, 'Characters'),
        card(s.noSpaces, 'Without spaces'), card(s.lines, 'Lines'),
        card(s.paragraphs, 'Paragraphs'), card(s.sentences, 'Sentences'),
        card(ops.fmtDuration(s.readingMin), 'Reading time'), card(ops.fmtDuration(s.speakingMin), 'Speaking time')),
      this.selBox,
      el('div.st-sec', el('h3', t('File')),
        el('div.st-row', el('span', t('Language')), langSel),
        el('div.st-row', el('span', t('Encoding')), encSel),
        el('div.st-row', el('span', t('Line endings')), segmented([['\n', 'LF (Unix, macOS)'], ['\r\n', 'CRLF (Windows)']], doc.eol, v2 => this.actions.setEol(v2))),
        el('div.st-row', el('span', t('Indentation')), indSel),
        el('div.st-row', el('span', t('Size')), el('span', `${formatBytes(bytes)} (${bytes.toLocaleString()} ${t('bytes')})`)),
        doc.mixedEol ? el('div.st-note.sb-warn', t('This file had mixed line endings. They are saved as {eol}.', { eol: ops.eolLabel(doc.eol) })) : null,
        bad.count ? el('div.st-note.sb-warn', t('{n} characters cannot be stored in this encoding and would be saved as “?”.', { n: bad.count })) : null,
        el('div.st-note', t('Words are counted with the rules of your language; reading time assumes 230 words per minute.'))),
    );
    this.renderSelStats();
  }

  renderSelStats() {
    const doc = this.doc;
    if (!doc || !this.selBox) return;
    const ed = this.actions.activeEditor?.();
    const sel = ed ? ed.getSelection() : doc.selection;
    const text = ed ? ed.text : doc.text;
    if (sel.end <= sel.start) { this.selBox.replaceChildren(); return; }
    const part = text.slice(sel.start, sel.end);
    const s = ops.textStats(part);
    this.selBox.replaceChildren(el('div.st-sel', t('Selection: {w} words, {c} characters, {l} lines', { w: s.words.toLocaleString(), c: s.chars.toLocaleString(), l: s.lines.toLocaleString() })));
  }
}

export { indentLabel };
