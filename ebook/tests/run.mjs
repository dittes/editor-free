// End-to-end tests for E-book Studio. Usage: node tests/run.mjs [url] [outDir]
// Needs the files from tests/fixtures.py in outDir/in. Exports go to outDir for tests/verify.py.
// SECTIONS=desktop,import,epub2,phone picks parts. Fails on any console error, missing string or failed check.
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
const url = process.argv[2] || 'http://localhost:8765/ebook/';
const out = process.argv[3] || '/tmp/ebook-out';
const sections = (process.env.SECTIONS || 'desktop,import,epub2,phone').split(',');
const IN = path.join(out, 'in');
const results = [];
const check = (name, ok, info = '') => { results.push([name, !!ok]); console.log(`${ok ? '✓' : '✗'} ${name}${info !== '' && !ok ? ` (${typeof info === 'string' ? info : JSON.stringify(info)})` : ''}`); };
const browser = await chromium.launch();

async function session(opts, theme) {
  const ctx = await browser.newContext({ ...opts, colorScheme: theme, acceptDownloads: true });
  await ctx.addInitScript(th => {
    localStorage.setItem('editorfree.lang', 'en'); localStorage.setItem('ebookstudio.theme', JSON.stringify(th));
    delete window.showSaveFilePicker; delete window.showOpenFilePicker;
  }, theme);
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.stack));
  await page.goto(url);
  await page.waitForSelector('.start-card');
  return { ctx, page, errors, S: helpers(page) };
}
function helpers(page) {
  const S = {
    q: (fn, a) => page.evaluate(fn, a),
    frame: () => page.frameLocator('#writeFrame').locator('body'),
    html: () => page.evaluate(() => { const s = window.ebookStudio; s.viewer.flush(); return s.viewer.chapter.html; }),
    pages: () => page.evaluate(() => window.ebookStudio.state.active.chapters.map(c => c.title || c.kind)),
    open: name => page.evaluate(async n => { const s = window.ebookStudio, c = s.state.active.chapters.find(x => (x.title || x.kind) === n || x.kind === n); await s.viewer.open(c.id); }, name),
    settle: () => page.evaluate(async () => { await new Promise(r => setTimeout(r, 120)); await window.ebookStudio.viewer.job; await new Promise(r => setTimeout(r, 60)); }),
    dialog: () => page.waitForSelector('.backdrop.show .dialog'),
    ok: async () => { await page.locator('.backdrop.show .dlg-footer .btn.primary').click(); await page.waitForTimeout(220); },
    pick: async (trigger, files) => { const [c] = await Promise.all([page.waitForEvent('filechooser'), trigger()]); await c.setFiles([files].flat().map(f => path.join(IN, f))); },
    save: async (trigger, name) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), trigger()]); const f = path.join(out, name || d.suggestedFilename()); await d.saveAs(f); return [f, d.suggestedFilename()]; },
    shot: name => page.screenshot({ path: path.join(out, `${name}.png`) }),
    noDialog: () => page.waitForFunction(() => !document.querySelector('.backdrop')),
  };
  return S;
}
async function finish(tag, { ctx, page, errors }) {
  const missing = await page.evaluate(() => window.__missingStrings?.() || []);
  check(`${tag}: no missing strings`, !missing.length, missing);
  check(`${tag}: clean console`, !errors.length, errors);
  await ctx.close();
}

