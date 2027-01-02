// open-in.js (shared): "Open in…" sends the open work straight to another editor.
//  - ROUTES says which editors make sense for each app and in which form the work arrives there.
//  - Each app says how it makes those forms: registerExport({ …, openIn: { png: () => file, … } }).
//    A maker returns one or several of { blob | bytes, name, mime? }, or nothing when it already told the user why.
//  - Apps with files of any kind (Text, Hex, Archive) give openIn.file instead; filetypes.js then knows the editors.
// The file is handed over with entry.js, inside this browser. The other editor opens it in a new tab.

import { LANG } from './i18n.js';
import { dialog, el, progress, toast } from './ui.js';
import { send } from './entry.js';
import { APPS } from './suite.js';
import { editorsFor } from './filetypes.js';

/** from → [to, form], the most useful editor first; of two forms for one editor the first possible one counts. Every form needs a maker in the app it comes from. */
export const ROUTES = {
  pdf: [['document', 'docx'], ['spreadsheet', 'xlsx'], ['presentation', 'pptx'], ['photo', 'png'], ['text', 'txt']],
  document: [['pdf', 'pdf'], ['ebook', 'docx'], ['website', 'html'], ['text', 'txt']],
  spreadsheet: [['chart', 'xlsx'], ['pdf', 'pdf'], ['text', 'csv']],
  chart: [['presentation', 'png'], ['document', 'png'], ['design', 'png'], ['spreadsheet', 'csv'], ['pdf', 'pdf'], ['photo', 'png'], ['drawing', 'png']],
  presentation: [['pdf', 'pdf'], ['photo', 'png'], ['drawing', 'png']],
  resume: [['pdf', 'pdf'], ['document', 'docx'], ['text', 'txt']],
  invoice: [['pdf', 'pdf']],
  photo: [['design', 'png'], ['drawing', 'png'], ['meme', 'png'], ['presentation', 'png'], ['document', 'png'], ['pdf', 'pdf'], ['animation', 'png'], ['video', 'png'], ['color', 'png']],
  design: [['photo', 'png'], ['pdf', 'pdf'], ['presentation', 'png'], ['document', 'png'], ['video', 'png'], ['animation', 'png'], ['drawing', 'png']],
  drawing: [['photo', 'png'], ['design', 'png'], ['animation', 'png'], ['meme', 'png'], ['presentation', 'png'], ['document', 'png'], ['pdf', 'pdf'], ['video', 'png']],
  meme: [['photo', 'png'], ['animation', 'gif'], ['animation', 'png'], ['presentation', 'png'], ['document', 'png']],
  animation: [['video', 'mp4'], ['meme', 'gif'], ['presentation', 'mp4'], ['photo', 'png']],
  video: [['audio', 'mp3'], ['animation', 'mp4'], ['presentation', 'mp4'], ['photo', 'png']],
  subtitle: [['video', 'srt'], ['document', 'txt'], ['text', 'srt']],
  'screen-recorder': [['video', 'project'], ['presentation', 'mp4'], ['animation', 'mp4'], ['audio', 'mp3'], ['photo', 'png']],
  audio: [['music', 'wav'], ['video', 'mp3']],
  midi: [['music', 'mid'], ['audio', 'wav']],
  music: [['audio', 'wav'], ['video', 'mp3'], ['midi', 'mid']],
  logo: [['design', 'png'], ['presentation', 'png'], ['document', 'png'], ['photo', 'png'], ['drawing', 'png'], ['pdf', 'pdf'], ['color', 'svg'], ['3d', 'svg']],
  color: [['text', 'css'], ['document', 'png'], ['presentation', 'png'], ['pdf', 'pdf']],
  font: [['pdf', 'pdf']],
  '3d': [['photo', 'png'], ['presentation', 'png'], ['document', 'png'], ['pdf', 'pdf']],
  website: [['text', 'html'], ['document', 'html'], ['ebook', 'html']],
  diagram: [['presentation', 'png'], ['document', 'png'], ['pdf', 'pdf'], ['photo', 'png'], ['drawing', 'png'], ['text', 'mmd']],
  'qr-code': [['design', 'png'], ['document', 'png'], ['presentation', 'png'], ['pdf', 'pdf'], ['photo', 'png'], ['logo', 'svg'], ['3d', 'svg']],
  ebook: [['document', 'docx'], ['website', 'html'], ['text', 'txt']],
};

