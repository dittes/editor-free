// cover.js
// The cover designer's drawing code: a layout (spec) + the book details → a canvas.
// 1600 × 2560 px is the size the big book shops recommend.

import { fontUrl } from './lib.js';

export const COVER_W = 1600, COVER_H = 2560;

export const COVER_FONTS = [
  ['dmserif', 'DM Serif Display', 'DMSerifDisplay-Regular'], ['serif', 'Source Serif', 'SourceSerif4-Bold'], ['abril', 'Abril Fatface', 'AbrilFatface-Regular'],
  ['bebas', 'Bebas Neue', 'BebasNeue-Regular'], ['poppins', 'Poppins', 'Poppins-Bold'], ['plex', 'IBM Plex Sans', 'IBMPlexSans-Bold'], ['script', 'Great Vibes', 'GreatVibes-Regular'],
];
const SMALL = { dmserif: 'serifreg', serif: 'serifreg', abril: 'serifreg', bebas: 'poppinsreg', poppins: 'poppinsreg', plex: 'plexreg', script: 'serifreg' };
const EXTRA = [['serifreg', '', 'SourceSerif4-Regular'], ['poppinsreg', '', 'Poppins-Regular'], ['plexreg', '', 'IBMPlexSans-Regular']];

/** bg, ink and accent are the starting colours; every layout works with other colours too. */
export const COVER_TEMPLATES = [
  { id: 'classic', name: 'Classic frame', bg: '#f5efe2', ink: '#2b2320', accent: '#8b5e34', font: 'dmserif' },
  { id: 'photo', name: 'Full picture', bg: '#1e293b', ink: '#ffffff', accent: '#fbbf24', font: 'dmserif', photo: true },
  { id: 'split', name: 'Picture above', bg: '#fbf7f0', ink: '#1f2937', accent: '#b45309', font: 'abril', photo: true },
  { id: 'typographic', name: 'Big letters', bg: '#facc15', ink: '#18181b', accent: '#18181b', font: 'bebas' },
  { id: 'thriller', name: 'Night', bg: '#0b1020', ink: '#f8fafc', accent: '#ef4444', font: 'bebas' },
  { id: 'geometric', name: 'Shapes', bg: '#0f4c5c', ink: '#fff8e7', accent: '#e36414', font: 'poppins' },
  { id: 'minimal', name: 'Minimal', bg: '#ffffff', ink: '#111827', accent: '#9ca3af', font: 'plex' },
  { id: 'romance', name: 'Soft', bg: '#f6d5d8', ink: '#6b1f3a', accent: '#c2416c', font: 'script' },
];
export const coverTemplate = id => COVER_TEMPLATES.find(x => x.id === id) || COVER_TEMPLATES[0];

const loaded = new Map();
function loadFace(id) {
  const f = [...COVER_FONTS, ...EXTRA].find(x => x[0] === id);
  if (!loaded.has(id)) {
    const face = new FontFace(`EF Cover ${id}`, `url("${fontUrl(f[2])}")`);
    const p = face.load().then(x => { document.fonts.add(x); });
    p.catch(() => loaded.delete(id));
    loaded.set(id, p);
  }
  return loaded.get(id);
}
const fam = id => `"EF Cover ${id}", Georgia, serif`;

/** The words on the cover: the spec's own text, or the book details. */
export function coverText(spec, meta) {
  const author = meta.creators.filter(c => c.role === 'aut').map(c => c.name).filter(Boolean).join(' & ');
  return { title: spec.title ?? meta.title ?? '', subtitle: spec.subtitle ?? meta.subtitle ?? '', author: spec.author ?? author };
}

function wrap(ctx, text, max) {
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${w}` : w;
      if (line && ctx.measureText(next).width > max) { lines.push(line); line = w; } else line = next;
    }
    if (line) lines.push(line);
  }
  return lines;
}

/** Largest size at which the text fits the box; returns { size, lines, height }. */
function fit(ctx, text, font, w, h, max, min = 40, lead = 1.08) {
  for (let size = max; ; size -= Math.max(4, size * 0.04)) {
    ctx.font = `${size}px ${fam(font)}`;
    const lines = wrap(ctx, text, w);
    const ok = lines.length * size * lead <= h && lines.every(l => ctx.measureText(l).width <= w);
    if (ok || size <= min) return { size, lines, height: lines.length * size * lead, lead };
  }
}

/** Draw a fitted block; y is its top. Returns the bottom. */
function draw(ctx, f, font, x, y, color, align = 'center', spacing = 0) {
  ctx.font = `${f.size}px ${fam(font)}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  f.lines.forEach((l, i) => ctx.fillText(l, x, y + f.size * 0.86 + i * f.size * f.lead));
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  return y + f.height;
}

