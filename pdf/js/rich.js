// rich.js
// Text of the page while it is being edited: turning lines of a PDF back into a paragraph that
// wraps, with the fonts and colours of each part, and turning that into lines again for saving.
//
// A text object has text, styles[] and runs [[number of letters, style], …]. styles[0] is the main
// one. U+00AD marks where the page had split a word; it only shows as a hyphen at the end of a line.

import { FACES, pageFonts, loadFace, codeWidth } from './faces.js';
import { pageTexts } from './content.js';
import { sampleColors } from './viewer.js';

export const SHY = '\u00ad';
const BASE = { helvetica: 0.947, times: 0.9375, courier: 0.866 };
const CJK = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\u3000-\u303f\uff00-\uffef]/u;
const BULLET = /^\s*([•·▪◦‣–—*-]|\(?(\d{1,3}|[a-zA-Z]|[ivx]{1,5})[.)])(\s|$)/;

// ─── Lines to paragraphs ──────────────────────────────────────────────────────

/** Small raised or lowered text (footnote numbers, H₂O) belongs to the line it sits on. */
function joinRaised(lines) {
  const out = lines.map(l => ({ ...l, items: [...l.items] }));
  for (const s of [...out]) {
    const host = out.find(h => {
      if (h === s || h.raisedInto || s.size > h.size * 0.85 || s.size < h.size * 0.35 || s.x1 - s.x0 > h.size * 6) return false;
      const up = (h.base - s.base) / h.size;
      return up > -0.35 && up < 0.7 && Math.abs(up) > 0.02 && s.x0 >= h.x0 - h.size * 0.1 && s.x0 <= h.x1 + h.size * 0.35;
    });
    if (!host) continue;
    s.raisedInto = host;
    host.items.push(...s.items.map(it => ({ ...it, rise: (host.base - s.base) / host.size })));
    host.x1 = Math.max(host.x1, s.x1);
  }
  const kept = out.filter(l => !l.raisedInto);
  for (const l of kept) l.items.sort((a, b) => a.x - b.x);
  return kept;
}

/** Width of the first word of a line, from its share of the run it is in. */
function firstWord(l) {
  let w = 0;
  for (const it of l.items) {
    const m = it.str.trimStart().match(/^([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]|\S+)/u);
    if (!m) { if (w) break; continue; }
    w += it.w * m[0].length / it.str.length;
    if (m[0].length < it.str.trimStart().length) break;
    const next = l.items[l.items.indexOf(it) + 1];
    if (next && next.x - it.x - it.w > l.size * 0.15) break;
  }
  return w;
}

const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
const middle = l => (l.x0 + l.x1) / 2;

/** Lines that belong together (same size and font, even spacing, same column) become paragraphs. */
export function groupBlocks(rawLines, W, H) {
  const blocks = [];
  const lines = joinRaised(rawLines).sort((a, b) => a.base - b.base || a.x0 - b.x0);
  for (const l of lines) {
    let target = null;
    for (const b of blocks) {
      const last = b.lines[b.lines.length - 1];
      const gap = l.base - last.base;
      if (Math.abs(l.size - b.size) > b.size * 0.12 || l.family !== b.family) continue;
      if (gap < l.size * 0.9 || gap > l.size * 1.8) continue;
      if (b.gap && Math.abs(gap - b.gap) > l.size * 0.25) continue;
      if (l.x0 > b.x1 || l.x1 < b.x0) continue;
      const centred = Math.abs(middle(l) - middle(last)) < l.size * 0.35;
      if (Math.abs(l.x0 - b.x0) > l.size * 2.2 && !centred) continue;
      // Numbers under each other are cells of a table, each to be edited on its own
      if (!/\p{L}{2}/u.test(l.str) && !/\p{L}{2}/u.test(last.str)) continue;
      if (BULLET.test(l.str) && Math.abs(l.x0 - b.x0) < l.size * 2.2 && !centred) continue;
      // An indented line under text that already runs along the left edge starts a new paragraph
      const body = b.lines.length > 1 ? Math.min(...b.lines.slice(1).map(x => x.x0)) : null;
      if (body !== null && !centred && l.x0 - body > l.size * 0.7 && Math.abs(last.x0 - body) < l.size * 0.3) continue;
      target = b; break;
    }
    if (target) {
      target.gap ||= l.base - target.lines[target.lines.length - 1].base;
      target.lines.push(l);
      target.x0 = Math.min(target.x0, l.x0); target.x1 = Math.max(target.x1, l.x1);
      target.base = l.base;
    } else {
      blocks.push({ lines: [l], x0: l.x0, x1: l.x1, top: l.top, base: l.base, size: l.size, family: l.family, fontName: l.fontName, gap: 0 });
    }
  }
  for (const b of blocks) {
    b.str = b.lines.map(l => l.str).join('\n');
    b.frac = { x: b.x0 / W, y: b.top / H, w: (b.x1 - b.x0) / W, h: (b.base - b.top + b.size * 0.25) / H };
  }
  return blocks;
}