const TEXT = {
  en: { open: 'Open in…', busy: 'Preparing the file…', ready: 'Your file is ready.', go: 'Open {app}', cancel: 'Cancel', store: 'The file could not be handed over, because this browser does not allow storage here. Export it and open it in {app} instead.', full: 'The file could not be handed over, because there is not enough free storage. Export it and open it in {app} instead.', fail: 'The file could not be handed over: {msg}',
    as: { image: 'as picture', pdf: 'as PDF', text: 'as text', table: 'as table', docx: 'as Word document', pptx: 'as PowerPoint', html: 'as web page', video: 'as video', sound: 'as sound', gif: 'as GIF', mid: 'as MIDI', svg: 'as SVG', css: 'as CSS', project: 'as project' } },
  de: { open: 'Öffnen in…', busy: 'Datei wird vorbereitet…', ready: 'Deine Datei ist fertig.', go: '{app} öffnen', cancel: 'Abbrechen', store: 'Die Datei konnte nicht übergeben werden, weil dieser Browser hier keinen Speicher erlaubt. Exportiere sie und öffne sie dann in {app}.', full: 'Die Datei konnte nicht übergeben werden, weil zu wenig Speicherplatz frei ist. Exportiere sie und öffne sie dann in {app}.', fail: 'Die Datei konnte nicht übergeben werden: {msg}',
    as: { image: 'als Bild', pdf: 'als PDF', text: 'als Text', table: 'als Tabelle', docx: 'als Word-Dokument', pptx: 'als PowerPoint', html: 'als Webseite', video: 'als Video', sound: 'als Ton', gif: 'als GIF', mid: 'als MIDI', svg: 'als SVG', css: 'als CSS', project: 'als Projekt' } },
  fr: { open: 'Ouvrir dans…', busy: 'Préparation du fichier…', ready: 'Votre fichier est prêt.', go: 'Ouvrir {app}', cancel: 'Annuler', store: 'Le fichier n’a pas pu être transmis, car ce navigateur n’autorise pas le stockage ici. Exportez-le, puis ouvrez-le dans {app}.', full: 'Le fichier n’a pas pu être transmis, car il n’y a pas assez d’espace libre. Exportez-le, puis ouvrez-le dans {app}.', fail: 'Le fichier n’a pas pu être transmis : {msg}',
    as: { image: 'en image', pdf: 'en PDF', text: 'en texte', table: 'en tableau', docx: 'en document Word', pptx: 'en PowerPoint', html: 'en page web', video: 'en vidéo', sound: 'en audio', gif: 'en GIF', mid: 'en MIDI', svg: 'en SVG', css: 'en CSS', project: 'en projet' } },
  es: { open: 'Abrir en…', busy: 'Preparando el archivo…', ready: 'Tu archivo está listo.', go: 'Abrir {app}', cancel: 'Cancelar', store: 'No se pudo pasar el archivo porque este navegador no permite guardar datos aquí. Expórtalo y ábrelo en {app}.', full: 'No se pudo pasar el archivo porque no hay suficiente espacio libre. Expórtalo y ábrelo en {app}.', fail: 'No se pudo pasar el archivo: {msg}',
    as: { image: 'como imagen', pdf: 'como PDF', text: 'como texto', table: 'como tabla', docx: 'como documento de Word', pptx: 'como PowerPoint', html: 'como página web', video: 'como vídeo', sound: 'como audio', gif: 'como GIF', mid: 'como MIDI', svg: 'como SVG', css: 'como CSS', project: 'como proyecto' } },
  cs: { open: 'Otevřít v…', busy: 'Příprava souboru…', ready: 'Soubor je připraven.', go: 'Otevřít {app}', cancel: 'Zrušit', store: 'Soubor se nepodařilo předat, protože tento prohlížeč zde nepovoluje ukládání. Exportujte ho a otevřete v {app}.', full: 'Soubor se nepodařilo předat, protože není dost volného místa. Exportujte ho a otevřete v {app}.', fail: 'Soubor se nepodařilo předat: {msg}',
    as: { image: 'jako obrázek', pdf: 'jako PDF', text: 'jako text', table: 'jako tabulka', docx: 'jako dokument Word', pptx: 'jako PowerPoint', html: 'jako webová stránka', video: 'jako video', sound: 'jako zvuk', gif: 'jako GIF', mid: 'jako MIDI', svg: 'jako SVG', css: 'jako CSS', project: 'jako projekt' } },
  pl: { open: 'Otwórz w…', busy: 'Przygotowywanie pliku…', ready: 'Plik jest gotowy.', go: 'Otwórz {app}', cancel: 'Anuluj', store: 'Nie udało się przekazać pliku, ponieważ ta przeglądarka nie pozwala tu na zapis danych. Wyeksportuj go i otwórz w {app}.', full: 'Nie udało się przekazać pliku, ponieważ brakuje wolnego miejsca. Wyeksportuj go i otwórz w {app}.', fail: 'Nie udało się przekazać pliku: {msg}',
    as: { image: 'jako obraz', pdf: 'jako PDF', text: 'jako tekst', table: 'jako tabela', docx: 'jako dokument Word', pptx: 'jako PowerPoint', html: 'jako strona WWW', video: 'jako film', sound: 'jako dźwięk', gif: 'jako GIF', mid: 'jako MIDI', svg: 'jako SVG', css: 'jako CSS', project: 'jako projekt' } },
};
const T = TEXT[LANG] || TEXT.en;
const fill = (s, p) => s.replace(/\{(\w+)\}/g, (_, k) => p[k]);

