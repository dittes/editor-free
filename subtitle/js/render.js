// render.js
// Draws subtitles onto a canvas. The preview and the exported video both use this, so they look the same.

import { FONTS } from './styles.js';
import { runs, anchorOf } from './markup.js';
import { balance } from './formats.js';

const rgba = (h, a) => `rgba(${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)},${a})`;
const ease = x => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

/** When each word is spoken: from the time stamps in the text, else by its share of the letters. */
function timeWords(words, cue) {
  const stamped = words.some(w => w.at != null), total = words.reduce((n, w) => n + w.text.trim().length + 1, 0) || 1, d = cue.end - cue.start;
  let k = 0;
  for (const w of words) {
    w.from = stamped ? w.at ?? cue.start : cue.start + d * k / total;
    k += w.text.trim().length + 1;
    w.to = cue.start + d * k / total;
  }
  if (stamped) words.forEach((w, i) => { w.to = words.slice(i + 1).find(x => x.from > w.from)?.from ?? cue.end; });
}

/** Words with their format, broken into lines that fit. */
function layout(ctx, cue, text, v, W, H) {
  const px = v.size * Math.min(W, H) / 100, stack = FONTS[v.font].stack, space = px * 0.26 + v.spacing / 100 * px;
  const src = anchorOf({ text, set: cue.set });
  const words = [];
  let fresh = true, row = 0;
  for (const r of runs(text, cue.start)) {
    const parts = r.text.split(/(\n|\s+)/);
    for (const p of parts) {
      if (p === '\n' || /\n/.test(p)) { row++; fresh = true; continue; }
      if (!p) continue;
      if (/^\s+$/.test(p)) { fresh = true; continue; }
      const w = { text: v.upper ? p.toLocaleUpperCase() : p, i: r.i || v.italic, b: r.b || v.bold, u: r.u, colour: r.colour, at: r.at, row, glue: !fresh };
      // Chinese and Japanese have no spaces, so a line may break after every character
      if (/[\u3040-\u30ff\u3400-\u9fff]/.test(w.text)) [...w.text].forEach((ch, i) => words.push({ ...w, text: ch, glue: i ? true : w.glue, soft: i > 0 })); else words.push(w);
      fresh = false;
    }
  }
  for (const w of words) { ctx.font = w.font = `${w.i ? 'italic ' : ''}${w.b ? 700 : 400} ${px}px ${stack}`; spacing(ctx, v, px); w.w = ctx.measureText(w.text).width; }
  const max = W * v.width / 100, lines = [];
  let line = null, lastRow = -1;
  words.forEach((w, i) => {
    const gap = w.glue || !line || w.row !== lastRow ? 0 : space;
    // A word made of several pieces (half of it italic) stays together
    let need = w.w; for (let k = i + 1; words[k]?.glue && !words[k].soft; k++) need += words[k].w;
    if (!line || w.row !== lastRow || (line.w + gap + (w.glue && !w.soft ? 0 : need) > max && line.words.length && (!w.glue || w.soft))) { line = { words: [], w: 0 }; lines.push(line); w.x = 0; } else w.x = line.w + gap;
    line.w = w.x + w.w; line.words.push(w); lastRow = w.row;
  });
  const lh = px * v.lineHeight;
  return { lines, words, px, lh, place: src === 2 ? v.place : src, w: Math.max(0, ...lines.map(l => l.w)), h: lines.length * lh };
}
const spacing = (ctx, v, px) => { if ('letterSpacing' in ctx) ctx.letterSpacing = `${v.spacing / 100 * px}px`; };

/** Draw every subtitle that is visible at ms. which: 'text' | 'tr' | 'both'. Returns the boxes drawn: [{ id, x, y, w, h }]. */
export function drawCues(ctx, W, H, cues, v, ms, { which = 'text' } = {}) {
  const used = {}, out = [];
  for (const c of cues) {
    if (ms < c.start || ms >= c.end) continue;
    for (const [k, part] of (which === 'both' ? [c.tr, c.text] : [which === 'tr' ? c.tr || c.text : c.text]).entries()) {
      if (!part?.trim()) continue;
      const small = which === 'both' && k === 1 && c.tr ? { ...v, size: v.size * 0.78, words: 'none' } : v;
      const b = drawOne(ctx, W, H, c, part, small, ms, used);
      if (b) out.push({ id: c.id, ...b });
    }
  }
  return out;
}

