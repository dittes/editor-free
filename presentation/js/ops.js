// ops.js
// Reading and writing files: PowerPoint (.pptx) and OpenDocument (.odp) import,
// PowerPoint export with PptxGenJS, PDF export with pdf-lib (fonts embedded,
// text laid out with real metrics), PNG/SVG image sets, a standalone HTML
// slideshow, and plain JSON.

import { pptxgen, fflate, pdfLib, fontkit, fontBytes, FONT_FILES } from './lib.js';
import { ASPECTS, PT, newSlide, newText, newShape, newImage, newVideo, newTable, newChart, uid } from './doc.js';
import { resolveColor, contrastOn, fontStack, cloneTheme, themeById, tint, FONTS } from './themes.js';
import { chartSVG, slideHTML, arrowHeads, tableSpans, slideSVG, slidePNG, fontFaceCSS, PX } from './render.js';
import { svgToPng } from './charts.js';
import { addMedia, getMedia, mediaExt, probeVideo, blankPoster, videoRect, cropFromShares, VIDEO_MIME } from './media.js';
import { videoTiming } from './pptx-video.js';
import { readAnims } from './pptx-timing.js';
import { finishPptx } from './pptx-finish.js';
import { unitOf } from './pptx-chart.js';
import { rememberPackage, packagesOf } from './pptx-keep.js';
import { outlineOf } from './pptx-outline.js';
import { shapePath, formOf, presetOf, shapeOfPreset, DASHES } from './shapes.js';
import { footerObjects } from './footer.js';
import { slideSteps, createSteps } from './anim.js';
import { createPlayer, playerOptions, isPlayerKey, PLAYER_CSS } from './player.js';
import { t } from './i18n.js';

export const OPEN_ACCEPT = '.pptx,.ppsx,.potx,.odp,.json,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.oasis.opendocument.presentation';
export const extOf = name => (/\.([a-z0-9]+)$/i.exec(name || '')?.[1] || '').toLowerCase();
export const stem = name => String(name || 'Presentation').replace(/\.[a-z0-9]+$/i, '') || 'Presentation';

const EMU_IN = 914400;
const clone = v => JSON.parse(JSON.stringify(v));
const noHash = c => (c || '').replace('#', '').toUpperCase();

// ─── Reading ──────────────────────────────────────────────────────────────────

export async function readDeck(file) {
  const ext = extOf(file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext === 'json') {
    const d = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(d.slides)) throw new Error(t('This is not a presentation file.'));
    for (const [id, m] of Object.entries(d.media || {})) addMedia(new Blob([bytesOf(m.data)], { type: m.mime }), m.name, id);
    return { aspect: d.aspect || '16:9', theme: d.theme, footer: d.footer, slides: d.slides, format: 'json' };
  }
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error(t('This is not a presentation file.'));
  const { unzipSync } = await fflate();
  const zip = unzipSync(bytes);
  if (zip['content.xml'] || ext === 'odp') { const d = readOdp(zip); await finishVideos(d); return { ...d, format: 'odp' }; }
  if (zip['ppt/presentation.xml']) {
    const { kept, ...d } = readPptx(zip);
    await finishVideos(d);
    await cropPictures(d);
    rememberPackage(bytes, d, kept);
    return { ...d, format: 'pptx' };
  }
  throw new Error(t('This is not a presentation file.'));
}

/** Videos found in a file: read their size, length and picture, then work out crop and trim. */
async function finishVideos({ aspect, slides }) {
  const size = ASPECTS[aspect];
  for (const s of slides) for (const o of s.objects) {
    if (o.type !== 'video') continue;
    const { shares, tail, start } = o.src;
    delete o.src;
    try {
      const info = await probeVideo(o.media, { poster: !o.poster, at: start || null });
      Object.assign(o, { vw: info.vw, vh: info.vh, dur: info.dur, poster: o.poster || info.poster });
      o.start = Math.min(start, Math.max(0, info.dur - 0.1));
      o.end = tail > 0 && info.dur - tail > o.start ? Math.round((info.dur - tail) * 1000) / 1000 : null;
    } catch {
      // A format this browser cannot play stays in the deck and is saved back unchanged
      o.poster ||= blankPoster();
      const { w, h } = await imageSize(o.poster);
      Object.assign(o, { playable: false, vw: w || 16, vh: h || 9, start, tail });
    }
    Object.assign(o, cropFromShares(o, shares, o.w * size.w, o.h * size.h));
  }
}

/** Pictures PowerPoint shows only a part of: here they are cut to that part. The file keeps the whole one. */
async function cropPictures({ slides }) {
  for (const s of slides) for (const o of s.objects) {
    if (o.type !== 'image' || !o.cut) continue;
    const { l, t, r, b } = o.cut;
    delete o.cut;
    try {
      const img = await loadImage(o.src), W = img.naturalWidth, H = img.naturalHeight, c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(W * (1 - l - r))); c.height = Math.max(1, Math.round(H * (1 - t - b)));
      c.getContext('2d').drawImage(img, -l * W, -t * H);
      o.src = /^data:image\/jpe?g/.test(o.src) && Math.min(l, t, r, b) >= 0 ? c.toDataURL('image/jpeg', 0.92) : c.toDataURL('image/png');
    } catch { /* stays whole */ }
  }
}

const dec = new TextDecoder();
const xml = (zip, path) => (zip[path] ? new DOMParser().parseFromString(dec.decode(zip[path]), 'application/xml') : null);
/** Elements by local name, ignoring namespaces. */
const kids = (node, name) => (node ? [...node.children].filter(c => c.localName === name) : []);
const kid = (node, name) => kids(node, name)[0] || null;
const find = (node, name) => (node ? [...node.getElementsByTagNameNS('*', name)] : []);
const find1 = (node, name) => find(node, name)[0] || null;
const attr = (n, a) => n?.getAttribute(a) ?? null;

function relsOf(zip, path) {
  const dir = path.replace(/[^/]+$/, '');
  const relPath = `${dir}_rels/${path.slice(dir.length)}.rels`;
  const doc = xml(zip, relPath);
  const out = {};
  if (!doc) return out;
  for (const r of find(doc, 'Relationship')) {
    const target = attr(r, 'Target');
    out[attr(r, 'Id')] = { type: attr(r, 'Type'), target: attr(r, 'TargetMode') === 'External' ? target : resolvePath(dir, target) };
  }
  return out;
}

