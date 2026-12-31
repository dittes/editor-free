// viewer.js
// The workspace: a sandboxed preview <iframe> (scripts never run while editing)
// framed at Desktop, Tablet or Mobile width, with hover outlines, a selection
// box with move / duplicate / delete buttons, drag to reorder, double-click to
// edit text in place, a DOM breadcrumb bar, and the HTML/CSS code editor for
// the Split and Code modes. Every change goes through doc.change().

import { state, emit, on, select } from './store.js';
import { el, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { VIEWPORTS } from './doc.js';
import { parseFragment, mapAssetRefs, VOID, formatCss, beautifyHtml } from './ops.js';
import { CodeEditor } from './code.js';
import { MISSING_IMG, isLocalRef } from './widgets.js';

let INERT_DOC = null;

// Safari runs none of the editor's own event listeners in a frame whose sandbox forbids scripts, so nothing
// could be clicked there. It gets a sandbox that allows them, and a policy that blocks the page's scripts instead.
const WEBKIT = /AppleWebKit/.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent);
const SANDBOX = WEBKIT ? 'allow-same-origin allow-scripts' : 'allow-same-origin';
const POLICY = WEBKIT ? `<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; frame-src 'none'">` : '';


const EDITOR_CSS = `
html.ws-edit a, html.ws-edit summary, html.ws-edit button, html.ws-edit label, html.ws-edit input[type=submit] { cursor: default; }
html.ws-edit img, html.ws-edit a { -webkit-user-drag: none; user-drag: none; }
html.ws-edit [data-ws-edit] { outline: 2px solid #ea580c !important; outline-offset: 3px; cursor: text !important; -webkit-user-modify: read-write; -webkit-user-select: text; user-select: text; }
html.ws-outlines body * { outline: 1px dashed rgba(234, 88, 12, .38); outline-offset: -1px; }
html.ws-outlines body [data-ws-edit] { outline: 2px solid #ea580c !important; }
html { scrollbar-width: thin; }
`;

// Elements whose text is edited in place on double-click.
const TEXTY = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'a', 'span', 'li', 'button', 'label', 'small', 'strong', 'em', 'b', 'i', 'u', 'blockquote', 'figcaption', 'summary', 'td', 'th', 'dt', 'dd', 'caption', 'cite', 'q', 'legend', 'mark', 'code', 'time', 'address', 'div', 'pre']);
const PHRASING = new Set(['a', 'abbr', 'b', 'br', 'cite', 'code', 'em', 'i', 'img', 'mark', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'wbr', 'del', 'ins', 'kbd', 'svg']);

/** Short label such as "section.hero" or "a#top". */
export function describeEl(n) {
  if (!n) return '';
  const tag = n.localName;
  if (n.id) return `${tag}#${n.id}`;
  const cls = [...(n.classList || [])].filter(c => !c.startsWith('ws-'));
  return cls.length ? `${tag}.${cls.slice(0, 2).join('.')}` : tag;
}

export class Viewer {
  constructor(root) {
    this.root = root;
    this.doc = null;
    this.ready = false;
    this.zoomMode = 'fit';
    this.zoom = 1;
    this.outlines = false;
    this.hover = null;
    this.shownHtml = null;   // the page HTML the preview shows (model text)
    this.shownCss = null;
    this.shownPage = null;
    this.codeTab = 'html';

    this.frame = el('iframe.vw-frame', { title: t('Page preview'), sandbox: SANDBOX, tabindex: '-1' });
    this.device = el('div.vw-device', this.frame);
    this.stage = el('div.vw-stage', this.device);
    this.hoverBox = el('div.vw-hover');
    this.selBox = el('div.vw-sel', el('div.vw-sel-label'));
    this.selBar = this.buildSelBar();
    this.textBar = this.buildTextBar();
    this.dropLine = el('div.vw-drop');
    this.overlay = el('div.vw-overlay', this.hoverBox, this.selBox, this.dropLine, this.selBar, this.textBar);
    this.catcher = el('div.vw-catcher');
    this.crumbs = el('div.vw-crumbs', { role: 'navigation', 'aria-label': t('Element path') });
    this.empty = el('div.vw-empty');
    this.visual = el('div.vw-visual', this.stage, this.overlay, this.catcher, this.empty, this.crumbs);

    this.code = new CodeEditor({ onInput: v => this.onCodeInput(v), onCaret: pos => this.onCodeCaret(pos), placeholder: t('HTML of this page') });
    this.codeTabs = el('div.code-tabs', { role: 'tablist' });
    this.codeInfo = el('div.code-info');
    this.codePane = el('div.vw-code', el('div.code-head', this.codeTabs, el('div.grow'), this.codeInfo,
      el('button.btn.sm', { 'data-tip': 'Format code', onclick: () => this.formatCode() }, el('span', { html: icon('format', 14) }), el('span', t('Format')))), this.code.root);
    this.split = el('div.vw-split');
    root.replaceChildren(this.visual, this.split, this.codePane);
    this.renderCodeTabs();

    this.frame.addEventListener('load', () => this.onFrameLoad());
    new ResizeObserver(() => this.layout()).observe(this.visual);
    this.initDrop();
    this.initSplitter();
    on('selection', () => this.onSelection());
  }

  // ─── Document ───────────────────────────────────────────────────────────────

  setDoc(doc) {
    this.finishEditing(false);
    this.doc?.removeEventListener('change', this.onChange);
    this.doc?.removeEventListener('page', this.onPage);
    this.doc = doc;
    this.hover = null;
    if (!doc) { this.frame.srcdoc = ''; this.ready = false; return; }
    this.onChange = e => this.sync(e.detail);
    this.onPage = () => this.loadPage();
    doc.addEventListener('change', this.onChange);
    doc.addEventListener('page', this.onPage);
    this.applyMode();
    this.loadPage();
  }

