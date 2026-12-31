// exporters.js
// Other ways out of the book: one HTML file, a print layout for PDF, Markdown and plain text.

import { fontBytes, fflate } from './lib.js';
import { esc, parseBody, serializeChildren, resolvePath, isExternal, headingText, basename } from './xhtml.js';
import { buildToc, tocBodyHtml, isImageMime, enc, extOf, MIME } from './epub.js';
import { bookCss, screenFaces } from './themes.js';
import { coverJpeg } from './cover.js';
import { coverFallback, exportLabels } from './page.js';

const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const dataUri = (bytes, mime) => `data:${mime};base64,${b64(bytes)}`;
const authors = m => m.creators.filter(c => c.role === 'aut').map(c => c.name).join(', ');

/** Page sizes for print, in millimetres. */
export const PAGE_SIZES = [['a5', 'A5', 148, 210], ['6x9', '6 × 9 in', 152.4, 228.6], ['5x8', '5 × 8 in', 127, 203.2], ['a4', 'A4', 210, 297], ['letter', 'Letter', 215.9, 279.4]];

/** Split a selector list at its commas, but not inside brackets. */
function selectors(text) {
  const out = ['']; let depth = 0;
  for (const c of text) { if (c === ',' && !depth) { out.push(''); continue; } depth += /[([]/.test(c) - /[)\]]/.test(c); out[out.length - 1] += c; }
  return out.map(s => s.trim());
}
/** A stylesheet that only some pages of the book use must not reach the others once they are all in one document. */
function scopeCss(css, ids) {
  const at = `:where(${ids.map(i => `#${i}`).join(', ')})`;
  const walk = rules => [...rules].map(r => {
    if (r.selectorText !== undefined && r.style) return `${selectors(r.selectorText).map(s => { const m = s.match(/^(?::root|html)?\s*>?\s*(?:body)?(?![\w-])/); return m && m[0].trim() ? at + s.slice(m[0].length) : `${at} ${s}`; }).join(', ')} { ${r.style.cssText} }`;
    if (r.cssRules && r.conditionText !== undefined) return `${r.cssText.slice(0, r.cssText.indexOf('{'))}{ ${walk(r.cssRules)} }`;
    return r.cssText;
  }).join('\n');
  try { const sheet = new CSSStyleSheet(); sheet.replaceSync(css); return walk(sheet.cssRules); } catch { return css; }
}

