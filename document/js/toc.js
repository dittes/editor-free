// toc.js
// The table of contents: built from the headings, with page numbers and links Word understands.

import { key, parse, esc } from './ox.js';
import { hydrate, isRun, isAtom, fromHtml, toHtml, paraText, renderPara, newAtom, textLen } from './model.js';
import { ppOf, rpOf } from './props.js';
import { t } from './i18n.js';

/** Headings of the document: [{ p, level, text }]. */
export function headings(ed, max = 9) {
  const { doc } = ed, out = [];
  for (const p of ed.flow.querySelectorAll('p[role="heading"]')) {
    if (p.closest('.toc, .ends')) continue;
    const level = +p.getAttribute('aria-level');
    let text = ''; for (const c of p.childNodes) if (isRun(c) && !rpOf(c).del) text += c.textContent; else if (c.localName === 'br' || c.dataset?.a === 'tab') text += ' ';
    text = text.trim();
    if (level <= max && text) out.push({ p, level, text, mark: p.dataset.m || '' });
  }
  void doc;
  return out;
}
const levelsOf = instr => { const m = instr.match(/\\o\s+"?(\d)-(\d)/); return m ? +m[2] : 3; };

/** Name of the bookmark a heading carries, made when missing. */
function bookmark(ed, p, look = false) {
  const { doc } = ed;
  for (const n of p.children) if (n.dataset.a === 'z') { const r = doc.raw.get(n.dataset.k); if (r?.kind === 'mark' && /^_Toc/.test(r.name || '')) return r.name; }
  if (look) return null;
  const ids = [...doc.raw.values()].filter(r => r.kind === 'mark').map(r => +r.id || 0), id = Math.max(100, ...ids) + 1, name = `_Toc${490000000 + id}`;
  const a = doc.addRaw(`<w:bookmarkStart w:id="${id}" w:name="${name}"/>`, { kind: 'mark', name, id }), b = doc.addRaw(`<w:bookmarkEnd w:id="${id}"/>`, { kind: 'mark', id });
  p.prepend(newAtom('z', { 'data-k': a }, {}, doc)); p.append(newAtom('z', { 'data-k': b }, {}, doc));
  renderPara(p, doc);
  return name;
}

function build(ed, box) {
  const { doc, pager } = ed, o = parse(box.dataset.toc), sec = doc.section(box.closest('section')?.dataset.sec) || doc.sections[0];
  const width = (sec.w - sec.ml - sec.mr - (sec.gut || 0) - (sec.cols - 1) * sec.gap) / sec.cols, stage = ed.stage.getBoundingClientRect();
  const title = o.t && box.querySelector('p'), out = title ? [toHtml(title)] : [];
  const list = headings(ed, levelsOf(o.i || ''));
  if (list.map(h => bookmark(ed, h.p, true)).includes(null)) { for (const h of list) bookmark(ed, h.p); ed.layout(); } // new bookmarks: measure the pages afterwards
  for (const h of list) {
    const st = doc.useStyle(`TOC${Math.min(h.level, 3)}`), y = (h.p.getBoundingClientRect().top - stage.top) / ed.zoom, page = pager.pages.length ? pager.pageAt(y + 2).no : 1;
    const l = `#${bookmark(ed, h.p)}`, r = esc(key({ l }));
    out.push(`<p data-s="${esc(st)}" data-p="${esc(key({ tabs: [{ p: Math.round(width * 10) / 10, a: 'r', f: 'dot' }] }))}"><span data-r="${r}">${esc((h.mark ? `${h.mark} ` : '') + h.text)}</span><span data-a="tab" data-r="${r}"></span><span data-r="${r}">${page}</span></p>`);
  }
  if (out.length === (title ? 1 : 0)) out.push(`<p data-s="${esc(doc.useStyle('TOC1'))}"><span data-r="">${esc(t('Headings will appear here.'))}</span></p>`);
  return out.join('');
}
function refresh(ed) {
  let hit = false;
  for (const box of ed.flow.querySelectorAll('.toc')) { const html = build(ed, box); if ([...box.children].map(toHtml).join('') === html) continue; box.replaceChildren(fromHtml(html)); hydrate(box, ed.doc); hit = true; }
  return hit;
}
/** Bring every table of contents up to date. The page numbers may move when the list grows, so it runs twice. */
export const updateToc = (ed, opts) => ed.paged(() => update(ed, opts));
function update(ed, { quiet = false } = {}) {
  if (!ed.flow.querySelector('.toc')) return false;
  let hit = false;
  for (let i = 0; i < 3; i++) {
    let more = false;
    ed.edit('Update contents', () => { more = refresh(ed); return null; }, { merge: i > 0, key: 'toc', reveal: false });
    hit ||= more;
    if (!more) break;
  }
  void quiet;
  return hit;
}
export function insertToc(ed, title = t('Contents')) {
  ed.edit('Table of contents', (d, sel) => {
    const p = sel.a.p.closest('table') || sel.a.p, st = d.useStyle('TOCHeading'); d.useStyle('TOC1'); d.useStyle('TOC2'); d.useStyle('TOC3');
    const box = document.createElement('div');
    box.dataset.toc = key({ i: 'TOC \\o "1-3" \\h \\z \\u', s: 1, t: 1 });
    box.append(fromHtml(`<p data-s="${esc(st)}"><span data-r="">${esc(title)}</span></p>`));
    if (sel.a.o && p === sel.a.p) p.after(box); else p.before(box);
    if (box.nextElementSibling?.localName !== 'p') box.after(...fromHtml(`<p data-s="${esc(d.styles.normal)}"></p>`).children);
    hydrate(box.parentElement, d);
    return null;
  }, { reveal: false });
  updateToc(ed);
}
/** The paragraph a link such as #_Toc123 points to. */
export function target(ed, name) {
  const { doc } = ed;
  for (const n of ed.flow.querySelectorAll('span[data-a="z"][data-k]')) if (doc.raw.get(n.dataset.k)?.name === name) return n.closest('p');
  return null;
}
void ppOf; void isAtom; void paraText; void textLen;
