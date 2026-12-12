// code.js
// A light code editor: a <textarea> over a syntax-highlighted <pre>, with line
// numbers, Tab indentation and a highlighted range (the element selected in
// the visual editor). HTML and CSS modes.

import { el } from './ui.js';

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function hlTag(tag) {
  // <tag attr="value" …>
  const m = tag.match(/^(<\/?)([\w:-]+)([\s\S]*?)(\/?>)?$/);
  if (!m) return esc(tag);
  const attrs = m[3].replace(/([^\s=]+)(\s*=\s*)?("[^"]*"?|'[^']*'?|[^\s>]+)?|(\s+)|(.)/g, (all, name, eq, val, sp, other) => {
    if (sp) return sp;
    if (other) return esc(other);
    return `<span class="c-attr">${esc(name)}</span>${eq ? esc(eq) : ''}${val ? `<span class="c-str">${esc(val)}</span>` : ''}`;
  });
  return `<span class="c-punc">${esc(m[1])}</span><span class="c-tag">${esc(m[2])}</span>${attrs}${m[4] ? `<span class="c-punc">${esc(m[4])}</span>` : ''}`;
}

export function highlightHtml(src) {
  let out = '', last = 0;
  const re = /<!--[\s\S]*?(?:-->|$)|<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<\/?[a-zA-Z][\w:-]*(?:"[^"]*"|'[^']*'|[^'">])*>?|&[#\w]+;/g;
  let m;
  while ((m = re.exec(src))) {
    out += esc(src.slice(last, m.index));
    const s = m[0];
    if (s.startsWith('<!--')) out += `<span class="c-com">${esc(s)}</span>`;
    else if (s[0] === '&') out += `<span class="c-ent">${esc(s)}</span>`;
    else if (m[1]) {
      const open = s.match(/^<(script|style)\b[^>]*>/i)[0];
      const close = s.match(/<\/(script|style)\s*>$/i)?.[0] || '';
      const body = s.slice(open.length, s.length - close.length);
      out += hlTag(open) + (m[1].toLowerCase() === 'style' ? highlightCss(body) : `<span class="c-js">${esc(body)}</span>`) + (close ? hlTag(close) : '');
    } else out += hlTag(s);
    last = m.index + s.length;
  }
  return out + esc(src.slice(last));
}

export function highlightCss(src) {
  let out = '', i = 0, depth = 0, inValue = false, buf = '';
  const flush = cls => { if (buf) out += cls ? `<span class="${cls}">${esc(buf)}</span>` : esc(buf); buf = ''; };
  const ctx = () => (inValue ? 'c-val' : depth > 0 && !atSelector() ? 'c-prop' : 'c-sel');
  // inside @media { … } the next level is again selectors
  const stack = [];
  const atSelector = () => stack.length && stack.at(-1) === 'at';
  let pendingAt = false;
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '*') {
      flush(ctx());
      const e = src.indexOf('*/', i + 2);
      const end = e < 0 ? src.length : e + 2;
      out += `<span class="c-com">${esc(src.slice(i, end))}</span>`;
      i = end; continue;
    }
    if (c === '"' || c === "'") {
      flush(ctx());
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') j++; j++; }
      out += `<span class="c-str">${esc(src.slice(i, j + 1))}</span>`;
      i = j + 1; continue;
    }
    if (c === '@' && !inValue) {
      flush(ctx());
      const m = src.slice(i).match(/^@[\w-]+/);
      out += `<span class="c-at">${esc(m[0])}</span>`;
      pendingAt = !/^@(font-face|page|property|counter-style)/i.test(m[0]);
      i += m[0].length; continue;
    }
    if (c === '{') { flush(ctx()); out += '<span class="c-punc">{</span>'; stack.push(pendingAt ? 'at' : 'rule'); pendingAt = false; depth++; inValue = false; i++; continue; }
    if (c === '}') { flush(ctx()); out += '<span class="c-punc">}</span>'; stack.pop(); depth = Math.max(0, depth - 1); inValue = false; i++; continue; }
    if (c === ':' && depth > 0 && !inValue && !atSelector()) { flush('c-prop'); out += '<span class="c-punc">:</span>'; inValue = true; i++; continue; }
    if (c === ';') { flush(ctx()); out += '<span class="c-punc">;</span>'; inValue = false; pendingAt = false; i++; continue; }
    buf += c; i++;
  }
  flush(ctx());
  return out;
}

