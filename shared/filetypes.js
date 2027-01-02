// filetypes.js (shared): which editor opens which kind of file. One list for the main page and the
// "Open in…" menu. No DOM access, no imports.
//
//   editorsFor('report.pdf')                 → [{ app: 'pdf', task: 'open' }, …], best editor first
//   editorsFor('', 'image/png')              → the same by MIME type, for files without a known ending
//   kindOf('photo.heic')                     → 'heic'; '' when the ending is unknown
//   await sniff(file)                        → the ending that fits the file, by its content if the name doesn't help
//
// app is the folder, task the name in that editor's registerEntry() call (shared/entry.js).
// only: 'invoice' | 'resume' | 'qr' | 'website': the editor opens the file only if it is one.
// general: true: opens (almost) anything, so not a real suggestion (Hex Studio, Archive Studio for office files).
//
// List a pair only if the editor really turns the file into something useful. A new ending or editor goes here.

// kind: [endings, editors]. An editor is 'app', 'app:task' or 'app?only'.
const KINDS = {
  pdf: ['pdf', 'pdf resume?resume invoice?invoice'],
  word: ['docx dotx docm', 'document ebook resume?resume'],
  odt: ['odt ott', 'document ebook'],
  markdown: ['md markdown', 'text document ebook diagram'],
  text: ['txt', 'text document ebook'],
  log: ['text log nfo', 'text'],
  html: ['html htm', 'website text document ebook'],
  sheet: ['xlsx xlsm xls ods', 'spreadsheet chart'],
  sheet2: ['xlsb numbers', 'chart'],
  csv: ['csv tsv', 'spreadsheet chart text diagram'],
  tab: ['tab', 'spreadsheet chart text'],
  slides: ['pptx ppsx potx odp', 'presentation'],
  json: ['json', 'text spreadsheet chart resume?resume'],
  xml: ['xml', 'text invoice?invoice diagram?diagram'],
  ebook: ['epub', 'ebook'],
  image: ['jpg jpeg jfif png webp avif bmp', 'photo pdf:jpg-to-pdf design drawing meme logo animation color:picture video qr-code?qr 3d:picture'],
  heic: ['heic heif', 'photo'],
  tiff: ['tif tiff', 'photo'],
  raw: ['dng cr2 cr3 nef nrw arw orf rw2 raf pef srw', 'photo'],
  gif: ['gif', 'animation meme photo drawing'],
  apng: ['apng', 'animation photo'],
  svg: ['svg', 'logo drawing text color 3d:drawing'],
  psd: ['psd ora', 'drawing'],
  model: ['stl obj ply glb gltf', '3d'],
  model3mf: ['3mf', '3d archive'],   // a ZIP file inside
  video: ['mp4 mov webm m4v', 'video animation audio meme subtitle'],
  mkv: ['mkv', 'video animation subtitle'],
  audio: ['mp3 wav flac ogg oga opus m4a aac weba', 'audio music video subtitle'],
  midi: ['mid midi kar', 'midi music'],
  rmi: ['rmi', 'midi'],
  subtitles: ['srt vtt', 'subtitle text video'], subtitles2: ['ass ssa sbv sub lrc ttml dfxp', 'subtitle text'],
  font: ['ttf otf woff woff2 ttc otc', 'font'],
  zip: ['zip', 'archive website?website'],
  archive: ['rar 7z tar tgz gz xz txz bz2 tbz2 zst tzst lzma cab lzh lha arj cpio deb rpm wim xar cbr cb7 jar apk cbz kmz xpi ipa war vsix whl nupkg', 'archive'],
  diagram: ['drawio dio mmd mermaid', 'diagram text'],
  style: ['css scss', 'text color'],
  swatches: ['ase aco swatches gpl palette', 'color'],
  typescript: ['ts mts', 'text video'], // also the ending of camera and TV recordings
  code: ['jsonc geojson webmanifest har ipynb xhtml vue svelte less sass js mjs cjs jsx tsx cts py pyw pyi sql psql mysql xsd xsl xslt plist rss atom '
    + 'csproj xaml kml gpx resx yaml yml sh bash zsh ksh fish env c h cpp cc cxx hpp hh hxx ino cs csx java go rs php phtml rb kt kts swift lua r rmd '
    + 'ini toml cfg conf properties dockerfile diff patch', 'text'],
  // The editors' own project files
  photoproject: ['photo', 'photo'], anim: ['anim', 'animation'], chart: ['chart', 'chart'], meme: ['meme', 'meme'], design: ['design', 'design'], vstudio: ['vstudio', 'video'], song: ['musicproj', 'music'], audioproj: ['audioproj', 'audio'], subs: ['subs', 'subtitle'],
  binary: ['hex ihex ihx srec s19 s28 s37 mot bin dat rom dump dmp exe dll so o elf class dex img', 'hex'],
  image2: ['iso dmg msi pkg', 'archive hex'],
};
// These are ZIP files inside, so Archive Studio can show their parts.
const ZIPPED = new Set('docx dotx docm xlsx xlsm odt ott ods pptx ppsx potx odp epub'.split(' '));

