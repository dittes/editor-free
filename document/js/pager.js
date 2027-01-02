// pager.js
// Divides the document into pages.
//
// The text stays one editable flow. The pager measures it once without page gaps, works out where
// each page ends (keeping headings with their text, at least two lines together, table rows whole
// where possible, room for footnotes), and then opens gaps at those places:
//   between blocks   a margin (data-pg)
//   inside a text    a float in ::before whose shape-outside only covers the gap, so lines jump over it
//   inside tables    extra padding in the first row of the next page
// Nothing is added to the text itself. Sheets, headers, footers and footnotes lie around the flow.

import { parse } from './ox.js';
import { ppOf, cssRun } from './props.js';
import { resolve } from './styles.js';
import { Counter, levelOf, formatNumber } from './lists.js';
import { fromHtml, hydrate, isRun, isAtom, lenOf, placeOf } from './model.js';
import { t } from './i18n.js';

export const PX = 96 / 72;
export const GAP = 26;              // space between two sheets, in px
const EPS = 1.5;

export class Pager {
  static PXR = PX;
  constructor(stage) {
    this.stage = stage;
    const div = c => { const n = document.createElement('div'); n.className = c; return n; };
    this.sheets = div('sheets'); this.flow = div('flow doc'); this.over = div('overs'); this.measure = div('measure doc');
    stage.replaceChildren(this.sheets, this.flow, this.over, this.measure);
    this.zoom = 1;
    this.pages = [];
    this.marks = [];      // elements carrying page break marks
    this.heights = new Map();
  }
  setDoc(doc) { this.doc = doc; this.pages = []; this.marks = []; this.sig = null; this.heights.clear(); this.sheets.replaceChildren(); this.over.replaceChildren(); }

  rect(n) { const r = n.getBoundingClientRect(), z = this.zoom; return { top: (r.top - this.o.top) / z, bottom: (r.bottom - this.o.top) / z, left: (r.left - this.o.left) / z, right: (r.right - this.o.left) / z, width: r.width / z, height: r.height / z }; }
  sections() { return [...this.flow.children].filter(s => s.dataset.sec); }
  blocks(sec) { const out = []; for (const c of sec.children) if (c.className === 'colpart') out.push(...c.children); else out.push(c); return out; }

  // ─── Numbers, notes and tabs ───────────────────────────────────────────────

  number() {
    const { doc } = this, count = new Counter(doc.lists), ctx = (this.ctx ||= document.createElement('canvas').getContext('2d'));
    let fn = 0, en = 0;
    this.noteNo = {};
    const styleNum = this.styleNum ||= new Map();
    if (this.numStyles !== doc.styles) { styleNum.clear(); this.numStyles = doc.styles; this.markW = new Map(); }
    for (const p of this.flow.querySelectorAll('p, span[data-a="fn"]')) {
      if (p.localName === 'span') {
        const id = p.dataset.n, note = doc.notes[id];
        const no = this.noteNo[id] ||= note?.type === 'endnote' ? formatNumber(++en, 'lowerRoman') : String(++fn);
        if (p.textContent !== no) p.textContent = no;
        continue;
      }
      if (p.closest('.ends')) continue;
      const s = p.dataset.s;
      if (!styleNum.has(s)) styleNum.set(s, resolve(doc.styles, s).pp.num || null);
      const raw = p.dataset.p, pp = raw?.includes('"num"') ? ppOf(p) : null;
      const sn = styleNum.get(s), num = pp?.num ? { id: pp.num.id ?? sn?.id, lv: pp.num.lv ?? sn?.lv ?? 0 } : sn && doc.styleLevel(s, sn);
      const m = num ? count.next(num) : null;
      if (!m) { if (p.hasAttribute('data-m')) { p.removeAttribute('data-m'); p.style.removeProperty('--ti'); p.style.removeProperty('--ml'); } continue; }
      if (p.dataset.m !== m.text) p.setAttribute('data-m', m.text);
      const k = `${s}|${raw || ''}|${m.text}|${num.id}|${num.lv}`;
      let w = this.markW.get(k);
      if (!w) {
        const c = getComputedStyle(p), rp = m.L.rp || {}, z = rp.size ? rp.size * PX : parseFloat(c.fontSize);
        ctx.font = `${(rp.i ?? (c.fontStyle === 'italic')) ? 'italic ' : ''}${(rp.b ?? (+c.fontWeight >= 600)) ? 700 : 400} ${z}px ${rp.font ? cssRun({ font: rp.font }).match(/font-family:([^;]+)/)[1] : c.fontFamily}`;
        const mw = ctx.measureText(m.text).width / PX, g = n => parseFloat(c.getPropertyValue(n)) || 0, il = g('--il'), fi = g('--fi');
        const off = m.L.j === 'right' ? -mw : m.L.j === 'center' ? -mw / 2 : 0, end = il + fi + off + mw;
        let ti;
        if (m.L.u === 'space') ti = end - il + z / PX * 0.25; else if (m.L.u === 'nothing') ti = end - il;
        else if (end <= il + 0.05) ti = 0; else { const tab = (ppOf(p).tabs || []).find(x => x.p > end); ti = (tab ? tab.p : (Math.floor(end / doc.tabStop + 1e-6) + 1) * doc.tabStop) - il; }
        w = { ti, ml: fi + off, css: cssRun({ ...rp, size: undefined }).replace(/--fr:[^;]*;?/, ''), z: rp.size };
        this.markW.set(k, w);
      }
      p.style.setProperty('--ti', `${w.ti}pt`); p.style.setProperty('--ml', `${w.ml}pt`);
      for (const [v, re] of [['--mf', /font-family:([^;]+)/], ['--mc', /(?:^|;)color:([^;]+)/], ['--mw', /font-weight:([^;]+)/], ['--mi', /font-style:([^;]+)/]]) { const x = w.css.match(re)?.[1]; if (x) p.style.setProperty(v, x); else p.style.removeProperty(v); }
      if (w.z) p.style.setProperty('--mz', `${w.z}pt`); else p.style.removeProperty('--mz');
    }
  }

