// actions.js
// What the panels, the menus and the quick bar do with the design. Each action is one undo step.

import { state, emit } from './store.js';
import { pickFiles, toast, progress, confirmDialog } from './ui.js';
import { t } from './i18n.js';
import { text, line, image, shape, makeId, MM, scale } from './doc.js';
import { readPicture, isPicture } from './pictures.js';
import { artOf, SCENES } from './art.js';
import { WIDE, mine } from './library.js';
import { bounds } from './render.js';
import { fitBox } from './text.js';
import { loadFor, load } from './fonts.js';
import { mix, lum } from './paint.js';
import { fitPalette, mainColors, PALETTES } from './palettes.js';
import { readDesign } from './files.js';
import { pageActions } from './pages.js';
import * as tools from './tools.js';

const doc = () => state.active;
const QR = 'https://example.com';

export function makeActions(app) {
  const v = () => app.viewer;
  /** Puts objects on the page around the middle of what is visible (or at a point) and selects them. */
  function add(label, list, at = null) {
    const d = doc(), b = bounds(list), m = at || v().middle(), n = at ? 0 : d.objects.filter(o => Math.abs(o.x + o.w / 2 - m.x) < 2 && Math.abs(o.y + o.h / 2 - m.y) < 2).length * Math.min(d.w, d.h) * 0.03, dx = m.x - b.x - b.w / 2 + n, dy = m.y - b.y - b.h / 2 + n;
    for (const o of list) { o.x += dx; o.y += dy; }
    v().stopEdit();
    if (state.tool !== 'select') app.setTool('select');
    d.change(label, x => { x.objects.push(...list); });
    d.select(list.map(o => o.id));
    app.closeSheets();
    return list[0];
  }
  const side = k => Math.min(doc().w, doc().h) * k;
  const ink = () => { const d = doc(), p = d.palette, bg = typeof d.page.bg === 'string' ? d.page.bg : d.page.bg?.s?.[0]?.[1] || '#ffffff'; const c = [...p, '#1c1c21', '#ffffff'].sort((a, b) => Math.abs(lum(b) - lum(bg)) - Math.abs(lum(a) - lum(bg))); return c[0]; };
  const accent = () => { const d = doc(), bg = typeof d.page.bg === 'string' ? d.page.bg : '#ffffff'; return d.palette.find(c => Math.abs(lum(c) - lum(bg)) > 0.15 && lum(c) > 0.03) || '#4f46e5'; };
  /** The picture a file holds, kept in the design. */
  async function readAsset(file) {
    const p = progress('Opening…');
    try { const a = await readPicture(new Uint8Array(await file.arrayBuffer()), { name: file.name, mime: file.type }); return a; }
    catch (err) {
      console.info('picture', err);
      toast(/\.hei[cf]$/i.test(file.name) ? t('This browser cannot read iPhone HEIC photos. Convert it to JPG in Photo Studio first.') : t('"{name}" could not be opened. The file may be damaged or in a format this browser does not know.', { name: file.name }), { kind: 'error', timeout: 7000 });
      return null;
    } finally { p.done(); }
  }
  const choose = async () => (await pickFiles({ accept: 'image/*' }))[0];
  const intoFrame = (q, a) => { q.asset = a.id; delete q.art; delete q.cols; q.zoom = 1; q.ox = q.oy = 0; };
  const sized = (w, h, k) => { const s = Math.min(doc().w * k / w, doc().h * k / h); return { w: w * s, h: h * s }; };
  /** Every selected object as it was before, for actions on a group as one block. */
  const unitsOf = list => { const by = new Map(); for (const o of list) { const k = o.grp || o.id; (by.get(k) || by.set(k, []).get(k)).push(o); } return [...by.values()]; };

  const A = {
    ...pageActions(doc),
    useTemplate: id => app.newFrom(id),
    async useOwn(m) { try { const d = await readDesign(m.bytes, m.name); d.untouched = true; app.addDoc(d); app.closeSheets(); } catch (err) { toast(t('"{name}" could not be opened: {msg}', { name: m.name, msg: t(err.message) }), { kind: 'error' }); } },
    async removeOwn(m) { if (await confirmDialog('Delete template', t('Delete the template "{name}"? This cannot be undone.', { name: m.name }), { ok: 'Delete', danger: true })) await mine.remove(m.id); },
    resize: () => tools.resizeDialog(), tab: id => app.showTab(id), export: () => tools.exportTool(),

    // ─── Adding ───────────────────────────────────────────────────────────

    async addText({ text: s, font, wt, k = 0.05, swk, glow, at = null, ...o } = {}) {
      const d = doc(), f = font || d.pair?.[1] || 'Inter';
      if (o.wt === undefined) o.wt = wt || 400;
      await loadFor([{ font: f, wt: o.wt, it: o.it }]);
      if (doc() !== d) return null;
      const size = Math.max(6, Math.min(d.w, d.h * 1.4) * k), q = text({ text: s ?? t('Your text'), font: f, size, align: 'center', lh: 1.2, fill: ink(), ...o, w: d.w * (s?.length > 30 ? 0.7 : 0.8) });
      if (swk) q.sw = size * swk;
      if (glow) q.shadow = { x: 0, y: 0, b: size * 0.35, c: glow, o: 1 };
      fitBox(q);
      return add('Add text', [q], at);
    },
    async addPair(a, b) {
      const d = doc(), W = d.w * 0.8, hs = Math.min(d.w, d.h * 1.4) * 0.085, grp = makeId('g');
      await loadFor([{ font: a, wt: 700 }, { font: b, wt: 400 }]);
      const h = text({ text: t('Your heading'), font: a, wt: 700, size: hs, w: W, align: 'center', lh: 1.1, fill: ink(), grp }), p = text({ text: t('Write a line or two about it here.'), font: b, size: hs * 0.38, w: W, align: 'center', lh: 1.4, fill: ink(), grp });
      fitBox(h); fitBox(p); p.y = h.h + hs * 0.25;
      add('Add text', [h, p]);
    },
    addShape(id, at) { const s = side(0.3), h = s * (WIDE[id] || 1); return add('Add shape', [shape(id, { w: WIDE[id] ? s * 1.3 : s, h: WIDE[id] ? h * 1.3 : h, fill: accent() })], at); },
    addLine(o = {}) { const d = doc(), sw = Math.max(1, side(0.006)); return add('Add line', [line({ w: d.w * 0.45, h: Math.max(8, sw * 3), stroke: ink(), sw, ...o })]); },
    addQr(data = QR) { const s = side(0.3); return add('Add QR code', [{ id: makeId(), type: 'qr', data, x: 0, y: 0, w: s, h: s, rot: 0, op: 1, fill: '#000000', bg: '#ffffff' }]); },
    addCalendar() { const n = new Date(), s = side(0.6), q = new Date(n.getFullYear(), n.getMonth() + 1, 1); return add('Add calendar', [{ id: makeId(), type: 'calendar', year: q.getFullYear(), month: q.getMonth(), x: 0, y: 0, w: s, h: s * 0.9, rot: 0, op: 1, font: doc().pair?.[1] || 'Inter', wt: 400, sunday: false, head: true, grid: false, cols: [ink(), accent(), '#cfcfd6'] }]); },
    addSymbol(i, at) { const s = side(0.16); return add('Add symbol', [shape('path', { d: i.d, vb: [256, 256], w: s, h: s, fill: accent(), name: i.n.replace(/-/g, ' ') })], at); },
    addArt(id, at) { const a = artOf(id), z = sized(a.w, a.h, 0.4); return add('Add drawing', [{ id: makeId(), type: 'art', art: id, x: 0, y: 0, ...z, rot: 0, op: 1, cols: a.cols.slice() }], at); },

    // ─── Pictures ─────────────────────────────────────────────────────────

    async addPicture(file, at = null) {
      const d = doc();
      file ||= await choose();
      const a = file && d && await readAsset(file);
      if (!a || doc() !== d) return null;
      d.assets.set(a.id, a);
      const frame = (at && v().pick(at)) || (d.current?.type === 'image' && d.current.art ? d.current : null);
      if (frame?.type === 'image' && !frame.lock) { A.setPicture(frame.id, a); return d.get(frame.id); }
      return add('Add picture', [image({ asset: a.id, ...sized(a.w, a.h, 0.5) })], at);
    },
    setPicture(id, a) { const d = doc(); d.change('Replace picture', x => { intoFrame(x.get(id), a); }); d.select(id, { deep: true }); emit('pictures'); app.closeSheets(); },
    async replacePicture(id) { const d = doc(), f = await choose(), a = f && await readAsset(f); if (!a || doc() !== d || !d.get(id)) return; d.assets.set(a.id, a); A.setPicture(id, a); },
    useAsset(id, at = null) {
      const d = doc(), a = d.assets.get(id), o = at ? v().pick(at) : d.current;
      if (!a) return;
      if (o?.type === 'image' && !o.lock) A.setPicture(o.id, a); else add('Add picture', [image({ asset: id, ...sized(a.w, a.h, 0.5) })], at);
    },
    useScene(id, at = null) {
      const d = doc(), o = at ? v().pick(at) : d.current, s = artOf(id);
      if (o?.type === 'image' && !o.lock) { d.change('Replace picture', x => { const q = x.get(o.id); delete q.asset; delete q.adj; q.art = id; q.cols = s.cols.slice(); q.zoom = 1; q.ox = q.oy = 0; }); d.select(o.id, { deep: true }); app.closeSheets(); }
      else add('Add picture', [image({ art: id, cols: s.cols.slice(), ...sized(s.w, s.h, 0.5) })], at);
    },
    pictureSize: o => { const a = o.art ? artOf(o.art) : doc().assets.get(o.asset); return a ? { w: a.w, h: a.h } : { w: o.w, h: o.h }; },
    crop() { const o = doc().current; if (o?.type === 'image') v().startCrop(o); },
    fill() { doc().change('Fill the page', x => { for (const o of x.selected) { Object.assign(o, { x: 0, y: 0, w: x.w, h: x.h, rot: 0, shape: 'rect' }); delete o.r; } const s = new Set(x.selection); x.page.objects = [...x.objects.filter(o => s.has(o.id)), ...x.objects.filter(o => !s.has(o.id))]; }); },
    async ownFont() { const [f] = await pickFiles({ accept: '.ttf,.otf,.woff' }); if (!f) return; const n = await app.inspector.ownFont(f); if (!n) return; const d = doc(), s = d.selected.filter(o => o.type === 'text'); if (s.length) d.change('Font', x => { for (const o of x.selected) if (o.type === 'text') o.font = n; }); else A.addText({ text: n, font: n, k: 0.09 }); },

    // ─── Selected objects ─────────────────────────────────────────────────

    lock(yes) { doc().change(yes ? 'Lock' : 'Unlock', x => { for (const o of x.selected) if (yes) o.lock = true; else delete o.lock; }); },
    group() { const d = doc(); if (d.selection.length < 2) return; const g = makeId('g'); d.change('Group', x => { const list = x.selected, at = x.objects.indexOf(list.at(-1)); for (const o of list) o.grp = g; const rest = x.objects.filter((o, i) => !x.selection.includes(o.id) && i < at), after = x.objects.filter((o, i) => !x.selection.includes(o.id) && i > at); x.page.objects = [...rest, ...list, ...after]; }); },
    ungroup() { const d = doc(), ids = [...d.selection]; d.change('Ungroup', x => { for (const o of x.selected) delete o.grp; }); d.select(ids); },
    duplicate() {
      const d = doc();
      if (!d?.selection.length) return;
      const n = Math.min(d.w, d.h) * 0.03, g = {}, copies = d.selected.map(o => { const q = { ...structuredClone(o), id: makeId(), x: o.x + n, y: o.y + n }; delete q.lock; if (q.grp) q.grp = g[q.grp] ||= makeId('g'); return q; });
      d.change('Duplicate', x => { x.objects.push(...copies); });
      d.select(copies.map(o => o.id));
    },
    remove() { const d = doc(); if (!d?.selection.length) return; const s = new Set(d.selection); d.change('Delete', x => { x.page.objects = x.objects.filter(o => !s.has(o.id)); }); d.select([]); },
    align(how) {
      const d = doc(), groups = unitsOf(d.selected.filter(o => !o.lock));
      if (!groups.length) return;
      const box = groups.length > 1 ? bounds(d.selected) : { x: 0, y: 0, w: d.w, h: d.h };
      d.change('Align', () => {
        if (how === 'dh' || how === 'dv') {
          if (groups.length < 3) return;
          const p = how === 'dh' ? 'x' : 'y', s = how === 'dh' ? 'w' : 'h', list = groups.map(g => [g, bounds(g)]).sort((a, b) => a[1][p] - b[1][p]), gap = (box[s] - list.reduce((n, [, b]) => n + b[s], 0)) / (list.length - 1);
          let at = box[p];
          for (const [g, b] of list) { for (const o of g) o[p] += at - b[p]; at += b[s] + gap; }
          return;
        }
        for (const g of groups) {
          const b = bounds(g), dx = { l: box.x - b.x, ch: box.x + box.w / 2 - b.x - b.w / 2, r: box.x + box.w - b.x - b.w }[how] || 0, dy = { t: box.y - b.y, cv: box.y + box.h / 2 - b.y - b.h / 2, b: box.y + box.h - b.y - b.h }[how] || 0;
          for (const o of g) { o.x += dx; o.y += dy; }
        }
      });
    },
    order(dir) {
      const d = doc();
      if (!d.selection.length) return;
      d.change(dir > 0 ? 'Bring forward' : 'Send backward', x => {
        const s = new Set(x.selection), list = x.objects.filter(o => s.has(o.id)), rest = x.objects.filter(o => !s.has(o.id)), below = dir > 0 ? rest.filter(o => x.objects.indexOf(o) < x.objects.indexOf(list.at(-1))).length : rest.filter(o => x.objects.indexOf(o) < x.objects.indexOf(list[0])).length;
        const at = Math.abs(dir) > 1 ? (dir > 0 ? rest.length : 0) : Math.max(0, Math.min(rest.length, below + dir));
        x.page.objects = [...rest.slice(0, at), ...list, ...rest.slice(at)];
      });
    },
    layerTo(id, target, above) { doc().change('Order', x => { const L = x.objects, o = L.splice(L.findIndex(q => q.id === id), 1)[0]; L.splice(L.findIndex(q => q.id === target) + (above ? 1 : 0), 0, o); if (o.grp && !L.some(q => q !== o && q.grp === o.grp)) delete o.grp; }); },
    flip(k) { const d = doc(), b = bounds(d.selected), many = d.selected.length > 1; d.change('Mirror', x => { for (const o of x.selected) { if (o.type !== 'text' && o.type !== 'qr' && o.type !== 'calendar') { if (o[k]) delete o[k]; else o[k] = true; if (o.rot) o.rot = -o.rot; } if (many) { if (k === 'fx') o.x = 2 * b.x + b.w - o.x - o.w; else o.y = 2 * b.y + b.h - o.y - o.h; } } }); },
    move(dx, dy) { doc().change('Move', x => { for (const o of x.selected) if (!o.lock) { o.x += dx; o.y += dy; } }, { merge: true }); },

    // ─── The whole design ─────────────────────────────────────────────────

    palette(list) { const d = doc(), map = fitPalette(mainColors(d), list); d.change('Colour set', x => { x.recolor(map); x.palette = list.slice(); }); },
    shuffle() {
      const d = doc(), P = mainColors(d);
      let n = 0, mixd;
      // dark and light keep their part, the colours between take turns; after that another set is tried
      const mid = P.filter(c => lum(c) > 0.06 && lum(c) < 0.75);
      if (mid.length > 1 && !(A.turn++ % 2)) { mixd = Object.fromEntries(mid.map((c, i) => [c.toLowerCase(), mid[(i + 1) % mid.length]])); d.change('Mix the colours', x => x.recolor(mixd)); return; }
      do n = Math.floor(Math.random() * PALETTES.length); while (PALETTES[n][1].join() === d.palette.join());
      A.palette(PALETTES[n][1]);
    },
    turn: 0,
    async fontPair(a, b) {
      const d = doc(), T = d.pages.flatMap(p => p.objects).filter(o => o.font), big = Math.max(0, ...T.map(o => o.size || 0));
      await Promise.all([400, 700].flatMap(w => [load(a, w), load(b, w)]).map(p => p.catch(() => {})));
      if (doc() !== d) return;
      const [pa, pb] = d.pair || [], one = pa === pb, head = o => (d.pair && !one && T.some(q => q.font === pa) ? o.font === pa || (o.font !== pb && o.size > big * 0.45) : o.type === 'text' && o.size > big * 0.45);
      d.change('Fonts', x => { for (const p of x.pages) for (const o of p.objects) if (o.font) { const w = o.w, h = o.h, y = o.y; o.font = head(o) ? a : b; if (o.type === 'text') { fitBox(o); if (!o.curve && o.h > h * 1.15) { o.size *= Math.max(0.5, Math.sqrt(h * 1.1 / o.h)); o.w = w; fitBox(o); } o.y = y + (h - o.h) / 2; } } x.pair = [a, b]; });
    },
    add, readAsset, isPicture,
  };
  return A;
}
export { scale, mix, MM, SCENES };