const MIME = {
  'application/pdf': 'pdf', 'application/epub+zip': 'epub', 'application/zip': 'zip', 'application/x-zip-compressed': 'zip', 'application/gzip': 'gz', 'application/x-tar': 'tar', 'application/vnd.rar': 'rar', 'application/x-rar-compressed': 'rar', 'application/x-7z-compressed': '7z',
  'application/json': 'json', 'application/xml': 'xml', 'text/xml': 'xml', 'text/html': 'html', 'text/csv': 'csv', 'text/tab-separated-values': 'tsv', 'text/markdown': 'md', 'text/css': 'css',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'application/vnd.oasis.opendocument.text': 'odt', 'application/vnd.oasis.opendocument.text-template': 'ott', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx', 'application/vnd.ms-excel': 'xls',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods', 'application/vnd.oasis.opendocument.presentation': 'odp',
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/bmp': 'bmp', 'image/gif': 'gif', 'image/apng': 'apng', 'image/svg+xml': 'svg', 'image/tiff': 'tif', 'image/heic': 'heic', 'image/heif': 'heif', 'image/vnd.adobe.photoshop': 'psd',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-m4v': 'm4v', 'video/x-matroska': 'mkv', 'video/matroska': 'mkv',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/webm': 'weba', 'audio/opus': 'opus',
  'audio/midi': 'mid', 'audio/x-midi': 'mid', 'audio/mid': 'mid', 'text/vtt': 'vtt',
  'model/stl': 'stl', 'model/x.stl-binary': 'stl', 'model/x.stl-ascii': 'stl', 'application/sla': 'stl', 'application/vnd.ms-pki.stl': 'stl', 'model/3mf': '3mf', 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml': '3mf', 'model/obj': 'obj', 'model/gltf-binary': 'glb', 'model/gltf+json': 'gltf',
  'font/ttf': 'ttf', 'font/otf': 'otf', 'font/woff': 'woff', 'font/woff2': 'woff2',
};

const BY_EXT = new Map();
for (const [kind, [exts, editors]] of Object.entries(KINDS)) {
  const list = editors.split(' ').map(s => {
    const [, app, task = 'open', only] = /^([\w-]+)(?::([\w-]+))?(?:\?(\w+))?$/.exec(s);
    return only ? { app, task, only } : { app, task };
  });
  for (const x of exts.split(' ')) BY_EXT.set(x, { kind, list });
}

/** The known ending of a file name (or of a bare 'pdf' / '.pdf'), else the one that fits the MIME type, else ''. */
export function extOf(nameOrExt = '', mime = '') {
  const x = String(nameOrExt).toLowerCase().split('.').pop().trim();
  if (BY_EXT.has(x)) return x;
  const m = String(mime).toLowerCase().split(';')[0].trim();
  return MIME[m] || (m.startsWith('text/') ? 'txt' : '');
}

