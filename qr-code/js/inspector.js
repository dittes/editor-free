// inspector.js
// Right-hand panel: pattern and finder eyes, colours and gradient, error correction,
// quiet zone and size, centre logo, and frame with call-to-action text.

import { el, colorRow, slider, segmented, checkboxEl, pickFiles } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { ECC_RECOVERY } from './ops.js';

export const QR_PALETTE = ['#000000', '#111827', '#1e3a8a', '#0891b2', '#0e7490', '#15803d', '#6d28d9', '#be123c', '#7c2d12', '#ffffff'];
const BG_PALETTE = ['#ffffff', '#f8fafc', '#fffbeb', '#ecfeff', '#f0fdf4', '#fdf2f8', '#e2e8f0', '#0f172a', '#000000'];

// Tiny previews for the shape pickers (24 × 24).
const MOD_PREVIEW = {
  square: '<path d="M3 3h6v6H3zM9 9h6v6H9zM15 3h6v6h-6zM3 15h6v6H3zM15 15h6v6h-6zM9 3h6v6H9z"/>',
  dots: '<circle cx="6" cy="6" r="2.6"/><circle cx="12" cy="6" r="2.6"/><circle cx="18" cy="6" r="2.6"/><circle cx="12" cy="12" r="2.6"/><circle cx="6" cy="18" r="2.6"/><circle cx="18" cy="18" r="2.6"/>',
  rounded: '<rect x="3" y="3" width="12" height="6" rx="3"/><rect x="3" y="3" width="6" height="12" rx="3"/><circle cx="18" cy="6" r="3"/><rect x="15" y="15" width="6" height="6" rx="3"/><circle cx="6" cy="18" r="3"/>',
  classy: '<path d="M6 3h3v6H3V6a3 3 0 013-3zM9 9h6v3a3 3 0 01-3 3H9zM15 3h6v3a3 3 0 01-3 3h-3zM3 15h3a3 3 0 013 3v3H3zM18 15h3v6h-6v-3a3 3 0 013-3z"/>',
};
const EYE_PREVIEW = {
  square: (inner) => `<path fill-rule="evenodd" d="M3 3h18v18H3zM6 6v12h12V6z"/>${inner}`,
  rounded: (inner) => `<path fill-rule="evenodd" d="M8 3h8a5 5 0 015 5v8a5 5 0 01-5 5H8a5 5 0 01-5-5V8a5 5 0 015-5zm0 3a2 2 0 00-2 2v8a2 2 0 002 2h8a2 2 0 002-2V8a2 2 0 00-2-2z"/>${inner}`,
  circle: (inner) => `<path fill-rule="evenodd" d="M12 3a9 9 0 110 18 9 9 0 010-18zm0 3a6 6 0 100 12 6 6 0 000-12z"/>${inner}`,
};
const INNER_PREVIEW = { square: '<path d="M5 5h14v14H5z"/>', rounded: '<rect x="5" y="5" width="14" height="14" rx="4.5"/>', circle: '<circle cx="12" cy="12" r="7.5"/>' };
const FRAME_PREVIEW = {
  none: '<rect x="5" y="5" width="14" height="14" rx="1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2 2"/>',
  'bottom-banner': '<path fill-rule="evenodd" d="M5 2h14a2 2 0 012 2v16a2 2 0 01-2 2H5a2 2 0 01-2-2V4a2 2 0 012-2zm1 2v11h12V4z"/>',
  'top-banner': '<path fill-rule="evenodd" d="M5 2h14a2 2 0 012 2v16a2 2 0 01-2 2H5a2 2 0 01-2-2V4a2 2 0 012-2zm1 7v11h12V9z"/>',
  card: '<rect x="3.8" y="2.8" width="16.4" height="18.4" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 17.5h8" stroke="currentColor" stroke-width="1.8"/>',
  badge: '<rect x="5" y="2" width="14" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5 17.5h14a2.5 2.5 0 010 5H5a2.5 2.5 0 010-5zM10.5 17.5l1.5-1.8 1.5 1.8z"/>',
};

