// ops.js
// Pure operations on HTML and CSS text: parsing, beautifying, minifying, cleaning
// Word/Google Docs markup, inlining CSS for e-mail, and building the exported
// pages, single-file HTML and static-site ZIP. Strings and bytes in, strings
// and bytes out; nothing here touches the editor or the preview.

import { fflate } from './lib.js';

// ─── HTML basics ──────────────────────────────────────────────────────────────

export const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'button', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'font', 'i', 'img', 'input', 'ins', 'kbd', 'label', 'mark', 'meter', 'output', 'picture', 'progress', 'q', 's', 'samp', 'select', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'svg', 'textarea', 'time', 'tt', 'u', 'var', 'wbr', 'math', 'audio', 'video', 'canvas', 'iframe', 'object', 'embed', 'map']);
const RAW = new Set(['script', 'style', 'pre', 'textarea', 'xmp', 'plaintext']);
const BOOLEAN = new Set(['allowfullscreen', 'async', 'autofocus', 'autoplay', 'checked', 'controls', 'default', 'defer', 'disabled', 'formnovalidate', 'hidden', 'inert', 'ismap', 'itemscope', 'loop', 'multiple', 'muted', 'nomodule', 'novalidate', 'open', 'playsinline', 'readonly', 'required', 'reversed', 'selected']);

export const escText = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;');
export const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/ /g, '&nbsp;');

/** Parse a full document or a body fragment into a Document (scripts never run). */
export function parseDocument(html) {
  return new DOMParser().parseFromString(String(html ?? ''), 'text/html');
}

export function parseFragment(bodyHtml) {
  return parseDocument(`<!DOCTYPE html><html><head></head><body>${bodyHtml ?? ''}</body></html>`).body;
}