// ─── Desktop: write a book ────────────────────────────────────────────────────
if (sections.includes('desktop')) for (const theme of ['light', 'dark']) {
  const x = await session({ viewport: { width: 1360, height: 860 } }, theme), { page, S } = x, tag = `desktop-${theme}`;
  const c = (n, ...a) => check(`${tag}: ${n}`, ...a);
  await S.shot(`${tag}-start`);
  c('8 start cards, 4 per row', (await page.locator('.start-card').count()) === 8 && (await S.q(() => getComputedStyle(document.querySelector('.start-grid')).gridTemplateColumns.split(' ').length)) === 4);

  await page.click('[data-task=new]'); await S.dialog();
  await page.fill('[name=title]', 'The Lighthouse'); await page.fill('[name=author]', 'Ann Example');
  await S.shot(`${tag}-new`);
  await S.ok(); await S.settle();
  c('novel template', (await S.pages()).length === 9, await S.pages());
  c('starts in chapter 1', (await S.q(() => window.ebookStudio.viewer.chapter.title)) === 'Chapter 1');
  c('new book is not dirty', !(await S.q(() => window.ebookStudio.state.active.dirty)));

  // Typing, formatting, undo
  const body = S.frame();
  await body.locator('p').first().click();
  await page.keyboard.type('It was a dark night. The keeper climbed the stairs.');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Nobody came.');
  c('typing is stored', /<p>It was a dark night\. The keeper climbed the stairs\.<\/p>\s*<p>Nobody came\.<\/p>/.test(await S.html()), await S.html());
  await body.locator('p').nth(1).dblclick({ position: { x: 45, y: 12 } });
  const word = await S.q(() => String(window.ebookStudio.writer.sel));
  await page.keyboard.press('Control+b');
  c('bold', new RegExp(`<b>${word.trim()}</b>`).test(await S.html()), await S.html());
  await S.q(() => window.ebookStudio.undo()); await S.settle();
  c('undo bold', !/<b>/.test(await S.html()));
  await S.q(() => window.ebookStudio.redo()); await S.settle();
  c('redo bold', /<b>/.test(await S.html()));
  await S.q(() => window.ebookStudio.undo()); await S.settle();
  // Select all: Firefox selects the page around the paragraphs, typing must still land inside one
  const kept = await S.html();
  await page.keyboard.press('Control+a'); await page.keyboard.press('ArrowRight'); await page.keyboard.type(' End.');
  c('typing after Select all stays in the paragraph', /Nobody came\. End\.<\/p>\s*$/.test(await S.html()), await S.html());
  await page.keyboard.press('Control+a'); await page.keyboard.type('New');
  c('typing replaces the whole page', /^<(h1|p)>New<\/\1>$/.test((await S.html()).trim()), await S.html());
  const put = async html => { await S.q(h => { const s = window.ebookStudio, { id } = s.viewer.chapter; s.state.active.change('Typing', d => d.setHtml(id, h)); return s.viewer.open(id); }, html); await S.settle(); };
  await put(kept);
  await body.locator('h1').click(); await page.keyboard.press('End'); await page.keyboard.type(': Storm');
  await S.html(); await S.settle();
  c('page name follows heading', (await S.pages()).includes('Chapter 1: Storm'), await S.pages());
  // Select all also takes pictures at the start and end
  const storm = await S.html();
  const pic = '<figure><img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" alt=""/></figure>';
  for (const [where, html] of [['first', `${pic}<p>One</p><p>Two</p>`], ['last', `<p>One</p><p>Two</p>${pic}`]]) {
    await put(html);
    await body.locator('p').first().click(); await page.keyboard.press('Control+a');
    c(`Select all includes a picture that comes ${where}`, await S.q(() => { const w = window.ebookStudio.writer, r = w.range(); return !!r.cloneContents().querySelector('img') && r.toString().replace(/\s/g, '') === 'OneTwo'; }));
    await page.keyboard.type('New');
    c(`typing over it replaces the picture too (${where})`, !/<img|One|Two/.test(await S.html()) && /New/.test(await S.html()), await S.html());
  }
  await put(storm);

  // Styles, lists, footnote, table, break
  await body.locator('p').nth(1).click(); await page.keyboard.press('End');
  await page.click('[data-id=note]'); await page.keyboard.type('A footnote.');
  let h = await S.html();
  c('footnote', /epub:type="noteref"/.test(h) && /<aside[^>]*epub:type="footnote"[^>]*>[\s\S]*A footnote\./.test(h), h);
  await body.locator('p').nth(1).click(); await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await page.keyboard.type('Item one'); await page.click('[data-id=ul]'); await page.keyboard.press('Enter'); await page.keyboard.type('Item two'); await page.keyboard.press('Tab');
  h = await S.html();
  c('nested list', /<ul>\s*<li>Item one\s*<ul>\s*<li>Item two<\/li>\s*<\/ul>\s*<\/li>\s*<\/ul>/.test(h), h);
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  await page.keyboard.type('After the list'); await page.click('.style-btn[data-style=quote]');
  h = await S.html();
  c('quote after list', /<blockquote>\s*<p>After the list<\/p>\s*<\/blockquote>/.test(h), h);
  await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await page.keyboard.type('Plain again');
  h = await S.html();
  c('Enter twice leaves the quote', /<\/blockquote>\s*<p>Plain again<\/p>/.test(h), h);
  await page.keyboard.press('Enter');
  await page.click('[data-id=insert]'); await page.locator('.menu-item', { hasText: 'Table…' }).click(); await S.dialog(); await S.ok();
  await page.keyboard.type('Name'); await page.keyboard.press('Tab'); await page.keyboard.type('Age');
  h = await S.html();
  c('table', /<table[^>]*>[\s\S]*<th[^>]*>Name<\/th>\s*<th[^>]*>Age<\/th>/.test(h), h);
  c('table has 3 rows', (h.match(/<tr>/g) || []).length === 3);

  // Pictures
  await body.locator('p', { hasText: 'Nobody came' }).click(); await page.keyboard.press('End');
  await S.pick(() => page.click('[data-id=image]'), 'photo.jpg');
  await page.waitForSelector('[name=alt]');
  await page.fill('[name=alt]', 'Waves at night'); await page.fill('[name=caption]', 'The sea');
  h = await S.html();
  c('picture with description and caption', /<figure[^>]*>\s*<img[^>]*alt="Waves at night"[^>]*\/>\s*<figcaption>The sea<\/figcaption>/.test(h), h);
  await S.shot(`${tag}-picture`);

  // Link to a chapter
  await body.locator('p', { hasText: 'Plain again' }).dblclick({ position: { x: 20, y: 10 } });
  await page.keyboard.press('Control+k'); await S.dialog();
  await page.locator('.segmented button', { hasText: 'Place in the book' }).click();
  await page.selectOption('[name=target]', { label: 'Chapter 2' }); await S.ok();
  h = await S.html();
  c('internal link', /<a href="chapter-2\.xhtml">/.test(h), h);

  // Split and merge
  const words0 = await S.q(() => window.ebookStudio.state.active.totalWords);
  await body.locator('p', { hasText: 'After the list' }).click(); await page.keyboard.press('Home');
  await S.q(() => window.ebookStudio.actions.splitPage()); await S.settle();
  c('split', (await S.pages()).length === 10 && /After the list/.test(await S.html()) && !/Nobody/.test(await S.html()), await S.pages());
  await S.q(() => window.ebookStudio.actions.mergePage(window.ebookStudio.state.chapterId)); await S.settle();
  h = await S.html();
  c('merge', (await S.pages()).length === 9 && !/<blockquote>\s*<\/blockquote>/.test(h) && /Nobody[\s\S]*After the list[\s\S]*<aside/.test(h) && (await S.q(() => window.ebookStudio.state.active.totalWords)) === words0, h);

  // Pages: add, rename, move, delete with undo
  await page.click('#addPage'); await page.locator('.menu-item', { hasText: 'Epilogue' }).click(); await S.settle();
  let p = await S.pages();
  c('add page', p.includes('Epilogue'), p);
  await S.q(() => window.ebookStudio.actions.renamePage(window.ebookStudio.state.chapterId, 'Years later')); await S.settle();
  c('rename changes the heading', /<h1>Years later<\/h1>/.test(await S.html()));
  await S.q(() => { const s = window.ebookStudio, l = s.state.active.chapters; s.actions.movePage(l.at(-1).id, l[1].id, true); });
  c('move page', (await S.pages())[2] === 'About the author', await S.pages());
  await S.q(() => window.ebookStudio.undo());
  await S.q(() => { const s = window.ebookStudio; s.actions.deletePage(s.state.active.chapters.find(k => k.title === 'Dedication').id); });
  c('delete page', !(await S.pages()).includes('Dedication'));
  await S.q(() => window.ebookStudio.undo()); await S.settle();
  c('undo delete', (await S.pages()).includes('Dedication'));

  // Title page follows the details
  await S.q(() => window.ebookStudio.actions.inspector('book'));
  await page.fill('#inspector [name=subtitle]', 'A Sea Story'); await page.fill('#inspector [name=isbn]', '978-3-16-148410-0');
  c('valid ISBN accepted', await page.locator('.field-err').isHidden());
  await S.open('titlepage'); await S.settle();
  c('title page follows details', /bk-subtitle">A Sea Story</.test(await S.html()), await S.html());
  await S.shot(`${tag}-book`);

  // Contents
  await page.click('[data-tab=toc]'); await page.waitForTimeout(150);
  c('automatic contents', (await page.locator('.toc-row').count()) >= 5);
  await page.locator('.toc-top .check input').uncheck(); await page.waitForTimeout(150);
  await page.locator('.toc-row').nth(1).hover(); await page.locator('.toc-row').nth(1).locator('.icon-btn').nth(1).click(); await page.waitForTimeout(150);
  c('indent an entry', (await S.q(() => window.ebookStudio.state.active.toc.items[1].level)) === 1);
  await S.shot(`${tag}-toc`);
  await S.q(() => window.ebookStudio.actions.addPage('toc')); await S.settle();
  c('contents page', (await page.frameLocator('#writeFrame').locator('body a').count()) >= 5);

  // Design
  await page.click('.insp-tabs [data-tab=design]'); await page.click('[data-theme=elegant]');
  await S.open('Chapter 1: Storm'); await S.settle(); await S.shot(`${tag}-design`);
  c('design applied', (await S.q(() => window.ebookStudio.state.active.design.theme)) === 'elegant');

  // Search and replace
  await page.keyboard.press('Control+f'); await page.waitForTimeout(100);
  await page.fill('[name=q]', 'keeper'); await page.waitForTimeout(400);
  c('search', (await page.locator('.s-item').count()) === 1);
  await page.fill('[name=r]', 'guardian'); await page.click('#replaceAll'); await S.settle();
  c('replace all', /The guardian climbed/.test(await S.html()), await S.html());

  // Code view
  await page.click('[data-id=m-code]'); await S.settle();
  const area = page.locator('.cv-area');
  const code = await area.inputValue();
  await area.fill(code.replace('</h1>', '</h2>')); await page.waitForTimeout(650);
  c('broken markup is reported', await page.locator('.cv-status.bad').isVisible());
  await area.fill(code.replace(' again', ' edited in code')); await page.waitForTimeout(650);
  await S.shot(`${tag}-code`);
  await page.click('[data-id=m-write]'); await S.settle();
  c('code edit arrives', /in code/.test(await S.frame().innerText()), await S.frame().innerText());

  // Preview
  await page.keyboard.press('F9'); await S.settle(); await page.waitForTimeout(200);
  const pv = await S.q(() => ({ n: window.ebookStudio.viewer.preview.pages, p: window.ebookStudio.viewer.preview.page }));
  await page.click('.pv-nav[data-dir="1"]');
  c('preview turns pages', pv.n > 1 && (await S.q(() => window.ebookStudio.viewer.preview.page)) === 1, pv);
  await S.shot(`${tag}-preview`);
  await page.keyboard.press('F9'); await S.settle();

  // Cover
  await page.click('[data-id=cover]'); await S.dialog(); await page.waitForTimeout(1500);
  await page.click('.cd-tpl[data-tpl=split]');
  await S.pick(() => page.click('#coverPhoto'), 'photo.jpg'); await page.waitForTimeout(1200);
  await S.shot(`${tag}-cover`); await S.ok();
  c('cover stored', (await S.q(() => window.ebookStudio.state.active.cover.spec.template)) === 'split');

  // Check, descriptions, smaller pictures
  await page.keyboard.press('F8'); await S.dialog(); await S.shot(`${tag}-check`);
  c('book check has no errors', (await page.locator('.chk-item.error').count()) === 0, await page.locator('.chk-list').allInnerTexts()); await S.ok();
  void S.q(() => { void window.ebookStudio.tools.shrinkTool(); }); await S.dialog();
  await page.waitForFunction(() => [...document.querySelectorAll('.choice-size')].every(n => n.textContent !== '…'), null, { timeout: 30000 });
  await S.shot(`${tag}-shrink`); await S.ok();
  c('pictures smaller', (await S.q(() => window.ebookStudio.state.active.images[0].data.length)) < fs.statSync(path.join(IN, 'photo.jpg')).size * 0.6);

  // Exports
  await page.keyboard.press('Control+e'); await S.dialog(); await S.shot(`${tag}-export`); await page.keyboard.press('Escape'); await S.noDialog();
  for (const [f, ext] of [['html', 'html'], ['md', 'zip'], ['txt', 'txt'], ['cover', 'jpg'], ['docx', 'docx']]) await S.save(() => S.q(k => { void window.ebookStudio.tools.exportAs(k); }, f), `${tag}.${ext}`);
  const [file, name] = await S.save(() => page.keyboard.press('Control+s'), `${tag}.epub`);
  c('saved under the book title', name === 'The Lighthouse.epub', name);
  await page.waitForTimeout(200);
  c('not dirty after saving', !(await S.q(() => window.ebookStudio.state.active.dirty)));

  // Print layout
  const pdfHtml = await S.q(() => window.ebookStudio.tools.printHtml(window.ebookStudio.state.active));
  c('print layout has a page size', /@page[^}]*148mm 210mm/.test(pdfHtml));
  const pp = await x.ctx.newPage(); await pp.setContent(await S.q(() => window.ebookStudio.tools.exportAs ? import('./js/exporters.js').then(m => m.toHtml(window.ebookStudio.state.active, { embed: true, print: { size: 'a5', numbers: true, cover: true } })) : ''));
  await pp.waitForTimeout(500); await pp.pdf({ path: path.join(out, `${tag}.pdf`), preferCSSPageSize: true, printBackground: true }); await pp.close();

  // Reopen: everything survives
  const before = await S.q(() => { const d = window.ebookStudio.state.active; return { ch: d.chapters.map(k => [k.kind, ...(['cover', 'toc'].includes(k.kind) ? [] : [k.title, k.html])]), meta: { ...d.meta, isbn: d.meta.isbn.replace(/-/g, '') }, design: d.design, toc: d.toc, spec: d.cover.spec }; });
  await page.locator('.tab-close').click(); await page.waitForSelector('.start-card');
  c('recent list', await page.waitForSelector('.start-recent .recent').then(() => true, () => false));
  await S.pick(() => page.click('[data-task=edit]'), `../${path.basename(file)}`); await page.waitForSelector('.has-doc'); await S.settle();
  const after = await S.q(() => { const d = window.ebookStudio.state.active; return { ch: d.chapters.map(k => [k.kind, ...(['cover', 'toc'].includes(k.kind) ? [] : [k.title, k.html])]), meta: { ...d.meta, isbn: d.meta.isbn.replace(/-/g, '') }, design: d.design, toc: d.toc, spec: d.cover.spec }; });
  for (const k of ['meta', 'design', 'toc', 'spec']) c(`round trip: ${k}`, JSON.stringify(before[k]) === JSON.stringify(after[k]), [before[k], after[k]]);
  c('round trip: chapters', JSON.stringify(before.ch) === JSON.stringify(after.ch), before.ch.map((b, i) => (JSON.stringify(b) === JSON.stringify(after.ch[i]) ? null : [b, after.ch[i]])).filter(Boolean));

  // Drafts: change something, reload, recover
  await S.open('Chapter 2'); await S.settle(); await S.frame().locator('p').first().click(); await page.keyboard.type('Unsaved words.'); await page.waitForTimeout(3900);
  page.once('dialog', d => d.accept());
  await page.reload(); await page.waitForSelector('.start-lost .recent'); await S.shot(`${tag}-draft`);
  await page.click('.start-lost .recent'); await page.waitForSelector('.has-doc'); await S.settle();
  await S.open('Chapter 2'); await S.settle();
  c('draft recovered', /Unsaved words/.test(await S.html()) && await S.q(() => window.ebookStudio.state.active.dirty));
  await finish(tag, x);
}

