// preview.js
// Reading preview: the book as an e-reader, tablet or phone would show it, page by page.

import { emit, prefs } from './store.js';
import { el, selectEl, segmented } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { pageFrame, fillPage } from './page.js';
import { resolvePath, isExternal } from './xhtml.js';

const DEVICES = {
  ereader: { label: 'E-reader', w: 400, h: 560, pad: [34, 30, 40, 30] },
  tablet: { label: 'Tablet', w: 600, h: 800, pad: [48, 56, 52, 56] },
  phone: { label: 'Phone', w: 330, h: 640, pad: [36, 22, 40, 22] },
};
const THEMES = { light: ['#ffffff', '#18181b'], sepia: ['#f6ecd9', '#3b2f22'], night: ['#121214', '#d4d4d8'] };
const GAP = 48;

export class Preview {
  constructor(host) {
    this.opts = { device: 'ereader', size: 17, theme: 'light', ...(prefs('preview') || {}) };
    this.page = 0; this.pages = 1;
    this.frame = el('iframe.pv-frame', { title: t('Reading preview'), id: 'previewFrame', tabindex: '-1' });
    this.info = el('div.pv-info');
    this.head = el('div.pv-head');
    this.screen = el('div.pv-screen', this.head, this.frame, this.info);
    this.device = el('div.pv-device', this.screen);
    const nav = (dir, ic, tip) => el('button.pv-nav', { 'data-tip': tip, 'aria-label': t(tip), dataset: { dir }, html: icon(ic, 26), onclick: () => this.turn(dir) });
    this.stage = el('div.pv-stage', nav(-1, 'chevronLeft', 'Previous page'), this.device, nav(1, 'chevronRight', 'Next page'));
    const set = (k, v) => { this.opts[k] = v; prefs('preview', this.opts); this.layout(true); };
    this.bar = el('div.pv-bar',
      segmented(Object.entries(DEVICES).map(([id, d]) => [id, d.label]), this.opts.device, v => set('device', v)),
      el('div.row', el('button.icon-btn.sm', { 'data-tip': 'Smaller text', html: icon('textSmaller', 18), onclick: () => set('size', Math.max(11, this.opts.size - 1.5)) }), el('button.icon-btn.sm', { 'data-tip': 'Larger text', html: icon('textLarger', 18), onclick: () => set('size', Math.min(32, this.opts.size + 1.5)) })),
      selectEl([['light', 'White'], ['sepia', 'Sepia'], ['night', 'Night']], this.opts.theme, v => set('theme', v)));
    this.bar.querySelector('select').setAttribute('aria-label', t('Background'));
    host.append(this.bar, this.stage);
    this.host = host;
    this.ready = pageFrame(this.frame).then(fd => {
      this.fd = fd;
      fd.addEventListener('keydown', e => { if (!this.key(e)) emit('framekey', e); });
      fd.addEventListener('pointerdown', e => { window.dispatchEvent(new Event('ebs-pointer')); this.down = e; });
      fd.addEventListener('pointerup', e => {
        const dx = e.clientX - (this.down?.clientX ?? e.clientX);
        if (Math.abs(dx) > 40 && fd.getSelection().isCollapsed) { this.turn(dx < 0 ? 1 : -1); return; }
      });
      fd.addEventListener('click', e => {
        const a = e.target.closest?.('a[href]');
        if (a) { e.preventDefault(); this.follow(a.getAttribute('href')); return; }
        if (!fd.getSelection().isCollapsed || e.target.closest('audio,video')) return;
        this.turn(e.clientX < this.frame.clientWidth * 0.3 ? -1 : 1);
      });
      fd.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
      fd.addEventListener('drop', e => { const files = [...(e.dataTransfer?.files || [])]; if (files.length) { e.preventDefault(); emit('dropfiles', files); } });
      fd.addEventListener('wheel', e => { e.preventDefault(); const now = Date.now(); if (now - (this.wheel || 0) > 350 && Math.abs(e.deltaY) + Math.abs(e.deltaX) > 12) { this.wheel = now; this.turn(e.deltaY + e.deltaX > 0 ? 1 : -1); } }, { passive: false });
    });
    new ResizeObserver(() => { if (!host.hidden) this.fit(); }).observe(this.stage);
  }

