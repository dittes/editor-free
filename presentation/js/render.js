// render.js
// Draws a slide as HTML at its design size (1280 × 720 for 16:9, 960 × 720 for 4:3)
// with inline styles only, so the same markup serves the editor, thumbnails, the
// presenter and the SVG/PNG/HTML exports (inside an SVG foreignObject).

import { fontStack, resolveColor, contrastOn, tint } from './themes.js';
import { renderChart, PALETTES } from './charts.js';
import { PLACEHOLDER_TEXT } from './layouts.js';
import { t } from './i18n.js';
import { fontDataUrl, FONT_FILES } from './lib.js';
import { videoRect } from './media.js';
import { shapePath, formOf, gradientOf, DASHES } from './shapes.js';
import { footerObjects } from './footer.js';

export const PX = 4 / 3; // points → design pixels

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const css = o => Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k.replace(/[A-Z]/g, m => `-${m.toLowerCase()}`)}:${v}`).join(';');

export function slideBackground(slide, theme) {
  const bg = slide.background;
  if (!bg) return { background: theme.colors.bg };
  if (bg.type === 'color') return { background: resolveColor(bg.color, theme, theme.colors.bg) };
  if (bg.type === 'gradient') return { background: `linear-gradient(${bg.angle ?? 135}deg, ${resolveColor(bg.from, theme)}, ${resolveColor(bg.to, theme)})` };
  if (bg.type === 'image') return { background: `${theme.colors.bg} url("${bg.src}") center / cover no-repeat` };
  return { background: theme.colors.bg };
}

/** Theme colours for charts: accent, accent2, then a matching palette. */
export function chartColors(obj, theme) {
  if (obj.palette && obj.palette !== 'theme' && PALETTES[obj.palette]) return PALETTES[obj.palette];
  const a = obj.colors?.[0] || theme.colors.accent, b = obj.colors?.[1] || theme.colors.accent2;
  return [a, b, tint(a, 0.45), tint(b, 0.45), tint(a, -0.35), tint(b, -0.35), theme.colors.muted, tint(a, 0.7)];
}

export function chartSVG(obj, theme, w, h) {
  const xs = obj.chart === 'scatter' ? obj.data.categories.map(c => (String(c).trim() !== '' && Number.isFinite(+c) ? +c : null)) : undefined;
  return renderChart({ ...obj.data, xs }, {
    type: obj.chart, w, h, title: obj.title, legend: obj.legend, labels: obj.labels, stacked: obj.stacked,
    colors: chartColors(obj, theme), font: fontStack(theme.bodyFont),
    text: theme.colors.text, titleColor: theme.colors.text, muted: theme.colors.muted, grid: tint(theme.colors.muted, 0.6), bg: 'none',
  });
}

// ─── Text ─────────────────────────────────────────────────────────────────────

/** HTML for paragraphs. Used for display and as the contenteditable source. */
export function parasHTML(obj, theme, { edit = false } = {}) {
  const base = obj.size || 24;
  const counters = [];
  return (obj.paras || []).map(p => {
    const lvl = p.level || 0;
    let marker = '';
    if (p.bullet === 'number') { counters[lvl] = (counters[lvl] || 0) + 1; counters.length = lvl + 1; marker = `${counters[lvl]}.`; }
    else { counters.length = lvl; if (p.bullet === 'bullet') marker = ['•', '–', '◦', '▪', '·'][lvl % 5]; }
    const runs = p.runs.filter(r => r.t !== '' || p.runs.length === 1).map(r => {
      const st = css({
        fontWeight: r.b ? 700 : r.b === false ? 400 : null, fontStyle: r.i ? 'italic' : null,
        textDecoration: [r.u && 'underline', r.s && 'line-through'].filter(Boolean).join(' ') || null,
        color: r.color ? resolveColor(r.color, theme) : null, fontSize: r.size ? `${(r.size * PX).toFixed(2)}px` : null,
        fontFamily: r.font ? fontStack(r.font) : null,
      });
      const txt = esc(r.t) || (edit ? '<br>' : '&#8203;');
      return st ? `<span style="${esc(st)}">${txt}</span>` : (r.t ? `<span>${esc(r.t)}</span>` : txt);
    }).join('') || (edit ? '<br>' : '&#8203;');
    const indent = marker ? 1.15 : 0;
    const pst = css({
      textAlign: p.align || 'left', margin: 0,
      paddingLeft: marker || lvl ? `${(lvl * 1.1 + indent).toFixed(2)}em` : null,
      textIndent: marker ? `-${indent}em` : null,
      marginTop: p.space ? `${p.space}em` : null,
    });
    const bul = marker ? `<span data-bullet="1" contenteditable="false" style="display:inline-block;width:${indent}em;text-indent:0;color:${esc(resolveColor('accent', theme))}">${marker}</span>` : '';
    return `<div data-p="1" data-bullet-type="${p.bullet || ''}" data-level="${lvl}" style="${esc(pst)}">${bul}${runs}</div>`;
  }).join('');
}

function isEmptyText(obj) {
  return !(obj.paras || []).some(p => p.runs.some(r => r.t.trim()));
}

function textBlock(obj, theme, { edit, W, H }) {
  const family = fontStack(obj.font === 'heading' ? theme.headingFont : obj.font === 'body' || !obj.font ? theme.bodyFont : obj.font);
  const color = resolveColor(obj.color, theme, obj.type === 'shape' ? contrastOn(resolveColor(obj.fill, theme)) : theme.colors.text);
  const pad = obj.type === 'shape' ? 12 : (obj.fill || obj.stroke ? 14 : 4);
  const empty = isEmptyText(obj);
  const showPh = edit && empty && obj.role && PLACEHOLDER_TEXT[obj.role];
  const just = { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[obj.valign || 'top'];
  const inner = showPh
    ? `<div data-p="1" style="text-align:${(obj.paras?.[0]?.align) || 'left'};opacity:.45">${esc(t(PLACEHOLDER_TEXT[obj.role]))}</div>`
    : parasHTML(obj, theme);
  const st = css({
    position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', justifyContent: just,
    padding: `${pad}px`, boxSizing: 'border-box', overflow: 'visible',
    fontFamily: family, fontSize: `${((obj.size || 24) * PX).toFixed(2)}px`, lineHeight: obj.lineHeight || 1.2,
    fontWeight: obj.font === 'heading' ? 700 : 400, color, wordWrap: 'break-word', overflowWrap: 'break-word', whiteSpace: 'pre-wrap',
    letterSpacing: obj.font === 'heading' ? '-0.01em' : null,
  });
  void W; void H;
  return `<div class="tx" style="${esc(st)}"><div class="tx-body" style="outline:none">${inner}</div></div>`;
}

// ─── Shapes ───────────────────────────────────────────────────────────────────

function shapeSVG(obj, theme, W, H) {
  const fill = resolveColor(obj.fill, theme, 'none') || 'none';
  const stroke = resolveColor(obj.stroke, theme, 'none') || 'none';
  const sw = obj.strokeW || 0;
  const w = Math.max(1, W), h = Math.max(1, H);
  const dash = DASHES[obj.dash];
  if (obj.shape === 'line' || obj.shape === 'arrow') {
    let x1 = 0, y1 = 0, x2 = W, y2 = H;
    if (obj.flipH) [x1, x2] = [x2, x1];
    if (obj.flipV) [y1, y2] = [y2, y1];
    const col = stroke === 'none' ? resolveColor('accent', theme) : stroke;
    const lw = Math.max(1, sw || 3);
    let head = '';
    if (obj.shape === 'arrow') {
      const cut = arrowHeads(obj, x1, y1, x2, y2, lw);
      head = cut.heads.map(h => `<path d="M${h.map(p => p.map(v => v.toFixed(1)).join(',')).join(' L')} Z" fill="${col}"/>`).join('');
      [x1, y1, x2, y2] = cut.line.map(v => +v.toFixed(1));
    }
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute;left:0;top:0;overflow:visible"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${lw}" ${dash ? `stroke-dasharray="${dash.map(v => v * lw).join(' ')}"` : 'stroke-linecap="round"'}/>${head}</svg>`;
  }
  const gr = gradientOf(obj), id = `g${obj.id}`;
  const a = gr ? gr.angle * Math.PI / 180 : 0, L = gr ? (Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2 : 0;
  const defs = gr ? `<defs><linearGradient id="${esc(id)}" gradientUnits="userSpaceOnUse" x1="${(w / 2 - L * Math.cos(a)).toFixed(2)}" y1="${(h / 2 - L * Math.sin(a)).toFixed(2)}" x2="${(w / 2 + L * Math.cos(a)).toFixed(2)}" y2="${(h / 2 + L * Math.sin(a)).toFixed(2)}">${gr.stops.map(([at, c]) => `<stop offset="${at}" stop-color="${esc(c)}"/>`).join('')}</linearGradient></defs>` : '';
  const d = shapePath(formOf(obj), w, h, sw, obj.radius ?? (obj.shape === 'roundRect' ? 0.15 : 0));
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute;left:0;top:0;overflow:visible">${defs}<path d="${d}" fill="${gr ? `url(#${esc(id)})` : fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="${obj.shape === 'rect' ? 'miter' : 'round'}"${dash && sw ? ` stroke-dasharray="${dash.map(v => v * sw).join(' ')}"` : ''}/></svg>`;
}

/** Heads of an arrow ([tip, side, side] each) and the line shortened to end inside them. */
export function arrowHeads(o, x1, y1, x2, y2, lw) {
  const a = Math.atan2(y2 - y1, x2 - x1), L = Math.max(10, lw * 3.6), sp = 0.45;
  const head = (x, y, a) => [[x, y], [x - L * Math.cos(a - sp), y - L * Math.sin(a - sp)], [x - L * Math.cos(a + sp), y - L * Math.sin(a + sp)]];
  const heads = [head(x2, y2, a)], back = L * 0.7, dx = back * Math.cos(a), dy = back * Math.sin(a);
  if (o.heads === 'both') { heads.push(head(x1, y1, a + Math.PI)); x1 += dx; y1 += dy; }
  return { heads, line: [x1, y1, x2 - dx, y2 - dy] };
}

/** Merged cells of a table: which cells lie under another, and the attributes of those that reach over several. */
export function tableSpans(obj) {
  const covered = new Set(), R = obj.rows?.length || 0, K = obj.rows?.[0]?.length || 0, fit = (obj.merges || []).filter(([r, c, rs, cs]) => r + rs <= R && c + cs <= K);
  for (const [r, c, rs, cs] of fit) for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) if (i !== r || j !== c) covered.add(`${i},${j}`);
  const of = (r, c) => fit.find(m => m[0] === r && m[1] === c);
  return { covered, of, at: (r, c) => { const m = of(r, c); return m ? `${m[2] > 1 ? ` rowspan="${m[2]}"` : ''}${m[3] > 1 ? ` colspan="${m[3]}"` : ''}` : ''; } };
}

// ─── Tables ───────────────────────────────────────────────────────────────────

function tableHTML(obj, theme) {
  const head = resolveColor(obj.headerFill || 'accent', theme);
  const headText = contrastOn(head);
  const band = theme.colors.surface;
  const line = tint(theme.colors.muted, 0.55);
  const fam = fontStack(obj.font === 'heading' ? theme.headingFont : theme.bodyFont);
  const rows = obj.rows || [];
  const colW = obj.colW && obj.colW.length === (rows[0]?.length || 0) ? obj.colW : null;
  const cols = colW ? `<colgroup>${colW.map(w => `<col style="width:${(w * 100).toFixed(2)}%">`).join('')}</colgroup>` : '';
  const spans = tableSpans(obj);
  const body = rows.map((r, i) => {
    const isHead = obj.header && i === 0;
    const bg = isHead ? head : (obj.banded && i % 2 === (obj.header ? 0 : 1) ? band : 'transparent');
    return `<tr>${r.map((c, j) => (spans.covered.has(`${i},${j}`) ? '' : `<td data-r="${i}" data-c="${j}"${spans.at(i, j)} style="${esc(css({ background: bg, color: isHead ? headText : theme.colors.text, fontWeight: isHead ? 700 : null, padding: '0.35em 0.6em', borderBottom: `1px solid ${line}`, textAlign: /^[-+$€£]?\d[\d.,]*%?$/.test(String(c).trim()) && !isHead ? 'right' : 'left', verticalAlign: 'middle', whiteSpace: 'pre-wrap' }))}">${esc(c)}</td>`)).join('')}</tr>`;
  }).join('');
  return `<table style="${esc(css({ width: '100%', height: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontFamily: fam, fontSize: `${((obj.size || 16) * PX).toFixed(2)}px`, lineHeight: 1.25, color: theme.colors.text }))}">${cols}<tbody>${body}</tbody></table>`;
}

// ─── Objects and slides ───────────────────────────────────────────────────────

export function objectHTML(obj, theme, size, { edit = false } = {}) {
  const W = obj.w * size.w, H = obj.h * size.h;
  const box = {
    position: 'absolute', left: `${(obj.x * size.w).toFixed(2)}px`, top: `${(obj.y * size.h).toFixed(2)}px`,
    width: `${Math.max(0, W).toFixed(2)}px`, height: `${Math.max(0, H).toFixed(2)}px`,
    transform: obj.rot ? `rotate(${obj.rot}deg)` : null, boxSizing: 'border-box',
    filter: obj.shadow ? 'drop-shadow(0 6px 14px rgba(0,0,0,.22))' : null,
    opacity: obj.opacity != null && obj.opacity < 1 ? obj.opacity : null,
  };
  let inner = '';
  if (obj.type === 'text') {
    const fill = resolveColor(obj.fill, theme);
    const stroke = resolveColor(obj.stroke, theme);
    const gr = gradientOf(obj);
    Object.assign(box, { background: gr ? `linear-gradient(${gr.angle + 90}deg, ${gr.stops.map(([at, c]) => `${c} ${at * 100}%`).join(', ')})` : fill || null, border: stroke && obj.strokeW ? `${obj.strokeW}px solid ${stroke}` : null, borderRadius: obj.radius ? `${obj.radius * Math.min(W, H) / 2}px` : null });
    inner = textBlock(obj, theme, { edit, W, H });
  } else if (obj.type === 'shape') {
    inner = shapeSVG(obj, theme, W, H);
    const roleImg = edit && obj.role === 'image';
    if (obj.paras && !isEmptyText(obj)) inner += textBlock(obj, theme, { edit, W, H });
    else if (roleImg) inner += `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:500 20px ${esc(fontStack(theme.bodyFont))};color:${theme.colors.muted};opacity:.8;text-align:center;padding:20px">${esc(t(PLACEHOLDER_TEXT.image))}</div>`;
  } else if (obj.type === 'image') {
    const stroke = resolveColor(obj.stroke, theme);
    const r = obj.radius ? `${obj.radius * Math.min(W, H) / 2}px` : null;
    Object.assign(box, { borderRadius: r, overflow: 'hidden', border: stroke && obj.strokeW ? `${obj.strokeW}px solid ${stroke}` : null });
    const crop = obj.crop ? `object-position:${obj.crop.x * 100}% ${obj.crop.y * 100}%;` : '';
    inner = `<img src="${esc(obj.src)}" alt="" draggable="false" style="width:100%;height:100%;display:block;object-fit:${obj.fit || 'cover'};${crop}"/>`;
  } else if (obj.type === 'video') {
    const stroke = resolveColor(obj.stroke, theme);
    const sw = stroke && obj.strokeW ? obj.strokeW : 0;
    Object.assign(box, { borderRadius: obj.radius ? `${obj.radius * Math.min(W, H) / 2}px` : null, overflow: 'hidden', border: sw ? `${sw}px solid ${stroke}` : null });
    const r = videoRect(obj, Math.max(1, W - sw * 2), Math.max(1, H - sw * 2));
    inner = `<img src="${esc(obj.poster || '')}" alt="${esc(obj.name)}" draggable="false" style="position:absolute;max-width:none;left:${r.x.toFixed(2)}px;top:${r.y.toFixed(2)}px;width:${r.w.toFixed(2)}px;height:${r.h.toFixed(2)}px"/>`;
    if (edit) inner += '<div class="vid-badge"><svg width="40" height="40" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></div>';
  } else if (obj.type === 'table') {
    inner = tableHTML(obj, theme);
  } else if (obj.type === 'chart') {
    inner = `<div style="position:absolute;inset:0">${chartSVG(obj, theme, Math.max(120, Math.round(W)), Math.max(90, Math.round(H)))}</div>`;
  }
  return `<div class="sobj sobj-${obj.type}" data-id="${esc(obj.id)}" style="${esc(css(box))}">${inner}</div>`;
}