/** The book as one HTML document. embed: put pictures and fonts inside the file. print: { size, numbers, cover, toc }. */
export async function toHtml(book, { embed = true, print = null } = {}) {
  const m = book.meta, labels = exportLabels();
  const secId = new Map(book.chapters.map((c, i) => [c.path, `s${i + 1}`]));
  const uris = new Map();
  const address = path => {
    const r = book.resources.get(path);
    if (!r) return '';
    if (!embed) return book.urlFor(path);
    if (!uris.has(path)) uris.set(path, dataUri(r.data, r.mime));
    return uris.get(path);
  };
  const jpeg = await coverJpeg(book, coverFallback());
  const cover = jpeg ? (embed ? dataUri(jpeg, 'image/jpeg') : URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' }))) : address(book.cover.path);

  const sections = [];
  for (const ch of book.chapters) {
    const sid = secId.get(ch.path);
    if (ch.kind === 'cover') { if (cover && print?.cover !== false) sections.push(`<section class="book-page book-cover" id="${sid}"><img src="${cover}" alt="${esc(labels.cover)}"/></section>`); continue; }
    if (ch.kind === 'toc') {
      const body = parseBody(tocBodyHtml(buildToc(book), ch.path, labels.contents));
      for (const a of body.querySelectorAll('a')) { const r = resolvePath(ch.path, a.getAttribute('href')); a.setAttribute('href', `#${r.frag ? `${secId.get(r.path)}-${r.frag}` : secId.get(r.path)}`); }
      sections.push(`<section class="book-page ef-toc" id="${sid}">${serializeChildren(body)}</section>`);
      continue;
    }
    const texts = new Map();
    if (book.toc.auto) buildToc({ ...book, chapters: [ch], toc: book.toc }, texts); // the same heading ids the contents link to
    const body = parseBody(texts.get(ch.id) ?? ch.html);
    if (!body) continue;
    for (const n of body.querySelectorAll('*')) {
      if (n.localName === 'script') { n.remove(); continue; }
      if (n.id) n.id = `${sid}-${n.id}`;
      for (const a of ['src', 'poster', 'data']) if (n.hasAttribute(a) && !isExternal(n.getAttribute(a))) n.setAttribute(a, address(resolvePath(ch.path, n.getAttribute(a)).path));
      const xl = n.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      if (n.localName === 'image' && (xl || n.getAttribute('href'))) { const h = xl || n.getAttribute('href'); n.removeAttributeNS('http://www.w3.org/1999/xlink', 'href'); n.setAttribute('href', isExternal(h) ? h : address(resolvePath(ch.path, h).path)); } else if (n.hasAttribute('href')) {
        const h = n.getAttribute('href');
        if (!isExternal(h)) { const r = resolvePath(ch.path, h), s = secId.get(r.path); if (s) n.setAttribute('href', `#${r.frag ? `${s}-${r.frag}` : s}`); else n.removeAttribute('href'); }
      }
    }
    const cls = ch.bodyAttrs.find(a => a[0] === 'class')?.[1] || '';
    sections.push(`<section class="book-page ${esc(cls)}" id="${sid}">\n${serializeChildren(body)}\n</section>`);
  }

  // Styles: the book's own files (their body rules apply to the whole document) or the design
  let css = '';
  if (book.design.theme === 'original') {
    const paths = new Set(book.chapters.flatMap(c => c.css));
    const text = book.chapters.filter(c => !['cover', 'toc'].includes(c.kind));
    for (const p of paths) css += `${text.length && !text.every(c => c.css.includes(p)) ? scopeCss(book.cssText(p), book.chapters.filter(c => c.css.includes(p)).map(c => secId.get(c.path))) : book.cssText(p)}\n`;
    if (embed) for (const r of book.resources.values()) if (book.urls.has(r.data)) css = css.replaceAll(book.urls.get(r.data), address(r.path));
  }
  const faces = await Promise.all(screenFaces(book.design, book.resources, p => address(p)).map(async f => (embed && f.file ? { ...f, url: dataUri(await fontBytes(f.file), 'font/ttf') } : f)));
  css += bookCss(book.design, { faces, css: book.css });
  if (print) {
    const [, , w, h] = PAGE_SIZES.find(s => s[0] === print.size) || PAGE_SIZES[0];
    const side = w < 170 ? 16 : 24, top = w < 170 ? 18 : 25;
    css += `\n@page { size: ${w}mm ${h}mm; margin: ${top}mm ${side}mm; ${print.numbers === false ? '' : '@bottom-center { content: counter(page); font: 9pt Georgia, serif; color: #555; }'} }
@page cover { margin: 0; @bottom-center { content: none; } }
html { font-size: ${w < 170 ? 10.5 : 11.5}pt; } body { margin: 0 !important; }
.book-page { break-before: page; } .book-page:first-child { break-before: auto; }
.book-cover { page: cover; height: ${h}mm; width: ${w}mm; overflow: hidden; } .book-cover img { width: 100%; height: 100%; object-fit: contain; display: block; }
.ef-toc a, .ef-noteref { color: inherit; } a { text-decoration: none; }`;
  } else {
    css += `\nbody { max-width: 40em; margin: 0 auto !important; padding: 2em 1.2em 6em; }
.book-page { padding: 2.5em 0; } .book-page + .book-page { border-top: 1px solid #d4d4d8; } .book-cover { text-align: center; } .book-cover img { max-width: 100%; max-height: 92vh; }`;
  }
  return `<!DOCTYPE html>
<html lang="${esc(m.language || 'en')}"${m.direction ? ` dir="${m.direction}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(m.title || labels.untitled)}</title>
${authors(m) ? `<meta name="author" content="${esc(authors(m))}">\n` : ''}${m.description ? `<meta name="description" content="${esc(m.description.replace(/<[^>]+>/g, '').slice(0, 300))}">\n` : ''}<style>
${css.replace(/<\/style/gi, '<\\/style')}
</style>
</head>
<body>
${sections.join('\n')}
</body>
</html>
`;
}

// ─── Markdown ────────────────────────────────────────────────────────────────

const mdEsc = s => s.replace(/([\\`*_[\]])/g, '\\$1').replace(/\s+/g, ' ');