  key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const d = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ' ': 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[e.key];
    if (d) { e.preventDefault(); this.turn(e.key.startsWith('ArrowLeft') || e.key.startsWith('ArrowRight') ? d * this.dir : d); return true; }
    if (e.key === 'Home') { this.go(0); return true; }
    if (e.key === 'End') { this.go(this.pages - 1); return true; }
    return false;
  }
  get dir() { return this.doc?.meta.direction === 'rtl' ? -1 : 1; }

  async show(doc, ch, { frag = '', last = false } = {}) {
    await this.ready;
    const token = (this.token = {});
    this.doc = doc; this.ch = ch;
    await fillPage(this.fd, doc, ch);
    if (token !== this.token) return;
    for (const m of this.fd.querySelectorAll('audio,video')) m.controls = true;
    await Promise.all([...this.fd.images].map(i => (i.complete ? null : i.decode().catch(() => {}))));
    await this.fd.fonts.ready;
    if (token !== this.token) return;
    this.layout();
    this.go(last ? this.pages - 1 : 0);
    if (frag) this.toFrag(frag);
  }

  layout(keep = false) {
    if (!this.fd || !this.ch) return;
    const at = keep ? this.page / Math.max(1, this.pages) : 0;
    const d = DEVICES[this.opts.device] || DEVICES.ereader, [bg, ink] = THEMES[this.opts.theme] || THEMES.light;
    const W = d.w - d.pad[1] - d.pad[3], H = d.h - d.pad[0] - d.pad[2];
    this.W = W;
    this.device.className = `pv-device ${this.opts.device}`;
    Object.assign(this.screen.style, { width: `${d.w}px`, height: `${d.h}px`, background: bg, color: ink });
    Object.assign(this.frame.style, { left: `${d.pad[3]}px`, top: `${d.pad[0]}px`, width: `${W}px`, height: `${H}px` });
    const night = this.opts.theme !== 'light' ? `* { color: ${ink} !important; background-color: transparent !important; border-color: currentColor !important; }` : '';
    this.fd.getElementById('ebs-base').textContent = `html { font-size: ${this.opts.size}px; }`;
    this.fd.getElementById('ebs-editor').textContent = `html { overflow: hidden !important; height: ${H}px !important; width: ${W}px !important; background: transparent !important; }
body { margin: 0 !important; padding: 0 !important; width: auto !important; max-width: none !important; min-height: 0 !important; height: ${H}px !important; column-width: ${W}px !important; column-gap: ${GAP}px !important; column-fill: auto !important; overflow: visible !important; box-sizing: border-box !important; background: transparent !important; overflow-wrap: break-word; cursor: default; }
img, svg, video { max-width: 100% !important; max-height: ${H - 8}px !important; object-fit: contain; } .ef-cover img { height: ${H - 8}px; }
::highlight(ebs-find) { background: none; } ${night}`;
    const sw = this.fd.documentElement.scrollWidth;
    this.fd.body.style.transform = '';
    this.pages = Math.max(1, Math.round((Math.max(sw, this.fd.body.scrollWidth) + GAP) / (W + GAP)));
    if (keep) this.go(Math.min(this.pages - 1, Math.round(at * this.pages)));
    this.fit();
  }
  /** Scale the device to the space there is. */
  fit() {
    const d = DEVICES[this.opts.device] || DEVICES.ereader;
    const r = this.stage.getBoundingClientRect();
    if (!r.width) return;
    const s = Math.min(1.15, (r.height - 20) / (d.h + 72), (r.width - (r.width < 600 ? 20 : 130)) / (d.w + 40));
    this.device.style.zoom = String(Math.max(0.35, s));
  }

  go(n) {
    this.page = Math.max(0, Math.min(this.pages - 1, n));
    this.fd.body.style.transform = this.page ? `translateX(${-this.dir * this.page * (this.W + GAP)}px)` : '';
    const list = this.doc.chapters.filter(c => c.linear), i = list.indexOf(this.ch);
    const weight = c => Math.max(60, this.doc.words(c));
    const total = list.reduce((s, c) => s + weight(c), 0) || 1;
    const before = list.slice(0, Math.max(0, i)).reduce((s, c) => s + weight(c), 0);
    const pct = Math.round((before + weight(this.ch) * (this.page + 1) / this.pages) / total * 100);
    this.info.replaceChildren(el('span', t('Page {n} of {m} in this chapter', { n: this.page + 1, m: this.pages })), el('span', `${Math.min(100, pct)} %`));
    this.head.textContent = ['cover', 'toc'].includes(this.ch.kind) ? '' : this.ch.title;
  }
  turn(dir) {
    if (!this.doc) return;
    const n = this.page + dir;
    if (n >= 0 && n < this.pages) { this.go(n); return; }
    const list = this.doc.chapters.filter(c => c.linear || c === this.ch);
    const next = list[list.indexOf(this.ch) + dir];
    if (next) emit('open', { id: next.id, last: dir < 0 });
  }
  toFrag(frag) {
    const n = this.fd.getElementById(frag);
    if (!n) return;
    this.fd.body.style.transform = '';
    const x = n.getBoundingClientRect().left;
    this.go(Math.floor(Math.abs(x + 1) / (this.W + GAP)));
  }
  follow(href) {
    if (isExternal(href)) { emit('followlink', { href, from: this.ch }); return; }
    const r = resolvePath(this.ch.path, href);
    if (r.path === this.ch.path) this.toFrag(r.frag);
    else { const c = this.doc.chapterByPath(r.path); if (c) emit('open', { id: c.id, frag: r.frag }); }
  }
}
