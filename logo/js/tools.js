// tools.js
// Dialogs for whole-document tasks: export, favicon pack, colour variants,
// brand kit, new document, template gallery, Monogram Maker and Curved Text Emblem.

import { state, prefs } from './store.js';
import { el, pickFiles, dialog, segmented, slider, checkboxEl, colorRow, field, selectEl, formatBytes, toast, progress, canWebp } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { sceneSVG } from './render.js';
import { TEMPLATES, buildTemplate, buildMonogram, buildEmblem, MONO_FRAMES, EMBLEM_RINGS, EMBLEM_CENTERS, initials } from './templates.js';
import { LOGO_PALETTE } from './inspector.js';
import * as mock from './mockup.js';
import { IDEAS, ideaMap, recolor } from './recolor.js';
import { readPicture, tracePicture, shapesToObjects } from './vectorize.js';
import { select } from './store.js';
import { uid } from './doc.js';
import { FAMILIES, familyFonts, cssFamily, ensureFont } from './text.js';

let app;
export function initTools(a) { app = a; }

const svgUrl = svg => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const stem = name => String(name || 'logo').replace(/(\.logo)?\.(svg|json)$/i, '');
export { stem };

async function busy(label, fn) {
  const p = progress(label);
  try { return await fn(f => p.set(f)); } finally { p.done(); }
}

function debounce(fn, ms = 200) { let tm = 0; return (...a) => { clearTimeout(tm); tm = setTimeout(() => fn(...a), ms); }; }

// ─── Export (PNG / JPG / WebP / SVG) ──────────────────────────────────────────

