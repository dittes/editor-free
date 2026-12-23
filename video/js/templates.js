// templates.js
// Ready-made projects: intros, vertical videos and slideshows. Every template is a
// function that fills an ordinary VideoDoc with ordinary clips, so everything in it
// can be changed afterwards. Places for the visitor's own media are "slots": coloured
// clips that are replaced as soon as a picture or video is dropped on them.

import { VideoDoc, uid, clipDur } from './doc.js';
import { textBox } from './titles.js';
import { t } from './i18n.js';

export const GROUPS = [
  ['intro', 'Intros and endings'], ['reel', 'Reels and Stories'], ['slides', 'Slideshows'], ['lower', 'Lower thirds'],
];

const text = (key, label, value, long = false) => ({ key, label, value, long });

export const TEMPLATES = [
  // ─── Intros and endings ───
  {
    id: 'clean', group: 'intro', label: 'Clean intro', desc: 'Title with a line on a soft glow', aspect: '16:9', colors: ['#7c3aed', '#17132e'],
    fields: [text('title', 'Title', 'My video'), text('sub', 'Small text', 'Episode 1')],
    build(b) {
      b.color(0, 5, { look: 'glow', colors: b.colors, fadeOut: 0.4 });
      b.text(join(b.title, b.sub), 0.25, 4.5, { look: 'line', size: 0.15, accent: '#ffffff', align: 'center', w: 0.9 });
    },
  },
  {
    id: 'bold', group: 'intro', label: 'Bold words', desc: 'Words hit one after another, then the title', aspect: '16:9', colors: ['#facc15', '#111111'],
    fields: [text('words', 'Words, separated by commas', 'Fast, Simple, Yours'), text('title', 'Title', 'My video')],
    build(b) {
      const words = b.words.split(/[,;\n]+/).map(w => w.trim()).filter(Boolean).slice(0, 8);
      words.forEach((w, i) => {
        const flip = i % 2;
        b.color(i * 0.75, 0.75, { colors: flip ? [b.colors[1], b.colors[0]] : b.colors, transition: i ? { type: 'push', dir: ['left', 'up', 'right', 'down'][i % 4], dur: 0.25 } : null });
        b.text(w.toUpperCase(), i * 0.75, 0.75, { font: 'impact', bold: false, size: b.fitWord(w, 0.36), color: flip ? b.colors[0] : b.colors[1], plain: true, w: 1, anim: ['pop', 'none', 0.28] });
      });
      const s = words.length * 0.75;
      b.color(s, 2.8, { look: 'rays', colors: [mixTo(b.colors[1]), b.colors[1]], transition: words.length ? { type: 'zoom', dur: 0.4 } : null, fadeOut: 0.3 });
      b.text(b.title, s + 0.2, 2.6, { look: 'block', size: 0.17, accent: b.colors[0], align: 'center', font: 'sans', w: 0.9 });
    },
  },
  {
    id: 'cinema', group: 'intro', label: 'Cinema', desc: 'Wide title over your own shot', aspect: '16:9', colors: ['#e8c37a'], slots: 1,
    fields: [text('title', 'Title', 'The journey'), text('sub', 'Small text', 'A film by …')],
    build(b) {
      const tall = b.H > b.W;
      b.background('#000000');
      b.slot(0, 0, 6, { motion: 'in', fadeIn: 0.8, fadeOut: 0.8, box: tall ? { x: 0, y: 0.2, w: 1, h: 0.6 } : { x: 0, y: 0.115, w: 1, h: 0.77 } });
      b.text(join(b.title, b.sub), 0.9, 4.4, { look: 'wide', size: 0.1, accent: b.colors[0], align: 'center', w: 0.92, anim: ['design', 'fade', 1.2] });
    },
  },
  {
    id: 'logo', group: 'intro', label: 'Logo', desc: 'Your logo and name on a bright stage', aspect: '16:9', colors: ['#ffffff', '#dfe3ee', '#1f2937'], slots: 1, slotName: 'Your logo',
    fields: [text('title', 'Name', 'Your company'), text('sub', 'Small text', 'yourwebsite.com')],
    build(b) {
      const s = 0.36 * Math.min(b.W, b.H), w = s / b.W, h = s / b.H;
      b.color(0, 4.5, { look: 'spotlight', colors: b.colors, fadeOut: 0.4 });
      b.slot(0, 0.2, 4.3, { layer: 1, contain: true, box: { x: 0.5 - w / 2, y: 0.42 - h * 0.72, w, h }, fadeIn: 0.6, fadeOut: 0.4 });
      b.text(join(b.title, b.sub), 0.6, 3.9, { look: 'line', size: 0.1, color: b.colors[2], accent: '#7c3aed', align: 'center', y: 0.5 + h * 0.62, w: 0.9, flat: true });
    },
  },
  {
    id: 'countdown', group: 'intro', label: 'Countdown', desc: 'From five to one, then your title', aspect: '16:9', colors: ['#fb7185', '#f43f5e'],
    fields: [text('title', 'Title', 'Let’s go!')],
    build(b) {
      for (let i = 0; i < 5; i++) {
        b.color(i, 1, { look: 'rings', colors: i % 2 ? [b.colors[1], b.colors[0]] : b.colors });
        b.text(String(5 - i), i, 1, { font: 'impact', bold: false, size: 0.62, w: 1, plain: true, color: '#ffffff', anim: ['pop', 'fade', 0.3] });
      }
      b.color(5, 2.5, { look: 'rays', colors: b.colors, transition: { type: 'circle', dur: 0.5 }, fadeOut: 0.3 });
      b.text(b.title, 5.2, 2.3, { font: 'impact', bold: false, size: b.fitWord(b.title, 0.3), w: 0.96, plain: true, color: '#ffffff', anim: ['pop', 'fade', 0.45] });
    },
  },
  {
    id: 'ending', group: 'intro', label: 'Ending', desc: 'Thank you, with your channel or website', aspect: '16:9', colors: ['#0ea5e9', '#0b2545'], atEnd: true,
    fields: [text('title', 'Title', 'Thanks for watching'), text('sub', 'Small text', 'See you next time'), text('handle', 'Channel or website', '@yourchannel')],
    build(b) {
      b.color(0, 6, { look: 'gradient', colors: b.colors, fadeIn: 0.4, fadeOut: 0.6 });
      b.text(join(b.title, b.sub), 0.3, 5.4, { look: 'line', size: 0.13, accent: '#ffffff', align: 'center', y: 0.42, w: 0.92 });
      if (b.handle) b.text(b.handle, 1.1, 4.6, { look: 'pill', size: 0.062, accent: b.colors[0], align: 'center', y: 0.74, layer: 1 });
    },
  },

  // ─── Reels and Stories ───
  {
    id: 'cuts', group: 'reel', label: 'Quick cuts', desc: 'Five short shots with big captions', aspect: '9:16', colors: ['#f43f5e'], slots: 5,
    fields: [text('hook', 'First caption', 'Wait for the last one'), text('mid', 'Second caption', 'This took five minutes'), text('end', 'Last caption', 'Follow for more')],
    build(b) {
      const D = 1.6, tr = [null, { type: 'push', dir: 'up', dur: 0.3 }, { type: 'zoom', dur: 0.35 }, { type: 'push', dir: 'left', dur: 0.3 }, { type: 'spin', dur: 0.4 }];
      for (let i = 0; i < 5; i++) b.slot(i, i * D, D + (i === 4 ? 0.9 : 0), { motion: i % 2 ? 'out' : 'in', transition: tr[i] });
      const caption = { font: 'impact', bold: false, size: 0.125, outline: true, y: 0.24, w: 0.86, anim: ['words', 'fade', 0.8] };
      b.text(b.hook, 0.1, D * 2 - 0.2, caption);
      b.text(b.mid, D * 2 + 0.1, D * 2 - 0.2, caption);
      b.text(b.end, D * 4 + 0.25, D + 0.6, { look: 'block', size: 0.1, accent: b.colors[0], align: 'center', y: 0.78 });
    },
  },
  {
    id: 'before', group: 'reel', label: 'Before and after', desc: 'Two shots, one slow wipe between them', aspect: '9:16', colors: ['#111827', '#16a34a'], slots: 2,
    fields: [text('title', 'Title', 'One weekend later'), text('a', 'First label', 'Before'), text('b', 'Second label', 'After')],
    build(b) {
      b.slot(0, 0, 3, { motion: 'in' });
      b.slot(1, 3, 4, { motion: 'out', transition: { type: 'wipe', dir: 'left', dur: 1.4 } });
      b.text(b.a, 0.2, 2.8, { look: 'block', size: 0.1, accent: b.colors[0], y: 0.8, w: 0.86 });
      b.text(b.b, 3.9, 2.9, { look: 'block', size: 0.1, accent: b.colors[1], y: 0.8, w: 0.86 });
      b.text(b.title, 0.3, 6.4, { size: 0.085, bold: true, outline: true, y: 0.16, layer: 1, anim: ['rise', 'fade', 0.6] });
    },
  },
  {
    id: 'tips', group: 'reel', label: 'Three tips', desc: 'A title, then one tip per picture', aspect: '9:16', colors: ['#fde047', '#1e1b4b'], slots: 3,
    fields: [text('title', 'Title', '3 tips for better photos'), text('t1', 'Tip 1', 'Look for soft light'), text('t2', 'Tip 2', 'Get closer'), text('t3', 'Tip 3', 'Keep the background calm')],
    build(b) {
      b.color(0, 2.6, { look: 'dots', colors: [mixTo(b.colors[1]), b.colors[1]] });
      b.text(b.title, 0.1, 2.5, { font: 'impact', bold: false, size: 0.15, color: b.colors[0], plain: true, w: 0.86, anim: ['words', 'fade', 1] });
      ['t1', 't2', 't3'].forEach((k, i) => {
        const s = 2.6 + i * 3;
        b.slot(i, s, 3, { motion: i % 2 ? 'left' : 'in', transition: { type: 'cover', dir: 'left', dur: 0.45 } });
        b.text(String(i + 1), s + 0.3, 2.6, { font: 'impact', bold: false, size: 0.3, color: b.colors[0], outline: true, x: 0.2, y: 0.2, w: 0.3, anim: ['pop', 'fade', 0.4] });
        b.text(b[k], s + 0.4, 2.5, { look: 'card', size: 0.075, accent: b.colors[0], bold: true, y: 0.8, w: 0.86, layer: 1, anim: ['design', 'fade', 0.7] });
      });
    },
  },
  {
    id: 'offer', group: 'reel', label: 'Offer', desc: 'One picture, a price and where to go', aspect: '9:16', colors: ['#ea580c'], slots: 1,
    fields: [text('title', 'Title', 'Summer sale'), text('price', 'Price or offer', '-30 %'), text('sub', 'Small text', 'Only until Sunday'), text('link', 'Button', 'Shop now')],
    build(b) {
      b.slot(0, 0, 7, { motion: 'in', fadeOut: 0.4 });
      b.text(join(b.title, b.sub), 0.3, 6.3, { look: 'boxes', size: 0.115, accent: b.colors[0], y: 0.18, w: 0.86 });
      b.text(b.price, 1.2, 5.4, { look: 'bubble', size: 0.17, accent: b.colors[0], align: 'right', y: 0.6, w: 0.86, layer: 1 });
      if (b.link) b.text(b.link, 2, 4.6, { look: 'pill', size: 0.07, accent: b.colors[0], align: 'center', y: 0.86, layer: 2 });
    },
  },
  {
    id: 'quote', group: 'reel', label: 'Quote', desc: 'Words that appear one by one', aspect: '9:16', colors: ['#c2410c', '#431407'],
    fields: [text('quote', 'Quote', '“Less, but better.”', true), text('by', 'Name', 'Name Surname')],
    build(b) {
      const n = b.quote.split(/\s+/).length, d = Math.max(5, n * 0.32 + 3);
      b.color(0, d, { look: 'glow', colors: b.colors, fadeOut: 0.5 });
      b.text(b.quote, 0.3, d - 0.4, { font: 'serif', bold: false, italic: true, size: b.quote.length > 90 ? 0.08 : b.quote.length > 40 ? 0.105 : 0.14, plain: true, y: 0.44, w: 0.82, anim: ['words', 'fade', Math.min(d / 2 - 0.2, n * 0.28 + 0.4)] });
      if (b.by) b.text(b.by, Math.min(d - 2, n * 0.28 + 1), Math.max(1.9, d - n * 0.28 - 1.1), { look: 'under', size: 0.055, accent: b.colors[0], align: 'center', y: 0.78, layer: 1 });
    },
  },

  // ─── Slideshows ───
  {
    id: 'memories', group: 'slides', label: 'Memories', desc: 'Slow movement and soft crossfades', aspect: '16:9', colors: ['#ffffff'], slots: [6, 1, 60], pace: 4,
    fields: [text('title', 'Title', 'Our summer'), text('sub', 'Small text', '2026')],
    build(b) {
      const moves = ['in', 'right', 'out', 'left'];
      const end = b.run((i, s, d) => b.slot(i, s, d, { motion: moves[i % 4], transition: i ? { type: 'fade', dur: 1 } : null, fadeIn: i ? 0 : 0.8 }));
      b.fadeLast(1);
      if (b.title || b.sub) b.text(join(b.title, b.sub), 0.6, Math.min(5, Math.max(2, end - 0.8)), { look: 'wide', size: 0.12, accent: b.colors[0], align: 'center', w: 0.92, anim: ['design', 'fade', 1.1] });
    },
  },
  {
    id: 'lively', group: 'slides', label: 'On the move', desc: 'Short pictures with changing transitions', aspect: '16:9', colors: ['#0d9488'], slots: [8, 1, 60], pace: 2,
    fields: [text('title', 'Title', 'Road trip'), text('sub', 'Small text', 'Seven days, three countries')],
    build(b) {
      const trs = [['push', 'left'], ['zoom'], ['cover', 'up'], ['circle'], ['push', 'right'], ['blinds'], ['cover', 'left'], ['spin']];
      const end = b.run((i, s, d) => { const [type, dir = 'left'] = trs[i % trs.length]; b.slot(i, s, d, { motion: i % 2 ? 'out' : 'in', transition: i ? { type, dir, dur: 0.45 } : null }); });
      b.fadeLast(0.6);
      if (b.title || b.sub) b.text(join(b.title, b.sub), 0.2, Math.min(3.6, Math.max(1.5, end - 0.4)), { look: 'boxes', size: 0.11, accent: b.colors[0], y: 0.76, w: 0.86 });
    },
  },
  {
    id: 'gallery', group: 'slides', label: 'Gallery', desc: 'Whole pictures in a calm frame', aspect: '16:9', colors: ['#f3efe6', '#3f3a34'], slots: [6, 1, 60], pace: 4,
    fields: [text('title', 'Title', 'Exhibition'), text('sub', 'Small text', 'Selected work')],
    build(b) {
      b.background(b.colors[0]);
      b.color(0, 3, { colors: [b.colors[0], b.colors[0]] });
      b.text(join(b.title, b.sub), 0.2, 2.8, { look: 'line', size: 0.13, color: b.colors[1], accent: b.colors[1], align: 'center', w: 0.9, flat: true });
      const m = 0.09 * Math.min(b.W, b.H);
      b.run((i, s, d) => b.slot(i, s, d, { contain: true, radius: 0.012, box: { x: m / b.W, y: m / b.H, w: 1 - 2 * m / b.W, h: 1 - 2 * m / b.H }, transition: { type: i ? 'push' : 'fade', dir: 'left', dur: 0.9 } }), 3);
      b.fadeLast(0.8);
    },
  },
  {
    id: 'mono', group: 'slides', label: 'Black and white', desc: 'Quiet, without colour, slightly blurred changes', aspect: '16:9', colors: ['#ffffff'], slots: [6, 1, 60], pace: 4,
    fields: [text('title', 'Title', 'Portraits'), text('sub', 'Small text', '')],
    build(b) {
      const end = b.run((i, s, d) => b.slot(i, s, d, { motion: i % 2 ? 'out' : 'in', tone: { saturation: 0, contrast: 1.08, brightness: 1 }, transition: i ? { type: 'blur', dur: 1 } : null, fadeIn: i ? 0 : 0.8 }));
      b.fadeLast(1);
      if (b.title || b.sub) b.text(join(b.title, b.sub), 0.6, Math.min(4.4, Math.max(2, end - 0.8)), { look: 'frame', size: 0.12, accent: b.colors[0], font: 'serif', bold: false, align: 'center', w: 0.92 });
    },
  },
];

