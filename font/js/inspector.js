// inspector.js
// Right-hand panel. What it shows follows the view: the font or the selected characters in
// the overview, the glyph with its points in the editor, the letter pair in the spacing
// view, and text settings, features and axes in the preview.

import { state, options, setOption, on, emit } from './store.js';
import { el, slider, segmented, checkboxEl, selectEl, toast, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { hex, parseCodes } from './charsets.js';
import { recipe } from './ops.js';

const NONE = [];
export const FEATURES = { kern: 'Kerning', liga: 'Ligatures', dlig: 'Rare ligatures', calt: 'Contextual forms', smcp: 'Small caps', c2sc: 'Capitals to small caps', onum: 'Old-style figures', lnum: 'Lining figures', pnum: 'Proportional figures', tnum: 'Tabular figures', frac: 'Fractions', zero: 'Slashed zero', sups: 'Superscript', subs: 'Subscript', swsh: 'Swashes', salt: 'Alternative letters', case: 'Case-sensitive forms', ordn: 'Ordinals' };
const ON_BY_DEFAULT = new Set(['kern', 'liga', 'calt']);

const num = (value, onSet, { step = 1, disabled = false, name = '', placeholder = '' } = {}) => {
  const n = el('input.input', { type: 'number', step, value: value === null ? '' : Math.round(value * 10) / 10, disabled, name, placeholder });
  n.dataset.v = n.value;
  n.addEventListener('change', () => { const v = parseFloat(n.value); n.dataset.v = n.value; if (Number.isFinite(v)) onSet(v); });
  n.addEventListener('keydown', e => { if (e.key === 'Escape') { n.value = n.dataset.v; n.blur(); e.stopPropagation(); } });
  return n;
};
const sec = (title, ...kids) => el('div.insp-sec', title ? el('h3', t(title)) : null, ...kids);
const prop = (label, ...kids) => el('label.prop', el('span.prop-label', t(label)), ...kids);
const pair = (...kids) => el('div.two', ...kids);
const btn = (label, ic, run, extra = {}) => el('button.btn.sm', { type: 'button', onclick: run, ...extra }, ic ? el('span', { html: icon(ic, 14) }) : null, t(label));
const tool = (ic, tip, run) => el('button.tog', { type: 'button', 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: run });

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions; this.doc = null;
    this.onChange = e => { if (!e.detail?.live) this.later(); else this.live(); };
    for (const ev of ['mode', 'picked', 'nodes', 'glyph', 'pair', 'tool', 'built']) on(ev, () => this.later());
    on('options', k => { if (k !== 'preview' && k !== 'text' && !this.root.contains(document.activeElement)) this.later(); });
  }
  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    doc?.addEventListener('change', this.onChange);
    this.render();
  }
  later() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); }
  /** During a drag only the numbers follow. */
  live() {
    const g = state.mode === 'edit' && this.doc?.byId(state.glyph), box = g && this.doc.box(g);
    if (!g) return;
    const put = (name, v) => { const n = this.root.querySelector(`input[name="${name}"]`); if (n && document.activeElement !== n) n.value = Math.round(v); };
    put('width', g.width);
    if (box) { put('lsb', box.x0); put('rsb', g.width - box.x1); }
    const p = this.viewer.editor.nodes()[0]?.p;
    if (p && this.viewer.editor.sel.size === 1) { put('px', p.x); put('py', p.y); }
  }

  render() {
    const { doc, root } = this;
    if (!doc) { root.replaceChildren(); return; }
    const picked = [...state.picked].map(id => doc.byId(id)).filter(Boolean);
    const [title, ic, body] = state.mode === 'edit' && state.glyph !== null && doc.byId(state.glyph) ? ['Glyph', 'editText', this.forGlyph(doc.byId(state.glyph))]
      : state.mode === 'spacing' ? ['Spacing', 'kerning', this.forPair()]
      : state.mode === 'preview' ? ['Preview', 'eye', this.forPreview()]
      : picked.length === 1 ? ['Character', 'textT', this.forCharacter(picked[0])]
      : picked.length > 1 ? ['Selection', 'grid', this.forMany(picked)]
      : ['Font', 'textT', this.forFont()];
    const keep = root.querySelector('.insp-scroll')?.scrollTop || 0, was = root.contains(document.activeElement) ? document.activeElement : null, active = was?.name;
    const scroll = el('div.insp-scroll', ...body.filter(Boolean));
    root.replaceChildren(el('div.insp-title', el('span', { html: icon(ic, 16) }), el('span', t(title))), scroll);
    scroll.scrollTop = keep;
    const next = active && root.querySelector(`[name="${active}"]`);
    if (next) {
      next.focus();
      // Keep half-typed text; a field just reached with Tab stays selected, so typing replaces it.
      if (was.dataset.v !== undefined && was.value !== was.dataset.v) next.value = was.value; else next.select?.();
    }
  }

  // ─── Font ──────────────────────────────────────────────────────────────────

  forFont() {
    const { doc, actions } = this, { info, metrics: m, source: s } = doc;
    const coded = doc.glyphs.filter(g => g.unicodes.length).length, visible = s ? [] : doc.glyphs.filter(g => g.unicodes.length && !g.unicodes.some(u => /[\p{Z}\p{Cf}]/u.test(String.fromCodePoint(u)))), drawn = visible.filter(g => !doc.isEmpty(g)).length;
    const own = !s;
    const dl = (...rows) => el('dl.info', ...rows.filter(Boolean).flatMap(([k, v]) => [el('dt', t(k)), el('dd', { title: v }, v)]));
    return [
      sec('', el('div.font-card', el('strong', info.family), el('span', `${info.style} · ${m.weight}`)),
        dl(['Format', `${doc.format.toUpperCase()} · ${s?.kind === 'glyf' || own ? 'TrueType' : 'PostScript'}`], ['Glyphs', doc.glyphs.length.toLocaleString()], ['Characters', coded.toLocaleString()], doc.fileSize ? ['File size', formatBytes(doc.fileSize)] : null, ['Units per em', String(m.upm)],
          s?.variable ? ['Axes', s.variable.axes.map(a => a.name || a.tag).join(', ')] : null, info.designer ? ['Designer', info.designer] : null),
        btn('Font info…', 'info', () => actions.fontInfo())),
      own ? sec('Progress', el('div.bar', el('i', { style: { width: `${Math.round(100 * drawn / Math.max(1, visible.length))}%` } })), el('p.insp-note', t('{n} of {total} characters drawn', { n: drawn, total: visible.length })),
        el('div.stack-btns', drawn < visible.length ? btn('Draw the next letter', 'nextLetter', () => actions.nextEmpty()) : null, btn('Build accented letters', 'accent', () => actions.buildAccents()), btn('Add characters…', 'plus', () => actions.addChars()))) : null,
      s?.variable ? sec('Variable font', el('p.insp-note', t('Move the axes in the preview and create a static font from any position.')), btn('Open preview', 'eye', () => this.viewer.setMode('preview'))) : null,
      sec('Metrics', pair(prop('Ascender', num(m.ascender, v => this.metric('ascender', v))), prop('Descender', num(m.descender, v => this.metric('descender', v)))),
        pair(prop('Cap height', num(m.capHeight, v => this.metric('capHeight', v))), prop('x-height', num(m.xHeight, v => this.metric('xHeight', v)))),
        el('p.insp-note', t('Ascender and descender set the line height. Cap height and x-height guide your drawing.'))),
      !own ? sec('Licence', el('p.insp-note', info.license || info.copyright ? (info.license || info.copyright).slice(0, 260) : t('This font has no licence text.')), el('p.insp-note', t('Check that the licence allows changes and conversion before you share the result.'))) : null,
    ];
  }
  metric(k, v) { this.doc.change('Font metrics', d => { d.metrics = { ...d.metrics, [k]: Math.round(v) }; }); }

  // ─── One character ─────────────────────────────────────────────────────────

  basics(g) {
    const { doc } = this, box = doc.box(g);
    const name = el('input.input', { type: 'text', value: g.name, name: 'gname', spellcheck: 'false' });
    name.addEventListener('change', () => {
      const v = name.value.trim().replace(/[^A-Za-z0-9._-]/g, '');
      if (!v || (doc.byName(v) && doc.byName(v).id !== g.id)) { if (v !== g.name) toast(t('This name is empty or already in use.'), { kind: 'warn' }); name.value = g.name; return; }
      if (v !== g.name) doc.change('Rename glyph', d => d.setGlyph(g.id, { name: v }));
    });
    const uni = el('input.input', { type: 'text', value: g.unicodes.map(hex).join(' '), name: 'guni', spellcheck: 'false', placeholder: t('none') });
    uni.addEventListener('change', () => {
      const codes = parseCodes(uni.value), taken = codes.find(u => doc.byUnicode(u) && doc.byUnicode(u).id !== g.id);
      if (taken !== undefined) { toast(t('{code} already belongs to another glyph.', { code: hex(taken) }), { kind: 'warn' }); uni.value = g.unicodes.map(hex).join(' '); return; }
      doc.change('Change code point', d => d.setGlyph(g.id, { unicodes: codes.length ? codes : NONE }));
    });
    return [pair(prop('Name', name), prop('Code point', uni)),
      prop('Advance width', num(g.width, v => doc.change('Change width', d => d.setGlyph(g.id, { width: Math.max(0, Math.round(v)) })), { name: 'width' })),
      pair(prop('Space left', num(box ? box.x0 : null, v => doc.change('Side bearings', d => d.setBearings(g.id, v, g.width - box.x1)), { name: 'lsb', disabled: !box })),
        prop('Space right', num(box ? g.width - box.x1 : null, v => doc.change('Side bearings', d => d.setBearings(g.id, null, v)), { name: 'rsb', disabled: !box })))];
  }
  usage(g) {
    const { doc, actions } = this, parts = doc.outline(g).comps;
    const chip = (id, fn, x) => { const d = doc.byId(id); return d ? el('span.comp', el('button', { type: 'button', title: d.name, onclick: () => actions.openGlyph(id) }, d.unicodes[0] > 32 ? String.fromCodePoint(d.unicodes[0]) : d.name), fn ? el('button.x', { type: 'button', 'aria-label': t('Remove'), html: icon('close', 10), onclick: () => fn(x) }) : null) : null; };
    const used = doc.source && doc.glyphs.length > 3000 ? NONE : doc.users(g.id);
    return [
      parts.length ? sec('Components', el('p.insp-note', t('This glyph is put together from other glyphs and follows their changes.')),
        el('div.chips', ...parts.map((c, i) => chip(c.id, k => doc.change('Delete component', d => d.editOutline(g.id, o => { o.comps.splice(k, 1); })), i))),
        btn('Convert to outlines', 'toPath', () => doc.change('Convert to outlines', d => d.decompose(g.id)))) : null,
      used.length ? sec('Used in', el('div.chips', ...used.slice(0, 40).map(u => chip(u.id)))) : null,
    ];
  }
  forCharacter(g) {
    const { doc, actions } = this, u = g.unicodes[0], c = document.createElement('canvas');
    const big = el('button.big-glyph', { type: 'button', 'data-tip': 'Edit glyph', 'aria-label': t('Edit glyph'), onclick: () => actions.openGlyph(g.id) }, c);
    requestAnimationFrame(() => {
      const w = big.clientWidth, h = big.clientHeight; if (!w) return;
      const r = Math.min(3, devicePixelRatio || 1), m = doc.metrics, s = Math.min((h - 24) / (m.ascender - m.descender), (w - 30) / Math.max(1, g.width)), ctx = c.getContext('2d'), css = getComputedStyle(document.documentElement);
      c.width = w * r; c.height = h * r; c.style.width = `${w}px`; c.style.height = `${h}px`;
      const base = 12 + m.ascender * s, b = doc.box(g), x = (w - (g.width || (b ? b.x0 + b.x1 : 0)) * s) / 2;
      ctx.scale(r, r); ctx.strokeStyle = css.getPropertyValue('--border'); ctx.lineWidth = 1;
      for (const y of [0, m.xHeight, m.capHeight]) { ctx.beginPath(); ctx.moveTo(0, Math.round(base - y * s) + .5); ctx.lineTo(w, Math.round(base - y * s) + .5); ctx.stroke(); }
      ctx.translate(x, base); ctx.scale(s, -s); ctx.fillStyle = css.getPropertyValue('--text'); ctx.fill(doc.path(g).path);
    });
    return [sec('', big, el('div.stack-btns', btn('Edit glyph', 'nib', () => actions.openGlyph(g.id)), u !== undefined && recipe(u) ? btn('Build from letter and accent', 'accent', () => actions.buildAccents([g.id])) : null)), sec('Properties', ...this.basics(g)), ...this.usage(g)];
  }
  forMany(list) {
    const { doc, actions } = this, ids = list.map(g => g.id), widths = new Set(list.map(g => g.width));
    return [sec('', el('p.insp-count', t('{n} characters selected', { n: list.length }))),
      sec('Spacing', prop('Advance width', num(widths.size === 1 ? list[0].width : null, v => doc.change('Change width', d => ids.forEach(id => d.setGlyph(id, { width: Math.max(0, Math.round(v)) }))), { placeholder: t('mixed') })), btn('Side bearings…', 'kerning', () => actions.spacing(ids))),
      sec('Change', el('div.stack-btns', btn('Slant, scale, widen…', 'transform', () => actions.transform(ids)), btn('Build accented letters', 'accent', () => actions.buildAccents(ids)), btn('Merge overlaps', 'union', () => actions.mergeOverlaps(ids)))),
      sec('Export', el('div.stack-btns', btn('Export only these…', 'exportFile', () => actions.exportFont({ only: ids })), btn('Delete', 'trash', () => actions.deleteGlyphs(ids)))),
    ];
  }

  // ─── Glyph editor ──────────────────────────────────────────────────────────

  forGlyph(g) {
    const { doc, actions } = this, ed = this.viewer.editor, o = options, nodes = ed.nodes(), out = doc.outline(g);
    const res = [];
    if (state.tool === 'brush') res.push(sec('Brush',
      segmented([['round', 'Round'], ['flat', 'Broad nib']], o.brush.nib, v => { setOption('brush', { nib: v }); this.render(); }),
      prop('Stroke width', slider(10, 300, 5, o.brush.width, v => setOption('brush', { width: v }))),
      o.brush.nib === 'flat' ? prop('Nib angle', slider(0, 90, 5, o.brush.angle, v => setOption('brush', { angle: v }), v => `${v}°`)) : null,
      prop('Smoothing', slider(0, 1, 0.1, o.brush.smooth, v => setOption('brush', { smooth: v }), v => `${Math.round(v * 100)} %`)),
      checkboxEl('Pen pressure changes the width', o.brush.pressure, v => setOption('brush', { pressure: v }))));
    if (state.tool === 'rect') res.push(sec('Rectangle', prop('Corner radius', slider(0, 200, 5, o.radius, v => setOption('radius', v)))));
    if (nodes.length && state.tool !== 'brush') {
      const one = nodes.length === 1 ? nodes[0].p : null, same = k => (nodes.every(n => Math.round(n.p[k]) === Math.round(nodes[0].p[k])) ? nodes[0].p[k] : null);
      const type = nodes.every(n => n.p.s) ? 'smooth' : nodes.every(n => !n.p.s) ? 'corner' : '';
      res.push(sec(one ? 'Point' : 'Points', one ? null : el('p.insp-note', t('{n} points selected', { n: nodes.length })),
        segmented([['corner', 'Corner'], ['smooth', 'Smooth']], type, v => actions.setNodeType(v)),
        pair(prop('X', num(same('x'), v => ed.setPoint('x', Math.round(v)), { name: 'px', placeholder: t('mixed') })), prop('Y', num(same('y'), v => ed.setPoint('y', Math.round(v)), { name: 'py', placeholder: t('mixed') }))),
        el('div.stack-btns', btn('Straighten', 'line', () => actions.setNodeType('line')), btn('Delete', 'trash', () => ed.deleteSel()))));
    }
    res.push(sec('Glyph', ...this.basics(g)));
    if (out.contours.length) res.push(sec('Shape',
      el('div.tog-row', tool('flipH', 'Flip horizontally', () => ed.transformSel('Flip', [-1, 0, 0, 1, 0, 0])), tool('flipV', 'Flip vertically', () => ed.transformSel('Flip', [1, 0, 0, -1, 0, 0])),
        tool('rotateLeft', 'Rotate left 90°', () => ed.transformSel('Rotate', [0, 1, -1, 0, 0, 0])), tool('rotateRight', 'Rotate right 90°', () => ed.transformSel('Rotate', [0, -1, 1, 0, 0, 0])),
        tool('transform', 'Slant, scale, rotate…', () => actions.transformShape())),
      el('div.tog-row', tool('union', 'Merge shapes', () => actions.combine('unite')), tool('subtract', 'Subtract the selected shape', () => actions.combine('subtract')), tool('intersect', 'Keep only the overlap', () => actions.combine('intersect')),
        tool('reverse', 'Reverse path direction', () => actions.reversePaths()), tool('verified', 'Correct path directions', () => actions.fixPaths()))));
    res.push(...this.usage(g));
    res.push(sec('Helpers',
      checkboxEl('Show the letter from another font as a template', o.template.on, v => { setOption('template', { on: v }); this.render(); }),
      o.template.on ? selectEl([['sans', 'Sans serif'], ['serif', 'Serif'], ['mono', 'Monospaced'], ['cursive', 'Handwriting']], o.template.font, v => setOption('template', { font: v })) : null,
      checkboxEl('Snap to lines and points', o.snap, v => setOption('snap', v)),
      checkboxEl('Fill the shape', o.fill, v => setOption('fill', v)),
      doc.source ? null : checkboxEl('Space new letters automatically', o.autoSpace, v => { setOption('autoSpace', v); this.render(); }),
      !doc.source && o.autoSpace ? prop('Space beside a straight stem', slider(0, 200, 5, o.sideBearing, v => setOption('sideBearing', v))) : null));
    return res;
  }

  // ─── Spacing ───────────────────────────────────────────────────────────────

  forPair() {
    const sp = this.viewer.spacing, p = sp.pair(), { doc, actions } = this;
    if (!p) return [sec('', el('p.insp-note', t('Type some text above and click between two letters.')))];
    const label = g => (g.unicodes[0] > 32 ? String.fromCodePoint(g.unicodes[0]) : g.name);
    const side = g => { const b = doc.box(g); return sec(null, el('div.pair-h', el('strong', label(g)), el('span.muted', g.name)), pair(
      prop('Space left', num(b ? b.x0 : null, v => doc.change('Side bearings', d => d.setBearings(g.id, v, g.width - b.x1)), { disabled: !b })), prop('Space right', num(b ? g.width - b.x1 : null, v => doc.change('Side bearings', d => d.setBearings(g.id, null, v)), { disabled: !b })))); };
    return [
      sec('Kerning pair', el('div.pair-big', `${label(p.l)}${label(p.r)}`),
        prop('Kerning', num(p.value, v => sp.set(v), { step: 5, name: 'kern' })),
        el('div.row', btn('−10', null, () => sp.set(p.value - 10)), btn('+10', null, () => sp.set(p.value + 10)), btn('Reset', null, () => sp.set(0))),
        checkboxEl('Also for accented letters', options.kernAccents !== false, v => setOption('kernAccents', v))),
      side(p.l), p.r.id !== p.l.id ? side(p.r) : null,
      sec('Whole font', btn('Side bearings…', 'kerning', () => actions.spacing()), el('p.insp-note', t('Set the side bearings first and kern only the pairs that still look uneven.'))),
    ];
  }

  // ─── Preview ───────────────────────────────────────────────────────────────

  forPreview() {
    const pv = this.viewer.preview, o = options.preview, s = this.doc.source, axes = (s?.variable?.axes || []).filter(a => !a.hidden);
    const set = v => { setOption('preview', v); emit('zoom'); };
    const feats = [...new Set([...(s?.features || []), ...(this.doc.kern.size ? ['kern'] : []), ...(!s && this.doc.byUnicode(0xfb01) ? ['liga'] : [])])].filter(f => FEATURES[f] || /^(ss|cv)\d\d$/.test(f));
    return [
      sec('Text', selectEl([['waterfall', 'All sizes'], ['pangram', 'One sentence'], ['paragraph', 'Paragraph'], ['alphabet', 'Alphabet']], o.sample, v => { pv.own = ''; set({ sample: v }); this.render(); }),
        o.sample === 'waterfall' ? null : prop('Size', slider(8, 240, 1, o.size, v => set({ size: v }), v => `${v} px`)),
        prop('Line height', slider(0.8, 2.4, 0.05, o.line, v => set({ line: v }), v => v.toFixed(2))),
        el('div.row', segmented([['left', 'Left', 'alignLeft'], ['center', 'Centre', 'alignCenter'], ['right', 'Right', 'alignRight']], o.align, v => set({ align: v })), checkboxEl('Dark', o.invert, v => set({ invert: v })))),
      axes.length ? sec('Axes', ...axes.map(a => prop(a.name || a.tag, slider(a.min, a.max, a.max - a.min > 20 ? 1 : 0.01, pv.axes[a.tag], v => { pv.axes[a.tag] = v; pv.style(); }, v => String(Math.round(v * 100) / 100)))),
        s.variable.instances.length ? selectEl([['', 'Named styles…'], ...s.variable.instances.map((n, i) => [i, n.name || String(i + 1)])], '', v => { if (v === '') return; Object.assign(pv.axes, s.variable.instances[v].values); pv.style(); this.render(); }) : null,
        btn('Create a static font from this position…', 'duplicate', () => this.actions.makeInstance())) : null,
      feats.length ? sec('OpenType features', el('div.feat', ...feats.map(f => checkboxEl(FEATURES[f] || (f[0] === 's' ? t('Style set {n}', { n: +f.slice(2) }) : t('Variant {n}', { n: +f.slice(2) })), pv.features[f] ?? ON_BY_DEFAULT.has(f), v => { pv.features[f] = v; pv.style(); })))) : null,
      sec('Print', btn('Specimen as PDF', 'fileText', () => this.actions.specimen())),
    ];
  }
}

