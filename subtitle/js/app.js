// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, start screen and
// the actions every part of the interface calls.

import { state, emit, on, setView, prefs, VIEWS } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { registerEntry } from '../../shared/entry.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { SubDoc, uid, ASPECTS } from './doc.js';
import { Viewer, clock } from './viewer.js';
import { Sidebar, sampleCard } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import { decode, parse, FORMATS, EXT } from './formats.js';
import { setAnchor, toggleTag, plain } from './markup.js';
import { splitAt, join, problems } from './checks.js';
import { cleanStyle, styleById, loadFont } from './styles.js';
import { isMedia, MEDIA_ACCEPT, readMedia, peaks, drawBackdrop } from './media.js';
import { styleThumb } from './render.js';
import { SAMPLES, sampleTexts, sampleData } from './samples.js';
import * as recent from './recent.js';
import { unsaved } from '../../shared/unsaved.js';

const APP = 'Subtitle Studio';
const VIEW_INFO = { edit: ['subtitles', 'Edit'], translate: ['translate', 'Translate'], look: ['palette', 'Style'] };
const { stem, safe } = tools;

// ─── Boot ─────────────────────────────────────────────────────────────────────

const actions = {};
const viewer = new Viewer($('#viewer'), $('#strip'), actions);
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), actions });
const inspector = new Inspector($('#inspector'), actions);
const { player } = viewer;

const SUB_ACCEPT = '.srt,.vtt,.ass,.ssa,.sbv,.sub,.lrc,.ttml,.dfxp,.xml,.txt,.json,.subs';
const app = { viewer, sidebar, actions, get doc() { return state.active; }, saveFile, newDoc, openMedia, SUB_ACCEPT };
tools.initTools(app);

applyTheme(getTheme());
initTooltips();
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');

// ─── Phones and small tablets ─────────────────────────────────────────────────

const mobileQuery = matchMedia('(max-width: 760px)');
const isMobile = () => document.body.classList.contains('mobile');
function applyMobile() {
  document.body.classList.toggle('mobile', mobileQuery.matches);
  document.body.classList.remove('side-open', 'insp-open');
  if ($('#toolbar').childElementCount) updateToolbar();
}
mobileQuery.addEventListener('change', () => { applyMobile(); emit('layout'); });
applyMobile();
function closeSheets() {
  if (!document.body.classList.contains('side-open') && !document.body.classList.contains('insp-open')) return;
  document.body.classList.remove('side-open', 'insp-open');
  updateToolbar();
}


// ─── Documents & tabs ─────────────────────────────────────────────────────────

function activate(doc) {
  if (state.active === doc && doc) return renderChrome();
  stopTap();
  state.active = doc;
  document.body.classList.toggle('no-doc', !doc);
  document.body.classList.toggle('has-doc', !!doc);
  viewer.setDoc(doc);
  sidebar.setDoc(doc);
  inspector.setDoc(doc);
  if (!doc) renderStart();
  renderChrome();
}

function renderChrome() {
  renderTabs();
  const doc = state.active;
  $('#docTitle').textContent = doc ? `${doc.name}${doc.dirty ? ' •' : ''}` : APP;
  document.title = doc ? `${doc.dirty ? '• ' : ''}${doc.name} – ${APP}` : (window.__seoTitle ??= document.title);
  renderStatus();
  updateToolbar();
}

