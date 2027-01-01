// formats.js
// Reading and writing subtitle files: SRT, WebVTT, ASS/SSA, SBV, SubViewer, MicroDVD, LRC, TTML, JSON and plain text.
// parse(text, name) → { format, cues: [{ start, end, text, … }] in ms, fps?, head?, tail?, ass?, project?, warning? }

import { parseTime, stamp, convert, plain, voice } from './markup.js';
import { FONTS, assStyle } from './styles.js';

// ─── Bytes → text ─────────────────────────────────────────────────────────────

export const ENCODINGS = [
  ['utf-8', 'Unicode (UTF-8)'], ['utf-16le', 'Unicode (UTF-16)'], ['windows-1252', 'Western European'], ['windows-1250', 'Central European'], ['windows-1251', 'Cyrillic'], ['windows-1253', 'Greek'],
  ['windows-1254', 'Turkish'], ['windows-1255', 'Hebrew'], ['windows-1256', 'Arabic'], ['gb18030', 'Chinese (simplified)'], ['big5', 'Chinese (traditional)'], ['shift_jis', 'Japanese'], ['euc-kr', 'Korean'],
];
const count = (s, set) => { let n = 0; for (const c of s) if (set.includes(c)) n++; return n; };

/** The text of a file. Old subtitle files don't say how their letters are stored, so the most plausible reading wins. */
export function decode(bytes, encoding) {
  if (encoding) return { text: new TextDecoder(encoding).decode(bytes), encoding };
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'utf-16le' };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'utf-16be' };
  const head = bytes.subarray(0, 4000), zeros = head.reduce((n, b, i) => { if (!b) n[i % 2]++; return n; }, [0, 0]);
  if (zeros[1] > head.length * 0.2) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'utf-16le' };
  if (zeros[0] > head.length * 0.2) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'utf-16be' };
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' }; } catch { /* an older one */ }
  const as = e => new TextDecoder(e).decode(bytes);
  const west = as('windows-1252'), high = (west.match(/[\u0080-\uffff]/g) || []).length, ascii = (west.match(/[a-z]/gi) || []).length;
  // Mostly letters beyond ASCII: a script of its own
  if (high > ascii * 0.6) {
    const ru = as('windows-1251'), el = as('windows-1253');
    const common = [[ru, 'оеаинтсрвл', 'windows-1251'], [el, 'αοιεντσρηυ', 'windows-1253']].map(([s, set, e]) => [count(s, set) / high, e, s]).sort((a, b) => b[0] - a[0])[0];
    if (common[0] > 0.3) return { text: common[2], encoding: common[1] };
  }
  const mid = as('windows-1250');
  const a = count(west, 'àâèêëîïôùûçñãõåæøÀÂÈÊÇÑœ¿¡äöüßéíóú'), b = count(mid, 'ěščřžůťďňąęłśźżćńőűĚŠČŘŽŁŚŻĄĘđäöüßéíóúý');
  return b > a ? { text: mid, encoding: 'windows-1250' } : { text: west, encoding: 'windows-1252' };
}

// ─── Reading ──────────────────────────────────────────────────────────────────

const clean = s => s.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\u2028/g, '\n');
const T = '(?:\\d+:)?\\d{1,3}:\\d{1,2}(?:[.,]\\d{1,3})?';
const ARROW = new RegExp(`^\\s*(${T})\\s*-{1,2}>\\s*(${T})(.*)$`);
const PAIR = new RegExp(`^\\s*(\\d+:\\d{2}:\\d{2}[.,]\\d{1,3}),(\\d+:\\d{2}:\\d{2}[.,]\\d{1,3})\\s*$`);

export const EXT = { srt: 'srt', vtt: 'vtt', ass: 'ass', ssa: 'ass', sbv: 'sbv', sub: 'sub', lrc: 'lrc', ttml: 'ttml', dfxp: 'ttml', xml: 'ttml', txt: 'txt', json: 'json', subs: 'project' };

