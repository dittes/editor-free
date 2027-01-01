// tools.js
// Dialogs for work on the whole file: times, cleaning, joining, translating, speech, export.

import { state, prefs, emit } from './store.js';
import { el, dialog, toast, field, selectEl, checkboxEl, segmented, pickFiles, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { parseTime, plain } from './markup.js';
import { CLEAN, cleanUp, mergeShort, fix, problems } from './checks.js';
import { FORMATS, ENCODINGS, decode, parse, fromText, write, balance, restyleASS } from './formats.js';
import { assStyle } from './styles.js';
import { burn, fit, speechSamples } from './media.js';
import { clock, langName } from './viewer.js';
import { LANGS, builtIn, available, translateCues, toCopy, fromPaste, fromFile } from './translate.js';
import { modelReady, languageMenu, downloadNote, writeSubtitles } from '../../shared/speech.js';

let app = null;
export function initTools(a) { app = a; }
const doc = () => state.active;
export const stem = n => n.replace(/\.(srt|vtt|ass|ssa|sbv|sub|lrc|ttml|dfxp|xml|txt|json|csv|subs)$/i, '');
export const safe = s => s.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'subtitles';
const OK = label => [{ label: 'Cancel', value: null }, { label, value: true, primary: true }];
const timeField = (label, value) => { const n = el('input.input.mono', { type: 'text', value, spellcheck: 'false', placeholder: '0:00.000' }), f = field(label, n); f.input = n; return f; };
/** "+1.5", "-0:02.300" or "900" ms → ms */
const offset = s => { const m = /^\s*([+\-−]?)\s*(.+?)\s*$/.exec(s); if (!m) return null; const v = /:/.test(m[2]) ? parseTime(m[2]) : parseFloat(m[2].replace(',', '.')) * 1000; return Number.isFinite(v) ? (m[1] && m[1] !== '+' ? -v : v) : null; };

/** The window with a bar and a Cancel button. fn(set, signal) → result, null when cancelled. */
async function work(label, fn) {
  const ctrl = new AbortController(), text = el('div.progress-label', t(label)), fill = el('div.progress-fill'), bar = el('div.progress-bar', fill), pct = el('span.progress-pct');
  const node = el('div.backdrop.show.progress-backdrop', el('div.progress-box.speech-box', el('div.spinner'), text, bar, pct, el('button.btn', { type: 'button', onclick: () => ctrl.abort() }, t('Cancel'))));
  document.body.append(node);
  try { return await fn((v, l) => { if (l) text.textContent = t(l); fill.style.width = `${Math.round(v * 100)}%`; bar.classList.toggle('determinate', v > 0); pct.textContent = v > 0 ? `${Math.round(v * 100)} %` : ''; }, ctrl.signal); } catch (err) {
    if (err?.name === 'AbortError' || ctrl.signal.aborted) { toast(t('Cancelled'), { kind: 'warn' }); return null; }
    throw err;
  } finally { node.remove(); }
}

// ─── Times ────────────────────────────────────────────────────────────────────

export async function shiftTool() {
  const d = doc(); if (!d) return;
  const n = el('input.input.mono', { type: 'text', id: 'shiftBy', value: '+1.000', spellcheck: 'false' }), note = el('p.field-hint');
  const scope = d.sel.size > 1 ? 'sel' : 'all', which = segmented([['all', 'All'], ['from', 'From the selected one on'], ['sel', 'Only the selected']], scope, v => { pick = v; show(); });
  let pick = scope;
  const ids = () => (pick === 'all' ? null : pick === 'sel' ? new Set(d.sel) : new Set(d.cues.slice(Math.max(0, d.index)).map(c => c.id)));
  const show = () => { const v = offset(n.value), set = ids(), c = set ? d.cues.find(x => set.has(x.id)) : d.cues[0]; note.textContent = v == null ? t('Enter seconds, e.g. 1.5 or -0.3') : c ? t('The first one moves from {a} to {b}.', { a: clock(c.start), b: clock(Math.max(0, c.start + v)) }) : ''; };
  n.addEventListener('input', show); show();
  const quick = el('div.row.wrap', ...[-1, -0.5, -0.1, 0.1, 0.5, 1].map(v => el('button.chip', { type: 'button', onclick: () => { n.value = `${v > 0 ? '+' : ''}${v.toFixed(3)}`; show(); } }, `${v > 0 ? '+' : '−'}${Math.abs(v)} s`)));
  if (!(await dialog({ title: 'Shift times', width: 440, body: el('div.stack', field('Seconds (minus is earlier)', n), quick, which, note), buttons: OK('Shift times'), validate: () => offset(n.value) != null }))) return;
  const by = offset(n.value), set = ids();
  // Nothing may start before zero, or the distances would be lost
  const first = Math.min(...d.cues.filter(c => !set || set.has(c.id)).map(c => c.start)), real = Math.max(by, -first);
  d.change('Shift times', x => x.retime(ms => ms + real, set));
  if (real !== by) toast(t('Moved by {s} s only, because the first subtitle is then at zero.', { s: (real / 1000).toFixed(2) }), { kind: 'warn', timeout: 5000 });
}

const linear = (a, b) => ms => b.to + (ms - b.from) * (b.to - a.to) / (b.from - a.from);
export async function syncTool() {
  const d = doc(); if (!d || d.cues.length < 2) { toast(t('This needs at least two subtitles.'), { kind: 'warn' }); return; }
  const opts = d.cues.map((c, i) => [i, `${i + 1} · ${plain(c.text).replace(/\n/g, ' ').slice(0, 46)}`]);
  const line = (title, i) => { const sel = el('select.input', opts.map(([v, l]) => el('option', { value: v, selected: v === i }, l))), n = el('input.input.mono', { type: 'text', value: clock(d.cues[i].start), spellcheck: 'false' }); sel.addEventListener('change', () => { n.value = clock(d.cues[sel.value].start); }); return { sel, n, node: el('fieldset.sync-pt', el('legend', t(title)), field('Subtitle', sel), field('Should start at', n)) }; };
  const a = line('Near the beginning', 0), b = line('Near the end', d.cues.length - 1), err = el('p.error-text', { hidden: true });
  const ok = await dialog({ title: 'Stretch to fit', width: 520, body: el('div.stack', el('p.dlg-text', t('For subtitles that drift further and further away. Say when two of them should really start; everything in between follows.')), a.node, b.node, el('p.field-hint', t('Quicker: play the video, select a subtitle and press P the moment it should start. Do it again near the end.')), err), buttons: OK('Apply'),
    validate: () => { const x = parseTime(a.n.value), y = parseTime(b.n.value), good = x != null && y != null && +a.sel.value < +b.sel.value && x < y; err.hidden = good; err.textContent = t('The second subtitle has to come after the first one, in the list and in time.'); return good; } });
  if (!ok) return;
  const f = linear({ from: d.cues[a.sel.value].start, to: parseTime(a.n.value) }, { from: d.cues[b.sel.value].start, to: parseTime(b.n.value) });
  d.change('Stretch to fit', x => x.retime(f));
}
/** P: this subtitle starts now. The first time everything moves, the second time everything stretches. */
export function pin(now) {
  const d = doc(), c = d?.current; if (!c) return;
  const old = d.pins?.find(p => p.id !== c.id), o = old && d.cues.find(x => x.id === old.id);
  if (o && Math.abs(o.start - old.ms) < 2 && Math.sign(o.start - c.start) === Math.sign(o.start - now)) {
    d.change('Stretch to fit', x => x.retime(linear({ from: o.start, to: o.start }, { from: c.start, to: now })));
    toast(t('Stretched between both points. Everything should fit now.'), { kind: 'success', timeout: 5000 });
    d.pins = [old, { id: c.id, ms: now }];
  } else {
    const by = Math.max(now - c.start, -Math.min(...d.cues.map(x => x.start)));
    d.change('Shift times', x => x.retime(ms => ms + by));
    d.pins = [{ id: c.id, ms: c.start + by }];
    toast(t('Everything moved by {s} s. If it drifts later on, press P again near the end.', { s: `${by >= 0 ? '+' : '−'}${Math.abs(by / 1000).toFixed(2)}` }), { kind: 'success', timeout: 6000 });
  }
}

export async function rateTool() {
  const d = doc(); if (!d) return;
  const rates = [['23.976', '23.976'], ['24', '24'], ['25', '25'], ['29.97', '29.97'], ['30', '30']], a = selectEl(rates, '23.976'), b = selectEl(rates, '25'), note = el('p.field-hint');
  const show = () => { note.textContent = t('The end moves from {a} to {b}.', { a: clock(d.end), b: clock(d.end * a.value / b.value) }); }; a.onchange = b.onchange = show; show();
  if (!(await dialog({ title: 'Change frame rate', width: 400, body: el('div.stack', el('p.dlg-text', t('For subtitles made for another version of the film, for example cinema and television.')), el('div.row', field('Made for', a), field('Your video', b)), note), buttons: OK('Apply') }))) return;
  const k = a.value / b.value; if (k !== 1) d.change('Change frame rate', x => x.retime(ms => ms * k));
}

// ─── Text ─────────────────────────────────────────────────────────────────────

export async function cleanTool() {
  const d = doc(); if (!d) return;
  const was = prefs('clean') || ['spaces', 'ads'], boxes = Object.entries(CLEAN).map(([k, [label]]) => { const b = checkboxEl(label, was.includes(k), () => show()); b.key = k; return b; }), note = el('p.field-hint'), list = el('div.clean-prev');
  const picked = () => boxes.filter(b => b.input.checked).map(b => b.key);
  const show = () => {
    const res = new Map(cleanUp(d.cues, picked()).map(c => [c.id, c])), changed = d.cues.filter(c => res.get(c.id) !== c), gone = changed.filter(c => !res.has(c.id)).length;
    note.textContent = t('{n} subtitles change, {m} of them are removed.', { n: changed.length, m: gone });
    list.replaceChildren(...changed.slice(0, 40).map(c => el('div', el('del', plain(c.text).replace(/\n/g, ' ')), res.has(c.id) ? el('ins', plain(res.get(c.id).text).replace(/\n/g, ' ')) : null)));
  };
  show();
  if (!(await dialog({ title: 'Clean up', width: 560, body: el('div.stack', el('div.stack.tight', ...boxes), note, list), buttons: OK('Clean up') }))) return;
  prefs('clean', picked()); d.change('Clean up', x => { x.cues = cleanUp(x.cues, picked()); });
}
export function mergeTool() {
  const d = doc(); if (!d) return; const n = d.cues.length;
  d.change('Join short ones', x => { x.cues = mergeShort(x.cues, x.limits); });
  toast(n === d.cues.length ? t('No short subtitles that belong together.') : t('{n} subtitles joined with their neighbour', { n: n - d.cues.length }), { kind: n === d.cues.length ? 'info' : 'success' });
}
export function wrapTool() { doc()?.change('Wrap lines evenly', x => { x.cues = x.cues.map(c => { const text = balance(c.text, x.limits.line), tr = c.tr && balance(c.tr, x.limits.line); return text === c.text && tr === c.tr ? c : { ...c, text, tr }; }); }); }
export function fixAll(kinds, only) {
  const d = doc(); if (!d) return;
  const count = () => [...problems(d.cues, d.limits).values()].reduce((n, l) => n + l.length, 0), a = count();
  d.change('Repair', x => {
    if (!only) { x.cues = fix(x.cues, x.limits, kinds || undefined); return; }
    // One subtitle: repair all, but keep only what happened to this one and its neighbours
    const res = new Map(); for (const c of fix(x.cues, x.limits)) res.set(c.id, c);
    const ids = x.cues.map(c => c.id), i = ids.findIndex(id => only.has(id)), near = new Set(ids.slice(Math.max(0, i - 1), i + 1)), out = [];
    const fixed = fix(x.cues, x.limits), known = new Set(ids); let last = null;
    for (const c of fixed) { if (known.has(c.id)) last = c.id; if (near.has(last)) out.push(c); }
    x.cues = [...x.cues.filter(c => !near.has(c.id)), ...out]; x.sort();
  });
  if (only) return;
  const b = count();
  toast(b ? t('{n} problems repaired, {m} are left where there is no room for more time.', { n: Math.max(0, a - b), m: b }) : t('Everything repaired'), { kind: b ? 'info' : 'success', timeout: 5000 });
}

export async function textTool({ fresh = false } = {}) {
  const d = doc(), box = el('textarea.input', { rows: 12, id: 'pasteText', placeholder: t('Paste or write your text here. Each line, or each block after an empty line, becomes a subtitle.') }), note = el('p.field-hint');
  const from = d && !fresh ? app.viewer.player.time : 0;
  const make = () => fromText(box.value, { start: from, cps: Math.min(16, d?.limits.cps || 16), perLine: d?.limits.line || 42, lines: 2 });
  box.addEventListener('input', () => { const c = make(); note.textContent = c.length ? t('{n} subtitles, {s} long', { n: c.length, s: clock(c.at(-1).end - from, 0) }) : ''; });
  if (!(await dialog({ title: 'Subtitles from a text', width: 560, body: el('div.stack', box, note, el('p.field-hint', t('Long parts are divided, the times follow the length of the text. Set them exactly afterwards with “Tap along”.'))), buttons: OK('Create subtitles') }))) return;
  const cues = make(); if (!cues.length) return;
  if (!d || fresh) app.newDoc({ data: { cues } }); else d.change('Add text', x => x.insert(cues));
}

export async function joinTool() {
  const d = doc(); if (!d) return;
  const [f] = await pickFiles({ accept: app.SUB_ACCEPT }); if (!f) return;
  const res = parse(decode(new Uint8Array(await f.arrayBuffer())).text, f.name); if (!res.cues.length) { toast(t('No subtitles found in "{name}".', { name: f.name }), { kind: 'warn' }); return; }
  const n = timeField('The second part starts at', clock(d.media?.duration || d.end));
  if (!(await dialog({ title: 'Add another file', width: 420, body: el('div.stack', el('p.dlg-text', t('{n} subtitles from "{name}" are added at the end.', { n: res.cues.length, name: f.name })), n), buttons: OK('Add'), validate: () => parseTime(n.input.value) != null }))) return;
  const at = parseTime(n.input.value); d.change('Add another file', x => x.insert(res.cues.map(c => ({ ...c, start: c.start + at, end: c.end + at }))));
}
export async function cutTool() {
  const d = doc(); if (!d?.cues.length) return;
  const n = timeField('Divide at', clock(app.viewer.player.time || d.end / 2)), zero = checkboxEl('The second part starts at zero again', true);
  if (!(await dialog({ title: 'Divide into two files', width: 420, body: el('div.stack', n, zero, el('p.field-hint', t('The second part opens in a new tab.'))), buttons: OK('Divide'), validate: () => parseTime(n.input.value) != null }))) return;
  const at = parseTime(n.input.value), b = d.cues.filter(c => c.start >= at), off = zero.input.checked ? at : 0;
  if (!b.length || b.length === d.cues.length) { toast(t('There are no subtitles on one side of this time.'), { kind: 'warn' }); return; }
  const json = d.toJSON(); d.change('Divide into two files', x => x.remove(new Set(b.map(c => c.id))));
  app.newDoc({ name: `${stem(d.name)} 2`, data: { ...json, format: d.format, cues: b.map(c => ({ ...c, start: c.start - off, end: c.end - off })) } });
}

export async function encodingTool() {
  const d = doc(); if (!d?.bytes) { toast(t('This only works for a file that was just opened.'), { kind: 'warn' }); return; }
  const prev = el('pre.enc-prev'), sel = selectEl(ENCODINGS, d.encoding, () => show());
  const read = () => parse(decode(d.bytes, sel.value).text, d.name);
  const show = () => { const c = read().cues, odd = c.filter(x => /[^\x00-\x7f]/.test(x.text)); prev.textContent = (odd.length ? odd : c).slice(0, 8).map(x => plain(x.text)).join('\n'); }; show();
  if (!(await dialog({ title: 'Letters look wrong', width: 480, body: el('div.stack', el('p.dlg-text', t('Older files don’t say which script they use. Choose until the letters look right.')), field('Script', sel), prev), buttons: OK('Use') }))) return;
  const res = read(); d.encoding = sel.value; d.change('Change script', x => { const fresh = res.cues; x.cues = []; x.insert(fresh); });
}

// ─── Speech and translation ───────────────────────────────────────────────────

export async function speechTool() {
  let d = doc();
  if (!d?.media) { if (!(await app.openMedia())) return; d = doc(); }
  if (d.media.peaks === null) { toast(t('There is no sound in this file.'), { kind: 'warn' }); return; }
  const lang = languageMenu(d.setup.lang?.slice(0, 2) || '', null), ready = await modelReady();
  const keep = d.cues.length ? segmented([['replace', 'Replace the subtitles'], ['add', 'Keep them and add']], 'replace', v => { how = v; }) : null; let how = 'replace';
  if (!(await dialog({ title: 'Subtitles from the sound', width: 460, body: el('div.stack', el('p.dlg-text', t('The speech is recognised on this computer. That takes about as long as a part of the video; the tab has to stay open.')), field('Spoken language', lang), keep, ready ? null : downloadNote(icon('download', 18))), buttons: OK('Start') }))) return;
  app.viewer.player.pause();
  const res = await writeSubtitles({ samples: s => speechSamples(d.media, s), language: lang.value, maxChars: d.limits.line * d.limits.lines });
  if (!res?.length) return;
  d.change('Subtitles from the sound', x => { if (how === 'replace') x.cues = []; x.insert(res.map(c => ({ start: c.start * 1000, end: c.end * 1000, text: balance(c.text, x.limits.line) }))); x.cur = x.cues[0].id; x.sel = new Set([x.cur]); if (lang.value) x.setup_({ lang: lang.value }); });
}

export function languageSelect(k, onChange) {
  const d = doc(), names = LANGS.map(c => [c, langName(c)]).sort((a, b) => a[1].localeCompare(b[1])), now = d?.setup[k] || '';
  const s = el('select.input', { 'aria-label': t(k === 'lang' ? 'Original language' : 'Translation language'), dataset: { lang: k } }, el('option', { value: '' }, t(k === 'lang' ? 'Original' : 'Translation')), names.map(([c, n]) => el('option', { value: c }, n)));
  if (now && !LANGS.includes(now)) s.append(el('option', { value: now }, langName(now)));
  s.value = now;
  s.addEventListener('change', () => { d.change('Language', x => x.setup_({ [k]: s.value })); onChange?.(); });
  return s;
}
const putIn = (d, map, label) => d.change(label, x => { x.cues = x.cues.map(c => (map.has(c.id) ? { ...c, tr: map.get(c.id) } : c)); });

export async function translateTool() {
  const d = doc(); if (!d?.cues.length) return;
  const state_ = el('div.tr-auto'), only = checkboxEl('Only what is not translated yet', d.translated), lang = () => [d.setup.lang.split('-')[0], d.setup.trLang.split('-')[0]];
  const box = el('textarea.input', { rows: 5, placeholder: `[1] …\n[2] …`, 'aria-label': t('Paste the translation here') });
  let close = null, way = null;
  const finish = v => { way = v; close?.(v); };
  const auto = el('button.btn.primary', { type: 'button', id: 'trAuto', onclick: () => finish('auto') }, el('span', { html: icon('translate', 15) }), t('Translate automatically'));
  const check = async () => {
    const [a, b] = lang(), s = await available(a, b);
    auto.disabled = s === 'unavailable';
    state_.replaceChildren(el('p.field-hint', t(!builtIn() ? 'This browser has no translator of its own. Chrome and Edge on a computer have one that works without sending the text anywhere.' : !a || !b ? 'Choose both languages first.' : s === 'unavailable' ? 'This browser cannot translate between these two languages.' : s === 'available' ? 'Your browser translates on this computer. The text is not sent anywhere.' : 'Your browser first downloads the two languages from its maker. After that it translates on this computer; the text is not sent anywhere.')));
  };
  const from = languageSelect('lang', check), to = languageSelect('trLang', check); check();
  await dialog({ title: 'Translate', width: 560, onOpen: (n, c) => { close = c; }, buttons: [{ label: 'Close', value: null }], body: el('div.stack',
    el('div.row', field('From', from), field('Into', to)),
    el('section.tr-way', el('h4', t('With the translator of your browser')), state_, only, auto),
    el('section.tr-way', el('h4', t('With another translator or a person')),
      el('p.field-hint', t('Copy the numbered text, have it translated and paste the result here. An online translator sees the text you give it.')),
      el('div.row.wrap', el('button.btn.sm', { type: 'button', id: 'trCopy', onclick: () => app.actions.copy(toCopy(d.cues), t('The text is copied')) }, el('span', { html: icon('copy', 14) }), t('Copy text')), el('button.btn.sm', { type: 'button', onclick: () => finish('file') }, el('span', { html: icon('open', 14) }), t('Load a translated file…'))),
      box, el('button.btn.sm', { type: 'button', id: 'trPaste', onclick: () => { const map = fromPaste(box.value, d.cues, d.limits); if (!map.size) { toast(t('The lines could not be matched. Keep the numbers in brackets.'), { kind: 'warn', timeout: 5000 }); return; } putIn(d, map, 'Translation'); toast(t('{n} of {m} subtitles translated', { n: map.size, m: d.cues.length }), { kind: 'success' }); finish('paste'); } }, t('Put the translation in')))) });
  if (way === 'file') {
    const [f] = await pickFiles({ accept: app.SUB_ACCEPT }); if (!f) return;
    const map = fromFile(parse(decode(new Uint8Array(await f.arrayBuffer())).text, f.name).cues, d.cues);
    putIn(d, map, 'Translation'); toast(t('{n} of {m} subtitles translated', { n: map.size, m: d.cues.length }), { kind: map.size ? 'success' : 'warn' });
  }
  if (way !== 'auto') return;
  const list = only.input.checked ? d.cues.filter(c => !c.tr.trim()) : d.cues, [a, b] = lang();
  if (!list.length) { toast(t('Everything is translated already.')); return; }
  try {
    const done = await work('Preparing the translator…', (set, signal) => translateCues(list, { from: a, to: b, limits: d.limits, signal, onDownload: v => set(v, 'Downloading the languages…'), onPart: (m, v) => set(v, 'Translating…') }));
    if (done) { putIn(d, done, 'Translation'); toast(t('{n} subtitles translated. Please read them through once.', { n: done.size }), { kind: 'success', timeout: 6000 }); }
  } catch (err) { console.warn(err); toast(t('The translation did not work: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); }
}
export function swapTool() { doc()?.change('Swap original and translation', d => { d.cues = d.cues.map(c => ({ ...c, text: c.tr, tr: c.text })); d.setup_({ lang: d.setup.trLang, trLang: d.setup.lang }); }); emit('view', state.view); }

// ─── Export ───────────────────────────────────────────────────────────────────

export const textFile = (d, id, opts = {}) => write({ cues: d.cues, head: d.head, tail: d.tail, ass: id === 'ass' && d.ass ? { ...d.ass, before: restyleASS(d.ass.before, d.cues, d.ass.look, d.style) } : d.ass, format: d.format, title: stem(d.name), lang: d.setup.lang, trLang: d.setup.trLang }, id, { fps: d.fps, style: id === 'ass' ? assStyle(d.style, d.size) : null, ...opts });
export function buildExport(id, opts = {}) {
  const d = doc(), f = FORMATS[id], lang = opts.which === 'tr' ? d.setup.trLang : '';
  return { blob: new Blob([textFile(d, id, opts)], { type: f.mime }), name: `${safe(stem(d.name))}${lang ? `.${lang}` : ''}.${f.ext}` };
}
export const quickExport = id => { if (!doc()) return; const { blob, name } = buildExport(id, { which: app.viewer.which === 'both' ? 'both' : 'text' }); return app.saveFile(blob, name, blob.type); };

export async function exportTool(start) {
  const d = doc(); if (!d) return;
  let id = FORMATS[start] ? start : FORMATS[prefs('exportAs')] ? prefs('exportAs') : 'srt';
  const kinds = el('div.exp-list', { role: 'radiogroup', 'aria-label': t('File type') }, ...Object.entries(FORMATS).map(([k, f]) => el('button', { type: 'button', role: 'radio', dataset: { exp: k }, onclick: () => { id = k; prefs('exportAs', k); refresh(); } }, t(f.label))));
  const which = selectEl([['text', 'Original'], ['tr', 'Translation'], ['both', 'Both, one below the other']], app.viewer.which, () => refresh()), whichF = field('Language', which); whichF.hidden = !d.translated;
  const fps = selectEl([23.976, 24, 25, 29.97, 30].map(v => [v, v]), d.fps, () => refresh()), fpsF = field('Frames per second', fps);
  const names = checkboxEl('With speaker names', false, () => refresh()), crlf = checkboxEl('Windows line endings', !!prefs('crlf'), v => prefs('crlf', v)), bom = checkboxEl('Mark as Unicode (for old players)', !!prefs('bom'), v => prefs('bom', v));
  const note = el('p'), pre = el('pre'), hasNames = d.cues.some(c => /<v[. ]/i.test(c.text));
  const opts = () => ({ which: d.translated ? which.value : 'text', fps: +fps.value, speakers: names.input.checked, crlf: crlf.input.checked, bom: bom.input.checked });
  const refresh = () => {
    for (const b of kinds.children) b.setAttribute('aria-checked', String(b.dataset.exp === id));
    fpsF.hidden = id !== 'sub'; names.hidden = !hasNames || !['srt', 'sbv', 'sub', 'txt', 'ttml'].includes(id);
    note.textContent = t(FORMATS[id].note); pre.textContent = textFile(d, id, { ...opts(), bom: false }).slice(0, 4000);
  };
  refresh();
  const ok = await dialog({ title: 'Export subtitles', width: 780, className: 'exp-dlg', body: el('div.exp', kinds, el('div.exp-main', note, el('div.exp-opts', whichF, fpsF, names), el('div.exp-prev', pre), el('div.row.wrap', crlf, bom))), buttons: [{ label: 'Cancel', value: null }, { label: 'Copy', value: 'copy' }, { label: 'Download', value: 'save', primary: true }] });
  if (ok === 'copy') app.actions.copy(textFile(d, id, { ...opts(), bom: false }), t('The text is copied'));
  if (ok === 'save') { const { blob, name } = buildExport(id, opts()); await app.saveFile(blob, name, blob.type); }
}

export async function burnTool() {
  const d = doc(); if (!d?.cues.length) { toast(t('Write or open subtitles first.'), { kind: 'warn' }); return; }
  if (!('VideoEncoder' in window)) { toast(t('This browser cannot write videos. Use a current Chrome, Edge, Firefox or Safari.'), { kind: 'warn', timeout: 7000 }); return; }
  const film = d.media?.kind === 'video', size = d.size, short = Math.min(...size);
  const sizes = [...new Set([...(film ? [0] : []), ...[2160, 1440, 1080, 720, 480].filter(s => s <= (film ? short - 1 : 1080))])].map(s => { const [w, h] = fit(size, s); return [s, s ? `${s}p (${w} × ${h})` : t('Like the video ({w} × {h})', { w, h })]; });
  const s = selectEl(sizes, sizes[0][0]), type = selectEl([['mp4', 'MP4'], ['webm', 'WebM']], 'mp4'), q = selectEl([['high', 'High'], ['medium', 'Medium, smaller file']], 'high');
  const which = selectEl([['text', 'Original'], ['tr', 'Translation'], ['both', 'Both, one below the other']], app.viewer.which), whichF = field('Language', which); whichF.hidden = !d.translated;
  const ok = await dialog({ title: 'Video with subtitles', width: 440, body: el('div.stack', el('p.dlg-text', t(film ? 'The subtitles are drawn into the picture, exactly as in the preview. They are then visible everywhere, but can no longer be switched off.' : 'There is no video, so the subtitles appear on the drawn background, with your sound if you added some.')), el('div.row', field('File type', type), field('Size', s)), field('Quality', q), whichF, el('p.field-hint', t('The tab has to stay open while the video is written.'))), buttons: OK('Create video') });
  if (!ok) return;
  const name = `${safe(stem(d.name))}-${t('subtitled')}.${type.value}`;
  let handle = null, target = null;
  if (window.showSaveFilePicker) { try { handle = await showSaveFilePicker({ suggestedName: name, types: [{ accept: { [`video/${type.value}`]: [`.${type.value}`] } }] }); target = await handle.createWritable(); } catch (err) { if (err.name === 'AbortError') return; handle = null; } }
  app.viewer.player.pause();
  try {
    const res = await work('Writing the video…', (set, signal) => burn(d, { format: type.value, short: +s.value, which: d.translated ? which.value : 'text', quality: q.value, target, signal, onProgress: v => set(v) }));
    if (res === null) { await target?.abort?.().catch(() => {}); return; }
    if (handle) { const f = await handle.getFile().catch(() => null); if (f?.size) toast(t('Saved as {name}', { name: `${handle.name} (${formatBytes(f.size)})` }), { kind: 'success', timeout: 6000 }); } else { const { download } = await import('./ui.js'); download(res, name); }
  } catch (err) {
    console.error(err); await target?.abort?.().catch(() => {});
    toast(t('The video could not be written: {msg}', { msg: t(err.message) }), { kind: 'error', timeout: 9000 });
  }
}
