// speech.js (shared): automatic subtitles for any editor. The recognition is Video Studio's (video/js/speech-worker.js);
// this adds the choice of language, the note about the download and the window that shows the progress.
//
//   const cues = await writeSubtitles({ samples: async signal => Float32Array (mono, 16 kHz), language: '' | 'de', maxChars: 84 });
//   → [{ start, end, text }] in seconds, or null when cancelled or failed (the reason has been shown)

import { el, toast, selectEl } from './ui.js';
import { t, LANG } from './i18n.js';
import { toCues, RATE } from '../video/js/speech-core.js';
import { MODEL_FILES, MODEL_CACHE } from '../video/js/speech-model.js';

export { RATE };
const TOTAL = Object.values(MODEL_FILES).reduce((a, b) => a + b, 0) + 15e6;      // with the runtime
// Languages the small model handles well enough to be useful
const LANGS = ['bg', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es', 'fi', 'fr', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi', 'zh'];

/** The model is already in this browser. */
export async function modelReady() {
  try {
    const cache = await caches.open(MODEL_CACHE), keys = await cache.keys();
    return Object.keys(MODEL_FILES).every(f => keys.some(k => k.url.endsWith(`/${f}`)));
  } catch { return false; }
}

/** A menu of the spoken languages; '' stands for recognising it. */
export function languageMenu(value, onChange) {
  const names = new Intl.DisplayNames([LANG], { type: 'language' });
  const sel = selectEl([['', 'Recognise automatically']], '', onChange);
  sel.append(...LANGS.map(c => [c, names.of(c)]).sort((a, b) => a[1].localeCompare(b[1], LANG)).map(([id, name]) => el('option', { value: id }, name)));
  sel.value = value;
  return sel;
}

export const downloadNote = icon => el('div.speech-note', el('span', { html: icon }), el('span', t('The first time, the speech model is downloaded from this website ({size}). It then stays in this browser and also works offline.', { size: `${Math.round(TOTAL / 1e6)} MB` })));

const time = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const cancelled = () => Object.assign(new Error('Cancelled'), { name: 'AbortError' });

export async function writeSubtitles({ samples: load, language = '', maxChars = 84 }) {
  const ctrl = new AbortController();
  const label = el('div.progress-label', t('Listening to the sound…')), fill = el('div.progress-fill'), bar = el('div.progress-bar', fill);
  const pct = el('span.progress-pct'), eta = el('div.progress-eta'), heard = el('p.speech-heard');
  const node = el('div.backdrop.show.progress-backdrop', el('div.progress-box.speech-box', el('div.spinner'), label, bar, el('div.row.spread', eta, pct), heard, el('button.btn', { onclick: () => ctrl.abort() }, t('Cancel'))));
  document.body.append(node);
  const set = v => { fill.style.width = `${Math.round(v * 100)}%`; bar.classList.toggle('determinate', v > 0); pct.textContent = `${Math.round(v * 100)} %`; };
  let worker = null;
  try {
    const samples = await load(ctrl.signal);
    if (ctrl.signal.aborted) throw cancelled();
    const res = await new Promise((resolve, reject) => {
      worker = new Worker(new URL('../video/js/speech-worker.js', import.meta.url), { type: 'module' });
      ctrl.signal.addEventListener('abort', () => reject(cancelled()));
      worker.onerror = e => reject(new Error(e.message || 'worker'));
      let since = 0;
      worker.onmessage = ({ data: m }) => {
        if (m.type === 'download') { label.textContent = t('Downloading the speech model… {a} of {b} MB', { a: Math.round(m.done / 1e6), b: Math.round(m.total / 1e6) }); set(m.done / m.total); }
        else if (m.type === 'progress') {
          since ||= performance.now();
          label.textContent = t('Writing subtitles…'); set(m.value);
          if (m.text) heard.textContent = m.text;
          const gone = (performance.now() - since) / 1000;
          eta.textContent = m.value > 0.05 && gone > 3 ? t('About {s} left', { s: time(gone / m.value * (1 - m.value)) }) : '';
        } else if (m.type === 'done') resolve(m);
        else if (m.type === 'error') reject(new Error(m.message));
      };
      const copy = samples.slice();
      worker.postMessage({ samples: copy, language: language || null }, [copy.buffer]);
    });
    const cues = toCues(res.segments, { samples, maxChars });
    if (cues.length) toast(t('{n} subtitles written. Please read them through once.', { n: cues.length }), { kind: 'success', timeout: 6000 });
    else toast(t('No speech was found.'), { kind: 'warn', timeout: 6000 });
    return cues;
  } catch (err) {
    if (err?.name === 'AbortError') { toast(t('Cancelled'), { kind: 'warn' }); return null; }
    console.error(err);
    toast(t('The subtitles could not be created: {msg}', { msg: err.message }), { kind: 'error', timeout: 9000 });
    return null;
  } finally { worker?.terminate(); node.remove(); }
}
