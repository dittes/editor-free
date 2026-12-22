// exporters.js
// Web page, Markdown and plain text from a document, and the clean HTML other programs get on copy.

import { esc, parse } from './ox.js';
import { cssRun, cssPara, rpOf, ppOf, cssBorder } from './props.js';
import { resolve } from './styles.js';
import { Counter, levelOf } from './lists.js';
import { fromHtml, isRun, isFiller, renderTable, grid } from './model.js';

const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const final = root => { for (const n of root.querySelectorAll('[data-r]')) if (rpOf(n).del || rpOf(n).hid) n.remove(); return root; };
const listOf = (doc, p) => { const own = ppOf(p).num, st = resolve(doc.styles, p.dataset.s).pp.num, num = own ? { id: own.id ?? st?.id, lv: own.lv || 0 } : st && doc.styleLevel(p.dataset.s, st); return num && levelOf(doc.lists, num) ? num : null; };
const styleKind = (doc, p) => (doc.styles.map[p.dataset.s]?.name || '').toLowerCase();
const headOf = (doc, p) => (styleKind(doc, p) === 'title' ? 1 : doc.headings.get(p.dataset.s) || 0);

/** Text of a paragraph; notes and pictures through callbacks. */
function inline(doc, p, make) {
  let out = '';
  for (const n of p.childNodes) {
    if (n.nodeType !== 1 || isFiller(n)) continue;
    const rp = rpOf(n);
    if (isRun(n)) out += make.text(n.textContent, rp); else if (n.localName === 'br') out += make.br(); else if (n.localName === 'img') out += make.img(parse(n.dataset.i));
    else if (n.dataset.a === 'tab') out += make.tab(); else if (n.dataset.a === 'fld') out += make.text(n.textContent, rp); else if (n.dataset.a === 'fn') out += make.note(n.dataset.n); else if (n.dataset.a === 'raw') out += make.text(doc.raw.get(n.dataset.k)?.html || '', {});
  }
  return out;
}

// ─── Plain text ──────────────────────────────────────────────────────────────

export function blocksToText(doc, blocks, { notes = false } = {}) {
  const root = final(fromHtml(blocks.join(''))), count = new Counter(doc.lists), list = [], out = [];
  const make = { text: s => s, br: () => '\n', img: d => (d.alt ? `[${d.alt}]` : ''), tab: () => '\t', note: id => { if (!notes) return ''; list.push(id); return `[${list.length}]`; } };
  const para = p => { const num = listOf(doc, p), m = num && count.next(num); return `${m ? `${'  '.repeat(num.lv)}${m.text} ` : ''}${inline(doc, p, make)}`; };
  const walk = n => { if (n.localName === 'p') out.push(para(n)); else if (n.localName === 'table') for (const r of n.rows) out.push([...r.cells].map(c => [...c.querySelectorAll('p')].map(para).join(' ')).join('\t')); else for (const c of n.children) walk(c); };
  for (const n of root.children) walk(n);
  if (list.length) { out.push(''); list.forEach((id, i) => { const f = fromHtml(doc.notes[id]?.html || ''); out.push(`[${i + 1}] ${[...f.querySelectorAll('p')].map(p => inline(doc, p, make)).join(' ').trim()}`); }); }
  return out.join('\n');
}
export const toText = doc => `${blocksToText(doc, doc.body.flatMap(s => s.blocks), { notes: true })}\n`;

// ─── HTML ────────────────────────────────────────────────────────────────────

const plain = css => css.replace(/--fr:[^;]*;?/g, '').replace(/--z:([\d.]+)pt/g, 'font-size:$1pt').replace(/--vs:[^;]*;top:[^;]*;?/g, '').replace(/,"DS Fallback"/g, '').replace(/;+$/, '');
const paraCss = pp => {
  const s = [];
  if (pp.al && pp.al !== 'left') s.push(`text-align:${pp.al}`);
  if (pp.il) s.push(`margin-left:${pp.il}pt`); if (pp.ir) s.push(`margin-right:${pp.ir}pt`); if (pp.fi) s.push(`text-indent:${pp.fi}pt`);
  if (pp.sb !== undefined) s.push(`margin-top:${pp.sb}pt`); if (pp.sa !== undefined) s.push(`margin-bottom:${pp.sa}pt`);
  if (pp.ls) s.push(`line-height:${Math.round(pp.ls * 1.2 * 100) / 100}`); else if (pp.lx) s.push(`line-height:${pp.lx}pt`);
  if (pp.shd && pp.shd !== 'none') s.push(`background-color:${pp.shd}`);
  if (pp.bd) for (const [k, side] of [['t', 'top'], ['r', 'right'], ['b', 'bottom'], ['l', 'left']]) if (pp.bd[k] && pp.bd[k].s !== 'none') s.push(`border-${side}:${cssBorder(pp.bd[k])}`, `padding-${side}:${pp.bd[k].p || 0}pt`);
  if (pp.pb) s.push('break-before:page');
  return s.join(';');
};

