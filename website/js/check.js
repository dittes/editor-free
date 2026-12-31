// check.js
// Find and replace across all pages, and the check that lists what is still broken or
// left over from the samples before a site goes online.

import { state, select } from './store.js';
import { el, dialog, toast, checkboxEl, field } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';

// ─── Find and replace ─────────────────────────────────────────────────────────

const quoteRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TOKENS = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<[a-z!/](?:"[^"]*"|'[^']*'|[^>"'])*>/gi;
const TEXT_ATTR = /\b(alt|title|placeholder|aria-label)(\s*=\s*)("[^"]*"|'[^']*')/gi;
const LINK_ATTR = /\b(href|action)(\s*=\s*)("[^"]*"|'[^']*')/gi;

/** Replace visible text in HTML and leave tags, scripts and styles alone. Returns { html, count }. */
export function replaceInHtml(html, find, to, { matchCase = false, links = false } = {}) {
  let count = 0;
  const flags = matchCase ? 'g' : 'gi';
  // any run of white space in the code is one space on the page
  const pattern = s => new RegExp(quoteRe(s).replace(/(?:\s| )+/g, '(?:\\s|&nbsp;)+'), flags);
  const re = pattern(ops.escText(find)), reAttr = pattern(ops.escAttr(find));
  const text = s => s.replace(re, () => { count++; return ops.escText(to); });
  const attr = (m, name, eq, v) => `${name}${eq}${v[0]}${v.slice(1, -1).replace(reAttr, () => { count++; return ops.escAttr(to).replace(/'/g, '&#39;'); })}${v[0]}`;
  let out = '', last = 0;
  for (const m of html.matchAll(TOKENS)) {
    out += text(html.slice(last, m.index));
    const isTag = !m[1] && !m[0].startsWith('<!');
    let tag = m[0];
    if (isTag) { tag = tag.replace(TEXT_ATTR, attr); if (links) tag = tag.replace(LINK_ATTR, attr); }
    out += tag;
    last = m.index + m[0].length;
  }
  return { html: out + text(html.slice(last)), count };
}

const META = ['description', 'ogTitle', 'ogDescription'];

/** The new state of each page: [{ page, count, bodyHtml, title, meta }]. */
export function replaceInPages(pages, find, to, opts = {}) {
  if (!find) return pages.map(page => ({ page, count: 0 }));
  const re = new RegExp(quoteRe(find), opts.matchCase ? 'g' : 'gi');
  return pages.map(page => {
    let { html, count } = replaceInHtml(page.bodyHtml, find, to, opts);
    const plain = s => String(s || '').replace(re, () => { count++; return to; });
    const title = plain(page.title), meta = { ...page.meta };
    for (const k of META) meta[k] = plain(meta[k]);
    return { page, count, bodyHtml: html, title, meta };
  });
}

export async function replaceTool() {
  const doc = state.active;
  if (!doc) return;
  const picked = state.selection?.ownerDocument.getSelection?.().toString().trim() || '';
  const o = { matchCase: false, links: false, here: false };
  const find = el('input.input', { value: picked.length < 80 ? picked : '' }), to = el('input.input');
  const info = el('p.field-hint', { 'aria-live': 'polite' });
  const run = () => replaceInPages(o.here ? [doc.page] : doc.pages, find.value, to.value, o);
  const update = () => {
    const res = run(), n = res.reduce((s, r) => s + r.count, 0), pages = res.filter(r => r.count).length;
    info.textContent = !find.value ? '' : n === 0 ? t('Not found.') : n === 1 ? t('Found once.') : pages > 1 ? t('Found {n} times on {p} pages.', { n, p: pages }) : t('Found {n} times.', { n });
  };
  find.addEventListener('input', update);
  const box = (label, key) => checkboxEl(label, o[key], v => { o[key] = v; update(); });
  const ok = await dialog({
    title: 'Find and replace', width: 460, onOpen: () => { find.focus(); find.select(); update(); },
    body: el('div.stack', field('Find', find), field('Replace with', to), box('Match case', 'matchCase'), box('Also in link addresses', 'links'),
      doc.pages.length > 1 ? box('Only on this page', 'here') : null, info),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Replace all', value: true, primary: true }],
  });
  if (!ok || !find.value) return;
  const res = run().filter(r => r.count), n = res.reduce((s, r) => s + r.count, 0);
  if (!n) { toast(t('Not found.'), { kind: 'warn' }); return; }
  doc.change('Find and replace', () => { for (const r of res) Object.assign(r.page, { bodyHtml: r.bodyHtml, title: r.title, meta: r.meta }); });
  toast(n === 1 ? t('Replaced once.') : t('Replaced {n} times.', { n }), { kind: 'success' });
}

// ─── Check the website ────────────────────────────────────────────────────────