function renderTabs() {
  const strip = $('#tabstrip');
  strip.replaceChildren(...state.docs.map(doc => {
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name, 'aria-selected': String(doc === state.active) },
      el('span.tab-icon', { html: icon('subtitles', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New subtitles', 'data-key': 'Mod+Alt+N', 'aria-label': t('New subtitles'), html: icon('plus', 16), onclick: () => newDoc() }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

// A copy of unsaved work stays in this browser until it is saved or closed. The video is not part of it.
const keeper = unsaved('subtitlestudio', { write: doc => (doc.undoStack.length || doc.rescued || doc.fresh ? nativeBytes(doc) : null), thumb });
/** A small picture for the lists. The font is there once the document was shown; the copy of unsaved work must not wait. */
function thumb(doc) {
  const c = el('canvas', { width: 320, height: 180 });
  styleThumb(c, doc.style, doc.cues.find(x => plain(x.text).trim())?.text || doc.name, { back: (ctx, W, H) => drawBackdrop(ctx, doc.setup.back, W, H, 2) });
  return c.toDataURL('image/jpeg', 0.8);
}
async function openUnsaved(r) {
  const doc = await openFile(new File([r.bytes], `${r.name}.subs`), { rescued: true });
  if (!doc) return;
  doc.name = r.name; doc.rescued = true; doc.dirty = true; doc.savedSnap = null;
  keeper.replaces(doc, r.id);
  doc.touch();
}

let chromeQueued = false;
function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', () => {
    // Typing and dragging send many changes; the frame redraws once per frame.
    if (doc === state.active && !chromeQueued) { chromeQueued = true; requestAnimationFrame(() => { chromeQueued = false; renderChrome(); }); }
    scheduleRecentThumb(doc);
  });
  doc.addEventListener('select', () => renderStatus());
  doc.addEventListener('saved', () => renderChrome());
  keeper.watch(doc);
  activate(doc);
  return doc;
}

async function closeDoc(doc, { force = false } = {}) {
  if (doc.dirty && !force) {
    if (doc !== state.active) activate(doc);
    const res = await dialog({
      title: 'Save changes?', width: 440,
      body: el('p.dlg-text', t('Do you want to save the changes to "{name}" before closing?', { name: doc.name })),
      buttons: [{ label: "Don't save", value: 'discard' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }],
    });
    if (!res) return false;
    if (res === 'save' && !(await save())) return false;
  }
  const i = state.docs.indexOf(doc);
  state.docs.splice(i, 1);
  keeper.close(doc);
  dropMedia(doc);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  return true;
}


/** Open a new tab. */
function newDoc({ name, data, view = 'edit', fresh = true } = {}) {
  const doc = new SubDoc(name || t('New subtitles'), { setup: { lang: LANG }, ...data });
  if (fresh) { doc.fresh = doc.cues.length > 0; doc.dirty = doc.fresh; doc.savedSnap = doc.fresh ? null : doc.savedSnap; }
  state.view = view;
  addDoc(doc);
  setView(view);
  return doc;
}

// ─── Opening files ────────────────────────────────────────────────────────────

const OWN = { srt: 1, vtt: 1, ass: 1, sbv: 1, sub: 1, lrc: 1, ttml: 1, project: 1 };      // formats that Save writes back
const isSub = f => Object.hasOwn(EXT, f.name.split('.').pop().toLowerCase()) || /subrip|vtt/.test(f.type);

async function openFile(file, { handle = null, recentId = null, rescued = false } = {}) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer()), { text, encoding } = decode(bytes), res = parse(text, file.name);
    if (!res.cues.length && !res.project) { toast(t('No subtitles found in "{name}".', { name: file.name }), { kind: 'warn', timeout: 6000 }); return null; }
    const p = res.project, doc = new SubDoc(file.name, p ? { ...p, format: 'project' } : { ...res, encoding, style: res.look, setup: { lang: guessLang(file.name) } });
    if (p) { doc.saveAs = p.format; doc.format = FORMATS[p.format] ? p.format : 'project'; }
    doc.native = !!p; doc.bytes = p ? null : bytes;
    if (/^(json|txt)$/.test(res.format)) doc.format = 'project';
    state.view = 'edit';
    addDoc(doc); setView('edit');
    if (rescued) return doc;
    doc.fileHandle = p || OWN[res.format] ? handle : null;
    doc.recentId = recentId || uid('r');
    recent.remember({ id: doc.recentId, name: file.name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => { doc.recentId = id; scheduleRecentThumb(doc, 300); });
    if (p?.mediaName) toast(t('Add the video "{name}" again to see it here.', { name: p.mediaName }), { timeout: 7000, action: { label: t('Choose…'), run: () => openMedia() } });
    else if (res.warning) toast(t(res.warning), { kind: 'warn', timeout: 7000 });
    else { const n = problems(doc.cues, doc.limits).size; if (n) toast(t('{n} subtitles, {m} with a problem', { n: doc.cues.length, m: n }), { action: { label: t('Show'), run: () => showPanel('problems') }, timeout: 6000 }); }
    return doc;
  } catch (err) {
    console.warn(err);
    toast(t('"{name}" could not be opened. The file may be damaged.', { name: file.name }), { kind: 'error', timeout: 6000 });
  }
  return null;
}
/** film.de.srt → de */
function guessLang(name) { const m = /[._-]([a-z]{2})(?:[._-](?:forced|sdh|cc))?\.\w+$/i.exec(name); return m ? m[1].toLowerCase() : ''; }

/** Subtitles open in tabs; a video or sound goes to the subtitles that are open (or opened with it). */
async function openFiles(files, handles = []) {
  let last = null;
  const media = files.find(isMedia);
  for (let i = 0; i < files.length; i++) if (files[i] !== media && !isMedia(files[i])) last = (await openFile(files[i], { handle: handles[i] || null })) || last;
  if (media) await useMedia(media);
  return last || state.active;
}

const TYPES = () => [{ description: t('Subtitles, video or sound'), accept: { 'text/plain': SUB_ACCEPT.split(','), 'video/*': ['.mp4', '.webm', '.mov', '.mkv', '.m4v'], 'audio/*': ['.mp3', '.wav', '.m4a', '.ogg', '.flac', '.opus'] } }];
async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: TYPES() });
      return openFiles(await Promise.all(handles.map(h => h.getFile())), handles);
    } catch (err) { if (err.name === 'AbortError') return null; }
  }
  const files = await pick({ accept: `${SUB_ACCEPT},${MEDIA_ACCEPT}`, multiple: true });
  return files.length ? openFiles(files) : null;
}

// ─── The video or sound ───────────────────────────────────────────────────────

async function openMedia() {
  const [f] = await pick({ accept: MEDIA_ACCEPT });
  return f ? useMedia(f) : null;
}
async function useMedia(file) {
  const p = progress('Opening the video…');
  let m;
  try { m = await readMedia(file); } catch (err) {
    console.warn(err);
    toast(t('"{name}" cannot be played by this browser. MP4 (H.264) and WebM work everywhere.', { name: file.name }), { kind: 'error', timeout: 8000 });
    return null;
  } finally { p.done(); }
  const d = state.active || newDoc({ name: file.name.replace(/\.\w+$/, '') });
  dropMedia(d);
  d.media = m; m.gain = 1; d.mediaName = file.name;
  if (m.blind) toast(t('Your browser only plays the sound of this video, not its picture.'), { kind: 'warn', timeout: 7000 });
  emit('media'); viewer.update(true); inspector.update(); renderStatus();
  // The waveform fills up while the sound is read
  m.stop = new AbortController();
  const loud = data => { let top = 0.05; for (let i = 0; i < data.length; i += 3) if (data[i] > top) top = data[i]; m.peaks = data; m.gain = 1 / top; viewer.timeline.draw(); };
  m.reading = peaks(m, loud, m.stop.signal).then(data => { if (data) loud(data); else m.peaks = null; viewer.timeline.draw(); }).catch(err => { console.warn(err); m.peaks = null; viewer.timeline.draw(); });
  return d;
}
function dropMedia(d) { if (!d.media) return; d.media.stop?.abort(); const { url } = d.media; d.media = null; if (d === state.active) player.load(); URL.revokeObjectURL(url); }
function removeMedia() { const d = state.active; if (!d?.media) return; dropMedia(d); d.mediaName = ''; emit('media'); viewer.update(true); inspector.update(); }

// ─── Saving ───────────────────────────────────────────────────────────────────

const nativeBytes = doc => new TextEncoder().encode(`${JSON.stringify(doc.toJSON(), null, 1)}\n`);
const bytesFor = (doc, format) => (format === 'project' ? nativeBytes(doc) : new TextEncoder().encode(tools.textFile(doc, format)));
const extOf = format => (format === 'project' ? 'subs' : FORMATS[format].ext);

/** What a format cannot hold is worth saying once per file. */
function lossNote(doc, format) {
  if (format === 'project' || doc.warned) return;
  const lost = [doc.translated ? t('the translation') : '', format !== 'ass' && doc.undoStack.some(u => /^Style|^Background/.test(u.label)) ? t('the style') : ''].filter(Boolean);
  if (!lost.length) return;
  doc.warned = true;
  toast(t('This kind of file cannot hold {what}. Save as .subs to keep everything.', { what: lost.join(', ') }), { kind: 'warn', timeout: 9000, action: { label: t('Save as…'), run: () => saveAs('project') } });
}

