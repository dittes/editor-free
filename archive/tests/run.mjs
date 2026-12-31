// End-to-end tests in Chromium. Usage: node tests/run.mjs [url] [workDir]
// First: python3 -I tests/fixtures.py <workDir>/in. Afterwards verify.py checks the written archives with other tools.
// SECTIONS=open,edit,save,password,extract,check,add,big,seven,phone limits the run. The browser's private file system stands in for the file dialogs.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const url = process.argv[2] || 'http://localhost:8140/archive/', dir = process.argv[3] || '/tmp/arc';
fs.mkdirSync(`${dir}/out`, { recursive: true });
const browser = await pw.chromium.launch();
let passed = 0; const failed = [];

async function section(name, fn, { pickers = false, ...opts } = {}) {
  const options = { viewport: { width: 1400, height: 900 }, locale: 'en-GB', acceptDownloads: true, ...opts };
  // A normal profile where files are remembered: in a private window Chromium 153 crashes when it reads such a file handle back from IndexedDB
  const ctx = pickers ? await pw.chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'archive-')), options) : await browser.newContext(options), page = await ctx.newPage(), log = [], errors = [];
  page.setDefaultTimeout(8000);
  await ctx.addInitScript(on => {
    if (!on) { delete window.showSaveFilePicker; delete window.showOpenFilePicker; delete window.showDirectoryPicker; return; }
    const root = () => navigator.storage.getDirectory();
    window.showSaveFilePicker = async o => (await root()).getFileHandle(window.saveAsName || o.suggestedName, { create: true });
    window.showOpenFilePicker = async () => [await (await root()).getFileHandle(window.openName)];
    window.showDirectoryPicker = async () => (await root()).getDirectoryHandle(window.dirName || 'target', { create: true });
  }, pickers);
  page.on('pageerror', e => errors.push(e.stack)); page.on('crash', () => errors.push('the page crashed'));
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
  page.on('request', r => { if (!r.url().startsWith(new URL(url).origin) && !/^(blob|data):/.test(r.url()) && !/goatcounter/.test(r.url())) errors.push(`outside request: ${r.url()}`); });
  const ok = (what, good, info) => { if (good) passed++; else failed.push(`${name}: ${what}`); log.push(`  ${good ? '✓' : '✗'} ${what}${good || info === undefined ? '' : `  ${JSON.stringify(info).slice(0, 500)}`}`); };
  const S = (f, a) => page.evaluate(f, a);
  const T = {
    page, ok, S, errors, wait: ms => page.waitForTimeout(ms), key: k => page.keyboard.press(k),
    load: async (file, as) => { const b = fs.readFileSync(`${dir}/in/${file}`).toString('base64'); await S(async ([x, n]) => { await archiveStudio.openFile(new File([Uint8Array.from(atob(x), c => c.charCodeAt(0))], n)); }, [b, as || file]); await page.waitForTimeout(120); },
    /** Puts a fixture into the private file system and opens it with a handle, as a real file dialog would. */
    loadHandle: async file => { const b = fs.readFileSync(`${dir}/in/${file}`).toString('base64'); await S(async ([x, n]) => { const h = await (await navigator.storage.getDirectory()).getFileHandle(n, { create: true }), w = await h.createWritable(); await w.write(Uint8Array.from(atob(x), c => c.charCodeAt(0))); await w.close(); await archiveStudio.openFile(await h.getFile(), { handle: h }); }, [b, file]); await page.waitForTimeout(120); },
    paths: () => S(() => archiveStudio.state.active.entries.map(e => e.path + (e.dir ? '/' : ''))),
    rows: () => S(() => archiveStudio.viewer.rows.map(r => r.name)),
    text: p => S(async p => { const e = archiveStudio.state.active.entries.find(x => x.path === p); return (await e.content.data()).text(); }, p),
    row: n => page.locator('.fl-row', { has: page.locator(`bdi:text-is("${n}")`) }),
    toast: () => page.locator('.toast').last().textContent(),
    /** The bytes a plain save would write. */
    write: async (out, o = {}) => { const s = await S(async o => { const d = archiveStudio.state.active, { blob } = await archiveStudio.ops.pack(d.entries, { format: d.format, level: d.level, comment: d.comment, name: d.name, ...o }), u = new Uint8Array(await blob.arrayBuffer()); let r = ''; for (let i = 0; i < u.length; i += 8192) r += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(r); }, o); fs.writeFileSync(`${dir}/out/${out}`, Buffer.from(s, 'base64')); },
    accept: async () => { await page.click('.backdrop.show .dlg-footer .primary'); await page.waitForTimeout(200); },
    idle: async () => { await page.waitForTimeout(80); await page.waitForFunction(() => !document.querySelector('.progress-backdrop')); await page.waitForTimeout(80); },
  };
  try { await page.goto(url); await page.waitForSelector('.start-card'); await fn(T); } catch (e) { ok(`runs to the end (${e.stack.split('\n').filter(x => /Error|run\.mjs|evaluate/.test(x)).slice(0, 4).join(' | ')})`, false); await page.screenshot({ path: `${dir}/fail-${name}.png` }).catch(e2 => log.push(`    no picture: ${e2.message.split('\n')[0]}`)); }
  ok('no errors in the console', !errors.length, errors);
  await ctx.close();
  console.log(`${name}\n${log.join('\n')}`);
}

