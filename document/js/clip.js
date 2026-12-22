// clip.js
// Copying and pasting: inside the editor nothing gets lost; other programs get clean HTML and text.

import { HtmlReader, preparePicture } from './importers.js';
import { blocksToHtml, blocksToText } from './exporters.js';
import { parse, key } from './ox.js';

const TYPE = 'application/x-documentstudio';
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };

export function copyData(ed, blocks, dt) {
  const { doc } = ed, html = blocks.join(''), media = {}, lists = {};
  for (const m of html.matchAll(/data-i="([^"]*)"/g)) { const d = parse(m[1].replace(/&quot;/g, '"')), x = doc.media.get(d.m); if (x && x.data.length < 4e6) media[d.m] = { mime: x.mime, data: b64(x.data) }; }
  for (const m of html.matchAll(/&quot;num&quot;:\{&quot;id&quot;:&quot;(\d+)&quot;/g)) { const n = doc.lists.nums[m[1]]; if (n) lists[m[1]] = { abs: { ...doc.lists.abs[n.abs], xml: undefined }, ov: n.ov }; }
  const styles = {}; for (const m of html.matchAll(/data-s="([^"]*)"/g)) if (doc.styles.map[m[1]]) styles[m[1]] = doc.styles.map[m[1]].name;
  dt.setData(TYPE, JSON.stringify({ doc: doc.id, blocks, media, lists, styles }));
  dt.setData('text/html', blocksToHtml(doc, blocks, { inline: true }));
  dt.setData('text/plain', blocksToText(doc, blocks));
}

/** Clipboard → blocks, or plain text as a string. */
export async function pasteBlocks(ed, dt) {
  if (!dt) return null;
  const own = dt.getData(TYPE), html = dt.getData('text/html'), text = dt.getData('text/plain'), files = [...dt.files].filter(f => /^image\//.test(f.type));
  const { doc } = ed;
  if (own) { try { return adopt(doc, JSON.parse(own)); } catch (err) { console.warn('paste', err); } }
  if (html && !(files.length && !new DOMParser().parseFromString(html, 'text/html').body.textContent.trim())) {
    if (!/<(p|div|h\d|ul|ol|table|b|i|em|strong|a|img|u|br|span|code|pre|blockquote)\b/i.test(html)) return text;
    const s = ed.info().sec && doc.section(ed.info().sec), r = new HtmlReader(doc, { width: s ? s.w - s.ml - s.mr : 451 });
    const blocks = await r.read(html);
    if (blocks.length) return blocks;
  }
  if (files.length) {
    const out = [];
    for (const f of files) { const p = await preparePicture(new Uint8Array(await f.arrayBuffer()), f.type).catch(() => null); if (p) out.push({ m: doc.addMedia(p.data, p.mime), w: p.w * 0.75, h: p.h * 0.75 }); }
    if (out.length) ed.insertImages(out);
    return null;
  }
  return text || null;
}

/** Bring blocks from another document over: pictures, lists and styles get this document's names. */
function adopt(doc, d) {
  const t = document.createElement('template'); t.innerHTML = d.blocks.join('');
  // Any web page can put data of this type on the clipboard: only the model's own elements and attributes pass
  for (const n of t.content.querySelectorAll('*')) {
    if (!/^(p|span|br|img|table|tbody|tr|td|colgroup|col|div)$/.test(n.localName) || n.namespaceURI !== 'http://www.w3.org/1999/xhtml') { n.remove(); continue; }
    for (const a of [...n.attributes]) if (!/^(data-[a-z]+|colspan|rowspan)$/.test(a.name)) n.removeAttribute(a.name);
  }
  if (d.doc === doc.id) return [...t.content.children].map(n => n.outerHTML);
  const pics = {}, nums = {}, styles = {};
  for (const [id, m] of Object.entries(d.media)) pics[id] = doc.addMedia(Uint8Array.from(atob(m.data), c => c.charCodeAt(0)), m.mime);
  let { lists } = doc;
  for (const [id, l] of Object.entries(d.lists)) {
    const a = String(Math.max(0, ...Object.keys(lists.abs).map(Number)) + 1), n = String(Math.max(0, ...Object.keys(lists.nums).map(Number)) + 1);
    lists = { abs: { ...lists.abs, [a]: l.abs }, nums: { ...lists.nums, [n]: { abs: a, ov: l.ov || {} } } }; nums[id] = n;
  }
  doc.lists = lists;
  for (const [id, name] of Object.entries(d.styles)) styles[id] = Object.values(doc.styles.map).find(s => s.name.toLowerCase() === name.toLowerCase())?.id || doc.styles.normal;
  const set = (n, k, o) => { const s = key(o); if (s) n.dataset[k] = s; else delete n.dataset[k]; };
  for (const n of t.content.querySelectorAll('span[data-a="raw"], span[data-a="z"], span[data-a="fn"], div[data-k], div[data-toc]')) n.remove();
  for (const n of t.content.querySelectorAll('p')) { n.dataset.s = styles[n.dataset.s] || doc.styles.normal; const o = parse(n.dataset.p); delete o.x; if (o.num) { if (nums[o.num.id]) o.num = { ...o.num, id: nums[o.num.id] }; else delete o.num; } set(n, 'p', o); }
  for (const n of t.content.querySelectorAll('img')) { const o = parse(n.dataset.i); delete o.k; if (pics[o.m]) { o.m = pics[o.m]; set(n, 'i', o); } else n.remove(); }
  for (const n of t.content.querySelectorAll('[data-r]')) { const o = parse(n.dataset.r); delete o.x; delete o.cm; if (o.cs) { const cs = doc.useStyle(o.cs); if (doc.styles.map[cs]?.type === 'character') o.cs = cs; else delete o.cs; } n.setAttribute('data-r', key(o)); }
  for (const n of t.content.querySelectorAll('table')) { const o = parse(n.dataset.t); if (o.sty) o.sty = doc.useStyle('TableGrid'); delete o.x; set(n, 't', o); }
  return [...t.content.children].map(n => n.outerHTML);
}