export function parse(raw, name = '') {
  const text = clean(raw), ext = name.split('.').pop().toLowerCase(), head = text.slice(0, 3000).trimStart();
  if (head.startsWith('{') && /^\{\s*"/.test(head) || head.startsWith('[{')) { const r = fromJSON(text); if (r) return r; }
  if (/^WEBVTT/.test(head)) return fromVTT(text);
  if (/^\[Script Info\]/im.test(head) || /^Dialogue:/m.test(text)) return fromASS(text);
  if (/^\{\d+\}\{\d*\}/m.test(head)) return fromMicroDVD(text);
  if (/<(?:\w+:)?tt[\s>]/.test(head)) return fromTTML(text);
  if (text.split('\n').some(l => ARROW.test(l))) return fromSRT(text);
  if (text.split('\n').some(l => PAIR.test(l))) return fromPairs(text, ext);
  if (/^\s*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/m.test(text)) return fromLRC(text);
  return { format: 'txt', cues: fromText(text) };
}

/** Lines with a time and the text up to the next one. Broken numbering, missing empty lines and empty lines inside a text don't matter. */
function fromSRT(text) {
  const lines = text.split('\n'), cues = [];
  let cur = null;
  const close = next => {
    if (!cur) return;
    const t = cur.lines;
    while (t.length && !t.at(-1).trim()) t.pop();
    if (next && t.length && /^\s*\d+\s*$/.test(t.at(-1)) && (t.length === 1 || !t.at(-2).trim() || +t.at(-1) === cues.length + 2)) t.pop();
    while (t.length && !t.at(-1).trim()) t.pop();
    while (t.length && !t[0].trim()) t.shift();
    cues.push({ start: cur.start, end: cur.end, text: t.map(l => l.trimEnd()).filter((l, i, a) => l || a[i - 1]).join('\n') });
  };
  for (const l of lines) {
    const m = ARROW.exec(l);
    if (!m) { cur?.lines.push(l); continue; }
    close(true);
    cur = { start: parseTime(m[1]), end: parseTime(m[2]), lines: [] };
  }
  close(false);
  return { format: 'srt', cues };
}

function fromVTT(text) {
  const blocks = text.split(/\n{2,}/), cues = [];
  const head = [blocks.shift().trim()];
  let pre = [];
  for (const b of blocks) {
    const lines = b.split('\n').filter((l, i) => l.trim() || i), at = lines.findIndex((l, i) => i < 2 && ARROW.test(l));
    if (at < 0) { if (b.trim()) { if (cues.length || /^NOTE/.test(b.trim())) pre.push(b.trim()); else head.push(b.trim()); } continue; }
    const m = ARROW.exec(lines[at]), cue = { start: parseTime(m[1]), end: parseTime(m[2]), text: lines.slice(at + 1).join('\n').trimEnd().replace(/&amp;/g, '&').replace(/&nbsp;/g, '\u00a0') };
    if (m[3].trim()) cue.set = m[3].trim();
    if (at && !/^\d+$/.test(lines[0].trim())) cue.cid = lines[0].trim();
    if (pre.length) { cue.pre = pre.join('\n\n'); pre = []; }
    cues.push(cue);
  }
  return { format: 'vtt', cues, head: head.join('\n\n'), tail: pre.join('\n\n') };
}

const ASS_EVENTS = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
function fromASS(text) {
  const cues = [], before = [], after = [], comments = [];
  let where = '', fields = ASS_EVENTS, seen = false;
  for (const l of text.split('\n')) {
    const s = /^\s*\[(.+)\]\s*$/.exec(l);
    if (s) { where = s[1].toLowerCase(); if (where === 'events') { seen = true; continue; } }
    if (where !== 'events') { (seen ? after : before).push(l); continue; }
    const m = /^(Format|Dialogue|Comment):\s*(.*)$/i.exec(l);
    if (!m) continue;
    if (/format/i.test(m[1])) { fields = m[2].split(',').map(x => x.trim().toLowerCase()); continue; }
    if (/comment/i.test(m[1])) { comments.push(l); continue; }
    const parts = m[2].split(','), v = {};
    fields.forEach((f, i) => { v[f] = i === fields.length - 1 ? parts.slice(i).join(',') : parts[i]?.trim(); });
    const { start, end, text: body = '', ...rest } = v;
    cues.push({ start: parseTime(start || ''), end: parseTime(end || ''), text: body.replace(/\\N/g, '\n').replace(/\\h/g, '\u00a0').replace(/\\n/g, ' '), ass: rest });
  }
  const bad = cues.filter(c => !Number.isFinite(c.start + c.end)).length;
  return { format: 'ass', cues: cues.filter(c => Number.isFinite(c.start + c.end)), ass: { before: before.join('\n').trimEnd(), after: after.join('\n').trim(), comments, fields }, look: assLook(before.join('\n'), cues), ...(bad ? { warning: bad } : {}) };
}
/** The style most subtitles use (its line, its fields by name) and the size of the picture the file counts in. */
function mainStyle(before, cues) {
  const lines = before.split('\n'), legacy = !/^\s*\[V4\+/im.test(before) && /^\s*\[V4 /im.test(before), count = {};
  const X = +/^PlayResX:\s*(\d+)/im.exec(before)?.[1] || 0, Y = +/^PlayResY:\s*(\d+)/im.exec(before)?.[1] || 0;
  const size = [X || Math.round((Y || 288) * 4 / 3), Y || (X ? Math.round(X * 3 / 4) : 288)];
  const names = lines.findLast(l => /^Format:.*Fontname/i.test(l))?.replace(/^Format:/i, '').split(',').map(x => x.trim().toLowerCase());
  for (const c of cues) { const n = (c.ass?.style || 'Default').replace(/^\*/, ''); count[n] = (count[n] || 0) + 1; }
  let best = null;
  if (names) lines.forEach((l, at) => {
    const values = /^Style:(.*)$/i.exec(l)?.[1].split(',').map(x => x.trim());
    if (!values) return;
    const n = count[values[names.indexOf('name')]] || 0;
    if (!best || n > best.n) best = { at, n, values };
  });
  return { lines, legacy, size, names, ...best };
}
// The old [V4 Styles] count the nine places differently and write colours as plain numbers
const toOld = n => [0, 1, 2, 3, 9, 10, 11, 5, 6, 7][n], fromOld = n => Math.max(0, [1, 2, 3, 9, 10, 11, 5, 6, 7].indexOf(n)) + 1;
const assColour = x => {
  const h = /^&H([0-9a-f]+)/i.exec(x || '')?.[1] ?? (/^-?\d+$/.test(x || '') ? (+x >>> 0).toString(16) : null);
  if (h === null) return null;
  const v = h.padStart(8, '0').slice(-8);
  return { hex: `#${v.slice(6)}${v.slice(4, 6)}${v.slice(2, 4)}`.toLowerCase(), opacity: Math.round((1 - parseInt(v.slice(0, 2), 16) / 255) * 100) / 100 };
};
/** That style in this editor's own terms (see cleanStyle), so that the preview comes close. */
function assLook(before, cues) {
  const { names, values, size, legacy } = mainStyle(before, cues);
  if (!values) return null;
  const s = Object.fromEntries(names.map((k, i) => [k, values[i]])), m = Math.min(...size) / 100, r = (n, lo, hi) => Math.min(hi, Math.max(lo, Math.round(n * 10) / 10));
  const px = (+s.fontsize || 20) / 1.2, on = v => !!v && v !== '0', edge = assColour(s.outlinecolour ?? s.backcolour), boxed = s.borderstyle === '3', name = (s.fontname || '').toLowerCase();
  const font = Object.keys(FONTS).find(k => k.toLowerCase() === name || FONTS[k].label.toLowerCase() === name) || (/^(arial|helvetica)/.test(name) ? 'system' : 'Inter');
  return {
    font, size: r(px / m, 3, 14), bold: on(s.bold), italic: on(s.italic), color: assColour(s.primarycolour)?.hex,
    ...(boxed ? { box: 'line', radius: 0, boxColor: edge?.hex, boxOpacity: edge?.opacity } : { outline: r((+s.outline || 0) / px * 100, 0, 20), outlineColor: edge?.hex, shadow: r((+s.shadow || 0) / px * 200, 0, 10) }),
    ...(+s.alignment ? { place: legacy ? fromOld(+s.alignment) : +s.alignment } : {}), ...(s.marginv ? { margin: r(+s.marginv / m, 0, 40) } : {}),
  };
}
const ASS_STYLE = 'Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding';
/** The head of an opened .ass file with what was changed under Style. Only the changed values of the main style are replaced. */
export function restyleASS(before, cues, from, to) {
  const { lines, legacy, size, names, values, at } = mainStyle(before, cues), fields = ASS_STYLE.toLowerCase().split(', ');
  const was = assStyle(from, size).line.slice(7).split(','), now = assStyle(to, size).line.slice(7).split(',');
  if (was.join() === now.join()) return before;
  if (!values) return `${before}\n\n[V4+ Styles]\nFormat: ${ASS_STYLE}\nStyle: ${now.join(',')}`;
  const v = [...values];
  fields.forEach((f, i) => {
    if (was[i] === now[i] || (legacy && f === 'backcolour')) return;
    const k = names.indexOf(legacy && f === 'outlinecolour' ? 'backcolour' : f), x = now[i];
    if (k >= 0) v[k] = legacy && /colour$/.test(f) ? String(parseInt(x.slice(4), 16)) : legacy && f === 'alignment' ? String(toOld(+x)) : x;
  });
  // Files may leave fields out: what was changed is added to the list, for every style
  const extra = legacy ? [] : fields.filter((f, i) => was[i] !== now[i] && !names.includes(f));
  const usual = f => was[fields.indexOf(f)], label = f => ASS_STYLE.split(', ')[fields.indexOf(f)];
  return lines.map((l, i) => {
    if (i === at) return `Style: ${[...v, ...extra.map(f => now[fields.indexOf(f)])].join(',')}`;
    if (!extra.length) return l;
    if (/^Format:.*Fontname/i.test(l)) return `${l.trimEnd()}, ${extra.map(label).join(', ')}`;
    return /^Style:/i.test(l) ? `${l.trimEnd()},${extra.map(usual).join(',')}` : l;
  }).join('\n');
}

function fromPairs(text, ext) {
  const cues = []; let cur = null;
  for (const l of text.split('\n')) {
    const m = PAIR.exec(l);
    if (m) { cur = { start: parseTime(m[1]), end: parseTime(m[2]), text: '' }; cues.push(cur); continue; }
    if (cur && l.trim()) cur.text += (cur.text ? '\n' : '') + l.replace(/\[br\]/gi, '\n').trimEnd();
  }
  return { format: ext === 'sub' ? 'sub' : 'sbv', cues };
}

function fromMicroDVD(text) {
  const rows = [...text.matchAll(/^\{(\d+)\}\{(\d*)\}(.*)$/gm)];
  let fps = 0;
  const first = rows[0]?.[3].trim();
  // Only {1}{1} or {0}{0} announces the frame rate; a subtitle may be a number too
  if (/^[01]$/.test(rows[0]?.[1]) && rows[0][1] === rows[0][2] && /^\d{2}(?:[.,]\d+)?(?:\s*fps)?$/.test(first)) { fps = parseFloat(first.replace(',', '.')); rows.shift(); }
  const rate = fps || 23.976, ms = f => Math.round(f / rate * 1000);
  const cues = rows.map((m, i) => ({ start: ms(+m[1]), end: ms(+m[2] || Math.min(+m[1] + rate * 3, +(rows[i + 1]?.[1] ?? Infinity))), text: m[3].split('|').map(l => (/\{y:[^}]*i/i.test(l) || /^\//.test(l) ? `<i>${l.replace(/^\//, '')}</i>` : l).replace(/\{[a-z]:[^}]*\}/gi, '')).join('\n').trim() }));
  return { format: 'sub', cues, fps: rate, guessed: !fps };
}

function fromLRC(text) {
  const rows = [], head = []; let offset = 0;
  const ms = (m, s, f) => (+m * 60 + +s) * 1000 + +(f || '0').padEnd(3, '0');
  for (const l of text.split('\n')) {
    const tags = /^\s*((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$/.exec(l);
    if (!tags) { const o = /^\[offset:\s*([+-]?\d+)\]/i.exec(l); if (o) offset = +o[1]; else if (/^\[\w+:/.test(l)) head.push(l.trim()); continue; }
    const body = tags[2].trim().replace(/<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g, (_, m, s, f) => `<${stamp(ms(m, s, f))}>`);
    for (const m of tags[1].matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)) rows.push({ start: Math.max(0, ms(m[1], m[2], m[3]) - offset), text: body });
  }
  rows.sort((a, b) => a.start - b.start);
  const cues = rows.map((r, i) => ({ start: r.start, end: Math.min(rows[i + 1]?.start ?? Infinity, r.start + 8000), text: r.text })).filter(c => c.text && c.end > c.start);
  return { format: 'lrc', cues, head: head.join('\n') };
}

function fromTTML(text) {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML');
  const root = doc.documentElement, attr = (n, k) => [...n.attributes].find(a => a.localName === k)?.value;
  const [mn, md] = (attr(root, 'frameRateMultiplier') || '1 1').split(/[\s:]+/).map(Number);
  const fps = (+attr(root, 'frameRate') || 30) * mn / md, tick = +attr(root, 'tickRate') || fps || 1;
  const ms = v => {
    if (!v) return NaN;
    let m = /^(\d+):(\d{2}):(\d{2})(?:([.,]\d+)|:(\d+))?$/.exec(v);
    if (m) return Math.round((+m[1] * 3600 + +m[2] * 60 + +m[3] + +(m[4] || '0').replace(',', '.') + (m[5] ? +m[5] / fps : 0)) * 1000);
    m = /^([\d.]+)(h|ms|m|s|f|t)$/.exec(v);
    return m ? Math.round(+m[1] * { h: 3600000, m: 60000, s: 1000, ms: 1, f: 1000 / fps, t: 1000 / tick }[m[2]]) : NaN;
  };
  const italic = new Set([...doc.getElementsByTagName('*')].filter(n => n.localName === 'style' && attr(n, 'fontStyle') === 'italic').map(n => attr(n, 'id')));
  const walk = n => [...n.childNodes].map(c => {
    if (c.nodeType === 3) return c.data.replace(/\s+/g, ' ');
    if (c.nodeType !== 1) return '';
    if (c.localName === 'br') return '\n';
    const inner = walk(c);
    return attr(c, 'fontStyle') === 'italic' || italic.has(attr(c, 'style')) ? `<i>${inner}</i>` : inner;
  }).join('');
  const cues = [];
  for (const p of [...doc.getElementsByTagName('*')].filter(n => n.localName === 'p')) {
    let base = 0;
    for (let n = p.parentElement; n; n = n.parentElement) base += ms(attr(n, 'begin')) || 0;
    const timed = attr(p, 'begin') ? [p] : [...p.children].filter(c => attr(c, 'begin'));
    for (const n of timed) {
      const start = base + ms(attr(n, 'begin')), end = attr(n, 'end') ? base + ms(attr(n, 'end')) : start + ms(attr(n, 'dur'));
      const body = walk(n).split('\n').map(l => l.trim()).join('\n').trim();
      if (Number.isFinite(start + end)) cues.push({ start, end, text: n === p && italic.has(attr(p, 'style')) ? `<i>${body}</i>` : body });
    }
  }
  return { format: 'ttml', cues };
}

function fromJSON(text) {
  let d;
  try { d = JSON.parse(text); } catch { return null; }
  if (d.app === 'subtitlestudio' && Array.isArray(d.cues)) return { format: 'project', project: d, cues: d.cues };
  // Transcripts of speech recognition: { segments: [{ start, end, text }] } or the bare list, in seconds
  const list = Array.isArray(d) ? d : d.segments || d.chunks || d.cues || d.subtitles;
  if (!Array.isArray(list)) return null;
  const cues = list.map(s => { const [a, b] = s.timestamp || [s.start ?? s.from, s.end ?? s.to]; return { start: Math.round(+a * 1000), end: Math.round(+b * 1000), text: String(s.text ?? s.content ?? '').trim() }; }).filter(c => Number.isFinite(c.start + c.end));
  return cues.length ? { format: 'json', cues } : null;
}

/** Plain text: an empty line, or else every line, starts a new subtitle. Times follow the length of the text. */
export function fromText(text, { start = 0, cps = 15, gap = 120, min = 1200, max = 7000, perLine = 42, lines = 2 } = {}) {
  const t = clean(text).replace(/[ \t]+/g, ' ').trim();
  if (!t) return [];
  const blocks = /\n\s*\n/.test(t) ? t.split(/\n\s*\n/) : t.split('\n');
  const parts = blocks.flatMap(b => {
    const s = b.trim();
    if (s.split('\n').length <= lines && s.split('\n').every(l => l.length <= perLine)) return [s];
    return cut(s.replace(/\s*\n\s*/g, ' '), perLine * lines).map(x => balance(x, perLine));
  }).filter(Boolean);
  let at = start;
  return parts.map(x => { const d = Math.round(Math.min(max, Math.max(min, plain(x).length / cps * 1000))), c = { start: at, end: at + d, text: x }; at += d + gap; return c; });
}

/** Cut a long text into pieces of at most max letters, preferably after a sentence, else after a comma or word. */
export function cut(s, max) {
  const out = []; let rest = s.trim();
  while (rest.length > max) {
    const want = rest.length / Math.ceil(rest.length / max);
    let best = 0, score = -Infinity;
    for (let i = 1; i <= max; i++) {
      if (rest[i] !== ' ') continue;
      const v = (/[.!?…:]["”»“]?$/.test(rest.slice(0, i)) ? 1 : /[,;–—]$/.test(rest.slice(0, i)) ? 0.45 : 0) - Math.abs(i - want) / want;
      if (v > score) { score = v; best = i; }
    }
    best ||= max;
    out.push(rest.slice(0, best).trim()); rest = rest.slice(best).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** One line if it fits, else two (or more) of similar length. Formatting tags stay whole. */
export function balance(s, perLine = 42) {
  const one = s.replace(/\s*\n\s*/g, ' ').trim(), len = plain(one).length;
  if (len <= perLine) return one;
  // Dialogue keeps one line per speaker
  const talk = s.split('\n');
  if (talk.length > 1 && talk.every(l => /^(<[^>]+>)*[-–—]/.test(l.trim())) && talk.every(l => plain(l).length <= perLine)) return s;
  const words = one.match(/(?:<[^>]*>|\{[^}]*\}|[^\s<{]|[<{](?![^>}]*[>}]))+/g) || [one], n = Math.ceil(len / perLine);
  const L = words.map(w => plain(w).length), sum = (a, b) => L.slice(a, b).reduce((x, y) => x + y + 1, -1);
  if (n === 2) {
    let best = 1, low = Infinity;
    for (let i = 1; i < words.length; i++) {
      const a = sum(0, i), b = sum(i);
      const v = Math.abs(a - b) + (Math.max(a, b) > perLine ? 1000 : 0) + (a > b ? 0.5 : 0) - (/[,.;:!?…–]$/.test(plain(words[i - 1])) ? 8 : 0) + (/^(a|an|the|of|to|in|and|der|die|das|ein|eine|le|la|les|un|une|de|el|los|y|et|und)$/i.test(plain(words[i - 1])) ? 6 : 0);
      if (v < low) { low = v; best = i; }
    }
    if (low < 900 || words.length < 3) return words.length < 2 ? one : `${words.slice(0, best).join(' ')}\n${words.slice(best).join(' ')}`;
  }
  const lines = ['']; 
  for (const w of words) { const c = `${lines.at(-1)} ${w}`.trim(); if (plain(c).length <= perLine || !lines.at(-1)) lines[lines.length - 1] = c; else lines.push(w); }
  return lines.join('\n');
}

// ─── Writing ──────────────────────────────────────────────────────────────────

export const FORMATS = {
  srt: { label: 'SubRip (.srt)', note: 'Works almost everywhere: VLC, YouTube, TVs, video editors.', ext: 'srt', mime: 'application/x-subrip' },
  vtt: { label: 'WebVTT (.vtt)', note: 'For videos on websites.', ext: 'vtt', mime: 'text/vtt' },
  ass: { label: 'Advanced SubStation (.ass)', note: 'Carries the style along: font, colours and position.', ext: 'ass', mime: 'text/plain' },
  sbv: { label: 'YouTube (.sbv)', note: 'The simple format of YouTube.', ext: 'sbv', mime: 'text/plain' },
  ttml: { label: 'Timed Text (.ttml)', note: 'For TV stations and streaming services.', ext: 'ttml', mime: 'application/ttml+xml' },
  sub: { label: 'MicroDVD (.sub)', note: 'Counts frames instead of seconds, for old players.', ext: 'sub', mime: 'text/plain' },
  lrc: { label: 'Lyrics (.lrc)', note: 'For music players that show lyrics.', ext: 'lrc', mime: 'text/plain' },
  txt: { label: 'Text without times (.txt)', note: 'A transcript to read or to pass on.', ext: 'txt', mime: 'text/plain' },
  csv: { label: 'Table (.csv)', note: 'Number, times, text and translation in columns, for Excel or translators.', ext: 'csv', mime: 'text/csv' },
};

/** which: 'text' | 'tr' | 'both' (original above, translation below) */
export const textOf = (c, which) => (which === 'tr' ? c.tr || '' : which === 'both' ? [c.text, c.tr].filter(Boolean).join('\n') : c.text);
const xml = s => s.replace(/&(?!(?:amp|lt|gt);)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** doc: { cues, head, tail, ass, format, style, lang }. Cues without text are left out. */
export function write(doc, id, { which = 'text', fps = 25, speakers = false, style = null, bom = false, crlf = false } = {}) {
  const rows = doc.cues.map(c => ({ ...c, text: textOf(c, which) })).filter(c => plain(c.text).trim()).sort((a, b) => a.start - b.start || a.end - b.end);
  const named = c => { const v = speakers && voice(c.text); return v ? `${v}: ` : ''; };
  const own = id === doc.format && which === 'text';
  const out = {
    srt: () => rows.map((c, i) => `${i + 1}\n${stamp(c.start, { sep: ',' })} --> ${stamp(c.end, { sep: ',' })}\n${anchored(c)}${named(c)}${convert(c.text, 'srt').replace(/\n{2,}/g, '\n')}\n`).join('\n'),
    vtt: () => `${own && doc.head ? doc.head : 'WEBVTT'}\n\n${rows.map(c => `${own && c.pre ? `${c.pre}\n\n` : ''}${c.cid ? `${c.cid}\n` : ''}${stamp(c.start)} --> ${stamp(c.end)}${place(c)}\n${convert(c.text, 'vtt').replace(/\n{2,}/g, '\n')}\n`).join('\n')}${own && doc.tail ? `\n${doc.tail}\n` : ''}`,
    ass: () => toASS(doc, rows, style),
    sbv: () => rows.map(c => `${stamp(c.start, { hourDigits: 1 })},${stamp(c.end, { hourDigits: 1 })}\n${named(c)}${plain(c.text)}\n`).join('\n'),
    sub: () => `{1}{1}${fps.toFixed(3)}\n${rows.map(c => `{${Math.round(c.start / 1000 * fps)}}{${Math.round(c.end / 1000 * fps)}}${named(c)}${plain(c.text).replace(/\n/g, '|')}`).join('\n')}\n`,
    lrc: () => `${own && doc.head ? `${doc.head}\n` : ''}${rows.map((c, i) => { const t = ms => `[${lrcTime(ms)}]`; const next = rows[i + 1]?.start ?? Infinity; return `${t(c.start)}${plain(c.text.replace(/<((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})>/g, (_, x) => `\u0001${lrcTime(parseTime(x))}\u0002`)).replace(/\u0001/g, '<').replace(/\u0002/g, '>').replace(/\n/g, ' ')}${next - c.end > 1500 ? `\n${t(c.end)}` : ''}`; }).join('\n')}\n`,
    txt: () => { let last = -Infinity; return `${rows.map(c => { const gap = c.start - last > 3000 && last > 0; last = c.end; return `${gap ? '\n' : ''}${named(c)}${plain(c.text)}`; }).join('\n')}\n`; },
    csv: () => `\ufeff${['#', 'Start', 'End', 'Text', 'Translation'].join(',')}\n${doc.cues.map((c, i) => [i + 1, stamp(c.start), stamp(c.end), cell(plain(c.text)), cell(plain(c.tr || ''))].join(',')).join('\n')}\n`,
    ttml: () => `<?xml version="1.0" encoding="UTF-8"?>\n<tt xmlns="http://www.w3.org/ns/ttml" xmlns:tts="http://www.w3.org/ns/ttml#styling" xml:lang="${xml((which === 'tr' ? doc.trLang : doc.lang) || '')}">\n  <head>\n    <layout>\n      <region xml:id="bottom" tts:displayAlign="after" tts:textAlign="center" tts:origin="10% 10%" tts:extent="80% 80%"/>\n      <region xml:id="top" tts:displayAlign="before" tts:textAlign="center" tts:origin="10% 10%" tts:extent="80% 80%"/>\n    </layout>\n  </head>\n  <body>\n    <div>\n${rows.map(c => `      <p begin="${stamp(c.start)}" end="${stamp(c.end)}" region="${isTop(c) ? 'top' : 'bottom'}">${ttmlText(named(c) + convert(c.text, 'html'))}</p>`).join('\n')}\n    </div>\n  </body>\n</tt>\n`,
  }[id]();
  const s = crlf ? out.replace(/\n/g, '\r\n') : out;
  return bom && !s.startsWith('\ufeff') ? `\ufeff${s}` : s;
}
/** Seconds rather than hours: lyrics players expect [mm:ss.xx]. */
const lrcTime = ms => { const v = Math.round(ms / 10); return `${String(Math.floor(v / 6000)).padStart(2, '0')}:${String(Math.floor(v / 100) % 60).padStart(2, '0')}.${String(v % 100).padStart(2, '0')}`; };
// A text that starts like a formula must not run as one in a spreadsheet
const cell = s => { const v = /^[=+@\t]/.test(s) || /^-[\d=+(]/.test(s) ? `'${s}` : s; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
const isTop = c => /\{[^{}]*\\an[789]/.test(c.text) || /(?:^|\s)line:(?:[0-5]|[0-2]?\d(?:\.\d+)?%)(?:\s|$)/.test(c.set || '');
const anchored = c => (!/\\an[1-9]/.test(c.text) && isTop(c) ? '{\\an8}' : '');
function place(c) {
  if (c.set) return ` ${c.set}`;
  const n = +(/\\an([1-9])/.exec(c.text)?.[1] || 2), a = [n > 6 ? 'line:5%' : n > 3 ? 'line:50%' : '', n % 3 === 1 ? 'align:start position:5%' : n % 3 === 0 ? 'align:end position:95%' : ''].filter(Boolean);
  return a.length ? ` ${a.join(' ')}` : '';
}
const ttmlText = s => s.split(/(<\/?[ibu]>)/).map(p => { const m = /^<(\/?)([ibu])>$/.exec(p); return m ? (m[1] ? '</span>' : `<span ${{ i: 'tts:fontStyle="italic"', b: 'tts:fontWeight="bold"', u: 'tts:textDecoration="underline"' }[m[2]]}>`) : xml(p); }).join('').replace(/\n/g, '<br/>');

function toASS(doc, rows, style) {
  const own = doc.ass, fields = ASS_EVENTS, names = { layer: 'Layer', start: 'Start', end: 'End', style: 'Style', name: 'Name', marginl: 'MarginL', marginr: 'MarginR', marginv: 'MarginV', effect: 'Effect', text: 'Text' };
  const time = ms => stamp(ms, { digits: 2, hourDigits: 1 });
  const line = c => `Dialogue: ${fields.map(f => ({ start: time(c.start), end: time(c.end), text: convert(c.text, 'ass'), style: c.ass?.style || 'Default', layer: c.ass?.layer ?? '0', name: c.ass?.name || voice(c.text).replace(/,/g, ' '), effect: c.ass?.effect || '' })[f] ?? c.ass?.[f] ?? '0').join(',')}`;
  const head = own ? doc.ass.before : `[Script Info]\nTitle: ${doc.title || 'Subtitles'}\nScriptType: v4.00+\nWrapStyle: 0\nScaledBorderAndShadow: yes\nPlayResX: ${style.W}\nPlayResY: ${style.H}\n\n[V4+ Styles]\nFormat: ${ASS_STYLE}\n${style.line}`;
  return `${head}\n\n[Events]\nFormat: ${fields.map(f => names[f]).join(', ')}\n${rows.map(line).join('\n')}\n${own && doc.ass.comments.length ? `${doc.ass.comments.join('\n')}\n` : ''}${own && doc.ass.after ? `\n${doc.ass.after}\n` : ''}`;
}