export class CodeEditor {
  constructor({ onInput, onCaret, placeholder = '' } = {}) {
    this.lang = 'html';
    this.onInput = onInput;
    this.onCaret = onCaret;
    this.mark = null; // [start, end]
    this.gutter = el('div.code-gutter', { 'aria-hidden': 'true' });
    this.pre = el('pre.code-hl', { 'aria-hidden': 'true' });
    this.ta = el('textarea.code-input', { spellcheck: false, autocapitalize: 'off', autocomplete: 'off', wrap: 'off', placeholder, 'aria-label': placeholder });
    this.scroller = el('div.code-scroll', this.pre, this.ta);
    this.root = el('div.code-editor', this.gutter, this.scroller);
    this.ta.addEventListener('input', () => { this.mark = null; this.render(); this.onInput?.(this.ta.value); });
    this.ta.addEventListener('scroll', () => this.syncScroll());
    this.ta.addEventListener('keydown', e => this.key(e));
    const caret = () => this.onCaret?.(this.ta.selectionStart);
    this.ta.addEventListener('click', caret);
    this.ta.addEventListener('keyup', e => { if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key.startsWith('Page')) caret(); });
  }

  get value() { return this.ta.value; }

  setValue(text, lang = this.lang) {
    if (this.ta.value === text && lang === this.lang) return;
    const keep = document.activeElement === this.ta;
    const [s, e] = [this.ta.selectionStart, this.ta.selectionEnd];
    this.lang = lang;
    this.ta.value = text;
    if (keep) this.ta.setSelectionRange(Math.min(s, text.length), Math.min(e, text.length));
    this.render();
  }

  setMark(range) {
    this.mark = range;
    this.render();
    if (!range) return;
    // scroll the marked range into view
    const line = this.ta.value.slice(0, range[0]).split('\n').length - 1;
    const lh = parseFloat(getComputedStyle(this.ta).lineHeight) || 18;
    const top = line * lh;
    if (top < this.ta.scrollTop + 20 || top > this.ta.scrollTop + this.ta.clientHeight - 60) this.ta.scrollTop = Math.max(0, top - this.ta.clientHeight / 3);
    this.ta.scrollLeft = 0;
    this.syncScroll();
  }

  render() {
    const text = this.ta.value;
    const hl = this.lang === 'css' ? highlightCss : highlightHtml;
    let html;
    if (this.mark && this.mark[1] > this.mark[0] && this.mark[1] <= text.length) {
      // highlight in three parts so the marked range gets its own background
      const [a, b] = this.mark;
      html = `${hl(text.slice(0, a))}<mark class="c-mark">${hl(text.slice(a, b))}</mark>${hl(text.slice(b))}`;
    } else html = hl(text);
    this.pre.innerHTML = `${html}\n`;
    const lines = text.split('\n').length;
    if (this.gutter.childElementCount !== lines) {
      let g = '';
      for (let k = 1; k <= lines; k++) g += `${k}\n`;
      this.gutter.textContent = g;
    }
    this.syncScroll();
  }

  syncScroll() {
    this.pre.style.transform = `translate(${-this.ta.scrollLeft}px, ${-this.ta.scrollTop}px)`;
    this.gutter.style.transform = `translateY(${-this.ta.scrollTop}px)`;
  }

  key(e) {
    const ta = this.ta;
    if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const { selectionStart: s, selectionEnd: en, value: v } = ta;
      const ls = v.lastIndexOf('\n', s - 1) + 1;
      if (s === en && !e.shiftKey) { document.execCommand('insertText', false, '  '); return; }
      // indent or outdent every selected line
      const block = v.slice(ls, en);
      const lines = block.split('\n');
      const out = lines.map(l => (e.shiftKey ? l.replace(/^ {1,2}/, '') : `  ${l}`)).join('\n');
      ta.setSelectionRange(ls, en);
      document.execCommand('insertText', false, out);
      ta.setSelectionRange(ls, ls + out.length);
      return;
    }
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
      // keep the indentation of the current line
      const { selectionStart: s, value: v } = ta;
      const ls = v.lastIndexOf('\n', s - 1) + 1;
      const ind = v.slice(ls, s).match(/^\s*/)[0];
      const extra = /[{>]\s*$/.test(v.slice(ls, s)) && !/<\/[^>]*>\s*$/.test(v.slice(ls, s)) && !/\/>\s*$/.test(v.slice(ls, s)) ? '  ' : '';
      e.preventDefault();
      document.execCommand('insertText', false, `\n${ind}${extra}`);
    }
  }

  focus() { this.ta.focus(); }
}
