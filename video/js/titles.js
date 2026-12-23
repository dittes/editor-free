// titles.js
// Everything about text on the video: measuring, designs (title cards and lower
// thirds) and animations. A design needs only one text clip: the first line is the
// headline, the lines after it are the small print.

import { inkOn, mix } from './backdrops.js';
import { clipEnd } from './doc.js';

export const FONTS = {
  sans: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"Courier New", Courier, monospace',
  impact: 'Impact, Anton, "Arial Black", "Helvetica Neue", sans-serif',   // phones have no Impact: Anton comes with the app
  rounded: '"Arial Rounded MT Bold", "Trebuchet MS", Verdana, sans-serif',
  hand: '"Comic Sans MS", "Marker Felt", "Segoe Print", cursive',
};

// Anton in two files, so that most languages load only the first one
const ANTON = {
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext': 'U+0100-0130,U+0132-0151,U+0154-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113',
};
for (const [set, unicodeRange] of Object.entries(ANTON)) {
  document.fonts.add(new FontFace('Anton', `url(${new URL(`../vendor/fonts/Anton-${set}.woff2`, import.meta.url).href}) format("woff2")`, { unicodeRange, weight: '100 900' }));
}
let fonts = null;
/** Resolves when the font that comes with the app can be drawn. Never rejects. */
export const loadFonts = () => (fonts ||= document.fonts.load('40px Anton', 'Aa žłš').catch(() => null));

// px: padding (left, top, right, bottom) in headline sizes; sub: size of the small print;
// gap: space between headline and small print.
const LOOKS = {
  line: { sub: 0.42, gap: 0.62, pad: [0, 0, 0, 0] },
  frame: { sub: 0.4, gap: 0.3, pad: [0.9, 0.6, 0.9, 0.6] },
  block: { sub: 0.42, gap: 0.42, pad: [0.35, 0.12, 0.35, 0.12] },
  wide: { sub: 0.42, gap: 0.45, pad: [0, 0, 0, 0], track: 0.22 },
  bar: { sub: 0.62, gap: 0.1, pad: [0.55, 0.12, 0.2, 0.12] },
  boxes: { sub: 0.62, gap: 0.32, pad: [0.4, 0.14, 0.4, 0.14] },
  pill: { sub: 0.6, gap: 0.04, pad: [0.95, 0.3, 1.25, 0.3] },
  under: { sub: 0.62, gap: 0.36, pad: [0, 0, 0, 0] },
  card: { sub: 0.6, gap: 0.08, pad: [0.75, 0.36, 0.8, 0.36] },
  slant: { sub: 0.6, gap: 0.3, pad: [0.6, 0.14, 0.6, 0.14] },
  news: { sub: 0.62, gap: 0.3, pad: [0.6, 0.18, 0.6, 0.18] },
  bubble: { sub: 0.55, gap: 0.05, pad: [0.6, 0.35, 0.6, 0.35] },
};
export const LOOK_OPTIONS = [['', 'None'], ['line', 'Title with line'], ['frame', 'Frame'], ['block', 'Colour block'], ['wide', 'Cinema'], ['bar', 'Side bar'], ['boxes', 'Two boxes'], ['pill', 'Pill'], ['under', 'Underline'], ['card', 'Card'], ['slant', 'Slanted'], ['news', 'News strip'], ['bubble', 'Speech bubble']];

export const ANIMS = [['none', 'None'], ['fade', 'Fade'], ['rise', 'Rise'], ['slide', 'Slide in'], ['pop', 'Pop'], ['wipe', 'Reveal'], ['type', 'Typewriter'], ['words', 'Word by word']];
export const DESIGN_ANIM = ['design', 'Matches the design'];

const clamp = v => Math.max(0, Math.min(1, v));
const out3 = p => 1 - Math.pow(1 - p, 3);
const back = p => 1 + 2.4 * Math.pow(p - 1, 3) + 1.4 * Math.pow(p - 1, 2);
/** Part of a staged animation: 0 before a, 1 after b. */
const part = (q, a, b) => out3(clamp((q - a) / (b - a)));

// ─── Measuring ──────────────────────────────────────────────────────────────