const kids = n => (n.localName === 'template' && n.content ? n.content.childNodes : n.childNodes);
const isConditional = c => /^\[if\s|<!\[endif\]|^<!\[endif|\[endif\]$/i.test(c.data.trim());

function attrs(node) {
  let s = '';
  for (const a of node.attributes) {
    const name = a.name;
    if (a.value === '' && BOOLEAN.has(name)) s += ` ${name}`;
    else s += ` ${name}="${escAttr(a.value)}"`;
  }
  return s;
}

/** Is this node laid out as a block (its own line when formatting)? */
function isBlock(n) {
  if (n.nodeType === 8) return true; // comments get their own line
  if (n.nodeType !== 1) return false;
  return !INLINE.has(n.localName);
}

function inlineText(s) { return escText(s.replace(/[\t\n\r\f ]+/g, ' ')); }

/** Serialize children in one line, collapsing whitespace (safe outside <pre>). */
function serInline(parent, o) {
  let out = '';
  for (const c of kids(parent)) out += serNodeInline(c, o);
  return out;
}

function serNodeInline(n, o) {
  if (n.nodeType === 3) return inlineText(n.data);
  if (n.nodeType === 8) return o.min && !isConditional(n) && o.dropComments ? '' : `<!--${n.data}-->`;
  if (n.nodeType !== 1) return '';
  const tag = n.localName;
  if (VOID.has(tag)) return `<${tag}${attrs(n)}>`;
  if (RAW.has(tag)) return serRaw(n, o, 0);
  return `<${tag}${attrs(n)}>${serInline(n, o)}</${tag}>`;
}

/** Elements whose content must stay exactly as written. */
function serRaw(n, o, depth) {
  const tag = n.localName;
  let inner;
  if (tag === 'style') {
    const css = n.textContent;
    if (o.min) inner = minifyCss(css);
    else if (o.pretty) {
      const ind = o.indent.repeat(depth + 1);
      const f = formatCss(css).trim();
      inner = f ? `\n${f.split('\n').map(l => (l ? ind + l : l)).join('\n')}\n${o.indent.repeat(depth)}` : '';
    } else inner = css;
  } else if (tag === 'script') inner = n.textContent;
  else inner = n.innerHTML;
  return `<${tag}${attrs(n)}>${inner}</${tag}>`;
}

/**
 * Serialize the children of `parent` as formatted (pretty) or minified HTML.
 * Pretty puts every block element on its own line and keeps runs of text and
 * inline elements together on one line, so the rendered page does not change.
 */
export function serializeChildren(parent, { pretty = true, min = false, indent = '  ', depth = 0, dropComments = true } = {}) {
  const o = { pretty: pretty && !min, min, indent, dropComments };
  return o.pretty ? serBlockChildren(parent, depth, o).join('\n') : serMinChildren(parent, o);
}

function groups(parent) {
  const out = [];
  let run = null;
  for (const c of kids(parent)) {
    if (c.nodeType !== 1 && c.nodeType !== 3 && c.nodeType !== 8) continue;
    if (isBlock(c)) { run = null; out.push({ block: c }); } else {
      if (!run) { run = { inline: [] }; out.push(run); }
      run.inline.push(c);
    }
  }
  return out;
}

function runToString(nodes, o) {
  let s = '';
  for (const n of nodes) s += serNodeInline(n, o);
  return s;
}

function serBlockChildren(parent, depth, o) {
  const lines = [];
  const ind = o.indent.repeat(depth);
  for (const g of groups(parent)) {
    if (g.inline) {
      const s = runToString(g.inline, o).trim();
      if (s) lines.push(ind + s);
    } else lines.push(serBlock(g.block, depth, o));
  }
  return lines;
}

function hasBlockChild(n) {
  for (const c of kids(n)) if (isBlock(c) && !(c.nodeType === 8 && !c.data.trim())) return true;
  return false;
}

function serBlock(n, depth, o) {
  const ind = o.indent.repeat(depth);
  if (n.nodeType === 8) return `${ind}<!--${n.data}-->`;
  const tag = n.localName;
  if (VOID.has(tag)) return `${ind}<${tag}${attrs(n)}>`;
  if (RAW.has(tag)) return ind + serRaw(n, o, depth);
  if (!hasBlockChild(n)) {
    const inner = serInline(n, o).trim();
    return `${ind}<${tag}${attrs(n)}>${inner}</${tag}>`;
  }
  const inner = serBlockChildren(n, depth + 1, o);
  return `${ind}<${tag}${attrs(n)}>\n${inner.join('\n')}\n${ind}</${tag}>`;
}

function serMinChildren(parent, o) {
  let s = '';
  const gs = groups(parent);
  for (const g of gs) {
    if (g.inline) s += runToString(g.inline, o).trim() ? collapseEdges(runToString(g.inline, o), g, gs) : '';
    else s += serMinBlock(g.block, o);
  }
  return s;
}

// In a minified run that sits between blocks, surrounding whitespace never renders.
function collapseEdges(s) { return s.trim(); }

function serMinBlock(n, o) {
  if (n.nodeType === 8) return isConditional(n) || !o.dropComments ? `<!--${n.data}-->` : '';
  const tag = n.localName;
  if (VOID.has(tag)) return `<${tag}${attrs(n)}>`;
  if (RAW.has(tag)) return serRaw(n, o, 0);
  if (!hasBlockChild(n)) return `<${tag}${attrs(n)}>${serInline(n, o).trim()}</${tag}>`;
  return `<${tag}${attrs(n)}>${serMinChildren(n, o)}</${tag}>`;
}

export function beautifyHtml(bodyHtml, opts = {}) {
  return serializeChildren(parseFragment(bodyHtml), { pretty: true, ...opts });
}

export function minifyHtml(bodyHtml, opts = {}) {
  return serializeChildren(parseFragment(bodyHtml), { min: true, ...opts });
}

export const byteLength = s => new TextEncoder().encode(s).length;

// ─── CSS parser ───────────────────────────────────────────────────────────────
// A small, forgiving CSS parser that keeps source positions, so edits can be
// spliced into the user's stylesheet without reformatting it.

const DECL_AT = new Set(['font-face', 'page', 'property', 'counter-style', 'viewport', 'font-feature-values', 'font-palette-values']);

export function parseCss(src) {
  src = String(src ?? '');
  const n = src.length;
  let i = 0;
  const ws = () => { while (i < n && /\s/.test(src[i])) i++; };
  const comment = () => {
    if (src[i] !== '/' || src[i + 1] !== '*') return null;
    const e = src.indexOf('*/', i + 2);
    const end = e < 0 ? n : e + 2;
    const node = { type: 'comment', text: src.slice(i, end), start: i, end };
    i = end;
    return node;
  };
  const read = stops => {
    const start = i;
    let depth = 0;
    while (i < n) {
      const c = src[i];
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '"' || c === "'") { i++; while (i < n && src[i] !== c && src[i] !== '\n') { if (src[i] === '\\') i++; i++; } i++; continue; }
      if (c === '\\') { i += 2; continue; }
      if (c === '(' || c === '[') depth++;
      else if ((c === ')' || c === ']') && depth) depth--;
      else if (!depth && stops.includes(c)) return [src.slice(start, i), c];
      i++;
    }
    return [src.slice(start, i), ''];
  };
  const atRule = () => {
    const start = i;
    const [pre, stop] = read('{;}');
    const m = pre.match(/^@([\w-]+)\s*([\s\S]*)$/) || [null, 'unknown', pre];
    const node = { type: 'at', name: m[1].toLowerCase(), prelude: m[2].trim(), start };
    if (stop === '{') {
      i++;
      node.open = i - 1;
      if (DECL_AT.has(node.name)) node.decls = decls(); else node.items = items(true);
      node.close = i - 1;
    } else if (stop === ';') i++;
    node.end = i;
    return node;
  };
  const rule = () => {
    const start = i;
    const [sel, stop] = read('{}');
    if (stop !== '{') { i = Math.min(n, i + 1); return sel.trim() ? { type: 'raw', text: sel.trim(), start, end: i } : null; }
    i++;
    const node = { type: 'rule', selector: sel.trim(), start, open: i - 1 };
    node.decls = decls();
    node.close = i - 1;
    node.end = i;
    return node;
  };
  function items(nested) {
    const out = [];
    for (;;) {
      ws();
      if (i >= n) return out;
      const c = comment();
      if (c) { out.push(c); continue; }
      if (src[i] === '}') { i++; if (nested) return out; continue; }
      if (src[i] === ';') { i++; continue; }
      const node = src[i] === '@' ? atRule() : rule();
      if (node) out.push(node);
    }
  }
  function decls() {
    const out = [];
    for (;;) {
      ws();
      if (i >= n) return out;
      const c = comment();
      if (c) { out.push(c); continue; }
      if (src[i] === '}') { i++; return out; }
      if (src[i] === ';') { i++; continue; }
      const start = i;
      const [text, stop] = read(';{}');
      if (stop === '{') { i = start; out.push(src[i] === '@' ? atRule() : rule()); continue; }
      const end = i;
      if (stop === ';') i++;
      const d = parseDecl(text);
      if (d) out.push({ ...d, start, end, semi: stop === ';' });
    }
  }
  return items(false);
}

function parseDecl(text) {
  const k = text.indexOf(':');
  if (k < 0) return text.trim() ? { type: 'raw', text: text.trim() } : null;
  let prop = text.slice(0, k).trim();
  if (!prop.startsWith('--')) prop = prop.toLowerCase();
  let value = text.slice(k + 1).trim();
  let important = false;
  const m = value.match(/\s*!\s*important\s*$/i);
  if (m) { important = true; value = value.slice(0, m.index).trim(); }
  return { type: 'decl', prop, value, important };
}

/** Parse a style attribute into [{prop, value, important}]. */
export function parseDecls(text) {
  const tree = parseCss(`x{${text ?? ''}}`);
  return (tree[0]?.decls || []).filter(d => d.type === 'decl');
}

/** Collapse whitespace outside strings. */
function squash(s) {
  let out = '', i = 0, sp = false;
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'") {
      const j = s.indexOf(c, i + 1);
      const e = j < 0 ? s.length : j + 1;
      if (sp && out) out += ' ';
      sp = false;
      out += s.slice(i, e); i = e; continue;
    }
    if (/\s/.test(c)) { sp = true; i++; continue; }
    if (sp && out) out += ' ';
    sp = false;
    out += c; i++;
  }
  return out;
}

