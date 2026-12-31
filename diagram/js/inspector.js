// inspector.js
// Right-hand properties panel: the selected shapes, topics or connectors, or the whole
// diagram when nothing is selected.

import { state, emit, on, prefs } from './store.js';
import { el, colorRow, slider, segmented, checkboxEl } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { SHAPES } from './shapes.js';
import { THEMES, LOOKS, themeOf } from './themes.js';
import { context, resolve, LAYOUTS } from './tree.js';
import { ENDS } from './scene.js';
import { shapeThumb } from './sidebar.js';

const DASHES = [['', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted']];
const ROUTES = [['ortho', 'Right-angled', 'routeOrtho'], ['curve', 'Curved', 'routeCurve'], ['straight', 'Straight', 'routeStraight']];

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions; this.doc = null; this.pending = null;
    on('selection', () => this.render());
    on('tool', () => this.render());
    on('objchange', () => this.geo?.());
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc; this.pending = null;
    this.onChange = () => { if (!this.busy) this.render(); else this.geo?.(); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  /** Change something; with final = false (a slider being dragged) the steps merge into one undo step. */
  edit(label, fn, final = true) {
    const doc = this.doc;
    this.pending ||= { label, before: doc.snapshot() };
    this.busy = !final;
    try {
      fn();
      if (final) { const p = this.pending; this.pending = null; doc.commitFrom(p.label, p.before); } else { doc.cached = undefined; this.viewer.render(); }
    } finally { this.busy = false; }
  }
  each(list, label, fn, final = true) { const ids = list.map(o => o.id); this.edit(label, () => ids.forEach(id => { const o = this.doc.get(id); if (o) fn(o); }), final); }

  section(title, ...c) { return el('section.insp-sec', title ? el('h3', t(title)) : null, ...c.filter(Boolean)); }
  prop(label, c) { return el('div.prop', el('span.prop-label', t(label)), c); }
  title(ic, text, extra) { return el('div.insp-title', el('span', { html: icon(ic, 18) }), el('span.grow', text), extra || null); }
  toggles(items) { return el('div.tog-group', ...items.map(([ic, tip, onNow, fn]) => el('button.tog', { type: 'button', 'aria-pressed': String(!!onNow), 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: fn }))); }
  btn(ic, label, fn, props = {}) { return el('button.btn.sm', { onclick: fn, ...props }, el('span', { html: icon(ic, 15) }), t(label)); }

  render() {
    this.geo = null;
    if (!this.doc) { this.root.replaceChildren(); return; }
    const nodes = this.viewer.selectedNodes(), edges = this.viewer.selectedEdges();
    const parts = nodes.length ? this.nodes(nodes, edges) : edges.length ? this.edges(edges) : state.tool === 'connect' ? this.connectTool() : this.diagram();
    const top = this.sameAs === state.selection.join() ? this.root.scrollTop : 0;
    this.sameAs = state.selection.join();
    this.root.replaceChildren(...parts.filter(Boolean));
    this.root.scrollTop = top;
  }

  // ─── The whole diagram ──────────────────────────────────────────────────────

  diagram() {
    const { data } = this.doc, a = this.actions;
    return [
      this.title('diagram', t('Diagram')),
      this.section('Theme', el('div.theme-grid', ...THEMES.map(th => el('button.theme-card', { type: 'button', 'aria-pressed': String(themeOf(data).id === th.id), onclick: () => this.edit('Theme', () => { this.doc.data.theme = th.id; }), dataset: { theme: th.id }, style: { background: th.bg, color: th.ink } },
        el('span.theme-dots', ...th.colors.slice(0, 5).map(c => el('i', { style: { background: c } }))), el('span', t(th.name)))))),
      this.section('Canvas', checkboxEl('Show grid', this.viewer.grid, () => { this.viewer.toggleGrid(); emit('view'); }), checkboxEl('Snap to grid and shapes', this.viewer.snap, () => { this.viewer.toggleSnap(); emit('view'); })),
      data.nodes.some(n => !n.parent && !n.tree) && data.edges.length ? this.section('Arrange', el('p.field-hint', t('Lays out the flowchart along its connectors.')), el('div.row.wrap', this.btn('treeDown', 'Top to bottom', () => a.arrangeFlow('down')), this.btn('treeRight', 'Left to right', () => a.arrangeFlow('right')))) : null,
      this.section('Quick start', el('div.quick', ...[['textTo', 'Text to diagram', () => a.run('textTo')], ['mindmap', 'Mind map', () => a.addTree('mind')], ['orgchart', 'Org chart', () => a.addTree('org')], ['exportFile', 'Export', () => a.run('export')]].map(([ic, l, fn]) => el('button.quick-btn', { onclick: fn }, el('span', { html: icon(ic, 22) }), el('span', t(l)))))),
      el('p.insp-help', t('Tip: double-click the canvas to add a shape. Point at a shape and use its arrows to add the next one or drag a connector.')),
    ];
  }

  connectTool() {
    const d = this.viewer.edgeDefaults(), save = q => { prefs('edge', { ...d, ...q }); this.render(); };
    return [this.title('connect', t('Connector')), el('p.insp-help', t('Drag from one shape to another. Drop on empty canvas to add a new shape.')),
      this.section('Line', segmented(ROUTES, d.route, v => save({ route: v }))), this.section('Ends', this.endsRow(d, (k, v) => save({ [k]: v })))];
  }

  // ─── Connectors ─────────────────────────────────────────────────────────────

  endsRow(e, fn) {
    const sel = (k, def) => { const s = el('select.input', { 'aria-label': t(k === 'start' ? 'Start' : 'End') }, ENDS.map(([v, l]) => el('option', { value: v, selected: (e[k] || def) === v }, t(l)))); s.addEventListener('change', () => fn(k, s.value)); return s; };
    return el('div.stack.tight', this.prop('Start', sel('start', 'none')), this.prop('End', sel('end', 'arrow')));
  }

  edges(edges) {
    const e = edges[0], th = themeOf(this.doc.data), a = this.actions;
    const set = (label, fn, final) => this.each(edges, label, fn, final);
    const remember = q => prefs('edge', { route: q.route || 'ortho', start: q.start || 'none', end: q.end || 'arrow' });
    const text = el('textarea.input', { rows: 2, placeholder: t('Label') });
    text.value = edges.length === 1 ? e.text || '' : '';
    text.addEventListener('keydown', ev => ev.stopPropagation());
    text.addEventListener('change', () => set('Edit text', o => { if (text.value.trim()) o.text = text.value.trim(); else delete o.text; }));
    return [
      this.title('connect', edges.length > 1 ? t('{n} connectors', { n: edges.length }) : t('Connector')),
      this.section('Line', segmented(ROUTES, e.route || 'ortho', v => { set('Line style', o => { o.route = v; if (v !== 'ortho') delete o.pts; }); remember({ ...e, route: v }); }),
        segmented(DASHES, e.dash || '', v => set('Line style', o => { if (v) o.dash = v; else delete o.dash; })),
        this.prop('Width', slider(1, 8, 0.2, e.sw ?? 1.6, (v, f) => set('Line width', o => { o.sw = v; }, f), v => `${v} px`)),
        colorRow(e.stroke || th.line, (c) => set('Colour', o => { o.stroke = c; }), { palette: [th.line, ...th.colors] })),
      this.section('Ends', this.endsRow(e, (k, v) => { set('Connector ends', o => { o[k] = v; }); remember({ ...e, [k]: v }); }), el('div.row.wrap', this.btn('swapEnds', 'Swap direction', () => a.reverseEdges()), e.pts ? this.btn('route', 'Reset route', () => set('Reset route', o => { delete o.pts; })) : null)),
      edges.length === 1 ? this.section('Label', text, e.text ? this.prop('Size', slider(8, 28, 1, e.size || 13, (v, f) => set('Text size', o => { o.size = v; }, f), v => `${v} px`)) : null) : null,
      e.pts || edges.length > 1 ? null : el('p.insp-help', t('Drag the ends to other shapes, the middle bars to change the route, and the label along the line.')),
    ];
  }

  // ─── Shapes and topics ──────────────────────────────────────────────────────

  nodes(nodes, edges) {
    const ctx = context(this.doc.data), n = nodes[0], st = resolve(n, ctx), th = ctx.theme, a = this.actions;
    const single = nodes.length === 1, info = ctx.info.get(n.id), tree = info.root?.tree;
    const allTree = nodes.every(q => ctx.isTree(q));
    const set = (label, fn, final) => this.each(nodes, label, fn, final);
    const total = nodes.length + edges.length;
    const special = ['icon', 'image'].includes(st.shape);
    const parts = [this.title(allTree ? (tree?.look === 'org' ? 'orgchart' : 'mindmap') : 'shapes', total > 1 ? t('{n} objects', { n: total }) : allTree ? t(n.parent ? (tree.look === 'org' ? 'Position' : 'Topic') : tree.look === 'org' ? 'Org chart' : 'Main topic') : t(st.def.name),
      n.locked ? el('span.muted', { html: icon('lock', 15) }) : null)];

    if (single && allTree) {
      parts.push(this.section(tree.look === 'org' ? 'Position' : 'Topic', el('div.row.wrap', this.btn('topicChild', tree.look === 'org' ? 'Add report' : 'Add subtopic', () => a.addChild(n.id)), n.parent ? this.btn('topicSibling', tree.look === 'org' ? 'Add colleague' : 'Add next topic', () => a.addSibling(n.id)) : null,
        ctx.kids(n.id).length ? this.btn('collapse', n.collapsed ? 'Expand branch' : 'Collapse branch', () => a.toggleCollapse(n.id)) : null, n.parent ? this.btn('detach', 'Detach', () => a.detachTopic(n.id, 60, 60)) : null)));
    }
    if (allTree) {
      const root = info.root, rset = (label, fn) => this.each([root], label, fn);
      parts.push(this.section('Tree layout', segmented(LAYOUTS, tree.layout, v => rset('Tree layout', o => { o.tree.layout = v; })),
        this.prop('Lines', segmented([['curve', 'Curved', 'routeCurve'], ['elbow', 'Right-angled', 'routeOrtho'], ['straight', 'Straight', 'routeStraight']], tree.line || 'curve', v => rset('Line style', o => { o.tree.line = v; }))),
        this.prop('Style', segmented([['mind', 'Mind map'], ['org', 'Cards'], ['tree', 'Boxes']], tree.look || 'mind', v => rset('Tree style', o => { o.tree.look = v; }))),
        this.prop('Spacing', segmented([['compact', 'Compact'], ['normal', 'Normal'], ['wide', 'Wide']], tree.gap || 'normal', v => rset('Spacing', o => { o.tree.gap = v; }))),
        ['down', 'up'].includes(tree.layout) ? checkboxEl('Stack the last level', !!tree.hang, v => rset('Tree layout', o => { o.tree.hang = v; })) : null));
    }

    if (!special) {
      const choice = Object.entries(SHAPES).filter(([, s]) => s.cat);
      parts.push(this.section('Shape', el('div.shape-row', el('button.shape-pick', { type: 'button', 'data-menu-trigger': '', 'data-tip': 'Change shape', html: shapeThumb(st.def.underline ? 'text' : st.shape, 40, 28) + icon('chevronDown', 12), onclick: ev => this.shapeMenu(ev.currentTarget, choice, set, allTree) }), segmented(LOOKS, st.look, v => set('Style', o => { o.look = v; delete o.fill; delete o.stroke; delete o.color; })))));
    }
    const slots = el('div.swatches', ...th.colors.map((c, i) => el(`button.sw${(st.slot || 0) % th.colors.length === i && !n.fill ? '.on' : ''}`, { type: 'button', style: { '--c': c }, 'aria-label': `${t('Theme colour')} ${i + 1}`, 'data-tip': 'Theme colour', dataset: { slot: i }, onclick: () => set('Colour', o => { o.c = i; delete o.fill; delete o.stroke; delete o.color; }) })));
    const own = el('details.adv', { open: !!(n.fill || n.stroke || this.advOpen) }, el('summary', t('Own colours')), el('div.stack.tight',
      st.shape === 'icon' ? null : this.prop('Fill', colorRow(st.fill, c => set('Fill', o => { o.fill = c || 'none'; }), { allowNone: true })),
      st.shape === 'icon' ? null : this.prop('Outline', colorRow(st.stroke, c => set('Outline', o => { o.stroke = c || 'none'; }), { allowNone: true })),
      this.prop(st.shape === 'icon' ? 'Icon' : 'Text', colorRow(n.color || (st.shape === 'icon' ? st.base : st.color), c => set('Text colour', o => { o.color = c; })))));
    own.addEventListener('toggle', () => { this.advOpen = own.open; });
    parts.push(this.section('Colour', slots, own));
    if (st.shape !== 'icon') parts.push(this.section('Outline', segmented(DASHES, n.dash || '', v => set('Outline', o => { if (v) o.dash = v; else delete o.dash; })), this.prop('Width', slider(0.5, 8, 0.5, st.sw, (v, f) => set('Outline', o => { o.sw = v; }, f), v => `${v} px`))));

    parts.push(this.section('Text',
      this.prop('Size', slider(8, 60, 1, Math.round(st.size), (v, f) => set('Text size', o => { o.size = v; }, f), v => `${v} px`)),
      el('div.row.wrap', this.toggles([['bold', 'Bold', st.bold, () => set('Bold', o => { o.bold = !st.bold; })], ['italic', 'Italic', st.italic, () => set('Italic', o => { o.italic = !st.italic; })]]),
        this.toggles([['alignLeft', 'Left', st.align === 'left', () => set('Align text', o => { o.align = 'left'; })], ['alignCenter', 'Centre', st.align === 'center', () => set('Align text', o => { o.align = 'center'; })], ['alignRight', 'Right', st.align === 'right', () => set('Align text', o => { o.align = 'right'; })]]),
        allTree || special ? null : this.toggles([['valignT', 'Top', st.valign === 'top', () => set('Align text', o => { o.valign = 'top'; })], ['valignM', 'Middle', st.valign === 'middle', () => set('Align text', o => { o.valign = 'middle'; })], ['valignB', 'Bottom', st.valign === 'bottom', () => set('Align text', o => { o.valign = 'bottom'; })]])),
      st.def.table ? el('p.field-hint', t('The first line is the title, every other line a row.')) : st.card ? el('p.field-hint', t('The first line is the name, the lines below are shown smaller.')) : null));

    if (nodes.some(q => SHAPES[q.shape]?.turns)) parts.push(this.section(null, el('div.row.wrap', this.btn('rotateRight', 'Turn by 90°', () => set('Turn', o => {
      if (!SHAPES[o.shape]?.turns) return;
      const { w, h } = o;
      o.x += (w - h) / 2; o.y += (h - w) / 2; o.w = h; o.h = w; o.turn = ((o.turn || 0) + 1) % 4;
    })))));
    if (total > 1) {
      parts.push(this.section('Align', el('div.align-row', ...[['alignL', 'Left', 'left'], ['alignCH', 'Centre', 'hcenter'], ['alignR', 'Right', 'right'], ['alignT', 'Top', 'top'], ['alignCV', 'Middle', 'vcenter'], ['alignB', 'Bottom', 'bottom']].map(([ic, l, w]) => el('button.icon-btn', { 'data-tip': l, html: icon(ic, 17), onclick: () => a.align(w) })),
        el('div.tb-sep'), el('button.icon-btn', { 'data-tip': 'Distribute horizontally', html: icon('distH', 17), disabled: nodes.length < 3, onclick: () => a.distribute('x') }), el('button.icon-btn', { 'data-tip': 'Distribute vertically', html: icon('distV', 17), disabled: nodes.length < 3, onclick: () => a.distribute('y') })),
      el('div.row.wrap', n.group && nodes.every(q => q.group === n.group) ? this.btn('ungroup', 'Ungroup', () => a.ungroup()) : this.btn('group', 'Group', () => a.group()), allTree ? null : this.btn('arrange', 'Arrange', () => a.arrangeFlow()))));
    } else if (!allTree) {
      const f = (label, key, min) => { const i = el('input.input', { type: 'number', value: Math.round(n[key]), 'aria-label': label }); i.addEventListener('keydown', ev => ev.stopPropagation()); i.addEventListener('change', () => { const v = Math.max(min, Math.min(1e5, Number(i.value) || min)); set('Position and size', o => { o[key] = v; }); }); return [key, i, el('label.geo-field', el('span', label), i)]; };
      const F = [f('X', 'x', -1e5), f('Y', 'y', -1e5), f(t('W'), 'w', 12), f(t('H'), 'h', 12)];
      parts.push(this.section('Position and size', el('div.geo', ...F.map(q => q[2]))));
      this.geo = () => { const o = this.doc.get(n.id); if (o) for (const [k, i] of F) if (document.activeElement !== i) i.value = Math.round(o[k]); };
    } else if (n.mw) parts.push(this.section('Width', this.btn('fitWidth', 'Fit to text', () => set('Resize', o => { delete o.mw; }))));

    parts.push(this.section(null, el('div.row.wrap', n.locked ? this.btn('unlock', 'Unlock', () => a.toggleLock()) : null, this.btn('trash', 'Delete', () => a.deleteSelection()))));
    return parts;
  }

  shapeMenu(button, choice, set, tree) {
    document.querySelector('.shape-pop')?.remove();
    const pop = el('div.menu.shape-pop', el('div.shape-grid', tree ? el('button.shape-cell', { 'data-tip': 'Automatic', html: icon('wand', 20), onclick: () => { close(); set('Change shape', o => { delete o.shape; }); } }) : null,
      ...choice.filter(([id]) => !SHAPES[id].life && (!tree || !SHAPES[id].container && !SHAPES[id].table && id !== 'actor')).map(([id, s]) => el('button.shape-cell', { 'data-tip': s.name, 'aria-label': t(s.name), html: shapeThumb(id, 40, 30), onclick: () => { close(); set('Change shape', o => { o.shape = id; }); } }))));
    const outside = e => { if (!pop.contains(e.target)) close(); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const close = () => { pop.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); };
    document.body.append(pop);
    const b = button.getBoundingClientRect(), p = pop.getBoundingClientRect();
    pop.style.left = `${Math.max(6, Math.min(b.left, innerWidth - p.width - 6))}px`;
    pop.style.top = `${Math.max(6, Math.min(b.bottom + 4, innerHeight - p.height - 6))}px`;
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key, true); });
  }
}
