// templates.js
// Designs to start from: social posts, collages, product pictures and passport photos.
// A template is plain data in pixels of its own canvas; build() turns it into the
// fractions the document model uses. Text goes through t(), so a new design starts
// in the language of the interface.

import { t } from './i18n.js';
import { PhotoDoc, uid } from './doc.js';
import { bounds, loadFonts } from './objects.js';

const color = c => ({ type: 'color', color: c });
const gradient = (from, to, angle = 135) => ({ type: 'gradient', from, to, angle });

// ─── Building blocks (pixels of the template's canvas) ────────────────────────

const photo = (x, y, w, h, o = {}) => ({ type: 'image', x, y, w, h, slot: true, ...o });
const box = (x, y, w, h, fill, o = {}) => ({ type: 'rect', x, y, w, h, fill, stroke: null, width: 0, opacity: 1, radius: 0, ...o });
const oval = (x, y, w, h, fill, o = {}) => ({ type: 'ellipse', x, y, w, h, fill, stroke: null, width: 0, opacity: 1, ...o });
const text = (x, y, w, size, str, o = {}) => ({ type: 'text', x, y, w, size, text: str, font: 'poppins', color: '#1f2328', bold: false, italic: false, align: 'left', outline: null, bg: null, shadow: false, opacity: 1, ...o });

// ─── Social posts ─────────────────────────────────────────────────────────────

