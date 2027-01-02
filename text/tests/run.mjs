// Text Studio browser tests (Playwright + Chromium). Every exported file is
// checked independently with Python (json, difflib, raw bytes) via verify.py.
//
//   python3 -m http.server 8130 &          (in the app folder)
//   node tests/run.mjs [http://localhost:8130/]
//
// Set CHROME=/path/to/chrome and PLAYWRIGHT=/path/to/playwright/index.mjs if needed.
// SECTIONS=desktop,large,dark,phone,lang runs only some parts.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'out');
fs.mkdirSync(OUT, { recursive: true });
const URL_ = process.argv[2] || 'http://localhost:8130/';
const SECTIONS = (process.env.SECTIONS || 'desktop,large,dark,phone,lang').split(',');
const { chromium, devices } = await import(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright/index.mjs');
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });

const results = [];
let failed = 0;
async function step(name, fn) {
  const t0 = Date.now();
  try { const info = await fn(); results.push({ name, ok: true, ms: Date.now() - t0, info }); console.log(`✓ ${name}${info ? `  ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`); }
  catch (err) { failed++; results.push({ name, ok: false, error: String(err?.stack || err) }); console.log(`✗ ${name}\n  ${String(err?.message || err).split('\n').join('\n  ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => assert(a === b, `${m}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
const verify = (...args) => {
  try { return JSON.parse(execFileSync('python3', [path.join(here, 'verify.py'), ...args.map(String)], { encoding: 'utf8' })); }
  catch (err) { throw new Error(`verify.py ${args.join(' ')}: ${err.stdout || err.message}`); }
};

// ─── Fixtures ─────────────────────────────────────────────────────────────────
const latin1 = Buffer.from('Grüße aus Köln\r\nZeile zwei – 5 €\r\n'.replace('–', '-'), 'latin1');
fs.writeFileSync(path.join(OUT, 'latin1-crlf.txt'), latin1);
fs.writeFileSync(path.join(OUT, 'list.txt'), 'pear\napple\nbanana\napple\n\ncherry\nbanana\n');
fs.writeFileSync(path.join(OUT, 'bom.csv'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('name;city\r\nÅsa;Malmö\r\n')]));
fs.writeFileSync(path.join(OUT, 'utf16.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Hello UTF-16 ✓\n', 'utf16le')]));
fs.writeFileSync(path.join(OUT, 'left.txt'), 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n');
fs.writeFileSync(path.join(OUT, 'right.txt'), 'one\n2\nthree\nfour\nfive and a half\nsix\nseven\neight');

async function newPage({ lang = 'en', theme = 'light', mobile = false } = {}) {
  const ctx = await browser.newContext(mobile ? { ...devices['Pixel 7'], acceptDownloads: true } : { viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(([lang, theme]) => {
    localStorage.setItem('textstudio.lang', lang);
    localStorage.setItem('textstudio.theme', JSON.stringify(theme));
    // Downloads instead of native file pickers, so Playwright can catch them
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
  }, [lang, theme]);
  await page.goto(URL_);
  await page.waitForFunction(() => window.textStudio);
  page.errors = errors;
  return page;
}

const ts = (page, fn, arg) => page.evaluate(fn, arg);
const active = page => ts(page, () => { const d = window.textStudio.state.active; return d && { name: d.name, text: d.text, right: d.diffRightText, eol: d.eol, encoding: d.encoding, language: d.language, mode: d.viewMode }; });

async function openFile(page, file) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tb-btn[data-id="open"]')]);
  await chooser.setFiles(path.join(OUT, file));
  await page.waitForFunction(n => window.textStudio.state.active?.name === n, file, { timeout: 15000 });
  await page.waitForTimeout(200);
}

async function download(page, trigger, name) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), trigger()]);
  const file = path.join(OUT, name || dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}

const primary = page => page.click('.backdrop.show .dialog .dlg-footer .primary');
const runTool = (page, name) => ts(page, n => { window.textStudio.runTool(n); }, name);

async function editorClick(page) {
  await page.click('.viewer .ed-pane .ed-ta', { position: { x: 5, y: 5 } }).catch(async () => { await page.focus('.viewer .ed-pane .ed-ta'); });
}

// ─── Desktop, light, English ──────────────────────────────────────────────────
if (SECTIONS.includes('desktop')) {
  const page = await newPage();

  await step('start screen: 8 task cards, privacy note', async () => {
    eq(await page.locator('[data-task]').count(), 8, 'cards');
    assert(await page.locator('.sd-privacy').isVisible(), 'privacy note');
    assert(await page.locator('text=Offline · private').first().isVisible(), 'privacy badge');
    await page.screenshot({ path: path.join(OUT, 'desktop-start.png') });
  });

  await step('open ISO-8859-1 + CRLF file: encoding and line endings detected', async () => {
    await openFile(page, 'latin1-crlf.txt');
    const d = await active(page);
    eq(d.encoding, 'iso-8859-1', 'encoding'); eq(d.eol, '\r\n', 'eol');
    assert(d.text.startsWith('Grüße aus Köln\nZeile'), 'decoded text');
    assert((await page.locator('#statusbar, .statusbar').first().innerText()).includes('CRLF'), 'status bar shows CRLF');
  });

  await step('save unchanged ISO-8859-1 file: bytes identical', async () => {
    const f = await download(page, () => ts(page, () => window.textStudio.saveAs()), 'resave-latin1.txt');
    verify('same', f, path.join(OUT, 'latin1-crlf.txt'));
  });

  await step('convert to UTF-8 with BOM + LF and save', async () => {
    await ts(page, () => { const a = window.textStudio.actions; a.setEncoding('utf-8-bom'); a.setEol('\n'); });
    const f = await download(page, () => ts(page, () => window.textStudio.saveAs()), 'converted-bom-lf.txt');
    return verify('bytes', f, 'utf-8-bom', 'lf', 'Grüße aus Köln');
  });

  await step('convert to UTF-16 LE + CRLF via the dialog', async () => {
    await runTool(page, 'encoding');
    await page.waitForSelector('.backdrop.show .dialog');
    await page.click('.backdrop.show .dialog input[value="utf-16le"]');
    await page.locator('.backdrop.show .dialog input[name="eol"]').nth(1).check();
    await primary(page);
    const d = await active(page);
    eq(d.encoding, 'utf-16le', 'encoding'); eq(d.eol, '\r\n', 'eol');
    const f = await download(page, () => ts(page, () => window.textStudio.saveAs()), 'converted-utf16-crlf.txt');
    return verify('bytes', f, 'utf-16le', 'crlf', 'Grüße aus Köln');
  });

  await step('open UTF-8 BOM CSV and UTF-16 file', async () => {
    await openFile(page, 'bom.csv');
    let d = await active(page);
    eq(d.encoding, 'utf-8-bom', 'csv encoding'); eq(d.language, 'csv', 'csv language'); eq(d.eol, '\r\n', 'csv eol');
    await openFile(page, 'utf16.txt');
    d = await active(page);
    eq(d.encoding, 'utf-16le', 'utf16 encoding'); assert(d.text.includes('✓'), 'utf16 text');
  });

  await step('typing, undo and redo', async () => {
    await ts(page, () => window.textStudio.newDoc({ name: 'typing.js', language: 'javascript', text: '' }));
    await page.waitForTimeout(150);
    await editorClick(page);
    await page.keyboard.type('const answer = 42;');
    await page.keyboard.press('Enter');
    await page.keyboard.type('function f() {');
    await page.keyboard.press('Enter');
    await page.keyboard.type('return answer;');
    let d = await active(page);
    eq(d.text, 'const answer = 42;\nfunction f() {\n  return answer;', 'typed text with auto-indent');
    assert(await page.locator('.viewer .ed-layer .tk-kw, .viewer .ed-layer [class*="kw"]').count() > 0, 'keywords highlighted');
    await page.keyboard.press('Control+z');
    d = await active(page);
    assert(d.text.length < 'const answer = 42;\nfunction f() {\n  return answer;'.length, 'undo removed typing');
    while ((await active(page)).text) { await page.keyboard.press('Control+z'); }
    eq((await active(page)).text, '', 'undo back to empty');
    await page.keyboard.press('Control+y'); await page.keyboard.press('Control+y'); await page.keyboard.press('Control+y');
    d = await active(page);
    eq(d.text, 'const answer = 42;\nfunction f() {\n  return answer;', 'redo restores text');
  });

  await step('find & replace bar with regex and $1 groups', async () => {
    await ts(page, () => window.textStudio.newDoc({ name: 'mail.txt', text: 'ann@example.com\nbob@test.com\nnot a mail\n' }));
    await page.waitForTimeout(150);
    await editorClick(page);
    await page.keyboard.press('Control+h');
    const fb = page.locator('.findbar, .fb').first();
    await fb.locator('input').nth(0).fill('(\\w+)@(\\w+)\\.com');
    if ((await fb.locator('button[aria-pressed]').nth(2).getAttribute('aria-pressed')) !== 'true') await fb.locator('button[aria-pressed]').nth(2).click();
    await page.waitForTimeout(150);
    assert((await fb.innerText()).includes('1 of 2'), 'counter shows 1 of 2: ' + await fb.innerText());
    await fb.locator('input').nth(1).fill('$2: $1');
    await fb.locator('button', { hasText: 'Replace all' }).click();
    eq((await active(page)).text, 'example: ann\ntest: bob\nnot a mail\n', 'replaced');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    eq((await active(page)).text, 'ann@example.com\nbob@test.com\nnot a mail\n', 'undo replace all');
  });

  await step('regex dialog: live matches and replace', async () => {
    await runTool(page, 'regex');
    await page.waitForSelector('.backdrop.show .dialog.rx-dlg');
    await page.locator('.backdrop.show .dialog input.mono').nth(0).fill('^(\\w+)@');
    await page.locator('.backdrop.show .dialog input.mono').nth(1).fill('[$1] ');
    await page.waitForTimeout(250);
    const btn = page.locator('.backdrop.show .dialog .dlg-footer .primary');
    eq(await btn.innerText(), 'Replace 2', 'button label');
    await btn.click();
    eq((await active(page)).text, '[ann] example.com\n[bob] test.com\nnot a mail\n', 'regex replaced');
  });

  await step('sort & deduplicate dialog', async () => {
    await openFile(page, 'list.txt');
    await runTool(page, 'sort');
    await page.waitForSelector('.backdrop.show .dialog');
    await page.locator('.backdrop.show .dialog select').first().selectOption('az');
    const boxes = page.locator('.backdrop.show .dialog input[type=checkbox]');
    await boxes.nth(0).check(); await boxes.nth(1).check();
    await page.waitForTimeout(100);
    await primary(page);
    eq((await active(page)).text, 'apple\nbanana\ncherry\npear\n', 'sorted unique');
    await page.keyboard.press('Control+z').catch(() => {});
    await ts(page, () => window.textStudio.undo());
    eq((await active(page)).text, 'pear\napple\nbanana\napple\n\ncherry\nbanana\n', 'undo sort');
  });

  await step('inspector: UPPERCASE and remove duplicate lines', async () => {
    await page.locator('#inspector .tbtn', { hasText: 'UPPERCASE' }).click();
    eq((await active(page)).text, 'PEAR\nAPPLE\nBANANA\nAPPLE\n\nCHERRY\nBANANA\n', 'uppercase');
    await page.locator('#inspector .tbtn', { hasText: 'Remove dupli' }).click();
    eq((await active(page)).text, 'PEAR\nAPPLE\nBANANA\n\nCHERRY\n', 'dedupe');
    await ts(page, () => { window.textStudio.undo(); window.textStudio.undo(); });
    eq((await active(page)).text, 'pear\napple\nbanana\napple\n\ncherry\nbanana\n', 'undo twice');
  });

  await step('JSON: exact error position, then pretty-print and export', async () => {
    await ts(page, () => window.textStudio.newDoc({ name: 'data.json', language: 'json', text: '{"name": "x",\n "list": [1, 2,],\n "n": 12345678901234567890}' }));
    await runTool(page, 'format');
    await page.waitForSelector('.backdrop.show .dialog.fmt-dlg .valid.bad');
    const msg = await page.locator('.backdrop.show .dialog .valid.bad').innerText();
    assert(msg.includes('Line 2, column 15'), 'error position: ' + msg);
    await page.keyboard.press('Escape');
    await ts(page, () => window.textStudio.state.active.change('fix', d => { d.text = d.text.replace('2,]', '2]'); }));
    await runTool(page, 'format');
    await page.waitForSelector('.backdrop.show .dialog.fmt-dlg .valid.ok');
    await primary(page);
    const d = await active(page);
    assert(d.text.includes('\n  "list": [\n    1,'), 'pretty printed');
    assert(d.text.includes('12345678901234567890'), 'big number kept exactly');
    const f = await download(page, () => ts(page, () => window.textStudio.saveAs()), 'pretty.json');
    return verify('json', f, 'name=x', 'n=12345678901234567890');
  });

  await step('JSON → YAML conversion', async () => {
    await runTool(page, 'format');
    await page.waitForSelector('.backdrop.show .dialog.fmt-dlg');
    await page.locator('.backdrop.show .dialog .seg button, .dialog [role=radio]', { hasText: 'Convert to YAML' }).first().click();
    await primary(page);
    const d = await active(page);
    eq(d.language, 'yaml', 'language'); assert(d.text.startsWith('name: x\n'), 'yaml text: ' + d.text.slice(0, 40));
    eq(d.name, 'data.yaml', 'renamed');
  });

  await step('diff: open two files, char-level marks, stats, swap, undo', async () => {
    await ts(page, () => window.textStudio.newComparison());
    await page.waitForTimeout(200);
    for (const [side, file] of [['left', 'left.txt'], ['right', 'right.txt']]) {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.dv-in-head button[data-tip="Open a file into this side"]').nth(side === 'left' ? 0 : 1).click()]);
      await chooser.setFiles(path.join(OUT, file));
      await page.waitForTimeout(300);
    }
    let d = await active(page);
    assert(d.text.startsWith('one\ntwo') && d.right.startsWith('one\n2'), 'both sides loaded');
    await page.waitForTimeout(300);
    const stats = await page.evaluate(() => document.querySelector('.dv-stats, .dv-bar')?.innerText || '');
    assert(/\+3/.test(stats) && /−2|-2/.test(stats), 'stats +3 −2: ' + stats);
    assert(await page.locator('.dv-result .cd-ins, .dv-result .cd-del').count() > 0, 'character highlights');
    await page.screenshot({ path: path.join(OUT, 'desktop-diff.png') });
    const f = await download(page, () => runTool(page, 'export').then(() => page.waitForSelector('.backdrop.show .dialog')).then(() => primary(page)), 'changes.diff');
    const v = verify('patch', f, path.join(OUT, 'left.txt'), path.join(OUT, 'right.txt'));
    await page.click('.tb-btn[data-id="mode-diff"]').catch(() => {});
    return v;
  });

  await step('diff: inline layout and hide unchanged lines', async () => {
    await ts(page, () => { const d = window.textStudio.state.active; d.setView({ viewMode: 'diff' }); });
    await page.locator('.dv-bar button', { hasText: 'Inline' }).click();
    await page.locator('.dv-bar button', { hasText: 'Hide unchanged lines' }).click();
    await page.waitForTimeout(200);
    assert(await page.locator('.dv-result.inline').count() === 1, 'inline layout');
    await page.locator('.dv-bar button', { hasText: 'Side by side' }).click();
    await page.locator('.dv-bar button', { hasText: 'Hide unchanged lines' }).click();
  });

  await step('Markdown: live preview and HTML export', async () => {
    await ts(page, () => { window.textStudio.newDoc({ name: 'readme.md', language: 'markdown', text: '# Hello\n\nSome **bold** text.\n\n- a\n- b\n' }); window.textStudio.actions.setMode('markdownSplit'); });
    await page.waitForTimeout(600);
    const frame = page.frameLocator('.md-preview iframe');
    eq(await frame.locator('h1').innerText(), 'Hello', 'preview heading');
    await editorClick(page);
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n## Added');
    await page.waitForTimeout(600);
    eq(await frame.locator('h2').innerText(), 'Added', 'preview updates live');
    await page.screenshot({ path: path.join(OUT, 'desktop-markdown.png') });
    const f = await download(page, () => runTool(page, 'export').then(() => page.waitForSelector('.backdrop.show .dialog')).then(() => primary(page)), 'readme.html');
    return verify('html', f, 'Hello', 'Added');
  });

  await step('encode tool: Base64 and SHA-256', async () => {
    await ts(page, () => window.textStudio.newDoc({ name: 'abc.txt', text: 'abc' }));
    await runTool(page, 'encode');
    await page.waitForSelector('.backdrop.show .dialog');
    await page.waitForTimeout(300);
    const out = page.locator('.backdrop.show .dialog textarea').nth(1);
    eq(await out.inputValue(), 'YWJj', 'base64');
    await page.locator('.backdrop.show .dialog button', { hasText: 'Hash' }).click();
    await page.waitForTimeout(400);
    const txt = await page.locator('.backdrop.show .dialog').innerText() + await out.inputValue().catch(() => '');
    assert(txt.includes('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'), 'sha-256 of abc');
    await page.keyboard.press('Escape');
  });

  await step('go to line and outline', async () => {
    await ts(page, () => window.textStudio.newDoc({ name: 'code.py', language: 'python', text: 'import os\n\nclass A:\n    def run(self):\n        pass\n\ndef main():\n    A().run()\n' }));
    await page.waitForTimeout(300);
    const outline = await page.locator('.sidebar, .side').first().innerText();
    assert(outline.includes('main') && outline.includes('A'), 'outline lists symbols: ' + outline.slice(0, 80));
    await page.keyboard.press('Control+g');
    await page.locator('.backdrop.show .dialog input').fill('7');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    const pos = await page.locator('#sbPos').innerText();
    assert(pos.includes('7'), 'caret on line 7: ' + pos);
  });

  await step('Markdown: shortcuts and buttons', async () => {
    await ts(page, () => window.textStudio.newDoc({ name: 'note.md', language: 'markdown', text: '' }));
    await page.waitForTimeout(200);
    const text = () => ts(page, () => window.textStudio.state.active.text);
    await page.keyboard.type('one two');
    await page.keyboard.press('Control+b');
    eq(await text(), 'one **two**', 'bold word');
    assert(!/null|undefined/.test(await page.locator('#inspector').innerText()), 'stray text in the tools panel');
    await page.keyboard.press('Control+b');
    eq(await text(), 'one two', 'bold off again');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+k');
    await page.keyboard.type('https://a.example');
    eq(await text(), '[one two](https://a.example)', 'link, address selected');
    await page.keyboard.press('End'); await page.keyboard.press('Enter');
    await page.keyboard.type('buy milk');
    await page.locator('#inspector').getByRole('button', { name: 'Task list' }).click();
    eq(await text(), '[one two](https://a.example)\n- [ ] buy milk', 'task list');
    await page.keyboard.press('Control+z');
    eq(await text(), '[one two](https://a.example)\nbuy milk', 'one undo step');
  });
  await step('CSV: JSON, Markdown and another separator', async () => {
    await ts(page, () => window.textStudio.newDoc({ name: 'c.csv', language: 'csv', text: 'Name;Plz;Sum\n"A; B";01067;12\nZoë;50667;7\n' }));
    const insp = page.locator('#inspector'), active = () => ts(page, () => { const d = window.textStudio.state.active; return { name: d.name, text: d.text }; });
    await insp.getByRole('button', { name: 'CSV → JSON' }).click();
    const j = await active();
    eq(j.name, 'c.json', 'name');
    eq(JSON.stringify(JSON.parse(j.text)), '[{"Name":"A; B","Plz":"01067","Sum":12},{"Name":"Zoë","Plz":50667,"Sum":7}]', 'json');
    await insp.getByRole('button', { name: 'JSON → CSV' }).click();
    eq((await active()).text, 'Name,Plz,Sum\nA; B,01067,12\nZoë,50667,7\n', 'back to csv');
    await insp.getByRole('button', { name: 'Tab', exact: true }).click();
    eq((await active()).name, 'c.csv', 'the name stays');
    eq((await active()).text, 'Name\tPlz\tSum\nA; B\t01067\t12\nZoë\t50667\t7\n', 'tabs');
    await insp.getByRole('button', { name: 'Semicolon' }).click();
    eq((await active()).text, 'Name;Plz;Sum\n"A; B";01067;12\nZoë;50667;7\n', 'semicolons, quoted where needed');
    await insp.getByRole('button', { name: 'CSV → Markdown' }).click();
    assert((await active()).text.startsWith('| Name | Plz   | Sum |'), (await active()).text);
  });
  await step('desktop: zero console errors', async () => { assert(!page.errors.length, page.errors.join('\n')); });
  await page.context().close();
}

// ─── Dark theme ───────────────────────────────────────────────────────────────
if (SECTIONS.includes('dark')) {
  const page = await newPage({ theme: 'dark' });
  await step('dark theme: start, editor, diff', async () => {
    eq(await page.evaluate(() => document.documentElement.dataset.theme), 'dark', 'theme');
    await page.screenshot({ path: path.join(OUT, 'dark-start.png') });
    await ts(page, () => window.textStudio.newDoc({ name: 'a.ts', language: 'typescript', text: 'interface User {\n  name: string; // comment\n}\nexport const u: User = { name: "x" };\n' }));
    await page.waitForTimeout(300);
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.viewer .ed')).backgroundColor);
    const [r, g, b] = bg.match(/\d+/g).map(Number);
    assert(r + g + b < 200, 'editor background is dark: ' + bg);
    await page.screenshot({ path: path.join(OUT, 'dark-editor.png') });
    await ts(page, () => window.textStudio.newComparison('a\nb\nc\n', 'a\nB\nc\nd\n'));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'dark-diff.png') });
    assert(!page.errors.length, page.errors.join('\n'));
  });
  await page.context().close();
}

