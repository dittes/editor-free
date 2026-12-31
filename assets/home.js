// Main page: suggests editors for the visitor's files, and searches editors and tasks.
// Which editor opens what: /shared/filetypes.js. Passing the files on: /shared/entry.js. Texts: _src/home.py.
import { send, sweep } from '/shared/entry.js';
import { editorsFor, extensionsOf, extOf, kindOf, sniff } from '/shared/filetypes.js';

const $ = id => document.getElementById(id);
const { apps, tasks, tasksFor, noZip, min, max, words, text: T } = JSON.parse($('homeData').textContent);
const lang = document.documentElement.lang;
const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter(k => k != null)); return n; };
const icon = (app, size) => Object.assign(document.createElement('img'), { src: `/${app}/icons/icon.svg`, alt: '', width: size, height: size });
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m);

// ─── The visitor's files ──────────────────────────────────────────────────────
const drop = $('drop'), ask = $('ask'), result = $('result'), input = $('file'), choose = $('choose');
let files = [], endings = [], busy = false, thumb = '', turn = 0;

/** The editors that open all the files, best first, and the tasks that fit all of them. */
function suggest(names) {
  const lists = names.map(x => editorsFor(x));
  const editors = lists[0].filter(e => lists.every(l => l.some(o => o.app === e.app))).map(e => {
    const same = lists.map(l => l.find(o => o.app === e.app));
    const mixed = same.some(o => o.task !== e.task);
    return { ...e, task: !mixed ? e.task : e.app === 'pdf' ? 'merge' : 'open', only: same.find(o => o.only)?.only, general: same.some(o => o.general), rank: same.reduce((n, o, i) => n + lists[i].indexOf(o), 0) };
  }).sort((a, b) => a.rank - b.rank);
  const kinds = names.map(x => kindOf(x)), n = names.length;
  const own = (tasksFor[kinds[0]] || []).filter(id => kinds.every(k => tasksFor[k]?.includes(id)));
  if (!kinds.some(k => noZip.includes(k))) own.push(...tasksFor['*']);
  return {
    editors,
    // A task that an editor card already starts is not offered twice.
    tasks: own.filter(id => (n === 1 || tasks[id].multiple) && n >= (min[id] || 1) && n <= (max[id] || Infinity)
      && !editors.some(e => e.app === tasks[id].app && e.task === tasks[id].task)),
  };
}

function size(bytes) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'];
  let i = 0;
  while (bytes >= 1000 && i < 3) { bytes /= 1000; i++; }
  return new Intl.NumberFormat(lang, { style: 'unit', unit: units[i], maximumFractionDigits: bytes < 10 && i ? 1 : 0 }).format(bytes);
}

