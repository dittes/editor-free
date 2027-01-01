// library.js
// Small pictures of templates, drawings and shapes, and the user's own templates (kept in this browser only).

import { shapePath, shapeRule } from './shapes.js';
import { pageCanvas, makeCanvas, drawObject } from './render.js';
import { buildTemplate } from './templates.js';
import { DesignDoc } from './doc.js';
import { artOf } from './art.js';
import { thumb } from './files.js';
import { emit } from './store.js';

export const shapeIcon = (id, s = 30) => `<svg width="${s}" height="${s}" viewBox="-1 -1 ${s + 2} ${s + 2}" aria-hidden="true"><path d="${shapePath(id, s, WIDE[id] ? s * WIDE[id] : s, {})}"${WIDE[id] ? ` transform="translate(0 ${s * (1 - WIDE[id]) / 2})"` : ''} fill="currentColor" fill-rule="${shapeRule(id)}"/></svg>`;
/** Height / width a new shape starts with, where that is not a square. */
export const WIDE = { half: 0.5, parallelogram: 0.6, trapezoid: 0.6, speech: 0.75, cloud: 0.62, arrow: 0.6, ribbon: 0.3, flag: 0.6, ticket: 0.5, label: 0.45, tag: 0.5, brush: 0.3, wave: 0.3 };

// One after the other, so that scrolling through many stays smooth
const memo = new Map();
let line = Promise.resolve();
const queue = fn => { const p = line.then(() => new Promise(r => setTimeout(r))).then(fn); line = p.catch(() => {}); return p; };
const url = c => new Promise(r => c.toBlob(b => r(URL.createObjectURL(b)), 'image/webp', 0.9));

export function templateThumb(id, size = 300) {
  const key = `t|${id}|${size}`;
  if (!memo.has(key)) memo.set(key, queue(async () => { const d = await buildTemplate(id, { first: true }), c = await small(d, size); return url(c); }));
  return memo.get(key);
}
async function small(data, size) {
  const d = data instanceof DesignDoc ? data : new DesignDoc('', data), { prepare } = await import('./export.js'), p = d.pages[0];
  await prepare(d, [p]);
  const c = pageCanvas(d, p, size / Math.max(d.w, d.h), { paper: '#ffffff' });
  if (d !== data) d.destroy();
  return c;
}
/** A drawing or a scene. */
export function artThumb(id, size = 128) {
  const key = `a|${id}|${size}`;
  if (!memo.has(key)) memo.set(key, queue(() => {
    const A = artOf(id), k = size / Math.max(A.w, A.h), c = makeCanvas(A.w * k, A.h * k), x = c.getContext('2d');
    x.scale(k, k);
    drawObject(x, { id, type: 'art', art: id, x: 0, y: 0, w: A.w, h: A.h, rot: 0, op: 1 }, null);
    return url(c);
  }));
  return memo.get(key);
}
/** Loads the picture of each element once it scrolls into view. */
export function lazy(root, make) {
  const see = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { see.unobserve(e.target); make(e.target).then(src => { if (src) e.target.src = src; }).catch(err => console.info('thumb', err)); } }, { root, rootMargin: '250px' });
  return img => { see.observe(img); return img; };
}

// ─── Own templates ────────────────────────────────────────────────────────────

async function tx(mode, fn) {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('designstudio-library', 1); r.onupgradeneeded = () => r.result.createObjectStore('templates', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  return new Promise((res, rej) => { const tr = db.transaction('templates', mode), out = fn(tr.objectStore('templates')); tr.oncomplete = () => { db.close(); res(out?.result); }; tr.onerror = tr.onabort = () => { db.close(); rej(tr.error); }; });
}
export const mine = {
  list: async () => { try { return (await tx('readonly', s => s.getAll())).sort((a, b) => b.date - a.date); } catch { return []; } },
  add: async m => { await tx('readwrite', s => s.put(m)); emit('mine'); },
  remove: async id => { await tx('readwrite', s => s.delete(id)); emit('mine'); },
};
export { thumb };
