// app.js
// Application shell: menus, toolbar, tabs, the recording flow, shortcuts and the actions
// every part of the interface calls.

import { state, emit, on, prefs, SETTINGS, setSetting } from './store.js';
import { $, el, field, segmented, showMenu, closeMenus, toast, dialog, confirmDialog, promptDialog, download, initTooltips, keyLabel, isMac, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems, refresh as refreshExport } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { newHandoffId, handoffUrl, sendHandoff, cancelHandoff } from '../../shared/handoff.js';
import { RecDoc, clock, uid } from './doc.js';
import { Session, can, devices, audioContext } from './capture.js';
import { Viewer } from './viewer.js';
import { Sidebar, takeIcon } from './sidebar.js';
import { Inspector } from './inspector.js';
import { Floating } from './floating.js';
import { finalize, filmstrip, peaks } from './media.js';
import * as library from './library.js';
import { askRaw, onLeave } from '../../shared/safety.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import { frameSize, subtitleChars } from './compose.js';
import { modelReady, languageMenu, downloadNote, writeSubtitles } from '../../shared/speech.js';

const APP = 'Screen Recorder';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const actions = {};
const viewer = new Viewer($('#viewer'), actions);
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), actions });
const inspector = new Inspector($('#inspector'), viewer, actions);
const floating = new Floating(actions);

const app = {
  viewer, actions, saveBlob,
  get doc() { return state.active; },
  trackLabels: () => ({ screen: t('Screen'), camera: t('Camera'), mic: t('Voice'), background: t('Background') }),
};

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
mobileQuery.addEventListener('change', () => { applyMobile(); viewer.refresh(); });
applyMobile();
function closeSheets() {
  document.body.classList.remove('side-open', 'insp-open');
  updateToolbar();
}

// ─── Tabs ─────────────────────────────────────────────────────────────────────

const busyDoc = () => state.docs.find(d => d.capturing);

function activate(doc) {
  if (state.active === doc && doc) return renderChrome();
  state.active = doc;
  document.body.classList.toggle('has-doc', !!doc);
  document.body.classList.toggle('no-doc', !doc);
  viewer.setDoc(doc);
  inspector.setDoc(doc);
  if (!doc) renderStart();
  renderChrome();
  emit('library');
}