async function show(list) {
  if (!list.length || busy) return;
  const mine = ++turn, names = await Promise.all(list.map(f => sniff(f).catch(() => '')));
  if (mine !== turn) return; // other files were chosen in the meantime
  files = list;
  endings = names;
  const s = suggest(names), real = s.editors.filter(e => !e.general), n = files.length;
  URL.revokeObjectURL(thumb);
  thumb = '';
  const badge = el('span', 'file-badge', n > 1 ? `${n}` : (names[0] || files[0].name.split('.').slice(1).pop() || '?').slice(0, 5).toUpperCase());
  if (n === 1 && ['image', 'gif', 'svg'].includes(kindOf(names[0]))) {
    thumb = URL.createObjectURL(files[0]);
    const img = Object.assign(document.createElement('img'), { alt: '', className: 'file-badge' });
    img.onload = () => badge.replaceWith(img);
    img.src = thumb;
  }
  const head = el('h2', '', n > 1 ? fill(T.many, { n }) : fill(T.one, { name: files[0].name }));
  head.tabIndex = -1;
  const again = el('button', 'link', T.other);
  again.type = 'button';
  again.onclick = () => input.click();
  const rows = [el('div', 'file-row', badge,
    el('div', '', head, el('p', '', `${size(files.reduce((a, f) => a + f.size, 0))} · `, again)))];
  if (real.length) {
    rows.push(el('div', 'fits', ...real.map((e, i) => {
      const a = apps[e.app], special = Object.values(tasks).find(x => x.app === e.app && x.task === e.task && e.task !== 'open');
      const b = el('button', `fit${i ? '' : ' first'}`, icon(e.app, 36), el('span', 'fit-text', el('strong', '', a.name), el('span', '', e.only ? T[e.only] : special ? special.name : a.tag)), i ? null : el('em', '', T.best));
      b.style.setProperty('--c', a.color);
      b.onclick = () => go(e.app, e.task, b);
      return b;
    })));
  } else rows.push(el('p', 'no-fit', n > 1 && names.some(x => editorsFor(x).some(e => !e.general)) ? T.mixed : T.unknown));
  if (s.tasks.length) {
    rows.push(el('h3', '', T.tasks), el('div', 'quick', ...s.tasks.map(id => {
      const b = el('button', 'task', icon(tasks[id].app, 22), el('span', '', tasks[id].name));
      b.onclick = () => go(tasks[id].app, tasks[id].task, b);
      return b;
    })));
  }
  const general = s.editors.filter(e => e.general);
  if (general.length) {
    rows.push(el('p', 'general', ...general.flatMap((e, i) => {
      const b = el('button', 'link', e.app === 'hex' ? T.raw : T.inside);
      b.onclick = () => go(e.app, e.task, b);
      return i ? [' · ', b] : [b];
    })));
  }
  result.replaceChildren(...rows);
  result.querySelectorAll('button').forEach(b => { b.type = 'button'; });
  ask.hidden = true;
  result.hidden = false;
  if (drop.getBoundingClientRect().top < 60) drop.scrollIntoView({ block: 'start' });
  head.focus({ preventScroll: true });
}

async function go(app, task, button) {
  if (busy) return;
  busy = true;
  drop.classList.add('busy');
  const label = button.querySelector('.fit-text span, span') || button;
  label.dataset.was = label.textContent;
  label.textContent = T.busy;
  // The editor opens in the language of this page, as with every other link here (site.js).
  if (lang !== 'en') try { localStorage.setItem('editorfree.lang', lang); } catch { /* storage is switched off */ }
  // Merging starts with the first file, which has to be a PDF.
  // A file whose content was recognised gets the ending the editors go by ("notes" → "notes.txt").
  // Packing and the hex view keep every name as it is.
  const keep = app === 'hex' || (app === 'archive' && task !== 'open');
  const named = files.map((f, i) => (!keep && endings[i] && !extOf(f.name) ? new File([f], `${f.name}.${endings[i]}`, { type: f.type, lastModified: f.lastModified }) : f));
  const list = task === 'merge' ? [...named].sort((a, b) => /\.pdf$/i.test(b.name) - /\.pdf$/i.test(a.name)) : named;
  const id = await send(list);
  location.href = `/${app}/?task=${task}${id ? `&files=${id}` : ''}`;
}

const say = message => { ask.querySelector('.drop-note')?.remove(); if (message) ask.append(Object.assign(el('p', 'drop-note', message), { role: 'alert' })); };
choose.setAttribute('role', 'button');
choose.addEventListener('click', e => { e.preventDefault(); input.click(); });
choose.addEventListener('keydown', e => { if (e.key === ' ') { e.preventDefault(); input.click(); } });
input.addEventListener('change', () => { const list = [...input.files]; input.value = ''; show(list); });

const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
let depth = 0;
const over = on => { drop.classList.toggle('over', on); document.body.classList.toggle('dragging', on); };
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; over(true); } });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; over(false); } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0;
  over(false);
  const folder = [...e.dataTransfer.items].some(i => i.webkitGetAsEntry?.()?.isDirectory);
  if (folder) { ask.hidden = false; result.hidden = true; turn++; say(T.folder); drop.scrollIntoView({ block: 'center' }); return; }
  say('');
  show([...e.dataTransfer.files]);
});
// A picture or file from the clipboard, for example a screenshot.
addEventListener('paste', e => { const list = [...(e.clipboardData?.files || [])]; if (list.length) { e.preventDefault(); show(list); } });
// Coming back with the browser's Back button shows the page as it was.
addEventListener('pageshow', () => {
  busy = false;
  drop.classList.remove('busy');
  result.querySelectorAll('[data-was]').forEach(n => { n.textContent = n.dataset.was; delete n.dataset.was; });
});
sweep();

