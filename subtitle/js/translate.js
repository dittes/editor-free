// translate.js
// Translating without sending the text anywhere: the translator built into Chrome and Edge works on this computer.
// Everybody else gets the text to copy, and puts the result (or a translated file) back in.

import { plain, voice, isOn, anchorOf } from './markup.js';
import { balance } from './formats.js';
import { letters } from './checks.js';

export const LANGS = ['ar', 'bg', 'bn', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fa', 'fi', 'fr', 'he', 'hi', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'lt', 'lv', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sr', 'sv', 'ta', 'th', 'tr', 'uk', 'vi', 'zh'];
export const builtIn = () => 'Translator' in self;
export async function available(from, to) {
  if (!builtIn() || !from || !to || from === to) return 'unavailable';
  try { return await self.Translator.availability({ sourceLanguage: from, targetLanguage: to }); } catch { return 'unavailable'; }
}

/** What surrounds the words of the original also surrounds those of the translation. */
function dress(c, text, lim) {
  let s = balance(text.trim(), lim.line);
  for (const k of ['i', 'b', 'u']) if (isOn(c.text, k)) s = `<${k}>${s}</${k}>`;
  const who = voice(c.text), n = /\\an[1-9]/.test(c.text) ? anchorOf(c) : 0;
  return `${n ? `{\\an${n}}` : ''}${who ? `<v ${who}>` : ''}${s}`;
}
/** Subtitles that share a sentence are translated together, or the grammar would fall apart. */
export function sentences(cues) {
  const out = [];
  for (const c of cues) {
    const g = out.at(-1), a = g?.at(-1), text = plain(c.text).trim();
    if (a && g.length < 4 && c.start - a.end < 1200 && !/[.!?…:♪\])"”»“]$/.test(plain(a.text).trim()) && !/^[-–—[(♪]/.test(text) && /^\p{Ll}/u.test(text) && !voice(c.text)) g.push(c); else out.push([c]);
  }
  return out;
}
/** Chinese, Japanese and Thai have no spaces between words; punctuation stays with the word before it. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
function unspacedWords(s) {
  const out = [];
  for (const { segment, isWordLike } of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(s)) if (isWordLike || !out.length) out.push(segment); else out[out.length - 1] += segment;
  return out;
}
/** Cut a translation into as many parts as there were subtitles, by their share of the letters. */
export function divide(s, weights) {
  const gap = UNSPACED.test(s) ? '' : ' ', words = gap ? s.trim().split(/\s+/) : unspacedWords(s.trim()), total = weights.reduce((a, b) => a + b, 0) || 1, len = s.length, out = [];
  let i = 0, want = 0, at = 0;
  weights.forEach((w, k) => {
    want += w / total * len;
    if (k === weights.length - 1) { out.push(words.slice(i).join(gap).trim()); return; }
    const from = i, left = weights.length - 1 - k;
    while (i < words.length - left && (i === from || Math.abs(at + words[i].length + gap.length - want) + (/[,;:、，；：]$/.test(words[i - 1]) ? 6 : 0) < Math.abs(at - want))) { at += words[i].length + gap.length; i++; }
    out.push(words.slice(from, i).join(gap).trim());
  });
  return out;
}
const lineByLine = s => /\n/.test(s) && s.split('\n').every(l => /^[-–—]/.test(l.trim()));

/** fn is called with (Map(id → text), share) as it goes along. */
export async function translateCues(cues, { from, to, limits, onDownload, onPart, signal }) {
  const tr = await self.Translator.create({ sourceLanguage: from, targetLanguage: to, signal, monitor: m => m.addEventListener('downloadprogress', e => onDownload?.(e.loaded)) });
  try {
    const groups = sentences(cues.filter(c => plain(c.text).trim())), done = new Map();
    for (const [n, g] of groups.entries()) {
      if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
      const src = g.map(c => plain(c.text).trim());
      if (g.length === 1 && lineByLine(src[0])) { const parts = []; for (const l of src[0].split('\n')) parts.push(await tr.translate(l)); done.set(g[0].id, dress(g[0], parts.join('\n'), limits)); } else {
        const res = await tr.translate(src.join(' ').replace(/\s*\n\s*/g, ' ')), parts = g.length > 1 ? divide(res, g.map(c => letters(c.text))) : [res];
        g.forEach((c, i) => done.set(c.id, dress(c, parts[i] || '', limits)));
      }
      if (n % 5 === 4 || n === groups.length - 1) onPart(done, (n + 1) / groups.length);
    }
    return done;
  } finally { tr.destroy?.(); }
}

// ─── By hand ──────────────────────────────────────────────────────────────────

/** Numbered lines: translators keep the numbers, so every line finds its way back. */
export const toCopy = cues => cues.map((c, i) => `[${i + 1}] ${plain(c.text).replace(/\s*\n\s*/g, lineByLine(plain(c.text)) ? ' // ' : ' ').trim()}`).join('\n');
export function fromPaste(text, cues, lim) {
  const out = new Map(), re = /[[［【]\s*(\d+)\s*[\]］】]\s*([\s\S]*?)(?=[[［【]\s*\d+\s*[\]］】]|$)/g;
  let m;
  while ((m = re.exec(text))) { const c = cues[m[1] - 1]; if (c && m[2].trim()) out.set(c.id, dress(c, m[2].trim().replace(/\s*\/\/\s*/g, '\n'), lim)); }
  if (out.size) return out;
  // Without numbers: one line per subtitle
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length === cues.length) lines.forEach((l, i) => out.set(cues[i].id, dress(cues[i], l, lim)));
  return out;
}
/** The subtitles of a translated file, matched by time; by number when the times don't fit at all. */
export function fromFile(other, cues) {
  const out = new Map();
  for (const o of other) {
    let best = null, most = 0;
    for (const c of cues) { const v = Math.min(c.end, o.end) - Math.max(c.start, o.start); if (v > most) { most = v; best = c; } }
    if (best && most > 0.3 * Math.min(o.end - o.start, best.end - best.start)) out.set(best.id, [out.get(best.id), o.text].filter(Boolean).join('\n'));
  }
  if (out.size < cues.length * 0.5 && other.length === cues.length) { out.clear(); cues.forEach((c, i) => out.set(c.id, other[i].text)); }
  return out;
}