function alignment(b, W) {
  const ls = b.lines, spread = f => Math.max(...ls.map(f)) - Math.min(...ls.map(f));
  if (ls.length === 1) {
    const l = ls[0];
    return Math.abs(middle(l) - W / 2) < 1.5 && l.x0 > W * 0.15 ? 'center' : 'left';
  }
  if (spread(middle) < b.size * 0.35 && spread(l => l.x0) > b.size * 0.5) return 'center';
  if (spread(l => l.x1) < 1 && spread(l => l.x0) > b.size * 2.2) return 'right';
  // Commas and hyphens may stick out a little in well-set text, so the edge is where most lines end
  const inner = ls.slice(0, -1), edge = median(inner.map(l => l.x1));
  const even = inner.filter(l => Math.abs(edge - l.x1) < Math.max(1, b.size * 0.33)).length;
  return ls.length > 2 && even >= inner.length * 0.8 ? 'justify' : 'left';
}

// ─── A paragraph of the page as a text object ─────────────────────────────────

/** Text, runs, styles and layout of a block, as the fields of a text object. */
export async function richBlock(src, index, info, block, canvas) {
  const [fonts, drawn] = await Promise.all([pageFonts(src, index), pageTexts(src, index)]);
  const styles = [], keys = new Map(), chars = [];
  let scan = false, noSpace = false;
  let align = alignment(block, info.W);
  const full = block.lines.map((l, n) => !!block.lines[n + 1] && l.x1 + block.size * 0.2 + firstWord(block.lines[n + 1]) > block.x1 - block.size * 0.1);
  // Lists and addresses keep their lines, running text flows
  const flows = align !== 'center' && align !== 'right' && full.filter(Boolean).length >= (block.lines.length - 1) * 0.6 && block.lines.length > 1;
  const box = { x: block.frac.x, y: block.frac.y, w: block.frac.w, h: block.frac.h };
  const colors = sampleColors(canvas, box);

  const styleOf = async it => {
    const f = fonts.byName.get(it.fontName);
    const op = drawn.filter(d => Math.abs(d.y - it.py) < 0.6 && d.x <= it.px + 0.6).sort((a, b) => b.x - a.x)[0];
    const color = op?.color || sampleColors(canvas, { x: it.x / info.W, y: it.top / info.H, w: Math.max(it.w, 1) / info.W, h: it.size / info.H }).fg;
    // Letters over a recognised scan are invisible and only roughly sized: use a plain font there
    if (op?.hidden) scan = true;
    const face = op?.hidden ? null : await loadFace(f);
    const k = Math.abs(it.size / block.size - 1) > 0.03 ? Math.round(it.size / block.size * 1000) / 1000 : 0;
    const rise = it.rise ? Math.round(it.rise * 1000) / 1000 : 0;
    const s = {
      font: op?.hidden ? 'helvetica' : f ? f.kind : /mono/i.test(it.family) ? 'courier' : /serif/i.test(it.family) && !/sans/i.test(it.family) ? 'times' : 'helvetica',
      bold: !op?.hidden && !!f?.bold, italic: !op?.hidden && !!f?.italic, color,
      ...(face ? { face: f.key } : {}), ...(k ? { k } : {}), ...(rise ? { rise } : {}),
    };
    const id = JSON.stringify(s);
    if (!keys.has(id)) { keys.set(id, styles.length); styles.push(s); }
    return { i: keys.get(id), info: f };
  };

  const put = (text, i) => { for (const ch of text) chars.push([ch, i]); };
  const natural = [];   // per line: real width, width of its letters, number of letters and spaces
  let last = 0;
  const starts = [];
  for (let n = 0; n < block.lines.length; n++) {
    const l = block.lines[n], from = chars.length;
    if (n && chars[from - 1]?.[0] !== '\n') starts.push(chars.slice(0, from).reduce((a, c) => a + c[0].length, 0));
    let x = null, sum = 0, known = true;
    for (const it of l.items) {
      const { i, info: f } = await styleOf(it);
      const prev = chars[chars.length - 1]?.[0];
      if (x !== null && it.x - x > it.size * 0.15 && prev !== ' ' && !it.str.startsWith(' ')) put(' ', last);
      put(it.str, i);
      last = i; x = it.x + it.w;
      const face = f && FACES.get(f.key);
      if (!face) known = false;
      else for (const ch of it.str) sum += (face.chars.has(ch) ? face.width(ch) : ch === ' ' ? (noSpace = true, 250) : (known = false, 0)) / 1000 * it.size;
    }
    while (chars.length > from && /\s/.test(chars[chars.length - 1][0])) chars.pop();
    const own = chars.slice(from);
    natural.push({ w: l.x1 - l.x0, sum: known ? sum : null, letters: own.length, spaces: own.filter(c => c[0] === ' ').length });
    const next = block.lines[n + 1];
    if (!next) break;
    if (!flows || !full[n]) { put('\n', last); continue; }
    const tail = own.map(c => c[0]).join('').match(/(\p{L}+)[-‐\u00ad]$/u), head = next.str.match(/^\p{Ll}+/u);
    if (tail && head) {
      // The page split a word here, unless it is written with a hyphen somewhere else too
      const compound = info.lines.some(x => x.str.includes(`${tail[1]}-${head[0]}`));
      if (!compound) { chars.pop(); put(SHY, last); }
    } else if (!/[-–—]$/.test(own.map(c => c[0]).join('')) && !(CJK.test(own[own.length - 1]?.[0]) && CJK.test(next.str[0]))) put(' ', last);
  }

  // The most used style comes first; it sets the line's baseline
  const count = styles.map((_, i) => chars.filter(c => c[1] === i).length);
  const order = styles.map((_, i) => i).sort((a, b) => (!!styles[a].rise - !!styles[b].rise) || count[b] - count[a]);
  const runs = [];
  for (const [ch, i] of chars) {
    const s = order.indexOf(i), r = runs[runs.length - 1];
    if (r && r[1] === s) r[0] += ch.length; else runs.push([ch.length, s]);
  }
  const main = styles[order[0]];
  const sure = natural.every(n => n.sum !== null);
  if (flows && natural.length === 2 && align === 'left' && sure && natural[0].spaces > 2) {
    // Two lines: wider gaps in the first than in the last one mean it was set justified
    const [a, z] = natural.map(n => (n.w - n.sum) / Math.max(1, n.spaces) / block.size);
    if (a - z > 0.03) align = 'justify';
  }
  const o = {
    text: chars.map(c => c[0]).join(''), runs, styles: order.map(i => styles[i]),
    font: main.font, bold: main.bold, italic: main.italic, color: main.color, align, flows, starts,
    bl: main.face ? Math.round(FACES.get(main.face).base * 10000) / 10000 : BASE[main.font], bg: colors.bg,
  };
  if (block.lines.length > 1) {
    const rest = Math.min(...block.lines.slice(1).map(l => l.x0)), indent = block.lines[0].x0 - rest;
    if (align === 'justify') o.right = median(block.lines.slice(0, -1).map(l => l.x1));
    if (align === 'center') {
      // A longer title may use the free space on both sides
      const others = info.lines.filter(l => !block.lines.some(b => Math.abs(b.base - l.base) < 0.1 && l.x0 >= b.x0 - 1 && l.x1 <= b.x1 + 1) && l.base > block.top && l.top < block.base);
      const left = Math.max(block.size * 2, ...others.filter(l => l.x1 <= block.x0 + 1).map(l => l.x1 + block.size)), right = Math.min(info.W - block.size * 2, ...others.filter(l => l.x0 >= block.x1 - 1).map(l => l.x0 - block.size));
      o.slack = Math.max(0, Math.min(block.x0 - left, right - block.x1));
    }
    if ((align === 'left' || align === 'justify') && Math.abs(indent) > 1) o.indent = Math.round(indent * 100) / 100;
  }
  // Tracking and the narrower spaces of tightly set lines
  if (sure && align === 'justify') {
    const tight = Math.min(0, ...natural.map(n => (n.spaces ? (Math.min(n.w, o.right - block.x0) - n.sum) / n.spaces : 0)));
    if (tight < -0.01) o.ws = Math.round(Math.max(-0.13, tight / block.size) * 10000) / 10000;
  } else if (sure) {
    // Fonts without a space only leave gaps, which then differ from the usual width
    const spaces = natural.reduce((a, n) => a + n.spaces, 0), gaps = noSpace && spaces;
    const sum = natural.reduce((a, n) => [a[0] + n.w - n.sum, a[1] + n.letters], [0, 0]);
    const ls = sum[0] / Math.max(1, gaps || sum[1]) / block.size;
    if (Math.abs(ls) > 0.003 && Math.abs(ls) < 0.6) o[gaps ? 'ws' : 'ls'] = Math.round(ls * 10000) / 10000;
  }
  if (scan) o.scan = true;
  return o;
}