// ─── Search ───────────────────────────────────────────────────────────────────
const box = $('searchBox'), q = $('search'), clear = $('searchClear'), groups = $('groups'), hits = $('hits'), count = $('hitCount');
const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/ß/g, 'ss');
let index;

function build() {
  const of = (id, node, name, strong, good, weak, bonus) => ({ id, node, name: plain(name), strong: plain(strong), good: plain(good), weak: plain(weak), bonus });
  index = Object.entries(apps).map(([id, a]) => {
    const sec = $(id);
    return of(id, groups.querySelector(`[href="/${id}/"]`), a.name, a.tag, `${extensionsOf(id).join(' ')} ${words[id]}`, sec?.textContent || '', 1);
  });
  for (const node of document.querySelectorAll('#tasks .task')) index.push(of('', node, node.textContent, '', '', '', 0));
}
/** Whole words count more than beginnings, and parts of words ("sign" in "design") only when there is nothing better. */
const match = (text, w, points) => {
  const at = ` ${text.replace(/[^\p{L}\p{N}.+-]+/gu, ' ')} `;
  return at.includes(` ${w} `) ? points * 1.5 : at.includes(` ${w}`) ? points : w.length > 2 && at.includes(w) ? points / 100 : 0;
};
function find(s) {
  const list = plain(s).split(/\s+/).map(w => w.replace(/^\.+/, '')).filter(Boolean);
  // A file ending ("mp4") puts the editors for it first.
  const best = list.length === 1 && extOf(list[0]) ? editorsFor(list[0]).filter(e => !e.general).map(e => e.app) : [];
  const all = index.map(x => {
    let sum = best.includes(x.id) ? 20 - best.indexOf(x.id) * 6 : 0, part = false;
    for (const w of list) {
      const p = Math.max(match(x.name, w, 10), match(x.strong, w, 6), match(x.good, w, 5), match(x.weak, w, 2));
      if (!p) return null;
      part ||= p < 1;
      sum += p;
    }
    return { ...x, part, score: sum + x.bonus };
  }).filter(Boolean).sort((a, b) => b.score - a.score);
  const whole = all.filter(x => !x.part);
  return (whole.length ? whole : all).slice(0, 16);
}
function search() {
  if (!index) build();
  const s = q.value.trim(), on = !!s;
  clear.hidden = !on;
  groups.hidden = on;
  hits.hidden = !on;
  if (!on) { count.textContent = ''; return; }
  const found = find(s), editors = found.filter(x => x.node.matches('.shot-card')), rest = found.filter(x => !x.node.matches('.shot-card'));
  const copy = x => x.node.cloneNode(true);
  const parts = [editors.length ? el('div', 'shot-grid', ...editors.map(copy)) : null, rest.length ? el('div', 'task-grid', ...rest.map(copy)) : null];
  // The better match goes first.
  if (editors.length && rest.length && rest[0].score > editors[0].score + 4) parts.reverse();
  hits.replaceChildren(...(found.length ? parts.filter(Boolean) : [el('p', 'no-fit', fill(T.none, { q: s }))]));
  count.textContent = found.length ? fill(T.hits, { n: found.length }) : fill(T.none, { q: s });
}
box.hidden = false;
q.addEventListener('input', search);
q.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); hits.querySelector('a')?.click(); }
  if (e.key === 'Escape' && q.value) { e.preventDefault(); q.value = ''; search(); }
});
clear.addEventListener('click', () => { q.value = ''; search(); q.focus(); });
document.addEventListener('keydown', e => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, textarea')) return;
  e.preventDefault();
  q.focus();
  box.scrollIntoView({ block: 'center' });
});
if (q.value) search(); // the browser put an earlier search back