const SOCIAL = [
  { id: 'quote', name: 'Quote', w: 1080, h: 1080, make: () => [
    photo(0, 0, 1080, 1080),
    box(0, 0, 1080, 1080, '#0b1320', { opacity: 0.45, locked: true }),
    text(110, 170, 200, 260, '“', { font: 'dmserif', color: '#ffffff', lh: 0.9 }),
    text(110, 390, 860, 84, t('The best time to start is now.'), { font: 'dmserif', color: '#ffffff', lh: 1.1 }),
    box(114, 860, 90, 6, '#ffffff'),
    text(110, 890, 860, 34, t('Your name'), { color: '#ffffff' }),
  ] },
  { id: 'sale', name: 'Sale', w: 1080, h: 1350, backdrop: color('#ffd43b'), make: () => [
    text(60, 40, 960, 370, t('SALE'), { font: 'bebas', align: 'center', lh: 1 }),
    photo(90, 400, 900, 720, { radius: 0.12 }),
    oval(735, 450, 290, 290, '#e03131'),
    text(735, 535, 290, 104, '−30 %', { font: 'bebas', color: '#ffffff', align: 'center', lh: 1.15 }),
    text(60, 1165, 960, 50, t('This weekend only'), { bold: true, align: 'center' }),
    text(60, 1240, 960, 34, 'www.example.com', { align: 'center' }),
  ] },
  { id: 'new-in', name: 'New arrival', w: 1080, h: 1350, backdrop: color('#f3ece2'), make: () => [
    photo(240, 90, 600, 830, { shape: 'arch' }),
    text(60, 950, 960, 118, t('New in'), { font: 'dmserif', color: '#3d2f25', align: 'center', lh: 1.1 }),
    text(140, 1095, 800, 36, t('Handmade in small numbers'), { color: '#7a6656', align: 'center' }),
    box(410, 1190, 260, 74, '#3d2f25', { radius: 0.5 }),
    text(410, 1204, 260, 32, t('Shop now'), { bold: true, color: '#ffffff', align: 'center', lh: 1.4 }),
  ] },
  { id: 'event', name: 'Event', w: 1080, h: 1350, backdrop: gradient('#1a1040', '#5b21b6', 100), make: () => [
    photo(0, 0, 1080, 720),
    box(80, 610, 250, 250, '#ffd43b', { radius: 0.06 }),
    text(80, 628, 250, 150, '24', { font: 'bebas', align: 'center', lh: 1 }),
    text(80, 768, 250, 50, t('MAY'), { font: 'bebas', align: 'center', lh: 1.1 }),
    text(80, 900, 920, 150, t('Summer party'), { font: 'bebas', color: '#ffffff', lh: 1 }),
    text(80, 1070, 920, 40, t('From 7 pm, music and food'), { color: '#ddd6fe' }),
    text(80, 1200, 920, 40, t('Main Street 12'), { bold: true, color: '#ffd43b' }),
  ] },
  { id: 'travel', name: 'Travel', w: 1080, h: 1080, make: () => [
    photo(0, 0, 1080, 1080),
    text(60, 100, 960, 132, t('Hello summer'), { font: 'pacifico', color: '#ffffff', align: 'center', shadow: true, lh: 1.5 }),
    text(60, 960, 960, 38, t('Ten days by the sea'), { bold: true, color: '#ffffff', align: 'center', shadow: true }),
  ] },
  { id: 'review', name: 'Customer review', w: 1080, h: 1080, backdrop: gradient('#d1fae5', '#a7d8f0'), make: () => [
    box(110, 250, 860, 660, '#ffffff', { radius: 0.06 }),
    photo(420, 130, 240, 240, { shape: 'ellipse', shadow: true }),
    text(110, 400, 860, 64, '★★★★★', { font: 'sans', color: '#f59f00', align: 'center' }),
    text(190, 510, 700, 48, t('“Friendly, fast and just what I was looking for.”'), { align: 'center', lh: 1.35 }),
    text(190, 790, 700, 38, t('Your name'), { bold: true, color: '#0f766e', align: 'center' }),
  ] },
  { id: 'before-after', name: 'Before and after', w: 1080, h: 1080, backdrop: color('#ffffff'), make: () => [
    photo(0, 0, 534, 1080), photo(546, 0, 534, 1080),
    text(32, 970, 0, 42, t('Before'), { bold: true, color: '#ffffff', bg: '#1f2328' }),
    text(578, 970, 0, 42, t('After'), { bold: true, color: '#ffffff', bg: '#0d9488' }),
  ] },
  { id: 'recipe', name: 'Recipe', w: 1080, h: 1350, backdrop: color('#fff8f0'), make: () => [
    photo(60, 60, 960, 780, { radius: 0.08 }),
    text(60, 875, 960, 104, t('Lemon pasta'), { font: 'dmserif', color: '#7c2d12', lh: 1.1 }),
    text(60, 1000, 960, 36, t('20 minutes, serves 2'), { bold: true, color: '#ea580c' }),
    text(60, 1070, 960, 36, t('200 g pasta, 1 lemon, butter, parmesan, black pepper'), { color: '#57412f', lh: 1.45 }),
  ] },
  { id: 'story', name: 'Story', w: 1080, h: 1920, make: () => [
    photo(0, 0, 1080, 1920),
    box(70, 1190, 940, 480, '#ffffff', { radius: 0.12, opacity: 0.94 }),
    text(130, 1240, 820, 104, t('Behind the scenes'), { font: 'dmserif', lh: 1.08 }),
    text(130, 1490, 820, 40, t('A look at how we work'), { color: '#57606a' }),
  ] },
  { id: 'story-moments', name: 'Story with polaroids', w: 1080, h: 1920, backdrop: gradient('#ffe4e6', '#fdba74', 90), make: () => [
    text(60, 130, 960, 140, t('This week'), { font: 'pacifico', color: '#9f1239', align: 'center', lh: 1.5 }),
    photo(110, 420, 600, 690, { polaroid: true, shadow: true, angle: -7 }),
    photo(400, 1010, 580, 667, { polaroid: true, shadow: true, angle: 6 }),
  ] },
  { id: 'thumbnail', name: 'Video thumbnail', w: 1280, h: 720, backdrop: gradient('#0f172a', '#2563eb', 20), make: () => [
    photo(660, 0, 620, 720),
    box(648, 0, 12, 720, '#ffd43b'),
    text(60, 110, 560, 168, t('10 easy tips'), { font: 'bebas', color: '#ffffff', lh: 0.98 }),
    text(60, 540, 0, 46, t('Watch now'), { bold: true, bg: '#ffd43b' }),
  ] },
  { id: 'link', name: 'Link preview', w: 1200, h: 630, backdrop: color('#0d9488'), make: () => [
    photo(700, 60, 440, 510, { radius: 0.12 }),
    text(70, 130, 580, 74, t('Your headline goes here'), { bold: true, color: '#ffffff', lh: 1.15 }),
    text(70, 500, 580, 30, 'www.example.com', { color: '#ccfbf1' }),
  ] },
];