  get win() { return this.frame.contentWindow; }
  get fdoc() { return this.frame.contentDocument; }
  get body() { return this.fdoc?.body; }

  /** Write the current page into the iframe (a fresh document). */
  loadPage() {
    const d = this.doc;
    if (!d) return;
    this.finishEditing(false);
    select(null);
    this.ready = false;
    const p = d.page;
    const ext = (p.headExtra || []).filter(h => /^<link\b[^>]*rel=["']?stylesheet/i.test(h) && /href=["']?https?:/i.test(h)).join('');
    const quote = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const attrs = Object.entries(p.bodyAttrs || {}).map(([k, v]) => ` ${k}="${quote(v)}"`).join('');
    // Nothing from the opened file may get in front of POLICY unquoted: it would run before scripts are blocked.
    this.frame.srcdoc = `<!DOCTYPE html><html lang="${quote(d.lang || 'en')}" class="ws-edit"><head><meta charset="utf-8">${POLICY}<meta name="viewport" content="width=device-width, initial-scale=1">${ext}<style id="ws-site"></style><style id="ws-editor">${EDITOR_CSS}</style></head><body${attrs}></body></html>`;
    this.shownPage = p.id;
  }

  onFrameLoad() {
    const fd = this.fdoc;
    if (!fd || !this.doc || !fd.getElementById('ws-editor')) return;
    this.ready = true;
    this.shownHtml = null;
    this.shownCss = null;
    this.sync({});
    this.wireFrame();
    this.setOutlines(this.outlines);
    this.applyTool();
    this.layout();
    emit('pageload');
  }

  /** Bring the preview and code editor up to date with the model. */
  sync(detail = {}) {
    const d = this.doc;
    if (!d || !this.ready) return;
    if (this.shownPage !== d.page.id) { this.loadPage(); return; }
    const p = d.page;
    if (d.css !== this.shownCss) {
      this.fdoc.getElementById('ws-site').textContent = mapAssetRefs(d.css, d.assetUrlMap()).replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (m, q, u) => isLocalRef(u) ? 'url("data:,")' : m);
      this.shownCss = d.css;
    }
    if (p.bodyHtml !== this.shownHtml) {
      const path = state.selection ? this.pathOf(state.selection) : d.selectedPath;
      this.finishEditing(false);
      this.body.innerHTML = this.prepare(p.bodyHtml);
      this.shownHtml = p.bodyHtml;
      if (detail.select !== undefined) select(detail.select);
      else select(path ? this.elAt(path) : null);
    }
    // body attributes (class, style) belong to the page too
    const want = p.bodyAttrs || {};
    for (const a of [...this.body.attributes]) if (!(a.name in want)) this.body.removeAttribute(a.name);
    for (const [k, v] of Object.entries(want)) if (this.body.getAttribute(k) !== v) this.body.setAttribute(k, v);
    if (this.fdoc.documentElement.lang !== (d.lang || 'en')) this.fdoc.documentElement.lang = d.lang || 'en';
    this.refreshCode();
    this.updateOverlay();
    this.renderCrumbs();
    this.updateEmpty();
  }

  /** Model HTML → what the preview shows: assets as blob: URLs, scripts and handlers made inert. */
  prepare(html) {
    const body = parseFragment(mapAssetRefs(html, this.doc.assetUrlMap()));
    for (const s of body.querySelectorAll('script')) {
      s.setAttribute('data-ws-type', s.getAttribute('type') ?? '-');
      s.setAttribute('type', 'text/x-inert');
    }
    // Relative files that are not in the site's assets cannot load here (they would hit
    // the app's own server): show a placeholder and keep the original address.
    for (const n of body.querySelectorAll('img[src], source[src], video[src], audio[src], video[poster], img[srcset], source[srcset]')) {
      for (const name of ['src', 'poster', 'srcset']) {
        const val = n.getAttribute(name);
        if (val == null || !isLocalRef(val)) continue;
        n.setAttribute(`data-ws-${name}`, val);
        if (name === 'srcset') n.removeAttribute('srcset'); else n.setAttribute(name, MISSING_IMG);
      }
    }
    for (const n of body.querySelectorAll('*')) {
      for (const a of [...n.attributes]) {
        if (/^on/i.test(a.name)) { n.setAttribute(`data-ws-${a.name}`, a.value); n.removeAttribute(a.name); }
        if ((a.name === 'href' || a.name === 'src' || a.name === 'action') && /^\s*javascript:/i.test(a.value)) { n.setAttribute(`data-ws-${a.name}`, a.value); n.setAttribute(a.name, '#'); }
      }
    }
    return body.innerHTML;
  }

  /** The preview's body as clean model HTML (no editor attributes, assets as assets/… paths). */
  serialize(root = this.body) {
    // Copy into a document without a window, so restoring scripts and image
    // addresses on the copy never runs or loads anything.
    const clone = (INERT_DOC ||= document.implementation.createHTMLDocument('')).importNode(root, true);
    this.clean(clone);
    let html = clone.innerHTML;
    for (const a of this.doc.assets) html = html.split(this.doc.assetUrl(a)).join(`assets/${a.filename}`);
    return html;
  }

  clean(node) {
    const list = node.querySelectorAll ? [node, ...node.querySelectorAll('*')] : [];
    for (const n of list) {
      if (n.hasAttribute('data-ws-edit')) { n.removeAttribute('contenteditable'); n.removeAttribute('spellcheck'); }
      if (n.localName === 'script' && n.hasAttribute('data-ws-type')) {
        const tp = n.getAttribute('data-ws-type');
        if (tp === '-' || tp === '\uFFFD') n.removeAttribute('type'); else n.setAttribute('type', tp);
      }
      for (const a of [...n.attributes]) {
        if (!a.name.startsWith('data-ws-')) continue;
        const real = a.name.slice(8);
        if (real === 'src' || real === 'poster') { if (n.getAttribute(real) === MISSING_IMG || n.getAttribute(real) === '#') n.setAttribute(real, a.value); }
        else if (real === 'srcset') { if (!n.hasAttribute('srcset') && n.getAttribute('src') === MISSING_IMG) n.setAttribute(real, a.value); }
        else if (/^on/.test(real) || ['href', 'action'].includes(real)) n.setAttribute(real, a.value);
        if (a.name !== 'data-ws-mark') n.removeAttribute(a.name);
      }
    }
  }

  /** Clean outerHTML of one element (for copy and code positions). */
  outerHtml(n) {
    const wrap = this.fdoc.createElement('div');
    wrap.append(n.cloneNode(true));
    return this.serialize(wrap);
  }

  /**
   * Make an edit to the live preview and record it as one undo step:
   * fn changes the DOM, then the page HTML is read back from it.
   */
  commit(label, fn, opts = {}) {
    const d = this.doc;
    if (!d || !this.ready) return;
    d.change(label, () => {
      fn?.();
      this.readBack();
    }, opts);
  }

  readBack() {
    const p = this.doc.page;
    p.bodyHtml = this.serialize();
    this.shownHtml = p.bodyHtml;
    const attrs = {};
    for (const a of this.body.attributes) if (!a.name.startsWith('data-ws-') && a.name !== 'contenteditable') attrs[a.name] = a.value;
    p.bodyAttrs = attrs;
  }

  // ─── Paths ──────────────────────────────────────────────────────────────────

  pathOf(n) {
    if (!n || !this.body || !this.body.contains(n)) return null;
    const out = [];
    while (n && n !== this.body) { out.unshift([...n.parentElement.children].indexOf(n)); n = n.parentElement; }
    return out.join('.');
  }

  elAt(path) {
    if (path === null || path === undefined || !this.body) return null;
    if (path === '') return this.body;
    let n = this.body;
    for (const k of String(path).split('.')) { n = n?.children[+k]; if (!n) return null; }
    return n;
  }

  // ─── Iframe events ──────────────────────────────────────────────────────────

  wireFrame() {
    const fd = this.fdoc, win = this.win;
    const target = e => {
      let n = e.target;
      if (n?.nodeType === 3) n = n.parentElement;
      if (!n || n === fd.documentElement) return null;
      // inside inline SVG, pick the <svg> itself
      const svg = n.closest?.('svg');
      if (svg && svg !== n && svg.parentElement) n = svg;
      return n;
    };
    fd.addEventListener('pointermove', e => {
      if (state.tool !== 'select' || this.dragging) return;
      const n = target(e);
      if (n !== this.hover) { this.hover = n === fd.body ? null : n; this.updateOverlay(); }
    });
    fd.addEventListener('pointerleave', () => { this.hover = null; this.updateOverlay(); });
    // Safari on iPhone and iPad sends no click for a tap on plain text or a section: then the tap itself counts
    let touch = null, tapTimer = 0, touched = false;
    fd.addEventListener('pointerdown', e => { touched = e.pointerType === 'touch'; touch = touched && e.isPrimary ? { x: e.clientX, y: e.clientY, at: e.timeStamp } : null; }, true);
    fd.addEventListener('pointercancel', () => { touch = null; }, true);
    fd.addEventListener('pointerup', e => {
      const from = touch;
      touch = null;
      if (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10 || e.timeStamp - from.at > 500) return;
      const tap = { target: e.target, clientX: e.clientX, clientY: e.clientY, preventDefault() {} };
      clearTimeout(tapTimer);
      tapTimer = setTimeout(() => click(tap), 150);
    }, true);
    fd.addEventListener('click', e => { clearTimeout(tapTimer); click(e); }, true);
    const click = e => {
      const n = target(e);
      if (state.tool === 'preview') return this.previewClick(e, n);
      if (state.editing && state.editing.contains(n)) return;
      e.preventDefault();
      if (state.editing) this.finishEditing();
      if (!n || n === fd.body) { select(null); return; }
      // a second tap on a selected text element starts editing (handy on touch screens)
      if (n === state.selection && touched && this.canEditText(n)) { this.startEditing(n, e); return; }
      select(n);
    };
    fd.addEventListener('dblclick', e => {
      if (state.tool !== 'select') return;
      const n = target(e);
      if (!n || n === fd.body) return;
      e.preventDefault();
      if (n.localName === 'img') { emit('replaceImage', n); return; }
      const t_ = this.textTarget(n);
      if (t_) this.startEditing(t_, e);
    }, true);
    fd.addEventListener('submit', e => e.preventDefault(), true);
    fd.addEventListener('contextmenu', e => {
      if (state.tool !== 'select' || state.editing) return;
      e.preventDefault();
      const n = target(e);
      if (n && n !== fd.body) select(n);
      const r = this.frame.getBoundingClientRect();
      emit('elmenu', { x: r.left + e.clientX * this.zoom, y: r.top + e.clientY * this.zoom });
    });
    fd.addEventListener('keydown', e => {
      if (state.editing) {
        if (e.key === 'Escape' || e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !(e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          const n = state.editing;
          this.finishEditing();
          select(n);
          this.frame.focus();
          return;
        }
        if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); fd.execCommand('insertLineBreak'); return; }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); this.textCommand('link'); return; }
      }
      emit('framekey', e);
    });
    fd.addEventListener('paste', e => {
      if (!state.editing) { emit('framepaste', e); return; }
      e.preventDefault();
      const text = e.clipboardData.getData('text/plain');
      fd.execCommand('insertText', false, text);
    });
    fd.addEventListener('input', () => { if (state.editing) { this.positionTextBar(); this.onTyping?.(); } });
    fd.addEventListener('selectionchange', () => { if (state.editing) this.updateTextBar(); });
    win.addEventListener('scroll', () => this.updateOverlay(), { passive: true });
    new win.ResizeObserver(() => this.updateOverlay()).observe(fd.body);
    fd.addEventListener('load', () => this.updateOverlay(), true); // images
    fd.addEventListener('focusout', e => { if (state.editing && e.target === state.editing && !this.keepEditing) setTimeout(() => { if (state.editing === e.target && !this.keepEditing) this.finishEditing(); }, 0); });
  }

  previewClick(e, n) {
    const a = n?.closest?.('a[href]');
    e.preventDefault();
    if (!a) return;
    const href = a.getAttribute('href');
    if (href.startsWith('#')) { this.fdoc.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ behavior: 'smooth' }); return; }
    const page = this.doc.pageByFilename(href.replace(/^\.\//, '').replace(/[?#].*$/, ''));
    if (page) { this.doc.setActivePage(page.id); return; }
    if (/^(https?:|mailto:|tel:)/i.test(href)) window.open(href, '_blank', 'noopener');
  }

  // ─── Selection & overlay ────────────────────────────────────────────────────

  onSelection() {
    const n = state.selection;
    if (this.doc) this.doc.selectedPath = n ? this.pathOf(n) : null;
    if (state.editing && n !== state.editing) this.finishEditing();
    this.updateOverlay();
    this.renderCrumbs();
    this.markCode();
    if (n && n !== this.body && this.ready) this.revealSelection();
  }

  revealSelection() {
    const n = state.selection;
    if (!n?.getBoundingClientRect) return;
    const r = n.getBoundingClientRect();
    const h = this.win.innerHeight;
    if (r.bottom < 40 || r.top > h - 40) n.scrollIntoView({ block: r.height > h * 0.8 ? 'start' : 'center' });
  }

  /** Convert a rect inside the iframe to overlay coordinates. */
  toOverlay(r) {
    const fr = this.frame.getBoundingClientRect(), vr = this.visual.getBoundingClientRect();
    const z = this.zoom;
    return { x: fr.left - vr.left + r.left * z, y: fr.top - vr.top + r.top * z, w: r.width * z, h: r.height * z, fr: { x: fr.left - vr.left, y: fr.top - vr.top, w: fr.width, h: fr.height } };
  }

  updateOverlay() {
    cancelAnimationFrame(this.ovRaf);
    this.ovRaf = requestAnimationFrame(() => this.drawOverlay());
  }

  drawOverlay() {
    const place = (box, n, show) => {
      if (!show || !n?.isConnected || !this.ready) { box.style.display = 'none'; return null; }
      const r = this.toOverlay(n.getBoundingClientRect());
      // clamp to the visible frame
      const x1 = Math.max(r.x, r.fr.x), y1 = Math.max(r.y, r.fr.y);
      const x2 = Math.min(r.x + r.w, r.fr.x + r.fr.w), y2 = Math.min(r.y + r.h, r.fr.y + r.fr.h);
      if (x2 <= x1 - 1 || y2 <= y1 - 1) { box.style.display = 'none'; return null; }
      Object.assign(box.style, { display: 'block', left: `${r.x}px`, top: `${r.y}px`, width: `${Math.max(r.w, 1)}px`, height: `${Math.max(r.h, 1)}px` });
      return r;
    };
    const sel = state.selection;
    const editMode = state.tool === 'select';
    place(this.hoverBox, this.hover, editMode && this.hover && this.hover !== sel && !this.dragging);
    const r = place(this.selBox, sel, editMode && sel && sel !== this.body);
    this.selBox.classList.toggle('editing', !!state.editing);
    if (r) {
      this.selBox.firstChild.textContent = describeEl(sel);
      this.selBox.classList.toggle('label-in', r.y - r.fr.y < 22);
      const showBar = !state.editing;
      this.selBar.style.display = showBar ? 'flex' : 'none';
      if (showBar) {
        const bw = this.selBar.offsetWidth || 180, bh = this.selBar.offsetHeight || 28;
        let x = r.x + r.w - bw, y = r.y - bh - 4;
        if (y < r.fr.y + 2) y = Math.min(r.y + r.h + 4, r.fr.y + r.fr.h - bh - 2);
        if (y > r.fr.y + r.fr.h - bh - 2 || y < r.fr.y) y = Math.max(r.fr.y + 4, r.y + 4);
        x = Math.max(r.fr.x + 2, Math.min(x, r.fr.x + r.fr.w - bw - 2));
        Object.assign(this.selBar.style, { left: `${x}px`, top: `${y}px` });
        const sib = this.siblings(sel);
        const i = sib.indexOf(sel);
        this.selBar.querySelector('[data-a="up"]').disabled = i <= 0;
        this.selBar.querySelector('[data-a="down"]').disabled = i < 0 || i >= sib.length - 1;
        this.selBar.querySelector('[data-a="parent"]').disabled = !sel.parentElement || sel.parentElement === this.fdoc.documentElement;
      }
    } else this.selBar.style.display = 'none';
    if (state.editing) this.positionTextBar(); else this.textBar.style.display = 'none';
  }

  siblings(n) { return n?.parentElement ? [...n.parentElement.children].filter(c => c.localName !== 'script' && c.localName !== 'style') : []; }

  buildSelBar() {
    const b = (a, ic, tip, key, fn) => el('button.vw-sb-btn', { type: 'button', dataset: { a }, 'data-tip': tip, 'data-key': key || null, 'aria-label': t(tip), html: icon(ic, 15), onclick: e => { e.stopPropagation(); fn(); } });
    const grip = el('button.vw-sb-btn.grip', { type: 'button', dataset: { a: 'drag' }, 'data-tip': 'Drag to move', 'aria-label': t('Drag to move'), html: icon('drag', 15) });
    grip.addEventListener('pointerdown', e => this.startDrag(e));
    return el('div.vw-selbar', grip,
      b('up', 'arrowUp', 'Move up', 'Alt+↑', () => emit('action', 'moveUp')),
      b('down', 'arrowDown', 'Move down', 'Alt+↓', () => emit('action', 'moveDown')),
      b('parent', 'parent', 'Select parent', 'Escape', () => emit('action', 'selectParent')),
      b('dup', 'duplicate', 'Duplicate', 'Mod+D', () => emit('action', 'duplicate')),
      b('del', 'trash', 'Delete', 'Delete', () => emit('action', 'delete')));
  }

  renderCrumbs() {
    const n = state.selection;
    const chain = [];
    for (let x = n; x && x !== this.fdoc?.documentElement; x = x.parentElement) chain.unshift(x);
    if (!n && this.body) chain.push(this.body);
    const items = chain.map((x, k) => {
      const b = el(`button.crumb${x === n ? '.on' : ''}`, { type: 'button', onclick: () => select(x === this.body && !n ? null : x) }, describeEl(x));
      b.addEventListener('pointerenter', () => { this.hover = x === this.body ? null : x; this.updateOverlay(); });
      b.addEventListener('pointerleave', () => { this.hover = null; this.updateOverlay(); });
      return k ? [el('span.crumb-sep', { html: icon('chevronRight', 11) }), b] : [b];
    }).flat();
    if (!n) items.push(el('span.crumb-hint', t('Click an element to select it · double-click text to edit')));
    this.crumbs.replaceChildren(...items);
  }

  updateEmpty() {
    const empty = this.ready && !this.body.children.length && !this.body.textContent.trim();
    this.empty.classList.toggle('show', !!empty && this.doc?.viewMode !== 'code');
    if (empty) this.empty.replaceChildren(el('div', { html: icon('blocks', 34) }), el('strong', t('This page is empty')), el('span', t('Add sections from the Blocks panel, or switch to Code and paste HTML.')),
      el('button.btn.primary', { onclick: () => emit('showBlocks') }, t('Add a block')));
  }

  // ─── Text editing ───────────────────────────────────────────────────────────

  canEditText(n) {
    if (!n || VOID.has(n.localName) || n.localName === 'svg' || n.closest('svg')) return false;
    if (!n.textContent.trim() && !['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'td', 'th', 'span', 'a', 'button', 'blockquote', 'figcaption', 'summary', 'label'].includes(n.localName)) return false;
    return TEXTY.has(n.localName) || [...n.childNodes].every(c => c.nodeType === 3 || (c.nodeType === 1 && PHRASING.has(c.localName)));
  }

  /** The element to edit for a double-click on n: n itself if it holds text, otherwise nothing. */
  textTarget(n) {
    for (let x = n; x && x !== this.body; x = x.parentElement) {
      if (!this.canEditText(x)) continue;
      // edit whole blocks of text, not a single <strong> inside a paragraph
      if (PHRASING.has(x.localName) && x.localName !== 'a' && x.parentElement && this.canEditText(x.parentElement) && x.parentElement !== this.body) continue;
      // a <div> that holds other blocks is a container, not text
      if ([...x.children].some(c => !PHRASING.has(c.localName))) return null;
      return x;
    }
    return null;
  }

  startEditing(n, e) {
    if (!n || state.editing === n) return;
    this.finishEditing();
    if (n.isContentEditable) return;
    select(n);
    state.editing = n;
    this.editBefore = n.innerHTML;
    n.setAttribute('data-ws-edit', '');
    n.setAttribute('contenteditable', 'true');
    n.setAttribute('spellcheck', 'true');
    n.focus({ preventScroll: true });
    const sel = this.win.getSelection();
    const range = e && this.fdoc.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (range && n.contains(range.startContainer)) { sel.removeAllRanges(); sel.addRange(range); } else {
      const r = this.fdoc.createRange(); r.selectNodeContents(n); sel.removeAllRanges(); sel.addRange(r);
    }
    this.updateOverlay();
    this.updateTextBar();
    emit('editing', n);
  }

  finishEditing(commit = true) {
    const n = state.editing;
    if (!n) return;
    state.editing = null;
    const changed = n.innerHTML !== this.editBefore;
    n.removeAttribute('contenteditable'); n.removeAttribute('spellcheck'); n.removeAttribute('data-ws-edit');
    this.win?.getSelection()?.removeAllRanges();
    if (commit && changed && n.isConnected) this.commit('Edit text', () => {});
    this.textBar.style.display = 'none';
    this.updateOverlay();
    emit('editing', null);
  }

  buildTextBar() {
    const b = (cmd, ic, tip, key) => el('button.vw-sb-btn', { type: 'button', dataset: { cmd }, 'data-tip': tip, 'data-key': key || null, 'aria-label': t(tip), html: icon(ic, 15) });
    const bar = el('div.vw-textbar',
      b('bold', 'bold', 'Bold', 'Mod+B'), b('italic', 'italic', 'Italic', 'Mod+I'), b('underline', 'underline', 'Underline', 'Mod+U'),
      el('div.vw-tb-sep'), b('link', 'link', 'Link', 'Mod+K'), b('unlink', 'unlink', 'Remove link'), b('removeFormat', 'clearFormat', 'Clear formatting'),
      el('div.vw-tb-sep'), b('done', 'check', 'Done', 'Enter'));
    // keep the text selection in the iframe while clicking these buttons
    bar.addEventListener('pointerdown', e => { e.preventDefault(); this.keepEditing = true; setTimeout(() => { this.keepEditing = false; }, 400); });
    bar.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (btn) this.textCommand(btn.dataset.cmd);
    });
    return bar;
  }

  async textCommand(cmd) {
    const fd = this.fdoc;
    if (!state.editing) return;
    if (cmd === 'done') { const n = state.editing; this.finishEditing(); select(n); return; }
    if (cmd === 'link') {
      this.keepEditing = true;
      const sel = this.win.getSelection();
      const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      const cur = range?.startContainer?.parentElement?.closest?.('a');
      const { promptDialog } = await import('./ui.js');
      const url = await promptDialog('Link', 'Web address, page or #section', cur?.getAttribute('href') || 'https://');
      this.keepEditing = false;
      if (!state.editing) return;
      state.editing.focus({ preventScroll: true });
      if (range) { sel.removeAllRanges(); sel.addRange(range); }
      if (url && url !== 'https://') {
        if (cur && range?.collapsed) cur.setAttribute('href', url);
        else if (range?.collapsed) fd.execCommand('insertHTML', false, `<a href="${url.replace(/"/g, '&quot;')}">${url.replace(/</g, '&lt;')}</a>`);
        else fd.execCommand('createLink', false, url);
      }
      this.updateTextBar();
      return;
    }
    fd.execCommand(cmd);
    this.updateTextBar();
  }

  updateTextBar() {
    if (!state.editing) return;
    const fd = this.fdoc;
    for (const b of this.textBar.querySelectorAll('[data-cmd]')) {
      const c = b.dataset.cmd;
      if (['bold', 'italic', 'underline'].includes(c)) b.classList.toggle('on', fd.queryCommandState(c));
    }
    this.positionTextBar();
  }

  positionTextBar() {
    const n = state.editing;
    if (!n?.isConnected) { this.textBar.style.display = 'none'; return; }
    const r = this.toOverlay(n.getBoundingClientRect());
    this.textBar.style.display = 'flex';
    const bw = this.textBar.offsetWidth, bh = this.textBar.offsetHeight;
    let y = r.y - bh - 10;
    if (y < r.fr.y + 2) y = Math.min(r.y + r.h + 10, r.fr.y + r.fr.h - bh - 4);
    const x = Math.max(r.fr.x + 4, Math.min(r.x, r.fr.x + r.fr.w - bw - 4));
    Object.assign(this.textBar.style, { left: `${x}px`, top: `${y}px` });
  }

  // ─── Inserting and moving elements ──────────────────────────────────────────

  /** The element that holds the page's sections (body, or the e-mail card). */
  container() {
    if (this.doc.kind === 'email') return this.body.querySelector('td.card') || this.body;
    return this.body;
  }

  /** Top-level section that contains n (a child of the container). */
  sectionOf(n) {
    const c = this.container();
    while (n && n.parentElement && n.parentElement !== c) n = n.parentElement;
    return n && n.parentElement === c ? n : null;
  }

  /**
   * Insert HTML. where: { ref, pos: 'before' | 'after' | 'inside' } or nothing for
   * "after the selected section, or before the footer, or at the end".
   */
  insertHtml(html, label, where = null, { section = true } = {}) {
    const c = this.container();
    let ref = where?.ref || null, pos = where?.pos || 'after';
    if (!where) {
      const sel = state.selection && state.selection !== this.body ? state.selection : null;
      if (section) {
        ref = sel ? this.sectionOf(sel) : null;
        if (!ref) {
          const kids = [...c.children].filter(k => k.localName !== 'script' && k.localName !== 'style');
          const last = kids.at(-1);
          if (last && (last.localName === 'footer' || /footer/.test(last.className))) { ref = last; pos = 'before'; } else if (last) { ref = last; pos = 'after'; } else { ref = c; pos = 'inside'; }
        }
      } else if (sel) {
        if (/^(section|div|main|article|header|footer|aside|nav|form|td|li|figure|ul|ol)$/.test(sel.localName) && !this.canEditText(sel) && !['ul', 'ol'].includes(sel.localName)) {
          const inner = sel.querySelector(':scope > .container, :scope > [class*="inner"]') || sel;
          ref = inner; pos = 'inside';
        } else { ref = sel; pos = 'after'; }
      } else { ref = this.sectionOf(c.lastElementChild) || c; pos = ref === c ? 'inside' : 'after'; }
    }
    const tmp = this.fdoc.createElement('template');
    tmp.innerHTML = this.prepare(html);
    const nodes = [...tmp.content.children];
    if (!nodes.length) return null;
    this.commit(label, () => {
      const frag = this.fdoc.createDocumentFragment();
      for (const nd of nodes) frag.append('\n', nd);
      frag.append('\n');
      if (pos === 'inside') ref.append(frag);
      else if (pos === 'before') ref.before(frag);
      else ref.after(frag);
    });
    select(nodes[0]);
    nodes[0].scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    return nodes[0];
  }

  move(n, dir) {
    const sib = this.siblings(n);
    const i = sib.indexOf(n);
    const other = sib[i + dir];
    if (!other) return;
    this.commit(dir < 0 ? 'Move up' : 'Move down', () => { if (dir < 0) other.before(n); else other.after(n); });
    select(n);
  }

  // Drag the grip of the selection bar to move an element among its siblings.
  startDrag(e) {
    const n = state.selection;
    if (!n || !n.parentElement || e.button !== 0) return;
    e.preventDefault();
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    this.dragging = true;
    this.visual.classList.add('dragging-el');
    let target = null;
    const move = ev => {
      target = this.dropTarget(ev.clientX, ev.clientY, n);
      this.showDropLine(target);
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      this.dragging = false;
      this.visual.classList.remove('dragging-el');
      this.dropLine.style.display = 'none';
      if (target && !(target.ref === n) && !(target.pos === 'after' && target.ref.nextElementSibling === n) && !(target.pos === 'before' && target.ref.previousElementSibling === n)) {
        this.commit('Move element', () => { if (target.pos === 'before') target.ref.before(n); else target.ref.after(n); });
        select(n);
      }
      this.updateOverlay();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  }

  /** Where among n's siblings (or among the page sections when n is null) a drop at a screen point lands. */
  dropTarget(cx, cy, n = null) {
    const fr = this.frame.getBoundingClientRect();
    const x = (cx - fr.left) / this.zoom, y = (cy - fr.top) / this.zoom;
    const list = n ? this.siblings(n) : [...this.container().children].filter(k => k.localName !== 'script' && k.localName !== 'style');
    if (!list.length) return n ? null : { ref: this.container(), pos: 'inside', axis: 'y' };
    const rects = list.map(k => k.getBoundingClientRect());
    // a row of items (flex row or grid) is ordered left to right
    const horizontal = rects.length > 1 && Math.abs(rects[0].top - rects[1].top) < 4 && rects[1].left > rects[0].left;
    let best = null, bestD = Infinity;
    list.forEach((k, i) => {
      const r = rects[i];
      const mid = horizontal ? r.left + r.width / 2 : r.top + r.height / 2;
      const p = horizontal ? x : y;
      const d = horizontal ? Math.abs(y - (r.top + r.height / 2)) * 3 + Math.min(Math.abs(p - r.left), Math.abs(p - r.right)) : Math.min(Math.abs(p - r.top), Math.abs(p - r.bottom));
      if (d < bestD) { bestD = d; best = { ref: k, pos: p < mid ? 'before' : 'after', axis: horizontal ? 'x' : 'y' }; }
    });
    return best;
  }

  showDropLine(tg) {
    if (!tg) { this.dropLine.style.display = 'none'; return; }
    const r = tg.pos === 'inside' ? this.toOverlay(tg.ref.getBoundingClientRect()) : this.toOverlay(tg.ref.getBoundingClientRect());
    const s = this.dropLine.style;
    s.display = 'block';
    if (tg.pos === 'inside') Object.assign(s, { left: `${r.x}px`, top: `${r.y + 6}px`, width: `${r.w}px`, height: '3px' });
    else if (tg.axis === 'x') Object.assign(s, { left: `${(tg.pos === 'before' ? r.x : r.x + r.w) - 1.5}px`, top: `${r.y}px`, width: '3px', height: `${r.h}px` });
    else Object.assign(s, { left: `${r.x}px`, top: `${(tg.pos === 'before' ? r.y : r.y + r.h) - 1.5}px`, width: `${r.w}px`, height: '3px' });
  }

  // Blocks dragged from the sidebar: a transparent layer over the preview catches the drop.
  initDrop() {
    const isBlock = e => [...(e.dataTransfer?.types || [])].includes('text/x-ws-block');
    document.addEventListener('dragstart', e => { if (isBlock(e)) this.visual.classList.add('block-drag'); });
    document.addEventListener('dragend', () => { this.visual.classList.remove('block-drag'); this.dropLine.style.display = 'none'; });
    this.catcher.addEventListener('dragover', e => {
      if (!isBlock(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      this.dropAt = this.dropTarget(e.clientX, e.clientY);
      this.showDropLine(this.dropAt);
    });
    this.catcher.addEventListener('dragleave', () => { this.dropLine.style.display = 'none'; });
    this.catcher.addEventListener('drop', e => {
      if (!isBlock(e)) return;
      e.preventDefault();
      this.visual.classList.remove('block-drag');
      this.dropLine.style.display = 'none';
      emit('dropBlock', { id: e.dataTransfer.getData('text/x-ws-block'), where: this.dropAt });
    });
  }

  // ─── Modes, viewports and zoom ──────────────────────────────────────────────

  applyMode() {
    const d = this.doc;
    if (!d) return;
    this.root.dataset.mode = d.viewMode;
    this.root.dataset.viewport = d.viewport;
    this.refreshCode(true);
    this.layout();
    this.updateEmpty();
  }

  setViewMode(mode) {
    if (!this.doc) return;
    this.finishEditing();
    this.doc.viewMode = mode;
    this.applyMode();
    emit('viewmode', mode);
    if (mode !== 'visual') requestAnimationFrame(() => this.markCode());
  }

  setViewport(vp) {
    if (!this.doc) return;
    this.doc.viewport = vp;
    this.zoomMode = 'fit';
    this.applyMode();
    emit('viewport', vp);
  }

  layout() {
    const d = this.doc;
    if (!d || !this.visual.clientWidth) return;   // hidden (code view): keep the last zoom
    const vw = VIEWPORTS[d.viewport] || 1280;
    const pad = document.body.classList.contains('mobile') ? 8 : 24;
    const crumbH = this.crumbs.offsetHeight || 0;
    const aw = Math.max(50, this.visual.clientWidth - pad * 2), ah = Math.max(50, this.visual.clientHeight - crumbH - pad * 2);
    const fit = Math.min(1, aw / vw);
    this.zoom = this.zoomMode === 'fit' ? fit : this.zoom;
    const z = this.zoom;
    const fh = Math.max(200, ah / z);
    Object.assign(this.frame.style, { width: `${vw}px`, height: `${fh}px`, transform: `scale(${z})` });
    Object.assign(this.device.style, { width: `${vw * z}px`, height: `${fh * z}px` });
    this.stage.style.padding = `${pad}px`;
    this.stage.style.bottom = `${crumbH}px`;
    this.stage.classList.toggle('overflow', vw * z > aw + 1);
    emit('zoom', z);
    this.updateOverlay();
  }

  zoomTo(z) { this.zoomMode = 'custom'; this.zoom = Math.max(0.1, Math.min(2, z)); this.layout(); }
  zoomStep(dir) { const steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2]; const cur = this.zoom; const next = dir > 0 ? steps.find(s => s > cur + 0.001) : [...steps].reverse().find(s => s < cur - 0.001); if (next) this.zoomTo(next); }
  fit() { this.zoomMode = 'fit'; this.layout(); }

  setOutlines(on_) {
    this.outlines = on_;
    this.fdoc?.documentElement.classList.toggle('ws-outlines', on_);
  }

  applyTool() {
    const editMode = state.tool === 'select';
    this.root.dataset.tool = state.tool;
    if (!editMode) this.finishEditing();
    this.fdoc?.documentElement.classList.toggle('ws-edit', editMode);
    this.updateOverlay();
  }

  // ─── Code editor ────────────────────────────────────────────────────────────

  renderCodeTabs() {
    const tab = (id, label) => el(`button.code-tab${this.codeTab === id ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(this.codeTab === id), onclick: () => { this.codeTab = id; this.renderCodeTabs(); this.refreshCode(true); this.markCode(); } }, label);
    this.codeTabs.replaceChildren(tab('html', 'HTML'), tab('css', 'CSS'));
  }

  refreshCode(force = false) {
    const d = this.doc;
    if (!d || d.viewMode === 'visual') return;
    if (!force && document.activeElement === this.code.ta && this.typing) return;
    const text = this.codeTab === 'css' ? d.css : d.page.bodyHtml;
    this.code.setValue(text, this.codeTab);
    this.codeInfo.textContent = this.codeTab === 'css' ? t('Site stylesheet · all pages') : t('{file} · body', { file: d.page.filename });
  }

  onCodeInput(text) {
    this.typing = true;
    clearTimeout(this.codeTimer);
    this.codeTimer = setTimeout(() => {
      const d = this.doc;
      if (!d) return;
      if (this.codeTab === 'css') d.change('Edit CSS', () => { d.css = text; }, { merge: 'css-code' });
      else d.change('Edit HTML', () => { d.page.bodyHtml = text; }, { merge: 'html-code' });
      this.typing = false;
    }, 350);
  }

  flushCode() {
    if (!this.typing) return;
    clearTimeout(this.codeTimer);
    const d = this.doc, text = this.code.value;
    if (this.codeTab === 'css') d.change('Edit CSS', () => { d.css = text; }, { merge: 'css-code' });
    else d.change('Edit HTML', () => { d.page.bodyHtml = text; }, { merge: 'html-code' });
    this.typing = false;
  }

  /** Highlight the selected element's HTML in the code editor. */
  markCode() {
    const d = this.doc, n = state.selection;
    if (!d || d.viewMode === 'visual' || this.codeTab !== 'html') return;
    if (!n || n === this.body || !this.ready || this.typing || d.page.bodyHtml !== this.shownHtml) { this.code.setMark(null); return; }
    n.setAttribute('data-ws-mark', '');
    const html = this.serialize();
    n.removeAttribute('data-ws-mark');
    const k = html.indexOf(' data-ws-mark=""');
    if (k < 0 || html.replace(' data-ws-mark=""', '') !== this.code.value) { this.code.setMark(null); return; }
    const start = html.lastIndexOf('<', k);
    const len = this.outerHtml(n).length;
    this.code.setMark([start, start + len]);
  }

  /** Caret moved in the HTML code: select the element there. */
  onCodeCaret(pos) {
    if (this.codeTab !== 'html' || !this.ready || this.typing || this.doc.viewMode !== 'split') return;
    const text = this.code.value;
    const path = pathAtOffset(text, pos);
    const n = path ? this.elAt(path) : null;
    if (n && n !== state.selection) { this.suppressMark = true; select(n); }
  }

  formatCode() {
    const d = this.doc;
    if (!d) return;
    this.flushCode();
    if (this.codeTab === 'css') d.change('Format CSS', () => { d.css = formatCss(d.css); });
    else d.change('Format HTML', () => { d.page.bodyHtml = `${beautifyHtml(d.page.bodyHtml)}\n`; });
    this.refreshCode(true);
  }

  initSplitter() {
    this.split.addEventListener('pointerdown', e => {
      e.preventDefault();
      this.split.setPointerCapture(e.pointerId);
      const r = this.root.getBoundingClientRect();
      const vertical = document.body.classList.contains('mobile');
      const mv = ev => {
        const f = vertical ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width;
        this.root.style.setProperty('--split', `${Math.round(Math.max(0.2, Math.min(0.8, f)) * 1000) / 10}%`);
      };
      const up = () => { this.split.removeEventListener('pointermove', mv); this.split.removeEventListener('pointerup', up); };
      this.split.addEventListener('pointermove', mv);
      this.split.addEventListener('pointerup', up);
    });
  }
}

/** Element path ("2.0.1") at a character offset of HTML source, following the open tags. */
export function pathAtOffset(src, pos) {
  const re = /<!--[\s\S]*?-->|<(script|style|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?([a-zA-Z][\w:-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/g;
  const stack = [{ count: 0 }];
  const idx = [];
  let m, found = null;
  const AUTO = { p: /^(address|article|aside|blockquote|div|dl|fieldset|footer|form|h[1-6]|header|hr|main|nav|ol|p|pre|section|table|ul|details|figure)$/, li: /^li$/ };
  while ((m = re.exec(src))) {
    if (m.index > pos && found === null) break;
    const s = m[0];
    if (s.startsWith('<!--')) continue;
    const raw = m[1];
    const tag = (raw || m[2] || '').toLowerCase();
    const closing = s[1] === '/';
    const top = stack.at(-1);
    if (closing) {
      // pop to the matching open element
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].tag === tag) { stack.length = k; idx.length = k - 1; break; }
      if (m.index + s.length > pos && found === null && m.index <= pos) found = idx.slice();
      continue;
    }
    // implied end tags for <p> and <li>
    const cur = stack.at(-1);
    if (cur.tag === 'p' && AUTO.p.test(tag)) { stack.pop(); idx.pop(); }
    if (tag === 'li' && stack.at(-1).tag === 'li') { stack.pop(); idx.pop(); }
    const parent = stack.at(-1);
    const my = parent.count++;
    const inside = m.index <= pos && pos < m.index + s.length;
    if (raw || VOID.has(tag) || s.endsWith('/>')) {
      if (inside) { found = [...idx, my]; break; }
      continue;
    }
    stack.push({ tag, count: 0 });
    idx.push(my);
    if (inside) { found = idx.slice(); break; }
    void top;
  }
  if (found === null) found = idx.slice();
  return found.length ? found.join('.') : null;
}
