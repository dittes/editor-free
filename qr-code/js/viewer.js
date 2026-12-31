// viewer.js
// The centre view: a zoomable SVG preview of the code over a transparency checkerboard,
// with two live diagnostic pills below it (contrast & scannability, and a real decode
// of a rasterised thumbnail with jsQR).

import { state, emit, on } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';

const ZOOMS = [0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export class Viewer {
  constructor(root) {
    this.root = root;
    this.doc = null;
    this.zoom = 1;
    this.mode = 'fit';
    this.scene = null;
    this.text = '';
    this.error = null;
    this.check = { contrast: null, scan: 'idle' };
    this.seq = 0;
    this.stage = el('div.qr-stage');
    this.empty = el('div.qr-empty');
    this.inner = el('div.qr-inner', this.stage, this.empty);
    this.pills = el('div.qr-diag', { id: 'qrDiag', 'aria-live': 'polite' });
    root.append(this.inner);
    root.parentElement.append(this.pills);
    root.dataset.tool = state.tool;
    on('tool', tool => { root.dataset.tool = tool; });
    new ResizeObserver(() => { if (this.mode === 'fit') this.fit(); }).observe(root);
    this.bindPointer();
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => this.render();
    doc?.addEventListener('change', this.onChange);
    this.pills.hidden = !doc;
    if (doc) { this.mode = 'fit'; this.render(); }
  }

  /** The look the document has right now, ready for ops.buildScene. */
  spec(doc = this.doc) {
    return { text: ops.formatPayload(doc.payloadType, doc.fields), ecc: doc.ecc, style: doc.style, logo: doc.logo, frame: doc.frame };
  }

  render() {
    const doc = this.doc;
    if (!doc) return;
    const spec = this.spec();
    this.text = spec.text;
    this.error = null;
    this.scene = null;
    try { this.scene = ops.buildScene(spec); }
    catch (err) { this.error = err.message === 'empty' ? 'empty' : err.message === 'too-long' ? 'too-long' : 'error'; if (this.error === 'error') console.error(err); }
    const transparent = doc.style.transparentBg;
    this.stage.classList.add('checker');
    if (this.scene) {
      this.stage.innerHTML = ops.sceneToSVG(this.scene, { id: 'pv' });
      this.stage.hidden = false;
      this.empty.hidden = true;
    } else {
      this.stage.hidden = true;
      this.empty.hidden = false;
      // An empty code shows a faint example instead of a blank page
      let ghost = null;
      if (this.error === 'empty') try { ghost = ops.sceneToSVG(ops.buildScene({ ...spec, text: 'https://editor-free.com' }), { id: 'gh' }); } catch { /* encoder not ready yet */ }
      this.empty.classList.toggle('has-ghost', !!ghost);
      this.empty.replaceChildren(ghost ? el('div.qr-ghost', { html: ghost, 'aria-hidden': 'true' }) : el('div', { html: icon(this.error === 'empty' ? 'qr' : 'warn', 40) }),
        el('p', t(this.error === 'empty' ? 'Fill in the content on the left to create your code.' : this.error === 'too-long' ? 'This content is too long for a QR code. Shorten it or use a lower error correction level.' : 'The code could not be drawn.')));
    }
    if (this.mode === 'fit') this.fit(); else this.applyZoom();
    this.diagnose();
    emit('rendered', this.scene);
  }

  // ─── Diagnostics ──────────────────────────────────────────────────────────

  diagnose() {
    const doc = this.doc, sc = this.scene;
    const id = ++this.seq;
    if (!sc) { this.check = { contrast: null, scan: 'idle' }; this.renderPills(); return; }
    const s = doc.style;
    const bg = s.transparentBg ? '#ffffff' : s.bgColor;
    const colors = [s.fgColor, ...(s.fgGradient?.enabled ? [s.fgGradient.color2] : [])];
    const ratio = Math.min(...colors.map(c => ops.contrast(c, bg)));
    const inverted = colors.some(c => ops.luminance(c) > ops.luminance(bg));
    const issues = [];
    if (ratio < 4.5) issues.push(['contrast', t('Contrast {r}:1 is too low. Use at least 4.5:1, ideally dark on light.', { r: ratio.toFixed(1) })]);
    const cap = ops.ECC_RECOVERY[doc.ecc];
    if (doc.logo.dataUrl && sc.coveredShare > cap * 0.5) issues.push(['logo', t('The logo covers {p} % of the code, too much for error correction {e}. Make it smaller or use level H.', { p: Math.round(sc.coveredShare * 100), e: doc.ecc })]);
    if (inverted && ratio >= 4.5) issues.push(['inverted', t('Light code on a dark background: most phone cameras read it, some older scanners do not.')]);
    this.check = { contrast: { ratio, issues, level: !issues.length ? 'ok' : issues.every(i => i[0] === 'inverted') ? 'info' : 'warn' }, scan: 'busy' };
    this.renderPills();
    clearTimeout(this.scanTimer);
    this.scanTimer = setTimeout(async () => {
      let res;
      try { res = await ops.verifyScene(sc, this.text); } catch (err) { console.warn(err); res = { ok: false }; }
      if (id !== this.seq) return;
      this.check.scan = res.ok ? 'ok' : 'fail';
      this.check.decoded = res.text;
      this.renderPills();
      emit('verified', res.ok);
    }, 220);
  }

  renderPills() {
    const c = this.check;
    if (!this.scene) { this.pills.replaceChildren(); return; }
    const pill = (kind, ic, text, tip, id) => el(`div.qr-pill.${kind}`, { id, 'data-tip': tip || null }, el('span', { html: icon(ic, 15) }), el('span', text));
    const ct = c.contrast;
    const a = ct.level === 'ok'
      ? pill('ok', 'contrast', t('Contrast {r}:1 · good', { r: ct.ratio.toFixed(1) }), t('Colours and logo size are safe for printing and screens.'), 'pillContrast')
      : pill(ct.level, 'warn', ct.issues.length > 1 ? t('{n} scannability warnings', { n: ct.issues.length })
        : { contrast: t('Low contrast {r}:1', { r: ct.ratio.toFixed(1) }), logo: t('Logo too large'), inverted: t('Inverted colours') }[ct.issues[0][0]],
      ct.issues.map(i => i[1]).join(' '), 'pillContrast');
    const b = c.scan === 'ok' ? pill('ok', 'verified', t('Verified scannable'), t('A rendered copy of this code was decoded and matches the content exactly.'), 'pillScan')
      : c.scan === 'fail' ? pill('bad', 'warn', t('Not scannable: simplify the style'), t('A rendered copy of this code could not be read back. Raise the contrast, use a smaller logo, a higher error correction level or simpler shapes.'), 'pillScan')
        : pill('busy', 'scan', t('Checking…'), null, 'pillScan');
    a.title = ''; b.title = '';
    this.pills.replaceChildren(a, b);
  }

  // ─── Zoom ─────────────────────────────────────────────────────────────────

  naturalSize() {
    const sc = this.scene;
    if (!sc) return { w: 320, h: 320 };
    return { w: sc.W * sc.scale, h: sc.H * sc.scale };
  }

  fit() {
    this.mode = 'fit';
    const { w, h } = this.naturalSize();
    const r = this.root.getBoundingClientRect();
    const mobile = document.body.classList.contains('mobile');
    const availW = Math.max(80, r.width - (mobile ? 32 : 96)), availH = Math.max(80, r.height - (mobile ? 96 : 140));
    this.zoom = Math.max(0.05, Math.min(availW / w, availH / h, 2));
    this.applyZoom();
  }

  zoomTo(z, anchor) {
    this.mode = 'custom';
    const old = this.zoom;
    this.zoom = Math.max(0.05, Math.min(8, z));
    const r = this.root.getBoundingClientRect();
    const ax = anchor ? anchor.x - r.left : r.width / 2, ay = anchor ? anchor.y - r.top : r.height / 2;
    const fx = (this.root.scrollLeft + ax) / Math.max(1, this.inner.offsetWidth), fy = (this.root.scrollTop + ay) / Math.max(1, this.inner.offsetHeight);
    this.applyZoom();
    if (old !== this.zoom) { this.root.scrollLeft = fx * this.inner.offsetWidth - ax; this.root.scrollTop = fy * this.inner.offsetHeight - ay; }
  }

  zoomStep(dir) {
    const z = this.zoom;
    const next = dir > 0 ? ZOOMS.find(v => v > z + 0.001) ?? z * 1.25 : [...ZOOMS].reverse().find(v => v < z - 0.001) ?? z / 1.25;
    this.zoomTo(next);
  }

  applyZoom() {
    const { w, h } = this.naturalSize();
    this.stage.style.width = `${Math.round(w * this.zoom)}px`;
    this.stage.style.height = `${Math.round(h * this.zoom)}px`;
    emit('zoom', this.zoom);
  }

  // ─── Pointer: hand tool, Space-pan, Ctrl+wheel and pinch zoom ─────────────

  bindPointer() {
    const root = this.root;
    const pts = new Map();
    let pan = null, pinch = null;
    root.addEventListener('pointerdown', e => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.zoom };
        pan = null;
        return;
      }
      const wantPan = state.tool === 'hand' || this.spaceDown || e.button === 1 || (e.pointerType === 'mouse' && e.button === 0 && !e.target.closest('.qr-stage'));
      if (!wantPan || e.pointerType === 'touch') return;
      e.preventDefault();
      pan = { x: e.clientX, y: e.clientY, sl: root.scrollLeft, st: root.scrollTop };
      root.classList.add('panning');
      root.setPointerCapture(e.pointerId);
    });
    root.addEventListener('pointermove', e => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.zoomTo(pinch.z * d / pinch.d, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        return;
      }
      if (!pan) return;
      root.scrollLeft = pan.sl - (e.clientX - pan.x);
      root.scrollTop = pan.st - (e.clientY - pan.y);
    });
    const end = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (pan) { pan = null; root.classList.remove('panning'); } };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
    root.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      this.zoomTo(this.zoom * Math.exp(-e.deltaY * 0.0022), { x: e.clientX, y: e.clientY });
    }, { passive: false });
    root.addEventListener('contextmenu', e => { if (this.scene) { e.preventDefault(); emit('canvasmenu', { x: e.clientX, y: e.clientY }); } });
  }
}
