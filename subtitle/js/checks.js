// checks.js
// Finds what makes subtitles hard to read or breaks players, and repairs it. Pure functions, no DOM.
// problems(cues, limits) → Map(id → [kind, …]); fix(cues, limits, kinds) → new list

import { plain, voice, pieces, moveStamps } from './markup.js';
import { balance, cut } from './formats.js';
import { uid } from './doc.js';

/** In the order in which they are repaired. */
export const KINDS = {
  empty: ['Without text', 'Remove them'],
  time: ['End before start', 'Give them a fitting length'],
  order: ['Not in order', 'Sort by time'],
  lines: ['Too many lines', 'Divide into several subtitles'],
  line: ['Line too long', 'Wrap lines evenly'],
  overlap: ['Overlapping', 'End the earlier one sooner'],
  long: ['Shown too long', 'Shorten'],
  fast: ['Too fast to read', 'Show longer where there is room'],
  short: ['Shown too briefly', 'Show longer where there is room'],
  gap: ['No pause in between', 'Leave a short pause'],
};

export const letters = s => plain(s).replace(/\s+/g, ' ').trim().length;
export const speed = c => (c.end > c.start ? letters(c.text) / (c.end - c.start) * 1000 : Infinity);
/** Two tracks at different places (or ASS layers) may be visible together. */
const place = c => `${/\\an([1-9])/.exec(c.text)?.[1] || ''}|${c.set || ''}|${c.ass?.style || ''}|${c.ass?.layer || ''}`;

export function problems(cues, lim) {
  const out = new Map(), add = (c, k) => { const l = out.get(c.id); if (l) l.push(k); else out.set(c.id, [k]); };
  let last = null;
  for (const c of cues) {
    const lines = plain(c.text).split('\n').filter(l => l.trim()), d = c.end - c.start;
    if (!lines.length) add(c, 'empty');
    if (d <= 0) add(c, 'time');
    if (last && c.start < last.start) add(c, 'order');
    else if (last && c.start < last.end && place(c) === place(last)) add(c, 'overlap');
    else if (last && c.start > last.end && c.start - last.end < lim.gap) add(c, 'gap');
    if (lines.length > lim.lines) add(c, 'lines');
    if (lines.some(l => l.trim().length > lim.line)) add(c, 'line');
    if (d > lim.max) add(c, 'long');
    if (d > 0 && lines.length) { if (speed(c) > lim.cps + 0.5) add(c, 'fast'); else if (d < lim.min) add(c, 'short'); }
    if (!last || c.end >= last.end || c.start < last.start) last = c;
  }
  return out;
}

/** How long a text needs to be read. */
export const readingTime = (text, lim) => Math.round(Math.min(lim.max, Math.max(lim.min, letters(text) / lim.cps * 1000)));

export function fix(cues, lim, kinds = Object.keys(KINDS)) {
  const want = new Set(kinds);
  let list = [...cues];
  const each = (k, fn) => { if (!want.has(k)) return; const bad = problems(list, lim); list = list.flatMap((c, i) => (bad.get(c.id)?.includes(k) ? fn(c, i) : c)); };
  const room = i => Math.max(list[i].end, (list[i + 1]?.start ?? Infinity) - lim.gap);
  each('empty', () => []);
  each('time', (c, i) => { const next = list.slice(i + 1).find(x => x.start > c.start); return { ...c, end: Math.max(c.start + 200, Math.min(c.start + readingTime(c.text, lim), (next?.start ?? Infinity) - lim.gap)) }; });
  if (want.has('order')) list = list.map((c, i) => [c, i]).sort((a, b) => a[0].start - b[0].start || a[1] - b[1]).map(x => x[0]);
  each('lines', c => splitLong(c, lim));
  each('line', c => { const text = balance(c.text, lim.line); return plain(text).split('\n').length > lim.lines && want.has('lines') ? splitLong({ ...c, text }, lim) : { ...c, text }; });
  if (want.has('overlap')) {
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (b.start >= a.end || place(a) !== place(b)) continue;
      const end = b.start - lim.gap;
      // Started almost together: one after the other instead of a flash
      if (end - a.start >= 400) list[i - 1] = { ...a, end };
      else { const until = Math.max(a.end, b.end), mid = Math.round(a.start + (until - a.start) * letters(a.text) / (letters(a.text) + letters(b.text) || 1)); list[i - 1] = { ...a, end: Math.max(a.start + 200, mid - lim.gap) }; list[i] = { ...b, start: Math.max(a.start + 200 + lim.gap, mid), end: Math.max(until, a.start + 400 + lim.gap) }; }
    }
  }
  each('long', c => ({ ...c, end: c.start + lim.max }));
  for (const k of ['fast', 'short']) each(k, (c, i) => ({ ...c, end: Math.max(c.end, Math.min(room(i), c.start + Math.max(readingTime(c.text, lim), k === 'short' ? lim.min : 0))) }));
  each('gap', (c, i) => { const a = list[i - 1], end = c.start - lim.gap; if (a && end - a.start >= 200) { list[i - 1] = { ...a, end }; fixed.set(a.id, end); } return c; });
  if (fixed.size) { list = list.map(c => (fixed.has(c.id) ? { ...c, end: fixed.get(c.id) } : c)); fixed.clear(); }
  return list;
}
const fixed = new Map();