/** Lower thirds: one text clip each, added at the playhead. */
export const LOWER_THIRDS = [
  ['bar', 'Side bar', { accent: '#7c3aed' }], ['boxes', 'Two boxes', { accent: '#7c3aed' }], ['card', 'Card', { accent: '#7c3aed', bg: '#ffffff' }],
  ['pill', 'Pill', { accent: '#7c3aed', bg: '#ffffff' }], ['under', 'Underline', { accent: '#facc15' }], ['slant', 'Slanted', { accent: '#e11d48', bg: '#141519' }],
  ['news', 'News strip', { accent: '#b91c1c', bg: '#ffffff' }], ['bubble', 'Speech bubble', { accent: '#0ea5e9' }],
].map(([look, label, style]) => ({
  id: `lower-${look}`, group: 'lower', label, look, text: look === 'news' ? 'Breaking news\nWhat it is about' : look === 'bubble' ? 'Good to know' : 'Name Surname\nRole or place',
  style: { font: 'sans', size: look === 'bubble' ? 0.06 : 0.055, color: '#ffffff', bg: null, bold: true, italic: false, align: 'left', outline: false, look, ...style },
  y: look === 'news' ? 0.87 : 0.8, x: 0.5, w: 0.88, dur: 5, anim: { in: 'design', out: 'design', dur: 0.8 },
}));