const rgba = (hex, a) => { const v = parseInt(hex.slice(1), 16); return `rgba(${v >> 16}, ${(v >> 8) & 255}, ${v & 255}, ${a})`; };
function rng(seedText) {
  let s = 7;
  for (const c of seedText) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function picture(ctx, img, x, y, w, h) {
  const s = Math.max(w / img.width, h / img.height), iw = img.width * s, ih = img.height * s;
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
  ctx.restore();
}
/** Stand-in scenery when no picture has been chosen yet: calm hills in the cover's colours. */
function scenery(ctx, x, y, w, h, bg, accent, seed) {
  const r = rng(seed);
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, bg); g.addColorStop(1, accent);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = rgba('#ffffff', 0.75);
  ctx.beginPath(); ctx.arc(x + w * (0.3 + r() * 0.4), y + h * 0.34, w * 0.13, 0, 7); ctx.fill();
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = rgba('#0b1020', 0.16 + i * 0.1);
    const base = y + h * (0.5 + i * 0.1), a = r() * 6, amp = h * (0.07 - i * 0.006);
    ctx.beginPath(); ctx.moveTo(x, y + h);
    for (let px = 0; px <= w; px += 20) ctx.lineTo(x + px, base + Math.sin(px / w * (3 + i) + a) * amp + Math.sin(px / w * (9 + i * 2) + a * 2) * amp * 0.3);
    ctx.lineTo(x + w, y + h); ctx.fill();
  }
  ctx.restore();
}