// ─── Collages ─────────────────────────────────────────────────────────────────
// Cells are [x, y, w, h] in fractions; gaps and corners can be changed afterwards.

const third = 1 / 3;
const grid = (cols, rows) => Array.from({ length: cols * rows }, (_, i) => [(i % cols) / cols, Math.floor(i / cols) / rows, 1 / cols, 1 / rows]);

const COLLAGES = [
  { id: 'two-side', name: '2 side by side', cells: grid(2, 1) },
  { id: 'two-stack', name: '2 stacked', cells: grid(1, 2) },
  { id: 'three-left', name: '1 large, 2 small', cells: [[0, 0, 0.62, 1], [0.62, 0, 0.38, 0.5], [0.62, 0.5, 0.38, 0.5]] },
  { id: 'three-top', name: '1 on top, 2 below', cells: [[0, 0, 1, 0.6], [0, 0.6, 0.5, 0.4], [0.5, 0.6, 0.5, 0.4]] },
  { id: 'three-columns', name: '3 columns', cells: grid(3, 1) },
  { id: 'four', name: '4 in a grid', cells: grid(2, 2) },
  { id: 'four-left', name: '1 large, 3 small', cells: [[0, 0, 0.68, 1], [0.68, 0, 0.32, third], [0.68, third, 0.32, third], [0.68, 2 * third, 0.32, third]] },
  { id: 'five', name: '5 photos', cells: [[0, 0, 0.5, 0.55], [0.5, 0, 0.5, 0.55], [0, 0.55, third, 0.45], [third, 0.55, third, 0.45], [2 * third, 0.55, third, 0.45]] },
  { id: 'six-mosaic', name: '6 photos', cells: [[0, 0, 2 * third, 2 * third], [2 * third, 0, third, third], [2 * third, third, third, third], [0, 2 * third, third, third], [third, 2 * third, third, third], [2 * third, 2 * third, third, third]] },
  { id: 'nine', name: '9 in a grid', cells: grid(3, 3) },
  { id: 'polaroids', name: 'Polaroids', backdrop: color('#e7ded0'), free: (w, h) => {
    const s = Math.min(w, h) * 0.44, p = (cx, cy, angle) => photo(cx * w - s / 2, cy * h - s * 0.575, s, s * 1.15, { polaroid: true, shadow: true, angle });
    return [p(0.28, 0.28, -6), p(0.72, 0.3, 5), p(0.3, 0.72, 4), p(0.71, 0.73, -5)];
  } },
  { id: 'circles', name: 'Circles', backdrop: color('#ccfbf1'), free: (w, h) => {
    const u = Math.min(w, h), c = (cx, cy, d) => photo(cx * w - d * u / 2, cy * h - d * u / 2, d * u, d * u, { shape: 'ellipse' });
    return [c(0.36, 0.38, 0.62), c(0.78, 0.7, 0.36), c(0.79, 0.22, 0.26), c(0.24, 0.83, 0.24)];
  } },
];

export const COLLAGE_SIZES = [
  ['1080x1080', 'Square (1:1)'], ['1080x1350', 'Portrait (4:5)'], ['1080x1920', 'Story (9:16)'], ['1920x1080', 'Wide (16:9)'],
  ['1795x1205@300', 'Print 15 × 10 cm'], ['1205x1795@300', 'Print 10 × 15 cm'], ['2480x3508@300', 'Print A4'],
];

// ─── Product pictures ─────────────────────────────────────────────────────────
// "cut" frames expect a product without its background; the app offers to remove it.

const product = (x, y, w, h, o = {}) => photo(x, y, w, h, { fit: 'contain', cut: true, shadow: true, ...o });