let ruler = null;   // for measuring texts
const join = (a, b) => [a, b].filter(Boolean).join('\n');
/** A slightly lighter neighbour of a dark colour (for patterns). */
function mixTo(hex) { const n = parseInt(hex.slice(1), 16); return `#${[n >> 16, (n >> 8) & 255, n & 255].map(v => Math.min(255, Math.round(v + (255 - v) * 0.13)).toString(16).padStart(2, '0')).join('')}`; }

export const slotCount = (tpl, media = 0) => (Array.isArray(tpl.slots) ? Math.max(tpl.slots[1], Math.min(tpl.slots[2], media || tpl.slots[0])) : tpl.slots || 0);

/**
 * Build a template into a new VideoDoc.
 * opts: {size: [w, h], aspect, fps, texts, colors, media: [source…], pace, music: source}
 */
export function buildTemplate(tpl, { size, aspect = tpl.aspect, fps = 30, texts = {}, colors = tpl.colors, media = [], pace = tpl.pace || 4, music = null } = {}) {
  const doc = new VideoDoc(texts.title?.trim() || t(tpl.label));
  const [W, H] = size;
  Object.assign(doc.settings, { width: W, height: H, aspect, fps });
  doc.sources = [...media, ...(music ? [music] : [])];
  const base = Math.min(W, H) / H;        // text sizes are given for the shorter side
  const layer = (kind, n) => {
    const list = () => doc.tracks.filter(tr => tr.kind === kind && !tr.role);
    while (list().length <= n) doc.addTrack(kind);
    return list().reverse()[n].id;        // layer 0 is the lowest
  };
  const finish = (c, o) => {
    if (o.transition) c.transition = { dir: 'left', ...o.transition };
    c.fadeIn = o.fadeIn || 0; c.fadeOut = o.fadeOut || 0;
    if (o.motion) c.motion = o.motion;
    if (o.tone) Object.assign(c.color, o.tone);
    if (o.radius) c.radius = o.radius;
    doc.clips.push(c);
    return c;
  };
  const b = {
    W, H, colors,
    ...Object.fromEntries(tpl.fields.map(f => [f.key, (texts[f.key] ?? t(f.value)).trim()])),
    background(color) { doc.settings.background = color; },
    /** Text size that lets one word fill the width without breaking. */
    fitWord: (word, max) => Math.min(max, 0.9 * W / Math.min(W, H) / Math.max(1, word.length) / 0.56),
    color(start, dur, o = {}) { return finish(doc.makeColor({ look: o.look, colors: o.colors, start, dur, trackId: layer('video', 0) }), o); },
    slot(i, start, dur, o = {}) {
      const src = media[i], c = doc.makeColor({ look: 'gradient', colors: SLOT_COLORS[i % SLOT_COLORS.length], start, dur, trackId: layer('video', o.layer || 0), slot: true });
      if (tpl.slotName) c.name = tpl.slotName;
      if (o.box) { c.fit = 'custom'; Object.assign(c.transform, o.box); if (o.contain) c.slotFit = 'contain'; }
      finish(c, o);
      if (src) fillSlot(doc, c, src);
      return c;
    },
    /** Slides one after another; place(i, start, length) adds each. Returns the end. */
    run(place, from = 0) {
      let s = from;
      for (let i = 0; i < slotCount(tpl, media.length); i++) {
        const src = media[i], d = src?.kind === 'video' ? Math.min(src.duration, Math.max(pace, Math.min(8, src.duration))) : pace;
        place(i, s, d); s += d;
      }
      return s;
    },
    fadeLast(sec) { const c = doc.clipsOn(layer('video', 0)).pop(); if (c) c.fadeOut = sec; },
    text(value, start, dur, o = {}) {
      if (!value) return null;
      const look = o.look || '';
      const c = doc.makeText(value, {
        font: o.font || 'sans', size: o.size * base, color: o.color || '#ffffff', bg: o.bg ?? (look === 'card' || look === 'pill' ? '#ffffff' : null),
        bold: o.bold ?? true, italic: !!o.italic, align: o.align || (look ? 'left' : 'center'), outline: !!o.outline, ...(look ? { look, accent: o.accent || colors[0] } : {}),
        fit: true, ...(o.plain || o.flat ? { noShadow: true } : {}),
      }, { start, dur, trackId: layer('text', o.layer || 0), y: o.y ?? 0.5 });
      c.transform.w = o.w ?? 0.86;
      if (o.x !== undefined) c.transform.x = o.x;
      const [i, out, d] = o.anim || ['design', 'design', 0.9];
      c.anim = { in: i, out, dur: d };
      // Longer texts than the sample may need more lines: keep them inside the picture
      const box = textBox(ruler ||= new OffscreenCanvas(8, 8).getContext('2d'), c, W, H), edge = Math.min(W, H) * 0.035;
      c.transform.y += (Math.max(0, edge - box.y) - Math.max(0, box.y + box.h - (H - edge))) / H;
      doc.clips.push(c);
      return c;
    },
  };
  tpl.build(b);
  if (music) {
    const c = doc.makeClip(music, { trackId: doc.trackFor('audio').id, start: 0 });
    if (c.kind === 'video') asSound(c);
    c.outSec = Math.min(music.duration, doc.duration);
    c.fadeOut = Math.min(2, clipDur(c) / 4);
    for (const v of doc.clips) if (v.kind === 'video') v.volume = 0.3;
    doc.clips.push(c);
  }
  return doc;
}

