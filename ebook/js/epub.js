// epub.js
// Reads EPUB 2 and 3 files into plain data and writes EPUB 3 files (with an EPUB 2 table of
// contents for older readers). Bytes in, data out: no app state, no DOM of the page.

import { fflate } from './lib.js';
import { NS, esc, parseXml, parsePage, serializeChildren, modernise, epubType, resolvePath, relativePath, dirname, basename, isExternal, headingText, parseBody, stripControl } from './xhtml.js';
import { bookCss, designFonts, DEFAULT_DESIGN, BASE_CSS_PATH } from './themes.js';
import { KINDS } from './templates.js';

const GENERATED_A11Y = /^schema:access(Mode|ModeSufficient|ibilityFeature|ibilityHazard)$/;
export const SETTINGS_PATH = 'META-INF/com.editor-free.ebook.json';
const COVER_PHOTO_PATH = 'META-INF/com.editor-free.cover-photo';

export const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
  css: 'text/css', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm', ogg: 'audio/ogg', opus: 'audio/ogg; codecs=opus',
  js: 'text/javascript', smil: 'application/smil+xml', xhtml: 'application/xhtml+xml', html: 'application/xhtml+xml', htm: 'application/xhtml+xml', ncx: 'application/x-dtbncx+xml', json: 'application/json', pls: 'application/pls+xml',
};
export const extOf = p => (p.match(/\.([a-z\d]+)$/i)?.[1] || '').toLowerCase();
export const isImageMime = m => /^image\//.test(m || '');
export const isFontMime = m => /font|opentype|sfnt/i.test(m || '');