/** Divide a subtitle that holds too much; each part gets time by its share of the letters. */
export function splitLong(c, lim) {
  const one = c.text.replace(/\s*\n\s*/g, ' ');
  let parts;      // smaller pieces until each one also fits when it is wrapped at words
  for (let max = lim.line * lim.lines; max > lim.line; max -= 4) { parts = cut(one, max); if (parts.every(p => plain(balance(p, lim.line)).split('\n').length <= lim.lines)) break; }
  if (parts.length < 2) return [{ ...c, text: balance(c.text, lim.line) }];
  const tr = c.tr ? cut(c.tr.replace(/\s*\n\s*/g, ' '), Math.ceil(c.tr.length / parts.length) + 8) : [];
  while (tr.length > parts.length) tr.push(`${tr.splice(-2).join(' ')}`);
  const whole = closeTags(parts), sum = whole.reduce((n, p) => n + letters(p), 0) || 1;
  let at = c.start;
  return whole.map((p, i) => {
    const end = i === whole.length - 1 ? c.end : Math.round(at + (c.end - c.start) * letters(p) / sum);
    const part = { ...c, id: i ? uid() : c.id, start: at, end: i === whole.length - 1 ? end : Math.max(at + 100, end - Math.min(lim.gap, 80)), text: balance(p, lim.line), tr: tr[i] || '' };
    if (i) { delete part.cid; delete part.pre; }
    at = end;
    return part;
  });
}
/** A format that runs over the cut is closed before and opened again after it. */
export function closeTags(parts) {
  let open = [];
  return parts.map(p => {
    const lead = open.join('');
    for (const x of pieces(p)) {
      const m = x.tag && /^<(\/?)(i|b|u|font|v|c)\b/i.exec(x.tag);
      if (!m) continue;
      if (!m[1]) open.push(x.tag); else { const k = open.findLastIndex(o => o.slice(1).toLowerCase().startsWith(m[2].toLowerCase())); if (k >= 0) open = open.filter((_, i) => i !== k); }
    }
    return lead + p + [...open].reverse().map(o => `</${/^<(\w+)/.exec(o)[1]}>`).join('');
  });
}

/** Two halves at a place in the text (index) and optionally a time. */
export function splitAt(c, index, time = null) {
  const a = c.text.slice(0, index).trimEnd(), b = c.text.slice(index).trimStart();
  const share = letters(a) / (letters(a) + letters(b) || 1), mid = time ?? Math.round(c.start + (c.end - c.start) * (share || 0.5));
  const [x, y] = closeTags([a, b]), k = c.tr ? Math.round(c.tr.length * share) : 0, cutTr = c.tr ? (c.tr.lastIndexOf(' ', k) > 0 ? c.tr.lastIndexOf(' ', k) : k) : 0;
  const { cid, pre, ...rest } = c;
  return [{ ...c, end: mid, text: x, tr: c.tr.slice(0, cutTr).trim() }, { ...rest, id: uid(), start: mid, text: y, tr: c.tr.slice(cutTr).trim() }];
}
export function join(list, lim) {
  const text = k => { const s = list.map(c => c[k].trim()).filter(Boolean).join(' '); return balance(s, lim.line); };
  return { ...list[0], end: Math.max(...list.map(c => c.end)), text: list.every(c => /^[-–—]/.test(plain(c.text))) ? list.map(c => c.text).join('\n') : text('text'), tr: text('tr') };
}

