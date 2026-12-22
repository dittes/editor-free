// code.js
// Code view: the XHTML of the current chapter, or the book's own CSS. A transparent textarea
// lies over a coloured copy of the text. Broken markup is reported and never stored.

import { emit } from './store.js';
import { el, segmented } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { esc, bodyError, normalize } from './xhtml.js';

const span = (c, s) => `<span class="c-${c}">${esc(s)}</span>`;
function colourXml(s) {
  return s.replace(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^<>]*>|&[#\w]+;|[^<&]+|[<&]/g, m => {
    if (m.startsWith('<!--')) return span('com', m);
    if (m[0] === '&' && m.length > 1) return span('ent', m);
    if (m[0] !== '<' || m.length === 1) return esc(m);
    const p = m.match(/^(<\/?)([\w:-]+)([\s\S]*?)(\/?>)$/);
    if (!p) return esc(m);
    return span('pun', p[1]) + span('tag', p[2]) + p[3].replace(/([\w:-]+)(\s*=\s*)("[^"]*"|'[^']*')|[^\w]+|\w+/g, (a, n, eq, v) => (n ? span('att', n) + esc(eq) + span('str', v) : esc(a))) + span('pun', p[4]);
  });
}
const colourCss = s => s.replace(/\/\*[\s\S]*?\*\/|"[^"\n]*"|'[^'\n]*'|@[\w-]+|#[\da-f]{3,8}\b|[\w-]+(?=\s*:[^{}]*[;}])|[\s\S]/gi, m => (m.startsWith('/*') ? span('com', m) : /^["']/.test(m) ? span('str', m) : m[0] === '@' ? span('tag', m) : /^#[\da-f]/i.test(m) ? span('ent', m) : m.length > 1 ? span('att', m) : esc(m)));

export class CodeView {
  constructor(host) {
    this.what = 'xhtml';
    this.area = el('textarea.cv-area', { spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', wrap: 'soft', 'aria-label': t('Code') });
    this.layer = el('pre.cv-layer', { 'aria-hidden': 'true' });
    this.status = el('div.cv-status');
    this.bar = el('div.cv-bar',
      segmented([['xhtml', 'Chapter (XHTML)'], ['css', 'Own styles (CSS)']], 'xhtml', v => { this.flush(); this.what = v; this.load(); }),
      this.status);
    this.box = el('div.cv-box', el('div.cv-inner', this.layer, this.area));
    host.append(this.bar, this.box);
    this.area.addEventListener('input', () => { this.paint(); clearTimeout(this.timer); this.timer = setTimeout(() => this.store(), 500); });
    this.area.addEventListener('keydown', e => {
      if (e.key === 'Tab') { e.preventDefault(); this.area.setRangeText('  ', this.area.selectionStart, this.area.selectionEnd, 'end'); this.area.dispatchEvent(new Event('input')); }
    });
    this.area.addEventListener('blur', () => this.flush());
  }
  show(doc, ch) { this.doc = doc; this.ch = ch; this.load(); }
  get special() { return ['cover', 'toc'].includes(this.ch?.kind); }
  load() {
    if (!this.doc) return;
    clearTimeout(this.timer); this.timer = 0;
    const v = this.what === 'css' ? this.doc.css : this.special ? '' : this.ch.html;
    this.area.value = v;
    this.base = v;
    this.area.readOnly = this.what === 'xhtml' && this.special;
    this.area.placeholder = this.what === 'css' ? '/* .my-class { color: teal; } */' : '';
    this.paint();
    this.report(null);
  }
  /** Reload when the document changed elsewhere (undo, rename …). */
  sync() { const v = this.what === 'css' ? this.doc.css : this.special ? '' : this.doc.chapter(this.ch.id)?.html ?? ''; if (v !== this.base) { this.ch = this.doc.chapter(this.ch.id) || this.ch; this.load(); } }
  paint() { this.layer.innerHTML = `${this.what === 'css' ? colourCss(this.area.value) : colourXml(this.area.value)}\n`; }
  report(err) {
    this.error = err;
    this.status.className = `cv-status${err ? ' bad' : ''}`;
    if (this.what === 'xhtml' && this.special) { this.status.textContent = t('This page is made automatically.'); return; }
    this.status.replaceChildren(el('span', { html: icon(err ? 'warn' : 'check', 14) }), err ? t('Not saved yet, fix the markup first. Line {n}: {msg}', { n: err.line, msg: err.message || t('tags do not match') }) : this.what === 'css' ? t('Styles are applied to the whole book.') : t('Valid XHTML'));
  }
  flush() { if (this.timer) this.store(); }
  store() {
    clearTimeout(this.timer); this.timer = 0;
    const v = this.area.value;
    if (!this.doc || v === this.base) { this.report(null); return; }
    if (this.what === 'css') { this.base = v; this.doc.change('Edit styles', d => { d.css = v; }, { merge: true, source: 'code' }); this.report(null); return; }
    const err = bodyError(v);
    this.report(err);
    if (err) return;
    const html = normalize(v);
    this.base = html;
    const { id } = this.ch;
    this.doc.change('Edit code', d => d.setHtml(id, html), { merge: true, key: id, source: 'code' });
    emit('selection', { type: 'none' });
  }
}