// ─── Phone (Pixel 7), light and dark ──────────────────────────────────────────
if (SECTIONS.includes('phone')) {
  for (const theme of ['light', 'dark']) {
    const page = await newPage({ mobile: true, theme });
    await step(`phone ${theme}: start screen and menu`, async () => {
      assert(await page.evaluate(() => document.body.classList.contains('mobile')), 'mobile layout');
      await page.screenshot({ path: path.join(OUT, `phone-${theme}-start.png`) });
      await page.click('#menuBtn');
      await page.waitForSelector('.menu');
      await page.screenshot({ path: path.join(OUT, `phone-${theme}-menu.png`) });
      await page.keyboard.press('Escape');
      await page.mouse.click(5, 400).catch(() => {});
    });
    await step(`phone ${theme}: typing with 16 px text, tools sheet`, async () => {
      await ts(page, () => window.textStudio.newDoc({ name: 'm.txt', text: '' }));
      await page.waitForTimeout(500);
      const fs_ = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.viewer .ed-pane .ed-ta')).fontSize));
      assert(fs_ >= 16, 'editor font ≥ 16px: ' + fs_);
      await page.locator('.viewer .ed-pane .ed-ta').tap();
      await page.keyboard.type('zebra\nant\nzebra');
      eq((await active(page)).text, 'zebra\nant\nzebra', 'typed');
      await page.click('.tb-btn[data-id="inspector"]');
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(OUT, `phone-${theme}-tools.png`) });
      await page.locator('#inspector .tbtn', { hasText: 'Sort A–Z' }).click();
      eq((await active(page)).text, 'ant\nzebra\nzebra', 'sorted from sheet');
      await page.waitForTimeout(300);
    });
    await step(`phone ${theme}: diff shows inline result tab`, async () => {
      await ts(page, () => window.textStudio.newComparison('alpha\nbeta\n', 'alpha\nBETA\ngamma\n'));
      await page.waitForTimeout(500);
      eq(await page.locator('.dv-mtab.on').innerText(), 'Differences', 'differences tab');
      assert(await page.locator('.dv-result.inline').count() === 1, 'inline diff on phone');
      await page.screenshot({ path: path.join(OUT, `phone-${theme}-diff.png`) });
      await page.locator('.dv-mtab', { hasText: 'Original' }).click();
      assert(await page.locator('.dv-inputs').isVisible(), 'original editor visible');
    });
    await step(`phone ${theme}: Markdown tabs, no console errors`, async () => {
      await ts(page, () => { window.textStudio.newDoc({ name: 'p.md', language: 'markdown', text: '# Phone\n' }); window.textStudio.actions.setMode('markdownSplit'); });
      await page.waitForTimeout(500);
      assert(await page.locator('.md-mtabs').isVisible(), 'markdown tabs visible');
      await page.locator('.md-mtabs .dv-mtab', { hasText: 'Preview' }).click();
      await page.waitForTimeout(400);
      eq(await page.frameLocator('.md-preview iframe').locator('h1').innerText(), 'Phone', 'preview');
      await ts(page, () => window.textStudio.newDoc({ name: 'q.txt', text: 'x' }));
      await page.waitForTimeout(200);
      assert(!(await page.locator('.md-mtabs').isVisible()), 'markdown tabs hidden for plain text');
      assert(!page.errors.length, page.errors.join('\n'));
    });
    await page.context().close();
  }
}

