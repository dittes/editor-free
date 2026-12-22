// importers.js
// Web pages, Markdown and plain text → blocks of the document (see model.js).
// The destination decides about fonts and sizes; structure, emphasis, colours, links, lists,
// tables and pictures come along.

import { marked } from './lib.js';
import { esc, key } from './ox.js';
import { addList } from './lists.js';
import { WordDoc } from './doc.js';
import { MIME } from './docx-read.js';

const BLOCK = /^(address|article|aside|blockquote|body|center|dd|details|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|ul)$/;
const SKIP = /^(script|style|head|title|meta|link|template|noscript|object|embed|iframe|video|audio|canvas|svg|button|select|input|textarea|o:p)$/;

/** #rrggbb from a CSS colour, or ''. */
function hex(c) {
  c = (c || '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  if (/^#[0-9a-f]{3}$/.test(c)) return `#${[...c.slice(1)].map(x => x + x).join('')}`;
  const m = c.match(/^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?/);
  if (m) return m[4] === '0' ? '' : `#${m.slice(1, 4).map(x => Math.min(255, +x).toString(16).padStart(2, '0')).join('')}`;
  return { red: '#ff0000', blue: '#0000ff', green: '#008000', gray: '#808080', grey: '#808080', orange: '#ffa500', purple: '#800080', navy: '#000080', teal: '#008080', maroon: '#800000', yellow: '#ffff00' }[c] || '';
}

export class HtmlReader {
  constructor(doc, { images = new Map(), width = 451 } = {}) { this.doc = doc; this.images = images; this.width = width; this.out = []; this.skipped = 0; }
  style(id) { return this.doc.useStyle(id); }

  async read(html) {
    const d = new DOMParser().parseFromString(html.replace(/<!\[if !supportLists\]>|<!\[endif\]>/g, ''), 'text/html');
    this.rules = null;
    await this.loadImages(d);
    this.sink = this.out; this.cur = null;
    this.walk(d.body, {}, { style: this.doc.styles.normal });
    this.end();
    return this.out;
  }
  async loadImages(d) {
    this.pics = new Map();
    for (const im of d.querySelectorAll('img[src]')) {
      const src = im.getAttribute('src'); let bytes = null, mime = '';
      const file = this.images.get(decodeURIComponent(src).split(/[/\\]/).pop().toLowerCase());
      if (file) { bytes = new Uint8Array(await file.arrayBuffer()); mime = file.type || MIME[file.name.split('.').pop().toLowerCase()]; } else {
        const m = src.match(/^data:(image\/(?:png|jpeg|gif|webp|bmp|svg\+xml))(;base64)?,(.*)$/s);
        if (m) { mime = m[1]; try { bytes = m[2] ? Uint8Array.from(atob(m[3].replace(/\s/g, '')), c => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[3])); } catch { bytes = null; } }
      }
      if (!bytes) { this.skipped++; continue; }
      const p = await preparePicture(bytes, mime).catch(() => null);
      if (p) this.pics.set(im, { m: this.doc.addMedia(p.data, p.mime), w: p.w, h: p.h }); else this.skipped++;
    }
  }

  // Paragraph being written
  begin(b) { this.end(); this.cur = { b, html: '', ws: true }; }
  end() {
    const c = this.cur; this.cur = null;
    if (!c || !c.html && !c.b.keep) return;
    const pp = {}; for (const k of ['al', 'num', 'il', 'pb', 'bd']) if (c.b[k] !== undefined) pp[k] = c.b[k];
    this.sink.push(`<p data-s="${esc(c.b.style)}"${key(pp) ? ` data-p="${esc(key(pp))}"` : ''}>${c.html.replace(/ <\/span>$/, '</span>').replace(/<span data-r="[^"]*"><\/span>/g, '')}</p>`);
  }
  text(s, rp, b) {
    if (!b.pre) { s = s.replace(/[ \t\n\r\f]+/g, ' '); if (!this.cur || this.cur.ws) s = s.replace(/^ /, ''); }
    if (!s) return;
    if (!this.cur) this.begin(b);
    const span = x => (x ? `<span data-r="${esc(key(rp))}">${esc(x)}</span>` : '');
    if (b.pre) s.split('\n').forEach((l, i, a) => { l.split('\t').forEach((x, k) => { this.cur.html += (k ? '<span data-a="tab"></span>' : '') + span(x); }); if (i < a.length - 1) { this.cur.b = { ...this.cur.b, keep: 1 }; this.begin({ ...b, keep: 1 }); } });
    else this.cur.html += span(s);
    this.cur.ws = / $/.test(s);
  }

  walk(n, rp, b) {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 3) { this.text(c.data, rp, b); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.localName, st = c.style || {};
      if (SKIP.test(tag) || st.display === 'none' || /mso-list:\s*Ignore/i.test(c.getAttribute('style') || '')) continue;
      if (tag === 'br') { if (this.cur && !b.pre) { this.cur.html += '<br>'; this.cur.ws = true; } else this.text('\n', rp, { ...b, pre: 1 }); continue; }
      if (tag === 'img') { this.image(c, rp, b); continue; }
      if (BLOCK.test(tag)) { this.block(c, tag, st, rp, b); continue; }
      const r = this.look(c, tag, st, rp);
      this.walk(c, r, b);
    }
  }
  look(c, tag, st, rp) {
    const r = { ...rp };
    if (/^(b|strong)$/.test(tag)) r.b = 1; if (/^(i|em|cite|dfn|var)$/.test(tag)) r.i = 1;
    if (/^(u|ins)$/.test(tag)) r.u = 'single'; if (/^(s|del|strike)$/.test(tag)) r.strike = 1;
    if (tag === 'sup') r.va = 'super'; if (tag === 'sub') r.va = 'sub'; if (tag === 'mark') r.hl = 'yellow';
    if (/^(code|kbd|samp|tt)$/.test(tag)) r.font = 'Courier New';
    const w = st.fontWeight; if (w) { if (/^(bold|bolder|[6-9]00)$/.test(w)) r.b = 1; else if (/^(normal|[1-5]00)$/.test(w)) delete r.b; }
    if (st.fontStyle === 'italic') r.i = 1; else if (st.fontStyle === 'normal') delete r.i;
    const td = `${st.textDecoration || ''} ${st.textDecorationLine || ''}`; if (/underline/.test(td)) r.u = 'single'; if (/line-through/.test(td)) r.strike = 1;
    if (st.verticalAlign === 'super') r.va = 'super'; if (st.verticalAlign === 'sub') r.va = 'sub';
    const col = hex(st.color); if (col && !/^#(0|1|2|3)[0-9a-f](0|1|2|3)[0-9a-f](0|1|2|3)[0-9a-f]$/.test(col)) r.color = col;
    const bg = hex(st.backgroundColor || (/^#|^rgb/.test(st.background || '') ? st.background : '')); if (bg && !/^#f[0-9a-f]f[0-9a-f]f[0-9a-f]$/.test(bg)) r.shd = bg;
    const href = tag === 'a' && c.getAttribute('href');
    if (href && /^(https?:|mailto:|tel:|ftp:)/i.test(href)) { r.l = href; r.cs = this.style('Hyperlink'); delete r.color; delete r.u; }
    return r;
  }
  block(c, tag, st, rp, b) {
    this.end();
    const nb = { ...b }; delete nb.keep;
    const al = c.getAttribute('align') || st.textAlign; if (/^(left|center|right|justify)$/.test(al || '')) { if (al !== 'left') nb.al = al; else delete nb.al; }
    if (tag === 'center') nb.al = 'center';
    if (/page-break-before:\s*always|break-before:\s*page/.test(c.getAttribute('style') || '')) nb.pb = 1;
    const r = /^h[1-6]$/.test(tag) ? this.look(c, 'span', {}, {}) : this.look(c, 'span', { fontWeight: st.fontWeight, fontStyle: st.fontStyle, color: st.color }, rp);
    const mso = (c.getAttribute('style') || '').match(/mso-list:\s*l(\d+)\s+level(\d+)/i);
    if (/^h[1-6]$/.test(tag)) { nb.style = this.style(`Heading${Math.min(+tag[1], 4)}`); delete nb.num; } else if (mso) {
      const mark = c.querySelector('[style*="Ignore"]')?.textContent.trim() || '', kind = /[\da-z]/i.test(mark) && !/^o$/.test(mark) ? 'decimal' : 'bullet';
      nb.num = { id: this.listId(`mso${mso[1]}${kind}`, kind), lv: Math.min(8, +mso[2] - 1) }; nb.style = this.style('ListParagraph');
    }
    switch (tag) {
      case 'ul': case 'ol': { const lv = b.num ? Math.min(8, b.num.lv + 1) : 0; const kind = tag === 'ul' ? 'bullet' : 'decimal'; const id = b.num && b.kind === kind ? b.num.id : this.listId(null, kind); for (const li of c.children) { if (li.localName === 'li') { const task = li.querySelector(':scope > input[type=checkbox], :scope > p > input[type=checkbox]'); this.end(); this.item(li, r, { ...nb, num: { id, lv }, kind, style: this.style('ListParagraph') }, task); } else if (/^(ul|ol)$/.test(li.localName)) this.block(li, li.localName, li.style, r, { ...nb, num: { id, lv }, kind }); } break; }
      case 'table': this.table(c, r, nb); break;
      case 'hr': this.sink.push(`<p data-s="${esc(this.doc.styles.normal)}" data-p="${esc(key({ bd: { b: { s: 'solid', w: 0.75, c: '#9ca3af', p: 1 } } }))}"></p>`); break;
      case 'pre': this.begin({ ...nb, style: this.style('Code') }); this.walk(strip(c), {}, { ...nb, style: this.style('Code'), pre: 1 }); break;
      case 'blockquote': this.walk(c, r, { ...nb, style: this.style('Quote') }); break;
      case 'figcaption': this.walk(c, r, { ...nb, style: this.style('Caption') }); break;
      case 'dt': this.walk(c, { ...r, b: 1 }, nb); break;
      case 'dd': this.walk(c, r, { ...nb, il: (nb.il || 0) + 36 }); break;
      case 'p': if (!c.textContent.trim() && !c.querySelector('img')) { if (c.querySelector('br') || /\u00a0/.test(c.textContent)) this.sink.push(`<p data-s="${esc(nb.style)}"></p>`); break; } this.walk(c, r, nb); break;
      default: this.walk(c, r, nb);
    }
    this.end();
  }
  item(li, rp, b, task) {
    if (task) this.text(task.checked ? '☑ ' : '☐ ', rp, b);
    let first = true;
    for (const c of [...li.childNodes]) {
      const nested = c.nodeType === 1 && /^(ul|ol)$/.test(c.localName), later = !first && c.nodeType === 1 && c.localName === 'p';
      const box = document.createDocumentFragment(); void box;
      const holder = li.cloneNode(false); holder.append(c);
      this.walk(holder, rp, later ? { ...b, num: undefined, il: 36 * (b.num.lv + 1) } : b);
      if (nested || c.nodeType === 1 && BLOCK.test(c.localName)) this.end();
      if (c.nodeType === 1 && c.localName === 'p') first = false;
    }
    this.end();
  }
  listId(name, kind) {
    this.ids ||= new Map();
    if (name && this.ids.has(name)) return this.ids.get(name);
    const [lists, id] = addList(this.doc.lists, kind);
    this.doc.lists = lists; if (name) this.ids.set(name, id);
    return id;
  }
  image(c, rp, b) {
    const p = this.pics.get(c);
    if (!p) return;
    let w = parseFloat(c.style.width || c.getAttribute('width')) * 0.75 || p.w * 0.75, h = parseFloat(c.style.height || c.getAttribute('height')) * 0.75 || 0;
    if (/%/.test(c.style.width || c.getAttribute('width') || '')) { w = p.w * 0.75; h = 0; }
    if (!h) h = w * p.h / p.w;
    const f = Math.min(1, this.width / w, 640 / h);
    if (!this.cur) this.begin(b);
    this.cur.html += `<img data-i="${esc(key({ m: p.m, w: Math.round(w * f * 10) / 10, h: Math.round(h * f * 10) / 10, alt: c.getAttribute('alt') || undefined }))}">`;
    this.cur.ws = false;
  }
  table(t, rp, b) {
    const rows = [...t.rows];
    if (!rows.length) return;
    const n = Math.max(...rows.map(r => [...r.cells].reduce((s, c) => s + c.colSpan, 0))), sink = this.sink, body = [];
    const head = rows[0] && [...rows[0].cells].every(c => c.localName === 'th');
    const taken = [];
    rows.forEach((tr, r) => {
      let s = '', at = 0;
      const free = () => { while (taken[r]?.[at]) at++; };
      for (const td of tr.cells) {
        free();
        const list = []; this.sink = list; this.cur = null;
        const inner = { style: this.doc.styles.normal }; const al = td.getAttribute('align') || td.style.textAlign; if (/center|right/.test(al || '')) inner.al = al;
        this.walk(td, td.localName === 'th' ? { ...rp, b: 1 } : rp, inner); this.end();
        const bg = hex(td.style.backgroundColor || td.getAttribute('bgcolor')), d = {}; if (bg && bg !== '#ffffff') d.shd = bg; else if (td.localName === 'th') d.shd = '#eef2f7';
        const cs = Math.min(td.colSpan, n - at), rs = Math.min(td.rowSpan || 1, rows.length - r);
        for (let i = r; i < r + rs; i++) for (let k = at; k < at + cs; k++) (taken[i] ||= [])[k] = 1;
        s += `<td${key(d) ? ` data-c="${esc(key(d))}"` : ''}${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}>${list.join('') || '<p></p>'}</td>`;
        at += cs;
      }
      free();
      while (at < n) { s += '<td><p></p></td>'; at++; free(); }
      body.push(`<tr${head && r === 0 ? ` data-w="${esc(key({ head: 1 }))}"` : ''}>${s}</tr>`);
    });
    this.sink = sink; this.cur = null; void b;
    const w = Math.round(this.width / n * 10) / 10;
    this.sink.push(`<table data-t="${esc(key({ sty: this.style('TableGrid'), look: 0 }))}"><colgroup>${`<col data-w="${w}">`.repeat(n)}</colgroup><tbody>${body.join('')}</tbody></table>`);
  }
}
const strip = pre => { const t = pre.cloneNode(true); const last = t.lastChild; const x = last?.nodeType === 3 ? last : last?.lastChild; if (x?.nodeType === 3) x.data = x.data.replace(/\n$/, ''); return t; };

/** Picture data Word can read, with its size in pixels. */
export async function preparePicture(data, mime) {
  const blob = new Blob([data], { type: mime });
  if (mime === 'image/svg+xml' || !/^image\/(png|jpeg|gif)$/.test(mime)) {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image(); img.src = url; await img.decode();
      let w = img.naturalWidth || 600, h = img.naturalHeight || 400; const f = mime === 'image/svg+xml' ? Math.max(1, 1600 / w) : 1;
      const c = document.createElement('canvas'); c.width = Math.round(w * f); c.height = Math.round(h * f); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const out = await new Promise(r => c.toBlob(r, 'image/png'));
      return { data: new Uint8Array(await out.arrayBuffer()), mime: 'image/png', w, h };
    } finally { URL.revokeObjectURL(url); }
  }
  const b = await createImageBitmap(blob); const o = { data, mime, w: b.width, h: b.height }; b.close(); return o;
}

const body = (doc, blocks) => { doc.body = [{ sec: doc.sections[0].id, blocks: blocks.length ? blocks : ['<p></p>'] }]; doc.derive(); doc.saved = doc.snapshot(); return doc; };
const fresh = name => new WordDoc(name.replace(/\.[^.]+$/, '') + '.docx');
const widthOf = doc => { const s = doc.sections[0]; return s.w - s.ml - s.mr; };

export async function fromMarkdown(name, text, images) {
  const md = await marked(), doc = fresh(name);
  let title = '';
  text = text.replace(/^\ufeff?---\r?\n([\s\S]*?)\r?\n---\r?\n/, (_, y) => { title = y.match(/^title:\s*["']?(.+?)["']?\s*$/m)?.[1] || ''; doc.meta = { ...doc.meta, title, author: y.match(/^author:\s*["']?(.+?)["']?\s*$/m)?.[1] || '' }; return ''; });
  const r = new HtmlReader(doc, { images, width: widthOf(doc) }), blocks = await r.read(md.parse(text, { gfm: true }));
  if (title) blocks.unshift(`<p data-s="Title"><span data-r="">${esc(title)}</span></p>`);
  return Object.assign(body(doc, blocks), { skippedPictures: r.skipped });
}
export async function fromHtmlFile(name, html, images) {
  const doc = fresh(name), r = new HtmlReader(doc, { images, width: widthOf(doc) });
  const blocks = await r.read(html), title = new DOMParser().parseFromString(html, 'text/html').title;
  doc.meta = { ...doc.meta, title };
  return Object.assign(body(doc, blocks), { skippedPictures: r.skipped });
}
export function fromText(name, text) {
  const doc = fresh(name);
  return body(doc, text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(l => `<p data-s="Normal" data-p="${esc(key({ sa: 0 }))}">${l.split('\t').map(x => (x ? `<span data-r="">${esc(x)}</span>` : '')).join('<span data-a="tab"></span>')}</p>`));
}
/** Text of a file in UTF-8, UTF-16 or, failing that, Windows-1252. */
export function decodeText(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}