function renderChrome() {
  const doc = state.active;
  $('#tabstrip').replaceChildren(...state.docs.map(d => {
    const rec = d.capturing && d.phase !== 'processing';
    const close = el('button.tab-close', { 'aria-label': t('Close'), html: icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(d); } });
    const tab = el(`div.tab${d === doc ? '.on' : ''}`, { role: 'tab', title: d.name },
      el('span.tab-icon', { class: `tab-icon${rec ? ' live' : ''}`, html: icon(d.phase === 'ready' ? takeIcon({ tracks: d.tracks }) : 'recordDot', 14) }), el('span.tab-name', d.name), close);
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(d); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(d); });
    tab.addEventListener('dblclick', () => { if (d.phase === 'ready') actions.renameTake(d.id); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New recording', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), 'aria-label': t('New recording'), onclick: () => newRecording() }));
  $('#docTitle').textContent = doc ? doc.name : APP;
  renderTitle();
  renderStatus();
  updateToolbar();
  refreshExport();
}

/** The browser tab shows the running time, so it can be read from anywhere. */
function renderTitle() {
  const live = busyDoc();
  const doc = state.active;
  if (live && live.phase === 'recording') document.title = `● ${clock(live.session.seconds)} – ${APP}`;
  else if (live && live.phase === 'paused') document.title = `❚❚ ${clock(live.session.seconds)} – ${APP}`;
  else document.title = doc ? `${doc.name} – ${APP}` : (window.__seoTitle ??= document.title);
}
setInterval(() => { if (busyDoc()) { renderTitle(); renderStatus(); } }, 1000);

function watch(doc) {
  doc.addEventListener('phase', () => { if (doc === state.active) { viewer.refresh(); inspector.render(); } renderChrome(); });
  doc.addEventListener('change', () => {
    if (doc === state.active) { viewer.refresh(); inspector.render(); sidebar.renderSubtitles(); updateToolbar(); renderStatus(); }
    if (doc.phase === 'ready') scheduleSave(doc);
    prefs('look', doc.look);
  });
}

async function closeDoc(doc) {
  if (doc.capturing) {
    if (doc !== state.active) activate(doc);
    if (doc.phase === 'processing') { toast(t('Your recording is still being prepared.')); return false; }
    if (!(await actions.discardRecording())) return false;
  } else if (doc.dirty) {
    const res = await dialog({
      title: 'Close this recording?', width: 440,
      body: el('p.dlg-text', t('It could not be stored in this browser, so closing it deletes it. Export it first if you want to keep it.')),
      buttons: [{ label: 'Delete', value: 'drop', danger: true }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Export…', value: 'export', primary: true }],
    });
    if (res === 'export') { activate(doc); actions.exportDialog(); return false; }
    if (!res) return false;
  }
  removeDoc(doc);
  return true;
}
function removeDoc(doc) {
  const i = state.docs.indexOf(doc);
  if (i < 0) return;
  flushSave(doc);
  state.docs.splice(i, 1);
  doc.session?.close();
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null); else renderChrome();
  doc.destroy();
}

// ─── Recording ────────────────────────────────────────────────────────────────

const MODES = {
  both: { screen: true, camera: true, mic: true },
  screen: { screen: true, camera: false, mic: true },
  camera: { screen: false, camera: true, mic: true },
  voice: { screen: false, camera: false, mic: true },
};

/** Opens a new tab with live sources. Must run in a click, because browsers require one for the screen picker. */
async function newRecording(mode = prefs('mode') || 'both', { ask = true } = {}) {
  if (!MODES[mode]) mode = 'both';
  if (busyDoc()) { activate(busyDoc()); toast(t('Finish the running recording first.'), { kind: 'warn' }); return; }
  const waiting = state.docs.find(d => d.phase === 'setup');
  if (waiting) removeDoc(waiting);
  if (!can.record || !can.media) {
    toast(t('This browser cannot record. Use a current version of Chrome, Edge, Firefox or Safari over https.'), { kind: 'error', timeout: 9000 });
    return;
  }
  const want = { ...MODES[mode] };
  if (want.screen && !can.screen) { want.screen = false; want.camera = true; }
  prefs('mode', mode);
  const doc = new RecDoc({ name: t('New recording'), want, look: prefs('look') || {} });
  if (want.screen && want.camera && !['bubble', 'side'].includes(doc.look.scene)) doc.look.scene = 'bubble';
  const s = doc.session = new Session(doc);
  wireSession(doc, s);
  watch(doc);
  state.docs.push(doc);
  // The microphone check needs a running audio clock, which only starts in a click
  audioContext();
  const picking = want.screen && ask ? s.pickScreen() : null;
  activate(doc);
  if (picking) await picking;
  if (ask && !s.closed) await s.openMedia({ camera: want.camera, mic: want.mic });
}

function wireSession(doc, s) {
  s.addEventListener('sources', () => { if (doc === state.active) { viewer.refresh(); inspector.render(); updateToolbar(); } });
  s.addEventListener('error', ({ detail: { kind, name } }) => {
    if (kind === 'screen') {
      if (name === 'NotAllowedError' && isMac) toast(t('No screen was chosen. If your Mac blocks it, allow your browser under System Settings > Privacy & Security > Screen Recording.'), { kind: 'warn', timeout: 8000 });
      else toast(t('No screen was chosen.'), { kind: 'warn' });
      return;
    }
    const label = t(kind === 'camera' ? 'Camera' : 'Microphone');
    const text = name === 'NotAllowedError' ? '{device}: access is blocked. Allow it with the icon in the address bar, then turn it on again.'
      : name === 'NotFoundError' ? '{device}: none was found on this device.'
        : name === 'Unplugged' ? '{device}: the connection was lost.' : '{device}: it cannot be used right now. Another app may be using it.';
    doc.want[kind] = false;
    toast(t(text, { device: label }), { kind: 'warn', timeout: 7000 });
    if (doc === state.active) viewer.refresh();
  });
  s.addEventListener('nosystemaudio', () => {
    if (!('CaptureController' in window) || prefs('soundHint')) return;   // say it once
    prefs('soundHint', true);
    toast(t('The computer’s sound is not shared. To record it, choose again and turn on sharing the sound in the browser’s dialog.'), { timeout: 6000 });
  });
  s.addEventListener('ended', () => actions.stopRecording());
  s.addEventListener('storage', () => toast(t('There is not enough browser storage for a safety copy. Keep this tab open until you have exported the recording.'), { kind: 'warn', timeout: 9000 }));
  s.addEventListener('recordererror', ({ detail }) => toast(t('{device}: recording stopped because of an error.', { device: app.trackLabels()[detail.kind] }), { kind: 'error', timeout: 9000 }));
}

let wake = null;
const keepAwake = async () => { try { wake = await navigator.wakeLock?.request('screen'); } catch { /* optional */ } };
document.addEventListener('visibilitychange', () => { if (!document.hidden && busyDoc()) keepAwake(); });

const stamp = date => new Date(date).toLocaleString(LANG, { dateStyle: 'medium', timeStyle: 'short' }).replaceAll(':', '.');

Object.assign(actions, {
  newRecording,

  async pickScreen() {
    const doc = state.active;
    if (doc?.phase !== 'setup') return;
    doc.want.screen = true;
    const s = doc.session;
    if (!(await s.pickScreen())) return;
    // Sources that were waiting behind the screen picker
    const camera = doc.want.camera && !s.streams.camera, mic = doc.want.mic && !s.streams.mic;
    if (camera || mic) await s.openMedia({ camera, mic });
  },

  async toggleSource(kind, on_) {
    const doc = state.active;
    if (doc?.phase !== 'setup') return;
    doc.want[kind] = on_;
    if (!on_) { doc.session.drop(kind); return; }
    if (kind === 'screen') return actions.pickScreen();
    await doc.session.openMedia({ [kind]: true });
  },

  currentDevice: kind => state.active?.session?.streams[kind]?.getTracks()[0]?.getSettings?.().deviceId || SETTINGS[kind === 'camera' ? 'cameraId' : 'micId'],

  async deviceMenu(kind, r) {
    const { cameras, mics } = await devices();
    const list = kind === 'camera' ? cameras : mics;
    const current = actions.currentDevice(kind);
    const items = list.filter(d => d.label).map(d => ({ label: d.label, raw: true, checked: d.deviceId === current && !!state.active.session.streams[kind], action: () => { setSetting(kind === 'camera' ? 'cameraId' : 'micId', d.deviceId); actions.toggleSource(kind, true); } }));
    if (!items.length) items.push({ label: kind === 'camera' ? 'Turn camera on' : 'Turn microphone on', action: () => actions.toggleSource(kind, true) });
    showMenu(items, r.right, r.top - 12 - items.length * 28, { align: 'right' });
  },

  applyFps() {
    const track = state.active?.session?.streams.screen?.getVideoTracks()[0];
    track?.applyConstraints?.({ frameRate: { ideal: SETTINGS.fps, max: SETTINGS.fps } }).catch(() => {});
  },

  async startRecording() {
    const doc = state.active;
    if (doc?.phase !== 'setup' || !doc.session.any) return;
    closeSheets();
    viewer.camBox.blur();
    audioContext();
    doc.date = Date.now();
    doc.name = t('Recording {date}', { date: stamp(doc.date) });
    doc.countdown = SETTINGS.countdown;
    doc.setPhase('countdown');
    await floating.open();          // needs the click, so it comes first
    floating.follow(doc.session, doc);
    keepAwake();
    for (let n = SETTINGS.countdown; n > 0 && doc.phase === 'countdown'; n--) {
      doc.countdown = n;
      viewer.count.textContent = String(n);
      await new Promise(r => { doc.skip = r; setTimeout(r, 1000); });
    }
    viewer.count.textContent = '';
    if (doc.phase !== 'countdown') return;
    if (!doc.session.any) { doc.setPhase('setup'); floating.close(); return; }
    doc.release = library.holdLock(doc.id);
    library.saveMeta({ id: doc.id, name: doc.name, date: doc.date, edit: doc.edit, status: 'recording' }).catch(() => {});
    library.persist();
    try { doc.session.start(); }
    catch (err) {
      console.error(err);
      library.remove(doc.id).catch(() => {}).then(doc.release);
      floating.close();
      doc.setPhase('setup');
      toast(t('Recording could not start: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
      return;
    }
    doc.setPhase('recording');
  },

  togglePause() {
    const doc = busyDoc();
    if (doc?.phase === 'recording') { doc.session.pause(); doc.setPhase('paused'); }
    else if (doc?.phase === 'paused') { doc.session.resume(); doc.setPhase('recording'); }
  },

  async stopRecording() {
    const doc = busyDoc();
    if (doc?.phase !== 'recording' && doc?.phase !== 'paused') return;
    const s = doc.session;
    const { info } = s;
    const seconds = s.seconds;
    doc.setPhase('processing');
    if (doc !== state.active) activate(doc);
    const blobs = await s.stop();
    s.close();
    floating.close();
    wake?.release().catch(() => {});
    try { await finishTake(doc, blobs, info, seconds); }
    catch (err) {
      console.error(err);
      toast(t('This recording is empty or damaged: {msg}', { msg: err.message }), { kind: 'error', timeout: 9000 });
      await library.remove(doc.id).catch(() => {});
      doc.release?.();
      removeDoc(doc);
    }
  },

  /** Cancels the countdown, or throws a running recording away after asking. */
  async discardRecording() {
    const doc = busyDoc();
    if (!doc || doc.phase === 'processing') return false;
    if (doc.phase === 'countdown') {
      viewer.count.textContent = '';
      doc.setPhase('setup');
      doc.skip?.();
      floating.close();
      return true;
    }
    const wasRunning = doc.phase === 'recording';
    if (wasRunning) actions.togglePause();
    const ok = await confirmDialog('Discard this recording?', t('{time} have been recorded. This cannot be undone.', { time: clock(doc.session.seconds) }), { ok: 'Discard', danger: true, cancel: 'Keep recording' });
    if (!ok) { if (wasRunning && doc.phase === 'paused') actions.togglePause(); return false; }
    if (doc.phase === 'processing' || doc.phase === 'ready') return false;
    doc.setPhase('processing');
    await doc.session.stop();
    floating.close();
    wake?.release().catch(() => {});
    await library.remove(doc.id).catch(() => {});
    doc.release?.();   // last, or another tab would take it for a crashed recording
    if (doc.session.any) { doc.id = new RecDoc().id; doc.name = t('New recording'); doc.setPhase('setup'); viewer.setDoc(state.active); } else removeDoc(doc);
    return true;
  },

  setTrim(side) { if (state.active?.phase === 'ready') { viewer.player.pause(); viewer.trimTo(side, viewer.player.time, true); } },
  now: () => viewer.player.time,
  seek: time => viewer.player.seek(time),

  // ─── Cuts, zooms and subtitles ───────────────────────────────────────────────

  /** Marks a part around the playhead to be left out; its ends are then dragged into place. */
  addCut() { addRegion('cuts', Math.max(0.5, Math.min(3, state.active?.length * 0.1 || 0)), 'Cut out a part', {}); },
  addZoom() { if (state.active?.hasPicture) addRegion('zooms', 4, 'Zoom in', { x: 0.5, y: 0.5, scale: 1.8 }); },
  removeRegion(kind, id) { state.active?.change(kind === 'cuts' ? 'Put this part back' : 'Remove zoom', e => { e[kind] = e[kind].filter(r => r.id !== id); }); },

  /** Leaves out the moments in which nobody speaks. */
  cutPauses() {
    const doc = state.active;
    if (doc?.phase !== 'ready') return;
    if (!doc.wave || !doc.voiceTrack) { toast(t('The sound is still being read. Try again in a moment.')); return; }
    const found = pauses(doc), before = doc.length;
    if (!found.length) { toast(t('No long pauses were found.')); return; }
    doc.change('Cut out pauses', e => { e.cuts = [...e.cuts, ...found.map(p => ({ id: uid(), ...p }))].sort((a, b) => a.start - b.start); });
    viewer.player.seek(viewer.player.time);
    toast(t('{n} pauses cut out. The recording is {time} shorter.', { n: found.length, time: clock(before - doc.length, true) }), { kind: 'success', timeout: 6000, action: { label: t('Undo'), run: undo } });
  },

  showSubtitles: () => { if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); } sidebar.show('subtitles'); },
  subtitleItems: () => ['srt', 'vtt'].map(f => ({ label: f === 'srt' ? 'SRT' : 'WebVTT', raw: true, action: () => actions.saveSubtitles(f) })),
  saveSubtitles(format) {
    const doc = state.active;
    if (!doc?.outCues.length) return;
    return saveBlob(ops.subtitleFile(doc, format), `${ops.safeName(doc.name)}.${format}`);
  },
  addCue() {
    const doc = state.active;
    if (doc?.phase !== 'ready') return;
    viewer.player.pause();
    const time = Math.min(viewer.player.time, doc.duration - 0.5), here = doc.cueAt(time), id = here?.id || uid();
    if (!here) {
      const next = Math.min(doc.duration, ...doc.edit.subs.cues.filter(c => c.start > time).map(c => c.start));
      doc.change('Add subtitle', e => { e.subs.cues.push({ id, start: time, end: Math.min(next, time + 3), text: '' }); e.subs.cues.sort((a, b) => a.start - b.start); });
    }
    actions.showSubtitles();
    sidebar.focusCue(id);
  },
  setCue(id, side) {
    const time = viewer.player.time;
    state.active.change('Change subtitle', e => {
      const list = e.subs.cues, i = list.findIndex(c => c.id === id), c = list[i];
      if (side === 'start' && time < c.end - 0.2) { c.start = time; if (list[i - 1]?.end > time) list[i - 1].end = Math.max(list[i - 1].start + 0.1, time); }
      if (side === 'end' && time > c.start + 0.2) c.end = Math.min(time, list[i + 1]?.start ?? Infinity);
    });
  },
  async autoSubtitles() {
    const doc = state.active;
    if (doc?.phase !== 'ready' || !(doc.voiceTrack || doc.systemTrack)) return;
    viewer.player.pause();
    const size = frameSize(doc.look, doc.tracks), st = { language: '', length: size.height > size.width ? 'short' : 'full' }, ready = await modelReady();
    const ok = await dialog({
      title: 'Create subtitles automatically', width: 520,
      body: el('div.stack',
        el('p.dlg-text', t('The speech is recognised on this device. Your video is not uploaded.')),
        field('Spoken language', languageMenu('', v => { st.language = v; })),
        field('Length', segmented([['full', 'Whole sentences'], ['short', 'A few words at a time']], st.length, v => { st.length = v; }), 'A few words at a time suits Reels and Shorts.'),
        ready ? null : downloadNote(icon('download', 18)),
        el('p.dlg-hint', t('This takes roughly half as long as the video, longer on phones. Names and dialects may need correcting.')),
        doc.edit.subs.cues.length ? el('p.dlg-hint.warn', t('The subtitles that are there now will be replaced. You can undo this.')) : null),
      buttons: [{ label: 'Cancel', value: null }, { label: ready ? 'Create subtitles' : 'Download and create', value: true, primary: true }],
    });
    if (ok) await actions.writeSubtitles(st);
  },
  async writeSubtitles({ language = '', length = 'full' } = {}) {
    const doc = state.active, { width, height } = frameSize(doc.look, doc.tracks), from = doc.trimStart;
    const two = Math.min(84, subtitleChars(doc.edit.subs.size, width, height));
    const cues = await writeSubtitles({ samples: signal => ops.speechSamples(doc, signal), language, maxChars: length === 'short' ? Math.min(24, two / 2) : two });
    if (!cues?.length) return cues && 0;
    doc.change('Create subtitles', e => { e.subs.cues = cues.map(c => ({ id: uid(), start: c.start + from, end: Math.min(doc.duration, c.end + from), text: c.text })).filter(c => c.end > c.start); e.subs.show = true; });
    if (!isMobile()) actions.showSubtitles();
    return cues.length;
  },

  exportDialog: preset => tools.exportDialog(app, preset),
  showNotes: () => { if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); } sidebar.focusNotes(); },

  async saveFrame() {
    const doc = state.active;
    if (doc?.phase !== 'ready') return;
    const time = viewer.player.time;
    const blob = await ops.stillFrame(doc, time);
    await saveBlob(blob, `${ops.safeName(doc.name)} ${clock(doc.toOut(time)).replaceAll(':', '-')}.png`);
  },

  /** Opens Video Studio in a new tab and hands it the recording as an editable project. */
  async toVideoStudio() {
    const doc = state.active;
    if (doc?.phase !== 'ready') return;
    viewer.player.pause();
    const id = newHandoffId();
    const win = window.open(handoffUrl('video', id), '_blank');   // now, while the click still counts
    try {
      await sendHandoff(id, await ops.videoProject(doc, app.trackLabels()));
      if (!win) toast(t('Your recording is ready for Video Studio.'), { timeout: 15000, action: { label: t('Open Video Studio'), run: () => window.open(handoffUrl('video', id), '_blank') } });
    } catch (err) {
      console.error(err);
      cancelHandoff(id);
      toast(t('The recording could not be handed over: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
    }
  },

  // ─── Recordings list ─────────────────────────────────────────────────────────

  async openTake(id) {
    const open = state.docs.find(d => d.id === id);
    closeSheets();
    if (open) { activate(open); return; }
    if (busyDoc()) { toast(t('Finish the running recording first.'), { kind: 'warn' }); return; }
    const meta = await library.get(id);
    const blobs = meta && await library.loadFiles(meta);
    if (!meta || !Object.keys(blobs).length) { toast(t('This recording is no longer stored in this browser.'), { kind: 'warn' }); await library.remove(id); emit('library'); if (!state.active) renderStart(); return; }
    const doc = new RecDoc({ id, name: meta.name, edit: meta.edit, look: meta.edit.look });
    Object.assign(doc, { date: meta.date, duration: meta.duration, thumb: meta.thumb, stored: true, phase: 'ready' });
    for (const [k, blob] of Object.entries(blobs)) doc.setTrack(k, { ...meta.tracks[k], blob });
    watch(doc);
    state.docs.push(doc);
    activate(doc);
    decorate(doc);
  },

  async renameTake(id) {
    const doc = state.docs.find(d => d.id === id);
    const meta = await library.get(id).catch(() => null);
    const name = (await promptDialog('Rename recording', 'Name', doc?.name || meta?.name || ''))?.trim();
    if (!name) return;
    if (doc) { doc.name = name; renderChrome(); }
    if (doc?.stored) await library.saveMeta(doc.toMeta()); else if (meta) await library.saveMeta({ ...meta, name });
    emit('library');
    if (!state.active) renderStart();
  },

  async deleteTake(id) {
    const doc = state.docs.find(d => d.id === id);
    const meta = await library.get(id).catch(() => null);
    if (!(await confirmDialog('Delete this recording?', t('"{name}" will be deleted from this browser. This cannot be undone.', { name: doc?.name || meta?.name || '' }), { ok: 'Delete', danger: true }))) return;
    if (doc) { clearTimeout(saveTimers.get(doc)); saveTimers.delete(doc); doc.stored = false; removeDoc(doc); }
    await library.remove(id);
    emit('library');
    if (!state.active) renderStart();
  },
});

function addRegion(kind, seconds, label, more) {
  const doc = state.active;
  if (doc?.phase !== 'ready') return;
  const p = viewer.player, time = Math.max(doc.trimStart, Math.min(doc.trimEnd, p.time)), here = doc.edit[kind].find(r => time >= r.start && time < r.end);
  p.pause();
  if (here) { viewer.select({ kind, id: here.id }); return; }
  // As long as fits between the neighbours, with the playhead at its beginning
  const list = doc.edit[kind], lo = Math.max(doc.trimStart, ...list.filter(r => r.end <= time).map(r => r.end)), hi = Math.min(doc.trimEnd, ...list.filter(r => r.start >= time).map(r => r.start));
  const len = Math.min(seconds, hi - lo, kind === 'cuts' ? Math.max(0.1, doc.length * 0.5) : Infinity);
  if (len < (kind === 'cuts' ? 0.1 : 0.6)) { toast(t('There is no room for another one here.')); return; }
  const start = Math.max(lo, Math.min(time, hi - len)), id = uid();
  doc.change(label, e => { e[kind].push({ id, start, end: start + len, ...more }); e[kind].sort((a, b) => a.start - b.start); });
  if (kind === 'zooms') p.seek(start + len / 2);
  viewer.select({ kind, id });
  // The properties panel explains it; where it is closed, say it once
  if (!prefs(`${kind}Hint`) && (isMobile() || prefs('inspector') === false)) { prefs(`${kind}Hint`, true); toast(t(kind === 'cuts' ? 'Drag the ends of the hatched part to choose what is left out.' : 'Drag the frame to what should be enlarged, then press Play.'), { timeout: 7000 }); }
}

/** Silent stretches of more than 0.9 seconds between spoken parts, with a little air left on both sides. */
function pauses(doc) {
  const { data, perSecond } = doc.wave, a = Math.floor(doc.trimStart * perSecond), b = Math.min(data.length, Math.ceil(doc.trimEnd * perSecond));
  const sorted = Float32Array.from(data.subarray(a, b)).sort(), floor = sorted[Math.floor(sorted.length * 0.1)] || 0, loud = sorted[Math.floor(sorted.length * 0.95)] || 0;
  const limit = Math.max(0.004, Math.min(loud * 0.18, Math.max(floor * 2.5, loud * 0.07)));
  const out = [];
  for (let i = a, from = -1; i <= b; i++) {
    const quiet = i < b && data[i] < limit;
    if (quiet) { if (from < 0) from = i; continue; }
    // A single click does not end a pause
    if (from >= 0 && i < b && i + 3 < b && data[i + 1] < limit && data[i + 2] < limit && data[i + 3] < limit) continue;
    if (from >= 0) {
      const s = from === a ? doc.trimStart : from / perSecond + 0.25, e = i === b ? doc.trimEnd : i / perSecond - 0.2;
      if ((i - from) / perSecond > 0.9 && !(from === a && i === b)) out.push({ start: s, end: e });
      from = -1;
    }
  }
  return out.filter(p => p.end - p.start > 0.25 && !doc.edit.cuts.some(c => c.start < p.end && c.end > p.start));
}

/** Turns raw recorder output into a finished, stored recording. */
async function finishTake(doc, blobs, info = {}, seconds = 0) {
  for (const [kind, blob] of Object.entries(blobs)) {
    try { doc.setTrack(kind, await finalize(blob, kind, info[kind])); }
    catch (err) { console.warn('track', kind, err); }
  }
  const durations = Object.values(doc.tracks).map(tr => tr.duration);
  if (!durations.length) throw new Error(t('nothing was recorded'));
  // A still screen sends no new pictures, so its file can end early: trust the longest one, or the clock
  doc.duration = Math.max(...durations, Object.keys(doc.tracks).length === 1 && doc.tracks.screen && !doc.tracks.screen.hasAudio ? seconds : 0);
  doc.session = null;
  try {
    let thumb = null;
    if (doc.hasPicture) await ops.framesAt(doc, [Math.min(1, doc.duration / 2)], 200, c => { thumb = c.toDataURL('image/jpeg', 0.8); });
    doc.thumb = thumb;
  } catch (err) { console.warn('thumb', err); }
  try {
    await library.saveTake(doc.toMeta(), Object.fromEntries(Object.entries(doc.tracks).map(([k, tr]) => [k, tr.blob])));
    doc.stored = true;
  } catch (err) {
    console.warn('store', err);
    toast(t('The recording does not fit into the browser’s storage. Export it before you close this tab.'), { kind: 'warn', timeout: 12000 });
  }
  doc.release?.();
  doc.phase = 'ready';
  if (state.docs.includes(doc)) {
    if (doc === state.active) viewer.setDoc(doc);
    doc.dispatchEvent(new Event('phase'));
    decorate(doc);
  }
  emit('library');
}

/** Waveform and film strip, made in the background. */
async function decorate(doc) {
  const show = () => { if (doc === state.active) { viewer.renderStrip(); viewer.player.draw(); } };
  try {
    const pic = doc.tracks.screen || doc.tracks.camera;
    if (pic) { doc.thumbs = await filmstrip(pic, 24); show(); }
    const snd = doc.voiceTrack || doc.systemTrack;
    if (snd) { doc.wave = await peaks(snd.blob, doc.duration); show(); }
  } catch (err) { console.warn('decorate', err); }
}

const saveTimers = new Map();
onLeave(() => { for (const doc of [...saveTimers.keys()]) flushSave(doc); });
function scheduleSave(doc) {
  if (!doc.stored) return;
  clearTimeout(saveTimers.get(doc));
  saveTimers.set(doc, setTimeout(() => flushSave(doc), 600));
}
function flushSave(doc) {
  if (!saveTimers.has(doc)) return;
  clearTimeout(saveTimers.get(doc));
  saveTimers.delete(doc);
  library.saveMeta(doc.toMeta()).catch(err => console.warn('save', err));
}

/** Brings back recordings that a closed or crashed tab left behind. */
async function recover() {
  const lost = await library.interrupted(() => { emit('library'); recover(); if (!state.active) renderStart(); });
  let n = 0;
  for (const { meta, blobs } of lost) {
    const doc = new RecDoc({ id: meta.id, name: meta.name, look: meta.edit?.look });
    doc.date = meta.date;
    try { await finishTake(doc, blobs); if (doc.stored) n++; doc.destroy(); } catch (err) {
      // Never throw a recording away unasked, even when this browser can't read it
      console.warn('recover', err);
      const answer = await askRaw(meta.name);
      if (answer === 'save') for (const [kind, blob] of Object.entries(blobs)) download(blob, `${meta.name} (${kind}).${/mp4/.test(blob.type) ? 'mp4' : 'webm'}`);
      if (answer) await library.remove(meta.id);
    }
  }
  if (!n) return;
  toast(t(n === 1 ? 'An interrupted recording was recovered. You find it in your recordings.' : '{n} interrupted recordings were recovered. You find them in your recordings.', { n }), { kind: 'success', timeout: 8000 });
  if (!state.active) renderStart();
}

// ─── Saving files ─────────────────────────────────────────────────────────────

const TYPES = { mp4: ['video/mp4', 'MP4 video'], webm: ['video/webm', 'WebM video'], mp3: ['audio/mpeg', 'MP3 sound'], wav: ['audio/wav', 'WAV sound'], png: ['image/png', 'PNG image'], srt: ['application/x-subrip', 'SRT'], vtt: ['text/vtt', 'WebVTT'] };

/** Ask where to save (File System Access API) or download. Returns false when cancelled. */
async function saveBlob(blob, name) {
  const ext = name.split('.').pop().toLowerCase();
  // After a long export the click no longer counts and browsers refuse the dialog: then download
  if (window.showSaveFilePicker && TYPES[ext] && navigator.userActivation?.isActive) {
    try {
      const [mime, desc] = TYPES[ext];
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: t(desc), accept: { [mime]: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(blob); await w.close();
      return true;
    } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); }
  }
  download(blob, name);
  return true;
}

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() { const l = state.active?.undo(); if (l) toastStatus(t('Undo: {what}', { what: t(l) })); }
function redo() { const l = state.active?.redo(); if (l) toastStatus(t('Redo: {what}', { what: t(l) })); }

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

const phase = () => state.active?.phase;
const notReady = () => phase() !== 'ready';
const notRunning = () => !['recording', 'paused'].includes(busyDoc()?.phase);
let takes = [];

function newItems() {
  return [
    { label: 'Screen and camera', icon: 'sceneBubble', action: () => newRecording('both'), disabled: !can.screen },
    { label: 'Screen', icon: 'screen', action: () => newRecording('screen'), disabled: !can.screen },
    { label: 'Camera', icon: 'webcam', action: () => newRecording('camera') },
    { label: 'Voice', icon: 'mic', action: () => newRecording('voice') },
  ];
}
function exportItems() {
  return [
    { label: 'Export video…', icon: 'export', key: 'Mod+E', action: () => actions.exportDialog(), disabled: notReady },
    { label: 'Export sound…', icon: 'music', action: () => actions.exportDialog('mp3'), disabled: () => notReady() || !ops.hasSound(state.active) },
    { label: 'Original recordings…', icon: 'download', action: () => actions.exportDialog('original'), disabled: notReady },
    { label: 'Save frame as image', icon: 'snapshot', action: () => actions.saveFrame(), disabled: notReady },
    { label: 'Subtitles as file', icon: 'subtitles', submenu: actions.subtitleItems(), disabled: () => notReady() || !state.active.outCues.length },
    '-',
    { label: 'Edit in Video Studio', icon: 'film', key: 'Mod+Shift+E', action: () => actions.toVideoStudio(), disabled: notReady },
  ];
}

function menus() {
  return [
    ['File', [
      { label: 'New recording', icon: 'recordDot', key: 'Mod+Alt+N', action: () => newRecording() },
      { label: 'New', icon: 'plus', submenu: newItems() },
      { label: 'Recordings', icon: 'video', disabled: !takes.length, submenu: takes.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: takeIcon(r), action: () => actions.openTake(r.id) })) },
      '-',
      ...exportItems(),
      ...pdfPrintItems(),
      '-',
      { label: 'Rename…', icon: 'editText', action: () => actions.renameTake(state.active.id), disabled: notReady },
      { label: 'Delete recording…', icon: 'trash', action: () => actions.deleteTake(state.active.id), disabled: notReady },
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: () => !state.active },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Start here', icon: 'skipStart', key: 'I', action: () => actions.setTrim('start'), disabled: notReady },
      { label: 'End here', icon: 'skipEnd', key: 'O', action: () => actions.setTrim('end'), disabled: notReady },
      { label: 'Reset trim', action: () => state.active.change('Reset trim', e => { e.trim = { start: 0, end: null }; }), disabled: () => notReady() || !state.active.trimmed },
      '-',
      { label: 'Cut out a part', icon: 'scissors', key: 'X', action: () => actions.addCut(), disabled: notReady },
      { label: 'Cut out pauses', icon: 'speed', action: () => actions.cutPauses(), disabled: () => notReady() || !state.active.voiceTrack },
      { label: 'Zoom in', icon: 'zoomIn', key: 'Z', action: () => actions.addZoom(), disabled: () => notReady() || !state.active.hasPicture },
      '-',
      { label: 'Create subtitles automatically…', icon: 'subtitles', action: () => actions.autoSubtitles(), disabled: () => notReady() || !(state.active.voiceTrack || state.active.systemTrack) },
      { label: 'Add subtitle here', icon: 'plus', action: () => actions.addCue(), disabled: notReady },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['Record', [
      { label: 'Start recording', icon: 'recordDot', key: 'R', action: () => actions.startRecording(), disabled: () => phase() !== 'setup' || !state.active.session.any },
      { label: busyDoc()?.phase === 'paused' ? 'Resume' : 'Pause', icon: 'pause', key: 'P', action: () => actions.togglePause(), disabled: notRunning },
      { label: 'Stop', icon: 'stopSquare', key: 'R', action: () => actions.stopRecording(), disabled: notRunning },
      { label: 'Discard recording…', icon: 'trash', action: () => actions.discardRecording(), disabled: notRunning },
      '-',
      { label: 'Choose screen…', icon: 'screen', action: () => actions.pickScreen(), disabled: () => phase() !== 'setup' || !can.screen },
      { label: 'Countdown', icon: 'speed', submenu: [0, 3, 5, 10].map(n => ({ label: n ? t('{n} seconds', { n }) : t('No countdown'), raw: true, checked: SETTINGS.countdown === n, action: () => setSetting('countdown', n) })) },
      { label: 'Speaker notes…', icon: 'teleprompter', action: () => actions.showNotes(), disabled: () => !state.active },
    ]],
    ['View', [
      { label: 'Play / pause', icon: 'play', key: 'Space', action: () => viewer.player.toggle(), disabled: notReady },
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
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Screen Recorder', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function buildMenubar() {
  const mb = $('#menuBtn');
  mb.innerHTML = icon('menu', 20);
  mb.setAttribute('aria-label', t('Menu'));
  mb.addEventListener('click', () => {
    closeSheets();
    const r = mb.getBoundingClientRect();
    showMenu(menus().map(([label, items]) => ({ label, submenu: items })), r.left, r.bottom + 2);
  });
  const bar = $('#menubar');
  bar.replaceChildren(...menus().map(([label], k) => {
    const b = el('button.menubar-item', { role: 'menuitem', 'data-menu-trigger': '' }, t(label));
    const open = () => {
      const r = b.getBoundingClientRect();
      bar.querySelectorAll('.open').forEach(n => n.classList.remove('open'));
      showMenu(menus()[k][1], r.left, r.bottom + 2, { onClose: () => b.classList.remove('open') });
      b.classList.add('open');
    };
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (b.classList.contains('open')) closeMenus(); else open(); });
    b.addEventListener('pointerenter', () => { if (bar.querySelector('.open') && !b.classList.contains('open')) open(); });
    return b;
  }));
}

