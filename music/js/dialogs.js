// dialogs.js
// The windows: song generator, new song, sound chooser, export, help.

import { prefs } from './store.js';
import { el, dialog, field, selectEl, segmented, slider, keyLabel, isMac, formatBytes } from './ui.js';
import { tint } from './lib.js';
import { t } from './i18n.js';
import { STYLES, TEMPLATES } from './loops.js';
import { MOODS, randomSeed } from './generator.js';
import { INSTRUMENTS, GROUPS } from './instruments.js';
import { KITS } from './kits.js';
import { NOTE_NAMES } from './theory.js';
import { mp3Size, wavSize } from './files.js';

const time = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
export { time };

/** "Make me a song": resolves with the settings for generate(), or null. */
export async function makeSongDialog() {
  const o = { style: 'pop', mood: 'happy', energy: .55, seconds: 120, ...prefs('make') }; delete o.seed; delete o.root; delete o.bpm;
  const tiles = (list, key, cls = '') => { const w = el(`div.tiles${cls}`, { role: 'group' }, list.map(x => el('button.tile', { type: 'button', 'aria-pressed': String(o[key] === x.id), dataset: { id: x.id }, onclick: e => { o[key] = x.id; for (const b of w.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, t(x.name)))); return w; };
  const parts = { drums: true, bass: true, chords: true, arp: true, lead: true, ...o.parts }; const part = (k, label) => el('button.chip', { type: 'button', 'aria-pressed': String(parts[k]), onclick: e => { parts[k] = !parts[k]; e.currentTarget.setAttribute('aria-pressed', String(parts[k])); } }, t(label));
  const bpm = el('input.input', { type: 'number', min: 40, max: 220, placeholder: t('Fits the style') }), key = selectEl([['', 'Surprise me'], ...NOTE_NAMES.map((n, i) => [i, n])], '');
  const energy = slider(0, 1, .05, o.energy, v => { o.energy = v; }, v => `${Math.round(v * 100)} %`); tint(energy.firstChild);
  const body = el('div.make-dlg',
    el('div', el('h4', t('Style')), tiles(STYLES, 'style')), el('div', el('h4', t('Mood')), tiles(MOODS, 'mood', '.six')),
    el('div.make-cols', el('div', el('h4', t('Energy')), energy, el('div.ends', el('span', t('calm')), el('span', t('wild')))), el('div', el('h4', t('Length')), segmented([[30, '0:30'], [60, '1:00'], [120, '2:00'], [180, '3:00']], o.seconds, v => { o.seconds = v; }))),
    el('div', el('h4', t('Play along')), el('div.chips', part('drums', 'Drums'), part('bass', 'Bass'), part('chords', 'Chords'), part('arp', 'Arpeggio'), part('lead', 'Melody'))),
    el('details.adv', el('summary', t('Tempo and key')), el('div.make-cols', field('Tempo (BPM)', bpm), field('Key', key))));
  const ok = await dialog({ title: 'Make me a song', width: 640, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Make the song', value: true, primary: true }], onOpen: box => setTimeout(() => box.querySelector('.primary')?.focus()), validate: () => Object.values(parts).some(Boolean) });
  if (!ok) return null; o.parts = parts; prefs('make', o); return { ...o, seed: randomSeed(), ...(+bpm.value ? { bpm: Math.max(40, Math.min(220, +bpm.value)) } : {}), ...(key.value !== '' ? { root: +key.value } : {}) };
}

/** Empty song or one of the ready-made ones: resolves with 'blank', 'make', a template id or null. */
export function newSongDialog() {
  const colors = ['#8b5cf6', '#ec4899', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#6366f1', '#14b8a6', '#d946ef', '#84cc16'];
  return new Promise(done => { let pick = null; dialog({ title: 'New song', width: 720, buttons: [{ label: 'Cancel', value: null }, { spacer: true }, { label: 'Make me a song…', value: 'make' }, { label: 'Empty song', value: 'blank', primary: true }], body: el('div.stack', el('p.dlg-text', t('Start with an empty song or change one that is ready to play.')), el('div.tpl-grid', TEMPLATES.map((x, i) => el('button.tpl', { type: 'button', style: { '--c': colors[i] }, dataset: { id: x.id } }, el('b', el('i'), t(x.name)), el('span', t(x.desc)), el('em', `${STYLES.find(s => s.id === x.id).bpm} BPM`))))), onOpen: (box, close) => box.querySelectorAll('.tpl').forEach(b => b.addEventListener('click', () => { pick = b.dataset.id; close('tpl'); })) }).then(v => done(v === 'tpl' ? pick : v)); });
}

/** All instruments or kits; "hear" is called on each choice, so the list can be tried out. */
export async function soundDialog(tr, hear) {
  const drums = tr.kind === 'drums', start = drums ? tr.kit : tr.inst; let cur = start;
  const btn = x => el(`button${x.id === cur ? '.on' : ''}`, { type: 'button', dataset: { id: x.id }, onclick: e => { cur = x.id; for (const b of list.querySelectorAll('button')) b.classList.toggle('on', b === e.currentTarget); hear(x.id); } }, t(x.name));
  const list = el('div.sound-pick', drums ? KITS.map(btn) : GROUPS.flatMap((g, i) => [el('h4', t(g)), ...INSTRUMENTS.filter(x => x.group === i && !x.sampler).map(btn)]).concat(el('h4', t('Your own')), btn(INSTRUMENTS.find(x => x.sampler))));
  const ok = await dialog({ title: drums ? 'Choose a drum kit' : 'Choose an instrument', width: 600, body: list, buttons: [{ label: 'Cancel', value: null }, { label: 'Use this sound', value: true, primary: true }] }); return ok && cur !== start ? cur : null;
}

export async function exportDialog(song, format = 'mp3') {
  const lossy = () => ['mp3', 'm4a'].includes(o.format), o = { kbps: 256, bits: 24, sampleRate: 44100, ...prefs('export'), format, range: 'song' }, loop = song.loop.on && song.loop.e > song.loop.s, size = el('span.field-hint'), title = el('input.input', { value: song.meta.title || song.name, maxlength: 120 }), artist = el('input.input', { value: song.meta.artist || '', maxlength: 120 }), opts = el('div.stack');
  const draw = () => {
    const secs = (o.range === 'loop' ? song.loop.e - song.loop.s : song.end) * song.spb, bytes = lossy() ? mp3Size(secs, o.kbps) : wavSize(secs, o.sampleRate, 2, o.bits) * (o.format === 'flac' ? .6 : 1); size.textContent = `${time(secs)} · ${t('about {size}', { size: formatBytes(bytes) })}`;
    opts.replaceChildren(el('p.dlg-text', t({ mp3: 'Plays everywhere. The usual choice for sharing.', m4a: 'Clearer than MP3 at the same size. Good for iPhone, Mac and videos.', wav: 'Full quality for studios and video editors. Large files.', flac: 'Full quality like WAV, in a smaller file.' }[o.format])), lossy() ? field('Quality', selectEl([[128, '128 kbit/s: small'], [192, '192 kbit/s: good'], [256, '256 kbit/s: very good'], ...(o.format === 'mp3' ? [[320, '320 kbit/s: best']] : [])], o.format === 'm4a' ? Math.min(256, o.kbps) : o.kbps, v => { o.kbps = +v; draw(); })) : el('div.row', field('Quality', selectEl([[16, '16 bit: CD'], [24, '24 bit: studio']], o.bits, v => { o.bits = +v; draw(); })), field('Sample rate', selectEl([[44100, '44.1 kHz'], [48000, '48 kHz: for video']], o.sampleRate, v => { o.sampleRate = +v; draw(); }))));
  }; draw();
  const ok = await dialog({ title: 'Export the song', width: 460, body: el('div.stack', segmented([['mp3', 'MP3'], ['m4a', 'M4A'], ['wav', 'WAV'], ['flac', 'FLAC']], o.format, v => { o.format = v; draw(); }), opts, loop ? field('Part', selectEl([['song', 'Whole song'], ['loop', 'Only the loop range']], o.range, v => { o.range = v; draw(); })) : null, el('div.row', field('Title', title), field('Artist', artist)), size), buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (!ok) return null; prefs('export', { kbps: o.kbps, bits: o.bits, sampleRate: o.sampleRate }); if (lossy()) o.sampleRate = 44100; if (o.format === 'm4a') o.kbps = Math.min(256, o.kbps); return { ...o, title: title.value.trim(), artist: artist.value.trim() };
}

export function shortcutsDialog() {
  const groups = [
    ['Playback', [['Space', 'Play / pause'], ['Enter', 'Back to the start'], ['R', 'Record'], ['L', 'Loop on / off'], ['K', 'Metronome'], ['Mod+K', 'Play notes with the computer keyboard'], ['Z / X', 'Keyboard octave down / up']]],
    ['Arrange', [['V', 'Select'], ['C', 'Scissors'], ['S', 'Split at the playhead'], ['M', 'Mute clips'], ['Mod+D', 'Duplicate'], ['Mod+C', 'Copy'], ['Mod+V', 'Paste at the playhead'], ['Delete', 'Delete'], ['Mod+A', 'Select all'], ['← →', 'Move by the grid'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo']]],
    ['Song', [['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+E', 'Export'], ['Mod+G', 'Make me a song'], ['Mod+M', 'Mix it for me'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+0', 'Show the whole song'], ['1', 'Editor'], ['2', 'Mixer'], ['3', 'Keys'], ['F4', 'Sidebar'], ['F6', 'Track settings']]],
  ];
  dialog({ title: 'Keyboard shortcuts', width: 780, buttons: [{ label: 'Close', value: true, primary: true }], body: el('div.shortcuts', groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))]))))) });
}
export function aboutDialog() {
  dialog({ title: 'About Music Studio', width: 470, buttons: [{ label: 'Close', value: true, primary: true }], body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }), el('h2', 'Music Studio'), el('p', t('Make whole songs in your browser: generate, arrange, record and mix. Your music stays on this computer and is never uploaded.')), el('p.muted', t('All instruments, drums, loops and effects are calculated by this app. Songs you make with them are yours, also for commercial use.'))) });
}