function resolvePath(dir, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (dir + target).split('/');
  const out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.') out.push(p); }
  return out.join('/');
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp' };
function dataUrl(bytes, ext) {
  const mime = MIME[ext];
  if (!mime || !bytes) return null;
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

// ─── PowerPoint ───────────────────────────────────────────────────────────────

function readPptx(zip) {
  const pres = xml(zip, 'ppt/presentation.xml');
  const sz = find1(pres, 'sldSz');
  const cx = +attr(sz, 'cx') || 12192000, cy = +attr(sz, 'cy') || 6858000;
  const aspect = cx / cy > 1.5 ? '16:9' : '4:3';
  const slideHpt = cy / 12700;
  const ptScale = 540 / slideHpt;
  const presRels = relsOf(zip, 'ppt/presentation.xml');

  // Theme colours and fonts
  const themeRel = Object.values(presRels).find(r => r.type.endsWith('/theme'));
  const themeDoc = themeRel ? xml(zip, themeRel.target) : null;
  const scheme = {};
  for (const c of find1(themeDoc, 'clrScheme')?.children || []) {
    const v = find1(c, 'srgbClr') ? attr(find1(c, 'srgbClr'), 'val') : find1(c, 'sysClr') ? attr(find1(c, 'sysClr'), 'lastClr') : null;
    if (v) scheme[c.localName] = `#${v.toLowerCase()}`;
  }
  const major = attr(find1(find1(themeDoc, 'majorFont'), 'latin'), 'typeface');
  const minor = attr(find1(find1(themeDoc, 'minorFont'), 'latin'), 'typeface');
  const mapFont = f => (!f ? null : FONTS.includes(f) ? f : /serif|georgia|times|garamond|cambria|book|palatino/i.test(f) && !/sans/i.test(f) ? 'Source Serif 4' : 'Inter');
  const theme = cloneTheme(themeById('ocean'));
  theme.id = 'imported'; theme.name = t('Imported');
  if (scheme.lt1) theme.colors.bg = scheme.lt1;
  if (scheme.dk1) theme.colors.text = scheme.dk1;
  if (scheme.lt2) theme.colors.surface = scheme.lt2;
  if (scheme.accent1) theme.colors.accent = scheme.accent1;
  if (scheme.accent2) theme.colors.accent2 = scheme.accent2;
  theme.colors.muted = tint(theme.colors.text, 0.4);
  theme.headingFont = mapFont(major) || 'Inter';
  theme.bodyFont = mapFont(minor) || 'Inter';

  const C = { cx, cy, ptScale, scheme, zip, mapFont, footer: { num: false, text: '', on: new Set() }, info: [] };
  const slides = [];
  for (const id of find(find1(pres, 'sldIdLst'), 'sldId')) {
    const rid = id.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || attr(id, 'r:id');
    const rel = presRels[rid];
    if (!rel) continue;
    try { slides.push(readPptxSlide(zip, rel.target, C)); } catch (err) { console.warn('slide', rel.target, err); }
  }
  if (!slides.length) slides.push(newSlide());
  // Slide numbers and footer lines this app wrote become the deck's setting again
  const f = C.footer;
  const footer = f.on.size ? { num: f.num, text: f.text, skipTitle: slides.length > 1 && !f.on.has(slides[0]) } : null;
  return { aspect, theme, footer, slides, kept: { cx, cy, scale: ptScale, info: C.info } };
}

function colorOf(node, C) {
  if (!node) return null;
  const s = find1(node, 'srgbClr') || null;
  let c = null, mods = null;
  if (s) { c = `#${attr(s, 'val').toLowerCase()}`; mods = s; }
  const sc = find1(node, 'schemeClr');
  if (!c && sc) {
    const map = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };
    const v = attr(sc, 'val');
    c = C.scheme[map[v] || v] || null; mods = sc;
  }
  const sys = find1(node, 'sysClr');
  if (!c && sys) c = `#${(attr(sys, 'lastClr') || '000000').toLowerCase()}`;
  const prst = find1(node, 'prstClr');
  if (!c && prst) c = { black: '#000000', white: '#ffffff', red: '#ff0000' }[attr(prst, 'val')] || null;
  if (c && mods) {
    const lumMod = kid(mods, 'lumMod'), lumOff = kid(mods, 'lumOff'), shade = kid(mods, 'shade'), tnt = kid(mods, 'tint');
    if (lumMod && lumOff) c = tint(c, (+attr(lumOff, 'val')) / 100000);
    else if (lumMod) c = tint(c, (+attr(lumMod, 'val')) / 100000 - 1);
    if (shade) c = tint(c, (+attr(shade, 'val')) / 100000 - 1);
    if (tnt) c = tint(c, 1 - (+attr(tnt, 'val')) / 100000);
  }
  return c;
}

/** A gradient of two or more colours: { of: the plain colour it stands for, angle, stops: [[share, colour]] }. */
function gradOf(spPr, C, fill) {
  const gf = fill && kid(spPr, 'gradFill');
  const stops = gf && find(gf, 'gs').map(g => [(+attr(g, 'pos') || 0) / 100000, colorOf(g, C)]).filter(s => s[1]).sort((a, b) => a[0] - b[0]);
  return stops?.length > 1 ? { of: fill, angle: Math.round((+attr(kid(gf, 'lin'), 'ang') || 0) / 60000), stops } : null;
}

/** Fill colour from an spPr-like node (solidFill only; gradients use their first stop). */
function fillOf(spPr, C) {
  if (!spPr) return undefined;
  if (kid(spPr, 'noFill')) return null;
  const sf = kid(spPr, 'solidFill');
  if (sf) return colorOf(sf, C);
  const gf = kid(spPr, 'gradFill');
  if (gf) return colorOf(find1(gf, 'gs'), C);
  return undefined;
}

function lineOf(spPr, C) {
  const ln = kid(spPr, 'ln');
  if (!ln) return {};
  if (kid(ln, 'noFill')) return { stroke: null, strokeW: 0 };
  const color = colorOf(kid(ln, 'solidFill'), C);
  const w = +(attr(ln, 'w') || 12700) / 12700 / PT;
  const end = name => !!kid(ln, name) && (attr(kid(ln, name), 'type') || 'none') !== 'none';
  const dash = attr(kid(ln, 'prstDash'), 'val') || 'solid';
  return { stroke: color, strokeW: Math.max(0.5, Math.round(w * 10) / 10), arrow: end('tailEnd') || end('headEnd'), both: end('tailEnd') && end('headEnd'), start: end('headEnd') && !end('tailEnd'), dash: dash === 'solid' ? undefined : /dot$/i.test(dash) && !/dash/i.test(dash) ? 'dot' : 'dash' };
}

/** The matching placeholder shapes in the slide's layout and master, nearest first. */
function placeholderChain(zip, layoutPath, ph, depth = 0) {
  if (!layoutPath || depth > 2 || !ph) return [];
  const doc = xml(zip, layoutPath);
  if (!doc) return [];
  const type = attr(ph, 'type') || 'body', idx = attr(ph, 'idx');
  const sps = find(doc, 'sp');
  const match = sps.find(sp => { const p = find1(sp, 'ph'); return p && idx && attr(p, 'idx') === idx; })
    || sps.find(sp => { const p = find1(sp, 'ph'); return p && (attr(p, 'type') || 'body') === type; })
    || (type === 'ctrTitle' ? sps.find(sp => attr(find1(sp, 'ph'), 'type') === 'title') : null)
    || (type === 'subTitle' || type === 'obj' ? sps.find(sp => (attr(find1(sp, 'ph'), 'type') || 'body') === 'body') : null);
  // A layout points up to its master; a master has no parent (its own rels list layouts, which must not be followed)
  const up = /slideLayouts\//.test(layoutPath) ? Object.values(relsOf(zip, layoutPath)).find(r => r.type.endsWith('/slideMaster')) : null;
  return [...(match ? [match] : []), ...placeholderChain(zip, up?.target, ph, depth + 1)];
}

/** The master's default paragraph alignment for titles or body text (p:txStyles). */
function masterAlign(zip, layoutPath, isTitle) {
  const master = Object.values(relsOf(zip, layoutPath || '')).find(r => r.type.endsWith('/slideMaster'))?.target;
  const doc = master && xml(zip, master);
  const st = doc && find1(find1(doc, 'txStyles'), isTitle ? 'titleStyle' : 'bodyStyle');
  return attr(find1(st, 'lvl1pPr'), 'algn') || null;
}

/** Placeholder geometry and text defaults inherited from the layout or master. */
function placeholderInfo(zip, layoutPath, ph) {
  const chain = placeholderChain(zip, layoutPath, ph);
  const info = { xfrm: null, align: null, valign: null, bulletNone: null };
  for (const sp of chain) {
    const x = find1(kid(sp, 'spPr'), 'xfrm');
    if (!info.xfrm && x && find1(x, 'off')) info.xfrm = x;
    const tx = kid(sp, 'txBody');
    const l1 = find1(kid(tx, 'lstStyle'), 'lvl1pPr');
    const algn = attr(l1, 'algn');
    if (!info.align && algn) info.align = algn;
    if (info.bulletNone === null && l1 && (find1(l1, 'buNone') || find1(l1, 'buChar') || find1(l1, 'buAutoNum'))) info.bulletNone = !!find1(l1, 'buNone');
    const anchor = attr(kid(tx, 'bodyPr'), 'anchor');
    if (!info.valign && anchor) info.valign = anchor;
  }
  if (!info.align) info.align = masterAlign(zip, layoutPath, /title/i.test(attr(ph, 'type') || ''));
  return info;
}

function bgOf(zip, path, C, depth = 0) {
  const doc = xml(zip, path);
  const bg = doc && find1(doc, 'bg');
  if (bg) {
    const pr = kid(bg, 'bgPr');
    if (pr) {
      const blip = find1(pr, 'blip');
      if (blip) {
        const rid = blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
        const rel = relsOf(zip, path)[rid];
        const src = rel && dataUrl(zip[rel.target], extOf(rel.target));
        if (src) return { type: 'image', src };
      }
      const gf = kid(pr, 'gradFill');
      if (gf) {
        const gs = find(gf, 'gs');
        const ang = +(attr(find1(gf, 'lin'), 'ang') || 5400000) / 60000;
        if (gs.length >= 2) return { type: 'gradient', from: colorOf(gs[0], C), to: colorOf(gs.at(-1), C), angle: Math.round(ang + 90) };
      }
      const f = fillOf(pr, C);
      if (f) return { type: 'color', color: f };
    }
    const ref = kid(bg, 'bgRef');
    if (ref) { const c = colorOf(ref, C); if (c) return { type: 'color', color: c }; }
  }
  if (depth > 1) return null;
  const up = Object.values(relsOf(zip, path)).find(r => r.type.endsWith('/slideLayout') || r.type.endsWith('/slideMaster'));
  return up ? bgOf(zip, up.target, C, depth + 1) : null;
}

function readPptxSlide(zip, path, C) {
  const doc = xml(zip, path);
  const rels = relsOf(zip, path);
  const layoutPath = Object.values(rels).find(r => r.type.endsWith('/slideLayout'))?.target;
  const slide = newSlide({ layout: 'blank', transition: 'none' });
  slide.hidden = attr(doc.documentElement, 'show') === '0';
  slide.background = bgOf(zip, path, C);
  if (find1(doc, 'transition')) slide.transition = find1(doc, 'push') || find1(doc, 'wipe') ? 'slide' : find1(doc, 'zoom') ? 'zoom' : 'fade';
  const tree = find1(doc, 'spTree');
  const ident = { ox: 0, oy: 0, sx: 1, sy: 1, cox: 0, coy: 0 };
  const ids = new Map();
  const leaves = new Map(), hidden = [], skip = new Set();
  walkTree(tree, ident, slide.objects, { zip, rels, layoutPath, C, doc, ids, slide, leaves, skip }, []);
  // Which child of the tree each object came from; children that show nothing here are only kept
  const units = [];
  for (const [o, { top, path }] of leaves) { if (units.at(-1)?.at !== top) units.push({ at: top, leaves: [] }); units.at(-1).leaves.push({ path, o }); }
  [...tree.children].forEach((n, i) => { if (!/^(nvGrpSpPr|grpSpPr|extLst)$/.test(n.localName) && !skip.has(i) && !units.some(u => u.at === i)) hidden.push(i); });
  C.info.push({ path, slide, units, hidden });
  readAnims(doc, ids);
  // Notes
  const notesRel = Object.values(rels).find(r => r.type.endsWith('/notesSlide'));
  if (notesRel) {
    const nd = xml(zip, notesRel.target);
    const body = find(nd, 'sp').find(sp => attr(find1(sp, 'ph'), 'type') === 'body');
    if (body) slide.notes = find(body, 'p').map(p => find(p, 't').map(n => n.textContent).join('')).join('\n').trim();
  }
  return slide;
}

function xfrmBox(x, g, C) {
  const off = kid(x, 'off'), ext = kid(x, 'ext');
  const X = (+attr(off, 'x') - g.cox) * g.sx + g.ox, Y = (+attr(off, 'y') - g.coy) * g.sy + g.oy;
  const W = +attr(ext, 'cx') * g.sx, H = +attr(ext, 'cy') * g.sy;
  return { x: X / C.cx, y: Y / C.cy, w: W / C.cx, h: H / C.cy, rot: Math.round((+attr(x, 'rot') || 0) / 60000), flipH: attr(x, 'flipH') === '1', flipV: attr(x, 'flipV') === '1' };
}

function walkTree(tree, g, out, ctx, path = null) {
  const { C } = ctx;
  for (const [i, n] of [...(tree?.children || [])].entries()) {
    const from = out.length, way = path && [...path, i];
    try {
      if (n.localName === 'grpSp') {
        const x = find1(kid(n, 'grpSpPr'), 'xfrm');
        if (!x) { walkTree(n, g, out, ctx, way); continue; }
        const off = kid(x, 'off'), ext = kid(x, 'ext'), chOff = kid(x, 'chOff'), chExt = kid(x, 'chExt');
        const sx = (+attr(ext, 'cx') || 1) / (+attr(chExt, 'cx') || +attr(ext, 'cx') || 1) * g.sx;
        const sy = (+attr(ext, 'cy') || 1) / (+attr(chExt, 'cy') || +attr(ext, 'cy') || 1) * g.sy;
        const ng = { ox: (+attr(off, 'x') - g.cox) * g.sx + g.ox, oy: (+attr(off, 'y') - g.coy) * g.sy + g.oy, sx, sy, cox: +attr(chOff, 'x') || 0, coy: +attr(chOff, 'y') || 0 };
        walkTree(n, ng, out, ctx, way);
        // A turned group turns its shapes around its middle
        const turn = Math.round((+attr(x, 'rot') || 0) / 60000), a = turn * Math.PI / 180;
        if (turn) {
          const b = xfrmBox(x, g, C), mx = (b.x + b.w / 2) * C.cx, my = (b.y + b.h / 2) * C.cy;
          for (const o of out.slice(from)) {
            const dx = (o.x + o.w / 2) * C.cx - mx, dy = (o.y + o.h / 2) * C.cy - my;
            o.x = (mx + dx * Math.cos(a) - dy * Math.sin(a)) / C.cx - o.w / 2; o.y = (my + dx * Math.sin(a) + dy * Math.cos(a)) / C.cy - o.h / 2;
            o.rot = ((o.rot || 0) + turn) % 360;
          }
        }
      } else if (n.localName === 'sp' || n.localName === 'cxnSp') readSp(n, g, out, ctx);
      else if (n.localName === 'pic') readPic(n, g, out, ctx);
      else if (n.localName === 'graphicFrame') readFrame(n, g, out, ctx);
      else if (n.localName === 'AlternateContent') walkTree(kid(n, 'Fallback') || kid(n, 'Choice'), g, out, ctx);
    } catch (err) { console.warn('shape', err); }
    const spid = attr([...n.children].map(c => kid(c, 'cNvPr')).find(Boolean), 'id'), made = out.slice(from);
    if (spid && made.length) ctx.ids.set(spid, made);
    if (way && n.localName !== 'grpSp') for (const o of made) ctx.leaves.set(o, { top: way[0], path: made.length === 1 ? way : null });
    if (way?.length === 1 && ctx.ours) ctx.skip.add(i);
    ctx.ours = false;
    if (n.localName === 'grpSp' && made.length > 1) { const group = uid('g'); made.forEach(o => { o.group = group; }); }
  }
  void C;
}

function readSp(sp, g, out, ctx) {
  const { zip, layoutPath, C, slide } = ctx;
  const spPr = kid(sp, 'spPr');
  const label = attr(kid(kid(sp, 'nvSpPr'), 'cNvPr'), 'name');
  if (label === 'Footer' && !find1(sp, 'ph')) { C.footer.text = find(sp, 't').map(n => n.textContent).join(''); C.footer.on.add(slide); ctx.ours = true; return; }
  if (label === 'Slide Number' && !find1(sp, 'ph') && attr(find1(sp, 'fld'), 'type') === 'slidenum') { C.footer.num = true; C.footer.on.add(slide); ctx.ours = true; return; }
  const ph = find1(kid(sp, 'nvSpPr') || kid(sp, 'nvCxnSpPr'), 'ph');
  let x = find1(spPr, 'xfrm');
  let inherited = null;
  const phInfo = ph ? placeholderInfo(zip, layoutPath, ph) : null;
  if (!x || !kid(x, 'off')) { inherited = phInfo?.xfrm ? phInfo : null; x = inherited?.xfrm; }
  if (!x) return;
  const box = xfrmBox(x, inherited ? { ox: 0, oy: 0, sx: 1, sy: 1, cox: 0, coy: 0 } : g, C);
  const prst = attr(find1(spPr, 'prstGeom'), 'prst') || (sp.localName === 'cxnSp' ? 'line' : 'rect');
  let fill = fillOf(spPr, C);
  // Shapes drawn in PowerPoint take fill, outline and text colour from the theme by reference; 0 means none
  const style = ph ? null : kid(sp, 'style'), ref = name => { const n = kid(style, name); return n && attr(n, 'idx') !== '0' ? colorOf(n, C) : null; };
  if (fill === undefined) fill = sp.localName === 'sp' ? ref('fillRef') : null;
  const line = lineOf(spPr || sp, C), styleLine = !line.stroke && !kid(kid(spPr, 'ln'), 'noFill') ? ref('lnRef') : null;
  if (styleLine) Object.assign(line, { stroke: styleLine, strokeW: line.strokeW || 1.33 });
  const phType = ph ? (attr(ph, 'type') || (attr(ph, 'idx') ? 'obj' : 'body')) : null;
  const isTitle = phType === 'title' || phType === 'ctrTitle';
  const bulletDefault = (phType === 'body' || phType === 'obj') && phInfo?.bulletNone !== true;
  const defSize = isTitle ? 40 : phType === 'subTitle' ? 22 : phType ? 22 : 18;
  const txBody = kid(sp, 'txBody');
  const { paras, size, valign, color = null, font } = txBody ? readTxBody(txBody, C, { bulletDefault, defSize, defAlign: phInfo?.align, defAnchor: phInfo?.valign }) : { paras: null };
  const styleText = (style && colorOf(kid(style, 'fontRef'), C)) || null;
  const hasText = paras && paras.some(p => p.runs.some(r => r.t.trim()));
  const geo = { line: 'line', straightConnector1: 'line', bentConnector3: 'line', bentConnector2: 'line', curvedConnector3: 'line' }[prst] || shapeOfPreset(prst);
  const own = geo === 'rect' && prst !== 'rect' || kid(spPr, 'custGeom') ? outlineOf(spPr, box.w * C.cx, box.h * C.cy) : null;   // a shape we have no name for
  const grad = gradOf(spPr, C, fill);
  if (geo === 'line') {
    // An arrow head at the start only: the same line drawn the other way round
    const turn = line.start ? { flipH: !box.flipH, flipV: !box.flipV } : {};
    out.push(newShape(line.arrow ? 'arrow' : 'line', { ...box, ...turn, stroke: line.stroke || '#1f2937', strokeW: line.strokeW || 2, ...(line.both ? { heads: 'both' } : {}), ...(line.dash ? { dash: line.dash } : {}) }));
    return;
  }
  if (!hasText && !fill && !line.stroke) return; // empty placeholder or invisible box
  if ((fill || line.stroke) && (geo !== 'rect' || own || !hasText)) {
    out.push(newShape(own ? 'outline' : geo, { ...box, ...(own ? { outline: own } : {}), ...(grad ? { grad } : {}), fill, stroke: line.stroke || null, strokeW: line.stroke ? line.strokeW : 0, ...(line.stroke && line.dash ? { dash: line.dash } : {}), paras: hasText ? paras : null, size, color: color || styleText, valign: valign || 'middle', font: isTitle ? 'heading' : font || 'body' }));
    return;
  }
  out.push(newText({ ...box, ...(grad ? { grad } : {}), fill: fill || null, stroke: line.stroke || null, strokeW: line.stroke ? line.strokeW : 0, paras, size, color: color || styleText || 'text', valign: valign || (isTitle ? 'middle' : 'top'), font: isTitle ? 'heading' : font || 'body' }));
}

function readTxBody(tx, C, { bulletDefault, defSize, defAlign = null, defAnchor = null }) {
  const body = kid(tx, 'bodyPr');
  const anchor = attr(body, 'anchor') || defAnchor;
  const valign = anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : anchor === 't' ? 'top' : null;
  const fontScale = +(attr(find1(body, 'normAutofit'), 'fontScale') || 100000) / 100000;
  const paras = [];
  const sizes = [];
  const colors = new Map();
  let fontName = null;
  for (const p of kids(tx, 'p')) {
    const pPr = kid(p, 'pPr');
    const algn = attr(pPr, 'algn') || attr(find1(kid(tx, 'lstStyle'), 'lvl1pPr'), 'algn') || defAlign;
    const lvl = +(attr(pPr, 'lvl') || 0);
    let bullet = bulletDefault ? 'bullet' : null;
    if (find1(pPr, 'buNone')) bullet = null;
    if (find1(pPr, 'buChar')) bullet = 'bullet';
    if (find1(pPr, 'buAutoNum')) bullet = 'number';
    const base = { align: algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' ? 'justify' : 'left', bullet, level: Math.min(4, lvl) };
    let runs = [];
    const push = () => { paras.push({ ...base, runs: runs.length ? runs : [{ t: '' }] }); runs = []; };
    for (const r of p.children) {
      if (r.localName === 'br') { push(); continue; }
      if (r.localName !== 'r' && r.localName !== 'fld') continue;
      const rPr = kid(r, 'rPr');
      const text = kid(r, 't')?.textContent || '';
      const run = { t: text };
      if (attr(rPr, 'b') === '1') run.b = true;
      if (attr(rPr, 'i') === '1') run.i = true;
      if (attr(rPr, 'u') && attr(rPr, 'u') !== 'none') run.u = true;
      if (attr(rPr, 'strike') && attr(rPr, 'strike') !== 'noStrike') run.s = true;
      const sz = +attr(rPr, 'sz');
      if (sz) { run.size = Math.round(sz / 100 * C.ptScale * fontScale * 2) / 2; sizes.push(run.size); }
      const col = colorOf(kid(rPr, 'solidFill'), C);
      if (col) { run.color = col; colors.set(col, (colors.get(col) || 0) + text.length); }
      const latin = attr(kid(rPr, 'latin'), 'typeface');
      if (latin && !latin.startsWith('+')) fontName = C.mapFont(latin);
      runs.push(run);
    }
    if (!runs.length) {
      const endSz = +attr(kid(p, 'endParaRPr'), 'sz');
      if (endSz) sizes.push(Math.round(endSz / 100 * C.ptScale * 2) / 2);
    }
    push();
  }
  // Most common size and colour become the object's own; runs keep differences
  const size = sizes.length ? mode(sizes) : Math.round(defSize * C.ptScale * fontScale);
  const color = colors.size ? [...colors.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
  for (const p of paras) for (const r of p.runs) { if (r.size === size) delete r.size; if (r.color === color) delete r.color; }
  while (paras.length > 1 && !paras.at(-1).runs.some(r => r.t)) paras.pop();
  return { paras, size, valign, color, font: fontName && fontName !== 'Inter' ? fontName : null };
}

const mode = arr => { const m = new Map(); for (const v of arr) m.set(v, (m.get(v) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]; };

function readPic(pic, g, out, { zip, rels, C, doc }) {
  const x = find1(kid(pic, 'spPr'), 'xfrm');
  if (!x) return;
  const blip = find1(pic, 'blip');
  const rid = blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
  const rel = rels[rid];
  const src = rel && dataUrl(zip[rel.target], extOf(rel.target));
  const video = readPicVideo(pic, { zip, rels, C, doc });
  if (video) { out.push(newVideo({ ...video, ...xfrmBox(x, g, C), poster: src || null })); return; }
  if (!src) return;
  const sr = kid(kid(pic, 'blipFill'), 'srcRect'), cut = Object.fromEntries(['l', 't', 'r', 'b'].map(a => [a, (+attr(sr, a) || 0) / 100000]));
  const alt = attr(kid(kid(pic, 'nvPicPr'), 'cNvPr'), 'descr');
  out.push(newImage(src, { ...xfrmBox(x, g, C), fit: 'fill', ...(alt ? { alt } : {}), ...(Object.values(cut).some(Boolean) && cut.l + cut.r < 1 && cut.t + cut.b < 1 ? { cut } : {}) }));
}

/** The video inside a picture frame. Linked files and online videos are not in the file: only their picture is. */
function readPicVideo(pic, { zip, rels, C, doc }) {
  const nv = kid(pic, 'nvPicPr');
  const link = find1(nv, 'videoFile');
  if (!link) return null;
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const ext = find1(nv, 'media');
  const path = [ext?.getAttributeNS(R, 'embed'), link.getAttributeNS(R, 'link')].map(id => rels[id]?.target).find(p => p && zip[p]);
  if (!path) return null;
  const trim = find1(ext, 'trim');
  const sr = find1(kid(pic, 'blipFill'), 'srcRect');
  const share = a => (+attr(sr, a) || 0) / 100000;
  const spPr = kid(pic, 'spPr');
  const line = lineOf(spPr, C);
  const geom = kid(spPr, 'prstGeom');
  const round = attr(geom, 'prst') === 'roundRect' ? +(/(\d+)/.exec(attr(find1(geom, 'gd'), 'fmla') || '')?.[1] ?? 16667) / 50000 : 0;
  const name = path.split('/').pop();
  const label = attr(kid(nv, 'cNvPr'), 'name') || '';
  return {
    media: addMedia(new Blob([zip[path]]), VIDEO_MIME[extOf(name)] ? name : `${name}.mp4`), name: label || name,
    ...videoTiming(doc, attr(kid(nv, 'cNvPr'), 'id')),
    radius: Math.min(1, round), stroke: line.stroke || null, strokeW: line.stroke ? line.strokeW : 0, shadow: !!find1(kid(spPr, 'effectLst'), 'outerShdw'),
    src: { shares: { l: share('l'), t: share('t'), r: share('r'), b: share('b') }, start: (+attr(trim, 'st') || 0) / 1000, tail: (+attr(trim, 'end') || 0) / 1000 },
  };
}

function readFrame(fr, g, out, ctx) {
  const { zip, rels, C } = ctx;
  const x = kid(fr, 'xfrm');
  if (!x) return;
  const box = xfrmBox(x, g, C);
  const tbl = find1(fr, 'tbl');
  if (tbl) {
    const rows = find(tbl, 'tr').map(tr => kids(tr, 'tc').map(tc => find(tc, 'p').map(p => find(p, 't').map(n => n.textContent).join('')).join('\n')));
    const cols = Math.max(1, ...rows.map(r => r.length));
    rows.forEach(r => { while (r.length < cols) r.push(''); });
    const grid = find(find1(tbl, 'tblGrid'), 'gridCol').map(c => +attr(c, 'w'));
    const sum = grid.reduce((a, b) => a + b, 0);
    const sz = find(tbl, 'rPr').map(r => +attr(r, 'sz')).find(Boolean);
    out.push(newTable(rows.length, cols, { ...box, rows, colW: sum && grid.length === cols ? grid.map(w => w / sum) : null, size: sz ? Math.round(sz / 100 * C.ptScale) : 14, header: true, banded: true, ...mergesOf(tbl) }));
    return;
  }
  // SmartArt: PowerPoint stores its last drawing beside it
  if (find1(fr, 'relIds')) {
    const drawing = Object.values(rels).find(r => /diagramDrawing$/.test(r.type)), tree = drawing && find1(xml(zip, drawing.target), 'spTree');
    const X = box.x * C.cx, Y = box.y * C.cy;
    if (tree) walkTree(tree, { ox: X, oy: Y, sx: g.sx, sy: g.sy, cox: 0, coy: 0 }, out, { ...ctx, rels: relsOf(zip, drawing.target) });
    return;
  }
  // An embedded file shows its picture
  const pic = find1(fr, 'pic');
  if (pic && !find1(fr, 'chart')) { readPic(pic, g, out, ctx); return; }
  const chartRef = find1(fr, 'chart');
  if (chartRef) {
    const rid = chartRef.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const rel = rels[rid];
    const cd = rel && xml(zip, rel.target);
    if (!cd) return;
    const plot = find1(cd, 'plotArea');
    const typeNode = [...(plot?.children || [])].find(n => /Chart$/.test(n.localName));
    if (!typeNode) return;
    const kind = typeNode.localName;
    const barDir = attr(find1(typeNode, 'barDir'), 'val');
    const grouping = attr(find1(typeNode, 'grouping'), 'val');
    const chart = { barChart: barDir === 'bar' ? 'bar' : 'column', bar3DChart: 'column', lineChart: 'line', line3DChart: 'line', areaChart: 'area', pieChart: 'pie', pie3DChart: 'pie', doughnutChart: 'donut', scatterChart: 'scatter' }[kind] || 'column';
    const pts = node => { const arr = []; for (const pt of find(node, 'pt')) arr[+attr(pt, 'idx')] = find1(pt, 'v')?.textContent ?? ''; return arr; };
    const series = kids(typeNode, 'ser').map((ser, k) => ({
      name: find1(kid(ser, 'tx'), 'v')?.textContent || `${t('Series')} ${k + 1}`,
      values: Array.from(pts(kid(ser, 'val') || kid(ser, 'yVal')), v => +v || 0),   // a missing point leaves a hole
      cats: Array.from(pts(kid(ser, 'cat') || kid(ser, 'xVal')), v => v ?? ''),
    }));
    if (!series.length) return;
    const categories = series[0].cats.length ? series[0].cats.map(String) : series[0].values.map((_, i) => String(i + 1));
    const title = find(find1(cd, 'title'), 't').map(n => n.textContent).join('');
    out.push(newChart({ ...box, chart, title, stacked: grouping === 'stacked' || grouping === 'percentStacked', legend: !!find1(cd, 'legend'), labels: [...find(typeNode, 'showVal'), ...find(typeNode, 'showPercent')].some(n => attr(n, 'val') === '1'), data: { categories, series: series.map(s => ({ name: s.name, values: s.values })), fmt: unitOf(find1(kid(typeNode, 'ser'), 'formatCode')?.textContent) } }));
  }
}

/** Cells of a table that are one: [[row, column, rows, columns]]. */
function mergesOf(tbl) {
  const merges = [];
  find(tbl, 'tr').forEach((tr, r) => kids(tr, 'tc').forEach((tc, c) => { const rs = +attr(tc, 'rowSpan') || 1, cs = +attr(tc, 'gridSpan') || 1; if (rs > 1 || cs > 1) merges.push([r, c, rs, cs]); }));
  return merges.length ? { merges } : {};
}

// ─── OpenDocument ─────────────────────────────────────────────────────────────

const toIn = v => {
  const m = /^(-?[\d.]+)\s*(cm|mm|in|pt|px|pc)?$/.exec(String(v || '').trim());
  if (!m) return 0;
  const n = +m[1];
  return { cm: n / 2.54, mm: n / 25.4, in: n, pt: n / 72, px: n / 96, pc: n / 6 }[m[2] || 'cm'];
};

function readOdp(zip) {
  const content = xml(zip, 'content.xml');
  const styles = xml(zip, 'styles.xml');
  // LibreOffice also stores page sizes for handouts and notes: take the one the slides use
  const pageLayout = attr(find1(styles, 'master-page'), 'style:page-layout-name');
  const layout = find1(find(styles, 'page-layout').find(p => attr(p, 'style:name') === pageLayout) || styles, 'page-layout-properties');
  const W = toIn(attr(layout, 'fo:page-width')) || 11.02, H = toIn(attr(layout, 'fo:page-height')) || 6.2;
  const aspect = W / H > 1.5 ? '16:9' : '4:3';
  const ptScale = 540 / (H * 72);
  // Styles by name (automatic and common)
  const st = {};
  for (const doc of [styles, content]) for (const s of find(doc, 'style')) st[attr(s, 'style:name')] = s;
  const prop = (name, local, a) => {
    for (let s = st[name], d = 0; s && d < 5; s = st[attr(s, 'style:parent-style-name')], d++) {
      const p = kid(s, local);
      const v = attr(p, a);
      if (v != null) return v;
    }
    return null;
  };
  const theme = cloneTheme(themeById('ocean'));
  theme.id = 'imported'; theme.name = t('Imported');
  const slides = [];
  for (const page of find(content, 'page')) {
    const slide = newSlide({ layout: 'blank', transition: 'fade' });
    const ps = attr(page, 'draw:style-name');
    const bg = prop(ps, 'drawing-page-properties', 'draw:fill-color');
    if (bg && prop(ps, 'drawing-page-properties', 'draw:fill') !== 'none') slide.background = { type: 'color', color: bg };
    if (prop(ps, 'drawing-page-properties', 'presentation:visibility') === 'hidden') slide.hidden = true;
    for (const n of page.children) {
      try { readOdpShape(n, slide.objects, { W, H, ptScale, prop, zip }); } catch (err) { console.warn(err); }
    }
    const notes = find1(page, 'notes');
    if (notes) slide.notes = find(find1(notes, 'text-box') || notes, 'p').map(p => p.textContent).join('\n').trim();
    slides.push(slide);
  }
  if (!slides.length) slides.push(newSlide());
  return { aspect, theme, slides };
}

function odpParas(node, C, styleName) {
  const paras = [];
  const sizes = [];
  const walkP = (p, bullet, level) => {
    const pst = attr(p, 'text:style-name');
    const align = C.prop(pst, 'paragraph-properties', 'fo:text-align');
    const runs = [];
    const walk = (n, inherited) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) { if (c.data) runs.push({ t: c.data, ...inherited }); continue; }
        if (c.nodeType !== 1) continue;
        if (c.localName === 's') { runs.push({ t: ' '.repeat(+attr(c, 'text:c') || 1), ...inherited }); continue; }
        if (c.localName === 'tab') { runs.push({ t: '\t', ...inherited }); continue; }
        if (c.localName === 'line-break') { runs.push({ t: ' ', ...inherited }); continue; }
        const s = { ...inherited };
        const sn = attr(c, 'text:style-name');
        if (sn) {
          if (/bold|[6-9]00/.test(C.prop(sn, 'text-properties', 'fo:font-weight') || '')) s.b = true;
          if (C.prop(sn, 'text-properties', 'fo:font-style') === 'italic') s.i = true;
          const u = C.prop(sn, 'text-properties', 'style:text-underline-style'); if (u && u !== 'none') s.u = true;
          const col = C.prop(sn, 'text-properties', 'fo:color'); if (col) s.color = col;
          const fs = C.prop(sn, 'text-properties', 'fo:font-size'); if (fs && /pt$/.test(fs)) s.size = Math.round(parseFloat(fs) * C.ptScale * 2) / 2;
        }
        walk(c, s);
      }
    };
    const base = {};
    for (const sn of [styleName, pst]) {
      if (!sn) continue;
      const fs = C.prop(sn, 'text-properties', 'fo:font-size'); if (fs && /pt$/.test(fs)) { base.size = Math.round(parseFloat(fs) * C.ptScale * 2) / 2; }
      if (/bold|[6-9]00/.test(C.prop(sn, 'text-properties', 'fo:font-weight') || '')) base.b = true;
      const col = C.prop(sn, 'text-properties', 'fo:color'); if (col) base.color = col;
    }
    walk(p, base);
    for (const r of runs) if (r.size) sizes.push(r.size);
    paras.push({ runs: runs.length ? runs : [{ t: '' }], align: { center: 'center', end: 'right', right: 'right', justify: 'justify' }[align] || 'left', bullet, level });
  };
  const walkList = (list, level) => {
    for (const item of kids(list, 'list-item')) for (const c of item.children) {
      if (c.localName === 'p' || c.localName === 'h') walkP(c, 'bullet', level);
      else if (c.localName === 'list') walkList(c, level + 1);
    }
  };
  for (const c of node.children) {
    if (c.localName === 'p' || c.localName === 'h') walkP(c, null, 0);
    else if (c.localName === 'list') walkList(c, 0);
  }
  const size = sizes.length ? mode(sizes) : 18;
  const colors = paras.flatMap(p => p.runs.map(r => r.color).filter(Boolean));
  const color = colors.length ? mode(colors) : null;
  for (const p of paras) for (const r of p.runs) { if (r.size === size) delete r.size; if (r.color === color) delete r.color; }
  return { paras, size, color };
}

function readOdpShape(n, out, C) {
  const ln = n.localName;
  const sn = attr(n, 'draw:style-name') || attr(n, 'presentation:style-name');
  const box = () => {
    const x = toIn(attr(n, 'svg:x')) / C.W, y = toIn(attr(n, 'svg:y')) / C.H, w = toIn(attr(n, 'svg:width')) / C.W, h = toIn(attr(n, 'svg:height')) / C.H;
    let rot = 0;
    const tr = attr(n, 'draw:transform');
    if (tr) {
      const m = /rotate\s*\(\s*(-?[\d.e-]+)\s*\)/.exec(tr);
      if (m) rot = Math.round(-(+m[1]) * 180 / Math.PI);
      const tm = /translate\s*\(\s*(-?[\d.]+\w*)\s+(-?[\d.]+\w*)\s*\)/.exec(tr);
      if (tm) {
        // ODF rotates around the top-left corner then translates; find the centre
        const W = w * C.W, H = h * C.H, a = rot * Math.PI / 180;
        const cx = toIn(tm[1]) + (W / 2) * Math.cos(a) - (H / 2) * Math.sin(a), cy = toIn(tm[2]) + (W / 2) * Math.sin(a) + (H / 2) * Math.cos(a);
        return { x: (cx - W / 2) / C.W, y: (cy - H / 2) / C.H, w, h, rot: ((rot % 360) + 360) % 360 };
      }
    }
    return { x, y, w, h, rot: ((rot % 360) + 360) % 360 };
  };
  const fillC = () => (C.prop(sn, 'graphic-properties', 'draw:fill') === 'none' ? null : C.prop(sn, 'graphic-properties', 'draw:fill-color'));
  const strokeC = () => (C.prop(sn, 'graphic-properties', 'draw:stroke') === 'none' ? null : C.prop(sn, 'graphic-properties', 'svg:stroke-color'));
  const strokeW = () => Math.max(1, toIn(C.prop(sn, 'graphic-properties', 'svg:stroke-width') || '0.03cm') * 96);
  if (ln === 'frame') {
    const b = box();
    const img = kid(n, 'image');
    const plugin = attr(kid(n, 'plugin'), 'xlink:href')?.replace(/^\.\//, '');
    if (plugin && C.zip[plugin] && VIDEO_MIME[extOf(plugin)]) {
      const pic = attr(img, 'xlink:href')?.replace(/^\.\//, '');
      const name = plugin.split('/').pop();
      out.push(newVideo({ ...b, media: addMedia(new Blob([C.zip[plugin]]), name), name, poster: (pic && dataUrl(C.zip[pic], extOf(pic))) || null, src: { shares: {}, start: 0, tail: 0 } }));
      return;
    }
    const tb = kid(n, 'text-box');
    const tbl = kid(n, 'table');
    const cls = attr(n, 'presentation:class');
    if (img) {
      const href = attr(img, 'xlink:href');
      const src = href && dataUrl(C.zip[href.replace(/^\.\//, '')], extOf(href));
      if (src) out.push(newImage(src, { ...b, fit: 'fill' }));
      return;
    }
    if (tbl) {
      const rows = find(tbl, 'table-row').map(r => kids(r, 'table-cell').map(c => find(c, 'p').map(p => p.textContent).join('\n')));
      const cols = Math.max(1, ...rows.map(r => r.length));
      rows.forEach(r => { while (r.length < cols) r.push(''); });
      out.push(newTable(rows.length, cols, { ...b, rows, size: 14 }));
      return;
    }
    if (tb) {
      const { paras, size, color } = odpParas(tb, C, sn);
      if (!paras.some(p => p.runs.some(r => r.t.trim()))) return;
      if (cls === 'outline') paras.forEach(p => { if (!p.bullet) p.bullet = 'bullet'; });
      out.push(newText({ ...b, paras, size, color: color || 'text', font: cls === 'title' ? 'heading' : 'body', valign: cls === 'title' ? 'middle' : 'top', fill: fillC() }));
    }
    return;
  }
  if (ln === 'line') {
    const x1 = toIn(attr(n, 'svg:x1')) * 96 * 1280 / (C.W * 96), y1 = toIn(attr(n, 'svg:y1')) * 720 / C.H, x2 = toIn(attr(n, 'svg:x2')) * 1280 / C.W, y2 = toIn(attr(n, 'svg:y2')) * 720 / C.H;
    const head = C.prop(sn, 'graphic-properties', 'draw:marker-end');
    out.push(newShape(head ? 'arrow' : 'line', { x: Math.min(x1, x2) / 1280, y: Math.min(y1, y2) / 720, w: Math.abs(x2 - x1) / 1280, h: Math.abs(y2 - y1) / 720, flipH: x1 > x2, flipV: y1 > y2, stroke: strokeC() || '#1f2937', strokeW: strokeW() }));
    return;
  }
  if (['custom-shape', 'rect', 'ellipse', 'circle'].includes(ln)) {
    const geoType = attr(find1(n, 'enhanced-geometry'), 'draw:type') || ln;
    const shape = /ellipse|circle/.test(geoType) ? 'ellipse' : /round-rect/.test(geoType) ? 'roundRect' : /triangle/.test(geoType) ? 'isosceles-triangle' && 'triangle' : /diamond/.test(geoType) ? 'diamond' : /chevron|pentagon-right/.test(geoType) ? 'chevron' : 'rect';
    const { paras, size, color } = odpParas(n, C, sn);
    const hasText = paras.some(p => p.runs.some(r => r.t.trim()));
    out.push(newShape(shape, { ...box(), fill: fillC() ?? '#729fcf', stroke: strokeC(), strokeW: strokeC() ? strokeW() : 0, paras: hasText ? paras : null, size, color }));
    return;
  }
  if (ln === 'g') for (const c of n.children) readOdpShape(c, out, C);
}

// ─── PowerPoint export ────────────────────────────────────────────────────────

function runsFor(obj, theme, defaultColor) {
  const out = [];
  const paras = obj.paras || [];
  const counters = [];
  paras.forEach((p, pi) => {
    const lvl = p.level || 0;
    if (p.bullet === 'number') { counters[lvl] = (counters[lvl] || 0) + 1; counters.length = lvl + 1; } else counters.length = lvl;
    const runs = p.runs.length ? p.runs : [{ t: '' }];
    runs.forEach((r, ri) => {
      const o = {
        bold: r.b === true || (obj.font === 'heading' && r.b !== false) || undefined,
        italic: r.i || undefined,
        underline: r.u ? { style: 'sng' } : undefined,
        strike: r.s ? 'sngStrike' : undefined,
        color: noHash(resolveColor(r.color, theme) || defaultColor),
        fontSize: r.size || undefined,
        fontFace: r.font || undefined,
        align: p.align === 'justify' ? 'justify' : p.align || 'left',
        indentLevel: lvl || undefined,
      };
      if (p.bullet === 'bullet') o.bullet = { characterCode: ['2022', '2013', '25E6', '25AA', '00B7'][lvl % 5], indent: 18 };
      if (p.bullet === 'number') o.bullet = { type: 'number', indent: 22 };
      if (ri === runs.length - 1 && pi < paras.length - 1) o.breakLine = true;
      out.push({ text: r.t, options: o });
    });
  });
  return out;
}


async function gradientPng(bg, theme, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const a = ((bg.angle ?? 135) - 90) * Math.PI / 180;
  const L = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a));
  const gr = g.createLinearGradient(w / 2 - Math.cos(a) * L / 2, h / 2 - Math.sin(a) * L / 2, w / 2 + Math.cos(a) * L / 2, h / 2 + Math.sin(a) * L / 2);
  gr.addColorStop(0, resolveColor(bg.from, theme, '#ffffff'));
  gr.addColorStop(1, resolveColor(bg.to, theme, '#000000'));
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  return c.toDataURL('image/png');
}

export async function writePptx(deck, { onProgress } = {}) {
  const PptxGenJS = await pptxgen();
  const pptx = new PptxGenJS();
  const A = ASPECTS[deck.aspect] || ASPECTS['16:9'];
  pptx.defineLayout({ name: 'DECK', width: A.inW, height: A.inH });
  pptx.layout = 'DECK';
  pptx.title = stem(deck.name);
  pptx.theme = { headFontFace: deck.theme.headingFont, bodyFontFace: deck.theme.bodyFont };
  const theme = deck.theme;
  const inX = f => +(f * A.inW).toFixed(4), inY = f => +(f * A.inH).toFixed(4);
  let n = 0;
  const videos = [], marks = [];
  for (const slide of deck.slides) {
    const s = pptx.addSlide();
    const bg = slide.background;
    if (!bg || bg.type === 'color') s.background = { color: noHash(resolveColor(bg?.color, theme, theme.colors.bg)) };
    else if (bg.type === 'gradient') s.background = { data: (await gradientPng(bg, theme, 1280, Math.round(1280 * A.inH / A.inW))).replace(/^data:/, '') };
    else if (bg.type === 'image') s.background = { data: bg.src.replace(/^data:/, '') };
    if (slide.hidden) s.hidden = true;
    for (const o of [...slide.objects, ...footerObjects(slide, deck)]) {
      try { await addPptxObject(pptx, s, o, theme, inX, inY, videos, `ef${marks.push(o) - 1}`); } catch (err) { console.warn('pptx object', err); }
    }
    if (slide.notes) s.addNotes(slide.notes);
    onProgress?.(++n / deck.slides.length);
  }
  const out = await pptx.write({ outputType: 'uint8array', compression: true });
  const type = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  return finishPptx(out, { marks, slides: deck.slides, videos, theme, type, deck });
}

async function addPptxObject(pptx, s, o, theme, inX, inY, videos, objectName) {
  const geo = { x: inX(o.x), y: inY(o.y), w: Math.max(0.01, inX(o.w)), h: Math.max(0.01, inY(o.h)), rotate: o.rot || undefined };
  const fam = o.font === 'heading' ? theme.headingFont : o.font === 'body' || !o.font ? theme.bodyFont : o.font;
  const shadow = o.shadow ? { type: 'outer', blur: 8, offset: 4, angle: 90, color: '000000', opacity: 0.25 } : undefined;
  const textOpts = (defColor, pad) => ({
    fontFace: fam, fontSize: o.size || 18, color: noHash(defColor), valign: o.valign === 'middle' ? 'middle' : o.valign === 'bottom' ? 'bottom' : 'top',
    lineSpacingMultiple: o.lineHeight && o.lineHeight !== 1.2 ? o.lineHeight / 1.2 : undefined, margin: pad, fit: 'none', wrap: true,
  });
  if (o.type === 'text') {
    const empty = !(o.paras || []).some(p => p.runs.some(r => r.t.trim()));
    if (empty && !o.fill && !o.stroke) return;
    const color = resolveColor(o.color, theme, theme.colors.text);
    s.addText(runsFor(o, theme, color), {
      ...geo, objectName, ...textOpts(color, (o.fill || o.stroke ? 14 : 4) * PT),
      fill: o.fill ? { color: noHash(resolveColor(o.fill, theme)) } : undefined,
      line: o.stroke && o.strokeW ? { color: noHash(resolveColor(o.stroke, theme)), width: o.strokeW * PT } : undefined,
      shape: o.radius ? 'roundRect' : undefined, rectRadius: o.radius ? o.radius * Math.min(inX(o.w), inY(o.h)) / 2 : undefined,
      shadow,
    });
    return;
  }
  if (o.type === 'shape') {
    const fill = resolveColor(o.fill, theme);
    const stroke = resolveColor(o.stroke, theme);
    const isLine = o.shape === 'line' || o.shape === 'arrow';
    const dashType = { dash: 'dash', dot: 'sysDot' }[o.dash];
    const opts = {
      ...geo, objectName, flipH: o.flipH || undefined, flipV: o.flipV || undefined,
      fill: !isLine && fill ? { color: noHash(fill), transparency: o.opacity != null && o.opacity < 1 ? Math.round((1 - o.opacity) * 100) : undefined } : undefined,
      line: isLine ? { color: noHash(stroke || theme.colors.accent), width: Math.max(0.5, (o.strokeW || 3) * PT), endArrowType: o.shape === 'arrow' ? 'triangle' : undefined, beginArrowType: o.shape === 'arrow' && o.heads === 'both' ? 'triangle' : undefined, dashType }
        : stroke && o.strokeW ? { color: noHash(stroke), width: o.strokeW * PT, dashType } : undefined,
      rectRadius: o.shape === 'roundRect' ? (o.radius ?? 0.15) * Math.min(inX(o.w), inY(o.h)) / 2 : undefined,
      shadow,
    };
    if (isLine) { opts.h = inY(o.h); opts.w = inX(o.w); }
    const hasText = o.paras && o.paras.some(p => p.runs.some(r => r.t.trim()));
    if (hasText) {
      const color = resolveColor(o.color, theme, contrastOn(fill));
      s.addText(runsFor(o, theme, color), { ...opts, ...textOpts(color, 12 * PT), shape: presetOf(o.shape) });
    } else s.addShape(presetOf(o.shape), opts);
    return;
  }
  if (o.type === 'image') {
    const src = await normalizeImage(o.src);
    if (!src) return;
    const { w: iw, h: ih } = await imageSize(src);
    const opts = { data: src.replace(/^data:/, ''), ...geo, objectName, rounding: false, shadow };
    if (o.fit !== 'fill' && iw && ih) opts.sizing = { type: o.fit === 'contain' ? 'contain' : 'cover', w: geo.w, h: geo.h };
    s.addImage(opts);
    return;
  }
  if (o.type === 'video') {
    const media = getMedia(o.media);
    if (!media) { s.addImage({ data: (await posterImage(o, inX(o.w) * 96, inY(o.h) * 96)).replace(/^data:/, ''), ...geo, objectName, shadow }); return; }
    // The preview picture goes in as an ordinary image; pptx-video.js turns it into the video
    const mark = `ef-video-${videos.length}`;
    videos.push({ mark, media, ext: mediaExt(media), o, W: inX(o.w), H: inY(o.h), stroke: o.stroke && o.strokeW ? { color: noHash(resolveColor(o.stroke, theme)), pt: o.strokeW * PT } : null });
    s.addImage({ data: (await normalizeImage(o.poster)).replace(/^data:/, ''), ...geo, objectName, altText: mark });
    return;
  }
  if (o.type === 'table') {
    const head = resolveColor(o.headerFill || 'accent', theme);
    const spans = tableSpans(o);
    const rows = (o.rows || []).map((r, i) => r.map((c, j) => {
      if (spans.covered.has(`${i},${j}`)) return null;
      const [, , rowspan, colspan] = spans.of(i, j) || [];
      const isHead = o.header && i === 0;
      const band = o.banded && i % 2 === (o.header ? 0 : 1);
      return { text: String(c ?? ''), options: { rowspan: rowspan > 1 ? rowspan : undefined, colspan: colspan > 1 ? colspan : undefined, bold: isHead || undefined, color: noHash(isHead ? contrastOn(head) : theme.colors.text), fill: isHead ? { color: noHash(head) } : band ? { color: noHash(theme.colors.surface) } : undefined, align: /^[-+$€£]?\d[\d.,]*%?$/.test(String(c).trim()) && !isHead ? 'right' : 'left' } };
    }).filter(Boolean));
    const cols = o.rows?.[0]?.length || 1;
    const colW = (o.colW && o.colW.length === cols ? o.colW : Array(cols).fill(1 / cols)).map(f => +(f * geo.w).toFixed(4));
    s.addTable(rows, { objectName, x: geo.x, y: geo.y, w: geo.w, colW, rowH: +(geo.h / Math.max(1, rows.length)).toFixed(4), fontFace: fam, fontSize: o.size || 14, valign: 'middle', border: { type: 'solid', pt: 0.5, color: noHash(tint(theme.colors.muted, 0.55)) }, margin: 0.05 });
    return;
  }
  if (o.type === 'chart') {
    const d = o.data || { categories: [], series: [] };
    if (!d.series.length || !d.categories.length) return;
    // Only the frame: pptx-finish.js writes the chart itself
    s.addChart('bar', d.series.map(sr => ({ name: sr.name, labels: d.categories.map(String), values: sr.values.map(v => +v || 0) })), { ...geo, objectName });
  }
}

/** Images PowerPoint and PDF accept: PNG and JPEG. Others are redrawn as PNG. */
async function normalizeImage(src) {
  if (!src) return null;
  if (/^data:image\/(png|jpeg|jpg);/i.test(src)) return src;
  try {
    const img = await loadImage(src);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || 800; c.height = img.naturalHeight || 600;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } catch { return null; }
}

function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image')); i.src = src; });
}
async function imageSize(src) { try { const i = await loadImage(src); return { w: i.naturalWidth, h: i.naturalHeight }; } catch { return { w: 0, h: 0 }; } }

// ─── PDF export ───────────────────────────────────────────────────────────────

/** Bytes of a data: URL. */
function bytesOf(src) {
  const b64 = src.slice(src.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** An image cropped to a box's aspect (cover) or letterboxed (contain), as PNG/JPEG data URL. */
async function fitImage(src, bw, bh, fit, radius = 0) {
  const img = await loadImage(src);
  const iw = img.naturalWidth, ih = img.naturalHeight;
  const scale = 2;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bw * scale)); c.height = Math.max(1, Math.round(bh * scale));
  const g = c.getContext('2d');
  if (radius) { g.beginPath(); g.roundRect(0, 0, c.width, c.height, radius * scale); g.clip(); }
  if (fit === 'fill') g.drawImage(img, 0, 0, c.width, c.height);
  else {
    const k = fit === 'contain' ? Math.min(c.width / iw, c.height / ih) : Math.max(c.width / iw, c.height / ih);
    const w = iw * k, h = ih * k;
    g.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
  }
  const png = /png|gif|svg|webp/i.test(src.slice(5, 25)) || radius || fit === 'contain';
  return c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.9);
}

/** A video's preview picture, cropped as on the slide. */
async function posterImage(o, bw, bh, radius = 0) {
  const img = await loadImage(o.poster);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bw * 2)); c.height = Math.max(1, Math.round(bh * 2));
  const g = c.getContext('2d');
  if (radius) { g.beginPath(); g.roundRect(0, 0, c.width, c.height, radius * 2); g.clip(); }
  const r = videoRect(o, c.width, c.height);
  g.drawImage(img, r.x, r.y, r.w, r.h);
  const solid = !radius && o.fit !== 'contain';
  return c.toDataURL(solid ? 'image/jpeg' : 'image/png', 0.9);
}

