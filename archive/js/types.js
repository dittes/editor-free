// types.js
// What kind of file is it? By name first; the viewer looks at the content as well.

import { extOf } from './doc.js';

const GROUPS = {
  image: 'png jpg jpeg jfif gif webp avif svg bmp ico',
  picture: 'heic heif tif tiff psd raw cr2 nef dng ai eps',
  audio: 'mp3 wav ogg oga opus m4a aac flac weba',
  video: 'mp4 m4v webm mov ogv mkv avi',
  text: 'txt md markdown log csv tsv json json5 jsonl xml html htm xhtml css scss less js mjs cjs ts tsx jsx vue svelte py rb php java kt c h cpp hpp cc cs go rs swift sh bash zsh bat cmd ps1 sql yml yaml toml ini cfg conf env properties gradle tex srt vtt ics vcf rtf po pot diff patch gitignore gitattributes editorconfig opf ncx rels plist lock mf sf svgz nfo readme license',
  archive: 'zip jar apk epub docx xlsx pptx odt ods odp cbz war ear xpi aar ipa kmz 3mf vsix whl tar tgz gz crx nupkg',
  foreign: 'rar 7z bz2 xz zst lz tbz2 txz cab iso dmg arj lzh z01 cbr',
  document: 'pdf doc xls ppt pages numbers key',
  font: 'ttf otf woff woff2 ttc',
  program: 'exe msi dll app deb rpm so dylib com scr class',
};
const BY_EXT = new Map(Object.entries(GROUPS).flatMap(([k, v]) => v.split(' ').map(x => [x, k])));
const ICON = { image: 'image', picture: 'image', audio: 'music', video: 'film', text: 'fileText', archive: 'zip', foreign: 'zip', document: 'fileText', font: 'textT', program: 'gear' };
const LABEL = { image: 'Picture', picture: 'Picture', audio: 'Audio', video: 'Video', text: 'Text', archive: 'Archive', foreign: 'Archive', document: 'Document', font: 'Font', program: 'Program' };
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', weba: 'audio/webm', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg', mkv: 'video/x-matroska' };

const OFFICE = new Set('docx xlsx pptx odt ods odp'.split(' '));
export const kindOf = path => BY_EXT.get(extOf(path) || path.split('/').pop().toLowerCase()) || 'other';
export const iconOf = path => ICON[kindOf(path)] || 'file';
export const typeLabel = path => (OFFICE.has(extOf(path)) ? 'Document' : LABEL[kindOf(path)] || 'File');
export const mimeOf = path => MIME[extOf(path)] || 'application/octet-stream';

/** Formats that are packed already: another round costs time and saves nothing. */
const PACKED = new Set('jpg jpeg jfif png gif webp avif heic heif mp3 ogg oga opus m4a aac flac weba mp4 m4v webm mov ogv mkv avi zip jar apk epub docx xlsx pptx odt ods odp cbz cbr war xpi ipa kmz 3mf vsix whl tgz gz crx nupkg rar 7z bz2 xz zst tbz2 txz woff woff2 dmg'.split(' '));
export const isPacked = path => PACKED.has(extOf(path));