async function save() {
  const doc = state.active;
  if (!doc) return false;
  commitTyping();
  const format = doc.native ? 'project' : doc.format;
  if (doc.fileHandle?.createWritable) {
    try {
      const w = await doc.fileHandle.createWritable();
      await w.write(bytesFor(doc, format)); await w.close();
      doc.fresh = false; doc.markSaved();
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      lossNote(doc, format);
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  return saveAs();
}

async function saveAs(want) {
  const doc = state.active;
  if (!doc) return false;
  commitTyping();
  let format = typeof want === 'string' ? want : doc.native ? 'project' : OWN[doc.format] && doc.format !== 'project' ? doc.format : 'srt', handle = null;
  const name = f => `${safe(stem(doc.name))}.${extOf(f)}`;
  if (window.showSaveFilePicker) {
    const order = [...new Set([format, 'srt', 'vtt', 'ass', 'project'])], types = order.map(f => ({ description: f === 'project' ? t('Project with translation and style (.subs)') : t(FORMATS[f].label), accept: { [f === 'project' ? 'application/json' : 'text/plain']: [`.${extOf(f)}`] } }));
    try {
      handle = await showSaveFilePicker({ suggestedName: name(format), types });
      format = { ...EXT, subs: 'project' }[handle.name.split('.').pop().toLowerCase()] || format;
      if (!OWN[format]) format = 'srt';
      const w = await handle.createWritable();
      await w.write(bytesFor(doc, format)); await w.close();
    } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); handle = null; }
  }
  if (!handle) {
    if (typeof want !== 'string') {
      const pickF = el('div.stack.tight', ...[...new Set([format, 'srt', 'vtt', 'project'])].map((f, i) => el('label.check', el('input', { type: 'radio', name: 'fmt', value: f, checked: !i }), el('span', f === 'project' ? t('Project with translation and style (.subs)') : t(FORMATS[f].label)))));
      if (!(await dialog({ title: 'Save as', width: 400, body: pickF, buttons: [{ label: 'Cancel', value: null }, { label: 'Save', value: true, primary: true }] }))) return false;
      format = pickF.querySelector(':checked').value;
    }
    download(new Blob([bytesFor(doc, format)], { type: 'application/octet-stream' }), name(format));
  }
  const bytes = bytesFor(doc, format);
  doc.fileHandle = handle; doc.name = handle ? handle.name : name(format); doc.native = format === 'project'; if (!doc.native) doc.format = format;
  doc.fresh = false; doc.markSaved();
  lossNote(doc, format);
  recent.remember({ id: doc.recentId || uid('r'), name: doc.name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => { doc.recentId = id; scheduleRecentThumb(doc, 300); });
  return true;
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveFile(data, name, mime = 'application/octet-stream', { quiet = false } = {}) {
  const ext = name.split('.').pop().toLowerCase();
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(data); await w.close();
      if (!quiet) toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(data instanceof Blob ? data : new Blob([data], { type: mime }), name);
  return null;
}


// ─── Actions ──────────────────────────────────────────────────────────────────

const doc = () => state.active;
const chosen = d => (d.sel.size ? d.sel : new Set([d.cur]));
const commitTyping = () => { const a = document.activeElement; if (a?.classList?.contains('time-in')) a.blur(); };

Object.assign(actions, {
  cleanStyle, languageSelect: k => tools.languageSelect(k), translate: () => tools.translateTool(), speech: () => tools.speechTool(), fromText: () => tools.textTool(), openMedia, fix: tools.fixAll,
  now: () => Math.round(player.time), seek: ms => player.seek(ms), repaint: () => viewer.paint(), panel: showPanel,

  async copy(text, done) {
    try { await navigator.clipboard.writeText(text); } catch { toast(t('Your browser does not allow copying here.'), { kind: 'warn' }); return; }
    toast(done || t('Copied'), { kind: 'success', timeout: 1800 });
  },

  type(id, k, value) { doc()?.change('Edit text', d => d.set(id, { [k]: value }), { merge: `${k}-${id}` }); },
  setTime(k, ms, merge = false) {
    const d = doc(), c = d?.current; if (!c || !Number.isFinite(ms)) return;
    const v = Math.max(0, Math.round(ms));
    d.change('Change time', x => {
      if (k === 'start') x.set(c.id, { start: v, ...(v >= c.end ? { end: v + Math.max(500, c.end - c.start) } : {}) });
      else x.set(c.id, { end: v, ...(v <= c.start ? { start: Math.max(0, v - Math.max(500, c.end - c.start)) } : {}) });
      x.sort();
    }, { merge: merge && `time-${k}-${c.id}` });
  },

  /** A new subtitle after the current one, or at a time. */
  addAt(ms) {
    const d = doc(); if (!d) return;
    const next = d.cues.find(c => c.start > ms), end = Math.max(ms + 300, Math.min(ms + 2000, (next?.start ?? Infinity) - d.limits.gap));
    d.change('Add subtitle', x => x.insert([{ start: Math.round(ms), end: Math.round(end), text: '' }]));
    setTimeout(() => viewer.focus(), 30);
  },
  addCue() {
    const d = doc(); if (!d) { newDoc(); setTimeout(() => actions.addAt(0), 30); return; }
    const c = d.current, now = player.time;
    // Where the video stands, unless that is inside the current subtitle
    actions.addAt(!c ? now : now >= c.end && !d.at(now).length ? now : c.end + d.limits.gap);
  },
  remove() {
    const d = doc(); if (!d?.cur) return;
    d.change('Delete subtitles', x => x.remove(chosen(x)));
  },
  duplicate() {
    const d = doc(); if (!d?.cur) return;
    const list = d.cues.filter(c => chosen(d).has(c.id)), by = Math.max(...list.map(c => c.end)) - list[0].start + d.limits.gap;
    d.change('Duplicate', x => x.insert(list.map(({ id, cid, ...c }) => ({ ...c, start: c.start + by, end: c.end + by }))));
  },
  split(index = null) {
    const d = doc(), c = d?.current; if (!c) return;
    const at = player.time, inside = at > c.start + 100 && at < c.end - 100;
    // At the cursor in the text, else at the line break or word nearest to the middle
    if (index == null) {
      const words = [...c.text.matchAll(/\s+/g)].map(m => m.index), nl = c.text.indexOf('\n'), want = inside ? (at - c.start) / (c.end - c.start) * c.text.length : c.text.length / 2;
      index = !inside && nl > 0 ? nl : words.length ? words.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)) : c.text.length;
    }
    const parts = splitAt(c, index, inside ? Math.round(at) : null);
    d.change('Split', x => { x.cues = x.cues.flatMap(y => (y.id === c.id ? parts : y)); x.cur = parts[1].id; x.sel = new Set([x.cur]); });
  },
  join() {
    const d = doc(); if (!d?.cur) return;
    const list = d.sel.size > 1 ? d.selected : d.cues.slice(d.index, d.index + 2); if (list.length < 2) return;
    const ids = new Set(list.map(c => c.id)), one = join(list, d.limits);
    d.change('Join', x => { x.cues = x.cues.filter(c => !ids.has(c.id) || c.id === list[0].id).map(c => (c.id === one.id ? one : c)); x.cur = one.id; x.sel = new Set([one.id]); });
  },
  format(tag) {
    const d = doc(); if (!d?.cur) return;
    const n = document.activeElement, k = n?.dataset?.k === 'tr' ? 'tr' : 'text';
    // Only the marked words, when some are marked
    if (n?.tagName === 'TEXTAREA' && n.dataset.k && n.selectionEnd > n.selectionStart && n.selectionEnd - n.selectionStart < n.value.length) {
      const a = n.selectionStart, b = n.selectionEnd, mid = toggleTag(n.value.slice(a, b), tag), text = n.value.slice(0, a) + mid + n.value.slice(b);
      d.change('Format', x => x.set(d.cur, { [k]: text })); n.setSelectionRange(a, a + mid.length); return;
    }
    const ids = chosen(d); d.change('Format', x => { x.cues = x.cues.map(c => (ids.has(c.id) ? { ...c, [k]: toggleTag(c[k], tag) } : c)); });
  },
  place(n) {
    const d = doc(); if (!d?.cur) return; const ids = chosen(d);
    // The place of the style needs no mark in the text
    d.change('Place', x => { x.cues = x.cues.map(c => (ids.has(c.id) ? setAnchor(c, n === d.style.place ? 2 : n) : c)); });
  },
  useStyle(id) { const d = doc(); if (!d) return; d.change('Style', x => { x.style = cleanStyle(styleById(id).style); }); if (isMobile()) closeSheets(); },

  step(dir) {
    const d = doc(); if (!d?.cues.length) return;
    const i = Math.max(0, Math.min(d.cues.length - 1, d.index + dir)), c = d.cues[i];
    d.select(c.id); if (!player.playing) player.seek(c.start); else player.seek(c.start);
  },
  playCue() { const c = doc()?.current; if (c) { player.seek(c.start); player.play(c.end); } },
  editText() { setTimeout(() => viewer.focus(), 30); },

  editorKey(e, n, k) {
    const mod = isMac ? e.metaKey : e.ctrlKey, d = doc();
    if (e.key === 'Enter' && mod && e.shiftKey) { e.preventDefault(); if (k === 'text') { actions.split(n.selectionStart); setTimeout(() => viewer.focus('text', 0), 30); } return; }
    if (e.key === 'Enter' && mod) { e.preventDefault(); if (d.index === d.cues.length - 1) { if (k === 'text') actions.addCue(); } else { actions.step(1); viewer.focus(k); } return; }
    if (/^Arrow(Up|Down)$/.test(e.key) && e.altKey) { e.preventDefault(); actions.step(e.key === 'ArrowUp' ? -1 : 1); viewer.focus(k); return; }
    if (e.key === 'Escape') { n.blur(); return; }
    if (mod && !e.altKey && /^[biu]$/i.test(e.key)) { e.preventDefault(); actions.format(e.key.toLowerCase()); return; }
    if (mod && !e.altKey && /^[zy]$/i.test(e.key)) { e.preventDefault(); if (e.key.toLowerCase() === 'y' || e.shiftKey) redo(); else undo(); }
  },

  cueMenu(x, y) {
    const d = doc(); if (!d?.cur) return;
    showMenu(cueItems(), x, y);
  },
  async openSample(id) {
    const s = SAMPLES.find(x => x.id === id), { title, data } = await sampleData(id, LANG), name = title.replace(/^[^:]+: (?=\S)/, m => (s.cat === 'blank' ? '' : m));
    const d = newDoc({ name: name.replace(/^./, c => c.toLocaleUpperCase()), data, fresh: false });
    player.seek(d.cues[0].start + 400);
    if (isMobile()) closeSheets();
    return d;
  },
  async openBilingual() {
    const { title, data } = await sampleData('travel', LANG, LANG === 'en' ? 'es' : 'en');
    const d = newDoc({ name: title, data, view: 'translate', fresh: false }); player.seek(d.cues[0].start + 400); return d;
  },
  onTime: () => { if (state.tap) tapTick(); },
});