export async function exportTool(preset = {}) {
  const doc = state.active;
  if (!doc) return;
  await ops.prepare(doc);
  const saved = prefs('export') || {};
  const o = { format: preset.format || saved.format || 'png', size: saved.size || 1024, custom: saved.custom || 1600, padding: saved.padding ?? 0, transparent: saved.transparent ?? true, variant: 'color', outline: saved.outline ?? true };
  if (o.format === 'webp' && !canWebp()) o.format = 'png';
  if (preset.size) o.size = preset.size;
  const hasBg = doc.artboard.bgType && doc.artboard.bgType !== 'transparent';
  const img = el('img.exp-img', { alt: '' });
  const preview = el('div.exp-preview.checker', img);
  const info = el('div.exp-info');
  const sizeRow = el('div.row.wrap');
  const customIn = el('input.input.num', { type: 'number', min: 16, max: 8192, value: o.custom });
  customIn.addEventListener('input', () => { o.custom = Math.max(16, Math.min(8192, +customIn.value || 16)); update(); });
  const drawSizes = () => {
    sizeRow.replaceChildren(...[512, 1024, 2048].map(s => el('button.chip', { type: 'button', 'aria-pressed': String(o.size === s), onclick: () => { o.size = s; drawSizes(); update(); } }, `${s} px`)),
      el('button.chip', { type: 'button', 'aria-pressed': String(o.size === 'custom'), onclick: () => { o.size = 'custom'; drawSizes(); update(); customIn.focus(); } }, t('Custom')),
      ...(o.size === 'custom' ? [customIn] : []));
  };
  drawSizes();
  const transparentBox = checkboxEl(hasBg ? 'Leave out the background' : 'Transparent background', hasBg ? false : o.transparent, v => { o.transparent = v; update(); });
  if (hasBg) o.transparent = false;
  const outlineBox = checkboxEl('Convert text to outlines', o.outline, v => { o.outline = v; update(); });
  const rasterOpts = el('div.stack.tight',
    field('Size (longest side)', sizeRow),
    field('Padding', slider(0, 30, 1, Math.round(o.padding * 100), v => { o.padding = v / 100; update(); }, v => `${v} %`)),
    transparentBox);
  const svgOpts = el('div.stack.tight', outlineBox, el('p.field-hint', t('Outlined text looks the same everywhere. Keep live text only if the fonts are installed where the SVG is used.')));
  const body = el('div.exp-dlg',
    el('div.stack',
      field('Format', segmented([['png', 'PNG'], ['jpeg', 'JPG'], ...(canWebp() ? [['webp', 'WebP']] : []), ['svg', 'SVG']], o.format, v => { o.format = v; update(); })),
      rasterOpts, svgOpts,
      field('Colours', segmented([['color', 'Full colour'], ['black', 'Black'], ['white', 'White']], o.variant, v => { o.variant = v; update(); }))),
    el('div.stack', preview, info));
  let bytes = null, token = 0;
  const dims = () => {
    const long = o.size === 'custom' ? o.custom : o.size;
    return ops.fitSize(doc, long);
  };
  const variantColor = () => ({ black: '#000000', white: '#ffffff' })[o.variant] || null;
  const build = async () => {
    if (o.format === 'svg') {
      const copy = { artboard: doc.artboard, objects: doc.objects };
      const { svg } = sceneSVG(copy, { variant: variantColor(), liveText: !o.outline, title: stem(doc.name) });
      return new TextEncoder().encode(svg);
    }
    return ops.rasterize(doc, { ...dims(), padding: o.padding, background: !o.transparent, variant: variantColor(), format: o.format });
  };
  const update = debounce(async () => {
    const my = ++token;
    rasterOpts.style.display = o.format === 'svg' ? 'none' : '';
    svgOpts.style.display = o.format === 'svg' ? '' : 'none';
    transparentBox.input.disabled = o.format === 'jpeg';
    preview.classList.toggle('dark', o.variant === 'white');
    info.textContent = t('Preparing preview…');
    try {
      const b = await build();
      if (my !== token) return;
      bytes = b;
      const type = o.format === 'svg' ? 'image/svg+xml' : `image/${o.format}`;
      if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
      img.src = URL.createObjectURL(new Blob([b], { type }));
      const d = dims();
      info.replaceChildren(
        el('strong', o.format === 'svg' ? t('Vector · scales to any size') : `${d.width} × ${d.height} px`),
        el('span', `${o.format.toUpperCase().replace('JPEG', 'JPG')} · ${formatBytes(b.length)}`));
    } catch (err) { console.error(err); info.textContent = t('Something went wrong: {msg}', { msg: err.message }); }
  }, 150);
  update();
  const ok = await dialog({ title: 'Export logo', body, width: 680, className: 'export-dialog', buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (img.src.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(img.src), 1000);
  if (!ok) return;
  prefs('export', { format: o.format, size: o.size, custom: o.custom, padding: o.padding, transparent: o.transparent, outline: o.outline });
  if (!bytes) bytes = await build();
  const ext = { png: 'png', jpeg: 'jpg', webp: 'webp', svg: 'svg' }[o.format];
  const suffix = o.variant !== 'color' ? `-${o.variant}` : '';
  const sz = o.format === 'svg' ? '' : `-${dims().width}`;
  await app.saveFile(bytes, `${ops.slug(doc.name)}${suffix}${sz}.${ext}`, o.format === 'svg' ? 'image/svg+xml' : `image/${o.format}`);
}

// ─── Favicon & app icon pack ──────────────────────────────────────────────────

export async function faviconTool() {
  const doc = state.active;
  if (!doc) return;
  await ops.prepare(doc);
  const colors = ops.docColors(doc);
  const o = { padding: 0.08, background: 'transparent', appBg: doc.artboard.bgType === 'solid' ? doc.artboard.bgColors[0] : '#ffffff', name: stem(doc.name) };
  const tiles = el('div.fav-tiles');
  const nameIn = el('input.input', { value: o.name });
  nameIn.addEventListener('input', () => { o.name = nameIn.value; });
  const bgSeg = segmented([['transparent', 'Transparent'], ['solid', 'Solid colour']], 'transparent', v => { o.background = v === 'solid' ? (o.appBg || '#ffffff') : 'transparent'; update(); });
  const update = debounce(() => {
    const sq = Math.max(doc.artboard.width, doc.artboard.height);
    const mk = (size, label, opts) => {
      const { svg } = sceneSVG(doc, { width: sq, height: sq, padding: opts.padding, background: !!opts.bg, bgColor: opts.bg });
      return el('div.fav-tile', el('div.fav-img.checker', { style: { width: `${Math.min(size, 96)}px`, height: `${Math.min(size, 96)}px`, borderRadius: opts.round ? '22%' : '3px' } }, el('img', { src: svgUrl(svg), alt: '', width: Math.min(size, 96), height: Math.min(size, 96), style: { imageRendering: size < 48 ? 'pixelated' : 'auto' } })), el('span', label));
    };
    const fbg = o.background === 'transparent' ? null : o.background;
    tiles.replaceChildren(
      mk(16, '16 × 16', { padding: o.padding, bg: fbg }),
      mk(32, '32 × 32', { padding: o.padding, bg: fbg }),
      mk(180, t('Apple touch icon'), { padding: Math.max(o.padding, 0.1), bg: o.appBg, round: true }),
      mk(512, t('Android / PWA'), { padding: Math.max(o.padding, 0.1), bg: o.appBg, round: true }));
  }, 60);
  const body = el('div.stack',
    tiles,
    field('Padding', slider(0, 30, 1, Math.round(o.padding * 100), v => { o.padding = v / 100; update(); }, v => `${v} %`)),
    field('Favicon background', bgSeg),
    field('App icon background', colorRow(o.appBg, c => { o.appBg = c || '#ffffff'; if (o.background !== 'transparent') o.background = o.appBg; update(); }, { palette: [...new Set([...colors.slice(0, 4), '#ffffff', '#18181b', '#e11d48'])] })),
    field('App name (for the web manifest)', nameIn),
    el('p.dlg-hint', t('Contains favicon.ico (16, 32, 48 px), PNG icons in 16, 32, 180, 192 and 512 px, a maskable icon, icon.svg, site.webmanifest and the HTML to paste into your page.')));
  update();
  const ok = await dialog({ title: 'Favicon & app icon pack', body, width: 560, buttons: [{ label: 'Cancel', value: null }, { label: 'Download ZIP', value: true, primary: true }] });
  if (!ok) return;
  const files = await busy('Creating icons…', p => ops.faviconPack(doc, { ...o, onProgress: p }));
  const zip = await ops.zip(files);
  await app.saveFile(zip, `${ops.slug(doc.name)}-favicons.zip`, 'application/zip');
  toast(t('{n} files saved as {name}', { n: files.length, name: `${ops.slug(doc.name)}-favicons.zip` }), { kind: 'success' });
}

// ─── Colour variants ──────────────────────────────────────────────────────────

export async function variantsTool() {
  const doc = state.active;
  if (!doc) return;
  await ops.prepare(doc);
  const sizes = new Set([1024]);
  const hasBg = doc.artboard.bgType && doc.artboard.bgType !== 'transparent';
  let keepBg = false;
  const tiles = el('div.var-tiles');
  const draw = () => {
    tiles.replaceChildren(...ops.VARIANTS.map(v => {
      const { svg } = sceneSVG(doc, { variant: v.variant, background: v.id === 'color' && keepBg });
      return el(`div.var-tile.${v.id}`, el('div.var-img', el('img', { src: svgUrl(svg), alt: '' })), el('span', t(v.label)));
    }));
  };
  draw();
  const body = el('div.stack',
    el('p.dlg-text', t('One-colour versions for stamps, embroidery, dark backgrounds and print. Every colour, gradient and stroke becomes pure black or pure white.')),
    tiles,
    field('PNG sizes', el('div.row.wrap', ...[512, 1024, 2048].map(s => checkboxEl(`${s} px`, sizes.has(s), v => { if (v) sizes.add(s); else sizes.delete(s); })))),
    hasBg ? checkboxEl('Keep the background in the full-colour version', false, v => { keepBg = v; draw(); }) : null,
    el('p.dlg-hint', t('You get an SVG and the PNGs of each version, with transparent backgrounds.')));
  const ok = await dialog({ title: 'Brand colour variants', body, width: 620, buttons: [{ label: 'Cancel', value: null }, { label: 'Download ZIP', value: true, primary: true }] });
  if (!ok) return;
  const files = await busy('Creating variants…', p => ops.colorVariants(doc, { sizes: [...sizes].sort((a, b) => a - b), background: keepBg, onProgress: p }));
  const name = `${ops.slug(doc.name)}-variants.zip`;
  await app.saveFile(await ops.zip(files), name, 'application/zip');
  toast(t('{n} files saved as {name}', { n: files.length, name }), { kind: 'success' });
}

// ─── Brand kit ────────────────────────────────────────────────────────────────

export async function brandKitTool() {
  const doc = state.active;
  if (!doc) return;
  await ops.prepare(doc);
  const colors = ops.docColors(doc);
  const o = { name: stem(doc.name), appBg: '#ffffff' };
  const nameIn = el('input.input', { value: o.name });
  nameIn.addEventListener('input', () => { o.name = nameIn.value; });
  const tree = [
    ['logo/', t('SVG and PNG (512, 1024, 2048 px) in full colour, black and white')],
    ['favicon/', t('favicon.ico, app icons, site.webmanifest and HTML snippet')],
    ['social/', t('Profile picture (400 × 400) and cover image (1500 × 500)')],
    ['colors/', t('Your colours as CSS variables, JSON and a palette sheet')],
    ['source/', t('The editable logo, to open again in Logo Studio')],
  ];
  const body = el('div.stack',
    field('Brand name', nameIn),
    field('Background for icons and social images', colorRow(o.appBg, c => { o.appBg = c || '#ffffff'; }, { palette: [...new Set(['#ffffff', ...colors.slice(0, 5), '#18181b'])] })),
    el('div.kit-tree', ...tree.map(([f, d]) => el('div.kit-row', el('span', { html: icon('open', 15) }), el('strong', f), el('span', d)))),
    colors.length ? el('div.doc-colors', ...colors.slice(0, 12).map(c => el('span.sw.static', { style: { '--c': c }, title: c }))) : null);
  const ok = await dialog({ title: 'Brand kit', body, width: 560, buttons: [{ label: 'Cancel', value: null }, { label: 'Download ZIP', value: true, primary: true }] });
  if (!ok) return;
  const readme = [
    `${o.name} – ${t('Brand kit')}`, '',
    t('Made with Logo Studio. Everything was created on your own computer.'), '',
    `logo/     ${tree[0][1]}`, `favicon/  ${tree[1][1]}`, `social/   ${tree[2][1]}`, `colors/   ${tree[3][1]}`, `source/   ${tree[4][1]}`, '',
    `${t('Colours')}: ${colors.join(', ')}`, '',
  ].join('\n');
  const files = await busy('Creating brand kit…', p => ops.brandKit(doc, { name: o.name, appBg: o.appBg, readme, onProgress: p }));
  const name = `${ops.slug(o.name)}-brand-kit.zip`;
  await app.saveFile(await ops.zip(files), name, 'application/zip');
  toast(t('{n} files saved as {name}', { n: files.length, name }), { kind: 'success' });
}

// ─── Mockups ──────────────────────────────────────────────────────────────────

const mockMemory = new WeakMap();   // settings per open logo, for as long as it is open

export async function mockupTool() {
  const doc = state.active;
  if (!doc) return;
  if (!doc.objects.some(o => !o.hidden)) { toast(t('Draw or add something first, then see it on products.'), { kind: 'warn' }); return; }
  const hasBg = !!doc.artboard.bgType && doc.artboard.bgType !== 'transparent';
  const colors = ops.docColors(doc);
  const arts = { plain: await mock.logoArt(doc), withBackground: hasBg ? await mock.logoArt(doc, { background: true }) : null };
  if (!arts.plain) { toast(t('Draw or add something first, then see it on products.'), { kind: 'warn' }); return; }
  const mem = mockMemory.get(doc) || { id: mock.SCENES[0].id, sets: {} };
  mockMemory.set(doc, mem);
  const settingsOf = s => (mem.sets[s.id] ||= mock.defaults(s, colors, hasBg));
  let scene = mock.SCENES.find(s => s.id === mem.id), set = settingsOf(scene), area = 0, data = null, format = prefs('mockupFormat') || 'jpeg', open = true;

  const canvas = el('canvas.mock-canvas', { tabindex: 0, role: 'img', 'data-w': '' });
  const wait = el('div.mock-wait', t('Preparing preview…'));
  const stage = el('div.mock-stage', canvas, wait);
  const controls = el('div.stack.mock-controls');
  const thumbs = el('div.mock-thumbs', { role: 'group', 'aria-label': t('Mockups') }, ...mock.SCENES.map(s => el('button.mock-thumb', { type: 'button', dataset: { id: s.id }, 'aria-pressed': String(s === scene), onclick: () => choose(s) }, el('canvas', { width: 240, height: 180 }), el('span', t(s.name)))));

  // The preview is drawn at half size, at most once per frame
  let queued = false;
  const draw = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!data || !open) return;
      mock.toCanvas(mock.compose(data, set, arts), canvas);
      canvas.dataset.scene = scene.id;
      canvas.setAttribute('aria-label', `${t(scene.name)}: ${stem(doc.name)}`);
      refreshThumb(scene);
    });
  };
  const small = new Map();
  const drawThumb = async s => {
    if (!small.has(s.id)) small.set(s.id, mock.loadScene(s, 240));
    const d = await small.get(s.id);
    if (open) mock.toCanvas(mock.compose(d, settingsOf(s), arts), thumbs.querySelector(`[data-id="${s.id}"] canvas`)).dataset.ready = '1';
  };
  const refreshThumb = debounce(s => drawThumb(s).catch(() => {}), 250);

  const palette = [...new Set(['#ffffff', ...colors.filter(c => c !== '#ffffff').slice(0, 4), '#23262b', '#e7e1d6', '#c99f72', '#1e3a5f', '#2f5d50'])].slice(0, 9);
  const buildControls = () => {
    const def = scene.areas[area], a = set.areas[area];
    const tab = label => el('div.mock-h', t(label));
    controls.replaceChildren(...[
      tab('Logo'),
      scene.areas.length > 1 ? field('Print on', segmented(scene.areas.map((x, i) => [i, x.label]), area, v => { area = v; buildControls(); })) : null,
      field('Logo colour', segmented([['auto', 'Automatic'], ['color', 'Full colour'], ['black', 'Black'], ['white', 'White']], a.ink, v => { a.ink = v; draw(); })),
      field('Size', slider(20, 160, 1, Math.round(a.scale * 100), v => { a.scale = v / 100; draw(); }, v => `${v} %`)),
      el('div.row.wrap',
        ...(def.spots || [['Centre', def.x ?? 0.5, def.y ?? 0.5, null]]).map(([label, x, y, k]) => el('button.chip', { type: 'button', onclick: () => { a.x = x; a.y = y; if (k) a.scale = k; buildControls(); draw(); } }, t(label)))),
      el('p.field-hint', t('Drag the logo in the picture to move it.')),
      hasBg ? checkboxEl('With the logo\'s background', a.background, v => { a.background = v; draw(); }) : null,
      def.raise ? checkboxEl('Raised letters', set.raised, v => { set.raised = v; draw(); }) : null,
      tab('Colours'),
      ...scene.zones.map((z, i) => field(z.label, colorRow(set.zones[i], c => { set.zones[i] = c || '#ffffff'; draw(); }, { palette: palette.includes(set.zones[i]) ? palette : [set.zones[i], ...palette.slice(0, 8)] }))),
      el('button.link-btn', { type: 'button', onclick: () => { set = mem.sets[scene.id] = mock.defaults(scene, colors, hasBg); buildControls(); draw(); } }, t('Reset this mockup')),
      field('File format', segmented([['jpeg', 'JPG'], ['png', 'PNG']], format, v => { format = v; prefs('mockupFormat', v); })),
    ].filter(Boolean));
  };
  async function choose(s) {
    scene = s; mem.id = s.id; set = settingsOf(s); area = 0; data = null;
    thumbs.querySelectorAll('.mock-thumb').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === s.id)));
    buildControls();
    wait.textContent = t('Preparing preview…');
    stage.classList.add('loading');
    try {
      const d = await mock.loadScene(s, 1000);
      if (s !== scene) return;
      data = d;
      stage.classList.remove('loading');
      draw();
    } catch (err) {
      console.warn(err);
      if (s === scene) wait.textContent = t('This mockup could not be loaded. Check your connection and try again.');
    }
  }

  // Dragging the logo; arrow keys do the same
  const at = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const move = (k, x, y) => { const a = set.areas[k]; a.x = Math.max(0, Math.min(1, x)); a.y = Math.max(0, Math.min(1, y)); draw(); };
  let grab = null;
  canvas.addEventListener('pointerdown', e => {
    const h = data && e.button === 0 && mock.hit(data, ...at(e));
    if (!h) return;
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    if (h.area !== area) { area = h.area; buildControls(); }
    grab = { k: h.area, dx: set.areas[h.area].x - h.u, dy: set.areas[h.area].y - h.v };
    canvas.classList.add('grabbing');
  });
  canvas.addEventListener('pointermove', e => {
    if (!data) return;
    if (!grab) { canvas.style.cursor = mock.hit(data, ...at(e)) ? 'grab' : ''; return; }
    const p = mock.locate(data, grab.k, ...at(e));
    if (p) move(grab.k, p.u + grab.dx, p.v + grab.dy);
  });
  const drop = () => { grab = null; canvas.classList.remove('grabbing'); };
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);
  canvas.addEventListener('keydown', e => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!d) return;
    e.preventDefault();
    const a = set.areas[area], n = e.shiftKey ? 0.05 : 0.01;
    move(area, a.x + d[0] * n, a.y + d[1] * n);
  });

  const ext = () => (format === 'png' ? 'png' : 'jpg');
  const saveOne = async () => {
    const bytes = await busy('Creating image…', () => mock.renderFile(scene, set, arts, format));
    await app.saveFile(bytes, `${ops.slug(doc.name)}-${mock.fileName(scene)}.${ext()}`, `image/${format}`);
  };
  const saveAll = async () => {
    const files = await busy('Creating mockups…', async p => {
      const out = [];
      for (const s of mock.SCENES) {
        out.push({ name: `${ops.slug(doc.name)}-${mock.fileName(s)}.${ext()}`, bytes: await mock.renderFile(s, settingsOf(s), arts, format) });
        p(out.length / mock.SCENES.length);
      }
      return out;
    });
    const name = `${ops.slug(doc.name)}-mockups.zip`;
    if (await app.saveFile(await ops.zip(files), name, 'application/zip') !== false) toast(t('{n} files saved as {name}', { n: files.length, name }), { kind: 'success' });
  };
  let saving = false;
  const validate = async v => {                       // saving leaves the window open
    if (saving) return false;
    saving = true;
    try { await (v === 'all' ? saveAll() : saveOne()); } catch (err) { console.error(err); toast(t('Something went wrong: {msg}', { msg: err.message }), { kind: 'error' }); } finally { saving = false; }
    return false;
  };
  const p = dialog({ title: 'Mockups', width: 1080, className: 'mockup-dialog', validate,
    body: el('div.mock', el('div.mock-main', stage, thumbs), controls),
    buttons: [{ label: 'Close', value: null }, { label: 'All mockups as ZIP', value: 'all' }, { label: 'Save image', value: 'one', primary: true }] });
  choose(scene).then(async () => {
    for (const s of mock.SCENES) if (open) await drawThumb(s).catch(err => console.warn(err));
  });
  await p;
  open = false;
}