  tabs(root, columnWidth) {
    const { doc } = this;
    const ps = new Set([...root.querySelectorAll('span[data-a="tab"]')].map(n => n.closest('p')).filter(Boolean));
    this.o = this.stage.getBoundingClientRect();
    for (const p of ps) {
      const pp = ppOf(p), st = (this.tabCache ||= new Map());
      const stylePp = st.get(p.dataset.s) || resolve(doc.styles, p.dataset.s).pp; st.set(p.dataset.s, stylePp);
      const clear = new Set((pp.tabs || []).filter(x => x.a === 'x').map(x => x.p));
      const stops = [...(stylePp.tabs || []).filter(x => !clear.has(x.p)), ...(pp.tabs || [])].filter(x => x.a !== 'x').sort((a, b) => a.p - b.p);
      const c = getComputedStyle(p), il = parseFloat(c.getPropertyValue('--il')) || 0, box = this.rect(p), left = box.left + parseFloat(c.borderLeftWidth) + parseFloat(c.paddingLeft) - il * PX;
      const own = [...p.children].filter(n => n.dataset.a === 'tab');
      for (const n of own) n.style.width = '0px';
      for (const n of own) {
        const x = (this.rect(n).left - left) / PX;
        let stop = stops.find(s => s.p > x + 0.3);
        if (il > x + 0.3 && (!stop || stop.p > il)) stop = { p: il, a: 'l' };
        if (!stop) stop = { p: (Math.floor((x + 0.3) / doc.tabStop) + 1) * doc.tabStop, a: 'l' };
        let w = stop.p - x;
        if (stop.a !== 'l') {
          const r = document.createRange(); r.setStartAfter(n);
          let e = n.nextSibling; while (e && e.dataset?.a !== 'tab' && e.localName !== 'br') e = e.nextSibling;
          if (e) r.setEndBefore(e); else r.setEnd(p, p.childNodes.length);
          const b = [...r.getClientRects()], tw = b.length ? (Math.max(...b.map(k => k.right)) - Math.min(...b.map(k => k.left))) / this.zoom / PX : 0;
          w -= stop.a === 'c' ? tw / 2 : tw;
        }
        const max = columnWidth ? columnWidth / PX - x : 1e4;
        n.style.width = `${Math.max(2, Math.min(w, stop.a === 'l' ? 1e4 : Math.max(max, w)))}pt`;
        if (stop.f) n.dataset.lead = stop.f; else delete n.dataset.lead;
      }
    }
  }

  // ─── Measuring ─────────────────────────────────────────────────────────────

  /** Height of a header, footer or note at a width (px). */
  heightOf(html, width) {
    const k = `${Math.round(width)}|${html}`;
    if (!this.heights.has(k)) {
      const d = document.createElement('div');
      d.style.width = `${width}px`; d.style.display = 'flow-root';
      d.append(fromHtml(html)); hydrate(d, this.doc);
      this.measure.append(d);
      this.tabs(d, width);
      this.heights.set(k, d.getBoundingClientRect().height / this.zoom);
      d.remove();
    }
    return this.heights.get(k);
  }

  /** Text lines of a paragraph: [{ mid, bot, refs }] measured from the top of its border box. */
  lines(p) {
    const box = this.rect(p), r = document.createRange(), out = [];
    r.selectNodeContents(p);
    let cur = null;
    const add = (top, bottom, left) => {
      const mid = (top + bottom) / 2;
      if (!cur || (mid > cur.bottom - 1 || (left < cur.x - 2 && mid > (cur.top + cur.bottom) / 2 + (cur.bottom - cur.top) * 0.35))) { cur = { top, bottom, x: left }; out.push(cur); } else { cur.top = Math.min(cur.top, top); cur.bottom = Math.max(cur.bottom, bottom); cur.x = left; }
    };
    for (const c of p.childNodes) {
      if (c.nodeType === 1 && (c.dataset.a === 'z' || /wr-(left|right|front|behind)/.test(c.className))) continue;
      if (c.nodeType === 1 && isAtom(c) && c.localName !== 'br') { const b = this.rect(c); if (b.height) add(b.top, b.bottom, b.left); if (c.dataset.a === 'fn' && cur) (cur.refs ||= []).push(c.dataset.n); continue; }
      r.selectNode(c);
      for (const q of r.getClientRects()) if (q.height) add((q.top - this.o.top) / this.zoom, (q.bottom - this.o.top) / this.zoom, (q.left - this.o.left) / this.zoom);
    }
    const cs = getComputedStyle(p), end = box.height;
    void cs;
    return out.map((l, i) => ({ mid: (l.top + l.bottom) / 2 - box.top, bot: i < out.length - 1 ? (l.bottom + out[i + 1].top) / 2 - box.top : end, refs: l.refs || [] }));
  }

  clear() {
    for (const n of this.marks) { n.removeAttribute('data-pg'); n.removeAttribute('data-sp'); for (const v of ['--pg', '--gh', '--gs']) n.style.removeProperty(v); if (!n.getAttribute('style')) n.removeAttribute('style'); }
    this.marks = [];
  }
  mark(n, kind) { n.setAttribute('data-pg', kind); this.marks.push(n); }

  // ─── Page geometry ─────────────────────────────────────────────────────────