const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

/** Split at top-level commas (not inside parentheses, brackets or strings). */
export function splitTop(s, sep = ',') {
  const out = [];
  let depth = 0, start = 0, q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === sep && !depth) { out.push(s.slice(start, i)); start = i + 1; }
  }
  out.push(s.slice(start));
  return out.map(x => x.trim()).filter(Boolean);
}

function minSelector(sel) {
  const s = squash(stripComments(sel));
  let out = '', depth = 0, q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { out += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; out += c; continue; }
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (!depth && '>+~,'.includes(c)) { out = out.replace(/ $/, '') + c; if (s[i + 1] === ' ') i++; continue; }
    out += c;
  }
  return out;
}

const minValue = v => squash(stripComments(v)).replace(/\s*,\s*/g, ',');

/** Readable CSS: one declaration per line, two-space indentation. */
export function formatCss(css, { indent = '  ' } = {}) {
  const tree = typeof css === 'string' ? parseCss(css) : css;
  const lines = [];
  const emit = (list, depth) => {
    const ind = indent.repeat(depth);
    list.forEach((it, k) => {
      if (depth === 0 && k > 0 && !(it.type === 'comment' && list[k - 1].type === 'comment')) lines.push('');
      if (it.type === 'comment') lines.push(ind + it.text.trim());
      else if (it.type === 'raw') lines.push(`${ind}${squash(it.text)};`);
      else if (it.type === 'decl') lines.push(`${ind}${it.prop}: ${squash(it.value)}${it.important ? ' !important' : ''};`);
      else if (it.type === 'rule') {
        const sels = splitTop(squash(stripComments(it.selector)));
        const body = it.decls.filter(d => d.type !== 'raw' || d.text);
        if (!body.length) { lines.push(`${ind}${sels.join(`,\n${ind}`)} {}`); return; }
        lines.push(`${ind}${sels.join(`,\n${ind}`)} {`);
        emit(body, depth + 1);
        lines.push(`${ind}}`);
      } else if (it.type === 'at') {
        const head = `${ind}@${it.name}${it.prelude ? ` ${squash(it.prelude)}` : ''}`;
        const body = it.items || it.decls;
        if (!body) { lines.push(`${head};`); return; }
        lines.push(`${head} {`);
        if (it.items) {
          // a blank line between the rules inside @media, like at the top level
          body.forEach((x, j) => { if (j > 0 && x.type === 'rule') lines.push(''); emit([x], depth + 1); });
        } else emit(body, depth + 1);
        lines.push(`${ind}}`);
      }
    });
  };
  emit(tree, 0);
  return `${lines.join('\n')}\n`;
}

/** Smallest equivalent CSS. Keeps /*! license comments. */
export function minifyCss(css) {
  const tree = typeof css === 'string' ? parseCss(css) : css;
  const out = list => {
    let s = '';
    for (const it of list) {
      if (it.type === 'comment') { if (it.text.startsWith('/*!')) s += it.text; continue; }
      if (it.type === 'raw') continue;
      if (it.type === 'decl') { s += `${it.prop}:${minValue(it.value)}${it.important ? '!important' : ''};`; continue; }
      if (it.type === 'rule') {
        const body = out(it.decls).replace(/;$/, '');
        if (body) s += `${minSelector(it.selector)}{${body}}`;
        continue;
      }
      if (it.type === 'at') {
        const head = `@${it.name}${it.prelude ? ` ${squash(stripComments(it.prelude)).replace(/\s*,\s*/g, ',')}` : ''}`;
        const body = it.items || it.decls;
        if (!body) { s += `${head};`; continue; }
        const inner = out(body).replace(/;$/, '');
        if (inner || it.name === 'font-face') s += `${head}{${inner}}`;
      }
    }
    return s;
  };
  return out(tree);
}

// ─── Editing CSS in place ─────────────────────────────────────────────────────

const normSel = s => minSelector(s);
const normMedia = s => squash(stripComments(s || '')).replace(/\(\s*/g, '(').replace(/\s*\)/g, ')').replace(/\s*:\s*/g, ': ').toLowerCase();

export const MEDIA = { tablet: '(max-width: 900px)', mobile: '(max-width: 600px)' };

/** Find a top-level rule (or one inside `@media media`) by selector. */
export function findRule(css, selector, media = null) {
  const tree = parseCss(css);
  let list = tree, host = null;
  if (media) {
    host = tree.find(x => x.type === 'at' && x.name === 'media' && normMedia(x.prelude) === normMedia(media) && x.items);
    if (!host) return { tree, rule: null, host: null };
    list = host.items;
  }
  const want = normSel(selector);
  const rule = [...list].reverse().find(x => x.type === 'rule' && normSel(x.selector) === want) || null;
  return { tree, rule, host };
}

/** Declarations of a rule as a plain object (last one wins). */
export function ruleDecls(css, selector, media = null) {
  const { rule } = findRule(css, selector, media);
  const o = {};
  for (const d of rule?.decls || []) if (d.type === 'decl') o[d.prop] = d.value + (d.important ? ' !important' : '');
  return o;
}

function lineIndent(css, pos) {
  const ls = css.lastIndexOf('\n', pos - 1) + 1;
  return css.slice(ls, pos).match(/^\s*/)[0];
}

/**
 * Set (or with an empty value, remove) one property in a rule, creating the
 * rule, and the @media block, when needed. Returns the new stylesheet.
 */