export function asSound(c) { c.kind = 'audio'; for (const k of ['transform', 'crop', 'color', 'fit', 'blurBg']) delete c[k]; }

const SLOT_COLORS = [['#64748b', '#334155'], ['#0f766e', '#134e4a'], ['#9f5f80', '#583d72'], ['#a16207', '#57340a'], ['#3b6ea8', '#1e3a5f']];

/** Put a source into an empty slot: keep its place, frame and length. */
export function fillSlot(doc, c, src) {
  const box = { ...c.transform }, contain = c.slotFit === 'contain', dur = clipDur(c), motion = c.motion;
  doc.replaceMedia(c, src);
  delete c.slotFit;
  c.motion = motion;
  // A video that is too short runs slower (down to half speed), and a very short one also repeats, so that no hole opens
  const times = c.kind === 'video' ? Math.max(1, Math.ceil(dur * 0.5 / src.duration - 1e-6)) : 1;
  if (c.kind === 'video' && src.duration < dur) { c.speed = Math.min(1, times * src.duration / dur); c.outSec = Math.min(src.duration, dur / times * c.speed); }
  if (contain) {
    c.crop = { x: 0, y: 0, w: 1, h: 1 };
    const a = doc.clipAspect(c) * doc.settings.height / doc.settings.width, k = Math.min(box.w / a, box.h);   // a: width per height in frame fractions
    Object.assign(c.transform, { w: k * a, h: k, x: box.x + (box.w - k * a) / 2, y: box.y + (box.h - k) / 2 });
  }
  if (times > 1) {
    const fadeOut = c.fadeOut;
    c.fadeOut = 0;
    for (let i = 1; i < times; i++) {
      const again = { ...structuredClone(c), id: uid(), timelineStart: c.timelineStart + i * dur / times, fadeIn: 0, fadeOut: i === times - 1 ? fadeOut : 0 };
      delete again.transition;
      doc.clips.push(again);
    }
  }
  return c;
}

