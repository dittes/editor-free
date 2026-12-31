// speech.js
// Automatic subtitles: the dialog and the way from the timeline's sound to
// subtitle clips. The rest is in ../../shared/speech.js and speech-worker.js.

import { state } from './store.js';
import { dialog, el, field, selectEl, segmented, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { mixAudio } from './ops.js';
import { cloneDoc } from './tools.js';
import { RATE, modelReady, languageMenu, downloadNote, writeSubtitles } from '../../shared/speech.js';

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
  const tall = doc.settings.height > doc.settings.width;
  const st = { language: '', track: tracks.length > 1 ? tracks[0].id : '', length: tall ? 'short' : 'full' };
  const has = doc.subtitleTrack() && doc.clipsOn(doc.subtitleTrack().id).length;
  const ready = await modelReady();
  const listen = selectEl([['', 'All sound'], ...tracks.map(tr => [tr.id, tr.name])], st.track, v => { st.track = v; });
  const body = el('div.stack',
    el('p.dlg-text', t('The speech is recognised on this device. Your video is not uploaded.')),
    el('div.row',
      field('Spoken language', languageMenu('', v => { st.language = v; })),
      tracks.length > 1 ? field('Listen to', listen) : null),
    field('Length', segmented([['full', 'Whole sentences'], ['short', 'A few words at a time']], st.length, v => { st.length = v; }), 'A few words at a time suits Reels and Shorts.'),
    ready ? null : downloadNote(icon('download', 18)),
    el('p.dlg-hint', t('This takes roughly half as long as the video, longer on phones. Names and dialects may need correcting.')),
    has ? el('p.dlg-hint.warn', t('The subtitles that are there now will be replaced. You can undo this.')) : null);
  const ok = await dialog({ title: 'Create subtitles automatically', width: 520, body, buttons: [{ label: 'Cancel', value: null }, { label: ready ? 'Create subtitles' : 'Download and create', value: true, primary: true }] });
  if (!ok) return null;
  return createSubtitles(doc, st);
}

/** Recognise the speech of doc and put it on the subtitle track. */
export async function createSubtitles(doc, { language = '', track = '', length = 'full' } = {}) {
  const style = state.opts.subtitle;
  const cues = await writeSubtitles({
    language, maxChars: length === 'short' ? Math.min(24, charsFor(doc, style, 0.84, 1)) : charsFor(doc, style),
    samples: async () => {   // only the chosen track, without the picture
      const part = cloneDoc(doc);
      if (track) for (const tr of part.tracks) if (tr.id !== track) tr.muted = true;
      return (await mixAudio(part, { sampleRate: RATE, channels: 1 })).getChannelData(0).slice();
    },
  });
  if (cues?.length) addCues(doc, cues, 'Create subtitles');
  return cues && cues.length;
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