  part(sec, kind, i) {
    const { doc } = this, list = doc.sections;
    const has = v => { for (let k = list.indexOf(sec); k >= 0; k--) if (list[k][kind]?.[v]) return list[k][kind][v]; return null; };
    const page = this.pages[i], no = page.no;
    if (sec.title && page.inSec === 0) return has('first');
    if (doc.evenOdd && no % 2 === 0) return has('even');
    return has('default');
  }
  addPage(sec) {
    const { doc } = this, i = this.pages.length, prev = this.pages[i - 1];
    const same = prev && prev.sec === sec;
    const p = { i, sec, inSec: same ? prev.inSec + 1 : 0, w: sec.w * PX, h: sec.h * PX, y: prev ? prev.y + prev.h + GAP : 0, notes: [], heads: [], rules: [], used: 0 };
    p.no = !same && sec.start != null ? sec.start : prev ? prev.no + 1 : 1;
    this.pages.push(p);
    p.x = (this.width - p.w) / 2;
    const cw = p.w - (sec.ml + sec.mr + (sec.gut || 0)) * PX;
    p.hdr = this.part(sec, 'hdr', i); p.ftr = this.part(sec, 'ftr', i);
    const hh = p.hdr ? this.heightOf(doc.parts[p.hdr]?.html || '', cw) : 0, fh = p.ftr ? this.heightOf(doc.parts[p.ftr]?.html || '', cw) : 0;
    p.left = p.x + (sec.ml + (sec.gut || 0)) * PX; p.cw = cw;
    p.top = p.y + (sec.mt < 0 ? -sec.mt * PX : Math.max(sec.mt * PX, hh ? sec.hd * PX + hh : 0));
    const mb = sec.mb < 0 ? -sec.mb * PX : Math.max(sec.mb * PX, fh ? sec.ft * PX + fh : 0);
    p.bottom = Math.max(p.y + p.h - mb, p.top + 40);
    p.fh = fh;
    return p;
  }
  notesHeight(ids, p) { let h = 0; for (const id of ids) { const n = this.doc.notes[id]; if (n && n.type !== 'endnote') h += this.heightOf(n.html, p.cw); } return h ? h + 12 : 0; }
  room(p, refs = []) { return p.bottom - p.top - (p.notes.length || refs.length ? this.notesHeight(new Set([...p.notes, ...refs]), p) : 0); }

  // ─── Layout ────────────────────────────────────────────────────────────────

  /** True when the last layout still fits what is on the page. */
  unchanged() {
    if (!this.sig) return false;
    const s = this.signature();
    if (s.length !== this.sig.length) return false;
    for (let i = 0; i < s.length; i++) if (Math.abs(s[i] - this.sig[i]) > 0.6) return false;
    return true;
  }
  /** What is placed on the pages one after the other: the lines of a table of contents count one by one. */
  units(sec) { return this.blocks(sec).flatMap(b => (b.className === 'toc' ? [...b.children] : [b])); }
  signature() { const out = []; for (const sec of this.flow.children) for (const b of this.units(sec)) out.push(b.offsetTop, b.offsetHeight); return out; }

  /** Phones: one long sheet as wide as the screen, without headers, page breaks and gaps. Only for the screen; whatever needs real pages lays them out first (view.paged). */
  layoutText() {
    const { doc, flow } = this, W = this.textWidth, M = 18, TOP = 14;
    this.o = this.stage.getBoundingClientRect();
    this.endnotes(); this.number(); this.clear();
    this.width = W;
    this.stage.style.width = flow.style.width = `${W}px`;
    for (const el of flow.children) {
      for (const c of [...el.children]) if (c.className === 'colpart') c.replaceWith(...c.childNodes);
      Object.assign(el.style, { width: `${W - 2 * M}px`, marginLeft: `${M}px`, marginTop: el === flow.firstElementChild ? `${TOP}px` : '0px' });
    }
    flow.style.height = 'auto';
    for (const el of flow.children) this.tabs(el, W - 2 * M);
    const sec = doc.sections[0], notes = [...new Set([...flow.querySelectorAll('section[data-sec] span[data-a="fn"]')].map(n => n.dataset.n))].filter(id => doc.notes[id] && doc.notes[id].type !== 'endnote');
    const p = { i: 0, no: 1, sec, inSec: 0, x: 0, y: 0, w: W, h: 0, left: M, cw: W - 2 * M, top: TOP, bottom: 0, notes, heads: [], rules: [], used: 0, hdr: null, ftr: null, text: true };
    const end = Math.max(...[...flow.children].map(el => this.rect(el).bottom), 0);
    p.bottom = Math.max(end + (notes.length ? 16 + this.notesHeight(notes, p) : 0), (this.textHeight || 0) - 24);
    p.h = this.height = p.bottom + 24;
    this.pages = [p]; this.breaks = [];
    this.stage.style.height = `${this.height}px`; flow.style.minHeight = `${this.height}px`;
    this.sig = this.signature();
    return this.pages;
  }

  layout() {
    const { doc, flow } = this;
    this.stage.classList.toggle('reflow', !!this.textWidth);
    if (this.textWidth) return this.layoutText();
    flow.style.minHeight = '';
    this.o = this.stage.getBoundingClientRect();
    this.endnotes();
    this.number();
    this.clear();
    this.width = Math.max(...doc.sections.map(s => s.w)) * PX;
    this.stage.style.width = flow.style.width = `${this.width}px`;
    const secs = this.sections();
    for (const el of flow.children) {
      const sec = doc.section(el.dataset.sec) || doc.sections.at(-1);
      const w = (sec.w - sec.ml - sec.mr - (sec.gut || 0)) * PX;
      el.style.width = `${w}px`;
      el.style.marginLeft = `${(this.width - sec.w * PX) / 2 + (sec.ml + (sec.gut || 0)) * PX}px`;
      el.style.marginTop = '0px';
      if (el.querySelector(':scope > .colpart')) for (const c of [...el.children]) if (c.className === 'colpart') c.replaceWith(...c.childNodes);
    }
    for (const el of flow.children) this.tabs(el, parseFloat(el.style.width));
    this.pages = [];
    this.breaks = [];
    let prev = null; // { nat: natural bottom, page, used }
    for (const el of [...secs, ...[...flow.children].filter(s => s.classList.contains('ends'))]) prev = this.placeSection(el, prev);
    if (!this.pages.length) this.addPage(doc.sections[0]);
    this.apply();
    const last = this.pages.at(-1);
    this.height = last.y + last.h;
    flow.style.height = `${this.height}px`;
    this.stage.style.height = `${this.height}px`;
    this.anchors();
    this.sig = this.signature();
    return this.pages;
  }