/** Add everything in the project tpl to doc, starting at time at. Existing clips from there on move back. Call inside change(). */
export function insertProject(doc, tpl, at) {
  const len = tpl.duration;
  if (at < doc.duration - 1e-3) for (const c of doc.clips) if (c.timelineStart >= at - 1e-3) c.timelineStart += len;
  const map = new Map();
  for (const kind of ['video', 'text', 'audio']) {
    const from = tpl.tracks.filter(tr => tr.kind === kind && !tr.role).reverse();
    const own = () => doc.tracks.filter(tr => tr.kind === kind && !tr.role && !tr.locked).reverse();
    from.forEach((tr, i) => {
      if (!tpl.clips.some(c => c.trackId === tr.id)) return;
      while (own().length <= i) doc.addTrack(kind);
      map.set(tr.id, own()[i].id);
    });
  }
  const bg = tpl.settings.background;
  if (doc.settings.background !== bg && tpl.clips.some(c => c.fit === 'custom' && c.kind !== 'text')) {
    // The template relies on its own background colour: bring it along as a clip underneath
    const low = [...map.entries()].find(([id]) => tpl.track(id).kind === 'video')?.[1];
    if (low) { const tr = doc.addTrack('video'); doc.tracks.splice(doc.tracks.indexOf(tr), 1); doc.tracks.splice(doc.tracks.findIndex(x => x.id === low) + 1, 0, tr); doc.clips.push(doc.makeColor({ colors: [bg, bg], start: at, dur: len, trackId: tr.id })); }
  }
  const added = tpl.clips.map(c => ({ ...structuredClone(c), id: uid(), trackId: map.get(c.trackId), timelineStart: c.timelineStart + at }));
  doc.clips.push(...added);
  for (const s of tpl.sources) if (!doc.sources.includes(s)) doc.sources.push(s);
  return added;
}