// ─── Tap along: hold a key while a line is spoken ─────────────────────────────

let tap = null;
function startTap() {
  const d = doc(); if (!d?.cues.length) { toast(t('Write or paste the text first.'), { kind: 'warn' }); return; }
  setView('edit');
  const first = d.sel.size === 1 && d.index > 0 ? d.index : 0;
  tap = { i: first, down: null, key: `tap${Date.now()}` }; state.tap = true;
  document.body.classList.add('tapping');
  const hold = el('button.btn.primary.lg', { type: 'button' }, t('Hold while it is spoken'));
  hold.addEventListener('pointerdown', e => { e.preventDefault(); hold.setPointerCapture(e.pointerId); tapDown(); }); for (const ev of ['pointerup', 'pointercancel']) hold.addEventListener(ev, tapUp);
  viewer.tapBar.replaceChildren(el('p.tap-now'), el('div.row.center', hold, el('button.btn.lg', { type: 'button', onclick: stopTap }, t('Done'))), el('p.field-hint', t('Or hold the space bar. Backspace goes back one line.')));
  d.select(d.cues[first].id); player.seek(Math.max(0, first ? d.cues[first - 1].end : 0)); player.play(); showTap(); viewer.size();
}
function showTap() { const d = doc(), c = d?.cues[tap?.i], n = viewer.tapBar.querySelector('.tap-now'); if (n) n.replaceChildren(el('small', `${Math.min(tap.i + 1, d.cues.length)} / ${d.cues.length}`), c ? plain(c.text).replace(/\n/g, ' ') : t('All lines have their time.')); }
function setTap(start, end) {
  const d = doc(), c = d.cues[tap.i];
  d.change('Tap along', x => {
    const list = [...x.cues]; list[tap.i] = { ...c, start, end };
    // What comes later and has no time of its own yet moves out of the way
    const next = list[tap.i + 1]; if (next && next.start < end + x.limits.gap) { const by = end + x.limits.gap - next.start; for (let i = tap.i + 1; i < list.length; i++) list[i] = { ...list[i], start: list[i].start + by, end: list[i].end + by }; }
    x.cues = list;
  }, { merge: tap.key });
}
function tapDown() { if (!tap || tap.down != null || !doc().cues[tap.i]) return; if (!player.playing) player.play(); tap.down = Math.round(player.time); doc().select(doc().cues[tap.i].id); tapTick(); viewer.tapBar.classList.add('down'); }
let ticking = false; // changing the document moves the playhead display, which calls tapTick again
function tapTick() { if (ticking || tap?.down == null || !doc().cues[tap.i]) return; ticking = true; try { setTap(tap.down, Math.max(tap.down + 200, Math.round(player.time))); } finally { ticking = false; } }
function tapUp() { if (!tap || tap.down == null) return; tapTick(); tap.down = null; tap.i++; viewer.tapBar.classList.remove('down'); showTap(); if (tap.i >= doc().cues.length) { stopTap(); toast(t('All lines have their time.'), { kind: 'success' }); } }
function tapBack() { if (!tap || !tap.i) return; tap.down = null; tap.i--; const c = doc().cues[tap.i]; doc().select(c.id); player.seek(Math.max(0, c.start - 1500)); player.play(); showTap(); }
function stopTap() { if (!tap) return; tap = null; state.tap = false; document.body.classList.remove('tapping'); viewer.tapBar.replaceChildren(); player.pause(); viewer.size(); }

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() {
  const label = doc()?.undo();
  if (label) toastStatus(t('Undo: {what}', { what: t(label) }));
}
function redo() {
  const label = doc()?.redo();
  if (label) toastStatus(t('Redo: {what}', { what: t(label) }));
}