// ─── Manuscripts ──────────────────────────────────────────────────────────────
if (sections.includes('import')) {
  const x = await session({ viewport: { width: 1360, height: 860 } }, 'light'), { page, S } = x, c = (n, ...a) => check(`import: ${n}`, ...a);
  await S.pick(() => page.click('[data-task=word]'), 'manuscript.docx'); await S.dialog(); await S.shot('import-dialog');
  c('title from the file', (await page.inputValue('.dialog [name=title]')) === 'Of Tides & Lamps');
  c('chapters found', (await page.locator('.im-list li').allInnerTexts()).join('|') === 'Chapter One|Chapter Two|Chapter Three', await page.locator('.im-list li').allInnerTexts());
  await S.ok(); await page.waitForSelector('.pg-row'); await S.settle();
  await S.open('Chapter One'); await S.settle();
  let h = await S.html();
  c('word: formatting', /<strong>dark<\/strong> and <em>stormy<\/em>/.test(h) && /<a href="https:\/\/example.com\/">The source<\/a>/.test(h), h);
  c('word: footnote', /noteref/.test(h) && /Or so they say/.test(h) && !/Second note/.test(h), h);
  c('word: lists', /<ol>\s*<li>[\s\S]*First[\s\S]*<ul>[\s\S]*Nested[\s\S]*<\/ul>[\s\S]*Second[\s\S]*<\/ol>/.test(h), h);
  await S.open('Chapter Two'); await S.settle(); h = await S.html();
  c('word: picture', /<img[^>]*src="\.\.\/images\/image1\.png"[^>]*alt="A green chart"|<img[^>]*alt="A green chart"[^>]*src="\.\.\/images\/image1\.png"/.test(h), h);
  c('word: table', /<td>[\s\S]*Ada/.test(h), h);
  await S.shot('import-word');
  await S.save(() => page.keyboard.press('Control+s'), 'word.epub');
  // Out as a Word file and in again: nothing gets lost
  const again = await S.q(async () => {
    const { readDocx } = await import('./js/importers.js'), { docxFile } = await import('./js/docx.js'), { unzipSync, strFromU8 } = await import('./vendor/fflate/fflate.js');
    const data = (await docxFile(window.ebookStudio.state.active, 'x')).data, z = unzipSync(data), r = await readDocx(data);
    return { html: JSON.stringify(r), xml: strFromU8(z['word/document.xml']), notes: strFromU8(z['word/footnotes.xml']), files: Object.keys(z) };
  });
  c('Word file: text, formatting, table and lists', ['Chapter One', 'stormy', 'First', 'Nested', 'Ada', 'The end.'].every(w => again.html.includes(w)) && (again.xml.match(/<w:numPr>/g) || []).length === 3 && /<w:tbl>/.test(again.xml) && /"Heading1"/.test(again.xml), again.html.slice(0, 1500));
  c('Word file: footnotes, link, contents and pictures', /Or so they say/.test(again.notes) && (again.xml.match(/footnoteReference/g) || []).length === 2 && /<w:hyperlink r:id/.test(again.xml) && /TOC \\o/.test(again.xml) && again.files.filter(f => /media/.test(f)).length === 2, again.files);
  void S.q(() => { void window.ebookStudio.tools.importTool; });
  await S.pick(() => S.q(() => { void window.ebookStudio.tools.importTool(); }), 'notes.md'); await S.dialog(); await S.ok(); await S.settle();
  c('markdown: new book', (await S.q(() => window.ebookStudio.state.active.meta.title)) === 'Field Notes' && (await S.q(() => window.ebookStudio.state.active.meta.creators[0].name)) === 'Bo Writer');
  await S.open('Morning'); await S.settle(); h = await S.html();
  c('markdown: text', /<em>first<\/em>/.test(h) && /noteref/.test(h) && /Black\./.test(h) && /<li>one<\/li>/.test(h), h);
  await S.save(() => page.keyboard.press('Control+s'), 'markdown.epub');
  await S.pick(() => S.q(() => { void window.ebookStudio.tools.importTool(); }), 'manuscript.odt'); await S.dialog();
  c('odt: title and chapters', (await page.inputValue('.dialog [name=title]')) === 'Of Harbours' && (await page.locator('.im-list li').allInnerTexts()).join('|') === 'Harbour|Lamp', await page.locator('.im-list li').allInnerTexts());
  await S.ok(); await S.settle(); await S.open('Harbour'); await S.settle(); h = await S.html();
  c('odt: text, note, link and lists', /<strong>dark<\/strong> and <em>stormy<\/em>/.test(h) && /noteref/.test(h) && /Or so they say/.test(h) && /<a href="https:\/\/example.com\/">The source<\/a>/.test(h) && /<ol>\s*<li>[\s\S]*First[\s\S]*<ul>[\s\S]*Nested[\s\S]*<\/ul>[\s\S]*Second[\s\S]*<\/ol>/.test(h), h);
  await S.open('Lamp'); await S.settle(); h = await S.html();
  c('odt: picture and table', /<img[^>]*alt="A green chart"/.test(h) && /<td>[\s\S]*Ada/.test(h), h);
  await S.save(() => page.keyboard.press('Control+s'), 'odt.epub');
  await S.q(() => { const s = window.ebookStudio.state; s.active.dirty = false; }); await page.locator('.tab', { hasText: /notes|Field/ }).first().click(); await S.settle();
  await S.pick(() => S.q(() => { void window.ebookStudio.tools.importTool(); }), 'manuscript.docx'); await S.dialog();
  await page.locator('.segmented button', { hasText: 'Add to the open book' }).click(); await S.ok(); await S.settle();
  c('add to the open book', (await S.pages()).includes('Chapter Three') && (await S.pages()).includes('Morning'), await S.pages());
  // Paste from a web page
  await S.open('Evening'); await S.settle(); await S.frame().locator('p').last().click(); await page.keyboard.press('End');
  await S.q(() => window.ebookStudio.writer.insertHtml('<div style="color:red"><h2 onclick="x()">Pasted</h2><p class="MsoNormal">Hello <b>you</b><script>alert(1)<\/script></p></div>', 'Pasted Hello you'));
  h = await S.html();
  c('paste is cleaned', /<h2>Pasted<\/h2>\s*<p>Hello <strong>you<\/strong><\/p>/.test(h) && !/script|Mso|onclick|red/.test(h), h);
  await S.save(() => page.keyboard.press('Control+s'), 'mixed.epub');
  await finish('import', x);
}