/** Exactly the letters of a block, line by line, as page fractions: what an edit takes out of the page. */
export function cutRects(block, W, H) {
  return block.lines.flatMap(l => l.items.map(it => ({ x: (it.x - 0.4) / W, y: (it.base - it.size * 0.12) / H, w: (it.w + 0.8) / W, h: it.size * 0.24 / H })));
}

// ─── On the screen ────────────────────────────────────────────────────────────

export function styleCss(s, fallback) {
  const face = s.face && FACES.get(s.face);
  return {
    fontFamily: face ? `${face.css}, ${fallback[s.font]}` : fallback[s.font],
    fontWeight: s.bold && !face ? '700' : '400', fontStyle: s.italic && !face ? 'italic' : 'normal', color: s.color,
  };
}

/** Fill a node with the parts of the text. */
export function renderRuns(o, node, fallback, make) {
  node.replaceChildren();
  let at = 0;
  for (const [n, i] of o.runs) {
    const text = o.text.slice(at, at + n); at += n;
    const s = o.styles[i];
    if (!i || !s) { node.append(text); continue; }
    const span = make('span', { dataset: { s: i } }, text);
    Object.assign(span.style, styleCss(s, fallback), { lineHeight: '0' });
    if (s.k) span.style.fontSize = `${s.k}em`;
    if (s.rise) { span.style.position = 'relative'; span.style.top = `${-s.rise / (s.k || 1)}em`; }
    node.append(span);
  }
}