/** Draw the cover. photo: an ImageBitmap/Image or null. */
export async function drawCover(canvas, spec, meta, photo = null, fallback = { title: 'Title', author: 'Author' }) {
  const tpl = coverTemplate(spec.template);
  const font = COVER_FONTS.some(f => f[0] === spec.font) ? spec.font : tpl.font;
  const small = SMALL[font];
  await Promise.all([loadFace(font), loadFace(small)]);
  const bg = spec.bg || tpl.bg, ink = spec.ink || tpl.ink, accent = spec.accent || tpl.accent;
  const tx = coverText(spec, meta);
  const title = tx.title || fallback.title, author = tx.author || fallback.author, sub = tx.subtitle;
  if (canvas.width !== COVER_W) { canvas.width = COVER_W; canvas.height = COVER_H; }
  const ctx = canvas.getContext('2d');
  const W = COVER_W, H = COVER_H;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const scale = (spec.titleSize || 100) / 100;
  const T = (w, h, max, text = title) => fit(ctx, text, font, w, h, max * scale);
  const S = (text, w, h, max) => fit(ctx, text, small, w, h, max, 28, 1.25);

  switch (tpl.id) {
    case 'photo': {
      if (photo) picture(ctx, photo, 0, 0, W, H); else scenery(ctx, 0, 0, W, H, bg, accent, title);
      const f = T(W - 260, 900, 250), s = sub ? S(sub, W - 320, 260, 76) : null;
      const top = H - 420 - f.height - (s ? s.height + 40 : 0);
      const shade = ctx.createLinearGradient(0, Math.max(0, top - 700), 0, H);
      shade.addColorStop(0, rgba('#000000', 0)); shade.addColorStop(0.55, rgba('#000000', 0.55)); shade.addColorStop(1, rgba('#000000', 0.85));
      ctx.fillStyle = shade; ctx.fillRect(0, Math.max(0, top - 700), W, H);
      let y = draw(ctx, f, font, W / 2, top, ink);
      if (s) y = draw(ctx, s, small, W / 2, y + 40, ink);
      ctx.fillStyle = accent; ctx.fillRect(W / 2 - 90, y + 60, 180, 8);
      draw(ctx, S(author, W - 300, 160, 84), small, W / 2, H - 260, ink);
      break;
    }
    case 'split': {
      const ph = Math.round(H * 0.56);
      if (photo) picture(ctx, photo, 0, 0, W, ph); else scenery(ctx, 0, 0, W, ph, '#dbeafe', accent, title);
      ctx.fillStyle = accent; ctx.fillRect(0, ph, W, 18);
      const f = T(W - 260, 560, 220), s = sub ? S(sub, W - 320, 160, 66) : null;
      let y = ph + 110 + Math.max(0, (560 - f.height) / 2);
      y = draw(ctx, f, font, W / 2, y, ink);
      if (s) draw(ctx, s, small, W / 2, y + 36, ink);
      draw(ctx, S(author, W - 300, 130, 76), small, W / 2, H - 220, accent);
      break;
    }
    case 'typographic': {
      const words = title.toUpperCase().split(/\s+/).filter(Boolean);
      const lines = words.length > 6 ? wrapEven(words, 5) : words;
      let y = 220;
      const room = H - 220 - 620;
      const sizes = lines.map(l => { ctx.font = `100px ${fam(font)}`; return Math.min(620, (W - 240) / ctx.measureText(l).width * 100) * scale; });
      const total = sizes.reduce((a, b) => a + b * 0.92, 0), k = Math.min(1, room / total);
      lines.forEach((l, i) => { const size = sizes[i] * k; y = draw(ctx, { size, lines: [l], lead: 0.92, height: size * 0.92 }, font, 120, y, ink, 'left'); });
      ctx.fillStyle = accent; ctx.fillRect(120, H - 520, W - 240, 14);
      let b = H - 460;
      if (sub) b = draw(ctx, S(sub, W - 240, 190, 72), small, 120, b, ink, 'left') + 20;
      draw(ctx, S(author, W - 240, 120, 80), small, 120, Math.max(b, H - 230), ink, 'left');
      break;
    }
    case 'thriller': {
      const g = ctx.createRadialGradient(W / 2, H * 0.62, 60, W / 2, H * 0.62, H * 0.62);
      g.addColorStop(0, rgba(accent, 0.5)); g.addColorStop(0.5, rgba(accent, 0.12)); g.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const r = rng(title);
      ctx.fillStyle = rgba('#000000', 0.55);
      for (let x = -40; x < W; x += 60 + r() * 60) { const w = 14 + r() * 38, lean = (r() - 0.5) * 60; ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x + lean, H * (0.3 + r() * 0.12)); ctx.lineTo(x + lean + w * 0.5, H * 0.3); ctx.lineTo(x + w, H); ctx.fill(); }
      const f = T(W - 200, 1000, 420, title.toUpperCase());
      let y = draw(ctx, f, font, W / 2, 330, ink);
      ctx.fillStyle = accent; ctx.fillRect(W / 2 - 140, y + 30, 280, 12);
      if (sub) draw(ctx, S(sub, W - 340, 220, 68), small, W / 2, y + 90, ink);
      draw(ctx, S(author.toUpperCase(), W - 300, 150, 92), small, W / 2, H - 290, ink, 'center', 8);
      break;
    }
    case 'geometric': {
      const r = rng(title), cell = 320, tones = [accent, rgba(accent, 0.55), rgba(ink, 0.16), rgba(ink, 0.85), rgba('#000000', 0.22)];
      for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 5; gx++) {
        const x = gx * cell, y = gy * cell;
        ctx.fillStyle = tones[Math.floor(r() * tones.length)];
        const k = Math.floor(r() * 5);
        ctx.beginPath();
        if (k === 0) ctx.arc(x + cell / 2, y + cell / 2, cell / 2, 0, 7);
        else if (k === 1) { ctx.moveTo(x, y); ctx.arc(x, y, cell, 0, Math.PI / 2); }
        else if (k === 2) { ctx.moveTo(x + cell, y + cell); ctx.arc(x + cell, y + cell, cell, Math.PI, Math.PI * 1.5); }
        else if (k === 3) { ctx.moveTo(x, y); ctx.lineTo(x + cell, y); ctx.lineTo(x, y + cell); }
        else ctx.arc(x + cell / 2, y + cell, cell / 2, Math.PI, 0);
        ctx.fill();
      }
      const f = T(W - 240, 640, 210);
      let y = draw(ctx, f, font, 120, 1400, ink, 'left');
      if (sub) draw(ctx, S(sub, W - 300, 200, 68), small, 120, y + 40, ink, 'left');
      draw(ctx, S(author, W - 240, 130, 76), small, 120, H - 250, accent === bg ? ink : ink, 'left');
      break;
    }
    case 'minimal': {
      const f = T(W - 420, 900, 170);
      ctx.fillStyle = ink; ctx.fillRect(210, 330, 120, 14);
      let y = draw(ctx, f, font, 210, 420, ink, 'left');
      if (sub) draw(ctx, S(sub, W - 420, 260, 64), small, 210, y + 50, ink, 'left');
      ctx.fillStyle = accent; ctx.fillRect(210, H - 420, W - 420, 4);
      draw(ctx, S(author, W - 420, 130, 64), small, 210, H - 360, ink, 'left');
      break;
    }
    case 'romance': {
      const r = rng(title);
      for (let i = 0; i < 26; i++) {
        const x = r() * W, y = r() < 0.5 ? r() * 560 : H - r() * 620, s = 50 + r() * 130, a = r() * 6.3;
        ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = rgba(accent, 0.12 + r() * 0.25);
        for (let k = 0; k < 5; k++) { ctx.rotate(Math.PI * 2 / 5); ctx.beginPath(); ctx.ellipse(0, -s * 0.6, s * 0.34, s * 0.6, 0, 0, 7); ctx.fill(); }
        ctx.fillStyle = rgba('#ffffff', 0.6); ctx.beginPath(); ctx.arc(0, 0, s * 0.18, 0, 7); ctx.fill();
        ctx.restore();
      }
      const f = T(W - 240, 900, 330), s = sub ? S(sub, W - 360, 220, 68) : null;
      let y = 1180 - f.height / 2;
      y = draw(ctx, f, font, W / 2, y, ink);
      if (s) draw(ctx, s, small, W / 2, y + 60, ink);
      draw(ctx, S(author, W - 300, 140, 80), small, W / 2, H - 380, ink);
      break;
    }
    default: {
      ctx.strokeStyle = accent; ctx.lineWidth = 14; ctx.strokeRect(90, 90, W - 180, H - 180);
      ctx.lineWidth = 4; ctx.strokeRect(126, 126, W - 252, H - 252);
      const f = T(W - 440, 900, 230), s = sub ? S(sub, W - 520, 240, 70) : null;
      let y = 640;
      y = draw(ctx, f, font, W / 2, y, ink);
      ctx.fillStyle = accent;
      const cy = y + 130;
      ctx.save(); ctx.translate(W / 2, cy); ctx.rotate(Math.PI / 4); ctx.fillRect(-18, -18, 36, 36); ctx.restore();
      ctx.fillRect(W / 2 - 260, cy - 2, 200, 4); ctx.fillRect(W / 2 + 60, cy - 2, 200, 4);
      if (s) draw(ctx, s, small, W / 2, cy + 90, ink);
      draw(ctx, S(author, W - 440, 150, 84), small, W / 2, H - 440, ink);
    }
  }
  return canvas;
}