function mdInline(node, ctx) {
  let out = '';
  for (const c of node.childNodes) {
    if (c.nodeType === 3) { out += mdEsc(c.data); continue; }
    if (c.nodeType !== 1) continue;
    const inner = () => mdInline(c, ctx);
    const mark = (m, s) => { const x = s.match(/^(\s*)([\s\S]*?)(\s*)$/); return x[2] ? `${x[1]}${m}${x[2]}${m}${x[3]}` : s; };
    switch (c.localName) {
      case 'strong': case 'b': out += mark('**', inner()); break;
      case 'em': case 'i': case 'cite': out += mark('*', inner()); break;
      case 's': case 'del': out += mark('~~', inner()); break;
      case 'code': out += `\`${c.textContent}\``; break;
      case 'br': out += '  \n'; break;
      case 'img': { const p = resolvePath(ctx.ch.path, c.getAttribute('src') || '').path; if (ctx.book.resources.has(p)) out += `![${mdEsc(c.getAttribute('alt') || '')}](images/${encodeURIComponent(imageName(ctx.used, p))})`; break; }
      case 'a': {
        const h = c.getAttribute('href') || '';
        if (c.getAttribute('role') === 'doc-backlink') break;
        if (c.classList.contains('ef-noteref')) { out += `[^${ctx.prefix}${h.replace(/^#fn/, '')}]`; break; }
        out += isExternal(h) ? `[${inner()}](${h})` : inner();
        break;
      }
      case 'sup': case 'sub': out += `<${c.localName}>${inner()}</${c.localName}>`; break;
      default: out += inner();
    }
  }
  return out;
}