// ─── New document ─────────────────────────────────────────────────────────────

export async function newDocTool() {
  const presets = [
    [1000, 1000, 'Square logo', 'rect'], [1024, 1024, 'App icon', 'favicon'], [1200, 400, 'Horizontal logo', 'alignCV'],
    [800, 1000, 'Stacked logo', 'alignCH'], [1200, 630, 'Social card', 'image'], [1500, 500, 'Banner', 'fitWidth'],
  ];
  let pick = presets[0];
  const wIn = el('input.input.num', { type: 'number', min: 16, max: 8000, value: 1000 });
  const hIn = el('input.input.num', { type: 'number', min: 16, max: 8000, value: 1000 });
  const cards = el('div.size-cards', ...presets.map(p => {
    const b = el('button.size-card', { type: 'button', 'aria-pressed': String(p === pick) },
      el('div.size-shape', { style: { aspectRatio: `${p[0]} / ${p[1]}` } }), el('strong', t(p[2])), el('span', `${p[0]} × ${p[1]}`));
    b.addEventListener('click', () => { pick = p; wIn.value = p[0]; hIn.value = p[1]; cards.querySelectorAll('.size-card').forEach(c => c.setAttribute('aria-pressed', String(c === b))); });
    b.addEventListener('dblclick', () => b.closest('.dialog').querySelector('.btn.primary').click());
    return b;
  }));
  const body = el('div.stack', cards, el('div.row', field('Width', wIn), field('Height', hIn), el('span.unit', 'px')));
  const ok = await dialog({ title: 'New logo', body, width: 560, buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] });
  if (!ok) return;
  const W = Math.max(16, Math.min(8000, Math.round(+wIn.value || 1000))), H = Math.max(16, Math.min(8000, Math.round(+hIn.value || 1000)));
  app.newDoc({ artboard: { width: W, height: H }, objects: [] }, t('Untitled logo'));
}

