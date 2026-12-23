// speech.js
// Automatic subtitles: the dialog, the progress window and the way from the
// timeline's sound to subtitle clips. The recognition runs in speech-worker.js.

import { state } from './store.js';
import { el, dialog, field, selectEl, segmented, toast } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { timecode } from './doc.js';
import { mixAudio } from './ops.js';
import { cloneDoc } from './tools.js';
import { toCues, RATE } from './speech-core.js';
import { MODEL_FILES, MODEL_CACHE } from './speech-model.js';

const TOTAL = Object.values(MODEL_FILES).reduce((a, b) => a + b, 0) + 15e6;      // with the runtime
// Languages the small model handles well enough to be useful
const LANGS = ['bg', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es', 'fi', 'fr', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi', 'zh'];

export async function modelReady() {
  try {
    const cache = await caches.open(MODEL_CACHE), keys = await cache.keys();
    return Object.keys(MODEL_FILES).every(f => keys.some(k => k.url.endsWith(`/${f}`)));
  } catch { return false; }
}

/** How many characters fit in two lines of the subtitle style. */
export function charsFor(doc, style, width = 0.84, lines = 2) {
  const { width: W, height: H } = doc.settings;
  return Math.max(14, Math.min(42 * lines, Math.floor(W * width / (style.size * H * 0.53)) * lines));
}

const hasSound = (doc, tr) => !tr.muted && doc.clipsOn(tr.id).some(c => (c.kind === 'video' || c.kind === 'audio') && !c.muted && c.volume > 0 && doc.source(c.sourceId)?.hasAudio);

/** The dialog. Resolves to the number of subtitles added, or null. */
export async function autoSubtitlesDialog(doc) {
  const tracks = doc.tracks.filter(tr => hasSound(doc, tr));
  if (!tracks.length) { toast(t('There is no sound in this project to write subtitles from.'), { kind: 'warn' }); return null; }
  const names = new Intl.DisplayNames([LANG], { type: 'language' });
  const langs = LANGS.map(c => [c, names.of(c)]).sort((a, b) => a[1].localeCompare(b[1], LANG));
  const tall = doc.settings.height > doc.settings.width;
  const st = { language: '', track: tracks.length > 1 ? tracks[0].id : '', length: tall ? 'short' : 'full' };
  const has = doc.subtitleTrack() && doc.clipsOn(doc.subtitleTrack().id).length;
  const ready = await modelReady();
  /** A menu whose first entry is ours; the others are names that must not be translated. */
  const menu = (first, list, value, key) => {
    const sel = selectEl([['', first]], '', v => { st[key] = v; });
    sel.append(...list.map(([id, name]) => el('option', { value: id }, name)));
    sel.value = value;
    return sel;
  };
  const body = el('div.stack',
    el('p.dlg-text', t('The speech is recognised on this device. Your video is not uploaded.')),
    el('div.row',
      field('Spoken language', menu('Recognise automatically', langs, '', 'language')),
      tracks.length > 1 ? field('Listen to', menu('All sound', tracks.map(tr => [tr.id, t(tr.name)]), st.track, 'track')) : null),
    field('Length', segmented([['full', 'Whole sentences'], ['short', 'A few words at a time']], st.length, v => { st.length = v; }), 'A few words at a time suits Reels and Shorts.'),
    ready ? null : el('div.speech-note', el('span', { html: icon('download', 18) }), el('span', t('The first time, the speech model is downloaded from this website ({size}). It then stays in this browser and also works offline.', { size: `${Math.round(TOTAL / 1e6)} MB` }))),
    el('p.dlg-hint', t('This takes roughly half as long as the video, longer on phones. Names and dialects may need correcting.')),
    has ? el('p.dlg-hint.warn', t('The subtitles that are there now will be replaced. You can undo this.')) : null);
  const ok = await dialog({ title: 'Create subtitles automatically', width: 520, body, buttons: [{ label: 'Cancel', value: null }, { label: ready ? 'Create subtitles' : 'Download and create', value: true, primary: true }] });
  if (!ok) return null;
  return createSubtitles(doc, st);
}

