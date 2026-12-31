// inspector.js
// Right-hand properties panel: tool options, the selected object's
// properties, or document information when nothing is selected.

import { state, emit, on, saveToolOpts, select } from './store.js';
import { el, colorRow, slider, selectEl, segmented, formatBytes, checkboxEl } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { restyle } from './rich.js';
import { describe, measureText, fitText, bounds } from './objects.js';

const TOOL_NAMES = {
  text: 'Add text', editText: 'Edit text & images', highlight: 'Highlight', underline: 'Underline', strike: 'Strikethrough',
  pen: 'Draw', rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', note: 'Note',
  whiteout: 'Whiteout', redact: 'Redact', hand: 'Hand', select: 'Select',
  link: 'Link', textField: 'Text field', checkField: 'Checkbox', radioField: 'Option button', listField: 'Drop-down list', sigField: 'Signature field',
};

const TOOL_HELP = {
  select: 'Click an object to select it. Drag to move, use the handles to resize, double-click text to edit. Select text to highlight or copy it.',
  hand: 'Drag to scroll. Hold Space with any tool to pan.',
  text: 'Click anywhere on a page to start typing.',
  editText: 'Everything outlined can be changed right on the page. Click text to type in it, drag an image to move it, use its handles to resize it, or press Delete to remove it.',
  highlight: 'Select text to highlight it, or drag a box over images and scans.',
  underline: 'Select text to underline it.',
  strike: 'Select text to strike it through.',
  pen: 'Draw freehand. Shift draws straight lines with the line tool.',
  rect: 'Drag to draw. Hold Shift for a square.',
  ellipse: 'Drag to draw. Hold Shift for a circle.',
  line: 'Drag to draw. Hold Shift to snap to 45°.',
  arrow: 'Drag to draw. Hold Shift to snap to 45°.',
  note: 'Click to place a sticky note.',
  whiteout: 'Drag over content to cover it with a solid colour.',
  redact: 'Drag over content to mark it. When you save, everything under the marks is permanently removed.',
  link: 'Drag a box over the text or area that should be clickable, then enter a web address or a page number.',
  textField: 'Drag a box where people should type. The saved PDF can be filled in with any PDF reader.',
  checkField: 'Click where the checkbox should go.',
  radioField: 'Click once for each option. Only one option of a group can be chosen.',
  listField: 'Drag a box, then write the choices in the panel, one per line.',
  sigField: 'Drag a box where the document should be signed. Signing apps recognise it as a signature field.',
};

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    on('selection', () => this.render());
    on('tool', () => this.render());
    on('editing', () => this.render());
    on('page', () => { if (!state.selection && (state.tool === 'select' || state.tool === 'hand')) this.render(); });
    on('objchange', () => this.renderGeometry?.());
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => { if (!this.busy) this.render(); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  render() {
    const doc = this.doc;
    const root = this.root;
    this.renderGeometry = null;
    if (!doc) { root.replaceChildren(); return; }
    const found = state.selection && doc.findObject(state.selection.objId);
    if (found) return this.renderObject(found);
    const tool = state.tool === 'shape' ? state.sub.shape : state.tool;
    if (tool !== 'select' && tool !== 'hand' && tool !== 'place') return this.renderTool(tool);
    this.renderDocument();
  }

  section(title, ...children) {
    return el('section.insp-sec', title ? el('h3', t(title)) : null, ...children);
  }

  prop(label, control) {
    return el('div.prop', el('span.prop-label', t(label)), control);
  }

  // ─── Tool options ───────────────────────────────────────────────────────────

  renderTool(tool) {
    const opts = state.opts[tool];
    const set = (key, value) => { opts[key] = value; saveToolOpts(); emit('toolopts', tool); };
    const parts = [el('div.insp-title', el('span', { html: icon(toolIcon(tool), 18) }), t(TOOL_NAMES[tool] || tool))];
    if (TOOL_HELP[tool]) parts.push(el('p.insp-help', t(TOOL_HELP[tool])));
    if (opts) parts.push(this.section('Defaults', ...this.controls(tool === 'pen' ? 'ink' : tool, opts, set)));
    this.root.replaceChildren(...parts);
  }

  /** Controls for an object type, bound to a plain object of values. */
  controls(type, o, set) {
    const c = [];
    const color = (label, key, allowNone) => c.push(this.prop(label, colorRow(o[key], v => set(key, v), { allowNone })));
    const width = (key = 'width') => c.push(this.prop('Line width', slider(0.5, 16, 0.5, o[key] ?? 2, (v, final) => set(key, v, final), v => `${v} pt`)));
    const opacity = (key = 'opacity') => c.push(this.prop('Opacity', slider(0.1, 1, 0.05, o[key] ?? 1, (v, final) => set(key, v, final), v => `${Math.round(v * 100)}%`)));
    switch (type) {
      case 'text': {
        const size = el('input.input.num', { type: 'number', min: 4, max: 300, step: 0.5, value: o.size });
        size.addEventListener('change', () => set('size', Math.max(4, Math.min(300, +size.value || 12))));
        c.push(this.prop('Font', el('div.row',
          selectEl([...(o.original?.styles[0].face ? [['original', 'Original font']] : []), ['helvetica', 'Sans serif'], ['times', 'Serif'], ['courier', 'Monospace']],
            o.original?.styles[0].face && !o.replaced ? 'original' : o.font || 'helvetica', v => { set('font', v); if (v === 'original' || o.original) this.render(); }),
          size, el('span.unit', 'pt'))));
        const toggle = (key, ic, tip) => {
          const b = el('button.tog', { type: 'button', 'aria-pressed': String(!!o[key]), 'data-tip': tip, html: icon(ic, 16) });
          b.addEventListener('click', () => { const v = !o[key]; b.setAttribute('aria-pressed', String(v)); set(key, v); });
          return b;
        };
        c.push(this.prop('Style', el('div.row',
          el('div.tog-group', toggle('bold', 'bold', 'Bold'), toggle('italic', 'italic', 'Italic')),
          segmented([['left', 'Align left', 'alignLeft'], ['center', 'Centre', 'alignCenter'], ['right', 'Align right', 'alignRight'], ...(o.runs && o.wrap ? [['justify', 'Justified', 'alignJustify']] : [])], o.align || 'left', v => set('align', v)))));
        color('Colour', 'color');
        if (o.id) color('Background', 'fill', true);
        if (o.cover) c.push(this.prop('Cover colour', colorRow(o.cover.fill, v => set('cover.fill', v))));
        break;
      }
      case 'rect': case 'ellipse':
        color('Border', 'stroke', true); color('Fill', 'fill', true); width(); opacity(); break;
      case 'line': case 'arrow':
        color('Colour', 'stroke'); width(); opacity();
        c.push(this.prop('Ends', segmented([['line', 'Line', 'line'], ['arrow', 'Arrow', 'arrow']], type, v => set('type', v))));
        break;
      case 'ink':
        color('Colour', 'stroke'); width(); opacity(); break;
      case 'highlight':
        color('Colour', 'color'); opacity(); break;
      case 'underline': case 'strike':
        color('Colour', 'color'); break;
      case 'whiteout':
        color('Fill', 'fill'); break;
      case 'note':
        color('Colour', 'color'); break;
      case 'stamp': {
        color('Colour', 'color');
        break;
      }
      case 'redact':
        c.push(el('p.insp-help', t('Everything under this box (text, images, drawings) is permanently removed when you save. The page is turned into an image so nothing can be recovered.')));
        break;
      case 'image':
        opacity(); break;
      case 'link': {
        const url = el('input.input', { value: o.url || '', placeholder: 'https://…' });
        url.addEventListener('change', () => { set('url', url.value.trim()); if (url.value.trim()) set('dest', null); });
        const dest = el('input.input.num', { type: 'number', min: 1, value: o.dest || '' });
        dest.addEventListener('change', () => { set('dest', +dest.value || null); if (+dest.value) set('url', ''); });
        c.push(this.prop('Web address', url), this.prop('Or go to page', dest));
        break;
      }
      case 'field': {
        const name = el('input.input', { value: o.name || '' });
        name.addEventListener('change', () => set('name', name.value.trim() || o.name));
        c.push(this.prop(o.kind === 'radio' ? 'Name of the group' : 'Field name', name));
        if (o.kind === 'radio') {
          const value = el('input.input', { value: o.value || '' });
          value.addEventListener('change', () => set('value', value.value.trim() || o.value));
          c.push(this.prop('Option', value));
        }
        if (o.kind === 'select') {
          const list = el('textarea.input', { rows: 5 }, (o.options || []).join('\n'));
          list.addEventListener('change', () => set('options', [...new Set(list.value.split('\n').map(s => s.trim()).filter(Boolean))]));
          c.push(this.prop('Choices, one per line', list));
        }
        if (o.kind === 'text') c.push(checkboxEl('Several lines', !!o.multiline, v => set('multiline', v)));
        break;
      }
    }
    return c;
  }

  // ─── Selected object ────────────────────────────────────────────────────────

  renderObject({ page, obj }) {
    const doc = this.doc;
    let before = null;
    const set = (key, value, final = true) => {
      if (!before) before = doc.snapshot();
      if (key === 'cover.fill') obj.cover.fill = value;
      else if (key === 'type') obj.type = value;
      else if (obj.type === 'text') restyle(obj, key, value);
      else obj[key] = value;
      if (obj.type === 'text') fitText(obj, page);
      // Newly drawn objects of this kind use the same settings
      const toolKey = obj.type === 'ink' ? 'pen' : obj.type;
      if (state.opts[toolKey] && key in state.opts[toolKey] && key !== 'text' && !obj.runs) { state.opts[toolKey][key] = value; saveToolOpts(); }
      this.viewer.refreshPage(page.id);
      if (final) {
        this.busy = true;
        doc.commitFrom(`Change ${describe(obj).toLowerCase()}`, before);
        this.busy = false;
        before = null;
        if (key === 'type') this.render();
      }
    };
    const head = el('div.insp-title', el('span', { html: icon(objIcon(obj), 18) }), t(describe(obj)),
      el('div.grow'),
      el('button.icon-btn.sm', { 'data-tip': 'Duplicate', 'data-key': 'Mod+D', html: icon('duplicate', 16), onclick: () => this.actions.duplicateObject() }),
      el('button.icon-btn.sm', { 'data-tip': 'Delete', 'data-key': 'Delete', html: icon('trash', 16), onclick: () => this.actions.deleteObject(obj.id) }));
    const parts = [head];
    const ctrl = this.controls(obj.type, obj, set);
    if (ctrl.length) parts.push(this.section('Appearance', ...ctrl));

    if (obj.type === 'note' || obj.type === 'stamp') {
      const ta = obj.type === 'note'
        ? el('textarea.input', { rows: 5, placeholder: t('Write a note…') }, obj.text || '')
        : el('input.input', { value: obj.text || '' });
      ta.addEventListener('input', () => set('text', ta.value, false));
      ta.addEventListener('change', () => set('text', ta.value, true));
      const extra = [];
      if (obj.type === 'stamp') {
        const sub = el('input.input', { value: obj.sub || '', placeholder: t('Optional second line') });
        sub.addEventListener('input', () => set('sub', sub.value, false));
        sub.addEventListener('change', () => set('sub', sub.value, true));
        extra.push(this.prop('Second line', sub));
      }
      if (obj.type === 'note') {
        const author = el('input.input', { value: obj.author || '', placeholder: t('Your name') });
        author.addEventListener('change', () => { set('author', author.value); state.author = author.value; localStorage.setItem('pdfstudio.author', author.value); });
        extra.push(this.prop('Author', author));
      }
      parts.push(this.section(obj.type === 'note' ? 'Note' : 'Text', ta, ...extra));
      if (obj.type === 'note') this.noteInput = ta;
    }

    if (obj.type === 'text') {
      parts.push(el('p.insp-help', t(state.editingId === obj.id ? 'Typing… Click outside or press Esc when done.' : 'Double-click the text to edit it.')));
    }

    // Position and size in points
    const geo = el('div.geo');
    const renderGeometry = () => {
      const b = bounds(obj, page);
      const field = (label, value, key) => {
        const input = el('input.input.num', { type: 'number', step: 1, value: Math.round(value) });
        input.addEventListener('change', () => {
          const v = +input.value;
          const bb = bounds(obj, page);
          const before2 = doc.snapshot();
          const target = { ...bb };
          if (key === 'x') target.x = v / page.w;
          if (key === 'y') target.y = v / page.h;
          if (key === 'w') target.w = Math.max(1, v) / page.w;
          if (key === 'h') target.h = Math.max(1, v) / page.h;
          import('./objects.js').then(({ reshape, move, RESIZABLE }) => {
            if ((key === 'w' || key === 'h') && RESIZABLE.has(obj.type)) reshape(obj, bb, target);
            else move(obj, target.x - bb.x, target.y - bb.y);
            this.viewer.refreshPage(page.id);
            doc.commitFrom('Move', before2);
          });
        });
        return el('label.geo-field', el('span', label), input);
      };
      geo.replaceChildren(field('X', b.x * page.w, 'x'), field('Y', b.y * page.h, 'y'), field('W', b.w * page.w, 'w'), field('H', b.h * page.h, 'h'));
    };
    renderGeometry();
    this.renderGeometry = renderGeometry;
    parts.push(this.section('Position (pt)', geo));

    parts.push(this.section('Arrange', el('div.row.wrap',
      el('button.btn.sm', { onclick: () => this.actions.arrange('front') }, el('span', { html: icon('bringFront', 14) }), t('Bring to front')),
      el('button.btn.sm', { onclick: () => this.actions.arrange('back') }, el('span', { html: icon('sendBack', 14) }), t('Send to back')))));
    this.root.replaceChildren(...parts);
  }

  focusNote() { this.noteInput?.focus(); }

  // ─── Document info ──────────────────────────────────────────────────────────

  renderDocument() {
    const doc = this.doc;
    const page = doc.pages[this.viewer.current];
    const disp = page ? doc.displaySize(page) : null;
    const mm = v => Math.round(v / 72 * 25.4);
    const size = [...doc.sources.values()].reduce((s, x) => s + x.bytes.length, 0);
    const objects = doc.pages.reduce((n, p) => n + p.objects.length, 0);
    const rows = [
      ['File', doc.name],
      ['Pages', String(doc.pages.length)],
      disp ? ['Page size', `${mm(disp.w)} × ${mm(disp.h)} mm · ${paperName(disp.w, disp.h)}`] : null,
      ['Original size', formatBytes(size)],
      ['Edits', objects ? String(objects) : t('None')],
    ].filter(Boolean);
    const quick = [
      ['text', 'Add text', () => this.actions.tool('text')],
      ['editText', 'Edit text', () => this.actions.tool('editText')],
      ['signature', 'Sign', () => this.actions.sign()],
      ['highlight', 'Highlight', () => this.actions.tool('highlight')],
      ['form', 'Fill form', () => this.actions.fillForm()],
      ['pages', 'Organise pages', () => this.actions.organize()],
      ['compress', 'Compress', () => this.actions.run('compress')],
      ['redact', 'Redact', () => this.actions.tool('redact')],
    ];
    this.root.replaceChildren(
      el('div.insp-title', el('span', { html: icon('fileText', 18) }), t('Document')),
      this.section(null, el('dl.info', ...rows.flatMap(([k, v]) => [el('dt', t(k)), el('dd', { title: v }, v)]))),
      this.section('Quick actions', el('div.quick', ...quick.map(([ic, label, fn]) =>
        el('button.quick-btn', { onclick: fn }, el('span', { html: icon(ic, 20) }), el('span', t(label)))))),
      this.section(null, el('button.btn.block', { onclick: () => this.actions.run('properties') }, t('Document properties…'))),
    );
  }
}

function paperName(w, h) {
  const a = Math.min(w, h), b = Math.max(w, h);
  const near = (x, y) => Math.abs(a - x) < 3 && Math.abs(b - y) < 3;
  if (near(595.28, 841.89)) return 'A4';
  if (near(419.53, 595.28)) return 'A5';
  if (near(841.89, 1190.55)) return 'A3';
  if (near(612, 792)) return 'Letter';
  if (near(612, 1008)) return 'Legal';
  return t('Custom');
}

function toolIcon(tool) {
  return { pen: 'pen', select: 'select', hand: 'hand', textField: 'field', checkField: 'checkbox', radioField: 'radio', listField: 'listField', sigField: 'sigField' }[tool] || tool;
}

function objIcon(o) {
  if (o.type === 'image' && o.signature) return 'signature';
  if (o.type === 'field') return { text: 'field', check: 'checkbox', radio: 'radio', select: 'listField', sig: 'sigField' }[o.kind];
  return { ink: 'pen' }[o.type] || o.type;
}

export { select };