/** Stored blocks → semantic HTML. inline: every look as a style attribute, for other programs. */
export function blocksToHtml(doc, blocks, { inline: inl = false, notes = null } = {}) {
  const root = final(fromHtml(blocks.join('')));
  const cls = id => `s-${id.replace(/[^\w-]/g, '_')}`, st = css => (css ? ` style="${esc(css)}"` : '');
  const make = {
    text(s, rp) {
      if (!s) return '';
      const { b, i, u, strike, va, l, hl, cs, ins, del, cm, lg, x, ...rest } = rp; void [ins, del, cm, x];
      let h = esc(s).replace(/ {2}/g, ' \u00a0'); const css = plain(cssRun({ ...rest, ...(hl ? { hl } : {}), ...(b === 0 ? { b } : {}), ...(i === 0 ? { i } : {}), ...(u === 'none' ? { u } : {}) }));
      const link = /hyperlink/i.test(doc.styles.map[cs]?.name || ''), cc = cs && !link ? (inl ? plain(cssRun(resolve(doc.styles, cs).rp)) : '') : '';
      if (css || cc || lg || cs && !inl && !link) h = `<span${cs && !inl && !link ? ` class="${cls(cs)}"` : ''}${lg ? ` lang="${esc(lg)}"` : ''}${st([cc, css].filter(Boolean).join(';'))}>${h}</span>`;
      if (va === 'super') h = `<sup>${h}</sup>`; if (va === 'sub') h = `<sub>${h}</sub>`;
      if (strike) h = `<s>${h}</s>`; if (u && u !== 'none') h = `<u>${h}</u>`; if (i) h = `<em>${h}</em>`; if (b) h = `<strong>${h}</strong>`;
      return l && /^(https?:|mailto:|tel:|ftp:|#)/i.test(l) ? `<a href="${esc(l)}">${h}</a>` : h;
    },
    br: () => '<br>', tab: () => (inl ? '\t' : '<span class="tab"></span>'),
    img(d) { const m = doc.media.get(d.m); return m ? `<img src="data:${m.mime};base64,${b64(m.crops?.[String(d.cr)] || m.data)}" alt="${esc(d.alt || '')}" width="${Math.round(d.w / 0.75)}" height="${Math.round(d.h / 0.75)}"${d.wr === 'left' || d.wr === 'right' ? st(`float:${d.wr};margin:${d.wr === 'left' ? '0 12px 6px 0' : '0 0 6px 12px'}`) : ''}>` : ''; },
    note(id) { if (!notes) return ''; let k = notes.indexOf(id); if (k < 0) k = notes.push(id) - 1; return `<sup id="ref-${k + 1}"><a href="#note-${k + 1}">${k + 1}</a></sup>`; },
  };
  const marks = p => [...p.querySelectorAll('span[data-a="z"]')].map(n => doc.raw.get(n.dataset.k)).filter(r => r?.kind === 'mark' && r.name).map(r => `<a id="${esc(r.name)}"></a>`).join('');
  const para = (p, tag) => {
    const h = headOf(doc, p), name = tag || (h ? `h${Math.min(h, 6)}` : /^quote|^intense quote/.test(styleKind(doc, p)) ? 'blockquote' : 'p'), own = { ...ppOf(p) };
    if (tag) { delete own.il; delete own.fi; delete own.num; }
    const base = inl ? resolve(doc.styles, p.dataset.s, { defaults: true }) : null, css = base ? [plain(cssRun(base.rp)), paraCss({ ...base.pp, ...own })].join(';') : paraCss(own);
    return `<${name}${inl || p.dataset.s === doc.styles.normal ? '' : ` class="${cls(p.dataset.s)}"`}${st(css)}>${marks(p)}${inline(doc, p, make) || '<br>'}</${name}>`;
  };
  const walk = list => {
    let out = ''; const open = [];
    const closeTo = n => { while (open.length > n) out += `</li></${open.pop().tag}>`; };
    for (const n of list) {
      if (n.localName === 'p') {
        const num = headOf(doc, n) ? null : listOf(doc, n);
        if (!num) { closeTo(0); out += `${para(n)}\n`; continue; }
        const L = levelOf(doc.lists, num), tag = L.f === 'bullet' ? 'ul' : 'ol', type = { lowerLetter: 'a', upperLetter: 'A', lowerRoman: 'i', upperRoman: 'I' }[L.f];
        if (open.length && open[0].id !== num.id && num.lv === 0) closeTo(0);
        closeTo(num.lv + 1);
        if (open.length === num.lv + 1) out += '</li>'; else while (open.length < num.lv + 1) { out += `<${tag}${type ? ` type="${type}"` : ''}>${open.length < num.lv ? '<li>' : ''}`; open.push({ tag, id: num.id }); }
        out += para(n, 'li').replace(/<\/li>$/, '');
        continue;
      }
      closeTo(0);
      if (n.localName === 'table') {
        renderTable(n, doc);
        const { cells } = grid(n), rows = [...n.rows].map(() => []);
        for (const c of cells) { const s = c.td.style, keep = ['border-top', 'border-right', 'border-bottom', 'border-left', 'background-color', 'vertical-align', 'padding', 'font-weight', 'color'].map(k => [k, s.getPropertyValue(k)]).filter(([k, v]) => v && !(k === 'padding') && v !== 'transparent').map(([k, v]) => `${k}:${v}`).join(';'); rows[c.r].push(`<td${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}${st(`${keep};padding:2pt 5.4pt`)}>${walk([...c.td.children])}</td>`); }
        out += `<table${st(`border-collapse:collapse;${n.style.width ? `width:${n.style.width}` : ''}`)}>${rows.map(r => `<tr>${r.join('')}</tr>`).join('')}</table>\n`;
      } else if (n.dataset.toc) out += `<nav>${walk([...n.children])}</nav>`;
    }
    closeTo(0);
    return out;
  };
  const html = walk([...root.children]);
  make.walk = walk;
  if (notes?.length) return `${html}<hr>\n<section class="notes">${notes.map((id, i) => { const f = fromHtml(doc.notes[id]?.html || ''); return `<p id="note-${i + 1}"><a href="#ref-${i + 1}">${i + 1}</a> ${[...f.querySelectorAll('p')].map(p => inline(doc, p, make)).join('<br>')}</p>`; }).join('\n')}</section>`;
  return html;
}

export function toHtmlPage(doc) {
  const notes = [], body = blocksToHtml(doc, doc.body.flatMap(s => s.blocks), { notes }), s = doc.sections[0], d = doc.styles.defaults, css = [];
  css.push(`body{max-width:${Math.round(s.w - s.ml - s.mr)}pt;margin:40px auto;padding:0 20px;${plain(cssRun({ font: 'Times New Roman', size: 10, ...d.rp }))};line-height:1.35}`, 'img{max-width:100%;height:auto}p{margin:0 0 8pt}.tab{display:inline-block;width:2em}td p:last-child{margin-bottom:0}.notes{font-size:.85em}nav p{margin:2pt 0}');
  for (const st of Object.values(doc.styles.map)) if (new RegExp(`class="s-${st.id.replace(/[^\w-]/g, '_')}"`).test(body)) { const r = resolve(doc.styles, st.id); css.push(`.s-${st.id.replace(/[^\w-]/g, '_')}{${[plain(cssRun(r.rp)), paraCss({ ...r.pp, pb: undefined })].filter(Boolean).join(';')}}`); }
  const n = doc.styles.map[doc.styles.normal]; if (n) css.push(`p{${[plain(cssRun(n.rp)), paraCss({ ...d.pp, ...n.pp })].filter(Boolean).join(';')}}`);
  return `<!DOCTYPE html>\n<html lang="${esc(doc.meta.language || document.documentElement.lang || 'en')}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(doc.meta.title || doc.name.replace(/\.\w+$/, ''))}</title>\n<style>\n${css.join('\n')}\n</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
}

// ─── Markdown ────────────────────────────────────────────────────────────────

/** Returns { text, images: [{ name, data }] }. */
export function toMarkdown(doc) {
  const root = final(fromHtml(doc.body.flatMap(s => s.blocks).join(''))), images = [], names = new Map(), notes = [], out = [];
  const safe = s => s.replace(/([\\`*_[\]<>])/g, '\\$1').replace(/\u00a0/g, ' ');
  const wrap = (s, m) => { const a = s.match(/^\s*/)[0], b = s.slice(a.length).match(/\s*$/)[0], x = s.slice(a.length, s.length - b.length); return x ? `${a}${m}${x}${m}${b}` : s; };
  const make = {
    text(s, rp) { if (!s) return ''; if (/courier|mono|consolas/i.test(rp.font || '')) return wrap(s, '`'); let t = safe(s); if (rp.va === 'super') t = `<sup>${t}</sup>`; if (rp.va === 'sub') t = `<sub>${t}</sub>`; if (rp.strike) t = wrap(t, '~~'); if (rp.i) t = wrap(t, '*'); if (rp.b) t = wrap(t, '**'); return rp.l && !rp.l.startsWith('#') ? `[${t}](${rp.l})` : t; },
    br: () => '  \n', tab: () => ' ',
    img(d) { const m = doc.media.get(d.m); if (!m) return ''; if (!names.has(d.m)) { const name = `images/image${names.size + 1}.${{ 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' }[m.mime] || m.mime.split('/')[1]}`; names.set(d.m, name); images.push({ name, data: m.data }); } return `![${(d.alt || '').replace(/[[\]\n]/g, ' ')}](${names.get(d.m)})`; },
    note(id) { let k = notes.indexOf(id); if (k < 0) k = notes.push(id) - 1; return `[^${k + 1}]`; },
  };
  const count = new Counter(doc.lists);
  let list = null;
  const para = p => {
    let s = inline(doc, p, make).trim(); const h = headOf(doc, p), num = h ? null : listOf(doc, p), k = styleKind(doc, p);
    if (num) { const m = count.next(num), b = levelOf(doc.lists, num).f === 'bullet'; if (list && (list === num.id || num.lv)) out.pop(); out.push(`${'    '.repeat(num.lv)}${b ? '-' : `${parseInt(m.text.match(/\d+/)?.[0] || '1', 10)}.`} ${s}`, ''); if (!num.lv || !list) list = num.id; return; }
    list = null;
    if (!s) { if (ppOf(p).bd?.b) out.push('---', ''); return; }
    if (h) s = `${'#'.repeat(Math.min(h, 6))} ${s.replace(/\*\*/g, '')}`; else if (/quote/.test(k)) s = `> ${s}`; else if (k === 'code') { s = p.textContent; if (out.at(-2) === '```') { out.splice(-2, 2, s, '```', ''); return; } out.push('```', s, '```', ''); return; } else if (/^(\d+[.)]|[-+#>])\s/.test(s)) s = `\\${s}`;
    out.push(s, '');
  };
  const walk = n => {
    if (n.localName === 'p') { para(n); return; }
    list = null;
    if (n.localName === 'table') {
      const g = grid(n), rows = g.map.map((r, i) => Array.from({ length: g.cols }, (_, c) => { const td = r[c], x = g.cells.find(y => y.td === td); return x && x.r === i && x.c === c ? [...td.querySelectorAll('p')].map(p => inline(doc, p, make).trim()).join('<br>').replace(/\|/g, '\\|').replace(/ *\n/g, '<br>') : ''; }));
      out.push(`| ${rows[0].map(x => x.replace(/^\*\*([^*]+)\*\*$/, '$1')).join(' | ')} |`, `|${' --- |'.repeat(g.cols)}`, ...rows.slice(1).map(r => `| ${r.join(' | ')} |`), '');
    }
  };
  for (const n of root.children) walk(n);
  notes.forEach((id, i) => { const f = fromHtml(doc.notes[id]?.html || ''); out.push(`[^${i + 1}]: ${[...f.querySelectorAll('p')].map(p => inline(doc, p, make).trim()).join(' ')}`, ''); });
  return { text: `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`, images };
}
void cssPara;