let statusTimer = 0;
function toastStatus(text) {
  const s = $('#statusMsg');
  if (!s) return;
  s.textContent = text;
  s.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => s.classList.remove('show'), 2500);
}


// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active, noCue = () => !state.active?.cur;

function exportItems() {
  return [
    { label: 'Export subtitles…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool(), disabled: noDoc },
    '-',
    { label: 'SubRip (.srt)', icon: 'fileText', action: () => tools.quickExport('srt'), disabled: noDoc },
    { label: 'WebVTT (.vtt)', icon: 'fileText', action: () => tools.quickExport('vtt'), disabled: noDoc },
    { label: 'Text without times (.txt)', icon: 'fileText', action: () => tools.quickExport('txt'), disabled: noDoc },
    '-',
    { label: 'Video with subtitles…', icon: 'film', action: () => tools.burnTool(), disabled: noDoc },
  ];
}
const viewItems = () => VIEWS.map((v, i) => ({ label: VIEW_INFO[v][1], icon: VIEW_INFO[v][0], key: String(i + 1), checked: () => state.view === v, action: () => setView(v), disabled: noDoc }));
const cueItems = () => [
  { label: 'Play only this subtitle', icon: 'play', action: actions.playCue, disabled: noCue },
  { label: 'Add subtitle', icon: 'plus', key: 'Insert', action: actions.addCue, disabled: noDoc },
  { label: 'Split', icon: 'split', key: 'S', action: () => actions.split(), disabled: noCue },
  { label: 'Join', icon: 'merge', key: 'J', action: actions.join, disabled: noCue },
  { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate, disabled: noCue },
  '-',
  { label: 'Bold', icon: 'bold', key: 'Mod+B', action: () => actions.format('b'), disabled: noCue },
  { label: 'Italic', icon: 'italic', key: 'Mod+I', action: () => actions.format('i'), disabled: noCue },
  '-',
  { label: 'Starts at the playhead', icon: 'clock', key: 'Alt+[', action: () => actions.setTime('start', player.time), disabled: noCue },
  { label: 'Ends at the playhead', key: 'Alt+]', action: () => actions.setTime('end', player.time), disabled: noCue },
  { label: 'Move all so that this one starts now', key: 'P', action: () => tools.pin(Math.round(player.time)), disabled: noCue },
  '-',
  { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.remove, disabled: noCue },
];

function menus() {
  const d = state.active;
  return [
    ['File', [
      { label: 'New subtitles', icon: 'filePlus', key: 'Mod+Alt+N', action: () => newDoc() },
      { label: 'Subtitles from a text…', icon: 'fileText', action: () => tools.textTool({ fresh: true }) },
      { label: 'Samples and templates', icon: 'template', action: () => { if (!d) $('#start .start-samples')?.scrollIntoView({ behavior: 'smooth' }); else showPanel('samples'); } },
      '-',
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      { label: d?.media ? 'Change video or sound…' : 'Add video or sound…', icon: 'film', action: openMedia },
      ...(d?.media ? [{ label: 'Remove video or sound', action: removeMedia }] : []),
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: () => saveAs(), disabled: noDoc },
      { label: 'Export', icon: 'exportFile', disabled: noDoc, submenu: exportItems() },
      ...pdfPrintItems(),
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Find and replace', icon: 'search', key: 'Mod+F', action: openFind, disabled: noDoc },
      { label: 'Select all', key: 'Mod+A', action: () => state.active.selectAll(), disabled: noDoc },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      ...viewItems(),
      '-',
      { label: 'Sidebar', icon: 'panelLeft', key: 'F4', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Properties panel', icon: 'panelRight', key: 'F6', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      '-',
      { label: 'Theme', icon: 'palette', submenu: [
        { label: 'Light', checked: () => getTheme() === 'light', action: () => applyTheme('light') },
        { label: 'Dark', checked: () => getTheme() === 'dark', action: () => applyTheme('dark') },
        { label: 'Same as system', checked: () => getTheme() === 'system', action: () => applyTheme('system') },
      ] },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Subtitle', cueItems()],
    ['Times', [
      { label: 'Shift times…', icon: 'clock', key: 'Mod+Shift+T', action: tools.shiftTool, disabled: noDoc },
      { label: 'Stretch to fit…', icon: 'sync', action: tools.syncTool, disabled: noDoc },
      { label: 'Change frame rate…', icon: 'film', action: tools.rateTool, disabled: noDoc },
      { label: 'Tap along', icon: 'tap', key: 'T', action: startTap, disabled: noDoc },
      '-',
      { label: 'Add another file…', icon: 'merge', action: tools.joinTool, disabled: noDoc },
      { label: 'Divide into two files…', icon: 'scissors', action: tools.cutTool, disabled: noDoc },
    ]],
    ['Tools', [
      { label: 'Subtitles from the sound…', icon: 'mic', action: () => tools.speechTool(), disabled: noDoc },
      { label: 'Translate…', icon: 'translate', action: () => tools.translateTool(), disabled: noDoc },
      { label: 'Swap original and translation', icon: 'swap', action: tools.swapTool, disabled: () => !state.active?.translated },
      '-',
      { label: 'Repair everything', icon: 'wand', action: () => tools.fixAll(), disabled: noDoc },
      { label: 'Clean up…', icon: 'broom', action: tools.cleanTool, disabled: noDoc },
      { label: 'Join short ones', action: tools.mergeTool, disabled: noDoc },
      { label: 'Wrap lines evenly', action: tools.wrapTool, disabled: noDoc },
      { label: 'Letters look wrong…', icon: 'font', action: tools.encodingTool, disabled: () => !state.active?.bytes },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Subtitle Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}
function openFind() { showPanel('find'); setTimeout(() => { sidebar.q.focus(); sidebar.q.select(); }, 60); }

function showPanel(tab) {
  sidebar.show(tab);
  if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); }
}

function buildMenubar() {
  const mb = $('#menuBtn');
  if (!mb.firstChild) {
    mb.innerHTML = icon('menu', 20);
    mb.setAttribute('aria-label', t('Menu'));
    mb.addEventListener('click', () => {
      closeSheets();
      const r = mb.getBoundingClientRect();
      showMenu(menus().map(([label, items]) => ({ label, submenu: items })), r.left, r.bottom + 2);
    });
  }
  const bar = $('#menubar');
  bar.replaceChildren(...menus().map(([label], k) => {
    const b = el('button.menubar-item', { role: 'menuitem', 'data-menu-trigger': '' }, t(label));
    const open = () => {
      const r = b.getBoundingClientRect();
      bar.querySelectorAll('.open').forEach(n => n.classList.remove('open'));
      showMenu(menus()[k][1], r.left, r.bottom + 2, { onClose: () => b.classList.remove('open') });
      b.classList.add('open');
    };
    b.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (b.classList.contains('open')) { closeMenus(); return; }
      open();
    });
    b.addEventListener('pointerenter', () => { if (bar.querySelector('.open') && !b.classList.contains('open')) open(); });
    return b;
  }));
}


// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'new', icon: 'filePlus', tip: 'New subtitles', key: 'Mod+Alt+N', run: () => newDoc(), always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  ...VIEWS.map((v, i) => ({ id: `view-${v}`, icon: VIEW_INFO[v][0], tip: VIEW_INFO[v][1], label: VIEW_INFO[v][1], key: String(i + 1), run: () => setView(v) })),
  '|',
  { id: 'add', icon: 'plus', tip: 'Add subtitle', key: 'Insert', run: () => actions.addCue() },
  { id: 'split', icon: 'split', tip: 'Split', key: 'S', run: () => actions.split() },
  { id: 'merge', icon: 'merge', tip: 'Join', key: 'J', run: () => actions.join() },
  '|',
  { id: 'shift', icon: 'clock', tip: 'Shift times…', key: 'Mod+Shift+T', run: () => tools.shiftTool() },
  { id: 'tap', icon: 'tap', tip: 'Tap along', key: 'T', run: () => (state.tap ? stopTap() : startTap()) },
  { id: 'speech', icon: 'mic', tip: 'Subtitles from the sound…', run: () => tools.speechTool() },
  '~',
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: toggleInspector },
];