const hexRgb = (h, rgb) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); const n = m ? parseInt(m[1], 16) : 0; return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };

export async function writePdf(deck, { notes = false, hidden = false, onProgress } = {}) {
  const lib = await pdfLib();
  const { PDFDocument, rgb, degrees, LineCapStyle } = lib;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(await fontkit());
  pdf.setTitle(stem(deck.name));
  pdf.setCreator('Presentation Studio · editor-free.com');
  const theme = deck.theme;
  const size = ASPECTS[deck.aspect] || ASPECTS['16:9'];
  const W = size.w, H = size.h;              // design px
  const pw = W * PT, ph = H * PT;           // points

  // Fonts: embedded on first use
  const fontCache = new Map();
  const famFiles = fam => FONT_FILES[fam] || FONT_FILES.Inter;
  async function font(fam, b, i) {
    const files = famFiles(fam);
    const file = b && i ? files.boldItalic || files.bold : b ? files.bold || files.regular : i ? files.italic || files.regular : files.regular;
    if (!fontCache.has(file)) fontCache.set(file, pdf.embedFont(await fontBytes(file), { subset: true }));
    return fontCache.get(file);
  }
  const C = c => hexRgb(c, rgb);

  const slides = deck.slides.filter(s => hidden || !s.hidden);
  let n = 0;
  for (const slide of slides) {
    const page = pdf.addPage([pw, ph]);
    // Transform: object-local design px → PDF points
    const tf = (o, lx, ly) => {
      const ow = o.w * W, oh = o.h * H, cx = (o.x + o.w / 2) * W, cy = (o.y + o.h / 2) * H;
      const a = (o.rot || 0) * Math.PI / 180;
      const dx = lx - ow / 2, dy = ly - oh / 2;
      const X = cx + dx * Math.cos(a) - dy * Math.sin(a), Y = cy + dx * Math.sin(a) + dy * Math.cos(a);
      return { x: X * PT, y: ph - Y * PT };
    };
    // Background
    const bg = slide.background;
    if (bg?.type === 'gradient' || bg?.type === 'image') {
      const url = bg.type === 'gradient' ? await gradientPng(bg, theme, 960, Math.round(960 * H / W)) : await fitImage(bg.src, W, H, 'cover');
      const im = url.startsWith('data:image/png') ? await pdf.embedPng(bytesOf(url)) : await pdf.embedJpg(bytesOf(url));
      page.drawImage(im, { x: 0, y: 0, width: pw, height: ph });
    } else page.drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: C(resolveColor(bg?.color, theme, theme.colors.bg)) });

    for (const o of [...slide.objects, ...footerObjects(slide, deck)]) {
      try { await drawPdfObject(o); } catch (err) { console.warn('pdf object', err); }
    }

    async function drawPdfObject(o) {
      const ow = o.w * W, oh = o.h * H;
      const opacity = o.opacity != null && o.opacity < 1 ? o.opacity : undefined;
      const rot = degrees(-(o.rot || 0));
      const origin = tf(o, 0, 0);
      if (o.type === 'shape' && (o.shape === 'line' || o.shape === 'arrow')) {
        let x1 = o.x * W, y1 = o.y * H, x2 = (o.x + o.w) * W, y2 = (o.y + o.h) * H;
        if (o.flipH) [x1, x2] = [x2, x1];
        if (o.flipV) [y1, y2] = [y2, y1];
        const col = C(resolveColor(o.stroke, theme, theme.colors.accent));
        const lw = Math.max(1, o.strokeW || 3);
        if (o.shape === 'arrow') {
          const cut = arrowHeads(o, x1, y1, x2, y2, lw);
          for (const h of cut.heads) page.drawSvgPath(`M${h.map(p => p.map(v => v * PT).join(',')).join(' L')} Z`, { x: 0, y: ph, color: col, opacity });
          [x1, y1, x2, y2] = cut.line;
        }
        page.drawLine({ start: { x: x1 * PT, y: ph - y1 * PT }, end: { x: x2 * PT, y: ph - y2 * PT }, thickness: lw * PT, color: col, lineCap: o.dash ? LineCapStyle.Butt : LineCapStyle.Round, dashArray: DASHES[o.dash]?.map(v => v * lw * PT), opacity });
        return;
      }
      // Box fill and stroke (text boxes, shapes)
      const boxFill = o.type === 'shape' ? resolveColor(o.fill, theme) : o.type === 'text' ? resolveColor(o.fill, theme) : null;
      const boxStroke = (o.type === 'shape' || o.type === 'text') && o.strokeW ? resolveColor(o.stroke, theme) : null;
      if (boxFill || boxStroke) {
        const sw = boxStroke ? o.strokeW : 0;
        const path = shapePath(o.type === 'text' ? (o.radius ? 'roundRect' : 'rect') : formOf(o), ow * PT, oh * PT, sw * PT, o.radius ?? (o.shape === 'roundRect' ? 0.15 : 0));
        if (o.shadow) page.drawSvgPath(path, { x: origin.x + 0, y: origin.y - 4, rotate: rot, color: rgb(0, 0, 0), opacity: 0.12 });
        page.drawSvgPath(path, { x: origin.x, y: origin.y, rotate: rot, color: boxFill ? C(boxFill) : undefined, borderColor: boxStroke ? C(boxStroke) : undefined, borderWidth: sw * PT || undefined, borderDashArray: sw ? DASHES[o.dash]?.map(v => v * sw * PT) : undefined, opacity, borderOpacity: opacity });
      }
      if (o.type === 'text' || (o.type === 'shape' && o.paras)) {
        const defColor = resolveColor(o.color, theme, o.type === 'shape' ? contrastOn(resolveColor(o.fill, theme)) : theme.colors.text);
        await drawText(o, defColor, o.type === 'shape' ? 12 : (o.fill || o.stroke ? 14 : 4));
        return;
      }
      if (o.type === 'image' || o.type === 'video') {
        const url = o.type === 'video' ? await posterImage(o, ow, oh, o.radius ? o.radius * Math.min(ow, oh) / 2 : 0) : await fitImage(await normalizeImage(o.src), ow, oh, o.fit || 'cover', o.radius ? o.radius * Math.min(ow, oh) / 2 : 0);
        const im = url.startsWith('data:image/png') ? await pdf.embedPng(bytesOf(url)) : await pdf.embedJpg(bytesOf(url));
        const bl = tf(o, 0, oh);
        page.drawImage(im, { x: bl.x, y: bl.y, width: ow * PT, height: oh * PT, rotate: rot, opacity });
        return;
      }
      if (o.type === 'chart') {
        const cw = Math.max(120, Math.round(ow)), chh = Math.max(90, Math.round(oh));
        const png = await svgToPng(chartSVG(o, theme, cw, chh), cw, chh, 3);
        const im = await pdf.embedPng(png);
        const bl = tf(o, 0, oh);
        page.drawImage(im, { x: bl.x, y: bl.y, width: ow * PT, height: oh * PT, rotate: rot });
        return;
      }
      if (o.type === 'table') await drawTable(o);
    }

    async function drawTable(o) {
      const rows = o.rows || [];
      if (!rows.length) return;
      const cols = rows[0].length;
      const ow = o.w * W, oh = o.h * H;
      const colW = (o.colW && o.colW.length === cols ? o.colW : Array(cols).fill(1 / cols)).map(f => f * ow);
      const rh = oh / rows.length;
      const head = resolveColor(o.headerFill || 'accent', theme);
      const line = C(tint(theme.colors.muted, 0.55));
      const fam = o.font === 'heading' ? theme.headingFont : theme.bodyFont;
      const sizePx = (o.size || 16) * PX;
      const rot = degrees(-(o.rot || 0)), spans = tableSpans(o);
      for (let r = 0; r < rows.length; r++) {
        let x = 0;
        const isHead = o.header && r === 0;
        const bgc = isHead ? head : (o.banded && r % 2 === (o.header ? 0 : 1) ? theme.colors.surface : null);
        if (bgc) { const p = tf(o, 0, (r + 1) * rh); page.drawRectangle({ x: p.x, y: p.y, width: ow * PT, height: rh * PT, color: C(bgc), rotate: rot }); }
        const pl = tf(o, 0, (r + 1) * rh);
        page.drawRectangle({ x: pl.x, y: pl.y, width: ow * PT, height: 0.75, color: line, rotate: rot });
        for (let c = 0; c < cols; c++) {
          if (spans.covered.has(`${r},${c}`)) { x += colW[c]; continue; }
          const [, , rs = 1, cs = 1] = spans.of(r, c) || [], cw = colW.slice(c, c + cs).reduce((a, b) => a + b, 0);
          const text = String(rows[r][c] ?? '');
          const f = await font(fam, isHead, false);
          const pad = 0.6 * sizePx;
          const maxW = cw - pad * 2;
          const lines = wrapPlain(text, f, sizePx * PT, maxW * PT);
          const lh = sizePx * 1.25;
          const total = lines.length * lh;
          const numeric = /^[-+$€£]?\d[\d.,]*%?$/.test(text.trim()) && !isHead;
          lines.forEach((ln, k) => {
            const tw = f.widthOfTextAtSize(ln, sizePx * PT) / PT;
            const lx = numeric ? x + cw - pad - tw : x + pad;
            const ly = r * rh + (rh * rs - total) / 2 + k * lh + sizePx * 0.95;
            const p = tf(o, lx, ly);
            page.drawText(ln, { x: p.x, y: p.y, size: sizePx * PT, font: f, color: C(isHead ? contrastOn(head) : theme.colors.text), rotate: rot });
          });
          x += colW[c];
        }
      }
    }

    async function drawText(o, defColor, pad) {
      const ow = o.w * W, oh = o.h * H;
      const fam = o.font === 'heading' ? theme.headingFont : o.font === 'body' || !o.font ? theme.bodyFont : o.font;
      const baseSize = (o.size || 24) * PX;
      const lineH = o.lineHeight || 1.2;
      const heading = o.font === 'heading';
      const avail = ow - pad * 2;
      const lines = [];  // {segs:[{text,font,size,color,u,s}], width, height, ascent, align, indent, marker}
      const counters = [];
      for (const p of o.paras || []) {
        const lvl = p.level || 0;
        let marker = '';
        if (p.bullet === 'number') { counters[lvl] = (counters[lvl] || 0) + 1; counters.length = lvl + 1; marker = `${counters[lvl]}.`; }
        else { counters.length = lvl; if (p.bullet === 'bullet') marker = ['•', '–', '◦', '▪', '·'][lvl % 5]; }
        const indent = (lvl * 1.1 + (marker ? 1.15 : 0)) * baseSize;
        // words with their styles
        const tokens = [];
        for (const r of p.runs) {
          const f = await font(r.font || fam, r.b === true || (heading && r.b !== false), !!r.i);
          const sz = (r.size ? r.size * PX : baseSize);
          const color = resolveColor(r.color, theme) || defColor;
          for (const part of r.t.split(/(\s+)/)) if (part) tokens.push({ text: part, font: f, size: sz, color, u: r.u, s: r.s, space: /^\s+$/.test(part) });
        }
        const width = tk => tk.font.widthOfTextAtSize(tk.text, tk.size * PT) / PT;
        let cur = [], cw = 0;
        const maxW = Math.max(10, avail - indent);
        const flushLine = (first) => {
          while (cur.length && cur.at(-1).space) { cw -= width(cur.pop()); }
          const hmax = Math.max(baseSize, ...cur.map(x => x.size));
          lines.push({ segs: cur, width: cw, size: hmax, align: p.align || 'left', indent, marker: first ? marker : '', markerSize: baseSize });
          cur = []; cw = 0;
        };
        let first = true;
        for (const tk of tokens) {
          let w = width(tk);
          if (tk.space && !cur.length) continue;
          if (cw + w > maxW && cur.length) { flushLine(first); first = false; if (tk.space) continue; }
          // very long words break by characters
          if (w > maxW && !tk.space) {
            let chunk = '';
            for (const ch of tk.text) {
              const cwid = tk.font.widthOfTextAtSize(chunk + ch, tk.size * PT) / PT;
              if (cwid > maxW && chunk) { cur.push({ ...tk, text: chunk }); cw += tk.font.widthOfTextAtSize(chunk, tk.size * PT) / PT; flushLine(first); first = false; chunk = ''; }
              chunk += ch;
            }
            tk.text = chunk; w = width(tk);
          }
          cur.push(tk); cw += w;
        }
        flushLine(first);
      }
      const totalH = lines.reduce((s, l) => s + l.size * lineH, 0);
      let y = o.valign === 'middle' ? (oh - totalH) / 2 : o.valign === 'bottom' ? oh - pad - totalH : pad;
      if (o.valign === 'middle') y = Math.max(y, -totalH);
      const markerFont = await font(fam, false, false);
      for (const ln of lines) {
        const lh = ln.size * lineH;
        const base = y + (lh - ln.size) / 2 + ln.size * 0.8;
        let x = pad + ln.indent;
        const room = avail - ln.indent;
        if (ln.align === 'center') x += (room - ln.width) / 2;
        else if (ln.align === 'right') x += room - ln.width;
        if (ln.marker) {
          const mf = /^\d/.test(ln.marker) ? markerFont : markerFont;
          const p = tf(o, pad + ln.indent - 1.15 * ln.markerSize, base);
          try { page.drawText(ln.marker, { x: p.x, y: p.y, size: ln.markerSize * PT, font: mf, color: C(theme.colors.accent), rotate: degrees(-(o.rot || 0)) }); } catch { /* glyph missing */ }
        }
        for (const sg of ln.segs) {
          const w = sg.font.widthOfTextAtSize(sg.text, sg.size * PT) / PT;
          if (!sg.space) {
            const p = tf(o, x, base);
            page.drawText(sg.text, { x: p.x, y: p.y, size: sg.size * PT, font: sg.font, color: C(sg.color), rotate: degrees(-(o.rot || 0)) });
            if (sg.u || sg.s) {
              const yy = sg.u ? base + sg.size * 0.1 : base - sg.size * 0.3;
              const a = tf(o, x, yy), b = tf(o, x + w, yy);
              page.drawLine({ start: a, end: b, thickness: Math.max(0.5, sg.size * PT * 0.06), color: C(sg.color) });
            }
          }
          x += w;
        }
        y += lh;
      }
    }
    onProgress?.(++n / slides.length / (notes ? 2 : 1));
  }

  if (!notes) return new Blob([await pdf.save()], { type: 'application/pdf' });

  // Notes pages: slide on top, notes below, A4 portrait
  const out = await PDFDocument.create();
  out.registerFontkit(await fontkit());
  out.setTitle(stem(deck.name));
  const pages = await out.embedPdf(await pdf.save(), slides.map((_, i) => i));
  const nf = await out.embedFont(await fontBytes(FONT_FILES.Inter.regular), { subset: true });
  const nb = await out.embedFont(await fontBytes(FONT_FILES.Inter.bold), { subset: true });
  const A4 = [595.28, 841.89];
  for (let i = 0; i < slides.length; i++) {
    const p = out.addPage(A4);
    const m = 48, sw = A4[0] - m * 2, sh = sw * ph / pw;
    p.drawRectangle({ x: m - 0.5, y: A4[1] - m - sh - 0.5, width: sw + 1, height: sh + 1, color: rgb(0.85, 0.86, 0.88) });
    p.drawPage(pages[i], { x: m, y: A4[1] - m - sh, width: sw, height: sh });
    let y = A4[1] - m - sh - 34;
    p.drawText(`${t('Slide')} ${deck.slides.indexOf(slides[i]) + 1}`, { x: m, y, size: 11, font: nb, color: rgb(0.4, 0.42, 0.45) });
    y -= 20;
    for (const para of (slides[i].notes || '').split('\n')) {
      for (const ln of wrapPlain(para, nf, 11, sw)) {
        if (y < m) break;
        p.drawText(ln, { x: m, y, size: 11, font: nf, color: rgb(0.12, 0.13, 0.15) });
        y -= 16;
      }
      y -= 4;
    }
    onProgress?.(0.5 + (i + 1) / slides.length / 2);
  }
  return new Blob([await out.save()], { type: 'application/pdf' });
}