/** Recognise the speech of doc and put it on the subtitle track. */
export async function createSubtitles(doc, { language = '', track = '', length = 'full' } = {}) {
  const ctrl = new AbortController();
  const label = el('div.progress-label', t('Listening to the sound…')), fill = el('div.progress-fill'), bar = el('div.progress-bar', fill);
  const pct = el('span.progress-pct'), eta = el('div.progress-eta'), heard = el('p.speech-heard');
  const node = el('div.backdrop.show.progress-backdrop', el('div.progress-box.speech-box', el('div.spinner'), label, bar, el('div.row.spread', eta, pct), heard, el('button.btn', { onclick: () => ctrl.abort() }, t('Cancel'))));
  document.body.append(node);
  const set = v => { fill.style.width = `${Math.round(v * 100)}%`; bar.classList.toggle('determinate', v > 0); pct.textContent = `${Math.round(v * 100)} %`; };
  let worker = null;
  try {
    // Only the chosen track, without the picture
    const part = cloneDoc(doc);
    if (track) for (const tr of part.tracks) if (tr.id !== track) tr.muted = true;
    const samples = (await mixAudio(part, { sampleRate: RATE, channels: 1 })).getChannelData(0).slice();
    if (ctrl.signal.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
    const res = await new Promise((resolve, reject) => {
      worker = new Worker(new URL('./speech-worker.js', import.meta.url), { type: 'module' });
      ctrl.signal.addEventListener('abort', () => reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' })));
      worker.onerror = e => reject(new Error(e.message || 'worker'));
      let since = 0;
      worker.onmessage = ({ data: m }) => {
        if (m.type === 'download') { label.textContent = t('Downloading the speech model… {a} of {b} MB', { a: Math.round(m.done / 1e6), b: Math.round(m.total / 1e6) }); set(m.done / m.total); }
        else if (m.type === 'progress') {
          since ||= performance.now();
          label.textContent = t('Writing subtitles…'); set(m.value);
          if (m.text) heard.textContent = m.text;
          const gone = (performance.now() - since) / 1000;
          eta.textContent = m.value > 0.05 && gone > 3 ? t('About {s} left', { s: timecode(gone / m.value * (1 - m.value), 0) }) : '';
        } else if (m.type === 'done') resolve(m);
        else if (m.type === 'error') reject(new Error(m.message));
      };
      const copy = samples.slice();
      worker.postMessage({ samples: copy, language: language || null }, [copy.buffer]);
    });
    const style = state.opts.subtitle;
    const cues = toCues(res.segments, { samples, maxChars: length === 'short' ? Math.min(24, charsFor(doc, style, 0.84, 1)) : charsFor(doc, style) });
    if (!cues.length) { toast(t('No speech was found.'), { kind: 'warn', timeout: 6000 }); return 0; }
    addCues(doc, cues, 'Create subtitles');
    toast(t('{n} subtitles written. Please read them through once.', { n: cues.length }), { kind: 'success', timeout: 6000 });
    return cues.length;
  } catch (err) {
    if (err?.name === 'AbortError') { toast(t('Cancelled'), { kind: 'warn' }); return null; }
    console.error(err);
    toast(t('The subtitles could not be created: {msg}', { msg: err.message }), { kind: 'error', timeout: 9000 });
    return null;
  } finally { worker?.terminate(); node.remove(); }
}

/** Replace the subtitle track with these cues, as one undoable step. */
export function addCues(doc, cues, label) {
  doc.change(label, () => {
    let tr = doc.subtitleTrack();
    if (tr) doc.clips = doc.clips.filter(c => c.trackId !== tr.id);
    else tr = doc.addTrack('text', { role: 'subs', name: 'Subtitles' });
    for (const q of cues) {
      const c = doc.makeText(q.text, state.opts.subtitle, { start: q.start, dur: q.end - q.start, trackId: tr.id, y: 0.86 });
      c.transform.w = 0.84;
      doc.clips.push(c);
    }
  });
}