/** Put very short neighbours together when both fit into one subtitle. */
export function mergeShort(cues, lim, { pause = 300, below = 1200 } = {}) {
  const out = [];
  for (const c of cues) {
    const a = out.at(-1);
    if (a && c.start - a.end <= pause && c.start >= a.end && Math.min(a.end - a.start, c.end - c.start) < below && letters(a.text) + letters(c.text) + 1 <= lim.line * lim.lines && c.end - a.start <= lim.max && place(a) === place(c) && !/[.!?…]["”»“]?$/.test(plain(a.text).trim())) out[out.length - 1] = join([a, c], lim);
    else out.push(c);
  }
  return out;
}

// ─── Cleaning the text ────────────────────────────────────────────────────────

export const CLEAN = {
  sounds: ['Sound descriptions: [door slams], (sighs)', s => s.replace(/\[[^\]\n]*(?:\n[^\]\n]*)?\]|\((?![^)]*<)[^)\n]*(?:\n[^)\n]*)?\)|（[^）]*）|【[^】]*】/g, '')],
  music: ['Music lines: ♪ la la ♪', s => s.split('\n').filter(l => !/[♪♫]/.test(l)).join('\n')],
  names: ['Speaker names: ANNA: Hello', s => s.replace(/^((?:<[^>]+>|\{[^}]*\})*[-–—]?\s*)(?:\p{Lu}[\p{Lu}\d .'’-]{1,24}|\p{Lu}[\p{L}'’-]{1,15}(?: \p{Lu}[\p{L}'’-]{1,15})?):(?=\s)\s*/gmu, '$1').replace(/<\/?v(?:[. ][^>]*)?>/gi, '')],
  tags: ['Formatting: italics, colours, positions', s => plain(s)],
  ads: ['Advertising and web addresses', s => (/(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|org|net|info|tv)\b|subtitles? (?:by|downloaded)|opensubtitles|untertitel (?:von|der)|sous-titres (?:par|de)|subtítulos (?:por|de)|napisy (?:pobrane|przez)/i.test(plain(s)) ? '' : s)],
  spaces: ['Double spaces and stray characters', s => s.replace(/[\u200b\u200e\u200f\ufeff]/g, '').replace(/[ \t\u00a0]{2,}/g, ' ').replace(/ +([,.!?;:](?:\s|$))/g, (m, p, at, all) => (/[;:!?]/.test(p[0]) && /\u00a0|[«»]/.test(all) ? m : p)).replace(/^[ \t]+|[ \t]+$/gm, '').replace(/\n{2,}/g, '\n').trim()],
  ocr: ['Mixed-up I and l from scanned subtitles', s => s.replace(/(?<=\p{Ll})I(?=\p{Ll})/gu, 'l').replace(/\bl(?=['’](?:m|ll|ve|d)\b)/g, 'I').replace(/(?<=^|[.!?-]\s)l(?=\s)/gm, 'I').replace(/\bl(?=[tfns]\b)/g, 'I')],
};
/** Removes what was chosen and the subtitles that are empty afterwards. */
export function cleanUp(cues, ids) {
  return cues.flatMap(c => {
    let { text } = c;
    for (const id of Object.keys(CLEAN)) if (ids.includes(id)) text = CLEAN[id][1](text);
    if (text !== c.text) text = text.split('\n').map(l => l.trimEnd()).filter(l => plain(l).trim() && !/^[-–—\s]+$/.test(plain(l))).join('\n');
    return text === c.text ? c : plain(text).trim() ? { ...c, text } : [];
  });
}

export { voice, moveStamps };