const mini = (body, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`;

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    this.busy = false;
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => { if (!this.busy) this.render(); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  /** An undoable look change. live = part of a drag/typing run (merged into one undo step). */
  set(label, fn, live = false) {
    const doc = this.doc;
    if (!doc) return;
    this.busy = live;
    try { doc.change(label, fn, { merge: live }); } finally { this.busy = false; }
  }

  picker(options, value, onPick, cls = '') {
    const wrap = el(`div.pick-row${cls}`, { role: 'radiogroup' });
    for (const [v, label, svg] of options) {
      const b = el('button.pick', { type: 'button', role: 'radio', 'aria-checked': String(v === value), 'data-tip': label, 'aria-label': t(label), dataset: { v }, html: svg });
      b.addEventListener('click', () => onPick(v));
      wrap.append(b);
    }
    return wrap;
  }

  render() {
    const doc = this.doc, root = this.root;
    if (!doc) { root.replaceChildren(); return; }
    const s = doc.style, lg = doc.logo, fr = doc.frame;
    const sec = (title, ...kids) => el('div.insp-sec', el('h3', t(title)), ...kids);
    const prop = (label, ...kids) => el('div.prop', el('span.prop-label', t(label)), ...kids);

    const pattern = sec('Pattern',
      this.picker([['square', 'Squares', mini(MOD_PREVIEW.square)], ['dots', 'Dots', mini(MOD_PREVIEW.dots)], ['rounded', 'Rounded', mini(MOD_PREVIEW.rounded)], ['classy', 'Classy', mini(MOD_PREVIEW.classy)]],
        s.moduleShape, v => this.set('Pattern', d => { d.style.moduleShape = v; }), '.mod-pick'),
      prop('Finder eyes: frame', this.picker(['square', 'rounded', 'circle'].map(v => [v, { square: 'Square', rounded: 'Rounded', circle: 'Circle' }[v], mini(EYE_PREVIEW[v](''))]), s.finderOuter, v => this.set('Finder eyes', d => { d.style.finderOuter = v; }))),
      prop('Finder eyes: centre', this.picker(['square', 'rounded', 'circle'].map(v => [v, { square: 'Square', rounded: 'Rounded', circle: 'Circle' }[v], mini(INNER_PREVIEW[v])]), s.finderInner, v => this.set('Finder eyes', d => { d.style.finderInner = v; }))));

    const g = s.fgGradient || {};
    const colours = sec('Colours',
      prop('Foreground', colorRow(s.fgColor, c => this.set('Foreground colour', d => { d.style.fgColor = c; }, true), { palette: QR_PALETTE })),
      checkboxEl('Gradient', !!g.enabled, v => this.set(v ? 'Add gradient' : 'Remove gradient', d => { d.style.fgGradient = { color2: '#7c3aed', angle: 45, ...d.style.fgGradient, enabled: v }; })),
      g.enabled ? prop('Second colour', colorRow(g.color2, c => this.set('Gradient colour', d => { d.style.fgGradient.color2 = c; }, true), { palette: QR_PALETTE })) : null,
      g.enabled ? prop('Angle', slider(0, 360, 5, g.angle ?? 45, v => this.set('Gradient angle', d => { d.style.fgGradient.angle = v; }, true), v => `${v}°`)) : null,
      prop('Background', colorRow(s.transparentBg ? null : s.bgColor, c => this.set('Background colour', d => { d.style.bgColor = c; d.style.transparentBg = false; }, true), { palette: BG_PALETTE })),
      checkboxEl('Transparent background', !!s.transparentBg, v => this.set('Transparent background', d => { d.style.transparentBg = v; })),
      el('button.btn.sm', { type: 'button', onclick: () => this.set('Swap colours', d => { [d.style.fgColor, d.style.bgColor] = [d.style.bgColor, d.style.fgColor]; d.style.transparentBg = false; }) }, el('span', { html: icon('swap', 14) }), t('Swap colours')));

    const ecc = sec('Error correction',
      segmented([['L', 'L'], ['M', 'M'], ['Q', 'Q'], ['H', 'H']], doc.ecc, v => this.set('Error correction', d => { d.ecc = v; })),
      el('p.insp-note', t('Level {e} restores up to {p} % of a damaged or covered code. Higher levels make the code denser.', { e: doc.ecc, p: Math.round(ECC_RECOVERY[doc.ecc] * 100) })),
      lg.dataUrl && doc.ecc !== 'H' ? el('p.insp-note.warn', t('With a logo, level H is recommended.')) : null);

    const size = sec('Size',
      prop('Quiet zone (modules)', slider(1, 8, 1, s.quietZone, v => this.set('Quiet zone', d => { d.style.quietZone = v; }, true))),
      prop('Image size (PNG, WebP)', slider(256, 4096, 64, s.sizePx, v => this.set('Image size', d => { d.style.sizePx = v; }, true), v => `${v} px`)));

    const logo = sec('Logo',
      lg.dataUrl
        ? el('div.logo-row', el('div.logo-thumb.checker', el('img', { src: lg.dataUrl, alt: '' })),
          el('div.col', el('button.btn.sm', { type: 'button', onclick: () => this.uploadLogo() }, t('Replace…')), el('button.btn.sm', { type: 'button', onclick: () => this.actions.removeLogo() }, t('Remove'))))
        : el('button.btn.block', { type: 'button', id: 'logoUpload', onclick: () => this.uploadLogo() }, el('span', { html: icon('image', 15) }), t('Add a logo…')),
      lg.dataUrl ? prop('Logo size', slider(10, 28, 1, Math.round((lg.sizeRatio ?? 0.22) * 100), v => this.set('Logo size', d => { d.logo.sizeRatio = v / 100; }, true), v => `${v} %`)) : null,
      lg.dataUrl ? prop('Clear space', slider(0, 3, 0.5, lg.padding ?? 1, v => this.set('Logo clear space', d => { d.logo.padding = v; }, true), v => `${v}`)) : null,
      lg.dataUrl ? prop('Shape', segmented([['square', 'Square'], ['rounded', 'Rounded'], ['circle', 'Circle']], lg.shape, v => this.set('Logo shape', d => { d.logo.shape = v; }))) : null,
      lg.dataUrl ? checkboxEl('Clear modules behind the logo', !!lg.excavate, v => this.set('Clear modules behind the logo', d => { d.logo.excavate = v; })) : null,
      lg.dataUrl ? null : el('p.insp-note', t('PNG, JPG, SVG or WebP. Error correction switches to H automatically.')));

    const labelInput = el('input.input', { type: 'text', value: fr.labelText || '', maxlength: 40, placeholder: t('SCAN ME'), name: 'labelText' });
    labelInput.addEventListener('input', () => this.set('Frame text', d => { d.frame.labelText = labelInput.value; }, true));
    const frame = sec('Frame',
      this.picker(Object.keys(FRAME_PREVIEW).map(v => [v, { none: 'No frame', 'bottom-banner': 'Banner below', 'top-banner': 'Banner above', card: 'Card', badge: 'Badge' }[v], mini(FRAME_PREVIEW[v])]), fr.style, v => this.set('Frame', d => { d.frame.style = v; }), '.frame-pick'),
      fr.style !== 'none' ? prop('Call to action', labelInput,
        el('div.chips', ...['SCAN ME', 'MENU', 'SCAN TO JOIN WI-FI', 'SCAN TO PAY'].map(x => el('button.chip', { type: 'button', onclick: () => this.set('Frame text', d => { d.frame.labelText = t(x); }) }, t(x))))) : null,
      fr.style !== 'none' ? prop('Frame colour', colorRow(fr.frameColor, c => this.set('Frame colour', d => { d.frame.frameColor = c; }, true), { palette: QR_PALETTE })) : null,
      fr.style !== 'none' && fr.style !== 'card' ? prop('Text colour', colorRow(fr.labelColor, c => this.set('Text colour', d => { d.frame.labelColor = c; }, true), { palette: ['#ffffff', '#000000', '#fef08a', '#fffbeb', '#0f172a'] })) : null);

    const scrollTop = root.querySelector('.insp-scroll')?.scrollTop || 0;
    const body = el('div.insp-scroll', pattern, colours, ecc, size, logo, frame);
    root.replaceChildren(el('div.insp-title', el('span', { html: icon('palette', 16) }), el('span', t('Style')), el('div.grow'),
      el('button.icon-btn.xs', { 'data-tip': 'Use this style for new codes', html: icon('check', 15), onclick: () => this.actions.saveDefaultStyle() })), body);
    body.scrollTop = scrollTop;
  }

  async uploadLogo() {
    const [f] = await pickFiles({ accept: 'image/png,image/jpeg,image/svg+xml,image/webp,image/gif' });
    if (f) this.actions.setLogoFile(f);
  }
}