export function setRuleProp(css, selector, prop, value, media = null) {
  css = String(css ?? '');
  const { rule, host } = findRule(css, selector, media);
  value = String(value ?? '').trim();
  const decl = rule?.decls.filter(d => d.type === 'decl' && d.prop === prop).at(-1);
  if (decl) {
    if (!value) {
      // remove the declaration together with its line when it has one
      let s = decl.start, e = decl.semi ? decl.end + 1 : decl.end;
      const ls = css.lastIndexOf('\n', s - 1);
      if (/^\s*$/.test(css.slice(ls + 1, s)) && ls >= 0) s = ls;
      return css.slice(0, s) + css.slice(e);
    }
    return `${css.slice(0, decl.start)}${prop}: ${value}${css.slice(decl.end)}`;
  }
  if (!value) return css;
  if (rule) {
    const last = rule.decls.filter(d => d.type === 'decl').at(-1);
    let ind = last ? lineIndent(css, last.start) : `${lineIndent(css, rule.start)}  `;
    if (!ind && last) ind = ' ';
    if (last) {
      const at = last.semi ? last.end + 1 : last.end;
      const sep = last.semi ? '' : ';';
      const multiline = css.slice(rule.open, rule.close).includes('\n');
      return `${css.slice(0, at)}${sep}${multiline ? `\n${ind}` : ' '}${prop}: ${value};${css.slice(at)}`;
    }
    const closeInd = lineIndent(css, rule.start);
    const inner = css.slice(rule.open + 1, rule.close);
    const pre = /\S/.test(inner) ? inner.replace(/\s*$/, '') : '';
    return `${css.slice(0, rule.open + 1)}${pre}\n${closeInd}  ${prop}: ${value};\n${closeInd}${css.slice(rule.close)}`;
  }
  if (host) {
    const ind = `${lineIndent(css, host.start)}  `;
    const before = css.slice(0, host.close).replace(/\s*$/, '');
    return `${before}\n\n${ind}${selector} {\n${ind}  ${prop}: ${value};\n${ind}}\n${css.slice(host.close)}`;
  }
  const tail = css.replace(/\s*$/, '');
  const block = media
    ? `@media ${media} {\n  ${selector} {\n    ${prop}: ${value};\n  }\n}\n`
    : `${selector} {\n  ${prop}: ${value};\n}\n`;
  return `${tail}${tail ? '\n\n' : ''}${block}`;
}

/** Custom properties of the first :root rule, in order. */
export function rootVars(css) {
  const { rule } = findRule(css, ':root');
  return (rule?.decls || []).filter(d => d.type === 'decl' && d.prop.startsWith('--')).map(d => ({ name: d.prop, value: d.value }));
}

export const setRootVar = (css, name, value) => setRuleProp(css, ':root', name, value);

/** Does the stylesheet already contain a marked section such as "/* block: hero *\/"? */
export const hasSection = (css, id) => new RegExp(`/\\*\\s*block:\\s*${id}\\s*\\*/`).test(css || '');

// ─── CSS inliner (for e-mail) ─────────────────────────────────────────────────

const DYNAMIC = /::|:(hover|focus|focus-within|focus-visible|active|visited|link|target|checked|placeholder-shown|any-link|empty)\b/i;

export function specificity(sel) {
  let s = sel.replace(/"[^"]*"|'[^']*'/g, '').replace(/:(not|is|where)\(([^)]*)\)/g, (m, f, inner) => (f === 'where' ? ' ' : ` ${inner} `));
  const a = (s.match(/#[\w-]+/g) || []).length;
  const b = (s.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+(\([^)]*\))?/g) || []).length;
  s = s.replace(/#[\w-]+|\.[\w-]+|\[[^\]]*\]|:+[\w-]+(\([^)]*\))?/g, ' ');
  const c = (s.match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) || []).length;
  return a * 10000 + b * 100 + c;
}

function resolveVars(value, vars, depth = 0) {
  if (!value.includes('var(') || depth > 8) return value;
  return value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g, (m, name, fb) => {
    const v = vars[name] ?? (fb !== undefined ? fb.trim() : '');
    return resolveVars(v, vars, depth + 1);
  });
}

/**
 * Move the rules of every <style> element into style="" attributes, like e-mail
 * clients need. Hover rules, @media and @font-face stay in one <style> in the
 * head (unless keepMedia is false). CSS variables are resolved to values.
 * Returns { html, inlined, kept }.
 */
export function inlineDocument(html, { keepMedia = true, removeClasses = false, pretty = true } = {}) {
  const doc = parseDocument(html);
  const styles = [...doc.querySelectorAll('style')];
  const css = styles.map(s => s.textContent).join('\n');
  styles.forEach(s => s.remove());
  const tree = parseCss(css);
  const vars = {};
  for (const it of tree) if (it.type === 'rule' && splitTop(it.selector).some(s => s === ':root' || s === 'html')) for (const d of it.decls) if (d.type === 'decl' && d.prop.startsWith('--')) vars[d.prop] = d.value;
  const keep = [];
  const per = new Map();
  let order = 0, inlined = 0;
  for (const it of tree) {
    if (it.type === 'rule') {
      const kept = [];
      for (const sel of splitTop(it.selector)) {
        if (sel === ':root') continue;
        if (DYNAMIC.test(sel)) { kept.push(sel); continue; }
        let els;
        try { els = doc.querySelectorAll(sel); } catch { kept.push(sel); continue; }
        const spec = specificity(sel);
        order++;
        for (const elx of els) {
          if (!per.has(elx)) per.set(elx, new Map());
          const m = per.get(elx);
          for (const d of it.decls) {
            if (d.type !== 'decl' || d.prop.startsWith('--')) continue;
            const cur = m.get(d.prop);
            if (!cur || (d.important && !cur.important) || (d.important === cur.important && (spec > cur.spec || (spec === cur.spec && order >= cur.order)))) {
              m.delete(d.prop);
              m.set(d.prop, { value: d.value, important: d.important, spec, order });
            }
          }
          inlined++;
        }
      }
      if (kept.length) keep.push({ ...it, selector: kept.join(', ') });
    } else if (it.type === 'at' && keepMedia) keep.push(it);
  }
  for (const [elx, m] of per) {
    const inline = parseDecls(elx.getAttribute('style') || '');
    const final = new Map();
    for (const [p, d] of m) final.set(p, d);
    for (const d of inline) {
      const cur = final.get(d.prop);
      if (cur?.important && !d.important) continue;
      final.delete(d.prop);
      final.set(d.prop, { value: d.value, important: d.important });
    }
    const text = [...final].map(([p, d]) => `${p}: ${resolveVars(d.value, vars)}${d.important ? ' !important' : ''}`).join('; ');
    if (text) elx.setAttribute('style', text);
  }
  if (removeClasses) doc.querySelectorAll('[class]').forEach(e => e.removeAttribute('class'));
  // also resolve var() in the rules that stay
  const resolveTree = list => list.map(x => (x.type === 'decl' ? { ...x, value: resolveVars(x.value, vars) } : x.decls ? { ...x, decls: resolveTree(x.decls) } : x.items ? { ...x, items: resolveTree(x.items) } : x));
  const keptCss = keep.length ? formatCss(resolveTree(keep)) : '';
  if (keptCss.trim()) {
    const st = doc.createElement('style');
    st.textContent = keptCss;
    doc.head.append(st);
  }
  return { html: serializeDocument(doc, { pretty }), inlined, kept: keep.length };
}