function drawOne(ctx, W, H, cue, text, v, ms, used) {
  ctx.save();
  const L = layout(ctx, cue, text, v, W, H);
  if (!L.words.length) { ctx.restore(); return null; }
  const { px, lh, place } = L, m = v.margin * Math.min(W, H) / 100, col = (place - 1) % 3, zone = Math.floor((place - 1) / 3);
  const pad = v.box === 'none' ? 0 : px * 0.32, side = W * (100 - v.width) / 200;
  const taken = used[zone] || 0, full = L.h + pad * 1.4;
  used[zone] = taken + full + px * 0.15;
  const y0 = zone === 0 ? H - m - taken - L.h - pad * 0.7 : zone === 2 ? m + taken + pad * 0.7 : (H - L.h) / 2 + taken;
  const ax = l => (col === 0 ? side : col === 2 ? W - side - l : (W - l) / 2);
  // Coming in and going out
  const inn = ease((ms - cue.start) / 220), off = Math.min(1, (cue.end - ms) / 160);
  if (v.anim === 'fade') ctx.globalAlpha = Math.min(inn, off);
  if (v.anim === 'rise') { ctx.globalAlpha = Math.min(inn, off); ctx.translate(0, (1 - inn) * px * 0.7); }
  if (v.anim === 'pop') { const k = 0.72 + 0.28 * (inn < 1 ? inn * (1.9 - 0.9 * inn) : 1), cx = ax(L.w) + L.w / 2, cy = y0 + L.h / 2; ctx.globalAlpha = Math.min(1, inn * 1.6); ctx.translate(cx, cy); ctx.scale(k, k); ctx.translate(-cx, -cy); }
  const alpha = ctx.globalAlpha;
  const r = Math.min(v.radius * lh, lh / 2);
  ctx.fillStyle = rgba(v.boxColor, v.boxOpacity);
  if (v.box === 'bar') ctx.fillRect(0, y0 - pad * 0.7, W, L.h + pad * 1.4);
  if (v.box === 'block') { round(ctx, ax(L.w) - pad * 1.2, y0 - pad * 0.7, L.w + pad * 2.4, L.h + pad * 1.4, r); ctx.fill(); }
  if (v.box === 'line') L.lines.forEach((l, i) => { const last = i === L.lines.length - 1, x = ax(l.w) - pad; round(ctx, x, y0 + i * lh - (i ? 0 : pad * 0.25), l.w + pad * 2, lh + (last ? pad * 0.25 : 0) + (i ? 0 : pad * 0.25) + (last ? 0 : 0.5), r); ctx.fill(); });
  if (v.words !== 'none') timeWords(L.words, cue);
  ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round'; ctx.miterLimit = 2;
  const base = lh / 2 + px * 0.35, all = fn => L.lines.forEach((l, i) => { const x = ax(l.w), y = y0 + i * lh + base; for (const w of l.words) { if (v.words === 'reveal' && ms < w.from) continue; ctx.font = w.font; fn(w, x + w.x, y); } });
  spacing(ctx, v, px);
  // Everything behind first, so that an outline never covers the letter next to it
  if (v.words === 'box') all((w, x, y) => { if (ms < w.from || ms >= w.to) return; ctx.fillStyle = v.wordColor; round(ctx, x - px * 0.14, y - px * 0.92, w.w + px * 0.28, px * 1.2, px * 0.18); ctx.fill(); });
  if (v.glow) { ctx.shadowColor = v.glowColor; for (const k of [1, 0.45]) { ctx.shadowBlur = v.glow / 100 * px * 4 * k; all((w, x, y) => { ctx.fillStyle = v.glowColor; ctx.fillText(w.text, x, y); }); } ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; }
  if (v.shadow) { ctx.shadowColor = `rgba(0,0,0,${0.85 * alpha})`; ctx.shadowBlur = v.shadow / 100 * px * 1.6; ctx.shadowOffsetY = v.shadow / 100 * px * 0.7; all((w, x, y) => { ctx.fillStyle = v.outline ? v.outlineColor : v.color; ctx.fillText(w.text, x, y); }); ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; }
  if (v.outline) { ctx.strokeStyle = v.outlineColor; ctx.lineWidth = v.outline / 100 * px * 2; all((w, x, y) => ctx.strokeText(w.text, x, y)); }
  all((w, x, y) => {
    const on = v.words === 'colour' && ms >= w.from && ms < w.to;
    ctx.fillStyle = on ? v.wordColor : w.colour || v.color;
    ctx.fillText(w.text, x, y);
    if (v.words === 'fill' && ms > w.from) {
      ctx.save(); ctx.beginPath(); ctx.rect(x - px * 0.1, y - px * 1.2, (w.w + px * 0.2) * Math.min(1, (ms - w.from) / Math.max(1, w.to - w.from)), px * 1.8); ctx.clip();
      ctx.fillStyle = v.wordColor; ctx.fillText(w.text, x, y); ctx.restore();
    }
    if (w.u) ctx.fillRect(x, y + px * 0.1, w.w, px * 0.06);
  });
  ctx.restore();
  return { x: ax(L.w) - pad, y: y0 - pad * 0.7, w: L.w + pad * 2, h: L.h + pad * 1.4, lines: L.lines.length };
}

function round(ctx, x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }

/** A small picture of a style, for the gallery. */
export function styleThumb(canvas, v, text, { ms = 700, back = ['#5b6b8c', '#1a2030'] } = {}) {
  const ctx = canvas.getContext('2d'), { width: W, height: H } = canvas;
  if (typeof back === 'function') back(ctx, W, H);
  else { const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, back[0]); g.addColorStop(1, back[1]); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  // Larger than in a real video, or nobody could read it here
  const k = Math.min(3.1, 24 / v.size), big = { ...v, size: v.size * k, margin: Math.min(12, v.margin), width: 94, place: [5, 8].includes(v.place) ? 5 : v.place, anim: 'none' };
  drawCues(ctx, W, H, [{ id: 't', start: 0, end: 1400, text: balance(text, 14) }], big, ms);
}