// ─── A foreign EPUB 2 ─────────────────────────────────────────────────────────
if (sections.includes('epub2')) {
  const x = await session({ viewport: { width: 1360, height: 860 } }, 'light'), { page, S } = x, c = (n, ...a) => check(`epub2: ${n}`, ...a);
  await S.pick(() => page.click('[data-task=details]'), 'phare.epub'); await page.waitForSelector('.pg-row'); await S.settle();
  const m = await S.q(() => window.ebookStudio.state.active.meta);
  c('details', m.title === 'Le Phare' && m.creators.length === 2 && m.creators[1].role === 'trl' && m.series === 'Mer' && m.language === 'fr', m);
  c('cover found', (await S.q(() => window.ebookStudio.state.active.cover.path)) === 'OPS/img/cover.jpg');
  c('contents kept', (await S.q(() => window.ebookStudio.state.active.tocItems().map(i => `${i.level}${i.label}`).join())) === '0Un,1La mer,0Deux', await S.q(() => window.ebookStudio.state.active.tocItems()));
  await S.shot('epub2');
  c('own look shown', (await S.q(() => getComputedStyle(window.ebookStudio.writer.body.querySelector('h1')).color)) === 'rgb(30, 58, 138)');
  await page.frameLocator('#writeFrame').locator('p', { hasText: 'Voir' }).click(); await page.keyboard.press('End'); await page.keyboard.type(' Merci.');
  c('edit keeps classes', /class="lettrine"/.test(await S.html()) && /fig%201\.png/.test(await S.html()), await S.html());
  await S.save(() => page.keyboard.press('Control+s'), 'phare-edited.epub');
  await page.click('.insp-tabs [data-tab=design]'); await page.click('[data-theme=modern]'); await S.settle();
  await S.q(() => { const s = window.ebookStudio; s.actions.useAsCover('OPS/img/fig 1.png'); });
  await S.save(() => page.keyboard.press('Control+s'), 'phare-modern.epub');
  await S.q(() => window.ebookStudio.closeDoc(window.ebookStudio.state.active, { force: true })); await page.waitForSelector('.start-card');
  for (const [f, re] of [['locked.epub', /DRM/], ['broken.epub', /could not be opened/]]) { await S.pick(() => page.click('.start-drop .btn:not(.primary)'), f); await page.waitForTimeout(500); c(`${f} is refused with a reason`, re.test((await page.locator('.toast').allInnerTexts()).join())); }
  // Pages outside text/ keep their pictures and links when they are split, duplicated and merged
  await S.pick(() => page.click('.start-drop .btn:not(.primary)'), 'flat.epub'); await page.waitForSelector('.pg-row'); await S.settle();
  const broken = () => S.q(async () => { const { checkBook } = await import(new URL('./js/check.js', location.href)); return checkBook(window.ebookStudio.state.active).issues.filter(i => i.level === 'error').map(i => i.text); });
  const refs = () => S.q(() => window.ebookStudio.state.active.chapters.map(ch => [...ch.html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]).join(' ')));
  await page.frameLocator('#writeFrame').locator('p', { hasText: 'Second part' }).click(); await page.keyboard.press('Home');
  await S.q(() => window.ebookStudio.actions.splitPage()); await S.settle();
  c('split keeps pictures and links', (await refs()).join('|') === 'a/photo.png|../b/photo.png ../chapter1.xhtml#top #low ../b/photo.png' && !(await broken()).length, [await refs(), await broken()]);
  await S.q(() => window.ebookStudio.actions.mergePage(window.ebookStudio.state.chapterId)); await S.settle();
  c('merge keeps pictures and links', (await refs()).join('|') === 'a/photo.png b/photo.png #top #low b/photo.png' && !(await broken()).length, [await refs(), await broken()]);
  await S.q(() => window.ebookStudio.actions.duplicatePage(window.ebookStudio.state.chapterId)); await S.settle();
  c('duplicate keeps pictures and links', (await refs())[1] === '../a/photo.png ../b/photo.png #top #low ../b/photo.png' && !(await broken()).length, [await refs(), await broken()]);
  const md = await S.q(async () => { const { markdownFile } = await import(new URL('./js/exporters.js', location.href)); const { unzipSync, strFromU8 } = await import(new URL('./vendor/fflate/fflate.js', location.href)); const z = unzipSync((await markdownFile(window.ebookStudio.state.active, 'flat')).data); return { files: Object.keys(z).sort(), same: z['images/photo.png']?.length === z['images/photo-2.png']?.length, text: strFromU8(z['flat.md']) }; });
  c('markdown: pictures with the same name stay apart', md.files.join() === 'flat.md,images/photo-2.png,images/photo.png' && !md.same && /!\[A\]\(images\/photo\.png\)/.test(md.text) && /!\[B\]\(images\/photo-2\.png\)/.test(md.text), md);
  // Typing while the file is being written stays unsaved
  const race = await S.q(async () => {
    const s = window.ebookStudio, d = s.state.active; let go, bytes, begun; const started = new Promise(r => { begun = r; });
    d.fileHandle = { name: 'flat.epub', kind: 'file', createWritable: async () => ({ write: async b => { bytes = b; begun(); await new Promise(r => { go = r; }); }, close: async () => {} }) };
    const saving = s.save(); await started;
    d.change('Typing', x => { x.meta.title = 'Changed later'; }); go(); await saving;
    const during = d.dirty; d.fileHandle = { name: 'flat.epub', kind: 'file', createWritable: async () => ({ write: async b => { bytes = b; }, close: async () => {} }) };
    await s.save(); return { during, after: d.dirty, size: bytes.length };
  });
  c('edits made during a save stay unsaved', race.during === true && race.after === false && race.size > 0, race);
  x.errors.splice(0, x.errors.length, ...x.errors.filter(e => !/^warning: (BookError|Error)/.test(e)));
  await finish('epub2', x);
}