function wrapPlain(text, font, size, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const test = line + word;
      if (font.widthOfTextAtSize(test, size) > maxW && line.trim()) { out.push(line.trimEnd()); line = word.trimStart(); }
      else line = test;
    }
    out.push(line);
  }
  return out;
}

// ─── Images (PNG / SVG) ───────────────────────────────────────────────────────

export async function writeImages(deck, { format = 'png', scale = 2, hidden = false, only = null, onProgress } = {}) {
  const { zipSync } = await fflate();
  const slides = only ? only : deck.slides.filter(s => hidden || !s.hidden);
  const fonts = await fontFaceCSS(deck);
  const files = {};
  const name = stem(deck.name).replace(/[\\/:*?"<>|]+/g, '-');
  let n = 0;
  for (const s of slides) {
    const idx = String(deck.slides.indexOf(s) + 1).padStart(2, '0');
    if (format === 'svg') files[`${name} - slide ${idx}.svg`] = new TextEncoder().encode(await slideSVG(s, deck, { fonts }));
    else files[`${name} - slide ${idx}.${format === 'jpg' ? 'jpg' : 'png'}`] = [await slidePNG(s, deck, { scale, fonts, type: format === 'jpg' ? 'image/jpeg' : 'image/png' }), { level: 0 }];
    onProgress?.(++n / slides.length);
  }
  if (Object.keys(files).length === 1 && only) {
    const [fname, data] = Object.entries(files)[0];
    const bytes = Array.isArray(data) ? data[0] : data;
    return { blob: new Blob([bytes], { type: format === 'svg' ? 'image/svg+xml' : format === 'jpg' ? 'image/jpeg' : 'image/png' }), name: fname };
  }
  return { blob: new Blob([zipSync(files)], { type: 'application/zip' }), name: `${name} - ${format.toUpperCase()}.zip` };
}

// ─── Standalone HTML slideshow ────────────────────────────────────────────────

export async function writeHtml(deck) {
  const size = deck.size || ASPECTS[deck.aspect];
  const fonts = await fontFaceCSS(deck);
  const slides = deck.slides.filter(s => !s.hidden);
  const builds = slides.map(slideSteps), moving = builds.some(b => b.length);
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const vids = slides.flatMap(s => s.objects.filter(o => o.type === 'video' && o.playable && getMedia(o.media)));
  const opts = Object.fromEntries(vids.map(o => [o.id, { ...playerOptions(o), media: o.media }]));
  const mimes = Object.fromEntries(vids.map(o => [o.media, getMedia(o.media).mime]));
  const labels = { play: t('Play'), pause: t('Pause'), mute: t('Mute'), unmute: t('Unmute'), seek: t('Position') };
  const js = v => JSON.stringify(v).replace(/</g, '\\u003c');
  // Videos travel as base64 text and become files again when the slideshow opens
  const mediaTags = await Promise.all(Object.keys(mimes).map(async id => `<script type="text/plain" id="${id}">${await base64Of(getMedia(id).blob)}</script>\n`));
  const videoScript = `var O=${js(opts)},M=${js(mimes)},U={},L=${js(labels)};
${createPlayer.toString()}
${isPlayerKey.toString()}
Object.keys(M).forEach(function(id){var b=atob(document.getElementById(id).textContent),a=new Uint8Array(b.length);for(var k=0;k<b.length;k++)a[k]=b.charCodeAt(k);U[id]=URL.createObjectURL(new Blob([a],{type:M[id]}));});
S.forEach(function(s,k){s.querySelectorAll('.sobj-video').forEach(function(b){var o=O[b.dataset.id];if(!o)return;var p=createPlayer(b,o,U[o.media],L);p.slide=k;V.push(p);});});`;
  const body = slides.map((s, i) => `<section class="s${i ? '' : ' on'}" data-tr="${s.transition || 'none'}">${slideHTML(s, deck)}</section>`).join('\n');
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(stem(deck.name))}</title>
<meta name="generator" content="Presentation Studio · editor-free.com">
<style>${fonts}
html,body{margin:0;height:100%;background:#000;overflow:hidden}
#deck{position:fixed;inset:0;display:grid;place-items:center}
.s{position:absolute;width:${size.w}px;height:${size.h}px;left:50%;top:50%;margin:${-size.h / 2}px 0 0 ${-size.w / 2}px;transform-origin:50% 50%;overflow:hidden;opacity:0;pointer-events:none;transition:opacity .45s ease, translate .45s ease, scale .45s ease}
.s.on{opacity:1;pointer-events:auto}
.s[data-tr=none]{transition:none}
.s[data-tr=slide]:not(.on){translate:8% 0}.s[data-tr=slide].prev:not(.on){translate:-8% 0}
.s[data-tr=zoom]:not(.on){scale:.92}
#bar{position:fixed;left:0;bottom:0;height:3px;background:${deck.theme.colors.accent};transition:width .3s}
#nav{position:fixed;right:14px;bottom:12px;font:13px system-ui,sans-serif;color:#fff;opacity:.0;transition:opacity .3s;background:rgba(0,0,0,.5);padding:4px 10px;border-radius:6px}
body:hover #nav{opacity:.8}
@media (prefers-reduced-motion: reduce){.s{transition:none}}${vids.length ? PLAYER_CSS : ''}
</style></head><body>
<div id="deck">${body}</div><div id="bar"></div><div id="nav"></div>
`;
  const script = `<script>
(function(){${moving ? `${createSteps.toString()}
var B=${js(builds)},` : 'var B=[],'}V=[],S=[].slice.call(document.querySelectorAll('.s')),i=0,W=${size.w},H=${size.h};
function fit(){var k=Math.min(innerWidth/W,innerHeight/H);S.forEach(function(s){s.style.transform='scale('+k+')';});}
var still=matchMedia('(prefers-reduced-motion: reduce)').matches,A=S.map(function(s,k){return ${moving ? 'createSteps(s,B[k],still)' : 'null'};});
function go(n,back){n=Math.max(0,Math.min(S.length-1,n));S.forEach(function(s,k){s.classList.toggle('on',k===n);s.classList.toggle('prev',k<n);});i=n;document.getElementById('bar').style.width=((n+1)/S.length*100)+'%';document.getElementById('nav').textContent=(n+1)+' / '+S.length;V.forEach(function(v){if(v.slide!==n){if(v.started)v.reset();}else if(v.auto&&!v.started)v.play();});A.forEach(function(a,k){if(!a||k===n)return;if(k<n)a.all();else a.reset();});if(A[n]){if(back)A[n].all();else A[n].start();}}
function prev(){if(!(A[i]&&A[i].back())&&i>0)go(i-1,true);}
function next(){if(A[i]&&A[i].next())return;var w=V.filter(function(v){return v.slide===i&&!v.auto&&!v.started;})[0];if(w)w.play();else go(i+1);}
${vids.length ? videoScript : ''}
addEventListener('keydown',function(e){${vids.length ? 'if(isPlayerKey(e))return;' : ''}if(['ArrowRight','ArrowDown','PageDown',' ','Enter'].indexOf(e.key)>=0){e.preventDefault();next();}else if(['ArrowLeft','ArrowUp','PageUp','Backspace'].indexOf(e.key)>=0){e.preventDefault();prev();}else if(e.key==='Home')go(0);else if(e.key==='End')go(S.length-1);else if(e.key==='f'&&document.documentElement.requestFullscreen)document.documentElement.requestFullscreen();});
addEventListener('click',function(e){if(e.target.closest('.vp'))return;if(e.clientX<innerWidth/4)prev();else next();});
var sx=null;addEventListener('touchstart',function(e){sx=e.target.closest('.vp-bar')?null:e.touches[0].clientX;},{passive:true});addEventListener('touchend',function(e){if(sx===null)return;var d=e.changedTouches[0].clientX-sx;if(Math.abs(d)>40){if(d<0)next();else prev();}sx=null;});
addEventListener('resize',fit);fit();go(0);})();
</script></body></html>`;
  return new Blob([html, ...mediaTags, script], { type: 'text/html' });
}

/** A Blob as base64 text. */
async function base64Of(blob) {
  const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  return url.slice(url.indexOf(',') + 1);
}

export async function writeJson(deck) {
  const ids = new Set(deck.slides.flatMap(s => s.objects.filter(o => o.type === 'video').map(o => o.media)));
  const media = {};
  for (const id of ids) { const m = getMedia(id); if (m) media[id] = { name: m.name, mime: m.mime, data: `data:${m.mime};base64,${await base64Of(m.blob)}` }; }
  return new Blob([JSON.stringify({ app: 'Presentation Studio', version: 1, aspect: deck.aspect, theme: deck.theme, footer: deck.footer, slides: deck.slides, ...(ids.size ? { media } : {}) }, null, 1)], { type: 'application/json' });
}

void uid; void fontStack; void clone; void EMU_IN;