function buildToolbar() {
  const nodes = TOOLBAR.map(item => {
    if (item === '|') return el('div.tb-sep');
    if (item === '~') return el('div.grow');
    if (item === '|m') return el('div.tb-sep.m-only.m-first');
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id, always: item.always ? '1' : '' }, html: icon(item.icon, 20) });
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    b.addEventListener('click', () => { if (state.active || item.always || item.mobile) item.run(); });
    return b;
  });
  $('#toolbar').replaceChildren(...nodes);
  updateToolbar();
}

function updateToolbar() {
  const d = state.active, cl = document.body.classList;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const id = b.dataset.id;
    b.disabled = !d && !b.dataset.always;
    if (id.startsWith('view-')) { const on_ = !!d && id === `view-${state.view}`; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); }
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'sidebar') { b.disabled = false; b.classList.toggle('on', cl.contains('side-open')); }
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? cl.contains('insp-open') : !cl.contains('insp-collapsed'));
  }
}

on('view', () => { updateToolbar(); renderStatus(); });
on('colormenu', ({ x, y }) => showMenu(colorItems(), x, y));

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  $('#statusbar').replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')));
}

function renderStatus() {
  const d = state.active, info = $('#sbInfo');
  if (!info) return;
  info.textContent = d ? [d.cues.length === 1 ? t('1 subtitle') : t('{n} subtitles', { n: d.cues.length }), d.cues.length ? clock(d.end, 0) : '', d.sel.size > 1 ? t('{n} selected', { n: d.sel.size }) : '', d.native || d.format === 'project' ? '' : d.format.toUpperCase(), d.media?.file.name].filter(Boolean).join(' · ') : '';
}

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'problems');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'problems'); else sidebar.show(null);
}

function toggleInspector() {
  if (isMobile()) {
    const open = !document.body.classList.contains('insp-open');
    document.body.classList.remove('side-open');
    document.body.classList.toggle('insp-open', open);
    updateToolbar();
    return;
  }
  document.body.classList.toggle('insp-collapsed');
  prefs('inspector', !document.body.classList.contains('insp-collapsed'));
  updateToolbar();
  emit('layout');
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
}

function applyTheme(theme) {
  setTheme(theme);
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const btn = $('#themeBtn');
  if (btn) { btn.innerHTML = icon(dark ? 'sun' : 'moon', 16); btn.dataset.tip = dark ? 'Light mode' : 'Dark mode'; }
}
onThemeChange(applyTheme);
$('#themeBtn').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