function wrapEven(words, n) {
  const total = words.join(' ').length, out = [];
  let line = '';
  for (const w of words) { if (line && (line.length + w.length / 2) > total / n && out.length < n - 1) { out.push(line); line = w; } else line = line ? `${line} ${w}` : w; }
  if (line) out.push(line);
  return out;
}

// ─── Rendering for a book (remembered until something on it changes) ─────────

let cache = { key: '', photo: null, blob: null, promise: null };
export async function coverPhoto(photo) {
  if (!photo) return null;
  try { return await createImageBitmap(new Blob([photo.data], { type: photo.mime })); } catch {
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([photo.data], { type: photo.mime }));
    try { await img.decode(); return img; } catch { return null; }
  }
}
export function coverJpeg(book, fallback) {
  const { spec, photo } = book.cover;
  if (!spec) return Promise.resolve(null);
  const key = JSON.stringify([spec, coverText(spec, book.meta), fallback]);
  if (cache.key === key && cache.photo === photo) return cache.promise;
  const promise = (async () => {
    const canvas = await drawCover(document.createElement('canvas'), spec, book.meta, await coverPhoto(photo), fallback);
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.88));
    return new Uint8Array(await blob.arrayBuffer());
  })();
  cache = { key, photo, promise };
  promise.catch(() => { cache = { key: '' }; });
  return promise;
}