  placeSection(el, prev) {
    const sec = this.doc.section(el.dataset.sec) || this.doc.sections.at(-1), ends = el.classList.contains('ends');
    let page = this.pages.at(-1), hard = false;
    if (!page) { page = this.addPage(sec); } else if (!ends && (sec.type !== 'continuous' || page.sec.w !== sec.w || page.sec.h !== sec.h)) {
      hard = true;
      page = this.addPage(sec);
      if (sec.type === 'oddPage' && page.no % 2 === 0 || sec.type === 'evenPage' && page.no % 2 === 1) page = this.addPage(sec);
    }
    const st = this.st = { page, used: hard || !prev ? 0 : prev.used, empty: hard || !prev, why: 'hard', nat: prev?.nat ?? 0, from: hard ? prev : prev ? null : { nat: 0, used: 0, page: { top: 0 } } };
    if (sec.cols > 1 && !ends) return this.placeColumns(el, sec);
    const list = this.units(el).filter(n => n.offsetHeight || n.localName !== 'p').map((n, i) => {
      const r = this.rect(n), isP = n.localName === 'p';
      const b = { el: n, i, top: r.top, bottom: r.bottom, h: r.height, first: i === 0, p: isP, table: n.localName === 'table' };
      if (isP) {
        const o = ppOf(n), s = this.doc.flags(n.dataset.s);
        b.kn = o.kn ?? s.kn; b.kl = o.kl ?? s.kl; b.pb = o.pb ?? s.pb; b.wc = o.wc ?? s.wc ?? 1; b.pba = o.pba; b.ls = o;
        b.bx = n.classList.contains('bx');
        b.sb = b.bx ? 0 : parseFloat(getComputedStyle(n).paddingTop) || 0;
        for (const im of n.querySelectorAll('[class*="wr-left"], [class*="wr-right"]')) { b.float = true; b.bottom = Math.max(b.bottom, this.rect(im).bottom); }
      }
      b.refs = n.querySelector('span[data-a="fn"]') ? [...n.querySelectorAll('span[data-a="fn"]')].map(x => x.dataset.n) : [];
      return b;
    });
    let floatTo = -1;
    for (const b of list) { b.beside = b.top < floatTo - 1; if (b.float) floatTo = Math.max(floatTo, b.bottom); }
    this.list = list;
    for (let i = 0; i < list.length;) i = this.place(list, i);
    const last = list.at(-1);
    return { nat: last ? Math.max(last.el.getBoundingClientRect ? this.rect(el).bottom : 0, last.bottom) : st.nat, used: st.used + (last ? this.rect(el).bottom - this.rect(last.el).bottom : 0), page: st.page };
  }

  newPage(why) {
    const st = this.st, old = st.page;
    old.used = st.used;
    st.page = this.addPage(old.sec);
    st.used = 0; st.empty = true; st.why = why;
    return st.page;
  }

  /** Put block i on the page; returns the next block to place (an earlier one when a heading has to move along). */
  place(list, i) {
    const b = list[i], st = this.st, prev = list[i - 1];
    if ((b.pb || prev?.pba) && !st.empty && !b.forced) { b.forced = true; this.breakBefore(b, 'hard'); } else if (b.pb && st.empty) b.forced = true;
    b.at = { page: this.pages.length, used: st.used, notes: st.page.notes.length, empty: st.empty, breaks: this.breaks.length, natGap: st.from ? 0 : b.top - (prev ? this.natBottom(prev) : st.nat) };
    const trim = st.empty && st.why === 'auto' ? b.sb || 0 : 0;
    const pos = st.empty ? 0 : st.used + b.at.natGap, h = b.h - trim, room = () => this.room(st.page, b.refs);
    b.final = st.page.top + pos - trim;
    if (st.from && b.first) { this.breaks.push({ kind: 'before', b, el: b.el, page: st.page, from: st.from.page.top + st.from.used, first: true, gap: b.top - st.from.nat }); st.from.page.used = st.from.used; st.from = null; }
    const full = Math.max(h, b.float ? b.bottom - b.top - trim : 0);
    if (pos + full <= room() + EPS) { st.used = pos + h; st.empty = false; st.page.notes.push(...b.refs); st.page.used = st.used; return i + 1; }
    if (b.table) return this.placeTable(list, i, pos);
    if (!b.p || b.kl || b.float || b.beside) {
      if (!st.empty) return this.moveOn(list, i);
      if (!b.p || b.float) { st.used = pos + h; st.empty = false; st.page.notes.push(...b.refs); st.page.used = st.used; return i + 1; }
    }
    // A paragraph that has to be divided
    const L = b.lines ||= this.lines(b.el), gaps = [];
    let from = 0, base = trim, start = pos;
    while (from < L.length) {
      let n = from; const refs = [];
      while (n < L.length && start + L[n].bot - base <= this.room(st.page, [...refs, ...L[n].refs]) + EPS) { refs.push(...L[n].refs); n++; }
      if (n < L.length) {
        if (b.wc) { if (L.length - n < 2 && n - from > 2) n = L.length - 2; if (from === 0 && n === 1 && L.length > 1) n = 0; if (from === 0 && n > 0 && L.length - n < 2 && L.length <= 3) n = 0; }
        if (n === from) { if (from === 0 && !st.empty) return this.moveOn(list, i); if (from > 0 && st.used > 0 && !st.empty) { this.nextPart(gaps, L, from, b); start = 0; base = L[from - 1].bot; continue; } n = from + 1; }
      }
      st.page.notes.push(...L.slice(from, n).flatMap(l => l.refs));
      st.used = start + L[n - 1].bot - base; st.empty = false; st.page.used = st.used;
      if (n >= L.length) break;
      if (b.bx) st.page.mask = true;
      this.nextPart(gaps, L, n, b);
      from = n; base = L[n - 1].bot; start = 0;
    }
    if (gaps.length) this.breaks.push({ kind: 'inner', b, el: b.el, gaps, sb: (b.sb || 0) + (b.bx ? parseFloat(getComputedStyle(b.el).borderTopWidth) + parseFloat(getComputedStyle(b.el).paddingTop) : 0), final: b.final });
    return i + 1;
  }
  nextPart(gaps, L, n) { const page = this.newPage('auto'); this.st.empty = false; gaps.push({ mid: L[n].mid, top: n ? L[n - 1].bot : 0, page }); }
  natBottom(b) { return b.el.isConnected ? (b.natB ??= this.rect(b.el).bottom) : b.bottom; }

