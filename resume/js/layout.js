// layout.js
// The layout engine. It turns a resume (or cover letter) plus its template into
// pages of positioned drawing elements, in points with the origin at the top left.
// The editor draws these elements as SVG and the exporter draws the very same
// elements with pdf-lib, so the PDF looks exactly like the screen.
//
// Element types:   text {x, y(baseline), text, fam, b, i, size, color, tracking, w, link, bind, src, ph}
//                  rect {x, y, w, h, fill, r}   line {x1, y1, x2, y2, color, width}   image {x, y, w, h, src}
// Block types (for clicking and selecting on screen): field, item, section, heading, bullet, header, photo.

import { measure, metrics } from './fonts.js';
import { template } from './templates.js';
import { FIELDS, HAS_BULLETS } from './doc.js';
import { t } from './i18n.js';

export const PAGE_SIZES = { A4: [595.28, 841.89], Letter: [612, 792] };
export const MM = 72 / 25.4;

// ─── Colours ──────────────────────────────────────────────────────────────────

function hex(c) {
  const m = /^#?([0-9a-f]{6})$/i.exec(c || '');
  const n = parseInt(m ? m[1] : '4f46e5', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = rgb => `#${rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
export function mix(a, b, f) { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v + (y[i] - v) * f)); }
function luminance(c) { const [r, g, b] = hex(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }

export function palette(tpl, style) {
  let accent = style.accentColor || tpl.accent;
  const text = '#1f2328', muted = '#5c6370';
  const p = {
    accent, text, muted, faint: '#a3a9b4', rule: '#d5d9df',
    accentInk: luminance(accent) > 0.45 ? mix(accent, '#000000', 0.45) : accent,   // readable accent for text
    side: { text, muted, accent: null, faint: '#a3a9b4', rule: '#d5d9df', bg: null },
  };
  p.side.accent = p.accentInk;
  if (tpl.sideBg === 'tint') p.side.bg = mix(accent, '#ffffff', 0.91);
  if (tpl.sideBg === 'accent') {
    const bg = luminance(accent) > 0.25 ? mix(accent, '#000000', 0.55) : accent;
    Object.assign(p.side, { bg, text: '#ffffff', muted: mix(bg, '#ffffff', 0.78), accent: '#ffffff', faint: mix(bg, '#ffffff', 0.5), rule: mix(bg, '#ffffff', 0.3), barBg: mix(bg, '#ffffff', 0.25), barFg: '#ffffff' });
  }
  return p;
}

// ─── Text flow ────────────────────────────────────────────────────────────────

/** Split "**bold** text" into styled segments that remember their offset in the raw text. */
export function markup(raw, st, extra = {}) {
  const segs = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0, m;
  while ((m = re.exec(raw))) {
    if (m.index > last) segs.push({ ...extra, text: raw.slice(last, m.index), st, src: last });
    segs.push({ ...extra, text: m[1], st: { ...st, b: true }, src: m.index + 2 });
    last = m.index + m[0].length;
  }
  if (last < raw.length || !segs.length) segs.push({ ...extra, text: raw.slice(last), st, src: last });
  return segs;
}

const W = (text, st) => measure(text, st.fam, st.b, st.i, st.size, st.tracking || 0);

/** Greedy line breaking over styled segments. Returns lines of runs with x offsets. */
export function flow(segs, width) {
  const lines = [];
  let cur = [];
  let curW = 0;
  const pushLine = () => {
    while (cur.length && cur[cur.length - 1].sp) { curW -= cur.pop().w; }
    lines.push(cur);
    cur = []; curW = 0;
  };
  const add = tok => { cur.push(tok); curW += tok.w; };
  let endsBreak = false;
  const defSize = segs.find(s => s?.st)?.st.size || 10;
  for (const seg of segs) {
    if (!seg || !seg.text) continue;
    const parts = seg.text.split(/(\n| +)/);
    let off = seg.src ?? 0;
    for (const p of parts) {
      if (!p) continue;
      endsBreak = p === '\n';
      if (endsBreak) { off += 1; pushLine(); continue; }
      const sp = p[0] === ' ';
      const tok = { seg, text: p, w: W(p, seg.st), sp, src: off };
      off += p.length;
      if (sp) { if (cur.length) add(tok); continue; }
      if (curW + tok.w > width + 0.01 && cur.length) pushLine();
      if (tok.w > width) {
        // A word longer than the line: break it between characters
        let chunk = '', start = tok.src;
        for (const ch of p) {
          if (chunk && W(chunk + ch, seg.st) > width - curW) {
            add({ seg, text: chunk, w: W(chunk, seg.st), src: start });
            pushLine();
            start += chunk.length; chunk = '';
          }
          chunk += ch;
        }
        if (chunk) add({ seg, text: chunk, w: W(chunk, seg.st), src: start });
        continue;
      }
      add(tok);
    }
  }
  if (cur.length || !lines.length || endsBreak) pushLine();
  // Merge neighbouring tokens of the same segment into runs
  return lines.map(toks => {
    const runs = [];
    let x = 0;
    for (const tok of toks) {
      const prev = runs[runs.length - 1];
      if (prev && prev.seg === tok.seg) { prev.text += tok.text; prev.w = W(prev.text, tok.seg.st); }
      else runs.push({ seg: tok.seg, text: tok.text, x: 0, w: tok.w, src: tok.src });
    }
    for (const r of runs) { r.x = x; x += r.w; }
    return { runs, w: x, size: Math.max(0, ...runs.map(r => r.seg.st.size)) || defSize };
  });
}

// ─── Page builder ─────────────────────────────────────────────────────────────

class Builder {
  constructor(w, h) { this.w = w; this.h = h; this.pages = []; }
  page(i) {
    while (this.pages.length <= i) this.pages.push({ w: this.w, h: this.h, bg: [], els: [], blocks: [], fields: new Map(), owners: new Map() });
    return this.pages[i];
  }
}

function addRect(map, key, rect, extra) {
  const r = map.get(key);
  if (!r) { map.set(key, { ...extra, x: rect.x, y: rect.y, w: rect.w, h: rect.h }); return; }
  const x2 = Math.max(r.x + r.w, rect.x + rect.w), y2 = Math.max(r.y + r.h, rect.y + rect.h);
  r.x = Math.min(r.x, rect.x); r.y = Math.min(r.y, rect.y); r.w = x2 - r.x; r.h = y2 - r.y;
}

// ─── Main entry ───────────────────────────────────────────────────────────────

/**
 * Lay out a document.
 * @param data   resume data (doc.data)
 * @param opts   { mode: 'edit' | 'print', photo: processed photo URL, templateId: override for previews }
 */
export function layout(data, { mode = 'edit', photo = null, templateId = null, maxPages = 30 } = {}) {
  const style = { ...data.style };
  const tpl = template(templateId || style.templateId);
  if (templateId) { style.fontFamily = tpl.font; style.accentColor = tpl.accent; }
  const edit = mode === 'edit';
  const [PW, PH] = PAGE_SIZES[style.pageSize] || PAGE_SIZES.A4;
  const margin = Math.max(6, Math.min(40, +style.margins || 16)) * MM;
  const fs = Math.max(7, Math.min(14, +style.fontSize || 10));
  const lh = Math.max(1, Math.min(2, +style.lineHeight || 1.35));
  const sp = Math.max(0.4, Math.min(2.5, +style.spacing || 1));
  const fam = style.fontFamily || tpl.font;
  const pal = palette(tpl, style);
  const M = metrics(fam);
  const B = new Builder(PW, PH);
  const meta = data.meta || {};
  const showPhoto = !!(style.showPhoto && data.profile.photoDataUrl);
  const photoSrc = photo || data.profile.photoDataUrl;

  const baseline = (top, size) => top + (size * lh - (M.ascent + M.descent) * size) / 2 + M.ascent * size;
  const st = (o = {}) => ({ fam, b: false, i: false, size: fs, color: pal.text, tracking: 0, ...o });

  // Columns
  const twoCol = tpl.layout === 'left' || tpl.layout === 'right';
  const gutter = 18;
  let main, side = null;
  if (twoCol) {
    const sw = Math.round(PW * (tpl.side || 0.32));
    const sideX = tpl.layout === 'left' ? (tpl.sideBg === 'rule' ? margin : margin * 0.85) : PW - sw + (tpl.sideBg === 'rule' ? 0 : gutter * 0.6);
    side = { x: sideX, w: sw - margin * (tpl.sideBg === 'rule' ? 1 : 0.85) - gutter * 0.6, colors: pal.side, side: true };
    if (tpl.layout === 'right') side.w = PW - margin - sideX;
    main = tpl.layout === 'left'
      ? { x: sw + gutter, w: PW - sw - gutter - margin, colors: pal }
      : { x: margin, w: PW - sw - margin - gutter * 0.6, colors: pal };
    side.bgX = tpl.layout === 'left' ? 0 : PW - sw;
    side.bgW = sw;
  } else {
    main = { x: margin, w: PW - 2 * margin, colors: pal };
  }

  // ─── Field segments ─────────────────────────────────────────────────

  const segFor = (bind, value, s, ph, extra = {}) => {
    const v = value || '';
    if (!v.trim()) {
      if (!edit || !ph) return null;
      return { text: ph, st: { ...s, color: extra.phColor || pal.faint }, bind, ph: true, src: 0 };
    }
    return { text: v, st: s, bind, src: 0, ...extra };
  };

  // Draw flowed lines at (x, top). Returns total height.
  const drawLines = (page, lines, x, top, width, { align = 'left', multi = false, owner = null } = {}) => {
    let y = top;
    for (const line of lines) {
      const lhPx = line.size * lh;
      const base = baseline(y, line.size);
      const dx = align === 'center' ? (width - line.w) / 2 : align === 'right' ? width - line.w : 0;
      for (const r of line.runs) {
        const s = r.seg.st;
        const el = { t: 'text', x: x + dx + r.x, y: base, text: r.text, fam: s.fam, b: s.b, i: s.i, size: s.size, color: s.color, tracking: s.tracking || 0, w: r.w };
        if (r.seg.link) el.link = r.seg.link;
        if (r.seg.bind) { el.bind = r.seg.bind; el.src = r.src; if (r.seg.ph) el.ph = true; if (r.seg.upper) el.upper = true; }
        page.els.push(el);
        if (r.seg.bind) {
          addRect(page.fields, r.seg.bind, { x: el.x, y, w: Math.max(r.w, 4), h: lhPx }, {
            kind: 'field', bind: r.seg.bind, ex: multi ? x : el.x, ew: multi ? width : r.w, multi, align: multi ? align : (r.seg.align || align),
            st: { fam: s.fam, b: s.b, i: s.i, size: s.size, color: r.seg.ph ? pal.text : s.color, tracking: s.tracking || 0, lh, upper: !!r.seg.upper }, owner,
          });
        }
      }
      y += lhPx;
    }
    return y - top;
  };

  // ─── Atoms ──────────────────────────────────────────────────────────
  // An atom is an unbreakable piece of a column (one line, a title row, a bar…).

  const atom = (h, draw, { gap = 0, keep = false, owner = null, sec = null } = {}) => ({ h, draw, gap, keep, owner, sec });

  /** One atom per line of a paragraph, so long text can continue on the next page. */
  const paraAtoms = (col, segs, { gap = 0, keep = false, owner, sec, align = 'left', indent = 0, multi = true, bullet = null, firstKeep = false } = {}) => {
    const width = col.w - indent;
    const lines = flow(segs.filter(Boolean), width);
    return lines.map((line, k) => atom(line.size * lh, (page, y) => {
      if (bullet && k === 0) {
        const bs = st({ color: col.colors.accent || pal.accentInk, size: line.size, fam });
        page.els.push({ t: 'text', x: col.x + bullet.x, y: baseline(y, line.size), text: bullet.glyph, fam, b: false, i: false, size: line.size, color: bs.color, tracking: 0, w: W(bullet.glyph, bs) });
      }
      drawLines(page, [line], col.x + indent, y, width, { align, multi, owner });
    }, { gap: k === 0 ? gap : 0, keep: (k === 0 && (keep || firstKeep)) || (keep && k < lines.length - 1), owner, sec }));
  };

  /** A row with text on the left and a single line on the right (dates, locations). */
  const rowAtom = (col, left, right, { gap = 0, keep = true, owner, sec } = {}) => {
    const rightSegs = (right || []).filter(Boolean);
    const rw = rightSegs.reduce((a, s) => a + W(s.text, s.st), 0);
    const leftW = col.w - (rw ? rw + 10 : 0);
    const leftLines = flow((left || []).filter(Boolean), Math.max(40, leftW));
    const rightLines = rightSegs.length ? flow(rightSegs.map(s => ({ ...s, align: 'right' })), rw + 1) : [];
    const lhL = leftLines.reduce((a, l) => a + l.size * lh, 0);
    const lhR = rightLines.reduce((a, l) => a + l.size * lh, 0);
    const empty = !(left || []).some(Boolean) && !rightSegs.length;
    if (empty) return null;
    return atom(Math.max(lhL, lhR), (page, y) => {
      if (leftLines.length && (left || []).some(Boolean)) drawLines(page, leftLines, col.x, y, Math.max(40, leftW), { owner });
      if (rightLines.length) {
        // Align the right text to the baseline of the first left line
        const dy = leftLines[0] && rightLines[0] ? baseline(0, leftLines[0].size) - baseline(0, rightLines[0].size) : 0;
        drawLines(page, rightLines, col.x + col.w - rw - 1, y + dy, rw + 1, { align: 'right', owner });
      }
    }, { gap, keep, owner, sec });
  };

  // ─── Headings ───────────────────────────────────────────────────────

  const headingAtom = (col, sec, gap, { bind = true } = {}) => {
    const c = col.colors;
    const H = tpl.heading;
    const title = sec.title || '';
    const caps = ['caps', 'quiet', 'center', 'plain'].includes(H);
    const size = H === 'quiet' ? fs * 0.86 : H === 'caps' || H === 'center' ? fs * 1.0 : fs * 1.14;
    const color = H === 'quiet' ? c.muted : H === 'plain' ? c.text : (c.accent || pal.accentInk);
    const s = st({ b: true, size, color, tracking: caps ? size * 0.09 : 0, fam });
    const text = caps ? title.toLocaleUpperCase(meta.lang || undefined) : title;
    const seg = bind ? segFor(`s:${sec.id}`, text, s, t('Section title'), { upper: caps }) : { text, st: s };
    if (seg && caps && seg.ph) seg.text = seg.text.toLocaleUpperCase();
    const pad = H === 'fill' ? 5 : 0;
    const align = H === 'center' ? 'center' : 'left';
    const inset = H === 'bar' ? 9 : pad;
    const lines = flow([seg], col.w - inset * 2);
    const textH = lines.reduce((a, l) => a + l.size * lh, 0);
    const extra = H === 'rule' ? 5 : H === 'underline' ? 6 : H === 'caps' && col.side ? 3 : H === 'fill' ? pad * 2 : H === 'caps' ? 4 : 2;
    return atom(textH + extra, (page, y) => {
      const ty = y + (H === 'fill' ? pad : 0);
      if (H === 'fill') page.els.push({ t: 'rect', x: col.x, y, w: col.w, h: textH + pad * 2, fill: mix(pal.accent, '#ffffff', 0.88), r: 2 });
      if (H === 'bar') page.els.push({ t: 'rect', x: col.x, y: ty + textH * 0.18, w: 3.2, h: textH * 0.64, fill: c.accent || pal.accent, r: 1 });
      drawLines(page, lines, col.x + inset, ty, col.w - inset * 2, { align, owner: sec.id });
      const lineY = ty + textH + 2;
      if (H === 'rule') page.els.push({ t: 'line', x1: col.x, y1: lineY, x2: col.x + col.w, y2: lineY, color: c.rule, width: 0.7 });
      if (H === 'caps' && !col.side) page.els.push({ t: 'line', x1: col.x, y1: lineY + 1, x2: col.x + col.w, y2: lineY + 1, color: mix(c.accent || pal.accent, '#ffffff', 0.7), width: 0.8 });
      if (H === 'underline') page.els.push({ t: 'line', x1: col.x, y1: lineY + 1, x2: col.x + 26, y2: lineY + 1, color: pal.accent, width: 2 });
      if (H === 'center' && lines[0]) {
        const tw = lines[0].w, cx = col.x + col.w / 2, my = ty + textH / 2;
        page.els.push({ t: 'line', x1: col.x, y1: my, x2: cx - tw / 2 - 8, y2: my, color: c.rule, width: 0.7 });
        page.els.push({ t: 'line', x1: cx + tw / 2 + 8, y1: my, x2: col.x + col.w, y2: my, color: c.rule, width: 0.7 });
      }
      if (bind) page.blocks.push({ kind: 'heading', sec: sec.id, x: col.x, y, w: col.w, h: textH + extra });
    }, { gap, keep: true, owner: bind ? sec.id : null, sec: bind ? sec.id : null });
  };

  // ─── Items ──────────────────────────────────────────────────────────

  const sep = (s, text = '  ·  ') => ({ text, st: s });
  const joinSegs = (list, s) => {
    const out = [];
    for (const x of list.filter(Boolean)) { if (out.length) out.push(sep(s)); out.push(x); }
    return out;
  };
  const dateSegs = (sec, it, s) => {
    const start = segFor(`i:${sec.id}:${it.id}:start`, it.start, s, t('Start'));
    const end = segFor(`i:${sec.id}:${it.id}:end`, it.end, s, sec.type === 'certifications' ? t('Date') : t('End'));
    if (sec.type === 'certifications') return [end].filter(Boolean);
    if (start && end) return [start, { text: ' – ', st: s }, end];
    return [start || end].filter(Boolean);
  };

  let gutterW = null;
  /** Width of the date column in the Timeline template: wide enough for the longest dates. */
  const timelineGutter = () => {
    if (gutterW !== null) return gutterW;
    let w = 0;
    const ms = st({ size: fs * 0.92 });
    for (const s of data.sections) for (const it of s.items) {
      if (!['experience', 'education', 'projects', 'custom'].includes(s.type)) continue;
      w = Math.max(w, W(`${it.start || ''} – ${it.end || ''}`, ms));
    }
    gutterW = Math.max(70, Math.min(118, w + 16));
    return gutterW;
  };

  const bulletAtoms = (col, sec, it, owner, indentBase = 0) => {
    const out = [];
    const c = col.colors;
    (it.bullets || []).forEach((b, n) => {
      const bind = `b:${sec.id}:${it.id}:${n}`;
      const seg = segFor(bind, b, st({ color: c.text }), t('Describe an achievement, ideally with a number'));
      if (!seg) return;
      const segs = seg.ph ? [seg] : markup(b, st({ color: c.text }), { bind });
      const atoms = paraAtoms(col, segs, { gap: n === 0 ? 2.5 * sp : 1.2 * sp, owner, sec: sec.id, indent: indentBase + fs * 1.1, bullet: { x: indentBase + fs * 0.15, glyph: '•' } });
      atoms.forEach(a => { a.bullet = { sec: sec.id, item: it.id, n }; });
      out.push(...atoms);
    });
    return out;
  };

  const itemAtoms = (col, sec, it, first) => {
    const c = col.colors;
    const owner = `${sec.id}|${it.id}`;
    const gap = first ? 4 * sp : 7 * sp;
    const bind = f => `i:${sec.id}:${it.id}:${f}`;
    const titleS = st({ b: true, color: c.text });
    const orgS = st({ color: c.accent || pal.accentInk, i: tpl.heading === 'plain' || tpl.id === 'classic' });
    const mutedS = st({ size: fs * 0.92, color: c.muted });
    const atoms = [];
    const type = sec.type;
    const narrow = col.w < 200;

    if (type === 'summary') {
      const seg = segFor(bind('text'), it.text, st({ color: c.text }), FIELDS.summary[0][2]);
      if (!seg) return [];
      return paraAtoms(col, seg.ph ? [seg] : markup(it.text, st({ color: c.text }), { bind: bind('text') }), { gap: first ? 3 * sp : 5 * sp, owner, sec: sec.id });
    }

    if (type === 'skills') return []; // drawn as a group
    if (type === 'languages') {
      const name = segFor(bind('title'), it.title, st({ color: c.text, b: !narrow ? false : false }), t('Language'));
      const level = segFor(bind('org'), it.org, mutedS, t('Proficiency'), { phColor: c.faint });
      const a = narrow && W(it.title || '', st()) + W(it.org || '', mutedS) > col.w - 12
        ? [rowAtom(col, [name], [], { gap: first ? 3 * sp : 3.5 * sp, keep: true, owner, sec: sec.id }), rowAtom(col, [level], [], { owner, sec: sec.id, keep: false })]
        : [rowAtom(col, [name], [level], { gap: first ? 3 * sp : 3.5 * sp, keep: false, owner, sec: sec.id })];
      return a.filter(Boolean);
    }

    if (type === 'certifications') {
      const title = segFor(bind('title'), it.title, titleS, t('Certificate'));
      const date = dateSegs(sec, it, mutedS);
      const org = segFor(bind('org'), it.org, mutedS, t('Issuer'));
      const url = segFor(bind('url'), it.url, mutedS, edit ? null : null, { link: normUrl(it.url) });
      if (narrow) {
        atoms.push(rowAtom(col, [title], [], { gap, owner, sec: sec.id }));
        const r2 = rowAtom(col, [org], [], { owner, sec: sec.id, keep: !!date.length });
        if (r2) atoms.push(r2);
        if (date.length) atoms.push(rowAtom(col, date, [], { owner, sec: sec.id, keep: false }));
      } else {
        atoms.push(rowAtom(col, [title], date, { gap, owner, sec: sec.id }));
        atoms.push(rowAtom(col, joinSegs([org, url], mutedS), [], { owner, sec: sec.id, keep: false }));
      }
      return atoms.filter(Boolean);
    }

    // experience, education, projects, custom
    const title = segFor(bind('title'), it.title, titleS, FIELDS[type]?.[0]?.[1] ? t(FIELDS[type][0][1]) : t('Title'));
    const org = segFor(bind('org'), it.org, orgS, t(FIELDS[type]?.[1]?.[1] || 'Subtitle'));
    const third = type === 'projects'
      ? segFor(bind('url'), it.url, mutedS, t('Link'), { link: normUrl(it.url) })
      : segFor(bind('location'), it.location, mutedS, t('Location'));
    const dates = dateSegs(sec, it, mutedS);
    const hasBullets = (it.bullets || []).length > 0;

    if (tpl.dates === 'left' && !narrow) {
      // Timeline: dates in a gutter column
      const gw = timelineGutter();
      const inner = { ...col, x: col.x + gw, w: col.w - gw };
      const dLines = flow(dates, gw - 10);
      const tLines = flow([title].filter(Boolean), inner.w);
      const hT = tLines.reduce((a, l) => a + l.size * lh, 0);
      const hD = dates.length ? dLines.reduce((a, l) => a + l.size * lh, 0) : 0;
      atoms.push(atom(Math.max(hT, hD), (page, y) => {
        if (dates.length) drawLines(page, dLines, col.x, y + (baseline(0, fs) - baseline(0, fs * 0.92)), gw - 10, { owner });
        if (title) drawLines(page, tLines, inner.x, y, inner.w, { owner });
        page.els.push({ t: 'rect', x: col.x + gw - 7.5, y: y + fs * lh * 0.32, w: 3.5, h: 3.5, fill: pal.accent, r: 1.75 });
      }, { gap, keep: true, owner, sec: sec.id }));
      const r2 = rowAtom(inner, joinSegs([org, third], mutedS), [], { owner, sec: sec.id, keep: hasBullets });
      if (r2) atoms.push(r2);
      atoms.push(...bulletAtoms(inner, sec, it, owner));
      return atoms;
    }

    if (tpl.dates === 'below' || narrow) {
      atoms.push(rowAtom(col, [title], [], { gap, owner, sec: sec.id }));
      const meta2 = joinSegs([org, third], mutedS);
      const r2 = rowAtom(col, meta2, [], { owner, sec: sec.id, keep: true });
      if (r2) atoms.push(r2);
      const r3 = dates.length ? rowAtom(col, dates, [], { owner, sec: sec.id, keep: hasBullets }) : null;
      if (r3) atoms.push(r3);
      if (!r3 && r2) r2.keep = hasBullets;
      atoms.push(...bulletAtoms(col, sec, it, owner));
      return atoms.filter(Boolean);
    }

    atoms.push(rowAtom(col, [title], dates, { gap, owner, sec: sec.id }));
    const r2 = rowAtom(col, [org], [third], { owner, sec: sec.id, keep: hasBullets });
    if (r2) atoms.push(r2);
    atoms.push(...bulletAtoms(col, sec, it, owner));
    return atoms.filter(Boolean);
  };

  const skillAtoms = (col, sec) => {
    const c = col.colors;
    const display = sec.display && sec.display !== 'auto' ? sec.display : tpl.skills;
    const atoms = [];
    const items = sec.items;
    const s = st({ color: c.text });
    if (display === 'inline') {
      const segs = [];
      for (const it of items) {
        const seg = segFor(`i:${sec.id}:${it.id}:title`, it.title, s, t('Skill'));
        if (!seg) continue;
        if (segs.length) segs.push({ text: ' · ', st: st({ color: c.muted }) });
        segs.push(seg);
      }
      // Owner rectangles per skill are added by the field blocks; the paragraph belongs to the section
      return segs.length ? paraAtoms(col, segs, { gap: 3 * sp, owner: sec.id, sec: sec.id }) : [];
    }
    if (display === 'tags') {
      const padX = 5, padY = 2.2, gapX = 4, gapY = 4;
      const ts = st({ size: fs * 0.9, color: c.side ? c.text : pal.accentInk });
      const chips = items.map(it => ({ it, seg: segFor(`i:${sec.id}:${it.id}:title`, it.title, ts, t('Skill')) })).filter(x => x.seg);
      const rowH = ts.size * lh + padY * 2;
      const rows = [];
      let row = [], x = 0;
      for (const ch of chips) {
        const w = Math.min(col.w, W(ch.seg.text, ts) + padX * 2);
        if (x + w > col.w && row.length) { rows.push(row); row = []; x = 0; }
        row.push({ ...ch, x, w }); x += w + gapX;
      }
      if (row.length) rows.push(row);
      rows.forEach((r, k) => atoms.push(atom(rowH, (page, y) => {
        for (const ch of r) {
          const fill = col.side && tpl.sideBg === 'accent' ? c.rule : mix(pal.accent, '#ffffff', 0.86);
          page.els.push({ t: 'rect', x: col.x + ch.x, y, w: ch.w, h: rowH, fill, r: 3 });
          drawLines(page, flow([ch.seg], ch.w - padX * 2 + 1), col.x + ch.x + padX, y + padY, ch.w - padX * 2, { owner: `${sec.id}|${ch.it.id}` });
          addRect(page.owners, `${sec.id}|${ch.it.id}`, { x: col.x + ch.x, y, w: ch.w, h: rowH }, { kind: 'item', sec: sec.id, item: ch.it.id });
        }
      }, { gap: k === 0 ? 4 * sp : gapY, owner: sec.id, sec: sec.id })));
      return atoms;
    }
    items.forEach((it, k) => {
      const owner = `${sec.id}|${it.id}`;
      const name = segFor(`i:${sec.id}:${it.id}:title`, it.title, s, t('Skill'));
      if (!name) return;
      if (display === 'bars') {
        const barH = 3.2;
        const wide = col.w > 250;
        const nameLines = flow([name], wide ? col.w * 0.5 : col.w);
        const hN = nameLines.reduce((a, l) => a + l.size * lh, 0);
        const level = Math.max(0, Math.min(5, it.level || 0));
        const h = wide ? hN : hN + barH + 1.5;
        atoms.push(atom(h, (page, y) => {
          drawLines(page, nameLines, col.x, y, wide ? col.w * 0.5 : col.w, { owner });
          const bx = wide ? col.x + col.w * 0.55 : col.x, bw = wide ? col.w * 0.45 : col.w;
          const by = wide ? y + hN / 2 - barH / 2 : y + hN;
          page.els.push({ t: 'rect', x: bx, y: by, w: bw, h: barH, fill: c.barBg || mix(pal.accent, '#ffffff', 0.82), r: barH / 2 });
          if (level) page.els.push({ t: 'rect', x: bx, y: by, w: bw * level / 5, h: barH, fill: c.barFg || pal.accent, r: barH / 2 });
          page.blocks.push({ kind: 'level', sec: sec.id, item: it.id, x: bx, y: by - 3, w: bw, h: barH + 6, level });
        }, { gap: k === 0 ? 4 * sp : 3.5 * sp, owner, sec: sec.id }));
      } else {
        atoms.push(...paraAtoms(col, [name], { gap: k === 0 ? 3 * sp : 1.5 * sp, owner, sec: sec.id, indent: fs * 0.9, bullet: { x: 0, glyph: '•' }, multi: false }));
      }
    });
    return atoms;
  };

  const sectionAtoms = (col, sec, first) => {
    const atoms = [];
    const items = sec.items || [];
    if (!items.length && !edit) return atoms;
    atoms.push(headingAtom(col, sec, first ? 0 : 13 * sp));
    if (!items.length) {
      atoms.push(...paraAtoms(col, [{ text: t('Empty section. Use + to add an entry.'), st: st({ color: pal.faint, i: true, size: fs * 0.9 }) }], { gap: 3, owner: sec.id, sec: sec.id }));
      return atoms;
    }
    if (sec.type === 'skills') { atoms.push(...skillAtoms(col, sec)); return atoms; }
    items.forEach((it, k) => atoms.push(...itemAtoms(col, sec, it, k === 0)));
    return atoms;
  };

  // ─── Header ─────────────────────────────────────────────────────────

  const P = data.profile;
  const contactList = () => [
    ['email', P.email, P.email ? `mailto:${P.email.trim()}` : null, t('Email')],
    ['phone', P.phone, P.phone ? `tel:${P.phone.replace(/[^\d+]/g, '')}` : null, t('Phone')],
    ['location', P.location, null, t('City, Country')],
    ['website', P.website, normUrl(P.website), t('Website')],
    ['linkedin', P.linkedin, normUrl(P.linkedin, 'linkedin'), t('LinkedIn')],
  ];

  const headerStyle = twoCol ? 'side' : tpl.header;
  const photoSize = fs * 6.6;
  const nameSize = fs * (tpl.nameScale || 2.3);
  const banner = headerStyle === 'banner';
  const hc = banner ? { text: '#ffffff', muted: mix(pal.accent, '#ffffff', 0.82), accent: mix(pal.accent, '#ffffff', 0.75) } : { text: pal.text, muted: pal.muted, accent: pal.accentInk };

  /** Lays out the header into page 0 at the top of the given column; returns its height. */
  const drawHeader = (page, col, top) => {
    const center = headerStyle === 'center';
    const split = headerStyle === 'split';
    let x = col.x, w = col.w, y = top;
    const photoHere = showPhoto && headerStyle !== 'side';
    if (banner) y += margin * 0.15;
    let photoBox = null;
    if (photoHere) {
      if (center) { photoBox = { x: col.x + col.w / 2 - photoSize / 2, y, w: photoSize, h: photoSize }; y += photoSize + 8; }
      else { photoBox = { x, y, w: photoSize, h: photoSize }; x += photoSize + 14; w -= photoSize + 14; }
    }
    const textTop = y;
    const leftW = split ? w * 0.6 : w;
    const nameS = st({ b: true, size: nameSize, color: hc.text, tracking: tpl.nameTracking ? nameSize * tpl.nameTracking * 0.5 : 0 });
    const nameText = tpl.nameCaps ? (P.fullName || '').toLocaleUpperCase() : P.fullName;
    const name = segFor('p:fullName', nameText, nameS, t('Your Name'), { upper: !!tpl.nameCaps, phColor: banner ? hc.muted : pal.faint });
    const align = center ? 'center' : 'left';
    y += drawLines(page, flow([name], leftW), x, y, leftW, { align, owner: 'profile' });
    const titleSeg = segFor('p:title', P.title, st({ size: fs * 1.2, color: hc.accent }), t('Professional title'), { phColor: banner ? hc.muted : pal.faint });
    if (titleSeg) y += 1 + drawLines(page, flow([titleSeg], leftW), x, y + 1, leftW, { align, owner: 'profile' });
    const cs = st({ size: fs * 0.92, color: hc.muted });
    const contacts = contactList().map(([k, v, link, ph]) => segFor(`p:${k}`, v, cs, ph, { link, phColor: banner ? mix(pal.accent, '#ffffff', 0.55) : pal.faint })).filter(Boolean);
    if (headerStyle !== 'side' && contacts.length) {
      if (split) {
        const cw = w * 0.38;
        let cy = textTop + 2;
        for (const c of contacts) cy += drawLines(page, flow([c], cw), x + w - cw, cy, cw, { align: 'right', owner: 'profile' });
        y = Math.max(y, cy);
      } else {
        y += 4 + drawLines(page, flow(joinSegs(contacts, st({ size: fs * 0.92, color: banner ? hc.accent : pal.faint })), w), x, y + 4, w, { align, owner: 'profile' });
      }
    }
    if (photoBox) {
      page.els.push({ t: 'image', ...photoBox, src: photoSrc, r: (style.photo?.radius ?? 50) / 100 * photoSize });
      page.blocks.push({ kind: 'photo', ...photoBox });
      y = Math.max(y, photoBox.y + photoBox.h);
    }
    const h = y - top + (banner ? margin * 0.55 : 0);
    page.blocks.push({ kind: 'header', x: col.x, y: top, w: col.w, h: y - top });
    return h;
  };

  // ─── Assemble ───────────────────────────────────────────────────────

  const page0 = B.page(0);
  let mainTop = margin;
  if (banner) {
    const tmp = { els: [], blocks: [], fields: new Map(), owners: new Map() };
    const h = drawHeader(tmp, main, margin * 0.85);
    page0.bg.push({ t: 'rect', x: 0, y: 0, w: PW, h: h + margin * 0.85, fill: pal.accent });
    Object.assign(page0, { els: tmp.els, blocks: tmp.blocks, fields: tmp.fields });
    mainTop = h + margin * 0.85 + margin * 0.9;
  } else {
    const h = drawHeader(page0, main, margin);
    mainTop = margin + h + (headerStyle === 'side' ? 14 : 16) * sp;
    if (tpl.header === 'center' && !twoCol) {
      // nothing extra: centred headers breathe through the gap above
    }
  }

  const mainCol = main, sideCol = side;
  const mainAtoms = [], sideAtoms = [];

  // Sidebar: photo and contact details first
  if (twoCol) {
    if (showPhoto) {
      const size = Math.min(side.w * 0.72, fs * 9);
      sideAtoms.push(atom(size, (page, y) => {
        const box = { x: side.x + (side.w - size) / 2, y, w: size, h: size };
        page.els.push({ t: 'image', ...box, src: photoSrc, r: (style.photo?.radius ?? 50) / 100 * size });
        page.blocks.push({ kind: 'photo', ...box });
      }, { gap: 0 }));
    }
    const cs = st({ size: fs * 0.92, color: side.colors.text });
    const contacts = contactList().map(([k, v, link, ph]) => segFor(`p:${k}`, v, cs, ph, { link, phColor: side.colors.faint })).filter(Boolean);
    if (contacts.length) {
      const fake = { id: '__contact', title: meta.contact || t('Contact'), type: 'contact', items: [] };
      const h = headingAtom(side, fake, sideAtoms.length ? 14 * sp : 0, { bind: false });
      sideAtoms.push(h);
      contacts.forEach((c, k) => sideAtoms.push(...paraAtoms(side, [c], { gap: k === 0 ? 4 * sp : 2.5 * sp, owner: 'profile', multi: false })));
    }
  }

  if (data.kind === 'coverLetter') {
    mainAtoms.push(...letterAtoms());
  } else {
    let firstMain = true, firstSide = !sideAtoms.length;
    for (const sec of data.sections) {
      if (!sec.visible) continue;
      const inSide = twoCol && sec.column === 'side';
      const col = inSide ? sideCol : mainCol;
      const a = sectionAtoms(col, sec, inSide ? firstSide : firstMain);
      if (!a.length) continue;
      (inSide ? sideAtoms : mainAtoms).push(...a);
      if (inSide) firstSide = false; else firstMain = false;
    }
  }

  function letterAtoms() {
    const L = data.letter || {};
    const out = [];
    const body = st();
    const lf = (f, ph, s = body, o = {}) => segFor(`l:${f}`, L[f], s, ph, o);
    const multiAtoms = (field, ph, gap, s = body) => {
      const raw = L[field] || '';
      if (!raw.trim()) { const seg = lf(field, ph, s); return seg ? paraAtoms(mainCol, [seg], { gap, owner: `letter|${field}` }) : []; }
      const res = [];
      let off = 0, first = true, pendingGap = gap;
      for (const para of raw.split('\n')) {
        if (!para.trim()) { pendingGap = Math.max(pendingGap, fs * lh * 0.7); off += para.length + 1; continue; }
        const segs = markup(para, s, { bind: `l:${field}` }).map(x => ({ ...x, src: x.src + off }));
        res.push(...paraAtoms(mainCol, segs, { gap: first ? gap : pendingGap, owner: `letter|${field}` }));
        first = false; pendingGap = 0;
        off += para.length + 1;
      }
      return res;
    };
    out.push(...paraAtoms(mainCol, [lf('date', t('Date'), st({ color: pal.muted }))], { gap: 0, owner: 'letter|date', align: 'right', multi: false }));
    out.push(...multiAtoms('recipient', t('Recipient name, company and address'), fs * 1.2));
    out.push(...paraAtoms(mainCol, [lf('subject', t('Subject: the position you are applying for'), st({ b: true }))], { gap: fs * 2, owner: 'letter|subject' }));
    out.push(...paraAtoms(mainCol, [lf('greeting', t('Greeting'))], { gap: fs * 1.4, owner: 'letter|greeting' }));
    out.push(...multiAtoms('body', t('Write your letter here. Press Enter twice to start a new paragraph.'), fs * 0.8));
    out.push(...paraAtoms(mainCol, [lf('closing', t('Closing'))], { gap: fs * 1.4, owner: 'letter|closing' }));
    out.push(...paraAtoms(mainCol, [segFor('p:fullName', P.fullName, st({ b: true }), t('Your Name'))], { gap: fs * 2.6, owner: 'profile' }));
    return out.filter(Boolean);
  }

  // ─── Paginate ───────────────────────────────────────────────────────

  const bottom = PH - margin;
  const paginate = (atoms, col, firstTop) => {
    let p = 0, y = firstTop, count = 0;
    for (let i = 0; i < atoms.length; i++) {
      const a = atoms[i];
      let gap = count ? a.gap : 0;
      // Keep chains (a heading with its first entry, a title with its first line) together
      let chain = a.h, j = i;
      while (atoms[j]?.keep && j + 1 < atoms.length && j - i < 8) { j++; chain += atoms[j].gap + atoms[j].h; }
      if (y + gap + chain > bottom && count && p < maxPages - 1) {
        p++; y = margin; gap = 0; count = 0;
      }
      const page = B.page(p);
      const y0 = y + gap;
      a.draw(page, y0);
      if (a.owner) {
        const parts = a.owner.split('|');
        if (parts.length === 2 && parts[0] !== 'letter') addRect(page.owners, a.owner, { x: col.x, y: y0, w: col.w, h: a.h }, { kind: 'item', sec: parts[0], item: parts[1] });
        else if (parts[0] === 'profile') addRect(page.owners, 'profile', { x: col.x, y: y0, w: col.w, h: a.h }, { kind: 'header' });
      }
      if (a.sec) addRect(page.owners, `sec:${a.sec}`, { x: col.x, y: y0, w: col.w, h: a.h }, { kind: 'section', sec: a.sec });
      if (a.bullet) addRect(page.owners, `b:${a.bullet.sec}:${a.bullet.item}:${a.bullet.n}`, { x: col.x, y: y0, w: col.w, h: a.h }, { kind: 'bullet', ...a.bullet });
      y = y0 + a.h;
      count++;
    }
  };
  if (twoCol) paginate(sideAtoms, sideCol, margin);
  paginate(mainAtoms, mainCol, mainTop);

  // Backgrounds on every page
  for (const page of B.pages) {
    if (twoCol && tpl.sideBg && tpl.sideBg !== 'rule' && pal.side.bg) page.bg.unshift({ t: 'rect', x: side.bgX, y: 0, w: side.bgW, h: PH, fill: pal.side.bg });
    if (twoCol && tpl.sideBg === 'rule') {
      const lx = tpl.layout === 'right' ? side.x - gutter * 0.6 / 2 - 4 : side.x + side.w + gutter / 2;
      page.bg.push({ t: 'line', x1: lx, y1: margin, x2: lx, y2: PH - margin, color: pal.rule, width: 0.7 });
    }
    page.blocks.push(...page.owners.values(), ...page.fields.values());
    delete page.owners; delete page.fields;
  }

  return { pages: B.pages, tpl, margin, twoCol, main: mainCol, side: sideCol };
}

export function normUrl(v, kind) {
  const s = (v || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^mailto:|^tel:/i.test(s)) return s;
  if (kind === 'linkedin' && !/linkedin\./i.test(s)) return `https://www.linkedin.com/in/${s.replace(/^@/, '')}`;
  if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return `https://${s}`;
  return null;
}
