// tools.js
// Dialogs and the bar over the plate: export, cut, copies, simplify, drawings and pictures as models, printer.

import { state, prefs, emit, inch, unitName, toShown, fromShown, len, dims } from './store.js';
import { el, dialog, toast, field, selectEl, checkboxEl, segmented, slider } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { run } from './geo.js';
import { actions, slim, working } from './actions.js';
import { boxOf, sizeOfParts, makePart, uid, PARTS } from './doc.js';
import { I3, det } from './math.js';
import { PRINTERS, plateOf } from './printers.js';

let app = null;
export function initTools(a) { app = a; }
export const stem = name => name.replace(/\.(3mf|stl|obj|ply|glb|gltf|svg)$/i, '') || name;
export const safe = name => name.replace(/[\\/:*?"<>|\n]+/g, '-').trim() || '3d';

// ─── Writing files ────────────────────────────────────────────────────────────

/** The project as 3MF: readable by every slicer, with our own notes inside so that settings of ready-made models survive. */
export async function nativeBytes(doc) {
  const off = [doc.plate.w / 2, doc.plate.d / 2, 0], info = {}, gens = {};
  doc.parts.forEach((p, i) => { info[i + 2] = { group: p.group, hidden: p.hidden || undefined, locked: p.locked || undefined, gen: p.gen, slot: p.slot, made: p.made, m: det(p.m) < 0 ? p.m : undefined }; });
  for (const [k, g] of Object.entries(doc.gens)) gens[k] = { ...g, params: Object.fromEntries(Object.entries(g.params).map(([n, v]) => [n, v?.data ? { w: v.w, h: v.h, b64: b64(v.data) } : v])) };
  const scene = { app: '3dstudio', v: 1, plate: doc.plate, off, parts: info, gens };
  let thumb = null;
  try { thumb = new Uint8Array(await (await toBlob(app.viewer.doc === doc ? app.viewer.shot({ w: 256, h: 256, dir: 'iso' }) : null)).arrayBuffer()); } catch { /* without a picture */ }
  const r = await run('write', { format: '3mf', parts: slim(doc.parts).map(p => ({ ...p, p: p.p.map((v, i) => v + off[i]) })), options: { title: stem(doc.name), scene, thumb } });
  return r.data;
}
const b64 = a => { let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); };
/** Our own notes from a 3MF back into parts and settings. */
export function restore(doc, r) {
  const s = r.scene, seen = s?.app === '3dstudio' ? s : null, gens = {}, fresh = {};   // new ids: the same file may be added twice
  if (seen) for (const [k, g] of Object.entries(seen.gens || {})) if (g && typeof g === 'object' && Array.isArray(g.built)) gens[fresh[k] = uid('g')] = { id: String(g.id), built: g.built, params: Object.fromEntries(Object.entries(g.params || {}).map(([n, v]) => [n, v?.b64 ? { w: +v.w, h: +v.h, data: Uint8Array.from(atob(v.b64), c => c.charCodeAt(0)) } : v])) };
  const groups = new Map();
  const parts = r.parts.map((p, i) => {
    const x = seen?.parts?.[p.oid] || {}, key = seen ? x.group : p.group;
    if (key != null && !groups.has(key)) groups.set(key, uid('k'));
    return makePart({ name: p.name || stem(doc.name), color: p.color || PARTS[0], made: x.made, mesh: { ...p.mesh, info: p.info }, m: p.m || I3, p: p.p, group: key != null ? groups.get(key) : null, hidden: !!x.hidden, locked: !!x.locked, gen: gens[fresh[x.gen]] && app.knows(gens[fresh[x.gen]].id) ? fresh[x.gen] : null, slot: +x.slot || 0 });
  });
  if (seen) { const off = Array.isArray(seen.off) ? seen.off : [0, 0, 0]; for (const p of parts) p.p = p.p.map((v, i) => v - (+off[i] || 0)); doc.plate = plateOf(seen.plate); doc.gens = gens; }
  return { parts, own: !!seen };
}

export const toBlob = (c, type = 'image/png') => new Promise((res, rej) => (c ? c.toBlob(b => (b ? res(b) : rej(new Error('blob'))), type) : rej(new Error('canvas'))));

const FORMATS = {
  '3mf': ['3MF', 'Keeps colours, names and groups. The best choice for today\'s slicers.'],
  stl: ['STL', 'Understood by every slicer. Holds the shape only.'],
  obj: ['OBJ', 'For Blender and other 3D programs.'],
  ply: ['PLY', 'Shape with colours, for scan programs.'],
  glb: ['GLB', 'For websites, PowerPoint and augmented reality.'],
};
/** One finished file: { blob, name }, or null after an error. */
export async function buildExport(format, { which = 'all', each = false } = {}) {
  const d = state.active, list = (which === 'sel' ? d.selected : d.visible).filter(p => !p.hidden);
  if (!list.length) return null;
  const off = format === '3mf' ? [d.plate.w / 2, d.plate.d / 2, 0] : [0, 0, 0], base = safe(stem(d.name));
  // Bodies of one group belong together and go into one file.
  const sets = each ? d.units(list).map(u => ({ u, name: u[0].name || base })) : null;
  let r;
  if (each && sets.length > 1) {
    const files = {}, used = new Set();
    for (const s of sets) { let n = safe(s.name), i = 2; while (used.has(n.toLowerCase())) n = `${safe(s.name)} ${i++}`; used.add(n.toLowerCase()); files[n] = slim(s.u).map(p => ({ ...p, p: p.p.map((v, k) => v + off[k]) })); }
    r = await working('Exporting…', () => run('writeMany', { format, files, title: base }));
  } else r = await working('Exporting…', () => run('write', { format, parts: slim(list).map(p => ({ ...p, p: p.p.map((v, i) => v + off[i]) })), options: { title: base } }));
  return r && { blob: new Blob([r.data], { type: r.mime }), name: `${which === 'sel' && list.length ? safe(list[0].name || base) : base}.${r.ext}` };
}
export async function quickExport(format) { const r = await buildExport(format); if (r) await app.saveFile(r.blob, r.name, r.blob.type); }
export async function exportTool() {
  const d = state.active;
  if (!d?.visible.length) { toast(t('There is nothing on the plate yet.')); return; }
  let format = FORMATS[prefs('exportAs')] ? prefs('exportAs') : '3mf';
  const list = el('div.exp-kinds', { role: 'radiogroup', 'aria-label': t('File type') }, ...Object.entries(FORMATS).map(([k, [n, note]]) => el('button.exp-kind', { type: 'button', role: 'radio', dataset: { f: k }, 'aria-checked': String(k === format), onclick: () => { format = k; for (const b of list.children) b.setAttribute('aria-checked', String(b.dataset.f === k)); } }, el('strong', n), el('span', t(note)))));
  const units = d.units().length, sel = d.selected.some(p => !p.hidden) && d.selected.length < d.visible.length;
  const what = selectEl([['all', 'Everything in one file'], ...(units > 1 ? [['each', 'Every model in its own file (ZIP)']] : []), ...(sel ? [['sel', 'Only the selection']] : [])], 'all');
  const bad = d.visible.filter(p => !p.mesh.info.ok).length, fix = checkboxEl('Repair damaged models first', true);
  const ok = await dialog({ title: 'Export model', width: 480, body: el('div.stack', list, field('Contents', what), bad ? el('div.warn-box', el('span', { html: icon('repair', 16) }), fix) : null), buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (!ok) return;
  prefs('exportAs', format);
  if (bad && fix.input.checked) await actions.repair(d.visible.filter(p => !p.mesh.info.ok));
  const r = await buildExport(format, { which: what.value === 'sel' ? 'sel' : 'all', each: what.value === 'each' });
  if (r) await app.saveFile(r.blob, r.name, r.blob.type);
}
export async function pictureTool() {
  const d = state.active;
  if (!d?.visible.length) return;
  const size = selectEl([['1600x1200', '1600 × 1200'], ['3200x2400', '3200 × 2400'], ['1920x1080', '1920 × 1080'], ['2000x2000', '2000 × 2000']], '1600x1200'), clear = checkboxEl('See-through background', true), shadow = checkboxEl('Shadow', true), box = el('div.pic-prev');
  const make = (w, h) => app.viewer.shot({ w, h, background: clear.input.checked ? null : '#ffffff', shadow: shadow.input.checked });
  const show = () => { const [w, h] = size.value.split('x').map(Number), k = 400 / Math.max(w, h); box.replaceChildren(make(Math.round(w * k), Math.round(h * k))); };
  for (const c of [size, clear.input, shadow.input]) c.addEventListener('change', show);
  show();
  if (!(await dialog({ title: 'Save picture', width: 460, body: el('div.stack', box, field('Size', size), clear, shadow), buttons: [{ label: 'Cancel', value: null }, { label: 'Save', value: true, primary: true }] }))) return;
  const [w, h] = size.value.split('x').map(Number);
  await app.saveFile(await toBlob(make(w, h)), `${safe(stem(d.name))}.png`, 'image/png');
}

/** A page with the model from four sides and its sizes, for Save as PDF and Print. */
export function sheet() {
  const d = state.active, W = 1684, H = 1191, c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d'), b = boxOf(d.visible), s = b ? b.max.map((v, i) => v - b.min[i]) : [0, 0, 0];
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#111827'; g.font = '600 34px system-ui, sans-serif'; g.fillText(stem(d.name), 60, 78, W - 120);
  g.font = '20px system-ui, sans-serif'; g.fillStyle = '#4b5563'; g.fillText(`${dims(s)}   ·   ${d.units().length === 1 ? t('1 model') : t('{n} models', { n: d.units().length })}`, 60, 112);
  const bw = (W - 150) / 2, bh = (H - 220) / 2;
  [['iso', 'View', false], ['front', 'From the front', true, 0, 2], ['top', 'From above', true, 0, 1], ['right', 'From the right', true, 1, 2]].forEach(([dir, label, flat, u, v], i) => {
    const x = 60 + (i % 2) * (bw + 30), y = 145 + (i > 1 ? bh + 30 : 0);
    g.fillStyle = '#eef1f5'; g.fillRect(x, y, bw, bh); g.strokeStyle = '#d5dae2'; g.lineWidth = 2; g.strokeRect(x, y, bw, bh);
    g.drawImage(app.viewer.shot({ w: Math.round(bw * 1.5), h: Math.round(bh * 1.5), dir, flat, shadow: !flat, margin: flat ? 0.72 : 0.84 }), x, y, bw, bh);
    g.fillStyle = '#374151'; g.font = '600 18px system-ui, sans-serif'; g.fillText(t(label), x + 16, y + 30);
    if (flat) { g.font = '18px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(`↔ ${len(s[u])}`, x + bw / 2, y + bh - 14); g.textAlign = 'left'; g.save(); g.translate(x + 26, y + bh / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText(`↔ ${len(s[v])}`, 0, 0); g.restore(); }
  });
  return { name: stem(d.name), images: [{ canvas: c, width: 842, height: 595.5 }] };
}

// ─── Cut ──────────────────────────────────────────────────────────────────────

let bar = null;
export function closeBar() { bar?.remove(); bar = null; }
export function cutTool() {
  const d = state.active; closeBar();
  const range = axis => { const b = boxOf(d.targets().length ? d.targets() : d.visible); return b ? [b.min[axis], b.max[axis]] : [0, 1]; };
  let axis = 2, [lo, hi] = range(2), at = (lo + hi) / 2, keep = 'both';
  const sl = el('input.slider', { type: 'range', min: 0, max: 1000, value: 500, 'aria-label': t('Position of the cut') }), num = el('input.input.num', { type: 'number', step: inch() ? 0.01 : 0.5, 'aria-label': t('Position of the cut') });
  const pegs = checkboxEl('Pegs to join the halves', false), size = el('input.input.num', { type: 'number', min: 2, max: 20, step: 0.5, value: 5, 'aria-label': t('Thickness of the pegs') });
  const show = from => { if (from !== num) num.value = toShown(at - lo); if (from !== sl) sl.value = Math.round((at - lo) / (hi - lo || 1) * 1000); sl.style.setProperty('--p', `${sl.value / 10}%`); const n = [0, 0, 0]; n[axis] = 1; app.viewer.cutPlane({ normal: n, at }); };
  sl.addEventListener('input', () => { at = lo + (hi - lo) * sl.value / 1000; show(sl); });
  num.addEventListener('input', () => { const v = fromShown(+num.value); if (num.value !== '' && Number.isFinite(v)) { at = Math.min(hi, Math.max(lo, lo + v)); show(num); } });
  const pegBox = el('div.row', pegs, size, el('span.unit', 'mm'));
  const close = () => actions.setMode('move');
  bar = el('div.tool-bar', { role: 'group', 'aria-label': t('Cut') },
    el('div.tb-row', el('strong', t('Cut')), segmented([[2, 'Flat'], [0, 'Left / right'], [1, 'Front / back']], axis, v => { axis = v; [lo, hi] = range(axis); at = (lo + hi) / 2; show(); }), el('div.grow'), el('button.icon-btn.sm', { type: 'button', 'data-tip': 'Close', 'aria-label': t('Close'), html: icon('close', 15), onclick: close })),
    el('div.tb-row', sl, num, el('span.unit', unitName())),
    el('div.tb-row.wrap', selectEl([['both', 'Keep both halves'], ['over', 'Keep the far half'], ['under', 'Keep the near half']], keep, v => { keep = v; pegBox.hidden = v !== 'both'; }), pegBox, el('div.grow'),
      el('button.btn.primary', { type: 'button', id: 'cutGo', onclick: async () => { if (await actions.cutAt({ axis, at, keep, pegs: pegs.input.checked && keep === 'both', pegSize: Math.min(20, Math.max(2, +size.value || 5)) })) close(); } }, t('Cut'))));
  document.getElementById('viewerWrap').append(bar);
  show();
}

// ─── Small dialogs ────────────────────────────────────────────────────────────

const number = (v, o = {}) => el('input.input', { type: 'number', value: v, ...o });
export async function copiesTool() {
  const d = state.active, s = d?.targets();
  if (!s?.length) { actions.need(); return; }
  const size = sizeOfParts(s), nx = number(2, { min: 1, max: 50 }), ny = number(2, { min: 1, max: 50 }), gap = number(toShown(5), { min: 0, step: inch() ? 0.1 : 1 }), note = el('p.field-hint');
  const calc = () => { const g = fromShown(+gap.value || 0), w = nx.value * size[0] + (nx.value - 1) * g, h = ny.value * size[1] + (ny.value - 1) * g, ok = w <= d.plate.w && h <= d.plate.d; note.textContent = `${t('{n} pieces', { n: nx.value * ny.value })} · ${dims([w, h])}${ok ? '' : ` · ${t('larger than the plate')}`}`; note.classList.toggle('bad', !ok); };
  const full = el('button.btn', { type: 'button', onclick: () => { const g = fromShown(+gap.value || 0); nx.value = Math.max(1, Math.floor((d.plate.w - 4 + g) / (size[0] + g))); ny.value = Math.max(1, Math.floor((d.plate.d - 4 + g) / (size[1] + g))); calc(); } }, t('Fill the plate'));
  for (const i of [nx, ny, gap]) i.addEventListener('input', calc); calc();
  if (await dialog({ title: 'Several copies', width: 420, body: el('div.stack', el('div.row', field('Side by side', nx), field('Behind each other', ny), field(`${t('Gap')} (${unitName()})`, gap)), el('div.row', full, note)), buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] })) { const lim = v => Math.max(1, Math.min(50, Math.round(+v) || 1)); if (lim(nx.value) * lim(ny.value) > 1) actions.copies(lim(nx.value), lim(ny.value), Math.max(0, fromShown(+gap.value || 0))); }
}
export async function simplifyTool() {
  const d = state.active, s = d?.targets();
  if (!s?.length) { actions.need(); return; }
  const n = s.reduce((a, p) => a + p.mesh.idx.length / 3, 0), steps = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1];
  let i = 2;
  const sl = slider(0, steps.length - 1, 1, i, v => { i = v; }, v => `${steps[v]}`);
  sl.querySelector('input').setAttribute('aria-label', t('Largest change of the surface in mm'));
  if (await dialog({ title: 'Simplify', width: 420, body: el('div.stack', el('p.dlg-text', t('Fewer triangles make smaller files and faster slicing. At 0.02 mm no difference shows in a print.')), field('Largest change of the surface in mm', sl), el('p.field-hint', t('Now {n} triangles', { n: n.toLocaleString(LANG) }))), buttons: [{ label: 'Cancel', value: null }, { label: 'Simplify', value: true, primary: true }] })) {
    await actions.simplify(steps[i], s);
    const m = d.targets().reduce((a, p) => a + p.mesh.idx.length / 3, 0);
    toast(t('{a} triangles became {b}.', { a: n.toLocaleString(LANG), b: m.toLocaleString(LANG) }), { kind: 'success' });
  }
}
export async function printerTool() {
  const d = state.active, now = d?.plate || plateOf(prefs('printer'));
  const w = number(now.w, { min: 30, max: 2000 }), h = number(now.h, { min: 30, max: 2000 }), dd = number(now.d, { min: 30, max: 2000 }), own = el('div.row', field('Width (mm)', w), field('Depth (mm)', dd), field('Height (mm)', h));
  const sel = selectEl([...PRINTERS.map(p => [p[0], `${p[1]} (${p[2]} × ${p[3]} × ${p[4]})`]), ['own', 'My own size']], now.id, v => { own.hidden = v !== 'own'; if (v !== 'own') { const p = plateOf({ id: v }); w.value = p.w; dd.value = p.d; h.value = p.h; } });
  own.hidden = now.id !== 'own';
  if (await dialog({ title: 'Printer', width: 460, body: el('div.stack', field('Printer', sel), own), buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: true, primary: true }] })) {
    const lim = v => Math.min(2000, Math.max(30, +v || 200)), p = sel.value === 'own' ? { id: 'own', w: lim(w.value), d: lim(dd.value), h: lim(h.value) } : { id: sel.value };
    if (d) actions.setPlate(p); else prefs('printer', plateOf(p));
    emit('fit');
  }
}