  /** Start a new page at block i, taking along headings that must stay with it. */
  moveOn(list, i) {
    let j = i;
    while (j > 0 && list[j - 1].kn && list[j - 1].at?.page === this.pages.length && !list[j - 1].at.empty && !list[j - 1].table) j--;
    if (j > 0 && list[j - 1].kn && list[j - 1].at?.page === this.pages.length) j = i; // the whole page is one chain
    const b = list[j], st = this.st;
    if (j < i) { st.used = b.at.used; st.page.notes.length = b.at.notes; st.page.used = st.used; this.breaks.length = b.at.breaks; }
    this.breakBefore(b, 'auto');
    return j;
  }
  breakBefore(b, why) {
    const st = this.st, from = st.page.top + st.used, prev = this.list[b.i - 1], nat = b.top - (prev ? this.natBottom(prev) : st.nat);
    const page = this.newPage(why);
    this.breaks.push({ kind: 'before', b, el: b.el, page, from, first: b.first, gap: nat, auto: why === 'auto' });
  }

  placeTable(list, i, pos) {
    const b = list[i], st = this.st, table = b.el, T = b.rows ||= [...table.rows].map(tr => { const r = this.rect(tr), w = parse(tr.dataset.w); return { tr, top: r.top - b.top, bot: r.bottom - b.top, h: r.height, cant: w.cant, head: w.head, exact: w.hr === 'exact', refs: [...tr.querySelectorAll('span[data-a="fn"]')].map(x => x.dataset.n) }; });
    let heads = 0; while (heads < T.length && T[heads].head) heads++;
    if (heads === T.length) heads = 0;
    const headH = heads ? T[heads - 1].bot : 0;
    const need = T[0].h + (heads && T[heads] ? headH - T[0].h + Math.min(T[heads].h, 40) : 0);
    if (!st.empty && pos + need > this.room(st.page, T[0].refs)) return this.moveOn(list, i);
    let off = 0; // how far gaps have moved the rows so far
    st.used = pos;
    const top = st.page.top + pos;
    for (let r = 0; r < T.length; r++) {
      const row = T[r], y = r ? st.used : pos;
      if (y + row.h <= this.room(st.page, row.refs) + EPS) { st.used = y + row.h; st.empty = false; st.page.notes.push(...row.refs); st.page.used = st.used; continue; }
      const left = this.room(st.page, row.refs) - y, whole = this.room(st.page) - headH;
      if (!row.cant && !row.exact && (row.h > whole || row.h > 60 && left > 44)) { const s = this.splitRow(row, table, top + row.top + off, headH, heads, T); if (s !== null) { off += s; continue; } }
      if (r === 0) { st.used = y + row.h; st.empty = false; st.page.used = st.used; continue; }
      const rowY = top + row.top + off;
      st.page.mask = true; this.rule(st.page, row.tr, rowY, 'top');
      const page = this.newPage('auto');
      this.repeatHead(page, table, heads, headH);
      const gap = page.top + headH - rowY;
      this.breaks.push({ kind: 'row', tr: row.tr, gap, want: page.top + headH, b });
      if (!heads) this.rule(page, row.tr, page.top, 'top');
      page.maskTop = true;
      off += gap;
      st.used = headH + row.h; st.empty = false; page.notes.push(...row.refs); page.used = st.used;
      if (row.h > whole && !row.cant) void 0;
    }
    return i + 1;
  }
  repeatHead(page, table, heads, h) { if (heads) page.heads.push({ table, heads, h }); }
  rule(page, tr, y, side) {
    for (const td of tr.cells) { const c = getComputedStyle(td), S = side === 'top' ? 'Top' : 'Bottom', w = parseFloat(c[`border${S}Width`]); if (w) { const r = this.rect(td); page.rules.push({ x: r.left, w: r.width, y, css: `${c[`border${S}Width`]} ${c[`border${S}Style`]} ${c[`border${S}Color`]}` }); } }
  }