/** Read text and runs back from the node the user types in. */
export function readRuns(node, o) {
  let text = '';
  const runs = [];
  const put = (str, i) => {
    if (!str) return;
    text += str;
    const r = runs[runs.length - 1];
    if (r && r[1] === i) r[0] += str.length; else runs.push([str.length, i]);
  };
  const walk = (n, i) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) put(c.data.replace(/\u00a0/g, ' '), i);
      else if (c.nodeName === 'BR') put('\n', i);
      else {
        if (/^(DIV|P)$/.test(c.nodeName) && text && !text.endsWith('\n')) put('\n', i);
        walk(c, c.dataset?.s !== undefined && o.styles[+c.dataset.s] ? +c.dataset.s : i);
      }
    }
  };
  walk(node, 0);
  if (text.endsWith('\n')) { text = text.slice(0, -1); runs[runs.length - 1][0]--; }
  o.text = text;
  o.runs = runs.filter(r => r[0] > 0);
}

/** Cut the text of an object at the end, keeping its runs in step. */
export function trimEnd(o) {
  const text = o.text.replace(/\s+$/, '');
  if (text === o.text) return;
  o.text = text;
  if (o.runs) o.runs = sliceRuns(o.runs, 0, text.length);
}

function sliceRuns(runs, from, to) {
  const out = [];
  let at = 0;
  for (const [n, s] of runs) {
    const a = Math.max(from, at), b = Math.min(to, at + n);
    if (b > a) out.push([b - a, s]);
    at += n;
  }
  return out;
}