/** Full slide markup at design size. */
export function slideHTML(slide, deck, { edit = false } = {}) {
  const size = deck.size || { w: 1280, h: 720 };
  const theme = deck.theme;
  const st = css({ position: 'relative', width: `${size.w}px`, height: `${size.h}px`, overflow: 'hidden', ...slideBackground(slide, theme), fontFamily: fontStack(theme.bodyFont), color: theme.colors.text, boxSizing: 'border-box' });
  return `<div class="slide-render" style="${esc(st)}">${[...slide.objects, ...footerObjects(slide, deck)].map(o => objectHTML(o, theme, size, { edit })).join('')}</div>`;
}

/** A slide element scaled to a given pixel width (thumbnails, presenter). */
export function slideElement(slide, deck, width, opts = {}) {
  const size = deck.size;
  const scale = width / size.w;
  const outer = document.createElement('div');
  outer.className = 'slide-scaled';
  outer.style.cssText = `position:relative;width:${width}px;height:${(size.h * scale).toFixed(2)}px;overflow:hidden`;
  outer.innerHTML = slideHTML(slide, deck, opts);
  const inner = outer.firstElementChild;
  inner.style.transformOrigin = '0 0';
  inner.style.transform = `scale(${scale})`;
  return outer;
}

// ─── Fonts inside exports ─────────────────────────────────────────────────────