const PRODUCTS = [
  { id: 'shop-white', name: 'White, for shops', w: 2000, h: 2000, backdrop: color('#ffffff'), make: () => [product(150, 150, 1700, 1700)] },
  { id: 'studio-grey', name: 'Studio grey', w: 2000, h: 2000, backdrop: gradient('#fafafa', '#c9ced6', 90), make: () => [product(250, 220, 1500, 1500)] },
  { id: 'colour-circle', name: 'Colour circle', w: 1080, h: 1080, backdrop: color('#fde8e4'), make: () => [
    oval(140, 140, 800, 800, '#f9a392'), product(200, 170, 680, 740),
  ] },
  { id: 'podium', name: 'Podium', w: 1080, h: 1350, backdrop: gradient('#efe6da', '#dccbb5', 90), make: () => [
    oval(190, 150, 700, 700, '#f7f0e6'),
    box(170, 1010, 740, 340, '#c9b091'), oval(170, 930, 740, 160, '#e2cfb4'),
    product(270, 300, 540, 720),
  ] },
  { id: 'price', name: 'Product with price', w: 1080, h: 1350, backdrop: color('#e6f4f1'), make: () => [
    product(140, 90, 800, 780),
    box(0, 960, 1080, 390, '#0d9488'),
    text(80, 1005, 620, 72, t('Product name'), { bold: true, color: '#ffffff', lh: 1.1 }),
    text(80, 1230, 620, 34, t('Free delivery'), { color: '#ccfbf1' }),
    oval(740, 850, 270, 270, '#ffd43b'),
    text(740, 930, 270, 88, '29 €', { font: 'bebas', align: 'center', lh: 1.2 }),
  ] },
  { id: 'details', name: 'Product with details', w: 1080, h: 1350, backdrop: color('#ffffff'), make: () => [
    box(0, 0, 1080, 900, '#eef2f6'),
    product(140, 80, 800, 740),
    photo(60, 960, 300, 300, { shape: 'ellipse' }), photo(390, 960, 300, 300, { shape: 'ellipse' }), photo(720, 960, 300, 300, { shape: 'ellipse' }),
  ] },
];

// ─── Passport photos ──────────────────────────────────────────────────────────
// Sizes in millimetres. min–max is the height of the head from chin to crown, top the
// usual distance from the upper edge to the crown.

export const PASSPORTS = [
  { id: 'eu', name: 'Most of Europe, Japan (35 × 45 mm)', w: 35, h: 45, min: 32, max: 36, top: 4 },
  { id: 'uk', name: 'United Kingdom (35 × 45 mm)', w: 35, h: 45, min: 29, max: 34, top: 5 },
  { id: 'us', name: 'United States (2 × 2 inches)', w: 50.8, h: 50.8, min: 25, max: 35, top: 7 },
  { id: 'cn', name: 'China (33 × 48 mm)', w: 33, h: 48, min: 28, max: 33, top: 4 },
  { id: 'hk', name: 'Hong Kong (40 × 50 mm)', w: 40, h: 50, min: 32, max: 36, top: 5 },
  { id: 'es-dni', name: 'Spain, identity card (26 × 32 mm)', w: 26, h: 32, min: 21, max: 25, top: 3 },
  { id: 'custom', name: 'Own size', w: 35, h: 45, min: 0, max: 0, top: 0 },
];
const PASSPORT_DPI = 600;

export function passportTemplate(p) {
  const px = mm => Math.round(mm / 25.4 * PASSPORT_DPI);
  return {
    id: 'passport', kind: 'passport', name: 'Passport photo', w: px(p.w), h: px(p.h), dpi: PASSPORT_DPI, backdrop: color('#ffffff'),
    guide: { min: p.min / p.h, max: p.max / p.h, top: p.top / p.h, w: p.w, h: p.h },
    make: () => [photo(0, 0, px(p.w), px(p.h))],
  };
}

// ─── Lists for the gallery ────────────────────────────────────────────────────

export const GROUPS = [
  { id: 'social', name: 'Social posts', items: SOCIAL },
  { id: 'collage', name: 'Collages', items: COLLAGES },
  { id: 'product', name: 'Product pictures', items: PRODUCTS },
];
for (const g of GROUPS) for (const it of g.items) it.kind = g.id;