on('stagemenu', ({ x, y }) => {
  if (phase() !== 'ready') return;
  showMenu([
    { label: 'Play / pause', icon: 'play', key: 'Space', action: () => viewer.player.toggle() },
    { label: 'Start here', icon: 'skipStart', key: 'I', action: () => actions.setTrim('start') },
    { label: 'End here', icon: 'skipEnd', key: 'O', action: () => actions.setTrim('end') },
    { label: 'Cut out a part', icon: 'scissors', key: 'X', action: () => actions.addCut() },
    { label: 'Zoom in', icon: 'zoomIn', key: 'Z', action: () => actions.addZoom(), disabled: () => !state.active.hasPicture },
    { label: 'Add subtitle here', icon: 'subtitles', action: () => actions.addCue() },
    '-',
    { label: 'Save frame as image', icon: 'snapshot', action: () => actions.saveFrame() },
    { label: 'Export video…', icon: 'export', key: 'Mod+E', action: () => actions.exportDialog() },
  ], x, y);
});

// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true, always: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'new', icon: 'recordDot', tip: 'New recording', key: 'Mod+Alt+N', run: () => newRecording(), always: true, label: 'New recording' },
  { id: 'modes', icon: 'chevronDown', tip: 'Choose what to record', menu: newItems, always: true },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { id: 'frame', icon: 'snapshot', tip: 'Save frame as image', run: () => actions.saveFrame(), ready: true },
  { id: 'subs', icon: 'subtitles', tip: 'Subtitles', run: () => actions.showSubtitles(), ready: true, label: 'Subtitles' },
  { id: 'notes', icon: 'teleprompter', tip: 'Speaker notes', run: () => actions.showNotes(), label: 'Notes' },
  '~',
  { id: 'video', icon: 'film', tip: 'Edit in Video Studio', key: 'Mod+Shift+E', run: () => actions.toVideoStudio(), label: 'Edit in Video Studio', ready: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: () => toggleInspector() },
];