// ─── Drawings and pictures ────────────────────────────────────────────────────

export async function svgTool(text, name) {
  const { readSVG, sized } = await import('./svg.js');
  let art = null;
  try { art = readSVG(text); } catch (err) { console.warn(err); }
  if (!art) { toast(t('"{name}" has no shapes that can be printed.', { name }), { kind: 'warn', timeout: 6000 }); return null; }
  const colors = new Set(art.shapes.map(s => s.color)), big = Math.max(art.w, art.h);
  const w = number(toShown(60), { min: 1, step: inch() ? 0.1 : 1 }), h = number(toShown(3), { min: 0.1, step: inch() ? 0.01 : 0.5 }), step = number(toShown(0.6), { min: 0, step: inch() ? 0.01 : 0.2 }), base = checkboxEl('Plate underneath', false), up = checkboxEl('Every colour a little higher', false), view = el('div.pic-prev.svg');
  view.append(Object.assign(new Image(), { src: URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' })), alt: '' }));
  const ok = await dialog({ title: 'Drawing to 3D model', width: 440, body: el('div.stack', view, el('div.row', field(`${t('Longest side')} (${unitName()})`, w), field(`${t('Thickness')} (${unitName()})`, h)), colors.size > 1 ? el('div.row', up, el('div.grow'), step) : null, base, el('p.field-hint', t(colors.size > 1 ? 'Each colour becomes its own part, so that a multicolour printer can use it.' : 'The filled areas are raised to this thickness.'))), buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] });
  URL.revokeObjectURL(view.firstChild.src);
  if (!ok) return null;
  const mm = (i, d) => { const v = fromShown(+i.value); return v > 0 ? v : d; };
  const r = await working('Building the model…', () => run('svg', { shapes: sized(art.shapes, mm(w, 60) / big), height: mm(h, 3), step: up.input.checked ? mm(step, 0.6) : 0, base: base.input.checked ? 2 : 0, round: 3 }));
  if (!r) return null;
  if (!state.active) emit('new', stem(name));
  const g = uid('k'), parts = r.map((q, i) => makePart({ name: q.name ? t(q.name) : r.length > 1 ? `${stem(name)} ${i + 1}` : stem(name), color: q.color, group: r.length > 1 ? g : null, mesh: { ...q.mesh, info: q.info }, p: q.p }));
  actions.place(parts, 'Add drawing');
  return parts;
}

/** A photo as brightness values, as large as a relief needs. */
export async function grey(blob, max = 320) {
  const img = await createImageBitmap(blob), k = Math.min(1, max / Math.max(img.width, img.height)), w = Math.max(8, Math.round(img.width * k)), h = Math.max(8, Math.round(img.height * k)), c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h); img.close?.();
  const d = g.getImageData(0, 0, w, h).data, data = new Uint8Array(w * h);
  let lo = 255, hi = 0;
  for (let i = 0; i < data.length; i++) { const v = data[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (hi > lo + 8) for (let i = 0; i < data.length; i++) data[i] = (data[i] - lo) / (hi - lo) * 255;
  return { w, h, data };
}
export async function pictureModel(file) {
  try { return await actions.addModel('picture', { image: await grey(file) }); } catch { toast(t('"{name}" could not be opened as a picture.', { name: file.name }), { kind: 'error' }); return null; }
}