function wrap(ctx, text, maxW) {
  const lines = [];
  let line = '';
  for (const w of text.split(/(\s+)/)) {
    const test = line + w;
    if (line && ctx.measureText(test.trimEnd()).width > maxW) { lines.push(line.trimEnd()); line = w.trimStart(); }
    else line = test;
  }
  lines.push(line.trimEnd());
  return lines;
}

const tracking = (ctx, px) => { if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`; };

/** Text layout in frame pixels: {font, px, lines, widths, rows, lineH, width, height, pad, maxW}. */
export function layoutText(ctx, c, W, H) {
  const px = Math.max(4, (c.style?.size || 0.07) * H), L = layoutAt(ctx, c, W, H, px);
  // In designs and templates a word that is wider than the box makes the text smaller
  const wide = L.look || c.style?.fit ? Math.max(0, ...L.rows.map(r => r.w / r.room)) : 0;
  return wide > 1.005 ? layoutAt(ctx, c, W, H, Math.max(4, px / wide * 0.995)) : L;
}

function layoutAt(ctx, c, W, H, px) {
  const st = c.style || {}, look = LOOKS[st.look];
  const fontOf = size => `${st.italic ? 'italic ' : ''}${st.bold ? '700' : '400'} ${size}px ${FONTS[st.font] || FONTS.sans}`;
  const font = fontOf(px);
  const maxW = Math.max(px, (c.transform?.w ?? 0.86) * W);
  const rows = [];
  ctx.save();
  const padX = look ? (look.pad[0] + look.pad[2]) * px : 0;
  let y = 0;
  String(c.text ?? '').split('\n').forEach((para, i) => {
    const small = look && i > 0, size = small ? px * look.sub : px, track = look?.track && !small ? look.track * size : 0;
    ctx.font = small ? `${st.italic ? 'italic ' : ''}400 ${size}px ${FONTS[st.font] || FONTS.sans}` : font;
    const f = ctx.font;
    tracking(ctx, track);
    if (look && i === 1) y += look.gap * px;
    const room = Math.max(px, maxW - padX);
    for (const text of wrap(ctx, look?.track && !small ? para.toUpperCase() : para, room)) {
      const h = size * 1.22;
      rows.push({ text, font: f, px: size, w: Math.max(0, ctx.measureText(text).width - track), y, h, small, track, room });
      y += h;
    }
  });
  tracking(ctx, 0);
  ctx.restore();
  const lines = rows.map(r => r.text), widths = rows.map(r => r.w);
  const pad = look ? Math.max(look.pad[1], look.pad[3]) * px : st.bg ? px * 0.32 : 0;
  return { font, px, lines, widths, rows, look: st.look || '', lineH: px * 1.22, width: Math.min(maxW, Math.max(0, ...widths)), height: y, pad, maxW };
}

/** Frame-pixel box of a text clip: {x, y, w, h} (w is the wrap width). */
export function textBox(ctx, c, W, H) {
  const L = layoutText(ctx, c, W, H);
  const cx = c.transform.x * W, cy = c.transform.y * H;
  return { x: cx - L.maxW / 2, y: cy - L.height / 2 - L.pad, w: L.maxW, h: L.height + L.pad * 2, L };
}

// ─── Animation ──────────────────────────────────────────────────────────────

/** {inQ, outQ}: progress of the entrance (0…1) and what is left of the exit (1…0). */
function animProgress(c, t) {
  const a = c.anim || {}, d = Math.max(0.05, Math.min(a.dur ?? 0.7, (clipEnd(c) - c.timelineStart) / 2));
  return {
    inQ: a.in && a.in !== 'none' ? clamp((t - c.timelineStart) / d) : 1,
    outQ: a.out && a.out !== 'none' ? clamp((clipEnd(c) - t) / d) : 1,
  };
}

export function drawText(ctx, c, W, H, alpha, t) {
  const L = layoutText(ctx, c, W, H), st = c.style || {}, anim = c.anim || {};
  const { inQ, outQ } = t === undefined ? { inQ: 1, outQ: 1 } : animProgress(c, t);
  ctx.save();
  ctx.translate(c.transform.x * W, c.transform.y * H);
  if (c.transform.rotation) ctx.rotate(c.transform.rotation * Math.PI / 180);
  let design = 1, chars = Infinity, words = Infinity;
  for (const [type, q] of [[anim.in, inQ], [anim.out, outQ]]) {
    if (q >= 1) continue;
    const e = out3(q);
    if (type === 'design') { if (L.look) design = Math.min(design, q); else alpha *= e; }
    else if (type === 'type') chars = Math.min(chars, Math.floor(q * L.lines.join('').length + 0.001));
    else if (type === 'words') words = Math.min(words, q * L.lines.join(' ').split(/\s+/).length);
    else if (type === 'pop') { const s = Math.max(0.01, back(q)); ctx.scale(s, s); alpha *= clamp(q * 3); }
    else if (type === 'rise') { ctx.translate(0, (1 - e) * L.px * 0.9); alpha *= e; }
    else if (type === 'slide') { ctx.translate(-(1 - e) * W * 0.25, 0); alpha *= clamp(e * 1.3); }
    else if (type === 'wipe') {
      // Uncover the text itself, not the empty rest of its box
      const m = L.pad + L.px * 0.7, look = L.look && LOOKS[L.look].pad, w = L.width + (look ? (look[0] + look[2]) * L.px : 0) + m * 2;
      const x = st.align === 'left' ? -L.maxW / 2 - m : st.align === 'right' ? L.maxW / 2 + m - w : -w / 2;
      ctx.beginPath(); ctx.rect(x, -L.height / 2 - m, w * e, L.height + m * 2); ctx.clip();
    } else alpha *= e;
  }
  ctx.globalAlpha = alpha;
  ctx.textBaseline = 'middle';
  if (L.look) drawLook(ctx, st, L, alpha, design, W, H, c.transform);
  else drawPlain(ctx, st, L, alpha, chars, words);
  ctx.restore();
}

function drawPlain(ctx, st, L, alpha, chars, words) {
  const align = st.align || 'center', top = -L.height / 2;
  ctx.font = L.font;
  ctx.textAlign = 'left';
  let seenChars = 0, seenWords = 0;
  L.rows.forEach((row, i) => {
    const w = row.w, x = align === 'left' ? -L.maxW / 2 : align === 'right' ? L.maxW / 2 - w : -w / 2, y = top + row.y + row.h / 2;
    let text = row.text;
    if (chars < Infinity) { text = text.slice(0, Math.max(0, chars - seenChars)); seenChars += row.text.length; }
    const count = row.text.split(/\s+/).filter(Boolean).length;
    if (st.bg && text && !(words <= seenWords)) {
      ctx.fillStyle = st.bg;
      ctx.globalAlpha = alpha * (st.bgOpacity ?? 0.78);
      const first = i === 0, last = i === L.rows.length - 1, shown = chars < Infinity ? ctx.measureText(text).width : w;
      roundRect(ctx, x - L.pad, y - L.lineH / 2 - (first ? L.pad * 0.6 : 0), shown + L.pad * 2, L.lineH + (first ? L.pad * 0.6 : 0) + (last ? L.pad * 0.6 : 0), L.px * 0.14);
      ctx.fill();
      ctx.globalAlpha = alpha;
    }
    if (words === Infinity) { ink(ctx, st, L, text, x, y); seenWords += count; return; }
    // Word by word: each word pops in after the one before it
    let at = 0;
    for (const word of row.text.split(/(\s+)/)) {
      if (word.trim()) {
        const q = clamp(words - seenWords++);
        if (q > 0) {
          const wx = x + ctx.measureText(row.text.slice(0, at)).width, ww = ctx.measureText(word).width, s = 0.6 + 0.4 * back(q);
          ctx.save();
          ctx.globalAlpha = alpha * clamp(q * 2);
          ctx.translate(wx + ww / 2, y); ctx.scale(s, s);
          ink(ctx, st, L, word, -ww / 2, 0);
          ctx.restore();
        }
      }
      at += word.length;
    }
  });
}

function ink(ctx, st, L, text, x, y) {
  if (st.outline) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, L.px * 0.12);
    ctx.strokeStyle = st.outlineColor || 'rgba(0,0,0,.85)';
    ctx.strokeText(text, x, y);
  } else if (!st.bg && !st.noShadow) shadow(ctx, L.px);
  ctx.fillStyle = st.color || '#fff';
  ctx.fillText(text, x, y);
  ctx.shadowColor = 'transparent';
}

function shadow(ctx, px, k = 1) {
  ctx.shadowColor = `rgba(0,0,0,${0.55 * k})`;
  ctx.shadowBlur = px * 0.12;
  ctx.shadowOffsetY = px * 0.03;
}

// ─── Designs ────────────────────────────────────────────────────────────────

function drawLook(ctx, st, L, alpha, q, W, H, tr) {
  const px = L.px, look = LOOKS[L.look], accent = st.accent || '#7c3aed', color = st.color || '#ffffff';
  const align = st.align || 'left', [pl, pt, pr, pb] = look.pad.map(v => v * px);
  const heads = L.rows.filter(r => !r.small), subs = L.rows.filter(r => r.small);
  const block = L.width + pl + pr;
  const x0 = align === 'left' ? -L.maxW / 2 : align === 'right' ? L.maxW / 2 - block : -block / 2;   // left edge of the design
  const top = -L.height / 2;
  const text = (row, fill, { a = 1, dy = 0, dx = 0, shade = false, x, clip } = {}) => {
    if (!row.text || a <= 0) return;
    ctx.save();
    if (clip) { ctx.beginPath(); ctx.rect(...clip); ctx.clip(); }
    ctx.font = row.font; ctx.textAlign = 'left'; ctx.globalAlpha = alpha * a;
    tracking(ctx, row.track);
    if (shade && !st.noShadow) shadow(ctx, px, 0.9);
    ctx.fillStyle = fill;
    const inner = align === 'left' ? x0 + pl : align === 'right' ? x0 + block - pr - row.w : x0 + pl + (L.width - row.w) / 2;
    ctx.fillText(row.text, (x ?? inner) + dx, top + row.y + row.h / 2 + dy);
    ctx.restore();
  };
  // Text that rises out of an invisible slot
  const lift = (row, fill, a, b, opt = {}) => {
    const p = part(q, a, b);
    text(row, fill, { ...opt, a: p > 0 ? 1 : 0, dy: (1 - p) * row.h * 1.1, clip: [-W * 2, top + row.y - row.h * 0.15, W * 4, row.h * 1.3] });
  };
  const box = (x, y, w, h, r, fill, a = 1) => { if (w <= 0 || h <= 0 || a <= 0) return; ctx.globalAlpha = alpha * a; ctx.fillStyle = fill; roundRect(ctx, x, y, w, h, r); ctx.fill(); ctx.globalAlpha = alpha; };
  const span = rows => ({ w: Math.max(0, ...rows.map(r => r.w)), y: top + (rows[0]?.y ?? 0), h: rows.reduce((m, r) => m + r.h, 0) });
  const hs = span(heads), ss = span(subs);
  const strip = (s, x, w, fill, p, r = 0) => box(align === 'right' ? x + w * (1 - p) : align === 'center' ? x + w * (1 - p) / 2 : x, s.y - pt, w * p, s.h + pt + pb, r, fill);
  const edge = w => (align === 'left' ? x0 : align === 'right' ? x0 + block - w : -w / 2);

  switch (L.look) {
    case 'line': {
      const p = part(q, 0, 0.6), w = Math.min(L.maxW, Math.max(px * 2.2, hs.w * 0.42)) * p, y = hs.y + hs.h + (subs.length ? look.gap : 0.35) * px * 0.42;
      box(align === 'left' ? x0 : align === 'right' ? x0 + block - w : -w / 2, y, w, Math.max(2, px * 0.075), px * 0.04, accent);
      heads.forEach(r => lift(r, color, 0.15, 0.75, { shade: true }));
      subs.forEach(r => text(r, color, { a: 0.88 * part(q, 0.5, 1), dy: (1 - part(q, 0.5, 1)) * r.h * 0.6, shade: true }));
      break;
    }
    case 'frame': {
      const y = top - pt, h = L.height + pt + pb, p = part(q, 0, 0.7), lw = Math.max(2, px * 0.075), len = 2 * (block + h);
      ctx.strokeStyle = accent; ctx.lineWidth = lw; ctx.setLineDash([len * p, len]);
      ctx.strokeRect(x0, y, block, h); ctx.setLineDash([]);
      heads.forEach(r => lift(r, color, 0.3, 0.85, { shade: true }));
      subs.forEach(r => text(r, color, { a: 0.88 * part(q, 0.6, 1), shade: true }));
      break;
    }
    case 'block': {
      for (const r of heads) { const w = r.w + pl + pr; strip({ y: top + r.y, h: r.h }, edge(w), w, accent, part(q, 0, 0.5)); }
      heads.forEach(r => lift(r, inkOn(accent), 0.3, 0.8, { x: edge(r.w + pl + pr) + pl }));
      subs.forEach(r => text(r, color, { a: part(q, 0.6, 1), dx: (1 - part(q, 0.6, 1)) * -px * 0.4, shade: true, x: align === 'left' ? x0 : undefined }));
      break;
    }
    case 'wide': {
      const p = part(q, 0, 1);
      heads.forEach(r => { ctx.save(); const s = 0.94 + 0.06 * p; ctx.scale(s, s); text(r, color, { a: p, shade: true }); ctx.restore(); });
      subs.forEach(r => text(r, accent, { a: part(q, 0.45, 1), shade: true }));
      break;
    }
    case 'bar': {
      const h = L.height + pt + pb, p = part(q, 0, 0.5), w = Math.max(3, px * 0.14);
      const bx = align === 'right' ? x0 + block - w : x0;
      box(bx, top - pt + h * (1 - p) / 2, w, h * p, w / 2, accent);
      const from = align === 'right' ? 1 : -1, clip = align === 'right' ? [bx - W * 2, -H, W * 2 - px * 0.1, H * 2] : [bx + w + px * 0.1, -H, W * 3, H * 2];
      const shift = align === 'right' ? { x0: px * 0.35 } : { x0: 0 };
      heads.forEach(r => text(r, color, { a: part(q, 0.2, 0.7) > 0 ? 1 : 0, dx: from * (1 - part(q, 0.2, 0.8)) * (r.w + px) - shift.x0, clip, shade: true }));
      subs.forEach(r => text(r, color, { a: part(q, 0.35, 0.9) > 0 ? 0.88 : 0, dx: from * (1 - part(q, 0.35, 1)) * (r.w + px) - shift.x0, clip, shade: true }));
      break;
    }
    case 'boxes': {
      const hw = hs.w + pl + pr, sw = ss.w + pl + pr;
      if (subs.length) strip(ss, edge(sw), sw, '#141519', part(q, 0.25, 0.75));
      strip(hs, edge(hw), hw, accent, part(q, 0, 0.55));
      heads.forEach(r => lift(r, inkOn(accent), 0.3, 0.8, { x: edge(hw) + pl }));
      subs.forEach(r => lift(r, '#ffffff', 0.5, 1, { x: edge(sw) + pl }));
      break;
    }
    case 'pill': {
      const h = L.height + pt + pb, p = part(q, 0, 0.6), w = h + (Math.max(0, block - h)) * p, s = Math.max(0.01, part(q, 0, 0.35));
      const x = align === 'left' ? x0 : align === 'right' ? x0 + block - w : -w / 2, y = top - pt + h * (1 - s) / 2;
      box(x, y, w * s, h * s, h * s / 2, st.bg || '#ffffff');
      const d = px * 0.16;
      ctx.globalAlpha = alpha * s; ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(x + px * 0.55, top - pt + h / 2, d * s, 0, 7); ctx.fill(); ctx.globalAlpha = alpha;
      const fill = inkOn(st.bg || '#ffffff');
      heads.forEach(r => text(r, fill, { a: part(q, 0.5, 0.9), x: x0 + pl }));
      subs.forEach(r => text(r, mix(fill, st.bg || '#ffffff', 0.35), { a: part(q, 0.6, 1), x: x0 + pl }));
      break;
    }
    case 'under': {
      const p = part(q, 0, 0.6), w = Math.max(hs.w, ss.w) * p, y = hs.y + hs.h + px * 0.1;
      box(edge(w), y, w, Math.max(2, px * 0.09), 0, accent);
      heads.forEach(r => lift(r, color, 0.25, 0.8, { shade: true }));
      subs.forEach(r => { const k = part(q, 0.4, 1); text(r, color, { a: k > 0 ? 0.9 : 0, dy: -(1 - k) * r.h * 1.2, clip: [-W * 2, y + px * 0.09, W * 4, H], shade: true }); });
      break;
    }
    case 'card': {
      const h = L.height + pt + pb, p = part(q, 0, 0.7), dx = (align === 'right' ? 1 : -1) * (1 - p) * px * 1.5, bg = st.bg || '#ffffff', fill = inkOn(bg);
      ctx.save(); ctx.translate(dx, 0); ctx.globalAlpha = alpha * p;
      ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = px * 0.5; ctx.shadowOffsetY = px * 0.12;
      ctx.fillStyle = bg; roundRect(ctx, x0, top - pt, block, h, px * 0.28); ctx.fill(); ctx.shadowColor = 'transparent';
      roundRect(ctx, x0 + px * 0.28, top - pt + h * 0.2, px * 0.12, h * 0.6, px * 0.06); ctx.fillStyle = accent; ctx.fill();
      heads.forEach(r => text(r, fill, { a: p, x: x0 + pl }));
      subs.forEach(r => text(r, mix(fill, bg, 0.35), { a: p, x: x0 + pl }));
      ctx.restore();
      break;
    }
    case 'slant': {
      const sk = px * 0.28, para = (s, x, w, fill, p) => { if (p <= 0) return; ctx.fillStyle = fill; ctx.beginPath(); const y = s.y - pt, h = s.h + pt + pb; ctx.moveTo(x + sk, y); ctx.lineTo(x + sk + (w - sk) * p, y); ctx.lineTo(x + (w - sk) * p, y + h); ctx.lineTo(x, y + h); ctx.fill(); };
      const hw = hs.w + pl + pr, sw = ss.w + pl + pr, step = align === 'right' ? -px * 0.35 : px * 0.35;
      if (subs.length) para(ss, edge(sw) + step, sw, st.bg || '#141519', part(q, 0.25, 0.8));
      para(hs, edge(hw), hw, accent, part(q, 0, 0.6));
      heads.forEach(r => text(r, inkOn(accent), { a: part(q, 0.35, 0.8), x: edge(hw) + pl }));
      subs.forEach(r => text(r, inkOn(st.bg || '#141519'), { a: part(q, 0.6, 1), x: edge(sw) + step + pl }));
      break;
    }
    case 'news': {
      // A strip across the whole picture, wherever the text sits
      const left = -tr.x * W, p = part(q, 0, 0.6), hw = hs.w + pl + pr, y = hs.y - pt, hh = hs.h + pt + pb, x = left + W * 0.05;
      if (subs.length) box(left, ss.y - pt, W * p, ss.h + pt + pb, 0, st.bg || '#ffffff', 0.96);
      box(x, y, hw * part(q, 0.15, 0.7), hh, 0, accent);
      heads.forEach(r => lift(r, inkOn(accent), 0.4, 0.85, { x: x + pl }));
      subs.forEach(r => lift(r, inkOn(st.bg || '#ffffff'), 0.5, 1, { x: x + pl }));
      break;
    }
    case 'bubble': {
      const h = L.height + pt + pb, s = q >= 1 ? 1 : Math.max(0.01, back(clamp(q / 0.7))), bg = st.bg || accent, y = top - pt;
      ctx.save(); ctx.translate(x0 + px, y + h); ctx.scale(s, s); ctx.translate(-x0 - px, -y - h);
      ctx.fillStyle = bg; ctx.globalAlpha = alpha * clamp(q * 3);
      roundRect(ctx, x0, y, block, h, px * 0.5); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x0 + px * 0.7, y + h - 1); ctx.lineTo(x0 + px * 0.45, y + h + px * 0.42); ctx.lineTo(x0 + px * 1.35, y + h - 1); ctx.fill();
      heads.concat(subs).forEach(r => text(r, inkOn(bg), { a: clamp(q * 3), x: x0 + pl }));
      ctx.restore();
      break;
    }
    default:
  }
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, Math.max(0, r));
  else ctx.rect(x, y, w, h);
}