/** A whole Document as text, with doctype. */
export function serializeDocument(doc, { pretty = true } = {}) {
  const html = doc.documentElement;
  const o = pretty ? { pretty: true } : { min: true };
  const head = serializeChildren(doc.head, { ...o, depth: 1 });
  const body = serializeChildren(doc.body, { ...o, depth: 1 });
  if (!pretty) return `<!DOCTYPE html><html${attrs(html)}><head>${head}</head><body${attrs(doc.body)}>${body}</body></html>`;
  return `<!DOCTYPE html>\n<html${attrs(html)}>\n<head>\n${head}\n</head>\n<body${attrs(doc.body)}>\n${body}\n</body>\n</html>\n`;
}

// ─── Cleaning pasted Word / Google Docs markup ────────────────────────────────

export const CLEAN_DEFAULTS = { office: true, comments: true, empty: true, styles: false, classes: false, scripts: false };

/** Remove the junk that word processors add. Returns { html, removed }. */
export function cleanHtml(bodyHtml, opts = {}) {
  const o = { ...CLEAN_DEFAULTS, ...opts };
  const body = parseFragment(bodyHtml);
  const doc = body.ownerDocument;
  let removed = 0;
  const unwrap = n => { n.replaceWith(...n.childNodes); removed++; };
  const all = () => [...body.querySelectorAll('*')];

  if (o.comments || o.office) {
    const walker = doc.createTreeWalker(body, NodeFilter.SHOW_COMMENT);
    const list = [];
    while (walker.nextNode()) list.push(walker.currentNode);
    for (const c of list) if (o.comments || /^\[if|endif|StartFragment|EndFragment/i.test(c.data.trim())) { c.remove(); removed++; }
  }
  if (o.scripts) body.querySelectorAll('script, noscript').forEach(n => { n.remove(); removed++; });
  if (o.office) {
    // elements that only matter to Word: <o:p>, <w:…>, <xml>, <meta>, <link>, <style> pasted into the body
    for (const n of all()) {
      if (!n.isConnected) continue;
      const tag = n.localName;
      if (tag.includes(':') || tag === 'xml' || tag === 'meta' || tag === 'link' || (tag === 'style' && /mso-|Mso/.test(n.textContent))) { n.remove(); removed++; }
    }
    for (const n of all()) {
      if (!n.isConnected) continue;
      // Google Docs wraps everything in <b style="font-weight:normal" id="docs-internal-guid-…">
      if (/^docs-internal-guid/.test(n.id)) { unwrap(n); continue; }
      const st = n.getAttribute('style') || '';
      if (n.localName === 'span' && st) {
        // keep the formatting the style meant, as real elements
        let inner = n;
        const wrap = tag => { const w = doc.createElement(tag); w.append(...inner.childNodes); inner.append(w); inner = w; };
        if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(st)) wrap('strong');
        if (/font-style\s*:\s*italic/i.test(st)) wrap('em');
        if (/text-decoration[^;]*underline/i.test(st)) wrap('u');
        if (/text-decoration[^;]*line-through/i.test(st)) wrap('s');
        if (/vertical-align\s*:\s*super/i.test(st)) wrap('sup');
        if (/vertical-align\s*:\s*sub/i.test(st)) wrap('sub');
      }
      if (st) {
        const kept = parseDecls(st).filter(d => !/^mso-|^-aw-|^tab-stops|^font-family$|^font-size$|^line-height$|^font-variant|^text-indent$|^white-space$|^background-color$|^color$|^font-weight$|^font-style$|^text-decoration|^vertical-align$|^margin|^padding|^font$/.test(d.prop) || !['span', 'p', 'li', 'b', 'i', 'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'strong', 'em', 'u', 'div', 'td', 'ul', 'ol', 'table', 'tr'].includes(n.localName));
        const text = kept.map(d => `${d.prop}: ${d.value}`).join('; ');
        if (text !== st) { if (text) n.setAttribute('style', text); else n.removeAttribute('style'); removed++; }
      }
      const cls = n.getAttribute('class');
      if (cls) {
        const keep = cls.split(/\s+/).filter(c => c && !/^Mso|^western$|^c\d+$|^gmail-|^Apple-/.test(c));
        if (keep.length !== cls.split(/\s+/).filter(Boolean).length) { if (keep.length) n.setAttribute('class', keep.join(' ')); else n.removeAttribute('class'); removed++; }
      }
      for (const a of [...n.attributes]) {
        if (/^(lang|dir|align|valign|width|height|border|cellpadding|cellspacing|v:shapes|data-mce-|aria-level|role)$/.test(a.name) && !['img', 'table', 'td', 'th', 'col', 'colgroup', 'iframe', 'video'].includes(n.localName) && a.name !== 'role') {
          n.removeAttribute(a.name); removed++;
        } else if (a.name.includes(':') || a.name.startsWith('data-mce-')) { n.removeAttribute(a.name); removed++; }
      }
      if (n.localName === 'font') { unwrap(n); continue; }
      if (n.localName === 'span' && !n.attributes.length) { unwrap(n); continue; }
      if (n.localName === 'b' && /font-weight\s*:\s*normal/.test(n.getAttribute('style') || '')) { unwrap(n); continue; }
    }
    // runs of &nbsp; that word processors use for spacing
    const tw = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    while (tw.nextNode()) {
      const t = tw.currentNode;
      if (t.parentNode.closest?.('pre, textarea')) continue;
      const v = t.data.replace(/ {2,}/g, m => ' '.repeat(m.length)).replace(/(\S) (\S)/g, '$1 $2');
      if (v !== t.data) t.data = v;
    }
    body.normalize();
  }
  if (o.styles) body.querySelectorAll('[style]').forEach(n => { n.removeAttribute('style'); removed++; });
  if (o.classes) body.querySelectorAll('[class], [id]').forEach(n => { n.removeAttribute('class'); n.removeAttribute('id'); removed++; });
  if (o.empty) {
    let again = true;
    while (again) {
      again = false;
      for (const n of [...body.querySelectorAll('span, b, i, strong, em, u, s, font, small, p, div, h1, h2, h3, h4, h5, h6, li, a:not([href]), sup, sub')]) {
        if (n.querySelector('img, br, hr, video, audio, iframe, svg, input, select, textarea, canvas, picture, object, embed')) continue;
        if (n.textContent.replace(/[\s ​]/g, '')) continue;
        if ((n.localName === 'div' || n.localName === 'p') && (n.id || n.className)) continue;
        if (n.localName === 'li' && n.parentElement?.children.length === 1) continue;
        n.remove(); removed++; again = true;
      }
    }
    for (const n of [...body.querySelectorAll('ul, ol')]) if (!n.children.length) { n.remove(); removed++; }
  }
  return { html: body.innerHTML, removed };
}

// ─── Import ───────────────────────────────────────────────────────────────────

export const slugify = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'page';

export function safeFilename(name, fallback = 'file') {
  const m = String(name || '').split(/[\\/]/).pop().match(/^(.*?)(\.[a-z0-9]{1,8})?$/i);
  const stem = slugify(m?.[1] || fallback) || fallback;
  return `${stem}${(m?.[2] || '').toLowerCase()}`;
}

export function uniqueName(name, taken) {
  if (!taken.has(name)) return name;
  const m = name.match(/^(.*?)(\.[^.]*)?$/);
  for (let k = 2; ; k++) { const n = `${m[1]}-${k}${m[2] || ''}`; if (!taken.has(n)) return n; }
}

const metaContent = (doc, sel) => doc.querySelector(sel)?.getAttribute('content') || '';

/**
 * Read an HTML document into { page, css, lang }. <style> elements in the head
 * become the site stylesheet; scripts and other head elements are kept and
 * written back on export.
 */
export function importHtml(text, filename = 'index.html', { linkedCss = {} } = {}) {
  const doc = parseDocument(text);
  const cssParts = [];
  const headExtra = [];
  const known = n => {
    const tag = n.localName;
    if (tag === 'title' || tag === 'base') return true;
    if (tag === 'meta') {
      const name = (n.getAttribute('name') || n.getAttribute('property') || '').toLowerCase();
      return n.hasAttribute('charset') || /^content-type$/i.test(n.getAttribute('http-equiv') || '') || ['viewport', 'description', 'og:title', 'og:description', 'og:image', 'og:type', 'twitter:card', 'generator'].includes(name);
    }
    if (tag === 'link') {
      const rel = (n.getAttribute('rel') || '').toLowerCase();
      if (/\bicon\b/.test(rel)) return true;
      if (rel === 'stylesheet') {
        const href = n.getAttribute('href') || '';
        if (linkedCss[normPath(href)] !== undefined) { cssParts.push(linkedCss[normPath(href)]); return true; }
      }
    }
    if (tag === 'style') { cssParts.push(n.textContent.replace(/^\s*\n/, '')); return true; }
    return false;
  };
  for (const n of [...doc.head.children]) if (!known(n)) headExtra.push(n.outerHTML);
  // a <style> at the very top of the body (pasted pages, e-mails) also counts as the site stylesheet
  for (const n of [...doc.body.children]) { if (n.localName !== 'style') break; cssParts.push(n.textContent); n.remove(); }
  const bodyAttrs = {};
  for (const a of doc.body.attributes) bodyAttrs[a.name] = a.value;
  const icon = doc.querySelector('link[rel~="icon" i]')?.getAttribute('href') || '';
  const page = {
    filename: safeFilename(filename, 'index').replace(/\.(htm|xhtml)$/i, '.html').replace(/^([^.]*)$/, '$1.html'),
    title: doc.title || '',
    meta: {
      description: metaContent(doc, 'meta[name="description" i]'),
      ogTitle: metaContent(doc, 'meta[property="og:title" i]'),
      ogDescription: metaContent(doc, 'meta[property="og:description" i]'),
      ogImage: metaContent(doc, 'meta[property="og:image" i]'),
      favicon: icon,
    },
    bodyHtml: doc.body.innerHTML.replace(/^\s*\n/, '').replace(/\s+$/, '\n'),
    bodyAttrs,
    headExtra,
  };
  const css = cssParts.map(s => s.trim()).filter(Boolean).join('\n\n');
  return { page, css: css ? `${css}\n` : '', lang: doc.documentElement.getAttribute('lang') || '' };
}

const normPath = p => String(p || '').replace(/^\.\//, '').replace(/[?#].*$/, '');
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', bmp: 'image/bmp', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', pdf: 'application/pdf', json: 'application/json', js: 'text/javascript', txt: 'text/plain' };
export const mimeOf = name => MIME[(name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

/** Point references to `from` paths at `assets/<name>` instead. */
export function rewriteRefs(text, map) {
  if (!map.size) return text;
  return text.replace(/(\b(?:src|href|poster|content|data)\s*=\s*)(["'])(.*?)\2|url\(\s*(["']?)(.*?)\4\s*\)|(\bsrcset\s*=\s*)(["'])(.*?)\7/gi, (m, pre, q, v, q2, u, sp, q3, ss) => {
    if (pre !== undefined) { const r = map.get(normPath(v)); return r ? `${pre}${q}${r}${q}` : m; }
    if (u !== undefined) { const r = map.get(normPath(u)); return r ? `url(${q2}${r}${q2})` : m; }
    const parts = ss.split(',').map(p => { const [url, ...rest] = p.trim().split(/\s+/); const r = map.get(normPath(url)); return [r || url, ...rest].join(' '); });
    return `${sp}${q3}${parts.join(', ')}${q3}`;
  });
}

/**
 * Read a static-site ZIP (as written by exportZip, or any folder of pages)
 * into { pages, css, assets: [{filename, mime, bytes}], lang }.
 */
export async function importZip(bytes) {
  const { unzipSync, strFromU8 } = await fflate();
  const files = unzipSync(bytes);
  let names = Object.keys(files).filter(n => !n.endsWith('/') && !/(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db)/.test(n));
  // one top-level folder around everything: strip it
  const tops = new Set(names.map(n => n.split('/')[0]));
  const prefix = tops.size === 1 && names.every(n => n.includes('/')) ? `${[...tops][0]}/` : '';
  const rel = n => n.slice(prefix.length);
  const htmlNames = names.filter(n => /\.html?$/i.test(n));
  if (!htmlNames.length) throw new Error('no-html');
  htmlNames.sort((a, b) => (rel(a) === 'index.html' ? -1 : rel(b) === 'index.html' ? 1 : 0));
  const linkedCss = {};
  for (const n of names) if (/\.css$/i.test(n)) linkedCss[rel(n)] = strFromU8(files[n]);
  // assets: every file that is not a page or stylesheet goes to assets/
  const taken = new Set();
  const map = new Map();
  const assets = [];
  for (const n of names) {
    if (/\.(html?|css)$/i.test(n)) continue;
    const r = rel(n);
    const filename = uniqueName(safeFilename(r.split('/').pop(), 'file'), taken);
    taken.add(filename);
    map.set(r, `assets/${filename}`);
    assets.push({ filename, mime: mimeOf(filename), bytes: files[n] });
  }
  const cssSeen = new Set();
  const cssOut = [];
  const pages = [];
  let lang = '';
  const usedNames = new Set();
  for (const n of htmlNames) {
    if (rel(n).includes('/')) continue; // pages in sub-folders would break relative links
    const text = rewriteRefs(strFromU8(files[n]), map);
    const res = importHtml(text, rel(n), { linkedCss: Object.fromEntries(Object.entries(linkedCss).map(([k, v]) => [k, rewriteRefs(v, map)])) });
    if (res.css && !cssSeen.has(res.css)) { cssSeen.add(res.css); cssOut.push(res.css.trim()); }
    res.page.filename = uniqueName(res.page.filename, usedNames);
    usedNames.add(res.page.filename);
    pages.push(res.page);
    lang ||= res.lang;
  }
  if (!pages.length) throw new Error('no-html');
  return { pages, css: cssOut.length ? `${cssOut.join('\n\n')}\n` : '', assets, lang };
}

// ─── Export ───────────────────────────────────────────────────────────────────

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replace assets/<name> references with other URLs (data: URLs, blob: URLs…). */
export function mapAssetRefs(text, urls) {
  if (!text || !urls || !Object.keys(urls).length) return text;
  const names = Object.keys(urls).sort((a, b) => b.length - a.length).map(escRe);
  const re = new RegExp(`(?:\\./)?assets/(${names.join('|')})(?=["')\\s,?#&]|$)`, 'g');
  return text.replace(re, (m, name) => urls[name] ?? m);
}

/**
 * Build one page as a complete HTML document.
 *   site: { pages, css, lang, kind }   page: one of site.pages
 *   css: 'link' (styles.css) | 'inline' (<style>) | 'none'
 *   assetUrls: { filename: url } to replace assets/<filename> references
 */
export function pageDocument(site, page, { css = 'link', pretty = true, assetUrls = null } = {}) {
  const m = page.meta || {};
  const head = [];
  head.push('<meta charset="utf-8">');
  head.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  if (site.kind === 'email') {
    head.push('<meta http-equiv="Content-Type" content="text/html; charset=utf-8">');
    head.push('<meta name="x-apple-disable-message-reformatting">');
  }
  head.push(`<title>${escText(page.title || '')}</title>`);
  if (m.description) head.push(`<meta name="description" content="${escAttr(m.description)}">`);
  if (site.kind !== 'email') {
    if (m.ogTitle || page.title) head.push(`<meta property="og:title" content="${escAttr(m.ogTitle || page.title)}">`);
    if (m.ogDescription || m.description) head.push(`<meta property="og:description" content="${escAttr(m.ogDescription || m.description)}">`);
    if (m.ogImage) {
      head.push(`<meta property="og:image" content="${escAttr(m.ogImage)}">`);
      head.push('<meta name="twitter:card" content="summary_large_image">');
    }
    head.push('<meta property="og:type" content="website">');
    if (m.favicon) head.push(`<link rel="icon" href="${escAttr(m.favicon)}"${/\.svg$/i.test(m.favicon) ? ' type="image/svg+xml"' : ''}>`);
  }
  for (const h of page.headExtra || []) head.push(h);
  let sheet = site.css || '';
  if (css === 'link' && sheet.trim()) head.push('<link rel="stylesheet" href="styles.css">');
  if (css === 'inline' && sheet.trim()) head.push(`<style>\n${pretty ? formatOrKeep(sheet) : minifyCss(sheet)}</style>`);
  const bodyAttrs = Object.entries(page.bodyAttrs || {}).map(([k, v]) => (v === '' && BOOLEAN.has(k) ? ` ${k}` : ` ${k}="${escAttr(v)}"`)).join('');
  const lang = site.lang || 'en';
  if (pretty === 'keep') {
    // the user's own body markup exactly as written; only the head is rebuilt
    const h = parseDocument(`<!DOCTYPE html><html><head>${head.join('')}</head><body></body></html>`);
    let out = `<!DOCTYPE html>\n<html lang="${escAttr(lang)}">\n<head>\n${serializeChildren(h.head, { pretty: true, depth: 1 })}\n</head>\n<body${bodyAttrs}>\n${(page.bodyHtml || '').replace(/^\n+|\s+$/g, '')}\n</body>\n</html>\n`;
    if (assetUrls) out = mapAssetRefs(out, assetUrls);
    return out;
  }
  let text = `<!DOCTYPE html><html lang="${escAttr(lang)}"><head>${head.join('')}</head><body${bodyAttrs}>${page.bodyHtml || ''}</body></html>`;
  const doc = parseDocument(text);
  text = serializeDocument(doc, { pretty });
  if (assetUrls) text = mapAssetRefs(text, assetUrls);
  return text;
}

// Keep the user's own CSS formatting when it is already readable; tidy one-line CSS.
function formatOrKeep(css) {
  const lines = css.split('\n').length;
  return lines < 3 && css.length > 200 ? formatCss(css) : `${css.trim()}\n`;
}

/** The stylesheet as written to styles.css. */
export function exportCss(site, { pretty = true } = {}) {
  const css = site.css || '';
  return pretty ? formatOrKeep(css) : minifyCss(css);
}

/** The e-mail version of a page: CSS inlined into style attributes. */
export function emailDocument(site, page, { pretty = true, keepMedia = true, assetUrls = null } = {}) {
  const full = pageDocument({ ...site, kind: 'email' }, page, { css: 'inline', pretty: true, assetUrls });
  return inlineDocument(full, { keepMedia, pretty });
}

/** Files of the static site: { 'index.html': string, 'styles.css': string, 'assets/x.png': Uint8Array }. */
export async function siteFiles(site, { pretty = true } = {}) {
  const files = {};
  for (const page of site.pages) files[page.filename] = pageDocument(site, page, { css: 'link', pretty });
  if ((site.css || '').trim()) files['styles.css'] = exportCss(site, { pretty });
  for (const a of site.assets || []) files[`assets/${a.filename}`] = new Uint8Array(await a.blob.arrayBuffer());
  return files;
}

export async function exportZip(site, opts = {}) {
  const { zipSync, strToU8 } = await fflate();
  const files = await siteFiles(site, opts);
  const z = {};
  const now = new Date();
  for (const [name, v] of Object.entries(files)) {
    const data = typeof v === 'string' ? strToU8(v) : v;
    const stored = /\.(png|jpe?g|gif|webp|avif|woff2?|mp4|webm|mp3|zip)$/i.test(name);
    z[name] = [data, { level: stored ? 0 : 9, mtime: now }];
  }
  return zipSync(z);
}

export async function blobToDataUrl(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(bin)}`;
}

/** One self-contained HTML file: CSS in <style>, images as data: URLs. */
export async function exportSingle(site, page, { pretty = true } = {}) {
  const urls = {};
  for (const a of site.assets || []) urls[a.filename] = await blobToDataUrl(a.blob);
  return pageDocument(site, page, { css: 'inline', pretty, assetUrls: urls });
}

// ─── Checks ───────────────────────────────────────────────────────────────────

/** Simple SEO and accessibility checks for one page. */
export function seoChecks(site, page) {
  const body = parseFragment(page.bodyHtml);
  const m = page.meta || {};
  const title = (page.title || '').trim();
  const desc = (m.description || '').trim();
  const h1 = body.querySelectorAll('h1').length;
  const imgs = [...body.querySelectorAll('img')];
  const noAlt = imgs.filter(i => !i.hasAttribute('alt')).length;
  const words = body.textContent.trim().split(/\s+/).filter(Boolean).length;
  const list = [];
  list.push(!title ? ['bad', 'The page has no title.'] : title.length < 15 ? ['warn', 'The title is short. Aim for 30 to 60 characters.'] : title.length > 60 ? ['warn', 'The title is long and may be cut off in search results (over 60 characters).'] : ['ok', 'The title has a good length.']);
  list.push(!desc ? ['bad', 'Add a meta description: it is the text shown under the title in search results.'] : desc.length < 70 ? ['warn', 'The description is short. Aim for 120 to 160 characters.'] : desc.length > 160 ? ['warn', 'The description is long and may be cut off (over 160 characters).'] : ['ok', 'The description has a good length.']);
  list.push(h1 === 1 ? ['ok', 'The page has exactly one main heading (h1).'] : h1 === 0 ? ['warn', 'The page has no main heading (h1).'] : ['warn', 'The page has {n} main headings (h1). One is best.', { n: h1 }]);
  list.push(noAlt ? ['warn', '{n} images have no alternative text (alt).', { n: noAlt }] : ['ok', 'Every image has alternative text.']);
  list.push(m.ogImage ? ['ok', 'A social sharing image is set.'] : ['warn', 'No social sharing image: links shared on social media will show no picture.']);
  list.push(m.favicon ? ['ok', 'A favicon is set.'] : ['warn', 'No favicon: browser tabs will show a blank icon.']);
  list.push(site.lang ? ['ok', 'The page language is set.'] : ['warn', 'The page language is not set.']);
  return { list, words, h1, images: imgs.length, noAlt };
}