function mdBlocks(node, ctx) {
  const out = [];
  let loose = '';
  const flush = () => { if (loose.trim()) out.push(loose.trim()); loose = ''; };
  for (const c of node.childNodes) {
    if (c.nodeType === 3) { loose += mdEsc(c.data); continue; }
    if (c.nodeType !== 1) continue;
    const tag = c.localName;
    if (!/^(p|h[1-6]|ul|ol|dl|dt|dd|blockquote|pre|hr|table|figure|div|section|article|aside|header|footer|nav|figcaption)$/.test(tag)) { const w = c.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'span'); w.append(c.cloneNode(true)); loose += mdInline(w, ctx); continue; }
    flush();
    if (/^h[1-6]$/.test(tag)) out.push(`${'#'.repeat(+tag[1])} ${mdInline(c, ctx).trim()}`);
    else if (tag === 'p' || tag === 'figcaption' || tag === 'dt') { const s = mdInline(c, ctx).trim(); if (s) out.push(tag === 'dt' ? `**${s}**` : s); } else if (tag === 'hr') out.push('* * *');
    else if (tag === 'pre') out.push(`\`\`\`\n${c.textContent.replace(/\n$/, '')}\n\`\`\``);
    else if (tag === 'blockquote') out.push(mdBlocks(c, ctx).split('\n').map(l => `> ${l}`.trimEnd()).join('\n'));
    else if (tag === 'ul' || tag === 'ol') out.push([...c.children].map((li, i) => { const s = mdBlocks(li, ctx).replace(/\n\n(?=[-\d])/g, '\n'); const m = tag === 'ul' ? '- ' : `${i + 1}. `; return m + s.split('\n').join(`\n${' '.repeat(m.length)}`); }).join('\n'));
    else if (tag === 'table') {
      const rows = [...c.querySelectorAll('tr')].map(r => [...r.children].map(x => mdInline(x, ctx).trim().replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')));
      if (rows.length) out.push([rows[0], rows[0].map(() => '---'), ...rows.slice(1)].map(r => `| ${r.join(' | ')} |`).join('\n'));
    } else if (c.classList.contains('ef-note')) out.push(`[^${ctx.prefix}${c.id.replace(/^fn/, '')}]: ${mdBlocks(c, ctx).replace(/\n+/g, ' ').trim()}`);
    else { const s = mdBlocks(c, ctx); if (s) out.push(s); }
  }
  flush();
  return out.join('\n\n');
}

/** File name for a picture in the export. Pictures from different folders can share a name. */
function imageName(used, path) {
  if (!used.has(path)) {
    const taken = new Set([...used.values()].map(n => n.toLowerCase())), base = basename(path);
    let name = base;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = base.replace(/(\.[^.]*)?$/, `-${i}$1`);
    used.set(path, name);
  }
  return used.get(path);
}

/** { text, images: Map(path → file name) } */
export function toMarkdown(book) {
  const m = book.meta, used = new Map();
  const q = s => `"${String(s).replace(/"/g, '\\"')}"`;
  const front = [`title: ${q(m.title)}`, m.subtitle && `subtitle: ${q(m.subtitle)}`, authors(m) && `author: ${q(authors(m))}`, `language: ${m.language}`].filter(Boolean).join('\n');
  const parts = [];
  book.chapters.forEach((ch, i) => {
    if (['cover', 'toc', 'titlepage'].includes(ch.kind)) return;
    const body = parseBody(ch.html);
    if (body) parts.push(mdBlocks(body, { book, ch, used, prefix: `${i + 1}-` }));
  });
  return { text: `---\n${front}\n---\n\n${parts.filter(Boolean).join('\n\n')}\n`, images: used };
}

export async function markdownFile(book, name) {
  const { text, images } = toMarkdown(book);
  if (!images.size) return { data: enc(text), name: `${name}.md`, mime: 'text/markdown' };
  const { zipSync } = await fflate();
  const files = { [`${name}.md`]: enc(text) };
  for (const [p, file] of images) files[`images/${file}`] = [book.resources.get(p).data, { level: 0 }];
  return { data: zipSync(files), name: `${name}-markdown.zip`, mime: 'application/zip' };
}

export function toText(book) {
  const out = [];
  for (const ch of book.chapters) {
    if (['cover', 'toc'].includes(ch.kind)) continue;
    const body = parseBody(ch.html);
    if (!body) continue;
    const parts = [];
    const walk = n => {
      for (const c of n.children) {
        if (/^(div|section|article|aside|blockquote|figure|ul|ol|dl|table|thead|tbody|header|footer|nav)$/.test(c.localName) && c.children.length) { walk(c); continue; }
        if (c.localName === 'hr') { parts.push(c.classList.contains('ef-pagebreak') ? '' : '* * *'); continue; }
        if (c.localName === 'tr') { parts.push([...c.children].map(headingText).join('\t')); continue; }
        for (const b of c.querySelectorAll('br')) b.replaceWith('\n');
        const s = c.localName === 'pre' ? c.textContent : c.textContent.replace(/[^\S\n]+/g, ' ').trim();
        if (s) parts.push(/^h[1-6]$/.test(c.localName) ? `${s}\n${(c.localName === 'h1' ? '=' : '-').repeat(Math.min(60, s.length))}` : c.localName === 'li' ? `- ${s}` : s);
      }
    };
    walk(body);
    if (parts.length) out.push(parts.join('\n\n'));
  }
  return `${out.join('\n\n\n')}\n`;
}

// ─── Smaller pictures ────────────────────────────────────────────────────────

/** Scale a picture down to maxSide and compress it again. Returns new bytes, or null when that gains nothing. */
export async function shrinkImage(res, { maxSide = 1600, quality = 0.8 } = {}) {
  if (!/^image\/(jpeg|png|webp)$/.test(res.mime)) return null;
  let bmp;
  try { bmp = await createImageBitmap(new Blob([res.data], { type: res.mime })); } catch { return null; }
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  if (res.mime === 'image/png' && s === 1) { bmp.close(); return null; }
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise(r => c.toBlob(r, res.mime, quality));
  if (!blob || blob.type !== res.mime || blob.size > res.data.length * 0.95) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

/** Read a picture file for use in a book. Formats e-readers do not know become JPEG. */
export async function readPicture(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  let mime = file.type || MIME[extOf(file.name)] || '';
  if (data[0] === 0xff && data[1] === 0xd8) mime = 'image/jpeg';
  else if (data[0] === 0x89 && data[1] === 0x50) mime = 'image/png';
  if (/^image\/(jpeg|png|gif|webp)$/.test(mime)) { const bmp = await createImageBitmap(new Blob([data], { type: mime })); bmp.close(); return { name: file.name || 'picture', mime, data }; }
  if (mime === 'image/svg+xml') {
    const svg = new DOMParser().parseFromString(new TextDecoder().decode(data), 'image/svg+xml');
    if (svg.getElementsByTagName('parsererror').length) throw new Error('svg');
    for (const n of [...svg.querySelectorAll('script, foreignObject')]) n.remove();
    for (const n of svg.querySelectorAll('*')) for (const a of [...n.attributes]) if (/^on/i.test(a.name)) n.removeAttribute(a.name);
    return { name: file.name, mime, data: enc(new XMLSerializer().serializeToString(svg)) };
  }
  if (!isImageMime(mime)) throw new Error('type');
  const bmp = await createImageBitmap(file);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
  return { name: `${file.name.replace(/\.\w+$/, '')}.jpg`, mime: 'image/jpeg', data: new Uint8Array(await blob.arrayBuffer()) };
}