const sections = {
  open: [async T => {
    const { page, ok, load, rows, paths, text, S, wait } = T;
    ok('start screen has 8 cards, 4 per row', await S(() => { const c = [...document.querySelectorAll('.start-card')], y = c[0].getBoundingClientRect().top; return c.length === 8 && c.filter(x => Math.abs(x.getBoundingClientRect().top - y) < 2).length === 4; }));
    await load('basic.zip');
    ok('folders first, then names', JSON.stringify(await rows()) === JSON.stringify(['docs', 'empty', 'pics', 'evil.svg', 'noise.bin', 'page.html', 'readme.txt']), await rows());
    ok('comment', await page.inputValue('.inspector textarea') === 'Made by Python');
    ok('TAR whose first name starts with P', await S(async () => { const { ops } = archiveStudio, z = await ops.openArchive(new File([(await ops.pack(ops.newEntries([{ path: 'Photo.txt', file: new File(['hi'], 'Photo.txt') }], '', null), { format: 'tar' })).blob], 'p.tar')); return z.format === 'tar' && z.entries[0].path === 'Photo.txt'; }));
    ok('unpacks', (await text('docs/deep/er/data.json')) === '{"a": 1}');
    await T.row('docs').dblclick(); ok('double click opens a folder', (await rows()).join() === 'deep,manual.md', await rows());
    await page.keyboard.press('Backspace'); await wait(50); ok('Backspace goes up and selects the folder', await S(() => archiveStudio.viewer.selected[0]?.name) === 'docs');
    await page.fill('.fl-search input', '*.PNG'); ok('search with a wildcard', (await rows()).sort().join() === 'blue.png,größe – 日本.png', await rows()); await page.fill('.fl-search input', ''); 
    await page.click('.fl-head .c-size'); ok('sort by size, largest first', (await rows())[3] === 'noise.bin', await rows()); await page.click('.fl-head .c-name');
    await T.row('evil.svg').click(); await page.waitForSelector('.insp-preview img'); await T.row('evil.svg').dblclick(); await page.waitForSelector('.pv-box img'); await page.keyboard.press('Escape');
    await T.row('page.html').dblclick(); await page.waitForSelector('.pv-box textarea'); await page.keyboard.press('Escape'); ok('scripts in files never run', !(await S(() => window.hacked)));
    await T.row('noise.bin').dblclick(); await page.waitForSelector('.pv-hex'); ok('first bytes of unknown files', true); await page.keyboard.press('Escape');
    await load('nested.zip'); await T.row('box').dblclick(); await T.row('inner.zip').dblclick(); await T.idle(); ok('archive in an archive opens in a tab', (await rows()).join() === 'inside.txt', await rows());
    for (const [f, n] of [['cp437.zip', 'Übersicht.txt'], ['gnu.tar', null], ['sfx.exe', 'readme.txt'], ['plainstream.zip', 'secret.txt'], ['book.epub', 'mimetype'], ['blank.zip', null]]) { await load(f); ok(`opens ${f}`, await S(() => archiveStudio.state.active.name) === f && (!n || (await rows()).includes(n)), await rows()); }
    await load('gnu.tar'); ok('GNU long names', (await paths())[0] === `${'d/'.repeat(80)}f.txt`);
    await load('sjis.zip'); await page.selectOption('.inspector select', 'shift_jis'); await wait(100); ok('names in another alphabet', (await rows()).includes('資料データ.txt'), await rows());
    await load('t.tar.gz'); ok('tar.gz with long names, links and modes', (await paths()).some(p => p.endsWith('long/ünï.txt')) && await S(() => { const e = archiveStudio.state.active.entries.find(x => x.path === 'app/run.sh'); return (e.attr >>> 16 & 0o777) === 0o755; }), await paths());
    await load('log.txt.gz'); ok('a single .gz with two members', (await rows()).join() === 'log.txt' && (await text('log.txt')).endsWith('second member'));
    await load('cut.zip'); ok('a cut-off ZIP is recovered', (await paths()).includes('readme.txt') && (await text('readme.txt')).startsWith('The quick'), await paths()); ok('and counts as changed', await S(() => archiveStudio.state.active.dirty));
    const n = await S(() => archiveStudio.state.docs.length); await load('x.rar'); ok('RAR gives a clear message', /RAR/.test(await T.toast())); await load('text.zip'); ok('nonsense gives a clear message', /not an archive/.test(await T.toast())); ok('nothing opened', n === await S(() => archiveStudio.state.docs.length));
  }],

  edit: [async T => {
    const { page, ok, load, rows, paths, S, wait, key } = T;
    await load('basic.zip');
    await T.row('readme.txt').click(); await key('F2'); await page.waitForSelector('.fl-rename'); await page.keyboard.type('hello'); await key('Enter'); await wait(60); ok('rename keeps the extension', (await rows()).includes('hello.txt'), await rows());
    await T.row('docs').click(); await key('F2'); await page.keyboard.type('Papers'); await key('Enter'); await wait(60); ok('renames a folder with its content', (await paths()).includes('Papers/deep/er/data.json'));
    await key('Control+z'); await key('Control+z'); await wait(60); ok('undo twice, clean again', (await rows()).includes('readme.txt') && !(await S(() => archiveStudio.state.active.dirty))); await key('Control+y'); await wait(40); ok('redo', (await rows()).includes('hello.txt'));
    await T.row('hello.txt').dragTo(T.row('empty')); await wait(80); ok('drag into a folder', (await paths()).includes('empty/hello.txt'), await paths());
    await T.row('noise.bin').click(); await T.row('page.html').click({ modifiers: ['Shift'] }); ok('range selection', await S(() => archiveStudio.state.sel.size) === 2);
    await T.row('noise.bin').dragTo(page.locator('.tree-row[data-drop="pics"]')); await wait(80); ok('drag two files into the folder tree', (await paths()).filter(p => /^pics\/(noise.bin|page.html)$/.test(p)).length === 2, await paths());
    await T.row('pics').click(); await key('Control+x'); await T.row('empty').dblclick(); await key('Control+v'); await wait(120); ok('cut and paste a folder', (await paths()).includes('empty/pics/blue.png') && !(await paths()).some(p => p.startsWith('pics/')), await paths());
    await key('Control+c'); await key('Control+v'); await wait(120); ok('copy beside itself gets a number', (await paths()).includes('empty/pics (2)/blue.png'), await paths());
    await T.row('pics (2)').click(); await key('Delete'); await wait(60); ok('delete', !(await paths()).some(p => p.includes('(2)')));
    await S(() => archiveStudio.viewer.open('docs/deep/er')); await key('Control+a'); await key('Delete'); await wait(60); ok('an emptied folder stays', (await paths()).includes('docs/deep/er/'), await paths());
    await S(() => archiveStudio.viewer.open('docs')); await T.row('manual.md').dblclick(); await page.waitForSelector('.pv-text'); await page.locator('.pv-text').press('Control+End'); await page.keyboard.type('three'); await key('Control+s'); await key('Escape'); await wait(80);
    ok('text edit keeps Windows line ends', (await T.text('docs/manual.md')) === '# Manual\r\nline two\r\nthree', await T.text('docs/manual.md'));
    await S(() => { void archiveStudio.actions.newFolder(); }); await wait(200); await page.keyboard.press('Control+a'); await page.keyboard.type('New one'); await key('Enter'); await wait(150); ok('new folder', (await paths()).includes('docs/New one/'), await paths());
    await S(() => { void archiveStudio.actions.newText(); }); await wait(200); await key('Enter'); await page.waitForSelector('.pv-text'); await page.keyboard.type('memo'); await key('Control+s'); await key('Escape'); ok('new text file', (await T.text('docs/Notes.txt')) === 'memo');
    await T.write('edited.zip');
    await S(() => { const a = archiveStudio, from = a.state.active; a.viewer.open(''); a.viewer.reveal(['d:docs']); a.copy(); a.newArchive('Other'); return a.paste(); }); await wait(100); ok('copy into another archive', (await paths()).includes('docs/manual.md'), await paths()); await T.write('pasted.zip');
    const cutTo = async answer => {
      await S(async () => { const a = archiveStudio, f = p => ({ path: p, file: new File([p], p.split('/').pop()) }); a.newArchive('Target'); await a.addItems([f('docs/keep.txt')]); const to = a.state.active; a.newArchive('Source'); await a.addItems([f('docs/keep.txt'), f('docs/sub/x.txt')]); window.from = a.state.active; a.viewer.open(''); a.viewer.selectAll(); a.copy(true); a.activate(to); a.paste(); });
      await page.waitForSelector('.choice'); await page.click(`.choice:nth-child(${answer})`); await T.accept(); await wait(80); return S(() => window.from.entries.map(e => e.path).sort().join());
    };
    ok('cut to another archive: skipped files stay in the source', await cutTo(3) === 'docs/keep.txt' && (await paths()).includes('docs/sub/x.txt')); ok('cut to another archive: replaced files leave the source', await cutTo(1) === '');
    await load('nested.zip'); await S(async () => { const a = archiveStudio, d = a.state.active; await a.openNested(d, d.entries[0]); a.actions.renameTo(a.viewer.rows[0], 'changed.txt'); await a.save(); a.activate(d); }); ok('a nested archive saves into its parent', await S(() => archiveStudio.state.active.dirty)); await T.write('nested.zip');
  }],

  save: [async T => {
    const { page, ok, S, rows, text, key, wait } = T;
    await T.loadHandle('basic.zip');
    await T.row('readme.txt').click(); await key('Delete'); await S(() => archiveStudio.addItems([{ path: 'new.txt', file: new File(['fresh '.repeat(500)], 'new.txt') }])); await T.row('noise.bin').click(); await key('F2'); await page.keyboard.type('sound'); await key('Enter');
    await key('Control+s'); await T.idle(); ok('saves into the same file', !(await S(() => archiveStudio.state.active.dirty)));
    ok('files are readable after the file was replaced', (await text('new.txt')).startsWith('fresh') && (await text('docs/deep/er/data.json')) === '{"a": 1}');
    await key('Control+z'); await key('Control+z'); await key('Control+z'); await wait(80); ok('undo reaches back past the save', (await rows()).includes('readme.txt') && (await text('readme.txt')).startsWith('The quick'), await rows());
    await key('Control+s'); await T.idle(); await key('Control+y'); await key('Control+y'); await wait(50); await key('Control+s'); await T.idle(); ok('and redo after another save', (await text('new.txt')).startsWith('fresh'));
    fs.writeFileSync(`${dir}/out/saved.zip`, Buffer.from(await S(async () => { const f = await (await (await navigator.storage.getDirectory()).getFileHandle('basic.zip')).getFile(), u = new Uint8Array(await f.arrayBuffer()); let r = ''; for (let i = 0; i < u.length; i += 8192) r += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(r); }), 'base64'));
    // The same data in another tab must survive as well
    await S(async () => { const a = archiveStudio, d = a.state.active; a.viewer.open(''); a.viewer.reveal(['d:pics']); a.copy(); const o = a.newArchive('Copy'); await a.paste(); a.activate(d); a.viewer.reveal(['d:pics']); a.actions.deleteSelected(); await a.save(); a.activate(o); }); ok('data shared with another tab survives', (await S(async () => (await archiveStudio.state.active.entries.find(e => e.path === 'pics/blue.png').content.data()).size)) > 100);
    await T.loadHandle('t.tar'); await T.row('app').click(); await key('F2'); await page.keyboard.type('prog'); await key('Enter'); await key('Control+s'); await T.idle(); ok('TAR saves in place', (await text('prog/run.sh')).includes('echo hi')); await T.write('t.tar');
    await T.loadHandle('t.tar.gz'); await T.write('t.tar.gz'); await T.write('fromtar.zip', { format: 'zip' });
    await T.loadHandle('book.epub'); await S(async () => archiveStudio.addItems([{ path: 'a.xhtml', file: new File(['<p/>'], 'a') }])); await key('Control+s'); await T.idle(); await T.write('book.epub');
    await T.loadHandle('lzma.zip'); await T.write('lzma.zip'); ok('an unknown compression is kept', true);
    await T.loadHandle('basic.zip'); for (const l of [0, 1, 9]) await T.write(`level${l}.zip`, { level: l, recompress: true });
  }, { pickers: true }],

  password: [async T => {
    const { page, ok, load, S, wait, text, key } = T;
    for (const [f, p] of [['aes256.zip', 'geheim ü'], ['aes128.zip', 'geheim ü'], ['zipcrypto.zip', 'old pw'], ['stream.zip', 'old pw']]) {
      await load(f); const same = f.replace('.zip', '-kept.zip');
      await T.write(same); // without knowing the password
      await T.row('secret.txt').click(); await page.click('.insp-preview .btn'); await page.waitForSelector('.pw-ask');
      await page.keyboard.type('wrong'); await key('Enter'); await page.waitForFunction(() => /wrong/.test(document.querySelector('.pw-ask .dlg-text')?.textContent || '')); await page.keyboard.type(p); await key('Enter');
      await page.waitForSelector('.pv-snip'); ok(`${f}: wrong, then right password`, (await text('secret.txt')).startsWith('The quick'));
      await S(() => archiveStudio.addItems([{ path: 'added.txt', file: new File(['added'], 'a') }])); await T.write(f.replace('.zip', '-added.zip'));
      await T.write(f.replace('.zip', '-open.zip'), { lock: null });
    }
    await load('basic.zip'); await page.click('.toolbar [data-id=password]'); await page.waitForSelector('.pw-row'); await page.fill('input[name=password]', 'new one'); await page.fill('input[name=repeat]', 'new two'); await T.accept(); ok('two different passwords are refused', await page.isVisible('.error-text'));
    await page.fill('input[name=repeat]', 'new one'); await T.accept(); await wait(150); await T.write('locked-aes.zip'); await key('Control+z'); await T.write('unlocked.zip');
    await page.click('.toolbar [data-id=password]'); await page.fill('input[name=password]', 'new one'); await page.fill('input[name=repeat]', 'new one'); await page.selectOption('.dialog select', 'zc'); await T.accept(); await wait(100); await T.write('locked-zc.zip');
    ok('lock shows in the list', await page.locator('.fl-lock').count() > 0);
    await load('aes256.zip'); await page.click('.toolbar [data-id=password]'); await page.waitForSelector('.pw-ask'); await page.keyboard.type('geheim ü'); await key('Enter'); await page.waitForSelector('input[name=repeat]'); await page.click('.dlg-footer .btn:first-child'); await wait(150); await T.write('removed.zip'); ok('remove the password', !(await S(() => archiveStudio.state.active.entries.some(e => e.lock))));
    await load('aes256.zip'); await S(() => { window.done = null; archiveStudio.actions.testArchive().then(() => { window.done = 1; }); }); await page.waitForSelector('.pw-ask'); await key('Escape'); await page.waitForFunction(() => window.done); await wait(300); ok('cancelled password asks only once', !(await page.$('.pw-ask')));
  }],

  extract: [async T => {
    const { page, ok, S, wait } = T, tree = n => S(async n => { const out = {}, walk = async (d, p) => { for await (const h of d.values()) if (h.kind === 'directory') { out[`${p + h.name}/`] = 0; await walk(h, `${p + h.name}/`); } else out[p + h.name] = (await h.getFile()).size; }; await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(n), ''); return out; }, n);
    await T.load('basic.zip'); await S(() => archiveStudio.actions.extractAll()); await wait(100); let a = await tree('target'); ok('everything into a folder', a['pics/größe – 日本.png'] > 100 && a['empty/'] === 0 && a['noise.bin'] === 300000 && a['docs/deep/er/data.json'] === 8, a);
    await S(() => { archiveStudio.actions.extractAll(); }); await page.waitForSelector('.choice'); await page.click('.choice:nth-child(2)'); await T.accept(); await T.idle(); a = await tree('target'); ok('keep both', a['readme (2).txt'] > 0 && a['docs/manual (2).md'] > 0, a);
    await S(async () => { window.dirName = 'part'; const v = archiveStudio.viewer; v.open('docs/deep'); v.selectAll(); await archiveStudio.actions.extractSelected(); }); a = await tree('part'); ok('a selection is written relative to the open folder', Object.keys(a).sort().join() === 'er/,er/data.json', a);
    await T.load('messy.zip'); await S(async () => { window.dirName = 'messy'; await archiveStudio.actions.extractAll(); }); a = await tree('messy'); ok('unsafe paths stay inside, bad names are adjusted', a['evil.txt'] > 0 && a['_con.txt'] > 0 && a['what_.txt'] > 0 && a['dup (2).txt'] > 0 && a['case (2).txt'] > 0, a);
    await T.load('flipped.zip'); await S(() => { window.dirName = 'flip'; archiveStudio.actions.extractAll(); }); await page.waitForSelector('.fail-list'); ok('a damaged file is reported, the rest is written', /readme/.test(await page.textContent('.fail-list')) && (await tree('flip'))['noise.bin'] === 300000); await T.accept();
    await T.load('basic.zip'); await S(() => { window.dirName = 'split'; archiveStudio.tools.splitTool(archiveStudio.state.active); }); await page.selectOption('.dialog select', 'own'); await page.fill('.dialog input[type=number]', '0.287'); await T.accept(); await T.idle(); a = await tree('split'); ok('split', Object.keys(a).length === 3 && Object.values(a).every(n => n > 0 && n <= 0.287 * 1048576), a);
  }, { pickers: true }],

  check: [async T => {
    const { page, ok, load, S, wait, paths } = T;
    await load('messy.zip'); await page.click('.rail-btn[data-tab=check]'); await wait(80);
    const ids = await page.$$eval('[data-check]', n => n.map(x => x.dataset.check)); ok('finds every kind of problem', ['unsafe', 'twice', 'case', 'windows', 'long', 'junk', 'programs', 'copies'].every(x => ids.includes(x)), ids);
    for (const f of ['unsafe', 'twice', 'windows', 'junk']) { await page.click(`[data-fix=${f}]`); await wait(100); }
    const p = await paths(); ok('and repairs them', p.includes('evil.txt') && p.includes('dup (2).txt') && p.includes('_con.txt') && !p.some(x => /DS_Store|MACOSX|\.\./.test(x)), p); await T.write('tidy.zip');
    await load('basic.zip'); await page.click('.check-test .btn'); await page.waitForSelector('.test-result.ok'); ok('test: intact', true);
    await load('flipped.zip'); await page.click('.check-test .btn'); await page.waitForSelector('.test-result.bad'); ok('test: damaged file is named', /readme/.test(await page.textContent('.check-row.error')));
    await S(() => archiveStudio.cleanJunk());
  }],

  add: [async T => {
    const { page, ok, S, wait, paths, text } = T;
    await S(() => archiveStudio.dropFiles([], [], [{ path: 'Trip', dir: true }, { path: 'Trip/a.txt', file: new File(['one'], 'a.txt') }, { path: 'Trip/.DS_Store', file: new File(['x'], '.DS_Store') }, { path: 'Trip/none', dir: true }])); await wait(100);
    ok('a dropped folder becomes an archive', (await paths()).join() === 'Trip/,Trip/a.txt,Trip/none/' && await S(() => archiveStudio.state.active.name) === 'Trip.zip', await paths());
    const again = v => S(v => { archiveStudio.addItems([{ path: 'Trip/a.txt', file: new File([v], 'a.txt') }], { folder: '' }); }, v), pick = async n => { await page.waitForSelector('.choice'); await page.click(`.choice:nth-child(${n})`); await T.accept(); };
    await again('two'); await pick(1); ok('replace', (await text('Trip/a.txt')) === 'two' && (await paths()).length === 3); await again('three'); await pick(2); ok('keep both', (await text('Trip/a (2).txt')) === 'three', await paths()); await again('four'); await pick(3); ok('skip', (await paths()).length === 4);
    const chooser = page.waitForEvent('filechooser'); await page.click('.toolbar [data-id=add]'); await (await chooser).setFiles([`${dir}/in/basic.zip`, `${dir}/in/x.rar`]); await wait(150); ok('add with the button', (await paths()).includes('basic.zip'), await paths());
    await T.write('added.zip');
    const dl = page.waitForEvent('download'); await page.keyboard.press('Control+s'); const d = await dl; await d.saveAs(`${dir}/out/download.zip`); ok('save as a download', d.suggestedFilename() === 'Trip.zip' && !(await S(() => archiveStudio.state.active.dirty)), d.suggestedFilename());
    await wait(100); ok('still readable', (await text('Trip/a.txt')) === 'two');
    await page.click('#efExport'); await page.locator('.menu-item', { hasText: 'ZIP with options' }).click(); await page.waitForSelector('.dialog'); await page.fill('input[name=password]', 'export me'); await page.fill('input[name=repeat]', 'export me'); const d2 = page.waitForEvent('download'); await T.accept(); await (await d2).saveAs(`${dir}/out/exported.zip`); ok('export with a password', !(await S(() => archiveStudio.state.active.entries.some(e => e.lock))));
    await page.click('#efExport'); const d3 = page.waitForEvent('download'); await page.locator('.menu-item', { hasText: 'TAR.GZ' }).click(); await (await d3).saveAs(`${dir}/out/exported.tar.gz`);
    const d4 = page.waitForEvent('download'); await page.keyboard.press('Control+Alt+p'); const pdf = await d4; await pdf.saveAs(`${dir}/out/list.pdf`); ok('list as PDF', pdf.suggestedFilename() === 'Trip.pdf', pdf.suggestedFilename());
    await S(() => { archiveStudio.closeDoc(archiveStudio.state.active); }); await wait(200); ok('back to the start screen with a recent entry', await page.locator('.recent').count() === 1); await page.click('.recent'); await wait(250); ok('open recent', (await paths()).includes('Trip/a.txt'));
  }],

  big: [async T => {
    const { ok, S, load, page, wait } = T;
    let t0 = Date.now(); await load('many.zip'); const open = Date.now() - t0; ok(`70,000 files open in ${open} ms`, open < 8000 && await S(() => archiveStudio.state.active.root.count) === 70000);
    t0 = Date.now(); await page.fill('.fl-search input', 'f6999'); await wait(20); ok(`search in ${Date.now() - t0} ms`, await S(() => archiveStudio.viewer.rows.length) === 11 && Date.now() - t0 < 2500, await S(() => archiveStudio.viewer.rows.length));
    ok('few rows in the page', await page.locator('.fl-row').count() < 80);
    t0 = Date.now(); await T.write('many.zip'); ok(`written in ${Date.now() - t0} ms`, true);
    const r = await S(async () => {
      // 160 MB that barely compress, in and out again
      const part = crypto.getRandomValues(new Uint8Array(65536)), blob = new Blob(Array(2560).fill(part)), a = archiveStudio, d = a.newArchive('Large');
      await a.addItems([{ path: 'large.dat', file: new File([blob], 'large.dat') }]); const t = performance.now();
      const p = await a.ops.pack(d.entries), back = await a.ops.openArchive(new File([p.blob], 'x.zip')), out = await back.entries[0].content.data();
      return { ms: Math.round(performance.now() - t), size: out.size, packed: p.blob.size };
    }); ok(`160 MB packed and unpacked in ${r.ms} ms`, r.size === 160 * 1048576, r);
    // 4.5 GB made of one repeated Blob: sizes and positions beyond 4 GB, without 4.5 GB of memory
    const z = await S(async () => { const { buildZip, readZip, dataStart } = await import(new URL('js/zip.js', document.baseURI)), mb = new Blob([new Uint8Array(1 << 20)]), blob = new Blob(Array(4608).fill(mb)), f = (path, blob) => ({ path, mtime: Date.now(), attr: 0, data: { blob, method: 0, size: blob.size, crc: 0, enc: null } }), zip = buildZip([f('huge', blob), f('after', new Blob(['tail']))]), r = await readZip(zip.blob), e = r.entries, s = await dataStart(zip.blob, e[1].header); return [r.recovered, e[0].size, e[0].csize, await zip.blob.slice(s, s + 4).text()]; });
    ok('ZIP64 beyond 4 GB', !z[0] && z[1] === 4608 * 1048576 && z[2] === z[1] && z[3] === 'tail', z);
  }],

  // RAR, 7z and the other formats 7-Zip reads. The archives in tests/files hold the same six files.
  seven: [async T => {
    const { page, ok, S, rows, paths, text, wait, key } = T, FILES = new URL('./files/', import.meta.url), names = n => `a [1] *x.txt,docs/größe – 日本.txt,docs/leer.txt,docs/tief/noise.bin,${n}readme.txt`;
    const open = async (...list) => { const all = list.map(n => [n, fs.readFileSync(new URL(n, FILES)).toString('base64')]); return S(all => { window.opened = archiveStudio.openFiles(all.map(([n, b]) => new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n))); }, all); };
    const ready = async () => { await S(() => window.opened); await wait(60); }, unlock = async pw => { await page.waitForSelector('.pw-ask input'); await page.keyboard.type(pw); await key('Enter'); };
    const files = async () => (await paths()).filter(p => !p.endsWith('/')).sort().join(), sound = () => S(async () => { const r = await archiveStudio.ops.testAll(archiveStudio.state.active); return !r.bad.length && r.ok > 0; });
    const good = async () => (await text('readme.txt')).startsWith('The quick') && (await text('readme.txt')).length === 9000 && (await text('docs/größe – 日本.txt')).startsWith('Hallo Welt') && (await S(async () => (await archiveStudio.state.active.entries.find(e => /noise/.test(e.path)).content.data()).size)) === 3000;
    await open('rar5.rar'); await ready(); ok('RAR 5, solid, with links and names from everywhere', await files() === names('link,') && await good() && await sound(), await files());
    ok('comment of the RAR', await S(() => archiveStudio.state.active.comment) === 'Ein Kommentar\nzweite Zeile'); ok('nothing to save after opening', !(await S(() => archiveStudio.state.active.dirty)));
    await T.row('readme.txt').click(); await page.waitForSelector('.pv-snip'); ok('preview from a RAR', true); await S(() => archiveStudio.viewer.select([])); await wait(80); ok('says how changes are saved', /RAR.*rar5\.zip/.test(await page.textContent('.inspector')), await page.textContent('.inspector'));
    const dl = page.waitForEvent('download'); await key('Control+s'); const d = await dl; await d.saveAs(`${dir}/out/from-rar.zip`); await T.idle(); ok('a RAR is saved as a ZIP', d.suggestedFilename() === 'rar5.zip' && await good(), d.suggestedFilename());
    await open('rar4.rar'); await ready(); ok('RAR 4', (await paths()).includes('sub/dir1/file1.txt') && await sound(), await paths());
    await open('names.rar'); await unlock('wrong'); await wait(300); await unlock('geheim'); await ready(); ok('RAR with hidden names, wrong then right password', await files() === names('link,') && await good(), await files()); await T.write('from-locked-rar.zip');
    await open('pw.rar'); await ready(); await T.row('readme.txt').click(); await page.click('.insp-preview .btn'); await unlock('geheim'); await page.waitForSelector('.pv-snip'); ok('RAR with a password', await good());
    await open('vol.part02.rar', 'vol.part01.rar'); await ready(); ok('parts of a RAR come together', await files() === names('link,') && await sound() && await S(() => archiveStudio.ops.archiveName(archiveStudio.state.active.name, 'zip')) === 'vol.zip');
    await open('vol.7z.001', 'vol.7z.002'); await ready(); ok('parts of a 7z come together', await good());
    for (const n of ['vol.part01.rar', 'vol.part02.rar', 'vol.7z.001', 'vol.7z.002']) { const k = await S(() => archiveStudio.state.docs.length); await open(n); await ready(); ok(`${n} alone: asks for the other parts`, /parts/.test(await T.toast()) && k === await S(() => archiveStudio.state.docs.length), await T.toast()); }
    for (const [f, pw] of [['deflate64.zip'], ['lzma-aes.zip', 'geheim']]) { await open(f); await ready(); await T.row('readme.txt').click(); if (pw) { await page.click('.insp-preview .btn'); await unlock(pw); } await page.waitForSelector('.pv-snip'); ok(`${f}: an unusual compression`, await good()); }
    await T.load('sample.tar.xz'); ok('TAR.XZ', await S(() => archiveStudio.state.active.format) === 'tgz' && (await text('app/run.sh')).includes('echo hi')); await T.load('log.txt.bz2'); ok('a single .bz2', (await rows()).join() === 'log.txt' && (await text('log.txt')).startsWith('The quick')); await T.load('old.cpio'); ok('CPIO', (await text('hello.txt')) === 'hi cpio');
    await open('names.7z'); await unlock('geheim'); await ready(); ok('7z with hidden names', await good()); await S(() => archiveStudio.addItems([{ path: 'added.txt', file: new File(['added'], 'added.txt') }]));
    const dl2 = page.waitForEvent('download'); await key('Control+s'); await (await dl2).saveAs(`${dir}/out/changed.7z`); await T.idle(); ok('a changed 7z is saved as 7z and stays readable', await S(() => archiveStudio.state.active.format === '7z' && !archiveStudio.state.active.dirty) && await good() && (await text('added.txt')) === 'added');
    await open('plain.7z'); await ready(); await T.write('plain.7z', { format: '7z' }); await T.write('from-7z.tar', { format: 'tar' }); ok('7z with a link', await S(async () => { const a = archiveStudio, o = await a.ops.pack(a.state.active.entries, { format: '7z' }), d = await a.ops.openArchive(new File([o.blob], 'x.7z')), l = d.entries.find(e => e.path === 'link'); return l.attr >>> 28 === 10 && await (await l.content.data()).text() === 'readme.txt'; }));
    await T.load('basic.zip'); await page.click('#efExport'); await page.locator('.menu-item', { hasText: '7z with options' }).click(); await page.waitForSelector('.dialog'); await page.fill('input[name=password]', 'export me'); await page.fill('input[name=repeat]', 'export me'); await page.locator('.dialog .check', { hasText: 'Hide the file names' }).click(); const dl3 = page.waitForEvent('download'); await T.accept(); const e = await dl3; await e.saveAs(`${dir}/out/exported.7z`); ok('export as 7z', e.suggestedFilename() === 'basic.7z');
    await S(() => { archiveStudio.newArchive('Outer'); }); await S(b => archiveStudio.addItems([{ path: 'in/box.rar', file: new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'box.rar') }]), fs.readFileSync(new URL('rar5.rar', FILES)).toString('base64'));
    await S(async () => { const a = archiveStudio, d = a.state.active; await a.openNested(d, d.entries.find(e => /box/.test(e.path))); a.actions.renameTo(a.viewer.rows.find(r => r.name === 'readme.txt'), 'changed.txt'); await a.save(); a.activate(d); }); ok('a RAR inside an archive goes back as a ZIP', (await paths()).includes('in/box.zip') && !(await paths()).includes('in/box.rar'), await paths());
  }],

  phone: [async T => {
    const { page, ok, load, rows, S, wait } = T;
    await page.screenshot({ path: `${dir}/phone-start.png` });
    await load('basic.zip'); await wait(100); await page.screenshot({ path: `${dir}/phone-list.png` });
    ok('nothing sticks out', await S(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.fl-row')].every(r => r.getBoundingClientRect().right <= innerWidth + 1)));
    await T.row('docs').tap(); await wait(80); ok('a tap opens a folder', (await rows()).join() === 'deep,manual.md'); await T.row('manual.md').tap(); await page.waitForSelector('.pv-text'); await page.screenshot({ path: `${dir}/phone-view.png` }); await page.locator('.pv-head .icon-btn').last().tap(); await wait(50);
    await T.row('manual.md').locator('.fl-tick').tap(); await wait(50); ok('the circle selects', await S(() => archiveStudio.state.sel.size) === 1); await page.tap('.toolbar [data-id=inspector]'); await wait(400); await page.screenshot({ path: `${dir}/phone-insp.png` }); await page.locator('#mBackdrop').tap({ position: { x: 100, y: 20 } });
    await wait(300); await T.row('manual.md').locator('.fl-more').tap(); await page.waitForSelector('.menu'); await page.locator('.menu-item', { hasText: 'Delete' }).tap(); await wait(60); ok('delete from the menu', (await rows()).join() === 'deep', await rows());
  }, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
};
const only = process.env.SECTIONS?.split(',');
for (const [n, [fn, o]] of Object.entries(sections)) if (!only || only.includes(n)) await section(n, fn, o);
await browser.close();
console.log(`\n${passed} passed, ${failed.length} failed`); failed.forEach(f => console.log(`  ✗ ${f}`));
process.exit(failed.length ? 1 : 0);
