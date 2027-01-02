// samples.js
// Ready-made subtitles to start with. The words are in samples-<language>.js, here is how they look and how they are timed.

import { styleById } from './styles.js';
import { plain } from './markup.js';
import { balance } from './formats.js';
import { LIMITS } from './doc.js';

// id, group, style, aspect, background, timing: { cps, gap, each (fixed length), limits }
const s = (id, cat, style, back, opts = {}) => ({ id, cat, style, back: { look: back[0], colors: back.slice(1) }, ...opts });
export const SAMPLE_GROUPS = [['film', 'Film and TV'], ['online', 'Online videos'], ['short', 'Reels and Shorts'], ['music', 'Music and poetry'], ['blank', 'Templates to fill in']];
export const SAMPLES = [
  s('film', 'film', 'classic', ['glow', '#8a5a2b', '#14100d']),
  s('interview', 'film', 'soft', ['gradient', '#4b6a88', '#151d2b']),
  s('nature', 'film', 'serif', ['glow', '#4f8f6b', '#0c2420'], { gap: 1500 }),
  s('news', 'film', 'bar', ['gradient', '#1d4ed8', '#0b1a44']),
  s('silent', 'film', 'silent', ['spotlight', '#3b3730', '#0d0c0a'], { gap: 1200, each: 2600 }),
  s('sdh', 'film', 'caps', ['glow', '#3a4a78', '#0a0d1a'], { gap: 900 }),
  s('trailer', 'film', 'tall', ['rays', '#3a1010', '#0b0404'], { gap: 900, each: 1900 }),
  s('recipe', 'online', 'bold', ['glow', '#d97706', '#3b1d06']),
  s('travel', 'online', 'cinema', ['glow', '#38bdf8', '#0c3350']),
  s('howto', 'online', 'box', ['gradient', '#64748b', '#1e293b']),
  s('science', 'online', 'ice', ['glow', '#2563eb', '#050b24']),
  s('story', 'online', 'story', ['dots', '#8b7bd8', '#5b4aa8'], { limits: 'kids', cps: 11 }),
  s('museum', 'online', 'docu', ['spotlight', '#8a6a46', '#1c140d']),
  s('broken', 'online', 'classic', ['stripes', '#6b2b3a', '#4a1d28'], { times: [[500, 6200], [3000, 6500], [6900, 7700], [8000, 12000], [12300, 12500], [14000, 16000], [16000, 27000]] }),
  s('tips', 'short', 'pop', ['gradient', '#7c3aed', '#1e1b4b'], { aspect: '9:16', limits: 'tall', each: 1900, gap: 60 }),
  s('product', 'short', 'sticker', ['rings', '#fb7185', '#e11d48'], { aspect: '9:16', limits: 'tall', each: 1500, gap: 60 }),
  s('workout', 'short', 'green', ['stripes', '#1f2937', '#111827'], { aspect: '9:16', limits: 'tall', each: 1700, gap: 60 }),
  s('invite', 'short', 'hero', ['glow', '#f59e8b', '#7a2e4d'], { aspect: '1:1', each: 2900, gap: 200 }),
  s('song', 'music', 'sing', ['glow', '#a21caf', '#1a0b2e'], { cps: 9, gap: 400 }),
  s('poem', 'music', 'type', ['gradient', '#a08a68', '#4a3b28'], { cps: 12, gap: 700 }),
  s('speakers', 'blank', 'soft', ['gradient', '#475569', '#1e293b'], { each: 3000, gap: 300 }),
  s('cards', 'blank', 'hero', ['glow', '#0e7490', '#082f3a'], { each: 4000, gap: 1000 }),
  s('names', 'blank', 'quiet', ['gradient', '#52525b', '#18181b'], { each: 4000, gap: 2000 }),
  s('countdown', 'blank', 'impact', ['rings', '#dc2626', '#7f1d1d'], { each: 1000, gap: 0 }),
];

const loaded = new Map();
async function words(lang) {
  if (!loaded.has(lang)) loaded.set(lang, (await import(`./samples-${lang}.js`)).default);
  return new Map(loaded.get(lang).split(/^== /m).slice(1).map(b => { const [head, ...lines] = b.trim().split('\n'), [id, title] = head.split(' | '); return [id, { title, lines: lines.map(l => l.replace(/ \/ /g, '\n')) }]; }));
}
/** The titles for the gallery: Map(id → { title, lines }). */
export const sampleTexts = words;

/** What SubDoc needs for a sample: its words in one language, with a translation if second is given. */
export async function sampleData(id, lang, second = '') {
  const x = SAMPLES.find(v => v.id === id) || SAMPLES[0], { title, lines } = (await words(lang)).get(x.id), other = second ? (await words(second)).get(x.id).lines : [], max = (LIMITS[x.limits || 'video'] || LIMITS.video).line;
  // Some languages need more room than the line break in the text allows
  if (!x.times) for (const list of [lines, other]) list.forEach((l, i) => { if (plain(l).split('\n').some(p => p.trim().length > max)) list[i] = balance(l, max); });
  let at = 600;
  const cues = lines.map((text, i) => {
    if (x.times) return { start: x.times[i][0], end: x.times[i][1], text, tr: other[i] };
    const n = plain(text).length, d = x.each || Math.round(Math.max(1300, n / (x.cps || 14) * 1000)), c = { start: at, end: at + d, text, tr: other[i] };
    at += d + (x.gap ?? 250);
    return c;
  });
  return { title, data: { cues, style: styleById(x.style).style, setup: { aspect: x.aspect || '16:9', limits: x.limits || 'video', lang, trLang: second, back: x.back }, format: 'project' } };
}