export const findTemplate = id => GROUPS.flatMap(g => g.items).find(x => x.id === id) || null;

/** A collage layout at a chosen size ("1080x1350" or "1795x1205@300" with a print resolution). */
export function sized(tpl, size) {
  if (tpl.kind !== 'collage') return tpl;
  const [dims, dpi] = size.split('@');
  const [w, h] = dims.split('x').map(Number);
  return { ...tpl, w, h, dpi: +dpi || 0 };
}

// ─── Building a document ──────────────────────────────────────────────────────

/** The template's objects in document fractions. */
function build(tpl) {
  const { w: W, h: H } = tpl, u = Math.min(W, H);
  const list = tpl.cells ? tpl.cells.map(cell => photo(0, 0, W, H, { cell })) : tpl.free ? tpl.free(W, H) : tpl.make();
  return list.map(o => ({
    ...o, id: uid(), x: o.x / W, y: o.y / H, w: o.w / W, ...('h' in o ? { h: o.h / H } : {}),
    ...(o.type === 'text' ? { size: o.size / u, h: 0 } : {}),
  }));
}

/** Put the collage frames where the current spacing and corner settings want them. */
export function layoutCollage(doc) {
  if (!doc.collage) return;
  const { W, H } = doc.oriented, g = doc.collage.gap * doc.unit;
  const iw = W - g, ih = H - g;            // half a gap stays free at every outer edge …
  for (const o of doc.objects) {
    if (!o.cell) continue;
    const [x, y, w, h] = o.cell;           // … and around every cell, so all gaps are equal
    o.x = (g + x * iw) / W; o.y = (g + y * ih) / H;
    o.w = (w * iw - g) / W; o.h = (h * ih - g) / H;
    o.radius = doc.collage.radius;
  }
}

function fill(doc, tpl) {
  doc.template = { id: tpl.id, kind: tpl.kind };
  doc.dpi = tpl.dpi || 0;
  doc.guide = tpl.guide || null;
  doc.backdrop = structuredClone(tpl.backdrop || color('#ffffff'));
  doc.collage = tpl.cells ? { gap: 0.02, radius: 0 } : null;
  doc.objects = build(tpl);
  layoutCollage(doc);
  for (const o of doc.objects) if (o.type === 'text') o.h = bounds(o, doc).h;
}

export const templateFonts = () => loadFonts(['poppins', 'bebas', 'dmserif', 'pacifico']);

/** Open a template as a new, editable document. */
export async function createDesign(tpl) {
  await templateFonts();
  const doc = await PhotoDoc.blank(tpl.w, tpl.h, `${t(tpl.name)}.png`);
  fill(doc, tpl);
  doc.initial = doc.snapshot();
  return doc;
}

/** A light stand-in for gallery previews: same model, no real canvas behind it. */
export function previewDesign(tpl, pictures, first = 0) {
  const doc = new PhotoDoc('preview');
  const blank = document.createElement('canvas');
  blank.width = blank.height = 2;
  doc.bitmap = doc.preview = blank;
  doc.naturalWidth = tpl.w; doc.naturalHeight = tpl.h;
  fill(doc, tpl);
  let n = 0;
  for (const o of doc.objects) {
    if (o.type !== 'image') continue;
    o.asset = `p${n}`;
    const source = o.cut ? pictures.product : pictures.photos[(n + first) % pictures.photos.length];
    doc.assets.set(o.asset, { bitmap: source, w: source.width, h: source.height });
    n++;
  }
  return doc;
}

/** Empty frames of a design, in the order they should be filled. */
export const emptySlots = doc => doc.objects.filter(o => o.type === 'image' && !o.asset);

// ─── Sample pictures for the previews (drawn, so nothing has to be downloaded) ─