function buildToolbar() {
  $('#toolbar').replaceChildren(...TOOLBAR.map(item => {
    if (item === '|') return el('div.tb-sep');
    if (item === '~') return el('div.grow');
    if (item === '|m') return el('div.tb-sep.m-only.m-first');
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id } });
    b.innerHTML = icon(item.icon, item.id === 'modes' ? 12 : 20);
    b._item = item;
    if (item.mobile) b.classList.add('m-only'); else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.menu) b.dataset.menuTrigger = '';
    b.addEventListener('click', () => {
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); } else item.run();
    });
    return b;
  }));
  updateToolbar();
}

function updateToolbar() {
  const d = state.active, busy = !!busyDoc();
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const { id, ready, always } = b._item;
    b.disabled = id === 'undo' ? !d?.canUndo : id === 'redo' ? !d?.canRedo : id === 'new' || id === 'modes' ? busy : ready ? d?.phase !== 'ready' : !d && !always;
    if (id === 'inspector') b.classList.toggle('on', !!d && (isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed')));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  $('#statusbar').replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }), el('div.sb-msg', { id: 'statusMsg' }), el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your recordings stay on this device and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')));
}
function renderStatus() {
  const info = $('#sbInfo');
  if (!info) return;
  const d = state.active;
  info.textContent = !d ? ''
    : d.phase === 'ready' ? `${clock(d.length, true)} · ${formatBytes(Object.values(d.tracks).reduce((n, tr) => n + tr.blob.size, 0))} · ${t(d.stored ? 'Kept in this browser' : 'Not stored, please export')}`
      : d.phase === 'setup' ? t('Ready to record') : d.phase === 'processing' ? t('Preparing your recording…') : `${t(d.phase === 'paused' ? 'Paused' : d.phase === 'countdown' ? 'Get ready…' : 'Recording')} · ${clock(d.session?.seconds)}`;
}

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open) sidebar.show(sidebar.tab);
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  sidebar.show(document.body.classList.contains('side-collapsed') ? sidebar.tab : null);
}
function toggleInspector() {
  if (isMobile()) {
    const open = !document.body.classList.contains('insp-open');
    document.body.classList.remove('side-open');
    document.body.classList.toggle('insp-open', open);
  } else {
    document.body.classList.toggle('insp-collapsed');
    prefs('inspector', !document.body.classList.contains('insp-collapsed'));
  }
  updateToolbar();
}
function toggleFullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }

function applyTheme(theme) {
  setTheme(theme);
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const btn = $('#themeBtn');
  btn.innerHTML = icon(dark ? 'sun' : 'moon', 16);
  btn.dataset.tip = dark ? 'Light mode' : 'Dark mode';
  if (viewer.doc?.phase === 'ready') viewer.renderStrip();
}
onThemeChange(applyTheme);
$('#themeBtn').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

(() => {
  const split = $('#sideSplitter');
  const saved = prefs('sideWidth');
  if (saved) document.documentElement.style.setProperty('--side-w', `${saved}px`);
  split.addEventListener('pointerdown', e => {
    e.preventDefault();
    split.setPointerCapture(e.pointerId);
    const panel = $('#sidePanel');
    const start = panel.getBoundingClientRect().width, sx = e.clientX;
    const mv = ev => document.documentElement.style.setProperty('--side-w', `${Math.max(200, Math.min(480, start + ev.clientX - sx))}px`);
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help ─────────────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Recording', [['Mod+Alt+N', 'New recording'], ['R', 'Start or stop recording'], ['P', 'Pause or resume'], ['Escape', 'Cancel the countdown']]],
    ['Finished recording', [['Space', 'Play / pause'], ['←', 'Back 1 second'], ['→', 'Forward 1 second'], ['Home', 'To the start'], ['End', 'To the end'], ['I', 'Start here'], ['O', 'End here'], ['X', 'Cut out a part'], ['Z', 'Zoom in']]],
    ['File', [['Mod+E', 'Export video'], ['Mod+Shift+E', 'Edit in Video Studio'], ['Mod+P', 'Print'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 760, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div', el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', k === 'Escape' ? 'Esc' : keyLabel(k))), el('dd', t(d))]))))),
      el('p.muted', t('Shortcuts work while this tab is in front. In other windows, use the floating controls.'))),
  });
}