// Sidebar splitter
(() => {
  const split = $('#sideSplitter');
  const saved = prefs('sideWidth');
  if (saved) document.documentElement.style.setProperty('--side-w', `${saved}px`);
  split.addEventListener('pointerdown', e => {
    e.preventDefault();
    split.setPointerCapture(e.pointerId);
    const panel = $('#sidePanel');
    const start = panel.getBoundingClientRect().width, sx = e.clientX;
    const mv = ev => { const w = Math.max(220, Math.min(480, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();


// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Writing', [['Enter', 'New line'], ['Mod+Enter', 'Next subtitle, or a new one'], ['Mod+Shift+Enter', 'Split at the cursor'], ['Alt+↑ ↓', 'Previous or next subtitle'], ['Mod+B', 'Bold'], ['Mod+I', 'Italic'], ['Esc', 'Stop writing'], ['Mod+F', 'Find and replace']]],
    ['Playing and times', [['Space', 'Play or pause'], ['← →', 'One second back or forward'], ['↑ ↓', 'Previous or next subtitle'], ['R', 'Play only this subtitle'], ['Alt+[', 'Starts at the playhead'], ['Alt+]', 'Ends at the playhead'], ['P', 'Move all so that this one starts now'], ['T', 'Tap along'], ['S', 'Split'], ['J', 'Join'], ['Insert', 'Add subtitle'], ['Delete', 'Delete']]],
    ['File and view', [['Mod+Alt+N', 'New subtitles'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ...VIEWS.map((v, i) => [String(i + 1), VIEW_INFO[v][1]]), ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 820, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Subtitle Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP),
      el('p', t('Write, repair, time and translate subtitles, entirely in your browser. Videos and texts stay on this computer.')),
      el('p.muted', t('Built with Mediabunny for videos and Whisper for speech. Works offline once loaded.'))),
  });
}

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];

function recentMenuItems() {
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'file', action: () => openRecent(r) }));
}

async function openRecent(r) {
  try {
    if (r.handle) {
      if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
        const res = await r.handle.requestPermission?.({ mode: 'readwrite' });
        if (res !== 'granted' && (await r.handle.requestPermission?.({ mode: 'read' })) !== 'granted') return;
      }
      return openFile(await r.handle.getFile(), { handle: r.handle, recentId: r.id });
    }
    if (r.bytes) return openFile(new File([r.bytes], r.name, { type: 'text/plain' }), { recentId: r.id });
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  } catch (err) {
    console.warn(err);
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  }
}

const thumbTimers = new Map();
function scheduleRecentThumb(d, delay = 2500) {
  if (!d.recentId) return;
  clearTimeout(thumbTimers.get(d.id));
  thumbTimers.set(d.id, setTimeout(async () => recent.setThumb(d.recentId, await thumb(d), 1), delay));
}

/** Files chosen for a task, or what is open already. */
async function withFile(next) { const d = await openDialog(); if (d && d === state.active) next?.(d); return d; }
/** Start-screen tasks; also reachable as ?task=<id>. */
const TASKS = {
  write: () => { newDoc(); setTimeout(() => actions.addAt(0), 40); },
  fix: () => withFile(() => showPanel('problems')),
  shift: () => withFile(() => tools.shiftTool()),
  text: () => tools.textTool({ fresh: true }),
  speech: async () => { if (await openMedia()) tools.speechTool(); },
  translate: () => withFile(() => { setView('translate'); tools.translateTool(); }),
  burn: () => withFile(d => { if (!d.media || !d.cues.length) { toast(t(d.media ? 'Now open the subtitles for this video.' : 'Now add the video for these subtitles.'), { timeout: 7000, action: { label: t('Choose…'), run: async () => { await (d.media ? openIntoMedia() : openMedia()); tools.burnTool(); } } }); setView('look'); } else tools.burnTool(); }),
  style: async () => { await actions.openSample('tips'); setView('look'); showPanel('styles'); },
  samples: () => $('#start .start-samples')?.scrollIntoView(),
};
/** A subtitle file for the video that is already open. */
async function openIntoMedia() {
  const [f] = await pick({ accept: SUB_ACCEPT }); if (!f) return;
  const empty = state.active, doc_ = await openFile(f); if (!doc_ || doc_ === empty || !empty.media) return;
  await useMedia(empty.media.file); if (!empty.cues.length) closeDoc(empty, { force: true });
}