/** Replace part of the text; the new letters look like the first one they replace. */
export function replaceRange(o, from, to, str) {
  let at = 0, style = 0;
  for (const [n, s] of o.runs) { if (from < at + n) { style = s; break; } at += n; }
  const before = sliceRuns(o.runs, 0, from), after = sliceRuns(o.runs, to, o.text.length);
  o.text = o.text.slice(0, from) + str + o.text.slice(to);
  o.runs = [...before, ...(str ? [[str.length, style]] : []), ...after];
}

/** Where the browser starts new lines in a wrapping text, as positions in o.text. */
export function findBreaks(content) {
  const out = [];
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let at = 0, node, base = null;
  const lh = parseFloat(getComputedStyle(content).lineHeight) || 12;
  while ((node = walker.nextNode())) {
    const rise = node.parentElement.style.top ? parseFloat(getComputedStyle(node.parentElement).top) || 0 : 0;
    for (let i = 0; i < node.length; i++) {
      const ch = node.data[i];
      if (ch === '\n') { base = null; continue; }
      if (/\s/.test(ch) || ch === SHY) continue;
      range.setStart(node, i); range.setEnd(node, i + 1);
      const r = [...range.getClientRects()].pop();   // the last one: a hyphen at a break has its own box
      if (!r) continue;
      const mid = (r.top + r.bottom) / 2 - rise;
      if (base !== null && mid - base > lh * 0.55) out.push(at + i);
      if (base === null || mid - base > lh * 0.55) base = mid;
    }
    at += node.length;
  }
  return out;
}

// ─── For saving ───────────────────────────────────────────────────────────────

/** The lines of a text object: [{ parts: [{ text, style }], end }], end = last line of a paragraph. */
export function richLines(o) {
  const cuts = new Set(o.wrap ? o.brk || [] : []);
  const lines = [{ parts: [], end: true }];
  let at = 0;
  for (const [n, i] of o.runs) {
    for (let k = at; k < at + n; k++) {
      const ch = o.text[k];
      if (ch === '\n') { lines.push({ parts: [], end: true }); continue; }
      if (cuts.has(k)) {
        const cur = lines[lines.length - 1];
        cur.end = false;
        if (o.text[k - 1] === SHY) push(cur, '-', i);
        lines.push({ parts: [], end: true });
      }
      if (ch !== SHY) push(lines[lines.length - 1], ch === '\t' ? '    ' : ch, i);
    }
    at += n;
  }
  for (const l of lines) {
    while (l.parts.length) {
      const p = l.parts[l.parts.length - 1];
      p.text = p.text.replace(/\s+$/, '');
      if (p.text) break;
      l.parts.pop();
    }
  }
  return lines;
}

function push(line, ch, style) {
  const p = line.parts[line.parts.length - 1];
  if (p && p.style === style) p.text += ch; else line.parts.push({ text: ch, style });
}

/** Change a property for the whole text: every part takes it over. */
export function restyle(o, key, value) {
  o[key] = value;
  if (!o.styles) return;
  if (key === 'font' && value === 'original') {
    Object.assign(o, structuredClone(o.original)); delete o.replaced;
    if (o.runs.some(r => !o.styles[r[1]])) o.runs = [[o.text.length, 0]];
    return;
  }
  if (!['font', 'bold', 'italic', 'color'].includes(key)) return;
  for (const s of o.styles) {
    if (key !== 'color') { delete s.face; }
    s[key] = value;
  }
  if (key !== 'color') { o.replaced = true; o.bl = BASE[o.styles[0].font]; delete o.ws; delete o.ls; }
}

export { codeWidth };

/** Positions of matches in a text; marks for split words are looked over. */
export function matchesIn(text, re) {
  const map = [];
  let plain = '';
  for (let i = 0; i < text.length; i++) if (text[i] !== SHY) { map.push(i); plain += text[i]; }
  map.push(text.length);
  return [...plain.matchAll(re)].map(m => [map[m.index], map[m.index + m[0].length - 1] + 1]);
}

/** Text that moves to another page cannot use the fonts of the page it came from. */
export function ownPage(o, page) {
  if (!o.styles) return;
  delete o.original; delete o.cut;
  if (o.styles.every(s => !s.face || s.face.startsWith(`${page.src}|${page.index}|`))) return;
  for (const s of o.styles) delete s.face;
  o.bl = BASE[o.styles[0].font];
  delete o.ws; delete o.ls;
}