function showAbout() {
  dialog({
    title: 'About Screen Recorder', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }), el('h2', APP),
      el('p', t('Records your screen, camera and voice in your browser. Recordings are made, kept and exported on this device and are never uploaded.')),
      el('p.muted', t('Built with MediaRecorder, WebCodecs and Mediabunny. Works offline once loaded.'))),
  });
}

// ─── Start screen ─────────────────────────────────────────────────────────────

async function renderStart() {
  takes = await library.list();
  if (state.active) return;
  const card = (ic, title, desc, mode) => el('button.start-card', { onclick: () => newRecording(mode), dataset: { task: mode }, disabled: !can.screen && (mode === 'both' || mode === 'screen') },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const items = takes.slice(0, 12).map(r => el('div.recent', { class: 'recent take-card' },
    el('button.take-open', { title: r.name, onclick: () => actions.openTake(r.id) },
      el('span.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon(takeIcon(r), 32) }), el('span.take-time', clock(r.duration))),
      el('span.recent-name', r.name), el('span.recent-meta', new Date(r.date).toLocaleDateString())),
    el('button.recent-x', { 'data-tip': 'Delete recording…', 'aria-label': t('Delete recording…'), html: icon('close', 12), onclick: () => actions.deleteTake(r.id) })));
  $('#start').replaceChildren(el('div.start-inner',
    el('div.start-hero', el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Record your screen, camera and voice. Everything stays on your computer; nothing is uploaded.')))),
    el('div.start-drop.rec-start', { id: 'startDrop' },
      el('div', { html: icon('recordDot', 38) }),
      el('div.sd-title', t(can.screen ? 'Show it instead of explaining it' : 'Record yourself')),
      el('div.sd-sub', t(can.screen ? 'Move the camera, change the background and trim after recording.' : 'Phones cannot record their screen from a web page. Camera and voice work.')),
      el('div.row.center', el('button.btn.primary.lg', { id: 'startMain', onclick: () => newRecording(can.screen ? 'both' : 'camera') }, t('New recording'))),
      el('div.sd-keys', keyLabel('Mod+Alt+N')),
      el('div.sd-privacy', el('span', { html: icon('shield', 14) }), t('No sign-up, no watermark, no time limit.')),
      el('div.sd-privacy', t('Your recordings stay on this device and are never uploaded.'), checkNote())),
    el('div.start-grid',
      card('sceneBubble', 'Screen and camera', 'Tutorials and demos with your face in the corner', 'both'),
      card('screen', 'Screen only', 'A tab, a window or everything, with your voice', 'screen'),
      card('webcam', 'Camera only', 'Video messages and talks', 'camera'),
      card('mic', 'Voice only', 'Notes, voice-overs and podcasts', 'voice')),
    items.length ? el('div.start-recent', el('div.start-h', t('Your recordings')), el('div.recent-grid', ...items)) : null));
}

// ─── Drag and drop: nothing to open here, but a dropped file must never replace the page ──

addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
addEventListener('drop', e => {
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  toast(t('Screen Recorder only opens its own recordings. Use Video Studio for existing videos.'), { timeout: 6000, action: { label: t('Open Video Studio'), run: () => window.open('../video/', '_blank') } });
});

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(TEXTAREA|SELECT)$/.test(n.tagName) || (n.tagName === 'INPUT' && !/checkbox|radio|range|color/.test(n.type)));

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  if (document.querySelector('.backdrop.show')) return;
  if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { e.preventDefault(); newRecording(); return; }
  if (mod && !e.altKey) {
    if (k === 'e') { e.preventDefault(); if (e.shiftKey) actions.toVideoStudio(); else actions.exportDialog(); return; }
    if (k === 's') { e.preventDefault(); actions.exportDialog(); return; }
    if (k === 'w' && isMac && state.active) { e.preventDefault(); closeDoc(state.active); return; }
    if (e.key === 'F4' && !isMac && state.active) { e.preventDefault(); closeDoc(state.active); return; }
    if (isTyping(e.target)) return;
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (k === 'y') { e.preventDefault(); redo(); }
    return;
  }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (isTyping(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (e.key === 'Escape' && phase() === 'countdown') { actions.discardRecording(); return; }
  if (k === 'r' && !e.repeat) { if (phase() === 'setup') actions.startRecording(); else actions.stopRecording(); return; }
  if (k === 'p' && !e.repeat) { actions.togglePause(); return; }
  if (phase() !== 'ready') return;
  const p = viewer.player, d = state.active;
  if (e.target.type === 'range') return;
  const fn = {
    ' ': () => p.toggle(), arrowleft: () => p.seek(p.time - (e.shiftKey ? 5 : 1)), arrowright: () => p.seek(p.time + (e.shiftKey ? 5 : 1)),
    home: () => p.seek(d.trimStart), end: () => p.seek(d.trimEnd), i: () => actions.setTrim('start'), o: () => actions.setTrim('end'),
    x: () => actions.addCut(), z: () => actions.addZoom(),
    delete: () => viewer.sel && actions.removeRegion(viewer.sel.kind, viewer.sel.id), backspace: () => viewer.sel && actions.removeRegion(viewer.sel.kind, viewer.sel.id),
    escape: () => viewer.select(null),
  }[k];
  if (!fn) return;
  if (k === ' ' && e.target.closest?.('button, [role="radio"]')) return;   // Space presses the focused button
  e.preventDefault();
  fn();
});

addEventListener('beforeunload', e => {
  for (const d of state.docs) flushSave(d);
  if (state.docs.some(d => d.dirty || (d.capturing && d.phase !== 'countdown'))) { e.preventDefault(); e.returnValue = ''; }
});

if ('serviceWorker' in navigator && location.protocol !== 'file:' && !navigator.webdriver) navigator.serviceWorker.register('sw.js').catch(() => {});

// ─── Start ────────────────────────────────────────────────────────────────────

on('library', async () => { takes = await library.list(); });
buildMenubar();
buildToolbar();
buildStatus();
$('#mBackdrop').addEventListener('click', closeSheets);
$('#sidebar').addEventListener('click', e => { if (isMobile() && e.target.closest('.take-main')) closeSheets(); });
activate(null);
recover();

// Links such as /screen-recorder/#mode=voice open that kind of recording, waiting for a click
const linked = /[#&]mode=(both|screen|camera|voice)/.exec(location.hash)?.[1];
if (linked) { history.replaceState(null, '', location.pathname + location.search); newRecording(linked, { ask: false }); }

registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    can: form => form !== 'mp3' || ops.hasSound(state.active),
    project: () => actions.toVideoStudio(),   // opens Video Studio itself, with every recording on its own track
    png: async () => { const d = state.active; return { blob: await ops.stillFrame(d, viewer.player.time), name: `${ops.safeName(d.name)}.png` }; },
    mp4: () => tools.quickFile(app, 'mp4'),
    mp3: () => tools.quickFile(app, 'mp3'),
  },
  enabled: () => state.active?.phase === 'ready',
  items: exportItems,
  // PDF and print: one page with twelve frames of the recording
  pages: () => ops.storyboard(state.active, clock),
});

// For tests and debugging
window.screenRecorder = { state, app, actions, viewer, sidebar, library, ops, tools, SETTINGS, setSetting, newRecording, closeDoc, undo, redo, recover };

document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);