// ─── Phone ────────────────────────────────────────────────────────────────────
if (sections.includes('phone')) for (const theme of ['light', 'dark']) {
  const x = await session(devices['Pixel 7'], theme), { page, S } = x, tag = `phone-${theme}`, c = (n, ...a) => check(`${tag}: ${n}`, ...a);
  await S.shot(`${tag}-start`);
  c('no sideways scrolling', await S.q(() => document.querySelector('.start').scrollWidth <= innerWidth));
  await page.tap('[data-task=new]'); await S.dialog(); await page.fill('[name=title]', 'Pocket'); await S.shot(`${tag}-new`); await S.ok(); await S.settle();
  await S.frame().locator('p').first().tap(); await page.keyboard.type('Written on a phone.');
  c('typing', /Written on a phone/.test(await S.html())); await S.shot(`${tag}-write`);
  await page.tap('[data-id=sidebar]'); await page.waitForTimeout(350); await S.shot(`${tag}-pages`);
  await page.locator('.pg-row', { hasText: 'Chapter 2' }).tap(); await page.waitForTimeout(350); await S.settle();
  c('page list closes after a tap', !(await S.q(() => document.body.classList.contains('side-open'))) && (await S.q(() => window.ebookStudio.viewer.chapter.title)) === 'Chapter 2');
  await page.tap('[data-id=inspector].m-only'); await page.waitForTimeout(350); await S.shot(`${tag}-inspector`); await page.locator('#mBackdrop').tap({ position: { x: 100, y: 40 } });
  await S.q(() => window.ebookStudio.actions.mode('preview')); await S.settle(); await page.waitForTimeout(200); await S.shot(`${tag}-preview`);
  void S.q(() => { void window.ebookStudio.tools.coverTool(); }); await S.dialog(); await page.waitForTimeout(1500); await S.shot(`${tag}-cover`); await S.ok();
  await finish(tag, x);
}

await browser.close();
const bad = results.filter(r => !r[1]);
console.log(`\n${results.length - bad.length}/${results.length} passed`);
process.exit(bad.length ? 1 : 0);
