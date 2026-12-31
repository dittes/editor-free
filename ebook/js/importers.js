// importers.js
// Turns manuscripts into chapters: Word (DOCX), Markdown, HTML and plain text.
// Each reader returns { meta, html, images: Map(name → {mime, data}), notes: Map(id → html) };
// splitManuscript() then cuts the text into chapters.

import { fflate, marked } from './lib.js';
import { esc, parseXml, sanitize, serializeChildren, parseBody, headingText, make, normalize, modernise } from './xhtml.js';
import { dec, MIME, extOf, isImageMime } from './epub.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const kids = (n, name) => [...(n?.children || [])].filter(c => c.localName === name);
const kid = (n, name) => kids(n, name)[0];
const val = (n, a = 'val') => (n ? n.getAttributeNS(W, a) || n.getAttribute(`w:${a}`) || '' : '');
const textOf = html => new DOMParser().parseFromString(html, 'text/html').body.textContent.trim();
const onOff = n => !!n && !/^(0|false|off|none)$/.test(val(n) || '1');

// ─── Word ────────────────────────────────────────────────────────────────────

export async function readDocx(bytes) {
  const { unzipSync, zipSync } = await fflate();
  let files = unzipSync(bytes);
  if (files['content.xml']) {   // OpenDocument, from LibreOffice and others
    const { isOdt, isLocked, odtToDocx } = await import('../../shared/odt.js');
    if (!isOdt(files) || isLocked(files)) throw new Error('not a text document');
    files = unzipSync(odtToDocx(files, zipSync));
  }
  const main = files['word/document.xml'];
  if (!main) throw new Error('not a Word document');
  const xml = p => { try { return files[p] ? parseXml(dec(files[p])) : null; } catch { return null; } };
  const relsOf = p => new Map([...(xml(p)?.getElementsByTagName('Relationship') || [])].map(r => [r.getAttribute('Id'), { target: r.getAttribute('Target') || '', external: r.getAttribute('TargetMode') === 'External' }]));

  const styles = new Map();
  for (const s of xml('word/styles.xml')?.getElementsByTagNameNS(W, 'style') || []) {
    const pPr = kid(s, 'pPr'), rPr = kid(s, 'rPr');
    styles.set(val(s, 'styleId'), { name: val(kid(s, 'name')).toLowerCase(), base: val(kid(s, 'basedOn')), outline: kid(pPr, 'outlineLvl') ? +val(kid(pPr, 'outlineLvl')) : null, num: kid(pPr, 'numPr'), rPr, jc: val(kid(pPr, 'jc')) });
  }
  const chain = id => { const out = []; let g = 0; while (id && styles.has(id) && g++ < 12) { const s = styles.get(id); out.push(s); id = s.base; } return out; };

  const abstract = new Map(), nums = new Map();
  const numbering = xml('word/numbering.xml');
  for (const a of numbering?.getElementsByTagNameNS(W, 'abstractNum') || []) abstract.set(val(a, 'abstractNumId'), new Map(kids(a, 'lvl').map(l => [val(l, 'ilvl'), { fmt: val(kid(l, 'numFmt')), start: +val(kid(l, 'start')) || 1 }])));
  for (const x of numbering?.getElementsByTagNameNS(W, 'num') || []) nums.set(val(x, 'numId'), abstract.get(val(kid(x, 'abstractNumId'))));

  const images = new Map(), notes = new Map(), noteRefs = [];
  const meta = {};
  const core = xml('docProps/core.xml');
  if (core) {
    const g = nm => [...core.getElementsByTagName('*')].find(x => x.localName === nm)?.textContent.trim() || '';
    meta.title = g('title'); meta.author = g('creator'); meta.language = g('language'); meta.description = g('description');
  }

  const addImage = (rels, id) => {
    const r = rels.get(id);
    if (!r || r.external) return '';
    const path = r.target.startsWith('/') ? r.target.slice(1) : `word/${r.target}`.replace(/[^/]+\/\.\.\//g, '');
    const data = files[path], mime = MIME[extOf(path)];
    if (!data || !isImageMime(mime)) return '';
    const name = path.slice(path.lastIndexOf('/') + 1);
    images.set(name, { mime, data });
    return name;
  };

  // Text runs of a paragraph → inline html, merging neighbours with the same look
  const inline = (p, rels, styleRuns) => {
    const parts = []; // { text, fmt } | { raw }
    const push = (text, fmt) => { const l = parts.at(-1); if (l && l.fmt === fmt) l.text += text; else parts.push({ text, fmt }); };
    let field = null; // complex fields (hyperlinks, page references)
    let href = '';
    const run = r => {
      const rPr = kid(r, 'rPr');
      const rs = chain(val(kid(rPr, 'rStyle')));
      const flag = nm => { const own = kid(rPr, nm); if (own) return onOff(own); for (const s of rs) { const x = kid(s.rPr, nm); if (x) return onOff(x); } return false; };
      if (flag('vanish')) return;
      const va = val(kid(rPr, 'vertAlign'));
      let fmt = `${flag('b') && !styleRuns.b ? 'b' : ''}${flag('i') && !styleRuns.i ? 'i' : ''}${flag('strike') ? 's' : ''}${flag('smallCaps') ? 'c' : ''}${va === 'superscript' ? '^' : va === 'subscript' ? '_' : ''}`;
      const u = kid(rPr, 'u');
      if (u && onOff(u) && !href) fmt += 'u';
      if (href) fmt += `|${href}`;
      for (const c of r.children) {
        switch (c.localName) {
          case 't': push(c.textContent, fmt); break;
          case 'tab': push(' ', fmt); break;
          case 'noBreakHyphen': push('\u2011', fmt); break;
          case 'softHyphen': push('\u00ad', fmt); break;
          case 'br': case 'cr': if (val(c, 'type') === 'page') parts.push({ raw: '<!--page-->' }); else if (val(c, 'type') !== 'column') parts.push({ raw: '<br/>' }); break;
          case 'sym': { const ch = parseInt(val(c, 'char'), 16); if (ch && ch < 0xf000) push(String.fromCharCode(ch), fmt); break; }
          case 'footnoteReference': case 'endnoteReference': { const id = `${c.localName[0]}${val(c, 'id')}`; noteRefs.push(id); parts.push({ raw: `<a data-note="${id}"></a>` }); break; }
          case 'drawing': case 'pict': case 'object': picture(c, rels, parts); break;
          case 'AlternateContent': { const ch = kid(c, 'Choice') || kid(c, 'Fallback'); if (ch) for (const d of ch.children) if (/drawing|pict/.test(d.localName)) picture(d, rels, parts); break; }
          case 'fldChar': { const ty = val(c, 'fldCharType'); if (ty === 'begin') field = { instr: '', show: false }; else if (ty === 'separate' && field) { field.show = true; const m = field.instr.match(/HYPERLINK\s+"([^"]+)"/i); if (m) href = m[1]; } else if (ty === 'end') { field = null; href = ''; } break; }
          case 'instrText': if (field) field.instr += c.textContent; break;
          default:
        }
      }
    };
    const walk = node => {
      for (const c of node.children) {
        if (c.localName === 'r') run(c);
        else if (c.localName === 'hyperlink') {
          const id = c.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
          const r = rels.get(id), old = href;
          if (r?.external && /^(https?:|mailto:)/i.test(r.target)) href = r.target;
          walk(c); href = old;
        } else if (/^(ins|smartTag|sdt|sdtContent|fldSimple|bdo|dir)$/.test(c.localName)) walk(c);
      }
    };
    walk(p);
    return parts.map(x => {
      if (x.raw) return x.raw;
      const [f, link] = [x.fmt.split('|')[0], x.fmt.includes('|') ? x.fmt.slice(x.fmt.indexOf('|') + 1) : ''];
      let s = esc(x.text);
      if (!x.text.trim()) return s;
      if (f.includes('c')) s = `<span class="ef-smallcaps">${s}</span>`;
      if (f.includes('^')) s = `<sup>${s}</sup>`;
      if (f.includes('_')) s = `<sub>${s}</sub>`;
      if (f.includes('s')) s = `<s>${s}</s>`;
      if (f.includes('u')) s = `<u>${s}</u>`;
      if (f.includes('i')) s = `<em>${s}</em>`;
      if (f.includes('b')) s = `<strong>${s}</strong>`;
      if (link) s = `<a href="${esc(link)}">${s}</a>`;
      return s;
    }).join('');
  };
  const picture = (node, rels, parts) => {
    for (const b of node.getElementsByTagName('*')) {
      const id = b.localName === 'blip' ? b.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed') : b.localName === 'imagedata' ? b.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') : '';
      if (!id) continue;
      const name = addImage(rels, id);
      const alt = [...node.getElementsByTagName('*')].find(x => x.localName === 'docPr')?.getAttribute('descr') || '';
      if (name) parts.push({ raw: `<img src="${esc(name)}" alt="${esc(alt)}"/>` });
    }
  };

  // Paragraphs, lists and tables
  const blocks = (root, rels, noteMode = false) => {
    const out = [];
    let list = []; // open lists: [{ tag }]
    const closeTo = depth => { while (list.length > depth) { out.push(`</li></${list.pop().tag}>`); } };
    for (const n of root.children) {
      if (n.localName === 'sdt') {
        closeTo(0);
        const gallery = [...n.getElementsByTagNameNS(W, 'docPartGallery')].some(x => /table of contents/i.test(val(x)));
        if (!gallery) out.push(blocks(kid(n, 'sdtContent') || n, rels, noteMode));
        continue;
      }
      if (n.localName === 'tbl') {
        closeTo(0);
        const rows = kids(n, 'tr').map((tr, ri) => {
          const head = ri === 0 && !!kid(kid(tr, 'trPr'), 'tblHeader');
          return `<tr>${kids(tr, 'tc').map(tc => { const pr = kid(tc, 'tcPr'), span = +val(kid(pr, 'gridSpan')) || 1, vm = kid(pr, 'vMerge'); if (vm && val(vm) !== 'restart') return `<td></td>`; const tag = head ? 'th' : 'td'; const inner = blocks(tc, rels, noteMode); return `<${tag}${span > 1 ? ` colspan="${span}"` : ''}>${/^<p>[\s\S]*<\/p>$/.test(inner) && !inner.slice(3).includes('<p') ? inner.slice(3, -4) : inner}</${tag}>`; }).join('')}</tr>`;
        });
        out.push(`<table class="ef-table"><tbody>${rows.join('')}</tbody></table>`);
        continue;
      }
      if (n.localName !== 'p') continue;
      const pPr = kid(n, 'pPr'), sid = val(kid(pPr, 'pStyle')), ch = chain(sid);
      const names = ch.map(s => s.name);
      if (names.some(x => /^toc \d|^table of contents/.test(x))) continue;
      let level = kid(pPr, 'outlineLvl') ? +val(kid(pPr, 'outlineLvl')) : null;
      if (level == null) for (const s of ch) { const m = s.name.match(/^heading (\d)/); if (m) { level = +m[1] - 1; break; } if (s.outline != null) { level = s.outline; break; } }
      const styleRuns = { b: level != null && level < 9, i: names.some(x => /quote/.test(x)) };
      let html = inline(n, rels, styleRuns);
      const breakBefore = onOff(kid(pPr, 'pageBreakBefore')) && kid(pPr, 'pageBreakBefore');
      if (html.includes('<!--page-->') || breakBefore) { closeTo(0); if (!noteMode) out.push('<!--page-->'); html = html.replaceAll('<!--page-->', ''); }
      const plain = html.replace(/<(?!img|a data-note)[^>]+>/g, '').replace(/\u00a0/g, ' ').trim();
      if (!plain) { closeTo(0); continue; }
      if (names[0] === 'title' && !noteMode) { closeTo(0); meta.docTitle ||= textOf(plain); out.push(`<p data-title="1">${html}</p>`); continue; }
      if (names[0] === 'subtitle' && !noteMode) { closeTo(0); meta.subtitle ||= textOf(plain); out.push(`<p data-title="1">${html}</p>`); continue; }
      if (level != null && level < 6) { closeTo(0); out.push(`<h${level + 1}>${html}</h${level + 1}>`); continue; }
      if (/^([*•#~_\-–—]\s*){3,}$|^[⁂❦]$/.test(plain)) { closeTo(0); out.push('<hr/>'); continue; }
      const numPr = kid(pPr, 'numPr') || ch.find(s => s.num)?.num;
      const numId = val(kid(numPr, 'numId')), ilvl = +val(kid(numPr, 'ilvl')) || 0;
      if (numPr && numId && numId !== '0' && nums.get(numId)) {
        const tag = /bullet|none/.test(nums.get(numId).get(String(ilvl))?.fmt || 'bullet') ? 'ul' : 'ol';
        const depth = Math.min(ilvl, list.length) + 1;
        closeTo(depth);
        if (list.length === depth && list[depth - 1].num !== numId) closeTo(depth - 1);
        if (list.length < depth) { out.push(`<${tag}><li>`); list.push({ tag, num: numId }); } else out.push('</li><li>');
        out.push(html);
        continue;
      }
      closeTo(0);
      const jc = val(kid(pPr, 'jc')) || ch.find(s => s.jc)?.jc || '';
      const cls = jc === 'center' ? ' class="ef-center"' : /right|end/.test(jc) ? ' class="ef-right"' : '';
      if (names.some(x => /quote/.test(x))) out.push(`<blockquote><p>${html}</p></blockquote>`);
      else out.push(`<p${cls}>${html}</p>`);
    }
    closeTo(0);
    return out.join('').replaceAll('</blockquote><blockquote>', '');
  };

  const doc = xml('word/document.xml');
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  const html = blocks(body, relsOf('word/_rels/document.xml.rels'));
  for (const [file, tag, k] of [['footnotes', 'footnote', 'f'], ['endnotes', 'endnote', 'e']]) {
    const d = xml(`word/${file}.xml`);
    if (!d) continue;
    const rels = relsOf(`word/_rels/${file}.xml.rels`);
    for (const x of d.getElementsByTagNameNS(W, tag)) { const id = `${k}${val(x, 'id')}`; if (noteRefs.includes(id)) notes.set(id, blocks(x, rels, true)); }
  }
  return { meta: { ...meta, title: meta.docTitle || meta.title || '' }, html, images, notes };
}

// ─── Markdown, HTML, plain text ──────────────────────────────────────────────

function pullDataImages(body, images) {
  let n = 0;
  for (const img of [...body.querySelectorAll('img')]) {
    const src = img.getAttribute('src') || '';
    const m = src.match(/^data:(image\/[\w+.-]+);base64,([\s\S]+)$/i);
    const ext = m && Object.keys(MIME).find(k => MIME[k] === m[1].toLowerCase());
    if (!m || !ext) { img.replaceWith(...(img.getAttribute('alt') ? [body.ownerDocument.createTextNode(`[${img.getAttribute('alt')}]`)] : [])); continue; }
    const name = `picture-${++n}.${ext}`;
    images.set(name, { mime: m[1].toLowerCase(), data: Uint8Array.from(atob(m[2].replace(/\s/g, '')), c => c.charCodeAt(0)) });
    img.setAttribute('src', name);
  }
}

export function readHtml(text) {
  const src = new DOMParser().parseFromString(text, 'text/html');
  const meta = { title: src.title.trim(), author: src.querySelector('meta[name=author i]')?.content || '', language: src.documentElement.lang || '', description: src.querySelector('meta[name=description i]')?.content || '' };
  const images = new Map();
  const body = sanitize(text);
  pullDataImages(body, images);
  return { meta, html: serializeChildren(body), images, notes: new Map() };
}

export async function readMarkdown(text) {
  const meta = {};
  const fm = text.match(/^\ufeff?---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (fm) {
    text = text.slice(fm[0].length);
    for (const l of fm[1].split(/\r?\n/)) { const m = l.match(/^(title|subtitle|author|lang|language|description|publisher)\s*:\s*(.+)$/i); if (m) meta[m[1].toLowerCase().replace(/^lang$/, 'language')] = m[2].trim().replace(/^(["'])(.*)\1$/, '$2'); }
  }
  // Footnotes: [^1] in the text and [^1]: note text
  const notes = new Map(), defs = new Map();
  text = text.replace(/^\[\^([^\]\s]+)\]:[ \t]*(.*(?:\r?\n(?:[ \t]+.+))*)/gm, (m, id, body) => { defs.set(id, body.replace(/\r?\n[ \t]+/g, ' ')); return ''; });
  const parser = await marked();
  const NOTE = '\ue000';
  text = text.replace(/\[\^([^\]\s]+)\]/g, (m, id) => (defs.has(id) ? `${NOTE}${id}${NOTE}` : m));
  const body = sanitize(parser.parse(text, { gfm: true }));
  for (const [id, d] of defs) notes.set(id, serializeChildren(sanitize(parser.parse(d))));
  const images = new Map();
  pullDataImages(body, images);
  const html = serializeChildren(body).replace(new RegExp(`${NOTE}([^${NOTE}]+)${NOTE}`, 'g'), '<a data-note="$1"></a>');
  return { meta, html, images, notes };
}

const CHAPTER_LINE = /^(?:(?:chapter|kapitel|chapitre|cap[ií]tulo|kapitola|rozdział|part|teil|partie|parte|část|część|book|buch)\s+[\divxlcdm\p{L}-]+(?:\s*[.:–—-].*)?|prologue?|prolog|epilogue?|epilog|pr[oó]logo|ep[ií]logo|vorwort|nachwort|foreword|preface|afterword|introduction|einleitung)\.?$/iu;
export function readText(text) {
  const src = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  // Hard-wrapped text has blank lines between paragraphs; otherwise every line is a paragraph
  const blocks = /\n[ \t]*\n/.test(src) ? src.split(/\n[ \t]*\n+/) : src.split('\n');
  const html = blocks.map(b => b.trim()).filter(Boolean).map(b => {
    const one = b.replace(/\s*\n\s*/g, ' ');
    if (one.length < 90 && CHAPTER_LINE.test(one)) return `<h1>${esc(one)}</h1>`;
    const lines = b.split('\n');
    if (lines.length > 1 && lines[0].length < 90 && CHAPTER_LINE.test(lines[0].trim())) return `<h1>${esc(lines[0].trim())}</h1><p>${esc(lines.slice(1).join(' ').trim())}</p>`;
    if (/^([*•#~_\-–—]\s*){3,}$/.test(one)) return '<hr/>';
    return `<p>${esc(one)}</p>`;
  }).join('\n');
  return { meta: {}, html, images: new Map(), notes: new Map() };
}

// ─── Splitting ───────────────────────────────────────────────────────────────

/** mode: h1 | h2 | page | none | auto. Returns [{ title, html }] and the mode that was used. */
export function splitManuscript({ html, notes }, mode = 'auto', untitled = 'Chapter') {
  const src = html.replaceAll('<!--page-->', '<hr data-page="1"/>');
  const body = parseBody(src) || sanitize(src);
  const has = sel => body.querySelectorAll(`:scope > ${sel}`).length;
  if (mode === 'auto') mode = has('h1') ? 'h1' : has('h2') ? 'h2' : has('hr[data-page]') ? 'page' : 'none';
  for (const n of [...body.querySelectorAll(':scope > [data-title]')]) n.remove(); // the title page is made from the book details
  const isCut = n => (mode === 'h1' && n.localName === 'h1') || (mode === 'h2' && (n.localName === 'h1' || n.localName === 'h2')) || (mode === 'page' && n.hasAttribute('data-page'));
  const parts = [[]];
  for (const n of [...body.childNodes]) {
    if (n.nodeType === 1 && isCut(n) && parts.at(-1).some(x => x.nodeType === 1 || x.data?.trim())) {
      // A part heading directly followed by a chapter heading stays its own page
      parts.push([]);
    }
    if (n.nodeType === 1 && n.hasAttribute('data-page')) continue;
    parts.at(-1).push(n);
  }
  const d = body.ownerDocument;
  const out = [];
  for (const nodes of parts) {
    const box = make(d, 'body');
    box.append(...nodes);
    if (!headingText(box) && !box.querySelector('img')) continue;
    const h = box.querySelector('h1,h2,h3');
    if (h && mode === 'h2' && h.localName === 'h2' && box.firstElementChild === h) { const n = make(d, 'h1'); n.append(...h.childNodes); h.replaceWith(n); }
    attachNotes(box, notes);
    const head = box.querySelector('h1,h2,h3');
    const title = head && box.firstElementChild === head ? headingText(head) : '';
    modernise(box);
    out.push({ title: title || `${untitled} ${out.length + 1}`, html: normalize(serializeChildren(box)) ?? '' });
  }
  return { chapters: out, mode };
}

/** Replace note markers by real EPUB footnotes: a linked number and the note at the end of the chapter. */
function attachNotes(box, notes) {
  const d = box.ownerDocument;
  let n = 0;
  const list = [];
  for (const m of [...box.querySelectorAll('[data-note]')]) {
    const text = notes?.get(m.getAttribute('data-note'));
    if (text == null) { m.remove(); continue; }
    n++;
    m.replaceWith(make(d, 'a', { 'epub:type': 'noteref', role: 'doc-noteref', class: 'ef-noteref', href: `#fn${n}`, id: `fnref${n}` }, String(n)));
    list.push(noteAside(d, n, text));
  }
  box.append(...list);
}

export function noteAside(d, n, html = '') {
  const src = html ? parseBody(html) : null;
  const first = make(d, 'p', {}, make(d, 'a', { href: `#fnref${n}`, role: 'doc-backlink' }, `${n}.`), ' ');
  const aside = make(d, 'aside', { 'epub:type': 'footnote', role: 'doc-footnote', class: 'ef-note', id: `fn${n}` }, first);
  if (src) {
    const ps = [...src.childNodes].map(c => d.importNode(c, true));
    if (ps[0]?.localName === 'p') { first.append(...ps[0].childNodes); ps.shift(); }
    aside.append(...ps);
  }
  return aside;
}

/** Copy manuscript pictures into the book and point the chapters at them. */
export function placeImages(doc, chapters, images) {
  const map = new Map();
  for (const [name, im] of images) if (chapters.some(c => c.html.includes(`src="${esc(name)}"`))) map.set(name, doc.addResource('images', name, im.data, im.mime).path);
  return map;
}