  /** Divide a tall row: every cell continues on the next page. Returns how much higher the row became, or null. */
  splitRow(row, table, rowY, headH, heads) {
    const st = this.st, start = this.pages.length - 1, y0 = st.used, breaks = [], pad = 2;
    const cells = [...row.tr.cells].map(td => {
      const cs = getComputedStyle(td), ct = parseFloat(cs.getPropertyValue('--ct')) * PX || 0, cb = parseFloat(cs.paddingBottom) || 0, units = [], kids = [...td.children];
      const t0 = kids.length ? this.rect(kids[0]).top : 0;
      kids.forEach((n, k) => {
        const r = this.rect(n), y = r.top - t0;
        if (n.localName === 'p') this.lines(n).forEach((l, j, a) => units.push({ n, k, j, top: y + (j ? a[j - 1].bot : 0), bot: y + l.bot, mid: l.mid, lt: j ? a[j - 1].bot : 0, prev: k ? this.rect(kids[k - 1]).bottom - t0 : 0, y }));
        else units.push({ n, k, j: 0, top: y, bot: y + r.height, lt: 0, prev: k ? this.rect(kids[k - 1]).bottom - t0 : 0, y });
      });
      return { td, ct, cb, units };
    });
    // Would anything stay on this page?
    const room0 = this.room(st.page, row.refs);
    if (!cells.some(c => c.units.length && y0 + c.ct + c.units[0].bot + pad <= room0)) return null;
    let endPage = start, endUsed = 0;
    const pageAt = k => { while (this.pages.length <= k) { const pg = this.pages.at(-1); pg.mask = true; const nx = this.newPage('auto'); nx.maskTop = true; this.repeatHead(nx, table, heads, headH); } return this.pages[k]; };
    for (const c of cells) {
      let k = start, shift = y0 + c.ct;    // final position on page k = unit.top + shift
      const inner = new Map();
      for (const u of c.units) {
        const page = pageAt(k);
        if (shift + u.bot + pad > this.room(page, k === start ? row.refs : []) && (k === start ? true : shift + u.top > headH + c.ct + 1)) {
          const next = pageAt(k + 1), fromY = page.top + shift + u.top, toY = next.top + headH + c.ct;
          if (u.j === 0) breaks.push({ kind: 'cell', el: u.n, pg: toY - fromY + (u.k ? u.y - u.prev : 0) });
          else { if (!inner.has(u.n)) { const g = { kind: 'inner', el: u.n, gaps: [], sb: parseFloat(getComputedStyle(u.n).paddingTop) || 0, final: page.top + shift + u.y, cell: true }; inner.set(u.n, g); breaks.push(g); } inner.get(u.n).gaps.push({ mid: u.mid, top: u.lt, to: toY }); }
          k++; shift = headH + c.ct - u.top;
        }
        if (k > endPage) { endPage = k; endUsed = 0; }
        if (k === endPage) endUsed = Math.max(endUsed, shift + u.bot + c.cb);
      }
    }
    if (endPage === start) return null;
    row.tr.setAttribute('data-sp', ''); this.marks.push(row.tr);
    for (let k = start; k <= endPage; k++) {
      const p = this.pages[k];
      if (k < endPage) { p.used = this.room(p, row.refs); this.rule(p, row.tr, p.top + p.used, 'bottom'); }
      if (k > start && !heads) this.rule(p, row.tr, p.top, 'top');
    }
    this.pages[start].notes.push(...row.refs);
    this.breaks.push(...breaks);
    const end = this.pages[endPage].top + endUsed;
    st.used = endUsed; st.empty = false; st.page = this.pages[endPage]; st.page.used = endUsed;
    return end - (rowY + row.h);
  }

  /** Newspaper columns: the section is cut into pieces, one per page, each with its own columns. */
  placeColumns(el, sec) {
    const st = this.st;
    let rest = [...el.children], guard = 0, first = true;
    while (rest.length && guard++ < 400) {
      const part = document.createElement('div');
      part.className = 'colpart';
      part.style.cssText = `column-count:${sec.cols};column-gap:${(sec.gap ?? 36) * PX}px;${sec.line ? 'column-rule:.5pt solid #000;' : ''}`;
      const avail = this.room(st.page) - st.used;
      const target = st.page.top + st.used;
      el.append(part);
      part.append(...rest);
      let h = part.offsetHeight, over = [];
      const hard = rest.findIndex((n, k) => k && (ppOf(n).pb || ppOf(rest[k - 1]).pba));
      if (hard > 0) { over = rest.slice(hard); over.forEach(n => n.remove()); h = part.offsetHeight; }
      if (h > avail + EPS) {
        part.style.height = `${avail}px`; part.style.columnFill = 'auto';
        const right = part.getBoundingClientRect().right;
        const inside = n => { const r = document.createRange(); r.selectNodeContents(n); return [...r.getClientRects(), n.getBoundingClientRect()].every(q => q.left < right - 2); };
        const list = [...part.children];
        let k = list.length; while (k > 1 && !inside(list[k - 1])) k--;
        const cut = list.slice(k);
        if (k === 1 && !st.empty && !inside(list[0])) { cut.unshift(list[0]); }
        cut.forEach(n => n.remove()); over = [...cut, ...over];
        h = avail;
      }
      if (!part.children.length) part.remove(); else {
        const natural = this.rect(part).top;
        part.style.marginTop = `${target - natural}px`;
        for (const id of [...part.querySelectorAll('span[data-a="fn"]')].map(x => x.dataset.n)) st.page.notes.push(id);
        st.used += h; st.empty = false; st.page.used = st.used;
      }
      rest = over; first = false;
      if (rest.length) this.newPage('auto');
    }
    void first;
    this.colsShift = true;
    return { nat: this.rect(el).bottom, used: st.used, page: st.page, abs: true };
  }

  // ─── Opening the gaps ──────────────────────────────────────────────────────

