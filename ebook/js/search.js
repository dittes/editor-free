// search.js
// Find and replace over the whole book. Works on the text blocks of parsed chapters, so a match
// may span bold or linked words. The same block numbering is used on the page being edited.

import { parseBody, serializeChildren, TEXT_BLOCKS, textBlocks } from './xhtml.js';

export function pattern(q, { matchCase = false, wholeWord = false } = {}) {
  if (!q) return null;
  let src = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  if (wholeWord) src = `(?<![\\p{L}\\p{N}_])${src}(?![\\p{L}\\p{N}_])`;
  return new RegExp(src, matchCase ? 'gu' : 'giu');
}

/** The text nodes that belong to a block itself, not to blocks nested in it. */
export function ownTextNodes(block) {
  const out = [];
  const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.parentElement.closest(TEXT_BLOCKS) === block) out.push(n);
  return out;
}

/** Matches in a body element: [{ block, start, end, text }] */
export function findIn(body, re) {
  const out = [];
  textBlocks(body).forEach((b, block) => {
    const text = ownTextNodes(b).map(n => n.data).join('');
    for (const m of text.matchAll(re)) if (m[0]) out.push({ block, start: m.index, end: m.index + m[0].length, text });
  });
  return out;
}

/** The DOM range of a match on a (live) page. */
export function matchRange(body, m) {
  const block = textBlocks(body)[m.block];
  if (!block) return null;
  const range = body.ownerDocument.createRange();
  let pos = 0, started = false;
  for (const n of ownTextNodes(block)) {
    const end = pos + n.length;
    if (!started && m.start < end) { range.setStart(n, m.start - pos); started = true; }
    if (started && m.end <= end) { range.setEnd(n, m.end - pos); return range; }
    pos = end;
  }
  return null;
}

export function searchBook(doc, q, opts, limit = 2000) {
  const re = pattern(q, opts);
  const out = [];
  if (!re) return out;
  for (const ch of doc.chapters) {
    if (ch.kind === 'cover' || ch.kind === 'toc') continue;
    const body = parseBody(ch.html);
    if (!body) continue;
    for (const m of findIn(body, re)) { out.push({ ...m, chapterId: ch.id }); if (out.length >= limit) return out; }
  }
  return out;
}

/** Replace matches (all, or only those accepted by `only(match)`) in chapter text. Returns { html, count }. */
export function replaceInHtml(html, re, replacement, only = null) {
  const body = parseBody(html);
  if (!body) return { html, count: 0 };
  const list = findIn(body, re).filter(m => !only || only(m));
  for (const m of [...list].reverse()) {
    const r = matchRange(body, m);
    if (!r) continue;
    // The new text takes the look of the first replaced letter
    const first = r.startContainer;
    if (first === r.endContainer) first.replaceData(r.startOffset, r.endOffset - r.startOffset, replacement);
    else { const at = r.startOffset; r.deleteContents(); first.insertData(at, replacement); }
  }
  return { html: list.length ? serializeChildren(body) : html, count: list.length };
}
