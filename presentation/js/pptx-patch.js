// pptx-patch.js
// Changes a shape inside its original PowerPoint XML: place, text, fill, outline, shadow.
// Everything else the shape has (gradients, links, autofit, 3D …) stays. patchShape says
// false when a change can't be made this way; then the shape is written anew.

import { PT } from './doc.js';
import { resolveColor } from './themes.js';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const kid = (node, name) => (node ? [...node.children].find(c => c.localName === name) || null : null);
const kids = (node, name) => (node ? [...node.children].filter(c => c.localName === name) : []);
const make = (doc, name, attrs = {}) => { const n = doc.createElementNS(A, `a:${name}`); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
const solid = (doc, color) => { const f = make(doc, 'solidFill'), c = make(doc, 'srgbClr', { val: color.replace('#', '').toUpperCase() }); f.append(c); return f; };
/** Puts a child where the order of the schema wants it, in place of those it replaces. */
function place(parent, node, order, replaces = [node.localName]) {
  for (const c of [...parent.children]) if (replaces.includes(c.localName)) c.remove();
  const rest = order.slice(order.indexOf(node.localName) + 1), next = [...parent.children].find(c => rest.includes(c.localName));
  if (next) next.before(node); else parent.append(node);
}
const FILLS = ['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'];
const SP = ['xfrm', 'custGeom', 'prstGeom', ...FILLS, 'ln', 'effectLst', 'effectDag', 'scene3d', 'sp3d', 'extLst'];
const LN = [...FILLS, 'prstDash', 'custDash', 'round', 'bevel', 'miter', 'headEnd', 'tailEnd', 'extLst'];
const RPR = ['ln', ...FILLS, 'effectLst', 'effectDag', 'highlight', 'uLnTx', 'uLn', 'uFillTx', 'uFill', 'latin', 'ea', 'cs', 'sym', 'hlinkClick', 'hlinkMouseOver', 'rtl', 'extLst'];
const PPR = ['lnSpc', 'spcBef', 'spcAft', 'buClrTx', 'buClr', 'buSzTx', 'buSzPct', 'buSzPts', 'buFontTx', 'buFont', 'buNone', 'buAutoNum', 'buChar', 'buBlip', 'tabLst', 'defRPr', 'extLst'];

const TEXT_KEYS = ['paras', 'size', 'color', 'font'];
const CAN = {
  sp: [...TEXT_KEYS, 'valign', 'fill', 'grad', 'stroke', 'strokeW', 'dash', 'shadow'],
  cxnSp: ['stroke', 'strokeW', 'dash', 'shadow'],
  pic: ['stroke', 'strokeW', 'dash', 'shadow', 'alt'],
  graphicFrame: ['rows'],
};

/** was: the object as it was read; o: as it is now; changed: the settings that differ; made(): the same object written anew. */
export function patchShape(node, was, o, { theme, base, sameBox, lifted, changed, made }) {
  const kind = node.localName, can = CAN[kind];
  const restyle = theme.restyle(o);
  if (!can) return !changed.length && sameBox && !restyle;
  if (kind === 'graphicFrame' && restyle) return false;
  if (changed.some(k => !can.includes(k))) return false;
  if (!sameBox && !setBox(node, was, o, base, lifted)) return false;
  const doc = node.ownerDocument, spPr = kid(node, 'spPr');
  const has = k => changed.includes(k) || (restyle && resolveColor(was[k], theme.old) !== resolveColor(o[k], theme.now));
  if (has('fill')) { const c = resolveColor(o.fill, theme.now); place(spPr, c ? solid(doc, c) : make(doc, 'noFill'), SP, FILLS); }
  if (has('stroke') || changed.includes('strokeW') || changed.includes('dash')) {
    const c = o.strokeW ? resolveColor(o.stroke, theme.now) : null;
    let ln = kid(spPr, 'ln');
    if (!ln) { ln = make(doc, 'ln'); place(spPr, ln, SP); }
    place(ln, c ? solid(doc, c) : make(doc, 'noFill'), LN, FILLS);
    if (c) ln.setAttribute('w', Math.round(o.strokeW * PT * 12700));
    if (changed.includes('dash')) place(ln, make(doc, 'prstDash', { val: { dash: 'dash', dot: 'sysDot' }[o.dash] || 'solid' }), LN, ['prstDash', 'custDash']);
  }
  if (changed.includes('shadow')) {
    const list = make(doc, 'effectLst');
    if (o.shadow) { const s = make(doc, 'outerShdw', { blurRad: 101600, dist: 50800, dir: 5400000, algn: 'tl', rotWithShape: 0 }), c = make(doc, 'srgbClr', { val: '000000' }); c.append(make(doc, 'alpha', { val: 25000 })); s.append(c); list.append(s); }
    place(spPr, list, SP, ['effectLst', 'effectDag']);
  }
  if (changed.includes('alt')) kid(kid(node, 'nvPicPr'), 'cNvPr')?.setAttribute('descr', o.alt || '');
  if (kind === 'graphicFrame') return !changed.includes('rows') || setCells(node, was.rows, o.rows);
  if (kind !== 'sp') return true;
  if (TEXT_KEYS.some(k => changed.includes(k)) || (restyle && was.paras)) {
    const tx = kid(node, 'txBody');
    if (!tx) {
      if (!o.paras) return true;
      const fresh = kid(made(), 'txBody');
      if (!fresh) return true;
      const ext = kid(node, 'extLst');
      if (ext) ext.before(fresh); else node.append(fresh);
      return true;
    }
    setText(tx, was, o, theme, base.scale);
  }
  if (changed.includes('valign')) kid(kid(node, 'txBody'), 'bodyPr')?.setAttribute('anchor', { middle: 'ctr', bottom: 'b' }[o.valign] || 't');
  return true;
}

/** Writes the place on the slide. lifted: the shape came out of its group. */
function setBox(node, was, o, base, lifted) {
  const frame = node.localName === 'graphicFrame', doc = node.ownerDocument;
  const home = frame ? node : kid(node, 'spPr');
  let x = kid(home, 'xfrm');
  if (!x) { if (frame || !home) return false; x = make(doc, 'xfrm'); home.prepend(x); }
  let off = kid(x, 'off'), ext = kid(x, 'ext');
  if (!off || !ext) { off?.remove(); ext?.remove(); off = make(doc, 'off'); ext = make(doc, 'ext'); x.prepend(off, ext); }
  const w0 = +ext.getAttribute('cx'), h0 = +ext.getAttribute('cy'), cx = Math.round(o.w * base.cx), cy = Math.round(o.h * base.cy);
  off.setAttribute('x', Math.round(o.x * base.cx)); off.setAttribute('y', Math.round(o.y * base.cy));
  ext.setAttribute('cx', cx); ext.setAttribute('cy', cy);
  if (lifted ? o.rot || x.hasAttribute('rot') : (o.rot || 0) !== (was.rot || 0)) x.setAttribute('rot', Math.round((o.rot || 0) * 60000));
  for (const f of ['flipH', 'flipV']) if (!o[f] !== !was[f]) x.setAttribute(f, x.getAttribute(f) === '1' ? '0' : '1');
  // The rows and columns of a table have sizes of their own
  const tbl = frame && node.getElementsByTagNameNS(A, 'tbl')[0];
  if (tbl && w0 && h0) {
    for (const c of tbl.getElementsByTagNameNS(A, 'gridCol')) c.setAttribute('w', Math.round(+c.getAttribute('w') * cx / w0));
    for (const r of kids(tbl, 'tr')) r.setAttribute('h', Math.round(+r.getAttribute('h') * cy / h0));
  }
  return true;
}

/** New words in the cells of a table with as many rows and columns as before. */
function setCells(node, was, rows) {
  const tbl = node.getElementsByTagNameNS(A, 'tbl')[0];
  if (!tbl || was.length !== rows.length || was.some((r, i) => r.length !== rows[i].length)) return false;
  kids(tbl, 'tr').forEach((tr, i) => kids(tr, 'tc').forEach((tc, j) => {
    if (was[i][j] === rows[i][j]) return;
    const tx = kid(tc, 'txBody'), like = kid(tx, 'p');
    if (!like) return;
    const ps = String(rows[i][j] ?? '').split('\n').map((line, k) => {
      const p = (kids(tx, 'p')[k] || like).cloneNode(true), run = kid(p, 'r') || kid(like, 'r');
      const r = run ? run.cloneNode(true) : make(node.ownerDocument, 'r');
      for (const n of [...p.children]) if (/^(r|br|fld)$/.test(n.localName)) n.remove();
      if (!line) return p;
      if (!kid(r, 't')) r.append(make(node.ownerDocument, 't'));
      if (!kid(r, 'rPr') && kid(p, 'endParaRPr')) r.prepend(asRunProps(kid(p, 'endParaRPr')));
      kid(r, 't').textContent = line;
      const end = kid(p, 'endParaRPr');
      if (end) end.before(r); else p.append(r);
      return p;
    });
    for (const p of kids(tx, 'p')) p.remove();
    tx.append(...ps);
  }));
  return true;
}

function asRunProps(end) {
  const r = make(end.ownerDocument, 'rPr');
  for (const a of end.attributes) r.setAttributeNS(a.namespaceURI, a.name, a.value);
  for (const c of end.children) r.append(c.cloneNode(true));
  return r;
}

// ─── Text ─────────────────────────────────────────────────────────────────────

/** How a run looks, with what it takes from its object. */
function lookOf(run, o, theme) {
  const font = run.font || o.font || 'body';
  return { b: run.b ?? null, i: !!run.i, u: !!run.u, s: !!run.s, size: run.size || o.size, color: resolveColor(run.color || o.color || 'text', theme), font: font === 'heading' ? theme.headingFont : font === 'body' ? theme.bodyFont : font };
}
const paraKey = (p, o, theme) => JSON.stringify([p.align || 'left', p.bullet || null, p.level || 0, p.runs.filter(r => r.t || p.runs.length === 1).map(r => [r.t, lookOf(r, o, theme)])]);

function setText(tx, was, o, theme, scale) {
  const doc = tx.ownerDocument, fit = +(tx.getElementsByTagNameNS(A, 'normAutofit')[0]?.getAttribute('fontScale') || 100000) / 100000;
  // The reader makes a paragraph of its own from every line after a break: [{ p, n, runs: [el], br }]
  const segs = [];
  for (const p of kids(tx, 'p')) {
    let seg = { p, n: 0, runs: [], br: null };
    for (const c of p.children) {
      if (c.localName === 'br') { segs.push(seg); seg = { p, n: seg.n + 1, runs: [], br: c }; } else if (/^(r|fld)$/.test(c.localName)) seg.runs.push(c);
    }
    segs.push(seg);
  }
  const before = was.paras?.length ? was.paras : [{ runs: [{ t: '' }] }], now = o.paras?.length ? o.paras : [{ runs: [{ t: '' }] }];
  const a = before.map(p => paraKey(p, was, theme.old)), b = now.map(p => paraKey(p, o, theme.now));
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  // For each new paragraph the old one it is, or is written like
  const plan = now.map((p, j) => {
    if (j < head) return { s: j, same: true };
    if (j >= now.length - tail) return { s: j - now.length + a.length, same: true };
    return { s: Math.min(j, Math.max(head, a.length - tail - 1), a.length - 1), same: false };
  });
  const out = [];
  let cur = null, last = null;
  plan.forEach(({ s, same }, j) => {
    const seg = segs[s] || segs.at(-1), para = now[j], like = before[s] || before.at(-1);
    const goesOn = cur && last && seg.p === last.p && seg.n === last.n + 1 && para.bullet === now[j - 1].bullet;
    const runs = same ? seg.runs.map(r => r.cloneNode(true)) : newRuns(seg, like, para);
    if (goesOn) cur.append(seg.br.cloneNode(true), ...runs);
    else {
      finish();
      cur = seg.p.cloneNode(false);
      if (kid(seg.p, 'pPr')) cur.append(kid(seg.p, 'pPr').cloneNode(true));
      if (!same) paraProps(cur, like, para);
      cur.append(...runs);
      out.push(cur);
    }
    last = seg;
  });
  finish();
  for (const p of kids(tx, 'p')) p.remove();
  tx.append(...out);

  function finish() { const end = last && kid(last.p, 'endParaRPr'); if (cur && end) cur.append(end.cloneNode(true)); }

  function paraProps(p, like, para) {
    const pPr = () => kid(p, 'pPr') || (p.prepend(make(doc, 'pPr')), kid(p, 'pPr'));
    if ((like.align || 'left') !== (para.align || 'left')) pPr().setAttribute('algn', { center: 'ctr', right: 'r', justify: 'just' }[para.align] || 'l');
    if ((like.level || 0) !== (para.level || 0)) pPr().setAttribute('lvl', para.level || 0);
    if ((like.bullet || null) !== (para.bullet || null)) {
      const n = pPr(), node = para.bullet === 'number' ? make(doc, 'buAutoNum', { type: 'arabicPeriod' }) : para.bullet ? make(doc, 'buChar', { char: '•' }) : make(doc, 'buNone');
      place(n, node, PPR, ['buNone', 'buAutoNum', 'buChar', 'buBlip', ...(para.bullet ? ['buFont'] : [])]);
      if (para.bullet) { n.setAttribute('marL', 228600 + 342900 * (para.level || 0)); n.setAttribute('indent', -228600); } else { n.setAttribute('marL', 0); n.setAttribute('indent', 0); }
    }
  }

  function newRuns(seg, like, para) {
    const olds = like.runs.map((r, i) => ({ el: seg.runs[i], look: lookOf(r, was, theme.old), t: r.t }));
    return para.runs.filter(r => r.t).map((r, i) => {
      const look = lookOf(r, o, theme.now), key = JSON.stringify(look);
      const from = olds.find(x => x.el && x.t === r.t && JSON.stringify(x.look) === key) || olds.find(x => x.el && JSON.stringify(x.look) === key) || olds[Math.min(i, olds.length - 1)];
      if (from.el?.localName === 'fld' && from.t === r.t && JSON.stringify(from.look) === key) return from.el.cloneNode(true);
      const el = make(doc, 'r'), end = kid(seg.p, 'endParaRPr');
      const rPr = from.el && kid(from.el, 'rPr') ? kid(from.el, 'rPr').cloneNode(true) : end ? asRunProps(end) : make(doc, 'rPr');
      const diff = k => look[k] !== from.look[k];
      if (diff('b')) rPr.setAttribute('b', look.b ? 1 : 0);
      if (diff('i')) rPr.setAttribute('i', look.i ? 1 : 0);
      if (diff('u')) rPr.setAttribute('u', look.u ? 'sng' : 'none');
      if (diff('s')) rPr.setAttribute('strike', look.s ? 'sngStrike' : 'noStrike');
      if (diff('size')) rPr.setAttribute('sz', Math.round(look.size / scale / fit * 100));
      if (diff('color') && look.color) place(rPr, solid(doc, look.color), RPR, FILLS);
      if (diff('font')) { place(rPr, make(doc, 'latin', { typeface: look.font }), RPR); }
      const tt = make(doc, 't');
      tt.textContent = r.t;
      el.append(rPr, tt);
      return el;
    });
  }
}