// ─── Template gallery ─────────────────────────────────────────────────────────

export async function templateTool() {
  const brand = prefs('brand') || {};
  const nameIn = el('input.input', { value: brand.name || '', placeholder: t('Brand Name') });
  const tagIn = el('input.input', { value: brand.tagline || '', placeholder: t('Est. 2026') });
  let kind = 'all';
  const grid = el('div.tpl-grid.big');
  let chosen = null;
  let resolveDlg;
  const render = debounce(async () => {
    const b = { name: nameIn.value, tagline: tagIn.value };
    prefs('brand', b);
    const list = TEMPLATES.filter(x => kind === 'all' || x.kind === kind);
    grid.replaceChildren(...list.map(tpl => el('button.tpl-card', { dataset: { id: tpl.id }, onclick: () => { chosen = tpl; resolveDlg?.(); } }, el('div.tpl-thumb.checker'), el('div.tpl-name', t(tpl.name)), el('div.tpl-kind', t(tpl.kind)))));
    for (const tpl of list) {
      try {
        const data = await buildTemplate(tpl, b);
        const { svg } = sceneSVG(data, { prefix: `g-${tpl.id}-` });
        grid.querySelector(`[data-id="${tpl.id}"] .tpl-thumb`)?.replaceChildren(el('img', { src: svgUrl(svg), alt: '' }));
      } catch (err) { console.warn(err); }
    }
  }, 200);
  nameIn.addEventListener('input', render);
  tagIn.addEventListener('input', render);
  const kinds = [['all', 'All'], ['Wordmark', 'Wordmark'], ['Monogram', 'Monogram'], ['Emblem', 'Emblem'], ['Stacked', 'Stacked'], ['Horizontal', 'Horizontal']];
  const body = el('div.stack',
    el('div.row', field('Brand name', nameIn), field('Tagline', tagIn)),
    segmented(kinds, kind, v => { kind = v; render(); }),
    grid);
  render();
  const p = dialog({ title: 'New from template', body, width: 760, buttons: [{ label: 'Cancel', value: null }] });
  const picked = new Promise(r => { resolveDlg = r; });
  await Promise.race([p, picked]);
  if (!chosen) return;
  document.querySelector('.backdrop.show .dlg-x')?.click();
  await app.applyTemplate(chosen, { name: nameIn.value, tagline: tagIn.value }, { newTab: true });
}