async function renderStart() {
  const lost = await keeper.list();
  recentCache = await recent.list();
  const start = $('#start');
  if (state.active) return;
  const card = (id, ic, title, desc) => el('button.start-card', { onclick: TASKS[id], dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('subtitles', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', new Date(r.date).toLocaleDateString(LANG)),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  const samples = el('div.start-pals');
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Write, repair, time and translate subtitles. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('subtitles', 34) }),
      el('div.sd-title', t('Drop subtitles or a video here')),
      el('div.sd-sub', t('or')),
      el('div.row.center',
        el('button.btn.primary.lg', { onclick: openDialog }, t('Open…')),
        el('button.btn.lg', { onclick: TASKS.write }, t('New subtitles'))),
      el('div.sd-keys', 'SRT · VTT · ASS · SBV · SUB · LRC · TTML · TXT')),
    keeper.section(lost, { t, title: 'Unsaved subtitles from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('subtitles', 32), close: icon('close', 12) }),
    el('div.start-grid',
      card('fix', 'wand', 'Repair subtitles', 'Finds overlaps, long lines and texts that are too fast'),
      card('shift', 'clock', 'Shift times', 'When the subtitles come too early or too late'),
      card('translate', 'translate', 'Translate', 'Original and translation side by side'),
      card('speech', 'mic', 'Subtitles from the sound', 'Recognises the speech in your video'),
      card('text', 'fileText', 'Subtitles from a text', 'Paste the text and tap along to set the times'),
      card('burn', 'film', 'Subtitles into a video', 'A new video with the subtitles in the picture'),
      card('style', 'palette', 'Style for Reels', '32 looks, also word by word'),
      card('write', 'plus', 'Write from scratch', 'With or without a video')),
    el('div.start-samples', el('div.start-h', el('span', t('Start with a sample or template'))), samples),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent subtitles')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your videos and subtitles never leave this device: no upload, no account, works offline.'), checkNote()),
  ));
  const texts = await sampleTexts(LANG);
  for (const s of SAMPLES) samples.append(await sampleCard(s, texts, () => actions.openSample(s.id)));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t('Drop subtitles, a video or sound'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    // Ask for all handles at once: the list is empty after the first wait.
    const handles = await Promise.all([...(e.dataTransfer.items || [])].filter(i => i.kind === 'file').map(i => i.getAsFileSystemHandle?.().catch(() => null) ?? null));
    openFiles(files, handles.length === files.length ? handles : []);
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(TEXTAREA|SELECT)$/.test(n.tagName) || (n.tagName === 'INPUT' && !/^(range|checkbox|radio|color)$/.test(n.type)));

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;
  const d = state.active;
  if (state.tap && !mod) {
    if (e.key === ' ') { e.preventDefault(); if (!e.repeat) tapDown(); return; }
    if (e.key === 'Backspace') { e.preventDefault(); tapBack(); return; }
    if (e.key === 'Escape') { stopTap(); return; }
  }
  if (mod && !e.altKey) {
    if (k === 't' && e.shiftKey && d) { e.preventDefault(); tools.shiftTool(); return; }
    const handled = { o: openDialog, s: () => (e.shiftKey ? saveAs() : save()), e: () => d && tools.exportTool(), f: () => d && openFind(), w: isMac ? () => d && closeDoc(d) : null }[k];
    if (handled) { e.preventDefault(); handled(); return; }
    if (typing) return;
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (k === 'y') { e.preventDefault(); redo(); return; }
    if (!d) return;
    if (k === 'd') { e.preventDefault(); actions.duplicate(); return; }
    if (k === 'a') { e.preventDefault(); d.selectAll(); return; }
    if (/^[biu]$/.test(k)) { e.preventDefault(); actions.format(k); return; }
    if (e.key === 'F4' && !isMac) { e.preventDefault(); closeDoc(d); }
    return;
  }
  if (mod && e.altKey && e.code === 'KeyN') { e.preventDefault(); newDoc(); return; }
  if (e.altKey && d?.cur && /^Bracket(Left|Right)$/.test(e.code)) { e.preventDefault(); actions.setTime(e.code === 'BracketLeft' ? 'start' : 'end', player.time); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (typing || mod || e.altKey) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (!d) return;
  if (e.key === ' ' && !/^(BUTTON|INPUT|A)$/.test(e.target.tagName)) { e.preventDefault(); if (!e.repeat) player.toggle(); return; }
  if (e.target.type === 'range') return;
  if (/^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); player.seek(player.time + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 100 : 1000)); return; }
  if (/^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); const dir = e.key === 'ArrowUp' ? -1 : 1; if (e.shiftKey) { const c = d.cues[d.index + dir]; if (c) d.select(c.id, { add: true }); } else actions.step(dir); return; }
  const run = { Delete: actions.remove, Backspace: actions.remove, Insert: actions.addCue, Enter: () => viewer.focus(state.view === 'translate' ? 'tr' : 'text') }[e.key]
    || { s: () => actions.split(), j: actions.join, r: actions.playCue, t: startTap, p: () => tools.pin(Math.round(player.time)), 1: () => setView('edit'), 2: () => setView('translate'), 3: () => setView('look') }[k];
  if (run && !/^(BUTTON|A)$/.test(e.key === 'Enter' ? e.target.tagName : '')) { e.preventDefault(); run(); }
});
document.addEventListener('keyup', e => { if (state.tap && e.key === ' ') { e.preventDefault(); tapUp(); } });

// Pasted subtitles open in a new tab; pasted text asks first how it should be divided.
document.addEventListener('paste', e => {
  if (isTyping(e.target) || document.querySelector('.backdrop.show')) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => isSub(f) || isMedia(f));
  if (files.length) { e.preventDefault(); openFiles(files); return; }
  const text = e.clipboardData?.getData('text/plain') || ''; if (!text.trim()) return;
  e.preventDefault();
  const res = parse(text);
  if (res.format === 'txt') { tools.textTool({ fresh: !state.active }); const b = document.querySelector('#pasteText'); if (b) { b.value = text; b.dispatchEvent(new Event('input')); } } else if (res.cues.length) newDoc({ name: t('Pasted subtitles'), data: { ...res, style: res.look } });
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty && (d.canUndo || d.fresh))) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    for (const handle of params.files || []) await openFile(await handle.getFile(), { handle });
  });
}

if ('serviceWorker' in navigator && location.protocol !== 'file:' && !navigator.webdriver) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ─── Start ────────────────────────────────────────────────────────────────────

on('view', () => updateToolbar());
buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
buildStatus();
activate(null);

// Shared title-bar Export button (Save as PDF and Print in every app)
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    srt: () => { const x = tools.buildExport('srt'), m = state.active.media; return m ? [{ blob: m.file, name: m.file.name }, x] : x; },
    txt: () => tools.buildExport('txt'),
  },
  enabled: () => !!state.active,
  items: exportItems,
  pages: () => ({ name: stem(state.active.name), text: transcript(state.active) }),
});
const transcript = d => d.cues.filter(c => plain(c.text).trim()).map(c => `${clock(c.start, 0)}  ${plain(c.text).replace(/\n/g, ' ')}${c.tr ? `\n      ${plain(c.tr).replace(/\n/g, ' ')}` : ''}`).join('\n');

// Links: ?task=shift from the start page, ?new=<sample id> from the templates page.
{
  const q = new URLSearchParams(location.search), task = q.get('task'), fresh = q.get('new');
  if (SAMPLES.some(s => s.id === fresh)) actions.openSample(fresh);
  else if (/^(write|text|style)$/.test(task || '')) TASKS[task]();
}

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({
  active: () => state.active,
  tasks: {
    open: files => openFiles(files),
    fix: async files => { await openFiles(files); if (state.active) showPanel('problems'); },
    shift: async files => { await openFiles(files); if (state.active?.cues.length) tools.shiftTool(); },
    convert: async files => { await openFiles(files); if (state.active?.cues.length) tools.exportTool(files.some(f => /\.vtt$/i.test(f.name)) ? 'srt' : 'vtt'); },
    translate: async files => { await openFiles(files); if (state.active?.cues.length) { setView('translate'); tools.translateTool(); } },
    speech: async files => { await openFiles(files); if (state.active?.media) tools.speechTool(); },
    burn: async files => { await openFiles(files); const d = state.active; if (!d) return; setView('look'); if (d.media && d.cues.length) tools.burnTool(); else toast(t(d.media ? 'Now open the subtitles for this video.' : 'Now add the video for these subtitles.'), { timeout: 12000, action: { label: t('Choose…'), run: async () => { await (d.media ? openIntoMedia() : openMedia()); } } }); },
  },
});

// Expose for debugging and tests
window.subtitleStudio = { keeper, state, app, viewer, player, sidebar, inspector, actions, tools, newDoc, openFile, openFiles, openMedia, useMedia, openDialog, save, saveAs, undo, redo, setView, startTap, tapDown, tapUp, stopTap, SAMPLES, ASPECTS };

// The window itself never scrolls
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);