export const enc = s => new TextEncoder().encode(s);
export function dec(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  const head = String.fromCharCode(...bytes.subarray(0, 120));
  const label = head.match(/encoding=["']([\w-]+)["']/i)?.[1];
  try { return new TextDecoder(label || 'utf-8').decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

let n = 0;
export const uid = (p = 'c') => `${p}${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
export const newBookId = () => `urn:uuid:${crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16))}`;

export class BookError extends Error { constructor(code) { super(code); this.code = code; } }

export const emptyMeta = () => ({
  title: '', subtitle: '', creators: [], language: 'en', identifier: newBookId(), isbn: '', publisher: '', description: '',
  subjects: [], rights: '', date: '', series: '', seriesIndex: '', direction: '', extra: [], prefix: '',
});

// ─── Reading ─────────────────────────────────────────────────────────────────

const tags = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const text = node => (node?.textContent || '').replace(/\s+/g, ' ').trim();

/** Fonts may be lightly scrambled ("obfuscated") with a key made from the book id; undo that. */
async function deobfuscate(files, enc_, uidText) {
  for (const d of tags(enc_, 'EncryptedData')) {
    const alg = tags(d, 'EncryptionMethod')[0]?.getAttribute('Algorithm') || '';
    const uri = tags(d, 'CipherReference')[0]?.getAttribute('URI') || '';
    const path = resolvePath('', uri).path;
    const data = files[path];
    if (/idpf\.org\/2008\/embedding/.test(alg)) {
      if (!data) continue;
      const key = new Uint8Array(await crypto.subtle.digest('SHA-1', enc(uidText.replace(/[\u0020\u0009\u000d\u000a]/g, ''))));
      const out = data.slice();
      for (let i = 0; i < Math.min(1040, out.length); i++) out[i] ^= key[i % 20];
      files[path] = out;
    } else if (/ns\.adobe\.com\/pdf\/enc#RC/.test(alg)) {
      if (!data) continue;
      const hex = uidText.replace(/^urn:uuid:/i, '').replace(/[^\da-f]/gi, '');
      if (hex.length !== 32) continue;
      const key = hex.match(/../g).map(h => parseInt(h, 16));
      const out = data.slice();
      for (let i = 0; i < Math.min(1024, out.length); i++) out[i] ^= key[i % 16];
      files[path] = out;
    } else throw new BookError('drm');
  }
}

function readToc(files, opfDir, navItem, ncxItem) {
  const items = [];
  if (navItem && files[navItem.path]) {
    const { doc } = parsePage(dec(files[navItem.path]));
    const navs = [...doc.querySelectorAll('nav')];
    const nav = navs.find(x => /\btoc\b/.test(epubType(x))) || navs[0];
    const walk = (ol, level) => {
      for (const li of [...ol.children].filter(c => c.localName === 'li')) {
        const a = [...li.children].find(c => c.localName === 'a' || c.localName === 'span');
        if (a) {
          const href = a.getAttribute('href');
          const r = href ? resolvePath(navItem.path, href) : { path: '', frag: '' };
          items.push({ label: headingText(a), path: r.path, frag: r.frag, level });
        }
        const sub = [...li.children].find(c => c.localName === 'ol');
        if (sub) walk(sub, level + 1);
      }
    };
    const ol = nav && [...nav.children].find(c => c.localName === 'ol');
    if (ol) walk(ol, 0);
  }
  if (!items.length && ncxItem && files[ncxItem.path]) {
    try {
      const doc = parseXml(dec(files[ncxItem.path]).replace(/<!DOCTYPE[^>]*>/i, ''));
      const walk = (node, level) => {
        for (const p of [...node.children].filter(c => c.localName === 'navPoint')) {
          const label = [...p.children].find(c => c.localName === 'navLabel'), src = [...p.children].find(c => c.localName === 'content')?.getAttribute('src') || '';
          const r = resolvePath(ncxItem.path, src);
          items.push({ label: text(label), path: r.path, frag: r.frag, level });
          walk(p, level + 1);
        }
      };
      const map = tags(doc, 'navMap')[0];
      if (map) walk(map, 0);
    } catch { /* broken NCX: contents are rebuilt from the headings */ }
  }
  return items;
}

const ROLES = new Set(['aut', 'edt', 'ill', 'trl', 'nrt', 'ctb', 'pht', 'bkd']);

function readMeta(opf, version) {
  const pkg = opf.documentElement;
  const metaEl = tags(opf, 'metadata')[0];
  const meta = emptyMeta();
  meta.identifier = '';
  if (!metaEl) return { meta, coverId: '' };
  const els = tags(metaEl, '*').filter(x => x !== metaEl);
  const dc = name => els.filter(x => x.namespaceURI === NS.dc && x.localName === name);
  const metas = els.filter(x => x.localName === 'meta');
  const refine = (id, prop) => id && metas.find(m => m.getAttribute('refines') === `#${id}` && m.getAttribute('property') === prop);
  const opfAttr = (x, a) => x.getAttributeNS(NS.opf, a) || x.getAttribute(`opf:${a}`) || '';

  const titles = dc('title');
  const sub = titles.find(x => text(refine(x.id, 'title-type')) === 'subtitle');
  const main = titles.find(x => text(refine(x.id, 'title-type')) === 'main') || titles.find(x => x !== sub);
  meta.title = text(main);
  meta.subtitle = text(sub);
  for (const x of [...dc('creator'), ...dc('contributor')]) {
    const name = text(x);
    if (!name) continue;
    if (x.localName === 'contributor' && /calibre|sigil|editor-free/i.test(name)) continue;
    let role = text(refine(x.id, 'role')) || opfAttr(x, 'role') || (x.localName === 'creator' ? 'aut' : 'ctb');
    if (!ROLES.has(role)) role = x.localName === 'creator' ? 'aut' : 'ctb';
    meta.creators.push({ name, role, fileAs: text(refine(x.id, 'file-as')) || opfAttr(x, 'file-as') });
  }
  meta.language = text(dc('language')[0]) || 'en';
  const uidRef = pkg.getAttribute('unique-identifier');
  const ids = dc('identifier');
  const main_ = ids.find(x => x.id === uidRef) || ids[0];
  meta.identifier = text(main_) || newBookId();
  const isbnEl = ids.map(x => (text(x).replace(/^urn:isbn:/i, '').replace(/[\s-]/g, ''))).find((v, i) => /^(97[89])?\d{9}[\dX]$/i.test(v) && (/isbn/i.test(text(ids[i]) + opfAttr(ids[i], 'scheme')) || v.length === 13));
  meta.isbn = isbnEl || '';
  meta.publisher = text(dc('publisher')[0]);
  meta.description = (dc('description')[0]?.textContent || '').trim();
  meta.subjects = dc('subject').map(text).filter(Boolean);
  meta.rights = text(dc('rights')[0]);
  meta.date = (dc('date').find(x => !/modification|creation/.test(opfAttr(x, 'event'))) ? text(dc('date').find(x => !/modification|creation/.test(opfAttr(x, 'event')))) : '').slice(0, 10);
  const byName = nm => metas.find(m => m.getAttribute('name') === nm)?.getAttribute('content') || '';
  const coll = metas.find(m => m.getAttribute('property') === 'belongs-to-collection' && !m.getAttribute('refines'));
  meta.series = text(coll) || byName('calibre:series');
  meta.seriesIndex = text(refine(coll?.id, 'group-position')) || (byName('calibre:series_index') || '').replace(/\.0$/, '');
  meta.direction = tags(opf, 'spine')[0]?.getAttribute('page-progression-direction') || '';
  if (!['ltr', 'rtl'].includes(meta.direction)) meta.direction = '';
  // Everything we do not edit travels along unchanged
  if (version >= 3) {
    for (const m of metas) {
      const prop = m.getAttribute('property');
      const refines = m.getAttribute('refines') || '';
      if (!prop || (refines && !/^media:/.test(prop)) || /^(dcterms:modified|belongs-to-collection|title-type)$/.test(prop)) continue;
      meta.extra.push({ property: prop, refines, scheme: m.getAttribute('scheme') || '', value: (m.textContent || '').trim() });
    }
    meta.prefix = pkg.getAttribute('prefix') || '';
  }
  for (const [nm, tag] of [['source', 'source'], ['relation', 'relation'], ['coverage', 'coverage']]) for (const x of dc(nm)) if (text(x)) meta.extra.push({ dc: tag, value: text(x) });
  return { meta, coverId: byName('cover') };
}

const attrsOf = (node, skip = []) => [...node.attributes].filter(a => !/^xmlns(:|$)/.test(a.name) && !skip.includes(a.name)).map(a => [a.namespaceURI === NS.ops ? `epub:${a.localName}` : a.name, a.value]);

/** Turn one spine page into a chapter. */
export function readChapter(path, bytes, { version = 3 } = {}) {
  const { doc, repaired } = parsePage(dec(bytes));
  const old = version < 3 || repaired;
  const body = doc.body || tags(doc, 'body')[0] || doc.createElement('body');
  if (old) modernise(body);
  const head = tags(doc, 'head')[0];
  const css = [];
  let extraHead = '';
  let title = '';
  if (head) {
    title = text(tags(head, 'title')[0]);
    const keep = doc.createElementNS(NS.html, 'div');
    for (const c of [...head.children]) {
      if (c.localName === 'title' || (c.localName === 'meta' && (c.hasAttribute('charset') || c.hasAttribute('http-equiv')))) continue;
      if (c.localName === 'link' && /stylesheet/i.test(c.getAttribute('rel') || '')) {
        if (/alternate/i.test(c.getAttribute('rel'))) continue;
        const h = c.getAttribute('href');
        if (h && !isExternal(h)) css.push(resolvePath(path, h).path);
        continue;
      }
      if (old && c.localName === 'meta' && !c.getAttribute('content')) continue;
      keep.append(c.cloneNode(true));
    }
    extraHead = serializeChildren(keep);
  }
  const html = serializeChildren(body);
  return {
    id: uid(), path, kind: 'chapter', title, html, inToc: true, linear: true, css, head: extraHead,
    htmlAttrs: attrsOf(doc.documentElement, ['lang', 'xml:lang', 'version']), lang: doc.documentElement.getAttribute('lang') || doc.documentElement.getAttribute('xml:lang') || '',
    bodyAttrs: attrsOf(body, old ? ['bgcolor', 'text', 'link', 'vlink', 'alink', 'background'] : []), orig: old ? null : bytes, origHtml: html, repaired,
  };
}

const KIND_BY_TYPE = Object.fromEntries(Object.entries(KINDS).filter(([, k]) => k.type).map(([id, k]) => [k.type, id]));

export async function readEpub(bytes) {
  const { unzipSync } = await fflate();
  let files;
  try { files = unzipSync(bytes); } catch { throw new BookError('zip'); }
  for (const k of Object.keys(files)) if (k.endsWith('/')) delete files[k];

  let opfPath = '';
  if (files['META-INF/container.xml']) {
    try { opfPath = tags(parseXml(dec(files['META-INF/container.xml'])), 'rootfile')[0]?.getAttribute('full-path') || ''; } catch { /* look for it below */ }
  }
  if (!files[opfPath]) opfPath = Object.keys(files).find(k => /\.opf$/i.test(k)) || '';
  if (!opfPath) throw new BookError('no-opf');
  let opf;
  try { opf = parseXml(dec(files[opfPath]).replace(/<!DOCTYPE[^>]*>/i, '')); } catch {
    opf = parseXml(dec(files[opfPath]).replace(/&(?!(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos);)/gi, '&amp;'));
  }
  const version = parseFloat(opf.documentElement.getAttribute('version') || '2') || 2;
  const { meta, coverId } = readMeta(opf, version);
  if (files['META-INF/encryption.xml']) await deobfuscate(files, parseXml(dec(files['META-INF/encryption.xml'])), meta.identifier);

  const manifest = new Map();
  for (const it of tags(opf, 'item')) {
    const href = it.getAttribute('href') || '';
    const path = isExternal(href) ? href : resolvePath(opfPath, href).path;
    manifest.set(it.getAttribute('id'), { id: it.getAttribute('id'), path, mime: it.getAttribute('media-type') || MIME[extOf(path)] || 'application/octet-stream', props: (it.getAttribute('properties') || '').split(/\s+/).filter(Boolean), overlay: it.getAttribute('media-overlay') || '', fallback: it.getAttribute('fallback') || '' });
  }
  const spine = tags(opf, 'spine')[0];
  const refs = spine ? tags(spine, 'itemref').map(r => ({ item: manifest.get(r.getAttribute('idref')), linear: r.getAttribute('linear') !== 'no', props: r.getAttribute('properties') || '' })).filter(r => r.item && files[r.item.path]) : [];
  const navItem = [...manifest.values()].find(i => i.props.includes('nav'));
  const ncxItem = manifest.get(spine?.getAttribute('toc')) || [...manifest.values()].find(i => i.mime === MIME.ncx);
  const toc = readToc(files, dirname(opfPath), navItem, ncxItem);

  // Settings of a book made or edited here: design, cover layout, own CSS
  let own = null;
  if (files[SETTINGS_PATH]) { try { own = JSON.parse(dec(files[SETTINGS_PATH])); } catch { own = null; } }
  const ownFiles = new Set(own?.generated || []);
  if (own?.a11y === 'auto') meta.extra = meta.extra.filter(x => !GENERATED_A11Y.test(x.property || '')); // written anew on every save

  const guide = tags(opf, 'reference').map(r => ({ type: (r.getAttribute('type') || '').toLowerCase(), path: resolvePath(opfPath, r.getAttribute('href') || '').path }));
  let coverItem = [...manifest.values()].find(i => i.props.includes('cover-image')) || manifest.get(coverId);
  if (coverItem && !isImageMime(coverItem.mime)) coverItem = null;

  const chapters = [];
  const spinePaths = new Set();
  for (const r of refs) {
    const { item } = r;
    if (spinePaths.has(item.path)) continue;
    spinePaths.add(item.path);
    if (item === navItem) {
      chapters.push({ ...readChapter(item.path, files[item.path], { version }), kind: 'toc', title: '', inToc: false, linear: r.linear, itemId: item.id, orig: null });
      continue;
    }
    if (item.mime === 'image/svg+xml' || isImageMime(item.mime)) { spinePaths.delete(item.path); continue; }
    const ch = readChapter(item.path, files[item.path], { version });
    ch.itemId = item.id;
    ch.linear = r.linear;
    ch.spineProps = r.props;
    ch.itemProps = item.props.filter(p => !['nav', 'cover-image', 'svg', 'mathml', 'scripted', 'remote-resources', 'switch'].includes(p));
    if (item.overlay) ch.overlay = item.overlay;
    const saved = own?.kinds?.[item.path];
    if (saved && KINDS[saved]) ch.kind = saved;
    else {
      const body = parseBody(ch.html);
      const type = [ch.bodyAttrs.find(a => a[0] === 'epub:type')?.[1], epubType(body?.firstElementChild || {})].filter(Boolean).join(' ').split(/\s+/).map(x => KIND_BY_TYPE[x]).find(Boolean);
      if (type) ch.kind = type;
      const imgs = body ? [...body.querySelectorAll('img, image')] : [];
      const guideCover = guide.some(g => g.type === 'cover' && g.path === ch.path);
      if (!chapters.some(c => c.kind === 'cover') && chapters.length < 2 && imgs.length === 1 && !headingText(body)) {
        const src = imgs[0].getAttribute('src') || imgs[0].getAttributeNS(NS.xlink, 'href') || imgs[0].getAttribute('href') || '';
        const p = resolvePath(ch.path, src).path;
        const img = [...manifest.values()].find(i => i.path === p);
        if (img && isImageMime(img.mime) && (guideCover || (coverItem && coverItem.path === p) || (!coverItem && chapters.length === 0))) { coverItem = img; ch.kind = 'cover'; }
        else if (type === 'cover') ch.kind = 'other';
      } else if (ch.kind === 'cover') ch.kind = 'other';
    }
    if (['cover', 'toc'].includes(ch.kind)) ch.inToc = false;
    chapters.push(ch);
  }

  // Everything else in the book: pictures, stylesheets, fonts, media, notes outside the spine
  const resources = new Map();
  for (const item of manifest.values()) {
    if (spinePaths.has(item.path) || item === navItem || item === ncxItem || !files[item.path] || ownFiles.has(item.path)) continue;
    resources.set(item.path, { path: item.path, itemId: item.id, mime: normalMime(item.mime, item.path), props: item.props.filter(p => p !== 'cover-image'), overlay: item.overlay, fallback: item.fallback, data: files[item.path] });
  }
  // Pictures that are used but not listed in the package file (a common mistake)
  for (const [p, data] of Object.entries(files)) {
    if (p.startsWith('META-INF/') || p === 'mimetype' || p === opfPath || resources.has(p) || spinePaths.has(p) || p === navItem?.path || p === ncxItem?.path || ownFiles.has(p)) continue;
    const mime = MIME[extOf(p)];
    if (isImageMime(mime) || mime === 'text/css') resources.set(p, { path: p, mime, props: [], data });
  }

  const inToc = new Map(toc.filter(i => !i.frag).map(i => [i.path, i.label]));
  const anyToc = new Map();
  for (const i of toc) if (!anyToc.has(i.path)) anyToc.set(i.path, i.label);
  for (const ch of chapters) {
    if (ch.kind === 'cover' || ch.kind === 'toc') continue;
    const body = parseBody(ch.html);
    const h = body?.querySelector('h1,h2,h3,h4,h5,h6');
    ch.title = own?.titles?.[ch.path] || inToc.get(ch.path) || anyToc.get(ch.path) || (h && headingText(h)) || (ch.title && ch.title !== meta.title ? ch.title : '') || basename(ch.path).replace(/\.\w+$/, '');
    ch.inToc = toc.length ? anyToc.has(ch.path) : true;
  }

  let cover = { path: coverItem ? coverItem.path : '', spec: null, photo: null };
  if (own?.cover) {
    cover = { path: own.cover.generated ? '' : cover.path, spec: own.cover.spec || null, photo: files[COVER_PHOTO_PATH] ? { mime: own.cover.photoMime || 'image/jpeg', data: files[COVER_PHOTO_PATH] } : null };
  }
  if (ownFiles.size) for (const ch of chapters) ch.css = ch.css.filter(p => !ownFiles.has(p));

  return {
    meta, chapters, resources, cover, opfDir: dirname(opfPath), sourceVersion: version,
    toc: own?.toc === 'auto' || !toc.length ? { auto: true, depth: own?.tocDepth ?? 2, items: [] } : { auto: false, depth: own?.tocDepth ?? 2, items: toc },
    design: own?.design ? { ...DEFAULT_DESIGN, ...own.design } : { ...DEFAULT_DESIGN, theme: 'original' },
    css: own?.css || '',
  };
}

const normalMime = (mime, path) => (/^application\/(x-font-ttf|x-font-truetype|x-font-opentype|vnd\.ms-opentype|font-sfnt|x-font-otf|font-woff)$|^font\/opentype$/.test(mime) ? MIME[extOf(path)] || mime : mime === 'image/jpg' ? 'image/jpeg' : /^(text|application)\/(x-)?(javascript|ecmascript)$/.test(mime) ? 'text/javascript' : mime);

// ─── Table of contents ───────────────────────────────────────────────────────

/** Give headings ids so the contents can link to them. Returns the (possibly new) html and the headings. */
export function headingsOf(html) {
  const body = parseBody(html);
  if (!body) return { html, list: [] };
  let changed = false;
  const used = new Set([...body.querySelectorAll('[id]')].map(x => x.id));
  const list = [];
  let i = 0;
  for (const h of body.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    i++;
    const label = headingText(h);
    if (!label) continue;
    if (!h.id) {
      let id = `h${i}`;
      while (used.has(id)) id += 'x';
      used.add(id);
      h.id = id;
      changed = true;
    }
    list.push({ level: +h.localName[1], label, id: h.id });
  }
  return { html: changed ? serializeChildren(body) : html, list };
}

/**
 * The table of contents as a flat list [{ label, path, frag, level, chapterId }].
 * Automatic mode follows the chapters and their headings; chapters after a "Part" are nested below it.
 * `texts` (optional Map) receives chapter html that needed new heading ids.
 */
export function buildToc(book, texts = null) {
  const byPath = new Map(book.chapters.map(c => [c.path, c]));
  if (!book.toc.auto) return book.toc.items.map(i => ({ ...i, chapterId: byPath.get(i.path)?.id || null }));
  const out = [];
  let inPart = false;
  for (const ch of book.chapters) {
    if (ch.kind === 'cover' || ch.kind === 'toc') continue;
    if (ch.kind === 'part') inPart = true;
    else if (!KINDS[ch.kind]?.nest) inPart = false;
    if (!ch.inToc) continue;
    const base = inPart && ch.kind !== 'part' ? 1 : 0;
    out.push({ label: ch.title, path: ch.path, frag: '', level: base, chapterId: ch.id });
    if (book.toc.depth > 1) {
      const { html, list } = headingsOf(ch.html);
      if (html !== ch.html) texts?.set(ch.id, html);
      list.slice(1).filter(h => h.level > 1 && h.level <= book.toc.depth).forEach(h => out.push({ label: h.label, path: ch.path, frag: h.id, level: base + h.level - 1, chapterId: ch.id }));
    }
  }
  return fixLevels(out);
}

/** No level may skip its parent. */
export function fixLevels(items) {
  let prev = -1;
  return items.map(i => { const level = Math.max(0, Math.min(i.level, prev + 1)); prev = level; return { ...i, level }; });
}

export function tocTree(items) {
  const root = { children: [] };
  const stack = [root];
  for (const i of fixLevels(items)) {
    const node = { ...i, children: [] };
    stack.length = i.level + 1;
    stack[i.level].children.push(node);
    stack[i.level + 1] = node;
  }
  return root.children;
}

function tocList(nodes, from) {
  return `<ol>\n${nodes.map(x => `<li>${x.path ? `<a href="${esc(relativePath(from, x.path, x.frag))}">${esc(x.label || '–')}</a>` : `<span>${esc(x.label || '–')}</span>`}${x.children.length ? `\n${tocList(x.children, from)}` : ''}</li>`).join('\n')}\n</ol>`;
}
export const tocBodyHtml = (items, from, heading) => `<h1 class="ef-toc-title">${esc(heading)}</h1>\n${tocList(tocTree(items), from)}`;

// ─── Writing ─────────────────────────────────────────────────────────────────

const attrs = list => list.map(([k, v]) => ` ${k}="${esc(v)}"`).join('');

export function pageXhtml({ title, body, css = [], head = '', htmlAttrs = [], bodyAttrs = [], lang = 'en', dir = '' }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="${NS.html}" xmlns:epub="${NS.ops}"${attrs(htmlAttrs)} lang="${esc(lang)}" xml:lang="${esc(lang)}"${dir && !htmlAttrs.some(a => a[0] === 'dir') ? ` dir="${dir}"` : ''}>
<head>
<meta charset="utf-8"/>
<title>${esc(title)}</title>
${css.map(h => `<link rel="stylesheet" type="text/css" href="${esc(h)}"/>\n`).join('')}${head ? `${head}\n` : ''}</head>
<body${attrs(bodyAttrs)}>
${body}
</body>
</html>
`;
}

const itemId = (used, wish, path) => {
  let id = wish || basename(path).replace(/[^\w.-]/g, '_').replace(/^([^A-Za-z_])/, '_$1');
  const base = id;
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
  used.add(id);
  return id;
};

/** Manifest properties a page must declare. */
function pageProps(html) {
  const p = [];
  if (/<svg[\s>]/.test(html)) p.push('svg');
  if (/<math[\s>]/.test(html) || /<m:math[\s>]/.test(html)) p.push('mathml');
  if (/<script[\s>]/.test(html.replace(/<script[^>]*type="(application\/(ld\+)?json|text\/plain)"[\s\S]*?<\/script>/g, '')) || /<form[\s>]/.test(html)) p.push('scripted');
  if (/<(audio|video|source|img)[^>]*\ssrc="https?:/.test(html)) p.push('remote-resources');
  return p;
}

export const usesOwnStyles = book => book.design.theme !== 'original' || !!book.css.trim();

/** What the accessibility metadata can truthfully claim about this book. */
export function accessibility(book) {
  let images = 0, missing = 0, media = false, headings = false;
  for (const ch of book.chapters) {
    if (ch.kind === 'cover') continue;
    for (const m of ch.html.matchAll(/<img\b[^>]*>/g)) { images++; if (!/\salt="[^"]+"/.test(m[0]) && !/role="presentation"/.test(m[0])) missing++; }
    if (/<(audio|video|script|canvas|iframe)\b/.test(ch.html) || /<img[^>]+\.gif"/i.test(ch.html)) media = true;
    if (/<h[1-6][\s>]/.test(ch.html)) headings = true;
  }
  const f = ['tableOfContents', 'readingOrder', 'displayTransformability'];
  if (headings) f.push('structuralNavigation');
  if (images && !missing) f.push('alternativeText');
  return { modes: images ? ['textual', 'visual'] : ['textual'], sufficient: !missing ? 'textual' : images ? 'textual,visual' : 'textual', features: f, hazard: media ? 'unknown' : 'none', images, missing };
}

/**
 * Build the .epub file.
 * coverJpeg: bytes of the rendered cover when it was made in the cover designer.
 * labels: { cover, contents, start } in the user's language for generated pages.
 */
export async function writeEpub(book, { coverJpeg = null, labels, modified = new Date() }) {
  const { zipSync } = await fflate();
  const dir = book.opfDir;
  const opfPath = `${dir}content.opf`;
  const out = {};
  const m = book.meta;
  const lang = m.language || 'en';
  const generated = [];
  const usedIds = new Set(['pub-id', 'main-title', 'sub-title', 'series']);
  const items = [];
  const taken = new Set([...book.chapters.map(c => c.path), ...book.resources.keys()]);
  const free = p => { let q = p; for (let i = 2; taken.has(q); i++) q = p.replace(/(\.\w+)$/, `-${i}$1`); taken.add(q); return q; };
  for (const c of book.chapters) if (c.itemId) usedIds.add(c.itemId);
  for (const r of book.resources.values()) if (r.itemId) usedIds.add(r.itemId);
  const add = (path, data, mime, { id, props = [], overlay = '', fallback = '' } = {}) => {
    out[path] = [typeof data === 'string' ? enc(data) : data, { level: /^(image\/(jpeg|png|webp|gif)|audio|video|font\/woff)/.test(mime) ? 0 : 6 }];
    items.push({ id: id || itemId(usedIds, '', path), path, mime, props, overlay, fallback });
    return items.at(-1);
  };

  // Resources
  for (const r of book.resources.values()) add(r.path, r.data, r.mime, { id: r.itemId, props: [...(r.props || []), ...(!coverJpeg && r.path === book.cover.path ? ['cover-image'] : [])], overlay: r.overlay, fallback: r.fallback });

  // Stylesheet and fonts of the chosen design
  let cssPath = '';
  const custom = usesOwnStyles(book);
  const needsBase = custom || book.chapters.some(c => /class="[^"]*\bef-/.test(c.html)) || book.chapters.some(c => ['cover', 'toc'].includes(c.kind));
  if (needsBase) {
    cssPath = free(dir + BASE_CSS_PATH);
    const fonts = await designFonts(book.design, book.resources);
    const faces = [];
    for (const f of fonts) {
      let p = f.path;
      if (f.data) { p = free(`${dir}fonts/${f.file}.ttf`); add(p, f.data, 'font/ttf'); generated.push(p); }
      faces.push({ ...f, url: relativePath(cssPath, p) });
    }
    add(cssPath, bookCss(book.design, { faces, css: book.css }), 'text/css');
    generated.push(cssPath);
  }

  // Cover
  let coverPath = book.cover.path;
  if (coverJpeg) {
    coverPath = free(`${dir}images/cover.jpg`);
    add(coverPath, coverJpeg, 'image/jpeg', { props: ['cover-image'] });
    generated.push(coverPath);
  }

  // Contents
  const texts = new Map();
  const toc = fixLevels(buildToc(book, texts)).filter(i => !i.path || book.chapters.some(c => c.path === i.path));
  const tocItems = toc.length ? toc : book.chapters.filter(c => c.kind !== 'cover' && c.kind !== 'toc').slice(0, 1).map(c => ({ label: c.title || m.title, path: c.path, frag: '', level: 0 }));
  const tocPage = book.chapters.find(c => c.kind === 'toc');
  const navPath = tocPage ? tocPage.path : free(`${dir}nav.xhtml`);

  const cssFor = (path, own) => (own && cssPath ? [relativePath(path, cssPath)] : []);
  const spine = [];
  for (const ch of book.chapters) {
    if (ch.kind === 'cover') {
      if (!coverPath) continue;
      const body = `<section epub:type="cover" class="ef-cover"><img src="${esc(relativePath(ch.path, coverPath))}" alt="${esc(labels.cover)}"/></section>`;
      const it = add(ch.path, pageXhtml({ title: labels.cover, body, css: cssFor(ch.path, true), lang, bodyAttrs: [['class', 'ef-cover-page']] }), MIME.xhtml, { id: ch.itemId });
      spine.push({ it, linear: ch.linear });
      continue;
    }
    if (ch.kind === 'toc') { spine.push({ nav: true, linear: ch.linear }); continue; }
    const html = texts.get(ch.id) ?? ch.html;
    const own = custom || /class="[^"]*\bef-/.test(html);
    // Pages nobody touched are written back byte for byte
    const untouched = ch.orig && html === ch.origHtml && !custom && own === dec(ch.orig).includes(basename(BASE_CSS_PATH));
    const bodyAttrs = [...ch.bodyAttrs];
    const type = KINDS[ch.kind]?.type;
    if (type && !untouched && !bodyAttrs.some(a => a[0] === 'epub:type') && !new RegExp(`epub:type="[^"]*\\b${type}\\b`).test(html)) bodyAttrs.push(['epub:type', type]);
    const css = [...(book.design.theme === 'original' ? ch.css.filter(p => book.resources.has(p)).map(p => relativePath(ch.path, p)) : []), ...cssFor(ch.path, own)];
    const page = untouched ? ch.orig : pageXhtml({ title: ch.title || m.title, body: html, css, head: ch.head, htmlAttrs: ch.htmlAttrs, bodyAttrs, lang: ch.lang || lang, dir: m.direction === 'rtl' ? 'rtl' : '' });
    const it = add(ch.path, page, MIME.xhtml, { id: ch.itemId, props: [...(ch.itemProps || []), ...pageProps(`${ch.head}${html}`)], overlay: ch.overlay });
    spine.push({ it, linear: ch.linear, props: ch.spineProps });
  }

  // Navigation document (also the visible contents page when the book has one)
  const first = book.chapters.find(c => KINDS[c.kind]?.main) || book.chapters.find(c => !['cover', 'toc'].includes(c.kind));
  const coverCh = coverPath && book.chapters.find(c => c.kind === 'cover');
  const marks = [
    coverCh && ['cover', coverCh.path, labels.cover], tocPage && ['toc', `${navPath}`, labels.contents], first && ['bodymatter', first.path, labels.start],
  ].filter(Boolean);
  const navBody = `<nav epub:type="toc" role="doc-toc" id="toc" class="ef-toc">\n${tocBodyHtml(tocItems, navPath, labels.contents)}\n</nav>
<nav epub:type="landmarks" hidden="hidden" id="landmarks">\n<h2>${esc(labels.guide)}</h2>\n<ol>\n${marks.map(([ty, p, l]) => `<li><a epub:type="${ty}" href="${esc(relativePath(navPath, p, ty === 'toc' ? 'toc' : ''))}">${esc(l)}</a></li>`).join('\n')}\n</ol>\n</nav>`;
  const navCss = [...(tocPage && book.design.theme === 'original' ? tocPage.css.filter(p => book.resources.has(p)).map(p => relativePath(navPath, p)) : []), ...cssFor(navPath, true)];
  const navItem = add(navPath, pageXhtml({ title: labels.contents, body: navBody, css: navCss, lang, dir: m.direction === 'rtl' ? 'rtl' : '' }), MIME.xhtml, { id: tocPage?.itemId || itemId(usedIds, 'nav', navPath), props: ['nav'] });
  if (!tocPage) generated.push(navPath);

  // EPUB 2 contents (NCX) for older e-readers
  const ncxPath = free(`${dir}toc.ncx`);
  let order = 0;
  const depth = Math.max(1, ...tocItems.map(i => i.level + 1));
  const point = x => { const target = x.path || firstPath(x.children); const o = ++order; return target ? `<navPoint id="np${o}" playOrder="${o}"><navLabel><text>${esc(x.label || '–')}</text></navLabel><content src="${esc(relativePath(ncxPath, target, x.path ? x.frag : ''))}"/>${x.children.map(point).join('')}</navPoint>\n` : ''; };
  const firstPath = list => list.reduce((p, x) => p || x.path || firstPath(x.children), '');
  const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="${NS.ncx}" version="2005-1" xml:lang="${esc(lang)}">
<head>
<meta name="dtb:uid" content="${esc(m.identifier)}"/>
<meta name="dtb:depth" content="${depth}"/>
<meta name="dtb:totalPageCount" content="0"/>
<meta name="dtb:maxPageNumber" content="0"/>
</head>
<docTitle><text>${esc(m.title || labels.untitled)}</text></docTitle>
<navMap>
${tocTree(tocItems).map(point).join('')}</navMap>
</ncx>
`;
  const ncxItem = add(ncxPath, dedupePlayOrder(ncx), MIME.ncx, { id: itemId(usedIds, 'ncx', ncxPath) });
  generated.push(ncxPath);

  // Package file
  const a11y = accessibility(book);
  const extraMeta = m.extra.map(x => (x.dc ? `<dc:${x.dc}>${esc(x.value)}</dc:${x.dc}>` : `<meta property="${esc(x.property)}"${x.refines ? ` refines="${esc(x.refines)}"` : ''}${x.scheme ? ` scheme="${esc(x.scheme)}"` : ''}>${esc(x.value)}</meta>`));
  const ownA11y = !m.extra.some(x => GENERATED_A11Y.test(x.property || ''));
  if (ownA11y) {
    extraMeta.push(...a11y.modes.map(v => `<meta property="schema:accessMode">${v}</meta>`), `<meta property="schema:accessModeSufficient">${a11y.sufficient}</meta>`, ...a11y.features.map(v => `<meta property="schema:accessibilityFeature">${v}</meta>`), `<meta property="schema:accessibilityHazard">${a11y.hazard}</meta>`);
  }
  const people = m.creators.filter(c => c.name.trim()).map((c, i) => {
    const id = itemId(usedIds, `creator${i + 1}`, ''), el = c.role === 'aut' ? 'creator' : 'contributor';
    return `<dc:${el} id="${id}">${esc(c.name.trim())}</dc:${el}>\n<meta refines="#${id}" property="role" scheme="marc:relators">${c.role}</meta>${c.fileAs ? `\n<meta refines="#${id}" property="file-as">${esc(c.fileAs)}</meta>` : ''}`;
  });
  const isbn = m.isbn.replace(/[\s-]/g, '');
  const coverIt = items.find(i => i.props.includes('cover-image'));
  const line = (tag, v) => (v?.trim?.() ? `<dc:${tag}>${esc(v.trim())}</dc:${tag}>` : '');
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="${NS.opf}" version="3.0" unique-identifier="pub-id" xml:lang="${esc(lang)}"${m.prefix ? ` prefix="${esc(m.prefix)}"` : ''}>
<metadata xmlns:dc="${NS.dc}">
${[
    `<dc:identifier id="pub-id">${esc(m.identifier)}</dc:identifier>`,
    isbn && !m.identifier.replace(/[\s-]/g, '').includes(isbn) ? `<dc:identifier>urn:isbn:${esc(isbn)}</dc:identifier>` : '',
    `<dc:title id="main-title">${esc(m.title || labels.untitled)}</dc:title>`,
    m.subtitle ? `<meta refines="#main-title" property="title-type">main</meta>\n<dc:title id="sub-title">${esc(m.subtitle)}</dc:title>\n<meta refines="#sub-title" property="title-type">subtitle</meta>` : '',
    `<dc:language>${esc(lang)}</dc:language>`,
    ...people, line('publisher', m.publisher), line('description', m.description), ...m.subjects.map(s => line('subject', s)), line('rights', m.rights), line('date', m.date),
    m.series ? `<meta id="series" property="belongs-to-collection">${esc(m.series)}</meta>\n<meta refines="#series" property="collection-type">series</meta>${m.seriesIndex ? `\n<meta refines="#series" property="group-position">${esc(m.seriesIndex)}</meta>` : ''}` : '',
    `<meta property="dcterms:modified">${modified.toISOString().replace(/\.\d+Z$/, 'Z')}</meta>`,
    ...extraMeta,
    coverIt ? `<meta name="cover" content="${esc(coverIt.id)}"/>` : '',
  ].filter(Boolean).join('\n')}
</metadata>
<manifest>
${items.map(i => `<item id="${esc(i.id)}" href="${esc(isExternal(i.path) ? i.path : relativePath(opfPath, i.path))}" media-type="${esc(i.mime)}"${i.props.length ? ` properties="${esc([...new Set(i.props)].join(' '))}"` : ''}${i.overlay && usedIds.has(i.overlay) ? ` media-overlay="${esc(i.overlay)}"` : ''}${i.fallback && usedIds.has(i.fallback) ? ` fallback="${esc(i.fallback)}"` : ''}/>`).join('\n')}
</manifest>
<spine toc="${esc(ncxItem.id)}"${m.direction ? ` page-progression-direction="${m.direction}"` : ''}>
${spine.map(s => { const it = s.nav ? navItem : s.it; return `<itemref idref="${esc(it.id)}"${s.linear ? '' : ' linear="no"'}${s.props ? ` properties="${esc(s.props)}"` : ''}/>`; }).join('\n')}
</spine>
</package>
`;
  const settings = {
    app: 'editor-free.com/ebook', version: 1, generated, a11y: ownA11y ? 'auto' : 'file', design: book.design, css: book.css, toc: book.toc.auto ? 'auto' : 'custom', tocDepth: book.toc.depth,
    kinds: Object.fromEntries(book.chapters.map(c => [c.path, c.kind])), titles: Object.fromEntries(book.chapters.filter(c => c.title).map(c => [c.path, c.title])),
    cover: { generated: !!coverJpeg, spec: book.cover.spec, photoMime: book.cover.photo?.mime || '' },
  };
  const container = `<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n<rootfiles>\n<rootfile full-path="${esc(opfPath)}" media-type="application/oebps-package+xml"/>\n</rootfiles>\n</container>\n`;
  return zipSync({
    mimetype: [enc('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': enc(container),
    [SETTINGS_PATH]: enc(JSON.stringify(settings)),
    ...(coverJpeg && book.cover.photo ? { [COVER_PHOTO_PATH]: [book.cover.photo.data, { level: 0 }] } : {}),
    [opfPath]: enc(stripControl(opf)),
    ...out,
  }, { mtime: modified });
}

/** Entries that point to the same place must share one playOrder. */
function dedupePlayOrder(ncx) {
  const seen = new Map();
  let next = 0;
  return ncx.replace(/playOrder="\d+"([\s\S]*?<content src=")([^"]*)"/g, (all, mid, src) => {
    if (!seen.has(src)) seen.set(src, ++next);
    return `playOrder="${seen.get(src)}"${mid}${src}"`;
  });
}
