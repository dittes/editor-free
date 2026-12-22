// templates.js
// Ready-made animations. Each builds a normal project that can be changed in every detail.

import { t } from './i18n.js';
import { AnimDoc, textLayer, shapeLayer } from './doc.js';

const make = (name, o, build) => { const doc = new AnimDoc({ name: t(name), ...o }), { s } = doc; build(s, (patch) => { const l = textLayer(s, patch); s.layers.push(l); return l; }, (shape, patch) => { const l = shapeLayer(s, shape, patch); s.layers.push(l); return l; }); return doc; };
const A = (a, d, b, bd, c, period, amt = 1) => ({ in: a ? { id: a, dur: d } : null, out: b ? { id: b, dur: bd } : null, loop: c ? { id: c, period, amt } : null });
const key = (...list) => list.map(([time, v, e = 'smooth']) => ({ t: time, v, e }));

export const TEMPLATES = [
  { id: 'sale', name: 'Sale banner', size: '1080 × 1080', build: () => make('Sale banner', { w: 1080, h: 1080, dur: 3600, fps: 25, bg: '#db2777' }, (s, text, shape) => {
    shape('burst', { w: 900, h: 900, pos: [540, 540], fill: '#fde047', anim: A('zoom', 600, null, 0, 'spin', 36000) });
    text({ text: t('SALE'), font: 'Archivo Black', bold: false, size: 250, pos: [540, 470], fill: '#111827', anim: A('elastic', 1100, null, 0, 'pulse', 1200) });
    text({ text: '-50 %', font: 'Archivo Black', bold: false, size: 130, pos: [540, 660], fill: '#db2777', start: 700, anim: A('drop', 800) });
    text({ text: t('Only this week'), size: 58, pos: [540, 1010], fill: '#ffffff', start: 1200, anim: A('rise', 500) });
  }) },
  { id: 'hello', name: 'Hello sticker', size: '512 × 512', clear: true, build: () => make('Hello sticker', { w: 512, h: 512, dur: 2000, fps: 20, bg: null }, (s, text, shape) => {
    shape('bubble', { w: 430, h: 330, pos: [256, 236], fill: '#facc15', stroke: '#ffffff', strokeW: 16, anim: A('pop', 450, null, 0, 'wiggle', 1000, 0.6) });
    text({ text: t('Hello!'), font: 'Lobster', bold: false, size: 128, pos: [256, 200], fill: '#1f2937', start: 250, anim: A('lettersPop', 700, null, 0, 'wave', 1000) });
  }) },
  { id: 'thanks', name: 'Thank you sticker', size: '512 × 512', clear: true, build: () => make('Thank you sticker', { w: 512, h: 512, dur: 2400, fps: 20, bg: null }, (s, text, shape) => {
    shape('heart', { w: 420, h: 390, pos: [256, 262], fill: '#ef4444', fill2: '#be123c', stroke: '#ffffff', strokeW: 16, anim: A('pop', 500, null, 0, 'heartbeat', 1200) });
    text({ text: t('Thank\nyou!'), font: 'Pacifico', bold: false, size: 84, lh: 1.15, pos: [256, 240], fill: '#ffffff', start: 300, anim: A('letters', 800) });
  }) },
  { id: 'title', name: 'Animated title', size: '1920 × 1080', build: () => make('Animated title', { w: 1920, h: 1080, dur: 4000, fps: 30, bg: '#0f172a' }, (s, text, shape) => {
    shape('ellipse', { w: 900, h: 900, pos: [1560, 220], fill: '#1e3a8a', fill2: '#0f172a', angle: 90, anim: A('fade', 800, 'fade', 500, 'float', 4000, 2) });
    text({ text: t('Your title here'), size: 170, pos: [960, 480], fill: '#ffffff', anim: A('letters', 1000, 'fade', 400) });
    shape('line', { w: 620, h: 14, pos: [960, 612], fill: '#facc15', strokeW: 14, start: 600, anim: A('draw', 700, 'fade', 400) });
    text({ text: t('A short subtitle'), bold: false, size: 70, pos: [960, 730], fill: '#cbd5e1', start: 1000, anim: A('rise', 600, 'fade', 400) });
  }) },
  { id: 'subscribe', name: 'Follow button', size: '800 × 300', clear: true, build: () => make('Follow button', { w: 800, h: 300, dur: 3600, fps: 25, bg: null }, (s, text, shape) => {
    const press = key([0, [1, 1]], [1500, [1, 1], 'out'], [1650, [0.92, 0.92], 'back'], [1950, [1, 1]]);
    shape('rect', { w: 560, h: 150, radius: 75, pos: [400, 150], fill: '#dc2626', anim: A('pop', 500, 'zoom', 350), keys: { fill: key([0, '#dc2626', 'hold'], [1650, '#4b5563']), scale: press } });
    text({ text: t('Follow'), size: 72, pos: [400, 150], fill: '#ffffff', start: 200, end: 1650, anim: A('fade', 300) });
    text({ text: t('Following'), size: 66, pos: [400, 150], fill: '#ffffff', start: 1650, anim: A('fade', 150, 'zoom', 350) });
    s.layers.push({ ...shapeLayer(s, 'symbol', { name: t('Pointer'), d: 'M220.49,207.8,207.8,220.49a12,12,0,0,1-17,0l-56.57-56.57L115,214.09l-.13.33A15.84,15.84,0,0,1,100.26,224l-.78,0a15.82,15.82,0,0,1-14.41-11L32.8,52.92A16,16,0,0,1,52.92,32.8L213,85.07a16,16,0,0,1,1.41,29.8l-.33.13-50.16,19.27,56.57,56.56A12,12,0,0,1,220.49,207.8Z', w: 90, h: 90, fill: '#111827', stroke: '#ffffff', strokeW: 5 }), start: 700, end: 2700, anim: A(null, 0, 'fade', 300), keys: { pos: key([0, [760, 290]], [750, [570, 205]], [1300, [570, 205]], [1900, [780, 300]]) } });
  }) },
  { id: 'lower', name: 'Name banner for videos', size: '1920 × 1080', clear: true, build: () => make('Name banner for videos', { w: 1920, h: 1080, dur: 5000, fps: 30, bg: null, loop: 1 }, (s, text, shape) => {
    shape('rect', { w: 820, h: 170, pos: [530, 880], radius: 14, fill: '#111827', anim: A('flyLeft', 600, 'flyLeft', 500) });
    shape('rect', { w: 18, h: 170, pos: [129, 880], radius: 9, fill: '#facc15', start: 150, end: 4900, anim: A('flyLeft', 600, 'flyLeft', 500) });
    text({ text: t('First Last'), size: 66, align: 'left', pos: [400, 848], fill: '#ffffff', start: 450, end: 4600, anim: A('rise', 450, 'fade', 250) });
    text({ text: t('What this person does'), bold: false, size: 38, align: 'left', pos: [450, 920], fill: '#cbd5e1', start: 650, end: 4600, anim: A('rise', 450, 'fade', 250) });
  }) },
  { id: 'spinner', name: 'Loading spinner', size: '200 × 200', clear: true, build: () => make('Loading spinner', { w: 200, h: 200, dur: 1200, fps: 30, bg: null }, (s, text, shape) => {
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, at = 150 * i; shape('ellipse', { name: t('Dot {n}', { n: i + 1 }), w: 26, h: 26, pos: [100 + Math.cos(a) * 64, 100 + Math.sin(a) * 64], fill: '#2563eb', keys: { opacity: dotKeys(at, 1200, 1, 0.15), scale: dotKeys(at, 1200, [1.25, 1.25], [0.7, 0.7]) } }); }
  }) },
  { id: 'birthday', name: 'Birthday card', size: '1080 × 1350', build: () => make('Birthday card', { w: 1080, h: 1350, dur: 4000, fps: 24, bg: '#fef3c7' }, (s, text, shape) => {
    const colors = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#a855f7', '#ec4899'];
    for (let i = 0; i < 26; i++) { const x = (i * 397) % 1080, y = (i * 211) % 700; shape(i % 3 ? 'rect' : 'ellipse', { name: t('Confetti'), w: 26, h: i % 3 ? 40 : 26, pos: [x, 0], fill: colors[i % 6], keys: { pos: key([0, [x, -60 - y], 'linear'], [4000, [x + (i % 2 ? 60 : -60), 1410 - y / 9], 'linear']), rot: key([0, i * 40, 'linear'], [4000, i * 40 + (i % 2 ? 720 : -720), 'linear']) } }); }
    text({ text: '🎂', size: 330, pos: [540, 480], anim: A('drop', 900, null, 0, 'bounce', 1000, 0.5) });
    text({ text: t('Happy\nBirthday'), font: 'Lobster', bold: false, size: 210, lh: 1.05, pos: [540, 940], fill: '#be185d', start: 500, anim: A('lettersPop', 1100, null, 0, 'wave', 1750) });
  }) },
  { id: 'quote', name: 'Quote', size: '1080 × 1080', build: () => make('Quote', { w: 1080, h: 1080, dur: 6000, fps: 20, bg: '#134e4a' }, (s, text, shape) => {
    text({ text: '“', font: 'Abril Fatface', bold: false, size: 420, pos: [220, 330], fill: '#2dd4bf', anim: A('pop', 600) });
    text({ text: t('Small steps\nare still\nsteps.'), font: 'DM Serif Display', bold: false, size: 130, align: 'left', pos: [500, 560], fill: '#ffffff', start: 300, anim: A('type', 2600, 'fade', 400) });
    shape('scribble', { w: 380, h: 50, pos: [350, 840], fill: '#facc15', strokeW: 14, start: 3000, anim: A('draw', 700, 'fade', 400) });
  }) },
  { id: 'countdown', name: 'Countdown', size: '720 × 720', build: () => make('Countdown', { w: 720, h: 720, dur: 4000, fps: 25, bg: '#111827', loop: 1 }, (s, text, shape) => {
    ['3', '2', '1', t('Go!')].forEach((n, i) => {
      if (i < 3) shape('circle', { w: 520, h: 520, pos: [360, 360], fill: ['#22d3ee', '#facc15', '#fb7185'][i], strokeW: 20, start: i * 1000, end: (i + 1) * 1000, anim: A('draw', 800) });
      text({ text: n, font: 'Bungee', bold: false, size: i < 3 ? 260 : 190, pos: [360, 360], fill: '#ffffff', start: i * 1000, end: (i + 1) * 1000, anim: i < 3 ? A('pop', 350, 'zoom', 200) : A('elastic', 800, null, 0, 'shake', 1000) });
    });
  }) },
  { id: 'neon', name: 'Open sign', size: '900 × 500', build: () => make('Open sign', { w: 900, h: 500, dur: 2400, fps: 20, bg: '#1e1b2e' }, (s, text, shape) => {
    shape('rect', { w: 760, h: 340, radius: 60, pos: [450, 250], fill: null, stroke: '#22d3ee', strokeW: 10, shadow: { x: 0, y: 0, blur: 30, color: '#22d3ee' }, anim: A(null, 0, null, 0, 'glow', 1200, 0.5) });
    text({ text: t('OPEN'), font: 'Righteous', bold: false, size: 210, pos: [450, 250], fill: '#fda4af', shadow: { x: 0, y: 0, blur: 40, color: '#fb7185' }, keys: { opacity: key([0, 1, 'hold'], [900, 0.25, 'hold'], [1000, 1, 'hold'], [1100, 0.35, 'hold'], [1200, 1, 'hold']) } });
  }) },
  { id: 'sun', name: 'Sun and cloud', size: '512 × 512', clear: true, build: () => make('Sun and cloud', { w: 512, h: 512, dur: 4000, fps: 20, bg: null }, (s, text, shape) => {
    shape('burst', { w: 330, h: 330, pos: [310, 190], fill: '#f59e0b', keys: { rot: key([0, 0, 'linear'], [4000, 90, 'linear']) } });
    shape('ellipse', { w: 230, h: 230, pos: [310, 190], fill: '#fde047' });
    shape('cloud', { w: 360, h: 250, pos: [220, 330], fill: '#ffffff', fill2: '#cbd5e1', stroke: '#94a3b8', strokeW: 8, keys: { pos: key([0, [205, 330]], [2000, [245, 330]], [4000, [205, 330]]) } });
  }) },
];
/** One dot lights up at `at` and fades until the next round; made so the end meets the start. */
function dotKeys(at, dur, hi, lo) {
  const mix = p => (Array.isArray(hi) ? hi.map((v, i) => v + (lo[i] - v) * p) : hi + (lo - hi) * p), fall = dur * 0.85, out = [];
  const val = time => { const q = ((time - at) % dur + dur) % dur; return q < fall ? mix(q / fall) : mix(1 - (q - fall) / (dur - fall)); };
  for (const time of [...new Set([0, at, (at + fall) % dur, dur])].sort((a, b) => a - b)) out.push({ t: time, v: val(time), e: 'linear' });
  return out;
}
