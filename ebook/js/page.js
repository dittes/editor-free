// page.js
// Showing a chapter inside an <iframe>: the book's own styles stay in there, and a strict content
// policy makes sure nothing in a book can run or load anything from the internet.

import { NS, parseBody, serializeChildren, resolvePath, isExternal } from './xhtml.js';
import { buildToc, tocBodyHtml } from './epub.js';
import { coverJpeg } from './cover.js';
import { t } from './i18n.js';

const CSP = `default-src 'none'; script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; style-src 'unsafe-inline'; img-src blob: data:; media-src blob: data:; font-src blob: data: ${location.origin}`;

export function pageFrame(frame) {
  return new Promise(resolve => {
    frame.addEventListener('load', () => resolve(frame.contentDocument), { once: true });
    frame.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="viewport" content="width=device-width, initial-scale=1"><style id="ebs-base"></style><style id="ebs-book"></style><style id="ebs-editor"></style></head><body></body></html>`;
  });
}

const URL_ATTRS = { img: ['src'], source: ['src'], audio: ['src'], video: ['src', 'poster'], track: ['src'], iframe: ['src', 'srcdoc'], embed: ['src'], object: ['data'], input: ['src'] };
const BLANK = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22160%22 height=%22100%22%3E%3Crect width=%22158%22 height=%2298%22 x=%221%22 y=%221%22 fill=%22%23f4f4f5%22 stroke=%22%23a1a1aa%22 stroke-dasharray=%226 5%22/%3E%3Cpath d=%22M62 32l36 36M98 32L62 68%22 stroke=%22%23a1a1aa%22 stroke-width=%224%22/%3E%3C/svg%3E';

/** Parsed chapter text → nodes ready for the page: pictures point to the book's files, scripts are switched off. */
export function toPage(frameDoc, book, ch) {
  const body = parseBody(ch.html);
  const frag = frameDoc.createDocumentFragment();
  if (!body) return frag;
  for (const n of body.querySelectorAll('*')) {
    const stash = (name, v) => { n.setAttribute(`data-ebs-a-${name}`, n.getAttribute(name)); if (v == null) n.removeAttribute(name); else n.setAttribute(name, v); };
    for (const a of [...n.attributes]) if (/^on/i.test(a.name) || /^(contenteditable|autofocus|autoplay)$/i.test(a.name)) stash(a.name, null);
    const tag = n.localName;
    if (tag === 'script') stash2(n, 'type', 'application/x-off');
    for (const name of URL_ATTRS[tag] || []) if (n.hasAttribute(name)) {
      const h = n.getAttribute(name);
      if (/^data:image\//.test(h)) continue;
      stash(name, isExternal(h) ? (tag === 'img' ? BLANK : null) : book.urlFor(resolvePath(ch.path, h).path) || (tag === 'img' ? BLANK : null));
    }
    if (n.namespaceURI === NS.svg && tag === 'image') {
      const h = n.getAttributeNS(NS.xlink, 'href') || n.getAttribute('href');
      if (h && !isExternal(h)) { n.setAttribute('data-ebs-xlink', n.hasAttributeNS(NS.xlink, 'href') ? '1' : '0'); n.setAttribute('data-ebs-href', h); n.removeAttributeNS(NS.xlink, 'href'); n.setAttribute('href', book.urlFor(resolvePath(ch.path, h).path)); }
    }
  }
  for (const c of [...body.childNodes]) frag.append(frameDoc.importNode(c, true));
  return frag;
}
function stash2(n, name, v) { n.setAttribute(`data-ebs-a-${name}`, n.getAttribute(name) ?? '\u0000'); n.setAttribute(name, v); }

const inert = document.implementation.createHTMLDocument('');
/** The page being edited → chapter text (undoes toPage and drops everything the editor added). */
export function fromPage(body, book, ch, relative) {
  const copy = inert.importNode(body, true); // a copy in this document never loads the relative addresses
  for (const n of copy.querySelectorAll('[data-ebs-ui]')) n.remove();
  for (const n of copy.querySelectorAll('*')) {
    if (n.hasAttribute('data-ebs-href')) {
      n.removeAttribute('href');
      if (n.getAttribute('data-ebs-xlink') === '1') n.setAttributeNS(NS.xlink, 'xlink:href', n.getAttribute('data-ebs-href')); else n.setAttribute('href', n.getAttribute('data-ebs-href'));
    }
    for (const a of [...n.attributes]) {
      if (a.name.startsWith('data-ebs-a-')) { const name = a.name.slice(11); if (a.value === '\u0000') n.removeAttribute(name); else n.setAttribute(name, a.value); }
      if (a.name.startsWith('data-ebs-')) n.removeAttribute(a.name);
    }
    if (n.localName === 'img' && /^blob:/.test(n.getAttribute('src') || '')) { const p = book.pathOf(n.getAttribute('src')); if (p) n.setAttribute('src', relative(p)); }
    if (n.getAttribute('class') === '') n.removeAttribute('class');
    if (n.getAttribute('style') === '') n.removeAttribute('style');
  }
  return serializeChildren(copy);
}

let shownCover = { bytes: null, url: '' };
/** Address of the cover picture for showing it on screen ('' when there is none). */
export async function coverUrl(book) {
  if (!book.cover.spec) return book.cover.path ? book.urlFor(book.cover.path) : '';
  const bytes = await coverJpeg(book, coverFallback());
  if (shownCover.bytes !== bytes) { const old = shownCover.url; shownCover = { bytes, url: URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })) }; if (old) setTimeout(() => URL.revokeObjectURL(old), 20000); }
  return shownCover.url;
}
export const coverFallback = () => ({ title: t('Book title'), author: t('Author') });
export const exportLabels = () => ({ cover: t('Cover'), contents: t('Contents'), start: t('Start of the text'), guide: t('Guide'), untitled: t('Untitled book') });

/** Fill a page frame with a chapter. */
export async function fillPage(fd, book, ch) {
  fd.getElementById('ebs-book').textContent = book.screenCss(ch);
  const { body } = fd;
  fd.documentElement.lang = ch.lang || book.meta.language || 'en';
  fd.documentElement.dir = ch.htmlAttrs.find(a => a[0] === 'dir')?.[1] || book.meta.direction || '';
  for (const a of [...body.attributes]) body.removeAttribute(a.name);
  for (const [k, v] of ch.bodyAttrs) if (!/^on/i.test(k)) { try { body.setAttribute(k, v); } catch { /* odd attribute name */ } }
  if (ch.kind === 'cover') {
    const url = await coverUrl(book);
    const img = fd.createElement('img');
    img.alt = t('Cover');
    if (url) img.src = url;
    const box = fd.createElement('section');
    box.className = 'ef-cover';
    box.append(url ? img : t('No cover yet'));
    body.classList.add('ef-cover-page');
    body.replaceChildren(box);
  } else if (ch.kind === 'toc') {
    const nav = fd.createElement('nav');
    nav.className = 'ef-toc';
    const src = parseBody(tocBodyHtml(buildToc(book), ch.path, t('Contents')));
    for (const c of [...src.childNodes]) nav.append(fd.importNode(c, true));
    body.replaceChildren(nav);
  } else body.replaceChildren(toPage(fd, book, ch));
}