// ─── Picture to shapes ────────────────────────────────────────────────────────

export async function vectorizeTool(file) {
  if (!file) [file] = await pickFiles({ accept: 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif' });
  if (!file) return;
  let pic;
  try { pic = await readPicture(file); } catch { toast(t('"{name}" could not be opened. The file may be damaged.', { name: file.name }), { kind: 'error', timeout: 6000 }); return; }
  const doc = state.active;
  const o = { colors: 6, detail: 60, removeBackground: true, ...(prefs('vectorize') || {}) };
  const url = URL.createObjectURL(file);
  const before = el('img', { src: url, alt: '' }), after = el('div.vec-out.checker'), info = el('p.dlg-hint');
  let res = null;
  const update = debounce(() => {
    res = tracePicture(pic, { ...o, detail: o.detail / 100 });
    const H = 1000 * res.height / res.width, objs = shapesToObjects(res, { x: 0, y: 0, w: 1000, h: H }, 1000, H);
    after.replaceChildren(el('img', { src: svgUrl(sceneSVG({ artboard: { width: 1000, height: H }, objects: objs }).svg), alt: '' }));
    after.dataset.shapes = res.shapes.length;
    info.textContent = res.shapes.length ? t('{n} colours, {p} points', { n: res.shapes.length, p: res.shapes.reduce((s, x) => s + x.contours.reduce((a, c) => a + c.n.length, 0), 0) }) : t('No shapes found. Try more colours, or keep the background.');
  }, 60);
  const body = el('div.vec-dlg',
    el('div.vec-pair', el('figure', el('div.vec-out.checker', before), el('figcaption', t('Picture'))), el('figure', after, el('figcaption', t('Shapes')))),
    el('div.stack',
      field('Colours', slider(2, 16, 1, o.colors, v => { o.colors = v; update(); })),
      field('Detail', slider(0, 100, 5, o.detail, v => { o.detail = v; update(); }, v => `${v} %`)),
      checkboxEl('Remove the background', o.removeBackground, v => { o.removeBackground = v; update(); }),
      info,
      el('p.dlg-hint', t('Works best with logos, icons and drawings in a few flat colours. For a black and white sketch, choose 2 colours.'))));
  update();
  const ok = await dialog({ title: 'Picture to shapes', body, width: 860, className: 'vectorize-dialog', buttons: [{ label: 'Cancel', value: null }, { label: doc ? 'Add to the logo' : 'Create logo', value: true, primary: true }], validate: () => !!res?.shapes.length });
  URL.revokeObjectURL(url);
  if (!ok) return;
  prefs('vectorize', o);
  const name = stem(file.name).replace(/\.[^.]+$/, '');
  if (!doc || state.active !== doc) {
    const k = 1000 / Math.max(res.width, res.height), W = Math.max(16, Math.round(res.width * k)), H = Math.max(16, Math.round(res.height * k));
    app.newDoc({ artboard: { width: W, height: H, bgType: 'transparent' }, objects: shapesToObjects(res, { x: 0, y: 0, w: W, h: H }, W, H) }, name);
    return;
  }
  const { width: W, height: H } = doc.artboard, k = doc.objects.length ? 0.6 : 0.9;
  const objs = shapesToObjects(res, { x: W * (1 - k) / 2, y: H * (1 - k) / 2, w: W * k, h: H * k }, W, H);
  const obj = objs.length > 1 ? { id: uid(), type: 'group', name, children: objs } : { ...objs[0], name };
  doc.change('Picture to shapes', () => doc.objects.push(obj));
  select(obj.id);
}

// ─── Recolour the whole logo ──────────────────────────────────────────────────

export async function recolorTool() {
  const doc = state.active;
  await ops.prepare(doc);
  const colors = ops.docColors(doc);
  if (!colors.length) { toast(t('This logo has no colours to change yet.')); return; }
  const o = { keepNeutral: true, turn: 0, pick: -1 };
  const grid = el('div.idea-grid');
  const make = p => {
    const c = { artboard: structuredClone(doc.artboard), objects: structuredClone(doc.objects) };
    recolor(c, ideaMap(colors, p, o));
    return c;
  };
  const draw = () => grid.replaceChildren(...IDEAS.map((p, i) => el('button.idea', { type: 'button', 'aria-pressed': String(o.pick === i), 'aria-label': p.join(' '), onclick: () => { o.pick = i; grid.querySelectorAll('.idea').forEach((b, j) => b.setAttribute('aria-pressed', String(i === j))); } },
    el('div.idea-pic.checker', el('img', { src: svgUrl(sceneSVG(make(p), { prefix: `i${i}-`, width: 320, height: 240, padding: 0.06 }).svg), alt: '' })),
    el('span.idea-row', ...p.map(c => el('i', { style: { background: c } }))))));
  draw();
  const ok = await dialog({
    title: 'Recolour logo', width: 760, className: 'recolor-dialog', validate: () => o.pick >= 0,
    body: el('div.stack', el('div.row.wrap',
      el('button.btn.sm', { type: 'button', onclick: () => { o.turn = (o.turn + 1) % 5; draw(); } }, el('span', { html: icon('redo', 15) }), t('Mix the colours differently')),
      checkboxEl('Keep black and white', o.keepNeutral, v => { o.keepNeutral = v; draw(); })), grid),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Use these colours', value: true, primary: true }],
  });
  if (ok) doc.change('Recolour logo', () => recolor(doc, ideaMap(colors, IDEAS[o.pick], o)));
}

// ─── Monogram Maker ───────────────────────────────────────────────────────────

export async function monogramTool() {
  const brand = prefs('brand') || {};
  const o = { initials: initials(brand.name || 'Logo Studio'), frame: 'circle', font: 'poppins-800', color: '#e11d48', fg: '#ffffff' };
  const prev = el('div.maker-preview.checker');
  const inp = el('input.input.initials', { value: o.initials, maxlength: 3, 'aria-label': t('Initials') });
  inp.addEventListener('input', () => { o.initials = inp.value.toUpperCase().slice(0, 3); update(); });
  const frames = el('div.frame-grid', ...MONO_FRAMES.map(([id, label]) => el('button.frame-btn', { type: 'button', 'aria-pressed': String(id === o.frame), 'data-tip': label, dataset: { id }, onclick: e => { o.frame = id; frames.querySelectorAll('.frame-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === id))); update(); void e; } }, el('span', { html: frameIcon(id) }), el('small', t(label)))));
  const fonts = ['poppins-800', 'archivo-900', 'abril-400', 'dmserif-400', 'bebas-400', 'krona-400', 'pacifico-400', 'greatvibes-400', 'alfaslab-400', 'righteous-400', 'spacemono-700', 'bungee-400'];
  fonts.forEach(f => ensureFont(f).catch(() => {}));
  const fontRow = el('div.font-chips', ...fonts.map(f => el('button.chip.font-chip', { type: 'button', 'aria-pressed': String(f === o.font), dataset: { f }, style: { fontFamily: `${cssFamily(f)}, var(--font)` }, onclick: () => { o.font = f; fontRow.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.f === f))); update(); } }, 'Ag')));
  let token = 0;
  const update = debounce(async () => {
    const my = ++token;
    const data = await buildMonogram(o);
    if (my !== token) return;
    prev.replaceChildren(el('img', { src: svgUrl(sceneSVG(data, { prefix: 'm-' }).svg), alt: '' }));
  }, 80);
  const body = el('div.maker',
    prev,
    el('div.stack',
      field('Initials', inp),
      field('Frame', frames),
      field('Font', fontRow),
      field('Frame colour', colorRow(o.color, c => { o.color = c || '#e11d48'; update(); }, { palette: LOGO_PALETTE })),
      field('Letter colour', colorRow(o.fg, c => { o.fg = c || '#ffffff'; update(); }, { palette: LOGO_PALETTE })),
      el('p.dlg-hint', t('Outline frames use the frame colour for the letters.'))));
  update();
  setTimeout(() => inp.select(), 50);
  const ok = await dialog({ title: 'Monogram Maker', body, width: 720, className: 'maker-dialog', buttons: [{ label: 'Cancel', value: null }, { label: 'Create monogram', value: true, primary: true }] });
  if (!ok) return;
  const data = await buildMonogram(o);
  app.newDoc(data, `${o.initials || 'Monogram'} ${t('monogram')}`);
}

function frameIcon(id) {
  const shapes = {
    circle: '<circle cx="12" cy="12" r="9" fill="currentColor"/>', ring: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/>',
    rounded: '<rect x="3" y="3" width="18" height="18" rx="5" fill="currentColor"/>', square: '<rect x="3" y="3" width="18" height="18" fill="currentColor"/>',
    hexagon: '<path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z" fill="none" stroke="currentColor" stroke-width="2"/>',
    diamond: '<path d="M12 2l10 10-10 10L2 12z" fill="currentColor"/>', shield: '<path d="M12 2l9 3v6.5c0 5-3.8 8.6-9 10.5-5.2-1.9-9-5.5-9-10.5V5z" fill="currentColor"/>',
    none: '<text x="12" y="16.5" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor" font-family="sans-serif">AB</text>',
  };
  return `<svg viewBox="0 0 24 24" width="28" height="28">${shapes[id]}</svg>`;
}

// ─── Curved Text Emblem ───────────────────────────────────────────────────────

export async function emblemTool() {
  const brand = prefs('brand') || {};
  const o = { top: brand.name || t('Brand Name'), bottom: brand.tagline || t('Est. 2026'), center: 'star', ring: 'double', color: '#18181b', accent: '#e11d48', fg: '#ffffff', font: 'poppins-700', initials: initials(brand.name || 'Logo Studio') };
  const prev = el('div.maker-preview.checker');
  const topIn = el('input.input', { value: o.top }), botIn = el('input.input', { value: o.bottom });
  topIn.addEventListener('input', () => { o.top = topIn.value; o.initials = initials(topIn.value); update(); });
  botIn.addEventListener('input', () => { o.bottom = botIn.value; update(); });
  let token = 0;
  const update = debounce(async () => {
    const my = ++token;
    const data = await buildEmblem(o);
    if (my !== token) return;
    prev.replaceChildren(el('img', { src: svgUrl(sceneSVG(data, { prefix: 'e-' }).svg), alt: '' }));
  }, 100);
  const fonts = [['poppins-700', 'Poppins'], ['bebas-400', 'Bebas Neue'], ['archivo-900', 'Archivo Black'], ['dmserif-400', 'DM Serif Display'], ['alfaslab-400', 'Alfa Slab One'], ['spacemono-700', 'Space Mono']];
  const body = el('div.maker',
    prev,
    el('div.stack',
      field('Text along the top', topIn),
      field('Text along the bottom', botIn),
      el('div.row', field('Centre', selectEl(EMBLEM_CENTERS, o.center, v => { o.center = v; update(); })), field('Ring', selectEl(EMBLEM_RINGS, o.ring, v => { o.ring = v; update(); }))),
      field('Font', selectEl(fonts, o.font, v => { o.font = v; update(); })),
      field('Main colour', colorRow(o.color, c => { o.color = c || '#18181b'; update(); }, { palette: LOGO_PALETTE })),
      field('Accent colour', colorRow(o.accent, c => { o.accent = c || '#e11d48'; update(); }, { palette: LOGO_PALETTE })),
      el('p.dlg-hint', t('Both texts stay editable: change the words, the radius or the side later in the properties.'))));
  update();
  const ok = await dialog({ title: 'Curved Text Emblem', body, width: 720, className: 'maker-dialog', buttons: [{ label: 'Cancel', value: null }, { label: 'Create emblem', value: true, primary: true }] });
  if (!ok) return;
  const data = await buildEmblem(o);
  app.newDoc(data, `${o.top || t('Emblem')}`);
}

export { FAMILIES, familyFonts };