  apply() {
    const set = br => {
      if (br.kind === 'before') { if (!br.done) { this.mark(br.el, br.auto ? 'a' : 'h'); br.done = true; } br.el.style.setProperty('--pg', `${br.pg}px`); } else if (br.kind === 'cell') { this.mark(br.el, 'a'); br.el.style.setProperty('--pg', `${br.pg}px`); } else if (br.kind === 'row') { if (!br.done) { this.mark(br.tr, 'r'); br.done = true; } br.tr.style.setProperty('--pg', `${br.gap}px`); } else {
        if (!br.done) { const was = br.el.getAttribute('data-pg'); this.mark(br.el, was ? `${was} i` : 'i'); br.done = true; }
        const end = br.gaps.at(-1).end;
        br.el.style.setProperty('--gh', `${end}px`);
        br.el.style.setProperty('--gs', `polygon(0 0,${br.gaps.map(g => `0 ${g.start}px,100% ${g.start}px,100% ${g.end}px,0 ${g.end}px`).join(',')})`);
      }
    };
    for (const br of this.breaks) {
      if (br.kind === 'before') br.pg = br.page.top - br.from - (br.first ? br.gap : 0);
      if (br.kind === 'inner') {
        let base = 0, end = 0;
        const content = br.final + br.sb;
        for (const g of br.gaps) { g.want = g.to ?? g.page.top; g.start = g.mid - br.sb - base + end; g.end = g.want - content; base = g.top - br.sb; end = g.end; }
      }
      set(br);
    }
    // Measured once more: rounding in long documents would add up otherwise
    let err = 0;
    const fix = [];
    this.o = this.stage.getBoundingClientRect();
    for (const br of this.breaks) {
      if (br.kind === 'before') { const e = this.rect(br.el).top - br.page.top; fix.push([br, () => { br.pg -= e - err; err = e; }]); }
      if (br.kind === 'row') { const e = this.rect(br.tr).top + br.gap - br.want; fix.push([br, () => { br.gap -= e - err; err = e; }]); }
      if (br.kind === 'inner' && !br.cell) { const e = this.rect(br.el).top + br.sb + br.gaps[0].end - br.gaps[0].want; fix.push([br, () => { const d = e - err; for (const g of br.gaps) g.end -= d; for (const g of br.gaps.slice(1)) g.start -= d; err = e; }]); }
    }
    let any = false;
    for (const [br, f] of fix) { const before = err; f(); if (Math.abs(err - before) > 0.05) { any = true; set(br); } }
    void any;
  }

  /** Pictures placed freely on the page: positions counted from the page or its margins. */
  anchors() {
    for (const im of this.flow.querySelectorAll('[class*="wr-front"], [class*="wr-behind"]')) {
      const d = placeOf(im, this.doc), p = im.closest('p');
      if (!p) continue;
      const r = this.rect(p), page = this.pageAt(r.top + 1), c = getComputedStyle(p), inX = r.left + parseFloat(c.borderLeftWidth), inY = r.top + parseFloat(c.borderTopWidth);
      const w = (d.w || 0) * PX, h = (d.h || 0) * PX;
      let x = d.xr === 'page' ? page.x : page.left, y = d.yr === 'page' ? page.y : d.yr === 'margin' ? page.top : r.top;
      const W = d.xr === 'page' ? page.w : page.cw, H = d.yr === 'page' ? page.h : page.bottom - page.top;
      x += d.xa === 'center' ? (W - w) / 2 : d.xa === 'right' ? W - w : (d.x || 0) * PX;
      y += d.ya === 'center' ? (H - h) / 2 : d.ya === 'bottom' ? H - h : (d.y || 0) * PX;
      im.style.left = `${x - inX}px`; im.style.top = `${y - inY}px`;
    }
  }
  pageAt(y) { return this.pages.find(p => y < p.y + p.h + GAP / 2) || this.pages.at(-1); }

  /** Endnotes stand after the text, on the last page. */
  endnotes() {
    const { doc, flow } = this;
    let box = flow.querySelector(':scope > .ends');
    const ids = [...flow.querySelectorAll('section[data-sec] span[data-a="fn"]')].map(n => n.dataset.n).filter(id => doc.notes[id]?.type === 'endnote');
    if (!ids.length) { box?.remove(); return; }
    const html = ids.map(id => doc.notes[id].html).join('\u0001');
    if (box && box.__html === html) return;
    box?.remove();
    box = document.createElement('section');
    box.className = 'ends'; box.contentEditable = 'false'; box.__html = html;
    ids.forEach((id, i) => { const f = fromHtml(doc.notes[id].html); const ps = [...f.children]; ps.forEach((p, k) => { p.dataset.en = id; if (!i && !k) p.classList.add('ends-first'); }); if (ps[0]) ps[0].prepend(noteMark(formatNumber(i + 1, 'lowerRoman'))); box.append(f); });
    flow.append(box);
    hydrate(box, doc);
    for (const p of box.querySelectorAll('p')) if (p === box.firstElementChild) p.classList.add('ends-first');
  }

  // ─── Sheets, headers, footers, notes ───────────────────────────────────────