export const kindOf = (nameOrExt, mime) => BY_EXT.get(extOf(nameOrExt, mime))?.kind || '';

/** The editors for a file, best first; the general ones come last. Never empty: Hex Studio opens everything. */
export function editorsFor(nameOrExt, mime) {
  const x = extOf(nameOrExt, mime);
  const list = (BY_EXT.get(x)?.list || []).map(e => ({ ...e }));
  if (ZIPPED.has(x)) list.push({ app: 'archive', task: 'open', general: true });
  if (!list.some(e => e.app === 'hex')) list.push({ app: 'hex', task: 'open', general: true });
  return list;
}

/** All endings an editor opens as a real suggestion, e.g. for a search for "mp4". */
export const extensionsOf = app => [...BY_EXT].filter(([, v]) => v.list.some(e => e.app === app)).map(([x]) => x);

const MAGIC = [
  [/^%PDF-/, 'pdf'], [/^\x89PNG/, 'png'], [/^\xff\xd8\xff/, 'jpg'], [/^GIF8/, 'gif'], [/^RIFF[^]{4}WEBP/, 'webp'], [/^RIFF[^]{4}WAVE/, 'wav'], [/^BM[^]{4}\0\0\0\0/, 'bmp'],
  [/^[^]{4}ftyp(heic|heix|hevc|mif1|msf1)/, 'heic'], [/^[^]{4}ftypavi[fs]/, 'avif'], [/^[^]{4}ftypqt/, 'mov'], [/^[^]{4}ftypM4A/, 'm4a'], [/^[^]{4}ftyp/, 'mp4'],
  [/^\x1a\x45\xdf\xa3[^]*webm/, 'webm'], [/^\x1a\x45\xdf\xa3/, 'mkv'], [/^ID3|^\xff[\xfb\xf3\xf2]/, 'mp3'], [/^fLaC/, 'flac'], [/^OggS/, 'ogg'], [/^MThd/, 'mid'],
  [/^PK\x03\x04[^]*mimetypeapplication\/epub\+zip/, 'epub'], [/^PK\x03\x04[^]*mimetypeapplication\/vnd\.oasis\.opendocument\.text/, 'odt'], [/^PK\x03\x04[^]*word\//, 'docx'], [/^PK\x03\x04[^]*xl\//, 'xlsx'], [/^PK\x03\x04[^]*ppt\//, 'pptx'], [/^PK\x03\x04/, 'zip'],
  [/^\x1f\x8b/, 'gz'], [/^Rar!\x1a\x07/, 'rar'], [/^7z\xbc\xaf\x27\x1c/, '7z'], [/^\xfd7zXZ/, 'xz'], [/^8BPS/, 'psd'], [/^II\*\0|^MM\0\*/, 'tif'], [/^wOF2/, 'woff2'], [/^wOFF/, 'woff'], [/^OTTO/, 'otf'], [/^\0\x01\0\0\0/, 'ttf'],
];

/** The ending that fits a file. Looks into the file only when its name and type say nothing. '' = nothing known. */
export async function sniff(file) {
  const known = extOf(file.name, file.type);
  if (known) return known;
  // An ending we know nothing about still counts if the content is something we can open.
  const bytes = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  if (!bytes.length) return '';
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  const hit = MAGIC.find(([re]) => re.test(s));
  if (hit) return hit[1];
  if (bytes.includes(0)) return '';
  // The cut may fall inside a character, so allow an incomplete one at the end.
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true }); } catch { return ''; }
  const head = s.replace(/^\xef\xbb\xbf/, '').trimStart();
  return /^<!doctype html|^<html/i.test(head) ? 'html' : /^<svg/i.test(head) ? 'svg' : /^<\?xml/.test(head) ? 'xml' : 'txt';
}