let samples = null;
export function samplePictures() {
  if (samples) return samples;
  const canvas = draw => {
    const c = document.createElement('canvas');
    c.width = c.height = 360;
    draw(c.getContext('2d'));
    return c;
  };
  const sky = (g, a, b) => { const l = g.createLinearGradient(0, 0, 0, 360); l.addColorStop(0, a); l.addColorStop(1, b); g.fillStyle = l; g.fillRect(0, 0, 360, 360); };
  const hills = (g, base, amp, freq, phase, fill) => {
    g.fillStyle = fill; g.beginPath(); g.moveTo(0, 360);
    for (let x = 0; x <= 360; x += 4) g.lineTo(x, base + Math.sin(x / freq + phase) * amp + Math.sin(x / freq * 2.3 + phase) * amp * 0.35);
    g.lineTo(360, 360); g.fill();
  };
  const disc = (g, x, y, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const photos = [
    canvas(g => { sky(g, '#f97316', '#fde68a'); disc(g, 235, 150, 42, '#fff7d6'); hills(g, 215, 26, 62, 0.4, '#c2566b'); hills(g, 258, 20, 48, 2, '#7c3a63'); hills(g, 305, 14, 70, 4, '#3b2350'); }),
    canvas(g => { sky(g, '#7dd3fc', '#e0f2fe'); disc(g, 85, 80, 30, '#fffbe6'); g.fillStyle = '#0ea5b7'; g.fillRect(0, 190, 360, 170); g.fillStyle = '#5fd0d6'; g.fillRect(0, 235, 360, 12); hills(g, 290, 14, 90, 1, '#f5deb3'); }),
    canvas(g => { sky(g, '#bfdbfe', '#f1f5f9'); g.fillStyle = '#64748b'; g.beginPath(); g.moveTo(20, 260); g.lineTo(140, 70); g.lineTo(260, 260); g.fill(); g.fillStyle = '#94a3b8'; g.beginPath(); g.moveTo(150, 260); g.lineTo(255, 110); g.lineTo(360, 260); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(108, 121); g.lineTo(140, 70); g.lineTo(172, 121); g.lineTo(150, 112); g.lineTo(138, 126); g.lineTo(124, 112); g.fill(); hills(g, 250, 14, 50, 1, '#2f7d5b'); hills(g, 300, 10, 60, 3, '#1e5a43'); }),
    canvas(g => { sky(g, '#fce7f3', '#fbcfe8'); for (const [x, y, r, c] of [[180, 160, 62, '#f472b6'], [95, 235, 44, '#fb7185'], [275, 240, 48, '#c084fc']]) { for (let a = 0; a < 6; a++) disc(g, x + Math.cos(a * 1.047) * r * 0.62, y + Math.sin(a * 1.047) * r * 0.62, r * 0.45, c); disc(g, x, y, r * 0.32, '#fde047'); } }),
    canvas(g => { sky(g, '#1e3a8a', '#6d28d9'); for (let i = 0; i < 9; i++) { const h = 90 + (i * 67) % 130; g.fillStyle = i % 2 ? '#1e1b4b' : '#2e2a6b'; g.fillRect(i * 40, 360 - h, 40, h); g.fillStyle = '#fde68a'; for (let y = 375 - h; y < 345; y += 24) if ((i * 7 + y) % 3) g.fillRect(i * 40 + 9, y, 7, 10), g.fillRect(i * 40 + 24, y, 7, 10); } }),
  ];
  const productPicture = canvas(g => {
    g.fillStyle = '#0f766e'; g.beginPath(); g.roundRect(112, 120, 136, 225, 26); g.fill();
    g.fillStyle = '#134e4a'; g.beginPath(); g.roundRect(146, 62, 68, 66, 8); g.fill();
    g.fillStyle = '#d6b36a'; g.beginPath(); g.roundRect(138, 20, 84, 52, 10); g.fill();
    g.fillStyle = '#f8f5ee'; g.fillRect(112, 190, 136, 92);
    g.fillStyle = '#0f766e'; g.fillRect(140, 212, 80, 8); g.fillRect(152, 230, 56, 6); g.fillRect(152, 244, 56, 6);
    g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(126, 136, 12, 195);
  });
  const trimmed = document.createElement('canvas');
  trimmed.width = 136; trimmed.height = 325;
  trimmed.getContext('2d').drawImage(productPicture, -112, -20);
  return (samples = { photos, product: trimmed });
}