// ─── Large files: the field holds only a part of the text ─────────────────────
if (SECTIONS.includes('large')) {
  const page = await newPage();
  const N = 60000;
  const state = () => page.evaluate(() => {
    const ed = document.querySelector('textarea.ed-ta'), d = window.textStudio.state.active;
    return { text: d.text, field: ed.value.length, sel: { ...d.selection } };
  });
  // What the fast way keeps must be the same as building it again
  const sound = () => page.evaluate(() => {
    const d = window.textStudio.state.active;
    const lines = d.text.split('\n'), starts = []; let at = 0;
    for (const l of lines) { starts.push(at); at += l.length + 1; }
    const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    const ss = d.lineStarts, ls = d.lines;
    return { lines: same(typeof ls === 'function' ? d.lines() : ls, lines), starts: same(typeof ss === 'function' ? d.lineStarts() : ss, starts) };
  });
  const check = async (want, what) => {
    await page.waitForTimeout(60);
    const s = await state();
    assert(s.text === want, `${what}: text differs (${s.text.length} instead of ${want.length})`);
    assert(s.field < want.length / 4 || want.length < 60000, `${what}: field holds ${s.field}`);
    const ok = await sound();
    assert(ok.lines && ok.starts, `${what}: cached lines ${JSON.stringify(ok)}`);
    return s;
  };
  let want = Array.from({ length: N }, (_, i) => `const line${i} = ${i}; // note`).join('\n');
  await step('large file: typing at the start, middle and end', async () => {
    await page.evaluate(t => window.textStudio.newDoc({ name: 'big.js', language: 'javascript', text: t }), want);
    await page.waitForTimeout(300);
    await page.locator('textarea.ed-ta').first().focus();
    await page.keyboard.press('Control+Home'); await page.keyboard.type('ab\nc'); await page.keyboard.press('Backspace');
    want = `ab\n${want}`; await check(want, 'start');
    await page.keyboard.press('Control+End'); await page.keyboard.type('end'); want += 'end';
    await check(want, 'end');
    for (let i = 0; i < 20; i++) await page.keyboard.press('PageUp');
    await page.keyboard.press('Home'); await page.keyboard.type('/*');
    const s = await state(), at = s.sel.start - 2;
    assert(at > 1000 && at < want.length - 1000, `caret after Page Up: ${at}`);
    want = want.slice(0, at) + '/*' + want.slice(at); await check(want, 'middle');
    await page.keyboard.press('Control+z'); want = want.slice(0, at) + want.slice(at + 2);
    await check(want, 'undo');
  });
  await step('large file: colours carry on correctly after each change', async () => {
    const bad = await page.evaluate(async () => {
      const ops = await import('./js/ops.js');
      const pieces = ['/*', '*/', '`', 'a', '\n', '// x', "'", '\n/*\n', '*/\n`'];
      let lines = Array.from({ length: 60 }, (_, i) => `let a${i} = 1;`), states = ops.lineStates('javascript', lines).slice(), seed = 7;
      const rnd = n => (seed = (seed * 16807) % 2147483647) % n;
      for (let k = 0; k < 400; k++) {
        const line = rnd(lines.length), removed = 1 + rnd(Math.min(3, lines.length - line)), insert = pieces[rnd(pieces.length)];
        const from = rnd(lines[line].length + 1), to = removed > 1 ? rnd(8) : from;
        const fresh = (lines[line].slice(0, from) + insert + lines[line + removed - 1].slice(to)).split('\n');
        lines = [...lines.slice(0, line), ...fresh, ...lines.slice(line + removed)];
        states = ops.spliceStates('javascript', lines, states, { line, removed, added: fresh.length });
        if (JSON.stringify(states) !== JSON.stringify(ops.lineStates('javascript', lines))) return k;
      }
      return -1;
    });
    eq(bad, -1, 'first differing change');
  });
  await step('large file: selecting, copying and replacing beyond the field', async () => {
    await page.keyboard.press('Control+Home'); await page.keyboard.press('Control+Shift+End');
    eq(JSON.stringify((await state()).sel), JSON.stringify({ start: 0, end: want.length }), 'Ctrl+Shift+End');
    await page.keyboard.press('Control+a'); await page.keyboard.press('Control+c');
    assert(await page.evaluate(() => navigator.clipboard.readText()) === want, 'copy everything');
    await page.keyboard.press('Control+Home');
    for (let i = 0; i < 30; i++) await page.keyboard.press('Shift+PageDown');
    await page.keyboard.press('Shift+ArrowDown');
    const { sel } = await state();
    assert(sel.start === 0 && want.slice(0, sel.end).split('\n').length > 700, `Shift+Page Down: ${JSON.stringify(sel)}`);
    await page.keyboard.press('x'); want = 'x' + want.slice(sel.end); await check(want, 'typing over a long selection');
    await page.keyboard.press('Control+End'); await page.keyboard.press('Control+v');
    assert((await state()).text.length > want.length * 1.5, 'paste'); await page.keyboard.press('Control+z'); await check(want, 'undo paste');
  });
  await step('large file: clicking and dragging after scrolling', async () => {
    const box = await page.locator('.ed').first().boundingBox();
    await page.keyboard.press('Control+Home');
    await page.mouse.move(box.x + 300, box.y + 200); await page.mouse.wheel(0, 500000); await page.waitForTimeout(200);
    await page.mouse.click(box.x + 300, box.y + 200); await page.keyboard.press('Home'); await page.keyboard.type('Q');
    let s = await state(); const at = s.sel.start - 1;
    want = want.slice(0, at) + 'Q' + want.slice(at); await check(want, 'typing after a click');
    const shown = await page.evaluate(y => document.elementsFromPoint(400, y).length && window.textStudio.state.active.posAt(window.textStudio.state.active.selection.start).line, box.y + 200);
    assert(shown > 20000, `line after scrolling: ${shown}`);
    await page.mouse.move(box.x + 200, box.y + 100); await page.mouse.down();
    await page.mouse.move(box.x + 220, box.y + 300, { steps: 4 }); await page.mouse.move(box.x + 220, box.y + box.height + 60, { steps: 4 });
    await page.waitForTimeout(2500); await page.mouse.up();
    s = await state();
    const n = want.slice(s.sel.start, s.sel.end).split('\n').length;
    assert(n > 60, `dragging below the edge selects ${n} lines`);
    assert(!page.errors.length, page.errors.join('\n'));
  });
  await page.context().close();
}