const HINT = { png: 'image', txt: 'text', srt: 'text', mmd: 'text', csv: 'table', xlsx: 'table', mp4: 'video', mp3: 'sound', wav: 'sound' };
const MIME = {
  png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', pdf: 'application/pdf', txt: 'text/plain', srt: 'application/x-subrip', mmd: 'text/plain', csv: 'text/csv', css: 'text/css', html: 'text/html',
  mp4: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', mid: 'audio/midi',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 4H20v6.5M20 4l-9 9M17.5 14v4.5A1.5 1.5 0 0 1 16 20H5.5A1.5 1.5 0 0 1 4 18.5V8a1.5 1.5 0 0 1 1.5-1.5H10"/></svg>';
const NAMES = new Map(APPS);
const here = new URL('.', document.baseURI).pathname.split('/').filter(Boolean).at(-1) || '';

function toFile(x, form) {
  if (x instanceof File) return x;
  const data = x.blob ?? x.bytes ?? x.data, ext = x.name.split('.').pop().toLowerCase();
  return new File([data], x.name, { type: x.mime || data.type || MIME[ext] || MIME[form] || '' });
}

/** Makes the file, keeps it for the other editor and opens that in a new tab. */
export async function openIn({ app, task = 'open', form = '', make }) {
  const name = NAMES.get(app);
  let id, p = null;
  // Makers with their own progress window are done before this one would show
  const timer = setTimeout(() => { if (!document.querySelector('.progress-backdrop')) p = progress(T.busy); }, 250);
  try {
    // The tab is opened when the file is there: a tab in the background would draw and convert only slowly.
    const made = await make();
    if (!made) return null;
    const files = [made].flat().map(x => toFile(x, form));
    id = await send(files);
  } catch (err) {
    if (err?.name === 'AbortError') return null;
    console.error(err);
    toast(fill(T.fail, { msg: err?.message || err }), { kind: 'error', timeout: 8000 });
    return null;
  } finally { clearTimeout(timer); p?.done(); }
  if (!id) {
    const free = await navigator.storage?.estimate?.().catch(() => null);
    toast(fill(free?.quota && free.quota - free.usage < 50e6 ? T.full : T.store, { app: name }), { kind: 'error', timeout: 9000 });
    return null;
  }
  const url = new URL(`../${app}/?task=${encodeURIComponent(task)}&files=${id}`, document.baseURI).href;
  return openTab(url, name);
}

/** Browsers block a new tab when the click was too long ago: then one more click opens it. */
async function openTab(url, name) {
  const win = window.open(url, '_blank');
  if (win) { win.opener = null; return url; }
  const ok = await dialog({
    title: fill(T.go, { app: name }), width: 380, body: el('p.dlg-text', T.ready),
    buttons: [{ label: T.cancel, value: null }, { label: fill(T.go, { app: name }), value: true, primary: true }],
  });
  if (!ok) return null;
  const again = window.open(url, '_blank');
  if (again) again.opener = null; else location.assign(url);
  return url;
}

/** The menu rows for what is open now. makers: see the top of this file. */
export function openInItems(makers) {
  if (!makers) return [];
  const row = (app, form, action, task) => ({
    label: NAMES.get(app), raw: true, image: new URL(`../${app}/icons/icon.svg`, document.baseURI).href,
    hint: T.as[HINT[form] || form], openIn: { app, form }, action: action || (() => openIn({ app, task, form, make: () => makers[form]() })),
  });
  if (makers.file) {
    const f = makers.file();   // { name, type?, make } or null
    if (!f) return [];
    return editorsFor(f.name, f.type || '').filter(e => e.app !== here && !e.general && !e.only && NAMES.has(e.app))
      .map(({ app, task }) => row(app, '', () => openIn({ app, task, make: f.make })));
  }
  const can = form => makers[form] && (!makers.can || makers.can(form));
  return (ROUTES[here] || []).filter(([, form]) => can(form)).filter(([app], i, all) => all.findIndex(r => r[0] === app) === i).map(([app, form]) => row(app, form));
}

/** One "Open in…" entry with a submenu, for the Export button and the File menu. */
export function openInMenu(makers, disabled) {
  const off = disabled || !makers, items = off ? [] : openInItems(makers);
  return { label: T.open, raw: true, svg: ICON, submenu: items, disabled: off || !items.length };
}