  render() {
    const { doc } = this, total = this.pages.length;
    while (this.sheets.children.length > total) this.sheets.lastChild.remove();
    while (this.over.children.length > total) this.over.lastChild.remove();
    for (const p of this.pages) {
      let s = this.sheets.children[p.i], o = this.over.children[p.i];
      if (!s) { s = document.createElement('div'); s.className = 'sheet'; this.sheets.append(s); o = document.createElement('div'); o.className = 'over'; this.over.append(o); }
      s.style.cssText = `left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px${doc.background ? `;background:${doc.background}` : ''}`;
      const hf = (id, kind) => (id && doc.parts[id] ? doc.parts[id].html : '');
      const sig = JSON.stringify([p.x, p.y, p.w, p.h, p.sec.ml, p.sec.mr, p.sec.gut, p.sec.hd, p.sec.ft, p.top, p.bottom, p.no, total, p.hdr, hf(p.hdr), p.ftr, hf(p.ftr), p.sec.title && p.inSec === 0, p.text, p.notes.map(id => [id, this.noteNo[id], doc.notes[id]?.html]), p.mask && p.used, p.maskTop && this.pages[p.i - 1]?.used, p.rules, p.heads.map(h => h.table.rows[0].innerHTML.length + h.heads), this.docStamp]);
      if (o.__sig === sig || o.contains(document.activeElement) && document.activeElement.isContentEditable) continue;
      o.__sig = sig;
      const kids = [];
      if (p.mask) { const y = p.top + p.used + (p.rules.length ? 0.5 : 0); kids.push(box('mask', p.x, y, p.w, p.y + p.h - y)); if (p.i < total - 1) kids.push(box('mask gutter', p.x - 6, p.y + p.h, p.w + 12, GAP)); }
      if (p.maskTop) kids.push(box('mask', p.x, p.y, p.w, p.top - p.y + (p.heads.length ? p.heads[0].h : 0)));
      for (const h of p.heads) {
        const c = h.table.cloneNode(false), r = this.rect(h.table);
        c.append(h.table.querySelector('colgroup').cloneNode(true)); const tb = document.createElement('tbody'); for (const tr of [...h.table.rows].slice(0, h.heads)) tb.append(tr.cloneNode(true)); c.append(tb);
        for (const n of [c, ...c.querySelectorAll('[data-pg]')]) { n.removeAttribute('data-pg'); n.style.removeProperty('--pg'); }
        c.style.margin = '0'; c.style.width = `${r.width}px`;
        const d = box('rephead doc', r.left, p.top, r.width, h.h); d.append(c); kids.push(d);
      }
      for (const r of p.rules) { const d = box('rule', r.x, r.y - 0.4, r.w, 0); d.style.borderTop = r.css; kids.push(d); }
      const cw = p.cw, zone = (kind, id) => {
        const top = kind === 'hdr', d = box(`hf doc ${kind}`, p.left, 0, cw, 'auto');
        if (top) d.style.top = `${p.y + p.sec.hd * PX}px`; else { d.style.top = 'auto'; d.style.bottom = `${this.height - (p.y + p.h) + p.sec.ft * PX}px`; }
        d.style.minHeight = '18px';
        d.dataset.kind = kind; d.dataset.page = p.i; if (id) d.dataset.part = id;
        if (id) { d.append(fromHtml(hf(id))); hydrate(d, doc); this.fields(d, p); } else d.dataset.hint = t(top ? 'Double-click to add a header' : 'Double-click to add a footer');
        return d;
      };
      if (!p.text) kids.push(zone('hdr', p.hdr), zone('ftr', p.ftr));
      if (p.notes.some(id => doc.notes[id] && doc.notes[id].type !== 'endnote')) {
        const ids = [...new Set(p.notes)], h = this.notesHeight(ids, p), d = box('notes doc', p.left, p.bottom - h, cw, 'auto');
        d.append(Object.assign(document.createElement('div'), { className: 'notes-line' }));
        for (const id of ids) {
          const n = doc.notes[id];
          if (!n || n.type === 'endnote') continue;
          const b = document.createElement('div'); b.className = 'note'; b.dataset.note = id;
          b.append(fromHtml(n.html)); hydrate(b, doc);
          b.querySelector('p')?.prepend(noteMark(this.noteNo[id] || ''));
          d.append(b);
        }
        kids.push(d);
      }
      o.replaceChildren(...kids);
      for (const d of o.querySelectorAll('.hf, .note')) { this.tabs(d, cw); this.floatParts(d, p); }
    }
  }
  floatParts(root, page) {
    for (const im of root.querySelectorAll('[class*="wr-front"], [class*="wr-behind"]')) {
      const d = placeOf(im, this.doc), r = this.rect(im.closest('p') || root), w = (d.w || 0) * PX, h = (d.h || 0) * PX;
      let x = d.xr === 'page' ? page.x : page.left, y = d.yr === 'page' ? page.y : d.yr === 'margin' ? page.top : r.top;
      const W = d.xr === 'page' ? page.w : page.cw, H = d.yr === 'page' ? page.h : page.bottom - page.top;
      x += d.xa === 'center' ? (W - w) / 2 : d.xa === 'right' ? W - w : (d.x || 0) * PX; y += d.ya === 'center' ? (H - h) / 2 : d.ya === 'bottom' ? H - h : (d.y || 0) * PX;
      im.style.left = `${x - r.left}px`; im.style.top = `${y - r.top}px`;
    }
  }
  fields(root, p) {
    for (const f of root.querySelectorAll('span[data-a="fld"]')) {
      const i = (parse(f.dataset.f).i || '').trim().split(/\s+/)[0]?.toUpperCase();
      if (i === 'PAGE') f.textContent = formatNumber(p.no, p.sec.fmt || 'decimal');
      else if (i === 'NUMPAGES') f.textContent = String(this.pages.length);
      else if (i === 'SECTIONPAGES') f.textContent = String(this.pages.filter(q => q.sec === p.sec).length);
    }
  }
}
function box(cls, x, y, w, h) { const d = document.createElement('div'); d.className = cls; const px = v => (typeof v === 'number' ? `${v}px` : v); d.style.cssText = `left:${px(x)};top:${px(y)};width:${px(w)};height:${px(h)}`; return d; }
export function noteMark(text) { const s = document.createElement('span'); s.className = 'note-no'; s.contentEditable = 'false'; s.dataset.a = 'z'; s.textContent = text; return s; }
void isRun; void lenOf; void levelOf;
