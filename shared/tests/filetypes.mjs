// Checks shared/filetypes.js without a browser. Usage: node shared/tests/filetypes.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { editorsFor, extensionsOf, extOf, kindOf, sniff } from '../filetypes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let bad = 0;
const is = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log(ok ? '✓' : '✗', name, ok ? '' : `${JSON.stringify(got)} instead of ${JSON.stringify(want)}`); };
const first = (...a) => editorsFor(...a)[0].app;

is('best editor', ['a.PDF', 'b.docx', '.xlsx', 'mp4', 'x.y.jpg', 'g.gif', 'z.zip', 'f.woff2', 's.svg'].map(n => first(n)), ['pdf', 'document', 'spreadsheet', 'video', 'photo', 'animation', 'archive', 'font', 'logo']);
is('by MIME type', [first('blob', 'image/png'), first('', 'application/pdf'), first('notes', 'text/plain; charset=utf-8')], ['photo', 'pdf', 'text']);
is('unknown files: only Hex Studio', editorsFor('a.qqq'), [{ app: 'hex', task: 'open', general: true }]);
is('general ones last', editorsFor('a.docx').filter(e => e.general).map(e => e.app), ['archive', 'hex']);
is('hex files: Hex Studio is a real suggestion', editorsFor('a.bin'), [{ app: 'hex', task: 'open' }]);
is('endings', [extOf('README'), extOf('a.tar.gz'), kindOf('p.heic')], ['', 'gz', 'heic']);
is('search by ending', extensionsOf('presentation'), ['pptx', 'ppsx', 'potx', 'odp']);
const file = (s, name = 'noname') => new File([s], name);
is('by content', await Promise.all([file('%PDF-1.7'), file('Grüße'), file(new Uint8Array([0, 1, 2])), file('<!DOCTYPE html><p>'), file('%PDF-1.7', 'a.xyz'), file(''), file('Rar!\x1a\x07\x01\x00')].map(sniff)), ['pdf', 'txt', '', 'html', 'pdf', '', 'rar']);

// Every task in the list must exist in its editor.
const pairs = new Set();
for (const app of fs.readdirSync(ROOT)) for (const x of extensionsOf(app)) for (const e of editorsFor(x)) pairs.add(`${e.app}:${e.task}`);
const missing = [...pairs].filter(p => {
  const [app, task] = p.split(':');
  const js = fs.readFileSync(path.join(ROOT, app, 'js/app.js'), 'utf8');
  // The tasks are listed in the call, or in a table that the call names.
  return ![js.indexOf('registerEntry({'), js.indexOf('const TASKS = {')].some(at => at >= 0 && new RegExp(`(^|[\\s{,])'?${task}'?\\s*[:,(]`).test(js.slice(at, at + 2500)));
});
is(`${pairs.size} pairs of editor and task exist`, missing, []);
process.exit(bad ? 1 : 0);
