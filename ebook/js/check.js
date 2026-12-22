// check.js
// Looks through a book for the problems shops and e-readers complain about.
// Returns [{ level: error | warn | info, text, params, chapterId, block, fix }].

import { parseBody, headingText, resolvePath, isExternal } from './xhtml.js';
import { buildToc, isImageMime, accessibility } from './epub.js';

const LANG_OK = l => { try { return !!l && Intl.getCanonicalLocales(l).length > 0; } catch { return false; } };
export function isbnValid(s) {
  const d = s.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{13}$/.test(d)) return [...d].reduce((a, c, i) => a + +c * (i % 2 ? 3 : 1), 0) % 10 === 0;
  if (/^\d{9}[\dX]$/.test(d)) return [...d].reduce((a, c, i) => a + (c === 'X' ? 10 : +c) * (10 - i), 0) % 11 === 0;
  return false;
}

export function checkBook(book) {
  const out = [];
  const add = (level, text, params = {}, more = {}) => out.push({ level, text, params, ...more });
  const m = book.meta;
  if (!m.title.trim()) add('error', 'The book has no title.', {}, { fix: 'meta' });
  if (!LANG_OK(m.language)) add('error', 'The language code "{lang}" is not valid.', { lang: m.language }, { fix: 'meta' });
  if (!m.creators.some(c => c.role === 'aut' && c.name.trim())) add('warn', 'No author is given.', {}, { fix: 'meta' });
  if (!m.description.trim()) add('info', 'A description helps readers find the book in shops and libraries.', {}, { fix: 'meta' });
  if (m.isbn && !isbnValid(m.isbn)) add('error', 'The ISBN {isbn} is not valid (wrong check digit or length).', { isbn: m.isbn }, { fix: 'meta' });
  if (!book.cover.path && !book.cover.spec) add('warn', 'The book has no cover picture.', {}, { fix: 'cover' });

  const ids = new Map(), bodies = new Map();
  for (const ch of book.chapters) {
    if (ch.kind === 'cover' || ch.kind === 'toc') continue;
    const body = parseBody(ch.html);
    if (!body) { add('error', 'The markup of "{name}" is broken.', { name: ch.title }, { chapterId: ch.id }); continue; }
    bodies.set(ch.id, body);
    ids.set(ch.path, new Set([...body.querySelectorAll('[id]')].map(n => n.id)));
  }
  let noAlt = 0, firstNoAlt = null;
  for (const ch of book.chapters) {
    const body = bodies.get(ch.id);
    if (!body) continue;
    const name = ch.title;
    if (!headingText(body) && !body.querySelector('img,svg,audio,video')) add('warn', '"{name}" is empty.', { name }, { chapterId: ch.id });
    let prev = 0;
    for (const h of body.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
      const lv = +h.localName[1];
      if (prev && lv > prev + 1) { add('info', 'In "{name}" the heading "{h}" skips a level.', { name, h: headingText(h).slice(0, 60) }, { chapterId: ch.id }); break; }
      prev = lv;
    }
    if (ch.kind === 'chapter' && !body.querySelector('h1,h2,h3,h4,h5,h6') && book.toc.auto) add('info', '"{name}" has no heading.', { name }, { chapterId: ch.id });
    for (const n of body.querySelectorAll('img, image, audio, video, source')) {
      const src = n.getAttribute('src') || n.getAttribute('href') || n.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      if (n.localName === 'img' && !n.getAttribute('alt') && n.getAttribute('role') !== 'presentation') { noAlt++; firstNoAlt ||= ch.id; }
      if (!src || /^data:/.test(src)) continue;
      if (isExternal(src)) add('error', 'A picture in "{name}" is loaded from the internet: {url}', { name, url: src.slice(0, 80) }, { chapterId: ch.id });
      else if (!book.resources.has(resolvePath(ch.path, src).path)) add('error', 'A picture in "{name}" is missing: {url}', { name, url: src.slice(0, 80) }, { chapterId: ch.id });
    }
    for (const a of body.querySelectorAll('a[href]')) {
      const h = a.getAttribute('href');
      if (isExternal(h)) { if (!/^(https?|mailto|tel|ftp|urn|doi):/i.test(h)) add('warn', 'The link "{t}" in "{name}" has an unusual address.', { t: headingText(a).slice(0, 40), name }, { chapterId: ch.id }); continue; }
      const r = resolvePath(ch.path, h), target = book.chapters.find(c => c.path === r.path);
      if (!target && !book.resources.has(r.path)) add('error', 'The link "{t}" in "{name}" leads to a page that does not exist.', { t: headingText(a).slice(0, 40), name }, { chapterId: ch.id, search: headingText(a) });
      else if (target && r.frag && ids.has(r.path) && !ids.get(r.path).has(r.frag)) add('error', 'The link "{t}" in "{name}" leads to a place that does not exist.', { t: headingText(a).slice(0, 40), name }, { chapterId: ch.id, search: headingText(a) });
    }
    if (book.toc.auto && !ch.title) add('warn', 'A page has no name for the contents.', {}, { chapterId: ch.id });
  }
  if (noAlt) add('warn', 'Pictures without a description for blind readers: {n}', { n: noAlt }, { chapterId: firstNoAlt, fix: 'alt' });

  const toc = buildToc(book);
  if (!toc.length) add('warn', 'The table of contents is empty.', {}, { fix: 'toc' });
  if (!book.toc.auto) for (const i of toc) {
    if (!i.label.trim()) add('error', 'An entry of the contents has no text.', {}, { fix: 'toc' });
    if (i.path && !book.chapters.some(c => c.path === i.path)) add('error', 'The contents entry "{t}" leads to a page that does not exist.', { t: i.label }, { fix: 'toc' });
    else if (i.path && i.frag && ids.has(i.path) && !ids.get(i.path).has(i.frag)) add('error', 'The contents entry "{t}" leads to a place that does not exist.', { t: i.label }, { fix: 'toc' });
  }

  let unused = 0;
  for (const r of book.resources.values()) {
    if (isImageMime(r.mime) && !book.usage(r.path).length) unused++;
    if (isImageMime(r.mime) && r.data.length > 5 * 1024 * 1024) add('warn', 'The picture {name} is very large ({mb} MB).', { name: r.path.split('/').pop(), mb: (r.data.length / 1048576).toFixed(1) }, { fix: 'shrink' });
  }
  if (unused) add('info', 'Pictures that are not used anywhere: {n}', { n: unused }, { fix: 'media' });
  if (book.sourceVersion < 3) add('info', 'This was an EPUB 2 book. It is saved as EPUB 3, which all current e-readers open.');
  const order = { error: 0, warn: 1, info: 2 };
  return { issues: out.sort((a, b) => order[a.level] - order[b.level]), a11y: accessibility(book) };
}
