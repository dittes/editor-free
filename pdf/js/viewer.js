// viewer.js
// Continuous-scroll page view with zoom, lazy rendering, text and form layers,
// and all pointer interaction for the editing tools.

import { state, emit, on, select, setTool } from './store.js';
import { pdfjs } from './lib.js';
import { el, showMenu, toast, isMac } from './ui.js';
import { t } from './i18n.js';
import { renderObject, renderCover, bounds, move, reshape, measureText, fitText, RESIZABLE, KEEP_RATIO, describe } from './objects.js';
import { uid, LINE_HEIGHT } from './doc.js';
import { pageImages } from './content.js';
import { groupBlocks, richBlock, cutRects, readRuns, trimEnd } from './rich.js';
import { missingLetters } from './faces.js';
import { dock, isPhone, pt, bringIntoView } from '../../shared/phone.js';

export const CSS_UNITS = 96 / 72;
const ZOOMS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6.4];
const PAD = 28, GAP = 18;
const FIELD = 'input:not([type=checkbox], [type=radio], [type=button], [type=file]), textarea';
const caretAt = (x, y) => {
  const at = document.caretPositionFromPoint?.(x, y);
  if (at) return { node: at.offsetNode, offset: at.offset };
  const r = document.caretRangeFromPoint?.(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
};
const MAX_CANVAS_PIXELS = 16_000_000;

// ─── Rendering helpers shared with the sidebar ────────────────────────────────

const textCache = new Map();

export async function getPdfPage(doc, page) {
  const src = doc.source(page);
  return src ? src.pdf.getPage(page.index + 1) : null;
}

/** Text runs of a page grouped into lines, in page fractions (cached per source page). */
export async function pageText(doc, page) {
  const src = doc.source(page);
  if (!src) return { items: [], lines: [] };
  const key = `${src.id}:${page.index}`;
  if (textCache.has(key)) return textCache.get(key);
  const promise = (async () => {
    const lib = await pdfjs();
    const p = await src.pdf.getPage(page.index + 1);
    const vp = p.getViewport({ scale: 1 });
    const tc = await p.getTextContent();
    const items = [];
    for (const it of tc.items) {
      if (!it.str) { if (it.hasEOL && items.length) items[items.length - 1].eol = true; continue; }
      const tx = lib.Util.transform(vp.transform, it.transform);
      const angle = Math.atan2(tx[1], tx[0]);
      const size = Math.hypot(tx[2], tx[3]);
      if (!size) continue;
      const style = tc.styles[it.fontName] || {};
      const ascent = style.ascent || 0.8;
      const horizontal = Math.abs(angle) < 0.01;
      // For horizontal text PDF.js reports the run's width in page units
      const w = horizontal ? Math.abs(it.width) : 0;
      items.push({
        str: it.str, x: tx[4], top: tx[5] - size * ascent, base: tx[5], size, w,
        horizontal, px: it.transform[4], py: it.transform[5], fontName: it.fontName, family: style.fontFamily || 'sans-serif', eol: it.hasEOL,
      });
    }
    const lines = groupLines(items, vp.width, vp.height);
    const blocks = groupBlocks(lines, vp.width, vp.height);
    return { items, lines, blocks, W: vp.width, H: vp.height, page: p };
  })();
  textCache.set(key, promise);
  return promise;
}

function groupLines(items, W, H) {
  const lines = [];
  const sorted = items.filter(i => i.horizontal && i.str.trim()).sort((a, b) => a.base - b.base || a.x - b.x);
  for (const it of sorted) {
    const line = lines.find(l => Math.abs(l.base - it.base) < it.size * 0.3 && Math.abs(l.size - it.size) < it.size * 0.25 &&
      it.x >= l.x1 - it.size * 0.5 && it.x - l.x1 < it.size * 1.2);
    if (line) {
      const gap = it.x - line.x1;
      if (gap > it.size * 0.15 && !line.str.endsWith(' ') && !it.str.startsWith(' ')) line.str += ' ';
      line.str += it.str;
      line.x1 = Math.max(line.x1, it.x + it.w);
      line.top = Math.min(line.top, it.top);
      line.items.push(it);
    } else {
      lines.push({ str: it.str, x0: it.x, x1: it.x + it.w, top: it.top, base: it.base, size: it.size, family: it.family, fontName: it.fontName, items: [it] });
    }
  }
  for (const l of lines) {
    l.str = l.str.replace(/\s+$/, '');
    l.frac = { x: l.x0 / W, y: l.top / H, w: (l.x1 - l.x0) / W, h: (l.base - l.top + l.size * 0.25) / H };
  }
  return lines;
}

const inRect = (r, p, pad = 0.003) => p.u >= r.x - pad && p.u <= r.x + r.w + pad && p.v >= r.y - pad * 0.7 && p.v <= r.y + r.h + pad * 0.7;
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export async function renderPageCanvas(doc, page, scale, canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const pdfPage = await getPdfPage(doc, page);
  const w = Math.max(1, Math.floor(page.w * scale)), h = Math.max(1, Math.floor(page.h * scale));
  canvas.width = w; canvas.height = h;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  if (!pdfPage) return null;
  const lib = await pdfjs();
  const viewport = pdfPage.getViewport({ scale: w / page.w });
  const task = pdfPage.render({ canvasContext: ctx, viewport, annotationMode: lib.AnnotationMode.ENABLE_FORMS });
  return task;
}

// ─── Link service for PDF.js annotation layer ─────────────────────────────────

function linkService(viewer, src) {
  return {
    externalLinkEnabled: true,
    externalLinkTarget: 2,
    externalLinkRel: 'noopener noreferrer nofollow',
    pagesCount: src.pdf.numPages, page: 1, rotation: 0, isInPresentationMode: false,
    addLinkAttributes(link, url) { link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer nofollow'; },
    getDestinationHash() { return '#'; },
    getAnchorUrl() { return '#'; },
    async goToDestination(dest) {
      try {
        const explicit = typeof dest === 'string' ? await src.pdf.getDestination(dest) : dest;
        if (!explicit) return;
        const index = typeof explicit[0] === 'object' ? await src.pdf.getPageIndex(explicit[0]) : explicit[0];
        viewer.goToSourcePage(src.id, index);
      } catch { /* broken link */ }
    },
    goToPage(n) { viewer.goToSourcePage(src.id, n - 1); },
    executeNamedAction() {}, executeSetOCGState() {}, cachePageRef() {},
    isPageVisible() { return true; }, isPageCached() { return true; }, setHash() {}, navigateTo() {},
  };
}

// ─── The viewer ───────────────────────────────────────────────────────────────

export class Viewer {
  constructor(root) {
    this.root = root;
    this.doc = null;
    this.slots = new Map();
    this.scale = CSS_UNITS;
    this.mode = 'fit-width';
    this.current = 0;
    this.hits = new Map();
    this.pointer = null;
    this.lastPoint = null;
    this.list = el('div.pages');
    root.append(this.list);

    this.io = new IntersectionObserver(entries => {
      for (const e of entries) {
        const rec = this.slotByEl(e.target);
        if (!rec) continue;
        rec.visible = e.isIntersecting;
        if (rec.visible) this.queueRender(rec);
        else this.release(rec);
      }
    }, { root, rootMargin: '150% 0px' });

    this.onDocChange = e => this.sync(e.detail);
    root.addEventListener('scroll', () => this.onScroll(), { passive: true });
    root.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    this.initPinch(root);
    root.addEventListener('pointerdown', e => this.onPointerDown(e));
    root.addEventListener('pointermove', e => this.onHover(e));
    root.addEventListener('click', e => this.onTapNear(e));
    root.addEventListener('dblclick', e => this.onDblClick(e));
    root.addEventListener('contextmenu', e => this.onContextMenu(e));
    document.addEventListener('pointerup', e => this.onTextSelectionEnd(e));
    document.addEventListener('selectionchange', () => this.onSelectionChange());
    new ResizeObserver(() => { if (this.doc && this.mode !== 'custom') this.applyFit(); }).observe(root);

    on('tool', () => this.onToolChange());
    on('selection', () => this.drawSelection());
    this.onToolChange();
  }

  // ─── Document binding ───────────────────────────────────────────────────────

  setDoc(doc) {
    if (this.doc) {
      this.doc.removeEventListener('change', this.onDocChange);
      this.doc.view.scale = this.scale;
      this.doc.view.mode = this.mode;
      this.doc.view.scrollTop = this.root.scrollTop;
    }
    this.finishEditing();
    for (const rec of this.slots.values()) { this.io.unobserve(rec.el); rec.task?.cancel(); }
    this.slots.clear();
    this.list.replaceChildren();
    this.hits.clear();
    this.doc = doc;
    if (!doc) return;
    doc.addEventListener('change', this.onDocChange);
    this.mode = doc.view.mode || 'fit-width';
    this.scale = doc.view.scale || CSS_UNITS;
    this.sync();
    if (this.mode !== 'custom') this.applyFit(false);
    requestAnimationFrame(() => { this.root.scrollTop = doc.view.scrollTop || 0; this.onScroll(); });
  }

  slotByEl(node) {
    const id = node.closest?.('.slot')?.dataset.id;
    return id ? this.slots.get(id) : null;
  }

  /** Reconcile page slots with the document's page list. */
  sync(detail) {
    const doc = this.doc;
    if (!doc) return;
    const seen = new Set();
    let prev = null;
    doc.pages.forEach((page, i) => {
      let rec = this.slots.get(page.id);
      if (!rec) {
        rec = this.createSlot(page);
        this.slots.set(page.id, rec);
        this.io.observe(rec.el);
      }
      rec.page = page;
      rec.index = i;
      seen.add(page.id);
      const key = `${page.src}:${page.index}`;
      if (rec.key !== key) { rec.key = key; rec.renderedScale = 0; rec.textBuilt = false; rec.annBuilt = false; rec.text.replaceChildren(); rec.ann.replaceChildren(); if (rec.visible) this.queueRender(rec); }
      const expected = prev ? prev.el.nextSibling : this.list.firstChild;
      if (expected !== rec.el) this.list.insertBefore(rec.el, expected);
      rec.label.textContent = String(i + 1);
      this.layoutSlot(rec);
      this.renderObjects(rec);
      prev = rec;
    });
    for (const [id, rec] of this.slots) {
      if (!seen.has(id)) { this.io.unobserve(rec.el); rec.task?.cancel(); rec.el.remove(); this.slots.delete(id); }
    }
    if (state.selection && !doc.findObject(state.selection.objId)) select(null);
    else this.drawSelection();
    if (detail?.structural) this.onScroll();
  }

  createSlot(page) {
    const canvas = el('canvas.pcanvas');
    const text = el('div.textLayer');
    const ann = el('div.annotationLayer');
    const objs = el('div.objLayer');
    const hits = el('div.hitLayer');
    const ui = el('div.uiLayer');
    const inner = el('div.page', canvas, text, ann, objs, hits, ui);
    const label = el('div.page-num');
    const slot = el('div.slot', { dataset: { id: page.id } }, inner, label);
    ann.addEventListener('input', () => this.markFormDirty(page));
    ann.addEventListener('focusin', e => { if (isPhone() && e.target.matches(FIELD) && !e.target.readOnly) this.dockField(e.target); });
    ann.addEventListener('change', () => this.markFormDirty(page));
    return { page, el: slot, inner, canvas, text, ann, objs, hits, ui, label, visible: false, renderedScale: 0, key: `${page.src}:${page.index}` };
  }

  markFormDirty(page) {
    const rec = this.slots.get(page.id);
    const src = this.doc.source(rec?.page || page);
    if (src && !src.formDirty) { src.formDirty = true; }
    this.doc.touch('form', false);
  }

  layoutSlot(rec) {
    const { page } = rec;
    const s = this.scale;
    const disp = this.doc.displaySize(page);
    rec.el.style.width = `${disp.w * s}px`;
    rec.el.style.height = `${disp.h * s}px`;
    Object.assign(rec.inner.style, {
      width: `${page.w * s}px`, height: `${page.h * s}px`,
      transform: `translate(-50%, -50%) rotate(${page.rot || 0}deg)`,
    });
    rec.inner.style.setProperty('--scale-factor', s);
  }

  // ─── Rendering ──────────────────────────────────────────────────────────────

  queueRender(rec) {
    if (rec.queued) return;
    rec.queued = true;
    requestAnimationFrame(() => { rec.queued = false; this.renderSlot(rec); });
  }

  async renderSlot(rec) {
    if (!rec.visible || !this.doc) return;
    const dpr = window.devicePixelRatio || 1;
    let scale = this.scale * dpr;
    const px = rec.page.w * rec.page.h * scale * scale;
    if (px > MAX_CANVAS_PIXELS) scale = Math.sqrt(MAX_CANVAS_PIXELS / (rec.page.w * rec.page.h));
    if (Math.abs(rec.renderedScale - scale) < 0.001) return;
    rec.task?.cancel();
    const fresh = el('canvas.pcanvas');
    const doc = this.doc;
    try {
      const task = await renderPageCanvas(doc, rec.page, scale, fresh);
      rec.task = task;
      if (task) await task.promise;
      if (doc !== this.doc) return;
      rec.canvas.replaceWith(fresh);
      rec.canvas = fresh;
      rec.renderedScale = scale;
      rec.inner.classList.add('rendered');
      this.buildLayers(rec);
    } catch (err) {
      if (err?.name !== 'RenderingCancelledException') console.warn(err);
    }
  }

  release(rec) {
    if (!rec.renderedScale) return;
    rec.task?.cancel();
    rec.canvas.width = rec.canvas.height = 0;
    rec.renderedScale = 0;
    rec.inner.classList.remove('rendered');
  }

  async buildLayers(rec) {
    const src = this.doc.source(rec.page);
    if (!src) return;
    const lib = await pdfjs();
    const p = await src.pdf.getPage(rec.page.index + 1);
    const vp = p.getViewport({ scale: 1 });
    if (!rec.textBuilt) {
      rec.textBuilt = true;
      try {
        const layer = new lib.TextLayer({ textContentSource: p.streamTextContent({ includeMarkedContent: true, disableNormalization: true }), container: rec.text, viewport: vp });
        await layer.render();
        rec.text.append(el('div.endOfContent'));
      } catch (err) { console.warn('text layer', err); }
    }
    if (!rec.annBuilt) {
      rec.annBuilt = true;
      try {
        const annotations = await p.getAnnotations({ intent: 'display' });
        if (annotations.length) {
          const layer = new lib.AnnotationLayer({ div: rec.ann, accessibilityManager: null, annotationCanvasMap: null, annotationEditorUIManager: null, page: p, viewport: vp.clone({ dontFlip: true }) });
          await layer.render({
            annotations, viewport: vp.clone({ dontFlip: true }), div: rec.ann, page: p,
            linkService: linkService(this, src), downloadManager: null,
            annotationStorage: src.pdf.annotationStorage, renderForms: true, enableScripting: false,
            hasJSActions: false, fieldObjects: src.fields ?? (src.fields = await src.pdf.getFieldObjects().catch(() => null)),
          });
          if (rec.ann.querySelector('input,textarea,select')) this.doc.hasForm = true, emit('hasform');
        }
      } catch (err) { console.warn('annotation layer', err); }
    }
  }

  renderObjects(rec) {
    const { page } = rec;
    const editing = state.editingId;
    const docked = this.editing?.docked;
    if (docked) this.dockLook();
    const keep = editing && !docked ? rec.objs.querySelector(`.t-text[data-id="${editing}"]`) : null;
    const nodes = [];
    for (const o of page.objects) if (o.cover) nodes.push(renderCover(o));
    for (const o of page.objects) {
      if (keep && o.id === editing) {
        const fresh = renderObject(o, page, { assets: this.doc.assets });
        keep.style.cssText = fresh.style.cssText;
        nodes.push(keep);
      } else nodes.push(renderObject(o, page, { assets: this.doc.assets }));
    }
    if (docked) nodes.find(n => n.dataset.id === editing && n.matches('.t-text'))?.classList.add('docked');
    rec.objs.replaceChildren(...nodes);
    this.renderHits(rec);
    if (this.activeTool() === 'editText') this.renderEditTargets(rec);
  }

  refreshPage(pageId) {
    const rec = this.slots.get(pageId);
    if (rec) { this.renderObjects(rec); this.drawSelection(); }
  }

  // ─── Zoom & scrolling ───────────────────────────────────────────────────────

  get zoom() { return this.scale / CSS_UNITS; }

  setScale(scale, anchor) {
    scale = Math.max(0.1 * CSS_UNITS, Math.min(6.4 * CSS_UNITS, scale));
    if (Math.abs(scale - this.scale) < 1e-4) return;
    const root = this.root;
    const ay = anchor ? anchor.y : root.clientHeight / 2;
    const ax = anchor ? anchor.x : root.clientWidth / 2;
    // Remember which page point sits under the anchor
    const rec = this.slotAtY(ay) || [...this.slots.values()][this.current];
    let fx = 0.5, fy = 0, keep = false;
    if (rec) {
      const r = rec.el.getBoundingClientRect();
      const rr = root.getBoundingClientRect();
      if (r.height > 0 && r.width > 0) {
        fy = (rr.top + ay - r.top) / r.height;
        fx = (rr.left + ax - r.left) / r.width;
        keep = Number.isFinite(fx) && Number.isFinite(fy);
      }
    }
    this.scale = scale;
    for (const s of this.slots.values()) { this.layoutSlot(s); if (s.visible) this.queueRenderDebounced(s); }
    if (rec && keep) {
      const r = rec.el.getBoundingClientRect();
      const rr = root.getBoundingClientRect();
      root.scrollTop += (r.top + fy * r.height) - (rr.top + ay);
      root.scrollLeft += (r.left + fx * r.width) - (rr.left + ax);
    }
    this.drawSelection();
    emit('zoom', this.zoom);
  }

  queueRenderDebounced(rec) {
    clearTimeout(rec.zoomTimer);
    rec.zoomTimer = setTimeout(() => this.queueRender(rec), 160);
  }

  zoomTo(z, anchor) { this.mode = 'custom'; this.setScale(z * CSS_UNITS, anchor); }
  zoomStep(dir, anchor) {
    const z = this.zoom;
    const next = dir > 0 ? ZOOMS.find(v => v > z + 0.001) : [...ZOOMS].reverse().find(v => v < z - 0.001);
    if (next) this.zoomTo(next, anchor);
  }
  fit(mode) { this.mode = mode; this.applyFit(); }

  applyFit(keepPage = true) {
    if (!this.doc?.pages.length || this.root.clientWidth < 50) return;
    if (dock.isOpen && this.mode === 'fit-page') return;   // the page must not shrink while someone types
    const avail = this.root.clientWidth - (isPhone() ? 16 : PAD * 2 + 4);
    const availH = this.root.clientHeight - PAD * 2;
    const sizes = this.doc.pages.map(p => this.doc.displaySize(p));
    // Fit the most common page width, so a single landscape page does not shrink everything
    const widths = sizes.map(s => s.w).sort((a, b) => a - b);
    const maxW = widths[Math.floor(widths.length / 2)];
    let scale;
    if (this.mode === 'fit-page') {
      const s = sizes[this.current] || sizes[0];
      scale = Math.min(avail / s.w, availH / s.h);
    } else if (this.mode === 'actual') {
      scale = CSS_UNITS;
    } else {
      scale = Math.min(avail / maxW, 4 * CSS_UNITS);
    }
    const page = this.current;
    this.setScale(scale, { x: this.root.clientWidth / 2, y: 1 });
    if (keepPage && this.mode === 'fit-page') this.scrollToIndex(page, { behavior: 'instant' });
    this.centerHorizontally(page);
  }

  /** When a wider page makes the strip scroll sideways, keep the current page centred. */
  centerHorizontally(index = this.current) {
    const r = this.root;
    if (r.scrollWidth <= r.clientWidth + 1) return;
    const slot = this.slots.get(this.doc?.pages[index]?.id)?.el;
    if (!slot) { r.scrollLeft = (r.scrollWidth - r.clientWidth) / 2; return; }
    const rr = r.getBoundingClientRect(), sr = slot.getBoundingClientRect();
    r.scrollLeft += (sr.left + sr.width / 2) - (rr.left + rr.width / 2);
  }

  /** Two-finger pinch zooms the document around the fingers (phones and tablets). */
  initPinch(root) {
    let pinch = null, raf = 0;
    const mid = (a, b) => { const rr = root.getBoundingClientRect(); return { x: (a.clientX + b.clientX) / 2 - rr.left, y: (a.clientY + b.clientY) / 2 - rr.top }; };
    const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    root.addEventListener('touchstart', e => {
      if (e.touches.length !== 2 || !this.doc) return;
      e.preventDefault();
      // A second finger ends whatever the first one started (drawing, dragging)
      root.dispatchEvent(new PointerEvent('pointercancel', { pointerId: this.lastTouchPointer ?? 1, bubbles: true }));
      pinch = { d: dist(e.touches[0], e.touches[1]), scale: this.scale, anchor: mid(e.touches[0], e.touches[1]) };
    }, { passive: false });
    root.addEventListener('touchmove', e => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const d = dist(e.touches[0], e.touches[1]);
      const anchor = mid(e.touches[0], e.touches[1]);
      const target = pinch.scale * d / pinch.d;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        this.mode = 'custom';
        const dx = anchor.x - pinch.anchor.x, dy = anchor.y - pinch.anchor.y;
        this.root.scrollLeft -= dx; this.root.scrollTop -= dy;
        pinch.anchor = anchor;
        this.setScale(target, anchor);
      });
    }, { passive: false });
    const end = e => { if (pinch && e.touches.length < 2) pinch = null; };
    root.addEventListener('touchend', end);
    root.addEventListener('touchcancel', end);
    root.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') this.lastTouchPointer = e.pointerId; }, true);
  }

  onWheel(e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const rr = this.root.getBoundingClientRect();
    const anchor = { x: e.clientX - rr.left, y: e.clientY - rr.top };
    const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
    this.mode = 'custom';
    this.setScale(this.scale * factor, anchor);
  }

  slotAtY(y) {
    const rr = this.root.getBoundingClientRect();
    for (const rec of this.slots.values()) {
      const r = rec.el.getBoundingClientRect();
      if (r.top - GAP <= rr.top + y && r.bottom + GAP >= rr.top + y) return rec;
    }
    return null;
  }

  onScroll() {
    if (!this.doc) return;
    const rr = this.root.getBoundingClientRect();
    const probe = rr.top + Math.min(rr.height * 0.35, 200);
    let best = 0, bestDist = Infinity;
    for (const rec of this.slots.values()) {
      const r = rec.el.getBoundingClientRect();
      if (r.top <= probe && r.bottom >= probe) { best = rec.index; bestDist = 0; break; }
      const d = Math.min(Math.abs(r.top - probe), Math.abs(r.bottom - probe));
      if (d < bestDist) { bestDist = d; best = rec.index; }
    }
    if (best !== this.current) { this.current = best; emit('page', best); }
  }

  scrollToIndex(i, { behavior = 'auto', offset = 0 } = {}) {
    const page = this.doc?.pages[i];
    const rec = page && this.slots.get(page.id);
    if (!rec) return;
    const top = rec.el.offsetTop - PAD / 2 + offset * rec.el.offsetHeight;
    this.root.scrollTo({ top, behavior });
    this.current = i;
    emit('page', i);
  }

  scrollToRect(pageId, r) {
    const rec = this.slots.get(pageId);
    if (!rec) return;
    const top = rec.el.offsetTop + r.y * rec.el.offsetHeight - this.root.clientHeight * 0.3;
    this.root.scrollTo({ top, behavior: 'smooth' });
  }

  goToSourcePage(srcId, index) {
    const i = this.doc.pages.findIndex(p => p.src === srcId && p.index === index);
    if (i >= 0) this.scrollToIndex(i, { behavior: 'smooth' });
  }

  // ─── Coordinates ────────────────────────────────────────────────────────────

  /** Client point → page fractions in the page's own (unrotated-by-user) frame. */
  local(rec, clientX, clientY) {
    const r = rec.el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const dx = clientX - cx, dy = clientY - cy;
    const a = -(rec.page.rot || 0) * Math.PI / 180;
    const x = dx * Math.cos(a) - dy * Math.sin(a);
    const y = dx * Math.sin(a) + dy * Math.cos(a);
    const W = rec.page.w * this.scale, H = rec.page.h * this.scale;
    return { u: (x + W / 2) / W, v: (y + H / 2) / H };
  }

  /** Movement in client pixels → movement in page fractions. */
  localDelta(rec, dx, dy) {
    const a = -(rec.page.rot || 0) * Math.PI / 180;
    const x = dx * Math.cos(a) - dy * Math.sin(a);
    const y = dx * Math.sin(a) + dy * Math.cos(a);
    return { du: x / (rec.page.w * this.scale), dv: y / (rec.page.h * this.scale) };
  }

  // ─── Tools ──────────────────────────────────────────────────────────────────

  onToolChange() {
    this.root.dataset.tool = state.tool === 'shape' ? state.sub.shape : state.tool;
    if (state.tool !== 'select') this.finishEditing();
    this.clearHover();
    this.ghost?.remove(); this.ghost = null;
    for (const rec of this.slots.values()) if (rec.visible) this.renderEditTargets(rec);
  }

  activeTool() { return state.tool === 'shape' ? state.sub.shape : state.tool; }

  onPointerDown(e) {
    if (e.button === 1) return this.startPan(e);
    if (e.button !== 0) return;
    const rec = this.slotByEl(e.target);
    const tool = this.activeTool();
    if (this.spaceDown || tool === 'hand') return this.startPan(e);
    if (this.field && !e.target.matches(FIELD)) this.leaveField();
    if (state.editingId && !e.target.closest(`[data-id="${state.editingId}"]`)) this.finishEditing();
    if (!rec) { if (tool === 'select' && !e.target.closest('.obj')) select(null); return; }
    const p = this.local(rec, e.clientX, e.clientY);

    if (e.target.closest('.handle')) return this.startResize(e, rec, e.target.closest('.handle').dataset.h);

    switch (tool) {
      case 'select': {
        const objEl = e.target.closest('.obj');
        if (objEl) {
          if (state.editingId === objEl.dataset.id) return;
          e.preventDefault();
          const again = state.selection?.objId === objEl.dataset.id;
          select(rec.page.id, objEl.dataset.id);
          return this.startMove(e, rec, objEl.dataset.id, again);
        }
        if (e.target.closest('.annotationLayer a, .annotationLayer input, .annotationLayer textarea, .annotationLayer select, .annotationLayer button')) return;
        select(null);
        return;
      }
      case 'text': e.preventDefault(); return this.createText(rec, p);
      case 'editText': {
        e.preventDefault();
        const objEl = e.target.closest('.obj');
        if (objEl) {
          if (state.editingId === objEl.dataset.id) return;
          const again = state.selection?.objId === objEl.dataset.id;
          select(rec.page.id, objEl.dataset.id);
          return this.startMove(e, rec, objEl.dataset.id, again);
        }
        return this.editAt(e, rec, p);
      }
      case 'note': e.preventDefault(); return this.createNote(rec, p);
      case 'pen': e.preventDefault(); return this.startInk(e, rec, p);
      case 'rect': case 'ellipse': case 'line': case 'arrow': case 'whiteout': case 'redact':
      case 'link': case 'textField': case 'checkField': case 'radioField': case 'listField': case 'sigField':
        e.preventDefault(); return this.startShape(e, rec, p, tool);
      case 'highlight': case 'underline': case 'strike':
        if (e.target.closest('.textLayer span')) { this.textMarkTool = tool; return; }
        e.preventDefault();
        return this.startShape(e, rec, p, tool);
      case 'place': e.preventDefault(); return this.startPlace(e, rec, p);
    }
  }

  drag(e, { move: onMove, up: onUp, cursor }) {
    const target = e.target;
    const id = e.pointerId;
    try { this.root.setPointerCapture(id); } catch { /* ignore */ }
    if (cursor) document.body.style.cursor = cursor;
    let raf = 0, last = e;
    const mv = ev => {
      if (ev.pointerId !== id) return;
      last = ev;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; onMove(last); });
      this.autoScroll(ev);
    };
    const up = ev => {
      if (ev.pointerId !== id) return;
      cancelAnimationFrame(raf);
      if (last !== e) onMove(last);
      this.root.removeEventListener('pointermove', mv);
      this.root.removeEventListener('pointerup', up);
      this.root.removeEventListener('pointercancel', up);
      try { this.root.releasePointerCapture(id); } catch { /* ignore */ }
      document.body.style.cursor = '';
      clearInterval(this.scrollTimer); this.scrollTimer = 0;
      onUp(ev);
    };
    this.root.addEventListener('pointermove', mv);
    this.root.addEventListener('pointerup', up);
    this.root.addEventListener('pointercancel', up);
    void target;
  }

  autoScroll(ev) {
    const r = this.root.getBoundingClientRect();
    const edge = 30;
    let dy = 0;
    if (ev.clientY < r.top + edge) dy = -12; else if (ev.clientY > r.bottom - edge) dy = 12;
    clearInterval(this.scrollTimer);
    this.scrollTimer = dy ? setInterval(() => { this.root.scrollTop += dy; }, 16) : 0;
  }

  startPan(e) {
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY, st = this.root.scrollTop, sl = this.root.scrollLeft;
    this.root.classList.add('panning');
    this.drag(e, {
      move: ev => { this.root.scrollTop = st - (ev.clientY - sy); this.root.scrollLeft = sl - (ev.clientX - sx); },
      up: () => this.root.classList.remove('panning'),
    });
  }

  // Move a selected object
  startMove(e, rec, id, again = false) {
    const found = this.doc.findObject(id);
    if (!found) return;
    const { obj } = found;
    const before = this.doc.snapshot();
    const sx = e.clientX, sy = e.clientY;
    let moved = false, applied = { du: 0, dv: 0 };
    this.drag(e, {
      move: ev => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
        moved = true;
        const { du, dv } = this.localDelta(rec, ev.clientX - sx, ev.clientY - sy);
        let ddu = du, ddv = dv;
        if (ev.shiftKey) { if (Math.abs(du * rec.page.w) > Math.abs(dv * rec.page.h)) ddv = 0; else ddu = 0; }
        move(obj, ddu - applied.du, ddv - applied.dv);
        applied = { du: ddu, dv: ddv };
        this.renderObjects(rec); this.drawSelection();
      },
      up: () => {
        if (moved) this.doc.commitFrom('Move', before);
        // On phones a tap on selected text opens it, there is no double-click
        else if (again && isPhone() && obj.type === 'text') this.startEditing(id, before);
      },
    });
  }

  startResize(e, rec, handle) {
    e.preventDefault(); e.stopPropagation();
    const found = state.selection && this.doc.findObject(state.selection.objId);
    if (!found) return;
    const { obj } = found;
    const before = this.doc.snapshot();
    const start = structuredClone(obj);
    const b0 = bounds(start, rec.page);
    this.drag(e, {
      cursor: getComputedStyle(e.target).cursor,
      move: ev => {
        const p = this.local(rec, ev.clientX, ev.clientY);
        Object.assign(obj, structuredClone(start));
        if (handle === 'p1' || handle === 'p2') {
          let { u, v } = p;
          if (ev.shiftKey) ({ u, v } = snap45(handle === 'p1' ? [start.x2, start.y2] : [start.x1, start.y1], [u, v], rec.page));
          if (handle === 'p1') { obj.x1 = u; obj.y1 = v; } else { obj.x2 = u; obj.y2 = v; }
        } else {
          let x0 = b0.x, y0 = b0.y, x1 = b0.x + b0.w, y1 = b0.y + b0.h;
          if (handle.includes('w')) x0 = Math.min(p.u, x1 - 0.005);
          if (handle.includes('e')) x1 = Math.max(p.u, x0 + 0.005);
          if (handle.includes('n')) y0 = Math.min(p.v, y1 - 0.005);
          if (handle.includes('s')) y1 = Math.max(p.v, y0 + 0.005);
          const keep = KEEP_RATIO.has(obj.type) !== ev.shiftKey;
          if (obj.type === 'text' && obj.wrap && (handle === 'e' || handle === 'w')) {
            // Paragraph boxes: the side handles change the width and the text re-wraps
            y0 = b0.y; y1 = b0.y + b0.h;
          } else if (keep && handle.length === 2) {
            const ratio = (b0.h * rec.page.h) / (b0.w * rec.page.w);
            const wPt = (x1 - x0) * rec.page.w;
            const hFrac = (wPt * ratio) / rec.page.h;
            if (handle.includes('n')) y0 = y1 - hFrac; else y1 = y0 + hFrac;
          } else if (obj.type === 'text') {
            // Text scales with its height or width; keep proportions
            const k = handle === 'n' || handle === 's' ? (y1 - y0) / b0.h : (x1 - x0) / b0.w;
            if (handle.includes('w')) x0 = x1 - b0.w * k; else x1 = x0 + b0.w * k;
            if (handle.includes('n')) y0 = y1 - b0.h * k; else y1 = y0 + b0.h * k;
          }
          reshape(obj, b0, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
          if (obj.type === 'text') fitText(obj, rec.page);
        }
        this.renderObjects(rec); this.drawSelection();
        emit('objchange', obj);
      },
      up: () => this.doc.commitFrom('Resize', before),
    });
  }

  // Shapes, whiteout, redaction, area highlights
  /** Next free name for a new form field, e.g. "Text 3". */
  fieldName(kind) {
    const base = { text: 'Text', check: 'Checkbox', sig: 'Signature', select: 'List', radio: 'Choice' }[kind];
    const used = new Set(this.doc.pages.flatMap(pg => pg.objects.filter(o => o.type === 'field').map(o => o.name)));
    let n = 1;
    while (used.has(`${base} ${n}`)) n++;
    return `${base} ${n}`;
  }

  /** A new option joins the group of the one placed or selected last. */
  nextRadio() {
    const all = this.doc.pages.flatMap(pg => pg.objects.filter(o => o.kind === 'radio'));
    const last = all.find(o => o.id === state.selection?.objId) || all[all.length - 1];
    const name = last ? last.name : this.fieldName('radio'), used = all.filter(o => o.name === name).map(o => o.value);
    let n = used.length + 1;
    while (used.includes(`${t('Option')} ${n}`)) n++;
    return { name, value: `${t('Option')} ${n}` };
  }

  startShape(e, rec, p, tool) {
    const opts = state.opts[tool] || {};
    const page = rec.page;
    const FIELD = { textField: 'text', checkField: 'check', sigField: 'sig', listField: 'select', radioField: 'radio' };
    const o = { id: uid(), type: FIELD[tool] ? 'field' : tool };
    if (FIELD[tool]) Object.assign(o, { kind: FIELD[tool], name: this.fieldName(FIELD[tool]) });
    if (tool === 'listField') o.options = [1, 2, 3].map(n => `${t('Option')} ${n}`);
    if (tool === 'radioField') Object.assign(o, this.nextRadio());
    const line = tool === 'line' || tool === 'arrow';
    if (line) Object.assign(o, { x1: p.u, y1: p.v, x2: p.u, y2: p.v, stroke: opts.stroke, width: opts.width, opacity: opts.opacity });
    else if (tool === 'highlight' || tool === 'underline' || tool === 'strike') Object.assign(o, { rects: [{ x: p.u, y: p.v, w: 0, h: 0 }], color: opts.color, opacity: opts.opacity });
    else Object.assign(o, { x: p.u, y: p.v, w: 0, h: 0 });
    if (tool === 'rect' || tool === 'ellipse') Object.assign(o, { stroke: opts.stroke, fill: opts.fill, width: opts.width, opacity: opts.opacity });
    if (tool === 'whiteout') o.fill = opts.fill || '#ffffff';
    page.objects.push(o);
    const sx = e.clientX, sy = e.clientY;
    let dragged = false;
    this.drag(e, {
      cursor: 'crosshair',
      move: ev => {
        if (!dragged && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
        dragged = true;
        let q = this.local(rec, ev.clientX, ev.clientY);
        q = { u: clamp01(q.u), v: clamp01(q.v) };
        if (line) {
          if (ev.shiftKey) q = snap45([p.u, p.v], [q.u, q.v], page);
          o.x2 = q.u; o.y2 = q.v;
        } else {
          let w = q.u - p.u, h = q.v - p.v;
          if (ev.shiftKey && (tool === 'rect' || tool === 'ellipse')) {
            const s = Math.max(Math.abs(w * page.w), Math.abs(h * page.h));
            w = Math.sign(w || 1) * s / page.w; h = Math.sign(h || 1) * s / page.h;
          }
          const r = { x: Math.min(p.u, p.u + w), y: Math.min(p.v, p.v + h), w: Math.abs(w), h: Math.abs(h) };
          if (o.rects) o.rects = [r]; else Object.assign(o, r);
        }
        this.renderObjects(rec);
      },
      up: () => {
        page.objects.pop();
        const DEFAULT_SIZE = { rect: [100, 60], ellipse: [100, 60], link: [120, 16], textField: [170, 22], listField: [170, 22], checkField: [14, 14], sigField: [180, 50] };
        if (tool === 'checkField' || tool === 'radioField') {
          // Checkboxes and options are always square
          const s = dragged ? Math.max(10, Math.min(o.w * page.w, o.h * page.h)) : 14;
          const cx = dragged ? o.x : p.u - 7 / page.w, cy = dragged ? o.y : p.v - 7 / page.h;
          Object.assign(o, { x: cx, y: cy, w: s / page.w, h: s / page.h });
        } else if (!dragged || o.w * page.w < 4 || o.h * page.h < 4) {
          const d = DEFAULT_SIZE[tool];
          if (!d) { this.renderObjects(rec); return; }
          Object.assign(o, { x: p.u - (tool === 'link' || tool === 'textField' || tool === 'listField' || tool === 'sigField' ? 0 : d[0] / 2 / page.w), y: p.v - d[1] / 2 / page.h, w: d[0] / page.w, h: d[1] / page.h });
        }
        if (tool === 'link') {
          this.renderObjects(rec);
          emit('newlink', { o, page, done: ok => { if (ok) { this.doc.change('Add link', () => page.objects.push(o)); select(page.id, o.id); } else this.renderObjects(rec); } });
          return;
        }
        if (o.type === 'field') {
          this.doc.change('Add form field', () => page.objects.push(o));
          select(page.id, o.id);
          return;
        }
        if (o.rects && tool !== 'highlight') { const r = o.rects[0]; o.rects = [{ ...r, y: r.y + r.h * 0.0 }]; }
        this.doc.change(`Add ${describe(o).toLowerCase()}`, () => page.objects.push(o));
        if (['rect', 'ellipse', 'line', 'arrow'].includes(tool) && !this.sticky) { select(page.id, o.id); }
      },
    });
  }

  startInk(e, rec, p) {
    const opts = state.opts.pen;
    const page = rec.page;
    const o = { id: uid(), type: 'ink', points: [[p.u, p.v]], stroke: opts.stroke, width: opts.width, opacity: opts.opacity };
    page.objects.push(o);
    const pts = o.points;
    const minDist = 0.6;
    const addPoint = ev => {
      const events = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
      for (const ce of events.length ? events : [ev]) {
        const q = this.local(rec, ce.clientX, ce.clientY);
        const last = pts[pts.length - 1];
        if (Math.hypot((q.u - last[0]) * page.w, (q.v - last[1]) * page.h) >= minDist) pts.push([q.u, q.v]);
      }
    };
    // Draw live without waiting for the drag helper's frame throttling
    const id = e.pointerId;
    const mv = ev => { if (ev.pointerId === id) { addPoint(ev); this.renderObjects(rec); } };
    this.root.addEventListener('pointermove', mv);
    this.drag(e, {
      cursor: 'crosshair',
      move: () => {},
      up: () => {
        this.root.removeEventListener('pointermove', mv);
        page.objects.pop();
        o.points = simplify(pts, page, 0.35);
        if (o.points.length === 1) o.points.push([o.points[0][0] + 0.0001, o.points[0][1]]);
        this.doc.change('Draw', () => page.objects.push(o));
      },
    });
  }

  createText(rec, p) {
    const opts = state.opts.text;
    const page = rec.page;
    const before = this.doc.snapshot();
    const o = { id: uid(), type: 'text', text: '', x: p.u, y: p.v - (opts.size * 0.6) / page.h, w: 0, h: 0, ...opts };
    const m = measureText({ ...o, text: 'M' });
    o.w = m.w / page.w; o.h = m.h / page.h;
    page.objects.push(o);
    this.renderObjects(rec);
    select(page.id, o.id);
    this.startEditing(o.id, before, true);
    setTool('select');
  }

  /** What the Edit tool can grab on a page: paragraphs of the page's own text and its images. */
  async editTargets(rec) {
    const page = rec.page;
    const src = this.doc.source(page);
    if (!src) return { blocks: [], images: [] };
    const [info, imgs] = await Promise.all([pageText(this.doc, page), pageImages(src, page.index)]);
    const taken = page.objects.filter(o => o.source);
    const blocks = info.blocks.filter(b => !taken.some(o => o.source === 'text' && o.cover && overlaps(o.cover, b.frac) && Math.abs(o.cover.y - b.frac.y) < b.frac.h));
    const images = imgs.filter(im => !taken.some(o => typeof o.source === 'object' && o.source.name === im.name && o.source.n === im.n));
    return { info, blocks, images };
  }

  /** In Edit mode, outline everything that can be edited, the way desktop PDF editors do. */
  async renderEditTargets(rec) {
    rec.ui.querySelector('.edit-targets')?.remove();
    if (this.activeTool() !== 'editText' || !this.doc) return;
    const token = (rec.etToken = (rec.etToken || 0) + 1);
    const { blocks, images } = await this.editTargets(rec);
    if (token !== rec.etToken || this.activeTool() !== 'editText') return;
    rec.ui.querySelector('.edit-targets')?.remove();
    const box = el('div.edit-targets');
    const add = (cls, r) => box.append(el(`div.${cls}`, { style: { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` } }));
    for (const im of images) add('et-image', im.frac);
    for (const b of blocks) add('et-text', b.frac);
    rec.ui.prepend(box);
  }

  /** A page without text, but with a picture or drawing on it. */
  async isScan(page) {
    const src = this.doc?.source(page);
    if (!src || (await pageText(this.doc, page)).items.length) return false;
    const { OPS } = await pdfjs();
    const { fnArray } = await (await src.pdf.getPage(page.index + 1)).getOperatorList();
    return fnArray.some(f => f === OPS.paintImageXObject || f === OPS.paintImageMaskXObject || f === OPS.paintInlineImageXObject);
  }

  hintScan() {
    toast(t('This page is a scan: a picture without text. Recognise the text first, then you can edit it.'), { timeout: 8000, action: { label: t('Recognise text'), run: () => emit('runtool', 'ocr') } });
  }

  async targetAt(rec, p) {
    const { info, blocks, images } = await this.editTargets(rec);
    const block = blocks.find(b => inRect(b.frac, p));
    if (block) return { block, info };
    // Smallest image under the pointer wins
    const im = images.filter(i => inRect(i.frac, p, 0)).sort((a, b) => a.frac.w * a.frac.h - b.frac.w * b.frac.h)[0];
    return im ? { image: im } : null;
  }

  async editAt(e, rec, p) {
    const hit = await this.targetAt(rec, p);
    if (!hit) {
      if (await this.isScan(rec.page)) this.hintScan(); else toast(t('Click on text or an image to edit it.'));
      return;
    }
    if (hit.block) return this.editBlock(rec, hit.block, hit.info, { x: e.clientX, y: e.clientY });
    return this.grabImage(e, rec, hit.image);
  }

  /** Turn a paragraph of the page's own text into an editable text box at exactly the same place. */
  async editBlock(rec, block, info, caret) {
    const page = rec.page;
    const o = await this.textFromBlock(rec, block, info);
    if (!o || state.editingId) return;
    if ((await missingLetters(o)).length) { toast(t('This text uses letters that cannot be typed here. You can cover it with Whiteout and add new text.')); return; }
    const before = this.doc.snapshot();
    page.objects.push(o);
    this.renderObjects(rec);
    select(page.id, o.id);
    this.startEditing(o.id, before, false, false, { fresh: true, caret });
  }

  /** The page with a picture of it to read colours from, also when it is not on the screen. */
  async painted(page) {
    const rec = this.slots.get(page.id);
    if (rec?.renderedScale) return rec;
    const canvas = document.createElement('canvas');
    await (await renderPageCanvas(this.doc, page, 1, canvas))?.promise;
    return { page, canvas };
  }

  /** A text object that looks exactly like a paragraph of the page and replaces it. */
  async textFromBlock(rec, block, info) {
    const page = rec.page, pad = 1.2;
    const { bg, right, flows, starts, slack = 0, ...rich } = await richBlock(this.doc.source(page), page.index, info, block, rec.canvas);
    if (!rich.text) return null;
    const size = Math.round(block.size * 100) / 100;
    const lh = block.lines.length > 1 ? Math.round(Math.max(0.8, Math.min(2.5, block.gap / block.size)) * 1000) / 1000 : undefined;
    const o = {
      id: uid(), type: 'text', source: 'text', ...rich, origText: rich.text, size,
      x: block.frac.x, y: 0, w: 0, h: 0, cut: cutRects(block, page.w, page.h),
      cover: {
        x: block.frac.x - pad / page.w, y: (block.top - pad) / page.h,
        w: block.frac.w + 2 * pad / page.w, h: (block.base - block.top + block.size * 0.28 + 2 * pad) / page.h, fill: bg,
      },
    };
    const { styles, font, bold, italic, color, bl, ws, ls } = o;
    o.original = structuredClone({ styles, font, bold, italic, color, bl, ws, ls });
    if (lh) o.lh = lh;
    o.y = (block.lines[0].base - size * o.bl - ((lh || LINE_HEIGHT) - LINE_HEIGHT) * size / 2) / page.h;
    if (flows || (block.lines.length > 1 && o.align === 'center')) {
      o.wrap = true;
      o.x -= slack / page.w;
      o.w = (right ? (right - block.x0) / page.w : block.frac.w) + (0.3 + 2 * slack) / page.w;
      // Widths can differ a little, more so in a substitute font: rather let the box grow than break lines differently
      const step = o.styles[0].face ? 1.006 : 1.02, w = o.w, same = () => { fitText(o, page); return o.brk.join() === starts.join(); };
      let ok = same();
      for (let k = 0; k < 8 && !ok && o.x + o.w * step < 1; k++) { o.w *= step; ok = same(); }
      if (!ok && o.brk.length <= starts.length) { o.w = w; if (!same() && o.brk.length > starts.length) o.w = w * step ** 8; }
    } else if (o.align !== 'left') o.w = block.frac.w;
    fitText(o, page);
    return o;
  }

  /** Lift one of the page's own images so it can be moved, resized or deleted. */
  async grabImage(e, rec, im) {
    const page = rec.page;
    const asset = await cropAsset(this.doc, rec.canvas, im.frac);
    const bg = sampleColors(rec.canvas, im.frac).bg;
    const pu = 0.6 / page.w, pv = 0.6 / page.h;
    const f = im.frac;
    const o = {
      id: uid(), type: 'image', asset, source: { name: im.name, n: im.n },
      x: f.x, y: f.y, w: f.w, h: f.h,
      cover: { x: f.x - pu, y: f.y - pv, w: f.w + 2 * pu, h: f.h + 2 * pv, fill: bg },
    };
    this.doc.change('Edit image', () => page.objects.push(o));
    select(page.id, o.id);
    const r2 = this.slots.get(page.id);
    if (r2) this.startMove(e, r2, o.id);
  }

  createNote(rec, p) {
    const page = rec.page;
    const o = { id: uid(), type: 'note', x: p.u - 11 / page.w, y: p.v - 11 / page.h, text: '', color: state.opts.note.color, author: state.author, date: Date.now() };
    this.doc.change('Add note', () => page.objects.push(o));
    select(page.id, o.id);
    setTool('select');
    requestAnimationFrame(() => emit('editnote', o.id));
  }

  // Images, signatures and stamps waiting to be placed
  startPlace(e, rec, p) {
    const pend = state.pending;
    if (!pend) return;
    const page = rec.page;
    const sx = e.clientX, sy = e.clientY;
    const ratio = pend.h / pend.w;
    const o = { id: uid(), ...pend.obj };
    let dragged = false;
    this.ghost?.remove(); this.ghost = null;
    page.objects.push(o);
    const setBox = (w, h, cx, cy) => { Object.assign(o, { x: cx - w / 2, y: cy - h / 2, w, h }); };
    setBox(pend.w / page.w, pend.h / page.h, p.u, p.v);
    this.renderObjects(rec);
    this.drag(e, {
      cursor: 'crosshair',
      move: ev => {
        if (!dragged && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        dragged = true;
        const q = this.local(rec, ev.clientX, ev.clientY);
        const wPt = Math.max(8, Math.abs(q.u - p.u) * page.w);
        const hPt = ev.shiftKey ? Math.max(8, Math.abs(q.v - p.v) * page.h) : wPt * ratio;
        o.x = Math.min(p.u, q.u); o.w = wPt / page.w;
        o.h = hPt / page.h; o.y = q.v < p.v ? p.v - o.h : p.v;
        this.renderObjects(rec);
      },
      up: () => {
        page.objects.pop();
        // keep it on the page
        o.x = Math.max(0, Math.min(1 - o.w, o.x)); o.y = Math.max(0, Math.min(1 - o.h, o.y));
        this.doc.change(`Add ${describe(o).toLowerCase()}`, () => page.objects.push(o));
        if (!pend.repeat) setTool('select');
        select(page.id, o.id);
      },
    });
  }

  // ─── Hover feedback ─────────────────────────────────────────────────────────

  async onHover(e) {
    const tool = this.activeTool();
    this.lastPoint = { x: e.clientX, y: e.clientY, target: e.target };
    if (tool === 'place' && state.pending) return this.moveGhost(e);
    if (tool !== 'editText') return;
    const rec = this.slotByEl(e.target);
    if (!rec || e.target.closest('.obj')) return this.clearHover();
    const p = this.local(rec, e.clientX, e.clientY);
    const hit = await this.targetAt(rec, p);
    const r = hit?.block?.frac || hit?.image?.frac;
    if (this.hoverBox && this.hoverBox.dataset.key === JSON.stringify(r)) return;
    this.clearHover();
    if (!r) { this.root.style.cursor = ''; return; }
    const box = el(`div.hover-line${hit.image ? '.img' : ''}`, { dataset: { key: JSON.stringify(r) } });
    Object.assign(box.style, { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
    rec.ui.append(box);
    this.hoverBox = box;
  }

  clearHover() { this.hoverBox?.remove(); this.hoverBox = null; }

  moveGhost(e) {
    const rec = this.slotByEl(e.target);
    const pend = state.pending;
    if (!rec) { this.ghost?.remove(); this.ghost = null; return; }
    const page = rec.page;
    const p = this.local(rec, e.clientX, e.clientY);
    const o = { id: 'ghost', ...pend.obj, x: p.u - pend.w / page.w / 2, y: p.v - pend.h / page.h / 2, w: pend.w / page.w, h: pend.h / page.h };
    const node = renderObject(o, page, { assets: this.doc.assets });
    node.classList.add('ghost');
    if (this.ghost?.parentNode !== rec.ui) { this.ghost?.remove(); }
    if (this.ghost) this.ghost.replaceWith(node); else rec.ui.append(node);
    this.ghost = node;
  }

  // ─── Text selection → highlight / underline / strikeout ─────────────────────

  selectionRects() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return [];
    const out = new Map();
    for (let r = 0; r < sel.rangeCount; r++) {
      const range = sel.getRangeAt(r);
      const rects = [...range.getClientRects()].filter(x => x.width > 0.5 && x.height > 0.5);
      for (const rec of this.slots.values()) {
        if (!rec.visible) continue;
        const pr = rec.text.getBoundingClientRect();
        for (const cr of rects) {
          const cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;
          if (cx < pr.left || cx > pr.right || cy < pr.top || cy > pr.bottom) continue;
          // Only spans inside this page's text layer
          const a = this.local(rec, cr.left, cr.top), b = this.local(rec, cr.right, cr.bottom);
          const box = { x: Math.min(a.u, b.u), y: Math.min(a.v, b.v), w: Math.abs(b.u - a.u), h: Math.abs(b.v - a.v) };
          (out.get(rec) || out.set(rec, []).get(rec)).push(box);
        }
      }
    }
    for (const [rec, list] of out) out.set(rec, mergeRects(list, rec.page));
    return [...out.entries()];
  }

  markSelection(type) {
    const groups = this.selectionRects();
    if (!groups.length) return false;
    const opts = state.opts[type] || {};
    const created = [];
    this.doc.change(type === 'redact' ? 'Mark for redaction' : `Add ${type}`, () => {
      for (const [rec, rects] of groups) {
        if (type === 'redact') {
          for (const r of rects) { const o = { id: uid(), type: 'redact', x: r.x, y: r.y, w: r.w, h: r.h }; rec.page.objects.push(o); created.push([rec, o]); }
        } else {
          const o = { id: uid(), type, rects, color: opts.color, opacity: type === 'highlight' ? opts.opacity : undefined };
          rec.page.objects.push(o);
          created.push([rec, o]);
        }
      }
    });
    getSelection().removeAllRanges();
    this.hideSelectionPopup();
    return created;
  }

  onTextSelectionEnd(e) {
    const tool = this.textMarkTool;
    this.textMarkTool = null;
    if (tool && ['highlight', 'underline', 'strike'].includes(this.activeTool())) {
      setTimeout(() => this.markSelection(tool), 0);
      return;
    }
    if (this.activeTool() === 'select' && e.target.closest?.('.textLayer')) setTimeout(() => this.showSelectionPopup(), 0);
  }

  onSelectionChange() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed) this.hideSelectionPopup();
  }

  showSelectionPopup() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (!this.root.contains(range.commonAncestorContainer)) return;
    const rects = [...range.getClientRects()].filter(r => r.width > 0);
    if (!rects.length) return;
    this.hideSelectionPopup();
    const last = rects[rects.length - 1];
    const btn = (ic, tip, fn) => el('button.icon-btn', { 'data-tip': tip, html: iconHtml(ic), onpointerdown: ev => ev.preventDefault(), onclick: fn });
    const pop = el('div.sel-pop',
      btn('highlight', 'Highlight', () => this.markSelection('highlight')),
      btn('underline', 'Underline', () => this.markSelection('underline')),
      btn('strike', 'Strikethrough', () => this.markSelection('strike')),
      btn('redact', 'Mark for redaction', () => this.markSelection('redact')),
      el('div.sep'),
      btn('copy', 'Copy text', () => { navigator.clipboard?.writeText(sel.toString().replace(/\s+\n/g, '\n')); toast(t('Copied')); this.hideSelectionPopup(); }),
    );
    document.body.append(pop);
    const pr = pop.getBoundingClientRect();
    const first = rects[0];
    let x = (rects.length > 1 ? first.left : (first.left + last.right) / 2) - pr.width / 2, y = first.top - pr.height - 8;
    if (y < this.root.getBoundingClientRect().top + 4) y = last.bottom + 8;
    pop.style.left = `${Math.max(8, Math.min(innerWidth - pr.width - 8, x))}px`;
    pop.style.top = `${y}px`;
    this.selPop = pop;
  }

  hideSelectionPopup() { this.selPop?.remove(); this.selPop = null; }

  // ─── Text editing ───────────────────────────────────────────────────────────

  async onDblClick(e) {
    const objEl = e.target.closest('.obj');
    const tool = this.activeTool();
    if (!objEl && tool === 'select' && !e.target.closest('.annotationLayer input, .annotationLayer textarea, .annotationLayer select')) {
      const rec = this.slotByEl(e.target);
      if (!rec) return;
      const p = this.local(rec, e.clientX, e.clientY);
      const hit = await this.targetAt(rec, p);
      if (hit?.block) { getSelection()?.removeAllRanges(); this.editBlock(rec, hit.block, hit.info, { x: e.clientX, y: e.clientY }); }
      return;
    }
    if (!objEl || (tool !== 'select' && tool !== 'editText')) return;
    const found = this.doc.findObject(objEl.dataset.id);
    if (!found) return;
    if (found.obj.type === 'text') this.startEditing(found.obj.id, this.doc.snapshot(), false, true);
    else if (found.obj.type === 'note') emit('editnote', found.obj.id);
  }

  startEditing(id, before, isNew, selectAll = false, { fresh = false, caret = null } = {}) {
    this.finishEditing();
    const found = this.doc.findObject(id);
    if (!found) return;
    const rec = this.slots.get(found.page.id);
    state.editingId = id;
    emit('editing', id);
    const node = rec.objs.querySelector(`.t-text[data-id="${id}"]`);
    if (isPhone()) return this.editDocked({ id, before, isNew, fresh, ...found }, rec, node, selectAll, caret);
    const content = node.querySelector('.text-content');
    node.classList.add('editing');
    content.contentEditable = 'plaintext-only';
    if (content.contentEditable !== 'plaintext-only') content.contentEditable = 'true';
    content.spellcheck = false;
    content.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(content);
    if (!selectAll) range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    if (caret) {
      // Put the caret where the user clicked
      this.clearHover();
      const at = document.caretPositionFromPoint?.(caret.x, caret.y);
      const r2 = at ? Object.assign(document.createRange(), {}) : document.caretRangeFromPoint?.(caret.x, caret.y);
      if (at) { r2.setStart(at.offsetNode, at.offset); r2.collapse(true); }
      if (r2 && content.contains(r2.startContainer)) { getSelection().removeAllRanges(); getSelection().addRange(r2); }
    }
    const { obj, page } = found;
    const onInput = () => {
      if (obj.runs) readRuns(content, obj);
      else obj.text = content.innerText.replace(/\n$/, '');
      fitText(obj, page);
      if (!obj.wrap) { node.style.width = 'max-content'; node.style.left = `${obj.x * 100}%`; }
      this.drawSelection();
      this.doc.dirty = true;
      emit('typing', this.doc); // the draft for a crash must not wait until the box is left
    };
    const onKey = ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); this.finishEditing(); }
      if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); this.finishEditing(); }
    };
    const onPaste = ev => {
      ev.preventDefault();
      const text = ev.clipboardData.getData('text/plain');
      document.execCommand('insertText', false, text);
    };
    content.addEventListener('input', onInput);
    content.addEventListener('keydown', onKey);
    content.addEventListener('paste', onPaste);
    this.editing = { id, before, isNew, fresh, content, node, cleanup: () => {
      content.removeEventListener('input', onInput);
      content.removeEventListener('keydown', onKey);
      content.removeEventListener('paste', onPaste);
    } };
    this.drawSelection();
  }

  // ─── Phones: one field at a readable size above the keyboard ───────────────

  /** Text of the page is typed in the dock; the page shows the result while typing. */
  editDocked({ id, before, isNew, fresh, obj, page }, rec, node, selectAll, caret) {
    // The caret goes where the page was tapped
    let at = null;
    if (caret) {
      this.clearHover();
      node.classList.add('editing');
      const c = caretAt(caret.x, caret.y), box = node.querySelector('.text-content');
      if (c && box.contains(c.node)) { const r = document.createRange(); r.selectNodeContents(box); r.setEnd(c.node, c.offset); at = r.toString().length; }
      node.classList.remove('editing');
    }
    const content = renderObject(obj, page, { assets: this.doc.assets }).querySelector('.text-content');
    content.contentEditable = 'plaintext-only';
    if (content.contentEditable !== 'plaintext-only') content.contentEditable = 'true';
    content.spellcheck = false;
    content.setAttribute('role', 'textbox');
    content.setAttribute('aria-multiline', 'true');
    content.setAttribute('aria-label', pt('Edit text'));
    content.addEventListener('input', () => {
      if (obj.runs) readRuns(content, obj); else obj.text = content.innerText.replace(/\n$/, '');
      fitText(obj, page);
      this.renderObjects(rec); this.drawSelection();
      this.doc.dirty = true;
      emit('typing', this.doc);
    });
    content.addEventListener('paste', ev => { ev.preventDefault(); document.execCommand('insertText', false, ev.clipboardData.getData('text/plain')); });
    content.addEventListener('keydown', ev => { if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey))) { ev.preventDefault(); this.finishEditing(); } });
    this.leaveField();
    this.editing = { id, before, isNew, fresh, content, obj, docked: true, cleanup: () => dock.close() };
    this.dockLook();
    dock.open({ label: pt(isNew ? 'Text' : 'Edit text'), node: content, done: () => this.finishEditing() });
    content.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(content);
    if (at !== null) {
      const walk = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
      for (let n, left = at; (n = walk.nextNode()); left -= n.length) if (left <= n.length) { range.setStart(n, left); range.collapse(true); break; }
    } else if (!selectAll) range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    this.renderObjects(rec); this.drawSelection();
    requestAnimationFrame(() => bringIntoView(this.root, rec.ui.querySelector('.sel')));
  }

  /** The letters of the page, large enough to read, on a ground they can be read on. */
  dockLook() {
    const { content, obj } = this.editing;
    const { style } = renderObject(obj, { w: 1000, h: 1000 }), s = content.style, main = obj.styles?.[0] || obj;
    if (!obj.runs) s.fontFamily = style.fontFamily;
    s.setProperty('--scale-factor', String(17 / obj.size));
    Object.assign(s, { fontSize: style.fontSize, fontWeight: style.fontWeight, fontStyle: style.fontStyle, lineHeight: '1.4', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', textIndent: '', paddingLeft: '' });
    const n = parseInt(/^#[\da-f]{6}$/i.test(main.color) ? main.color.slice(1) : '0', 16), light = ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) > 170;
    const ground = obj.fill && obj.fill !== 'transparent' ? obj.fill : obj.cover?.fill;
    s.color = s.caretColor = main.color || '#000';
    s.background = ground || (light ? '#3a3a40' : '#fff');
  }

  /** A field of a PDF form: its text is typed in the dock and written back at once. */
  dockField(field) {
    if (this.field?.field === field) return;
    this.finishEditing();
    const multi = field.localName === 'textarea';
    const input = el(multi ? 'textarea' : 'input', { type: multi ? null : field.type === 'password' ? 'password' : 'text', rows: multi ? 2 : null, autocomplete: 'off', enterkeyhint: multi ? null : 'next' });
    const name = field.title || field.getAttribute('aria-label') || field.name?.split('.').pop().replace(/\[\d+\]/g, '').replace(/_+/g, ' ').trim() || pt('Form field');
    input.value = field.value;
    input.setAttribute('aria-label', name);
    if (field.maxLength > 0) input.maxLength = field.maxLength;
    if (field.inputMode) input.inputMode = field.inputMode;
    this.field?.field.classList.remove('docked');
    const was = input.value, put = type => field.dispatchEvent(new Event(type, { bubbles: true }));
    this.field = { field, done: () => { if (field.isConnected && input.value !== was) put('change'); } };
    field.classList.add('docked');
    input.addEventListener('input', () => { if (field.isConnected) { field.value = input.value; put('input'); } });
    input.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); this.leaveField(); }
      if (e.key === 'Enter' && !multi && !e.isComposing) { e.preventDefault(); this.nextField(1); }
    });
    dock.open({ label: name, node: input, prev: () => this.nextField(-1), next: () => this.nextField(1), done: () => this.leaveField() });
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    requestAnimationFrame(() => bringIntoView(this.root, field));
  }

  nextField(step) {
    const all = [...this.slots.values()].flatMap(r => [...r.ann.querySelectorAll(FIELD)]).filter(f => !f.readOnly && !f.disabled && f.getClientRects().length);
    const next = all[all.indexOf(this.field?.field) + step];
    if (!next) return this.leaveField();
    this.field.done();
    this.dockField(next);
  }

  leaveField() {
    const f = this.field;
    if (!f) return;
    this.field = null;
    f.field.classList.remove('docked');
    f.done();
    dock.close();
  }

  /** Small boxes of a form are hard to hit with a finger: a tap close by counts. */
  onTapNear(e) {
    if (!isPhone() || this.activeTool() !== 'select' || e.target.closest('.obj, .handle, .annotationLayer :is(a, input, textarea, select, button)')) return;
    const rec = this.slotByEl(e.target);
    if (!rec) return;
    let best = null, min = 16;
    for (const f of rec.ann.querySelectorAll('input, textarea, select')) {
      const r = f.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom));
      if (r.width && d < min && !f.disabled) { min = d; best = f; }
    }
    if (!best) return;
    if (/^(checkbox|radio)$/.test(best.type)) best.click(); else best.focus({ preventScroll: true });
  }

  finishEditing() {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    state.editingId = null;
    ed.cleanup();
    if (!ed.docked) {
      ed.content.contentEditable = 'false';
      ed.node.classList.remove('editing');
    }
    getSelection()?.removeAllRanges();
    const found = this.doc?.findObject(ed.id);
    if (found) {
      const { obj, page } = found;
      trimEnd(obj);
      if (ed.fresh && obj.source === 'text' && obj.text === obj.origText) {
        // Clicked into the page's text but changed nothing: leave the page as it was
        page.objects.splice(page.objects.indexOf(obj), 1);
        this.refreshPage(page.id);
        select(null);
      } else if (!obj.text && !obj.cover) {
        page.objects.splice(page.objects.indexOf(obj), 1);
        if (!ed.isNew) this.doc.commitFrom('Delete text', ed.before);
        else this.refreshPage(page.id);
        select(null);
      } else {
        const prev = JSON.stringify(ed.before.pages.find(p => p.id === page.id)?.objects.find(o => o.id === obj.id));
        if (ed.isNew || prev !== JSON.stringify(obj)) this.doc.commitFrom(ed.isNew ? 'Add text' : 'Edit text', ed.before);
        else this.refreshPage(page.id);
      }
      missingLetters(obj).then(list => { if (list.length) toast(t('These letters cannot be saved in a PDF here: {list}', { list: list.slice(0, 8).join(' ') }), { kind: 'warn' }); });
    }
    emit('editing', null);
  }

  // ─── Selection box ──────────────────────────────────────────────────────────

  drawSelection() {
    for (const rec of this.slots.values()) rec.ui.querySelectorAll('.sel').forEach(n => n.remove());
    const s = state.selection;
    if (!s || !this.doc) return;
    const found = this.doc.findObject(s.objId);
    if (!found) return;
    const rec = this.slots.get(found.page.id);
    if (!rec) return;
    const { obj } = found;
    const b = bounds(obj, rec.page);
    const box = el('div.sel');
    if (obj.type === 'text') {
      const node = rec.objs.querySelector(`.t-text[data-id="${obj.id}"]`);
      if (node) { b.w = node.offsetWidth / (rec.page.w * this.scale); b.h = node.offsetHeight / (rec.page.h * this.scale); }
    }
    Object.assign(box.style, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
    if (state.editingId === obj.id) box.classList.add('editing');
    if (obj.type === 'line' || obj.type === 'arrow') {
      box.classList.add('line');
      for (const [h, x, y] of [['p1', obj.x1, obj.y1], ['p2', obj.x2, obj.y2]]) {
        const hd = el('div.handle.pt', { dataset: { h } });
        Object.assign(hd.style, { left: `${((x - b.x) / b.w) * 100}%`, top: `${((y - b.y) / b.h) * 100}%` });
        box.append(hd);
      }
    } else if (RESIZABLE.has(obj.type) && state.editingId !== obj.id) {
      const hs = obj.type === 'text' && obj.wrap ? ['nw', 'ne', 'e', 'se', 'sw', 'w'] : obj.type === 'text' || KEEP_RATIO.has(obj.type) ? ['nw', 'ne', 'sw', 'se'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
      for (const h of hs) box.append(el(`div.handle.h-${h}`, { dataset: { h } }));
    }
    rec.ui.append(box);
  }

  // ─── Search hits ────────────────────────────────────────────────────────────

  setHits(map, current) {
    this.hits = map;
    this.currentHit = current;
    for (const rec of this.slots.values()) this.renderHits(rec);
  }

  renderHits(rec) {
    const list = this.hits.get(rec.page.id) || [];
    rec.hits.replaceChildren(...list.map(h => {
      const n = el('div.hit');
      if (h === this.currentHit) n.classList.add('current');
      Object.assign(n.style, { left: `${h.x * 100}%`, top: `${h.y * 100}%`, width: `${h.w * 100}%`, height: `${h.h * 100}%` });
      return n;
    }));
  }

  // ─── Context menu ───────────────────────────────────────────────────────────

  onContextMenu(e) {
    const rec = this.slotByEl(e.target);
    if (!rec) return;
    e.preventDefault();
    const objEl = e.target.closest('.obj');
    if (objEl && objEl.dataset.id !== 'ghost') {
      select(rec.page.id, objEl.dataset.id);
      emit('objmenu', { x: e.clientX, y: e.clientY });
      return;
    }
    const sel = getSelection();
    if (sel && !sel.isCollapsed && e.target.closest('.textLayer')) {
      showMenu([
        { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => navigator.clipboard?.writeText(sel.toString()) },
        '-',
        { label: 'Highlight', icon: 'highlight', action: () => this.markSelection('highlight') },
        { label: 'Underline', icon: 'underline', action: () => this.markSelection('underline') },
        { label: 'Strikethrough', icon: 'strike', action: () => this.markSelection('strike') },
        { label: 'Mark for redaction', icon: 'redact', action: () => this.markSelection('redact') },
      ], e.clientX, e.clientY);
      return;
    }
    this.contextPoint = { rec, p: this.local(rec, e.clientX, e.clientY) };
    emit('pagemenu', { x: e.clientX, y: e.clientY, index: rec.index });
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

import { icon as iconHtml } from './icons.js';

const clamp01 = v => Math.max(0, Math.min(1, v));

function snap45([x0, y0], [x1, y1], page) {
  const dx = (x1 - x0) * page.w, dy = (y1 - y0) * page.h;
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const len = Math.hypot(dx, dy);
  return { u: x0 + Math.cos(ang) * len / page.w, v: y0 + Math.sin(ang) * len / page.h };
}

/** Ramer–Douglas–Peucker in page points. */
function simplify(points, page, eps) {
  if (points.length < 3) return points;
  const P = points.map(([u, v]) => [u * page.w, v * page.h]);
  const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
  const stack = [[0, P.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const [ax, ay] = P[a], [bx, by] = P[b];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((by - ay) * P[i][0] - (bx - ax) * P[i][1] + bx * ay - by * ax) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

function mergeRects(list, page) {
  list.sort((a, b) => a.y - b.y || a.x - b.x);
  const out = [];
  for (const r of list) {
    const last = out[out.length - 1];
    if (last) {
      const overlapV = Math.min(last.y + last.h, r.y + r.h) - Math.max(last.y, r.y);
      const sameLine = overlapV > Math.min(last.h, r.h) * 0.5;
      const gap = (r.x - (last.x + last.w)) * page.w;
      if (sameLine && gap < Math.max(last.h, r.h) * page.h * 1.2 && r.x + r.w > last.x - 0.002) {
        const x0 = Math.min(last.x, r.x), y0 = Math.min(last.y, r.y);
        const x1 = Math.max(last.x + last.w, r.x + r.w), y1 = Math.max(last.y + last.h, r.y + r.h);
        Object.assign(last, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
        continue;
      }
    }
    out.push({ ...r });
  }
  return out;
}

/** Background and text colour of a region of the rendered page. */
/** Copy a region of the rendered page into an image asset (used to preview a lifted image). */
async function cropAsset(doc, canvas, r) {
  const x = Math.max(0, Math.floor(r.x * canvas.width)), y = Math.max(0, Math.floor(r.y * canvas.height));
  const w = Math.max(1, Math.min(canvas.width - x, Math.ceil(r.w * canvas.width)));
  const h = Math.max(1, Math.min(canvas.height - y, Math.ceil(r.h * canvas.height)));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h);
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  return doc.addAsset(new Uint8Array(await blob.arrayBuffer()), 'image/png', w, h);
}

export function sampleColors(canvas, r) {
  const fallback = { bg: '#ffffff', fg: '#000000' };
  try {
    if (!canvas.width) return fallback;
    const x = Math.max(0, Math.floor(r.x * canvas.width) - 2), y = Math.max(0, Math.floor(r.y * canvas.height) - 2);
    const w = Math.min(canvas.width - x, Math.ceil(r.w * canvas.width) + 4), h = Math.min(canvas.height - y, Math.ceil(r.h * canvas.height) + 4);
    if (w < 2 || h < 2) return fallback;
    const data = canvas.getContext('2d').getImageData(x, y, w, h).data;
    const counts = new Map();
    const lum = i => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    // Background: most common colour on the border
    const border = [];
    for (let i = 0; i < w; i++) border.push((i) * 4, ((h - 1) * w + i) * 4);
    for (let j = 0; j < h; j++) border.push((j * w) * 4, (j * w + w - 1) * 4);
    for (const i of border) {
      const k = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    let bgKey = 0, best = -1;
    for (const [k, c] of counts) if (c > best) { best = c; bgKey = k; }
    const bg = [((bgKey >> 10) & 31) << 3, ((bgKey >> 5) & 31) << 3, (bgKey & 31) << 3].map(v => Math.min(255, v + 4));
    const bgL = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2];
    // Text: the pixel that differs most from the background
    let fgI = -1, far = 0;
    for (let i = 0; i < data.length; i += 4) {
      const d = Math.abs(lum(i) - bgL);
      if (d > far) { far = d; fgI = i; }
    }
    const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
    const fg = fgI >= 0 && far > 40 ? [data[fgI], data[fgI + 1], data[fgI + 2]] : [0, 0, 0];
    // Snap near-black and near-white to pure values
    const snap = c => c.every(v => v < 40) ? [0, 0, 0] : c.every(v => v > 245) ? [255, 255, 255] : c;
    return { bg: hex(snap(bg)), fg: hex(snap(fg)) };
  } catch { return fallback; }
}

export { isMac };