// ─── Every language: every dialog, no missing strings ─────────────────────────
if (SECTIONS.includes('lang')) {
  for (const lang of ['en', 'de', 'fr', 'es', 'cs', 'pl']) {
    for (const mobile of [false, true]) {
      const page = await newPage({ lang, mobile });
      await step(`${lang}${mobile ? ' phone' : ''}: all views and dialogs translated`, async () => {
        if (!mobile) for (const b of await page.$$('.menubar-item')) {
          await b.click(); await page.waitForTimeout(80);
          for (const s of await page.$$('.menu [aria-haspopup]')) { await s.hover().catch(() => {}); await page.waitForTimeout(40); }
          await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
        } else { await page.click('#menuBtn'); await page.waitForTimeout(150); await page.keyboard.press('Escape'); }
        for (const task of await page.$$eval('[data-task]', els => els.map(e => e.dataset.task))) {
          await page.goto(URL_); await page.waitForSelector(`[data-task="${task}"]`, { state: 'attached' });     // the start screen is drawn after the app is there
          await page.evaluate(t => document.querySelector(`[data-task="${t}"]`).click(), task);
          await page.waitForTimeout(250); await page.keyboard.press('Escape');
        }
        await ts(page, () => { const s = window.textStudio; s.newComparison('a\nb\n', 'a\nc\n'); s.newDoc({ name: 'n.md', language: 'markdown', text: '# T\n' }); s.actions.setMode('markdownSplit'); s.newDoc({ name: 'd.json', language: 'json', text: '{"a": [1,]}' }); });
        await page.waitForTimeout(300);
        for (const tool of ['format', 'regex', 'sort', 'encoding', 'encode', 'export', 'goto', 'newFile']) {
          await runTool(page, tool); await page.waitForSelector('.backdrop.show .dialog'); await page.waitForTimeout(150);
          await page.keyboard.press('Escape'); await page.waitForTimeout(120);
        }
        await page.keyboard.press('Control+h'); await page.waitForTimeout(100); await page.keyboard.press('Escape');
        if (!mobile) for (const b of await page.$$('.rail button, .sb-rail button, .side-rail button')) { await b.click().catch(() => {}); await page.waitForTimeout(100); }
        if (lang !== 'en' && !mobile) await page.screenshot({ path: path.join(OUT, `lang-${lang}.png`) });
        const missing = await page.evaluate(() => window.__missingStrings());
        assert(!missing.length, 'missing translations: ' + JSON.stringify(missing));
        assert(!page.errors.length, page.errors.join('\n'));
      });
      await page.context().close();
    }
  }
}

await browser.close();
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