const pathIn = (n, body) => { const out = []; while (n && n !== body) { out.unshift([...n.parentElement.children].indexOf(n)); n = n.parentElement; } return out.join('.'); };
const decode = s => { try { return decodeURIComponent(s); } catch { return s; } };

/** What would not work or looks unfinished: [{ page, path, level: 'bad' | 'warn', text, params }]. */
export function findProblems(site) {
  const out = [], bodies = new Map(site.pages.map(p => [p.filename, ops.parseFragment(p.bodyHtml)]));
  const files = new Set(site.assets.map(a => a.filename));
  const hasAnchor = (body, id) => !id || id === 'top' || !!body.querySelector(`[id="${CSS.escape(id)}"], a[name="${CSS.escape(id)}"]`);
  for (const page of site.pages) {
    const body = bodies.get(page.filename);
    const add = (n, level, text, params) => out.push({ page, path: n ? pathIn(n, body) : null, level, text, params });
    if (!page.title.trim() && site.kind !== 'email') add(null, 'warn', 'The page has no title.');
    const local = (n, raw) => {              // an address inside this site
      const url = decode(raw).replace(/^\.\//, ''), [file, hash] = url.split('#'), name = file.split('?')[0];
      if (name.startsWith('assets/')) { if (!files.has(name.slice(7))) add(n, 'bad', 'The file {name} is missing.', { name }); return; }
      const target = name ? bodies.get(name === '/' ? 'index.html' : name.replace(/^\//, '')) : body;
      if (!target) add(n, 'bad', 'The link goes to {name}, which is not part of this site.', { name });
      else if (hash && !hasAnchor(target, hash)) add(n, 'bad', 'The link goes to #{name}, but nothing has that name.', { name: hash });
    };
    for (const n of body.querySelectorAll('a')) {
      const href = (n.getAttribute('href') ?? '').trim();
      if (!href || href === '#') add(n, 'warn', 'The link “{text}” goes nowhere yet.', { text: (n.textContent.trim() || n.querySelector('img')?.alt || '…').slice(0, 40) });
      else if (/@example\.(com|org|net)\b/i.test(href)) add(n, 'warn', 'The sample address {name} is still there.', { name: decode(href.replace(/^mailto:/i, '').split('?')[0]) });
      else if (!/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) local(n, href);
    }
    for (const n of body.querySelectorAll('img')) {
      const src = (n.getAttribute('src') || '').trim();
      if (!src) add(n, 'bad', 'An image has no file.');
      else if (!/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) { const name = decode(src.split(/[?#]/)[0]).replace(/^\.\//, ''); if (!name.startsWith('assets/') || !files.has(name.slice(7))) add(n, 'bad', 'The file {name} is missing.', { name }); }
      if (!n.hasAttribute('alt')) add(n, 'warn', 'An image has no description for people who cannot see it (alt text).');
    }
    for (const n of body.querySelectorAll('form')) {
      const action = (n.getAttribute('action') || '').trim();
      if (/@example\./i.test(action)) add(n, 'warn', 'The form still sends to the sample address. Select it and enter yours.');
      else if (!action || action === '#') add(n, 'bad', 'The form does not send anywhere yet. Select it and enter an e-mail address or the address of a form service.');
    }
  }
  return out;
}

export async function checkTool() {
  const doc = state.active;
  if (!doc) return;
  const list = findProblems(doc.site);
  const go = async (p, close) => {
    close();
    if (doc.activePageId !== p.page.id) doc.setActivePage(p.page.id);
    if (p.path === null) return;
    for (let i = 0; i < 40; i++) {           // a page that was just opened needs a moment
      const n = app.viewer.ready && app.viewer.doc === doc && doc.activePageId === p.page.id ? app.viewer.elAt(p.path) : null;
      if (n) { if (i) await new Promise(r => setTimeout(r, 60)); const now = app.viewer.elAt(p.path) || n; select(now); now.scrollIntoView({ block: 'center' }); return; }
      await new Promise(r => setTimeout(r, 50));
    }
  };
  const shown = list.slice(0, 200);
  await dialog({
    title: 'Check website', width: 560, buttons: [{ label: 'Close', value: null, primary: true }],
    body: !list.length ? el('p.dlg-text', t('Nothing to fix: all links, images and forms are set.')) : el('div.stack',
      el('p.dlg-text', t('Click an entry to go there.')),
      el('ul.check-list', ...shown.map(p => el('li', el(`button.${p.level}`, { type: 'button', onclick: e => go(p, () => e.target.closest('.dialog').querySelector('.dlg-x').click()) },
        el('span.ck-icon', { html: icon(p.level === 'bad' ? 'close' : 'info', 15) }), el('span', t(p.text, p.params), doc.pages.length > 1 ? el('small', ` ${p.page.filename}`) : null))))),
      list.length > shown.length ? el('p.field-hint', t('And {n} more.', { n: list.length - shown.length })) : null),
  });
}

let app;
export const initCheck = a => { app = a; };