const faceCache = new Map();
/** @font-face rules (with embedded data) for the fonts a deck uses. */
export async function fontFaceCSS(deck) {
  const fams = new Set([deck.theme.headingFont, deck.theme.bodyFont]);
  for (const s of deck.slides) for (const o of s.objects) for (const p of o.paras || []) for (const r of p.runs) if (r.font) fams.add(r.font);
  let out = '';
  for (const fam of fams) {
    const files = FONT_FILES[fam];
    if (!files) continue;
    for (const [style, file] of Object.entries(files)) {
      const k = file;
      if (!faceCache.has(k)) faceCache.set(k, fontDataUrl(file));
      const url = await faceCache.get(k);
      out += `@font-face{font-family:"${fam}";src:url(${url}) format("truetype");font-weight:${/bold/i.test(style) ? 700 : 400};font-style:${/italic/i.test(style) ? 'italic' : 'normal'};}`;
    }
  }
  return out;
}

/** Standalone SVG of a slide (fonts embedded, HTML inside foreignObject). */
export async function slideSVG(slide, deck, { fonts = null } = {}) {
  const size = deck.size;
  const faces = fonts ?? await fontFaceCSS(deck);
  const holder = document.createElement('div');
  holder.innerHTML = slideHTML(slide, deck);
  const xhtml = new XMLSerializer().serializeToString(holder.firstElementChild);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}" viewBox="0 0 ${size.w} ${size.h}"><style>${faces}</style><foreignObject x="0" y="0" width="${size.w}" height="${size.h}">${xhtml}</foreignObject></svg>`;
}

/** PNG bytes of a slide. */
export async function slidePNG(slide, deck, { scale = 1, fonts = null, type = 'image/png' } = {}) {
  const svg = await slideSVG(slide, deck, { fonts });
  const size = deck.size;
  const img = new Image();
  img.decoding = 'sync';
  // A data: URL keeps the canvas readable (a blob: URL with foreignObject taints it in Chrome)
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  {
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('Slide could not be drawn')); img.src = url; });
    if (img.decode) await img.decode().catch(() => {});
    const c = document.createElement('canvas');
    c.width = Math.round(size.w * scale); c.height = Math.round(size.h * scale);
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    // Safari leaves out pictures and videos the first time it draws them inside an SVG
    if (/<img/.test(svg) && /AppleWebKit/.test(navigator.userAgent) && !/Chrom(e|ium)/.test(navigator.userAgent)) {
      await new Promise(r => setTimeout(r, 120));
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
    }
    const blob = await new Promise(r => c.toBlob(r, type, 0.92));
    if (!blob) throw new Error('Slide could not be drawn');
    return new Uint8Array(await blob.arrayBuffer());
  }
}
