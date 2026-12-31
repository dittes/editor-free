// End-to-end tests in Chromium. Usage: node tests/run.mjs [url] [workDir]
// Make the documents first: python3 tests/fixtures.py <workDir>/in. Sections run side by side;
// SECTIONS=edit,docx,import,review,layout,templates,files,phone,offline limits them. Files for verify.py go to <workDir>.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const url = process.argv[2] || 'http://localhost:8765/document/', dir = process.argv[3] || '/tmp/document-out';
fs.mkdirSync(dir, { recursive: true });
const browser = await pw.chromium.launch();
let passed = 0; const failed = [];

/** Runs one section in its own browser profile. */
async function section(name, fn, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'en-GB', permissions: ['clipboard-read', 'clipboard-write'], ...opts }), page = await ctx.newPage(), log = [], errors = [];
  page.setDefaultTimeout(8000);
  await ctx.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', r => { if (!r.url().startsWith(new URL(url).origin) && !/^(blob|data):/.test(r.url())) errors.push(`outside request: ${r.url()}`); });
  const ok = (what, good, info) => { if (good) passed++; else failed.push(`${name}: ${what}`); log.push(`  ${good ? '✓' : '✗'} ${what}${good || info === undefined ? '' : `  ${JSON.stringify(info).slice(0, 500)}`}`); };
  const T = {
    page, ctx, ok, errors, wait: ms => page.waitForTimeout(ms), key: k => page.keyboard.press(k), type: s => page.keyboard.type(s),
    S: (fn2, arg) => page.evaluate(fn2, arg),
    start: async () => { await page.goto(url); await page.waitForFunction(() => window.documentStudio); await page.waitForSelector('.start-card'); },
    fresh: async (template = 'blank') => { await page.evaluate(async x => { const s = window.documentStudio, d = s.tools.createNew({ template: x }); await d.ready; await s.editor.job; s.editor.focus(); }, template); await page.waitForTimeout(150); },
    load: async (file, as) => { const b = fs.readFileSync(file).toString('base64'); await page.evaluate(async ([x, n]) => { const s = window.documentStudio; await s.openFile(new File([Uint8Array.from(atob(x), c => c.charCodeAt(0))], n)); await s.editor.job; }, [b, as || file.split('/').pop()]); await page.waitForTimeout(250); },
    out: async (file, kind) => { const s = await page.evaluate(async k => { const st = window.documentStudio; await st.editor.job; st.editor.flush(); const u = k === 'pdf' ? await st.tools.pdfBytes() : await st.writeDocx(st.state.active); let r = ''; for (let i = 0; i < u.length; i += 8192) r += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(r); }, kind); fs.writeFileSync(`${dir}/${file}`, Buffer.from(s, 'base64')); },
    paras: () => page.evaluate(() => { const e = window.documentStudio.editor; e.flush(); return [...e.flow.querySelectorAll('p')].map(p => p.textContent); }),
    html: () => page.evaluate(() => { window.documentStudio.editor.flush(); return window.documentStudio.state.active.html; }),
    pages: () => page.evaluate(async () => { const e = window.documentStudio.editor; await e.job; return e.pager.pages.length; }),
    at: async (i, o, i2 = i, o2 = o) => { await page.evaluate(([a, b, c, d]) => { const e = window.documentStudio.editor, p = e.allParas(); e.focus(); e.select({ p: p[a], o: b }, { p: p[c], o: d }); }, [i, o, i2, o2]); await page.waitForTimeout(60); },
    accept: async () => { await page.click('.backdrop.show .dlg-footer .primary'); await page.waitForTimeout(300); },
  };
  try { await T.start(); await fn(T); } catch (e) { ok(`runs to the end (${e.stack.split('\n').filter(x => /Error|run\.mjs/.test(x)).slice(0, 3).join(' | ')})`, false); }
  ok('no errors in the console', !errors.length, errors);
  await ctx.close();
  console.log(`${name}\n${log.join('\n')}`);
}

const sections = {
  edit: [async T => {
    const { page, ok, key, type, wait, paras, html, S, at } = T;
    ok('start screen has 8 cards, 4 per row', await S(() => { const c = [...document.querySelectorAll('.start-card')], y = c[0].getBoundingClientRect().top; return c.length === 8 && c.filter(x => Math.abs(x.getBoundingClientRect().top - y) < 2).length === 4; }));
    await page.click('.start-drop .btn.primary'); await wait(600);
    await type('Hello world, this is typed text.'); ok('typing', (await paras())[0] === 'Hello world, this is typed text.', await paras());
    await key('Enter'); await type('Second paragraph'); await key('Home'); await key('Backspace'); ok('Backspace joins paragraphs', (await paras()).length === 1);
    await key('Enter'); ok('Enter splits', (await paras())[1] === 'Second paragraph', await paras());
    await key('Control+z'); await wait(80); ok('undo', (await paras()).length === 1); await key('Control+y'); await wait(80); ok('redo', (await paras()).length === 2);
    await at(0, 0, 0, 5); await key('Control+b'); ok('bold', /&quot;b&quot;:1[^>]*>Hello</.test(await html()), await html()); await key('Control+b'); ok('bold off', !/&quot;b&quot;:1/.test(await html()));
    await key('Control+End'); await key('Control+Alt+Digit1'); ok('heading', /data-s="Heading1"/.test(await html()));
    ok('outline shows the heading', await page.waitForSelector('.ol-row').then(n => n.textContent()) === 'Second paragraph');
    await key('Enter'); await type('- item one'); await key('Enter'); await type('item two'); await key('Home'); await key('Tab'); await key('End'); await wait(100); ok('automatic and nested list', /&quot;num&quot;:\{[^}]*&quot;lv&quot;:1/.test(await html()), await html());
    await key('Enter'); await key('Enter'); await key('Enter'); await type('plain'); ok('empty item ends the list', !/num/.test((await html()).split('<p').at(-1)), (await html()).split('<p').at(-1));
    await key('Enter'); await type('see www.example.org now'); ok('web address becomes a link', /http:\/\/www\.example\.org|https:\/\/www\.example\.org/.test(await html()));
    await key('Enter'); await S(() => { void window.documentStudio.tools.tableTool(); }); await wait(250); await T.accept(); await wait(150);
    await type('A1'); await key('Tab'); await type('B1'); for (let i = 0; i < 8; i++) await key('Tab');
    const rows = await S(() => window.documentStudio.editor.flow.querySelectorAll('tr').length); ok('Tab in the last cell adds a row', rows === 4, rows);
    ok('table operations', await S(() => { const { tables: X, editor: e } = window.documentStudio, n = () => e.flow.querySelectorAll('td').length, a = n(); e.select({ p: e.flow.querySelector('td p'), o: 0 }); X.addRow(e); X.addColumn(e); const b = n(); X.deleteRows(e); X.deleteColumns(e); return b > a && n() < b; }).catch(e => String(e.message).slice(0, 200)) === true);
    await at(0, 0, 0, 5); await key('Control+k'); await wait(250); await type('example.org'); await T.accept(); ok('link', (await html()).includes('https://example.org'));
    await at(0, 11); await key('Control+Alt+f'); await wait(400); await type('Note text'); await wait(400); ok('footnote', await S(() => window.documentStudio.editor.flush() || Object.values(window.documentStudio.state.active.notes)[0]?.html.includes('Note text')));
    const note = () => S(() => { window.documentStudio.editor.flush(); return Object.values(window.documentStudio.state.active.notes)[0].html; });
    await key('Enter'); await type('Line two'); await wait(500); ok('Enter in a footnote is stored', (await note()).split('<p').length === 3 && /Line two/.test(await note()), await note());
    await key('Shift+Home'); await key('Control+b'); await wait(300); ok('formatting in a footnote is stored', /&quot;b&quot;:1[^>]*>Line two/.test(await note()), await note());
    await key('Delete'); await wait(300); ok('deleting in a footnote is stored', !/Line two/.test(await note()), await note());
    await S(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'Pasted'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }); await wait(400); ok('pasting in a footnote is stored', /Pasted/.test(await note()), await note());
    await key('Control+z'); await wait(300); ok('undo in a footnote', !/Pasted/.test(await note()) && !(await S(() => document.querySelector('.stage').textContent.includes('Pasted'))), await note()); await type('Again'); await wait(500); ok('typing goes on in the footnote', /Again/.test(await note()) && !/Pasted/.test(await note()), await note());
    await at(1, 0); await key('Control+Alt+d'); await wait(300); await type('End note'); await T.accept(); ok('endnote', await S(() => { const e = window.documentStudio.editor; e.flush(); return Object.values(window.documentStudio.state.active.notes).some(n => n.type === 'endnote' && n.html.includes('End note')) && document.querySelector('.stage').textContent.includes('End note'); }));
    await S(() => window.documentStudio.actions.hf('hdr')); await wait(300); await type('My header'); await wait(300); await key('Escape'); await wait(200); ok('header', await S(() => JSON.stringify(window.documentStudio.state.active.parts).includes('My header')));
    await S(() => window.documentStudio.tools.pageNumbers('of', 'center')); await wait(200); ok('page numbers', /Page 1 of 1/.test(await S(() => document.querySelector('.stage').textContent)));
    await S(() => { const e = window.documentStudio.editor; e.select({ p: e.allParas().at(-1), o: 0 }); e.focus(); }); await key('Control+Enter'); await type('Page two'); ok('page break', await T.pages() === 2, await T.pages()); ok('typing goes to the end', (await paras()).at(-2) === 'Page two', await paras());
    const r = await S(() => { const s = window.documentStudio, d = s.state.active; s.editor.flush(); const end = d.html; let n = 0; while (d.canUndo) { s.undo(); n++; } const empty = new DOMParser().parseFromString(d.html, 'text/html').body.textContent; while (d.canRedo) s.redo(); return [n, empty, d.html === end]; });
    ok('undo everything and redo everything', r[0] > 10 && r[1] === '' && r[2], r);
    await S(() => window.documentStudio.sidebar.focusSearch('a')); await wait(300); ok('search counts hits', /\d+/.test(await page.textContent('#sidePanel')));
    await page.click('#themeBtn'); ok('dark mode keeps white paper', await S(() => document.documentElement.dataset.theme === 'dark' && getComputedStyle(document.querySelector('.stage .page, .paper, .pg') || document.body).backgroundColor !== 'rgba(0, 0, 0, 0)')); await page.screenshot({ path: `${dir}/dark.png` });
  }],

  docx: [async T => {
    const { ok, S, wait } = T;
    await T.load(`${dir}/in/report.docx`); ok('report opens on 5 pages', await T.pages() === 5, await T.pages());
    ok('not changed by opening', !(await S(() => window.documentStudio.state.active.dirty)));
    await T.out('report-same.docx', 'docx'); await T.out('report.pdf', 'pdf');
    await S(async () => {
      const s = window.documentStudio, e = s.editor, d = s.state.active, ps = () => e.allParas(), at = (i, o, i2 = i, o2 = o) => e.select({ p: ps()[i], o }, { p: ps()[i2], o: o2 }); e.author = 'Ann';
      at(0, 9); e.type(' final'); at(1, 0, 1, 5); e.toggle('i'); at(3, 10); e.insertNote(); await new Promise(r => setTimeout(r, 200)); e.type('A new footnote'); e.flush();
      at(4, 0, 4, 4); e.addComment('Second comment'); e.reply(Object.keys(d.comments).at(-1), 'An answer'); at(5, 5, 5, 12); e.setLink('https://example.org/a?b=1&c=2');
      d.change('Track', x => { x.track = true; }); at(5, 20, 5, 30); e.type('REPLACED'); e.flush(); d.change('Track', x => { x.track = false; });
      at(ps().length - 1, 0); s.tables.insertTable(e, 3, 2, { head: true }); e.type('Cell'); e.flush(); s.tools.pageNumbers('of', 'right'); s.actions.design('modern'); d.change('Margins', x => x.setSection('*', { ml: 90 }));
    });
    await wait(300); await T.out('report-edited.docx', 'docx'); await T.out('report-edited.pdf', 'pdf'); fs.writeFileSync(`${dir}/report-edited.pages`, String(await T.pages()));
    await T.load(`${dir}/report-edited.docx`, 'again.docx');
    const back = await S(() => { const s = window.documentStudio, [a, b] = s.state.docs.slice(-2), x = d => new DOMParser().parseFromString(d.html, 'text/html').body.textContent; return { same: x(a) === x(b), comments: Object.values(b.comments).map(c => c.text), changes: s.editor.changes().map(c => c.kind + c.text), notes: Object.keys(b.notes).length }; });
    ok('same text after saving and opening', back.same); ok('comments and reply kept', back.comments.join('|').includes('Please check this number.|Second comment|An answer'), back); ok('tracked changes kept', back.changes.join('|').includes('REPLACED') && back.changes.length === 4, back); ok('footnote kept', back.notes === 1, back);
    await T.load(`${dir}/in/long.docx`); ok('22 pages of text', await T.pages() === 22, await T.pages()); await T.out('long.pdf', 'pdf');
    await T.load(`${dir}/in/notes.docx`); ok('8 footnotes', await S(() => Object.keys(window.documentStudio.state.active.notes).length) === 8); await T.out('notes.pdf', 'pdf');
    // OpenDocument files show the same as the Word files they were made from
    await T.load(`${dir}/in/report.docx`); const look = () => S(() => { const s = window.documentStudio, d = s.state.active, f = s.editor.flow; return { name: d.name, text: f.textContent.replace(/\s+/g, '').slice(0, 900), tables: f.querySelectorAll('table').length, pics: f.querySelectorAll('img').length, heads: [...f.querySelectorAll('p')].filter(p => /^Heading/.test(p.dataset.s)).length, lists: [...f.querySelectorAll('p[data-p*="num"]')].length, pages: s.editor.pager.pages.length, hdr: Object.values(d.parts).filter(p => /Quarterly/.test(p.html)).length > 0, field: Object.values(d.parts).some(p => /data-f/.test(p.html)) }; });
    const word = await look(); await T.load(`${dir}/in/report.odt`); const odt = await look();
    ok('OpenDocument: same tables, pictures, headings, lists, header and page numbers', ['tables', 'pics', 'heads', 'hdr', 'field'].every(k => odt[k] === word[k]) && odt.lists === 7 && Math.abs(odt.pages - word.pages) < 2 && odt.text.slice(0, 300) === word.text.slice(0, 300), JSON.stringify([word, odt].map(({ text, ...o }) => o)));
    ok('OpenDocument: saved as Word file', odt.name === 'report.docx', odt.name); await T.out('from-odt.docx', 'docx');
    await T.load(`${dir}/in/notes.odt`); ok('OpenDocument: footnotes', await S(() => Object.keys(window.documentStudio.state.active.notes).length) === 8);
    await T.load(`${dir}/in/control.docx`); await T.out('control-same.docx', 'docx');
    await S(() => { const e = window.documentStudio.editor, p = e.allParas().find(x => x.textContent === 'Bound two'); e.select({ p, o: 9 }); e.type(' edited'); e.flush(); }); await T.out('control-edited.docx', 'docx');
    const bad = await S(async () => { const s = window.documentStudio, n = s.state.docs.length, r = []; for (const [name, bytes] of [['a.docx', [1, 2, 3]], ['a.doc', [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]]]) { await s.openFile(new File([new Uint8Array(bytes)], name)); r.push([...document.querySelectorAll('.toast')].at(-1)?.textContent); } return [s.state.docs.length === n, ...r]; });
    ok('damaged and old files are explained', bad[0] && /damaged/.test(bad[1]) && /old \.doc/.test(bad[2]), bad);
  }],

  import: [async T => {
    const { ok, S, wait, html, paras } = T, png = fs.readFileSync(`${dir}/in/pic.png`).toString('base64');
    const md = '# Title\n\nSome **bold**, *italic*, `code` and a [link](https://example.org).\n\n- one\n- two\n  - nested\n\n1. first\n2. second\n\n> A quote\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```\nlet x = 1;\nlet y = 2;\n```\n\n![Pic](images/pic.png)\n\n![Gone](nix.png)\n';
    await S(async ([m, p]) => { const s = window.documentStudio; await s.openFiles([new File([m], 'note.md'), new File([Uint8Array.from(atob(p), c => c.charCodeAt(0))], 'pic.png', { type: 'image/png' })]); await s.editor.job; }, [md, png]); await wait(300);
    let h = await html(), f = await S(() => { const e = window.documentStudio.editor.flow; return { heads: [...document.querySelectorAll('.ol-row')].map(x => x.textContent), td: [...e.querySelectorAll('td')].map(x => x.textContent.trim()), img: e.querySelectorAll('img').length, lists: [...e.querySelectorAll('p')].filter(p => /num/.test(p.dataset.p || '')).map(p => p.textContent.trim()) }; });
    ok('Markdown: heading, list, table, picture', f.heads[0] === 'Title' && f.td.join() === 'A,B,1,2' && f.img === 1 && f.lists.length === 5, f); ok('Markdown: bold, italic, code, link', /&quot;b&quot;:1[^>]*>bold</.test(h) && /&quot;i&quot;:1[^>]*>italic</.test(h) && /Courier New[^>]*>code</.test(h) && h.includes('https://example.org'), h.slice(0, 1500));
    ok('missing picture is reported', await S(() => [...document.querySelectorAll('.toast')].some(x => /could not be found/.test(x.textContent))));
    const ex = await S(async () => { const s = window.documentStudio, r = {}; for (const k of ['html', 'md', 'txt']) { const o = await s.tools.buildExport(k), b = o.blob || o.data || o; r[k] = { type: typeof b, name: o.name, text: typeof b === 'string' ? b : new TextDecoder().decode(b instanceof Blob ? await b.arrayBuffer() : b) }; } return r; });
    fs.writeFileSync(`${dir}/note.html`, ex.html.text); fs.writeFileSync(`${dir}/note.txt`, ex.txt.text);
    ok('export HTML', /<h1[^>]*>Title<\/h1>/.test(ex.html.text) && /<ul>/.test(ex.html.text) && /<ol>/.test(ex.html.text) && /<table/.test(ex.html.text) && /src="data:image\/png/.test(ex.html.text), ex.html.text.slice(0, 300)); ok('export Markdown with pictures is a ZIP', ex.md.text.startsWith('PK') && ex.md.text.includes('images/image1.png'), [ex.md.name, ex.md.text.slice(0, 40)]); ok('export text', /Title[\s\S]*first[\s\S]*A\tB/.test(ex.txt.text), ex.txt.text);
    // Markdown → document → Markdown
    const rt = await S(async m => { const s = window.documentStudio; await s.openFile(new File([m], 'r.md')); await s.editor.job; const o = await s.tools.buildExport('md'), b = o.blob || o.data || o; return typeof b === 'string' ? b : new TextDecoder().decode(b instanceof Blob ? await b.arrayBuffer() : b); }, md.split('\n\n![Pic]')[0]);
    for (const x of ['# Title', '**bold**', '*italic*', '`code`', '[link](https://example.org)', '- one', '    - nested', '2. second', '> A quote', '| A | B |', 'let x = 1;\nlet y = 2;']) ok(`Markdown keeps ${JSON.stringify(x)}`, rt.includes(x), rt);
    const page = '<html><head><style>p{color:red}</style></head><body><h2>Web</h2><p style="text-align:center">Mid <b>dle</b><script>window.HACK=1</script></p><img src="x" onerror="window.HACK=1"><ul><li>x<ol><li>y</li></ol></li></ul><table><tr><td colspan="2">wide</td></tr><tr><td>a</td><td>b</td></tr></table><a href="javascript:window.HACK=1">bad</a></body></html>';
    await S(async x => { const s = window.documentStudio; await s.openFile(new File([x], 'p.html')); await s.editor.job; }, page); await wait(200); h = await html();
    ok('web page: centred, wide cell, nested list', /&quot;al&quot;:&quot;center/.test(h) && /colspan="2"/.test(h) && /&quot;lv&quot;:1/.test(h), h); ok('web page: no scripts', !/script|onerror/i.test(h) && !(await S(() => window.HACK)));
    await S(async () => { const s = window.documentStudio; await s.openFile(new File(['Line one\nLine <two>\n\nLine four'], 't.txt')); await s.editor.job; }); ok('plain text', (await paras()).join('|') === 'Line one|Line <two>||Line four', await paras());
    // Clipboard
    const word = await S(async () => { const s = window.documentStudio, d = s.tools.createNew({}); await d.ready; await s.editor.job; const e = s.editor; e.insertText('one two three'); const p = e.allParas()[0]; e.focus(); e.select({ p, o: 4 }, { p, o: 7 }); const dt = new DataTransfer(); document.activeElement.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true })); return dt.getData('text/plain'); });
    ok('copy one word', word === 'two', word);
    const paste = (types, before) => S(async ([ty, b]) => { const s = window.documentStudio, d = s.tools.createNew({}); await d.ready; await s.editor.job; const e = s.editor; e.focus(); if (b) e.insertText(b); const dt = new DataTransfer(); for (const [k, v] of Object.entries(ty)) dt.setData(k, v); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 250)); e.flush(); return d.html; }, [types, before]);
    h = await paste({ 'text/html': '<p class=MsoNormal><b>Word</b> text</p><p class=MsoListParagraph style="mso-list:l0 level1 lfo1"><![if !supportLists]>1.<![endif]>Item</p><p onclick="x()">c</p>', 'text/plain': 'x' }); ok('paste from Word', /&quot;b&quot;:1[^>]*>Word</.test(h) && !/onclick|Mso/.test(h), h);
    h = await paste({ 'text/plain': 'one\ntwo' }, 'zero '); ok('paste text', /zero /.test(h) && (h.match(/<p /g) || []).length === 2, h);
    h = await paste({ 'application/x-documentstudio': JSON.stringify({ doc: 'other', blocks: ['<p data-s="Normal" onclick="window.HACK=1"><img src="x" onerror="window.HACK=1"><span data-r="">safe</span><iframe src="javascript:1"></iframe></p>'], media: {}, lists: {}, styles: {} }) }); ok('faked clipboard data is cleaned', /safe/.test(h) && !/onerror|onclick|iframe/.test(h) && !(await S(() => window.HACK)), h);
    const cp = await S(async () => { const s = window.documentStudio, a = s.state.docs[0]; s.activate(a); await s.editor.job; const e = s.editor; e.focus(); e.selectAll(); const dt = new DataTransfer(); document.activeElement.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true })); const d = s.tools.createNew({}); await d.ready; await s.editor.job; s.editor.focus(); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 400)); s.editor.flush(); const x = q => new DOMParser().parseFromString(q.html, 'text/html').body; return [x(a).textContent, x(d).textContent, x(d).querySelectorAll('img').length, d.media.size, dt.getData('text/plain').slice(0, 5)]; });
    ok('copy into another document with picture', cp[0] === cp[1] && cp[2] === 1 && cp[3] === 1 && cp[4] === 'Title', cp);
    await T.out('pasted.docx', 'docx');
  }],

  review: [async T => {
    const { page, ok, S, wait, at, type, paras } = T, changes = () => S(() => window.documentStudio.editor.changes().map(c => [c.kind, c.text]));
    await T.fresh(); await type('The quick brown fox jumps.'); await at(0, 4, 0, 9); await page.keyboard.press('Control+Alt+m'); await wait(250); await type('Really quick?'); await T.accept(); await type('Ann'); await T.accept(); await wait(200);
    ok('comment card with the name', /Ann[\s\S]*Really quick\?/.test(await page.textContent('.cm-card')));
    await page.click('.cm-card .cm-foot button'); await type('Yes'); await page.click('.cm-reply .primary'); await wait(200); ok('reply', await S(() => Object.values(window.documentStudio.state.active.comments).length) === 2);
    await S(() => window.documentStudio.actions.track()); await at(0, 10, 0, 15); await type('red'); await wait(300); ok('typing over text is tracked', (await changes()).map(c => c.join(':')).join('|').match(/red/) && (await changes()).length === 2, await changes());
    await page.click('.cm-card:has-text("red") .cm-foot button:first-child'); await wait(200); ok('accept one', (await changes()).length === 1, await changes());
    await S(() => window.documentStudio.editor.resolveChanges(window.documentStudio.editor.changes(), false)); await wait(150); ok('reject deletion', /quick redbrown|quick brownred/.test((await paras())[0]), await paras());
    await T.out('review.docx', 'docx');
  }],

  layout: [async T => {
    const { page, ok, S, wait, type, key } = T;
    await T.fresh(); for (let i = 0; i < 12; i++) { await S(k => window.documentStudio.editor.insertText(`Paragraph ${k} ` + 'with words that fill the line and go on for a while. '.repeat(6)), i); await key('Enter'); }
    const one = await T.pages(); await S(() => window.documentStudio.state.active.change('Columns', d => d.setSection('*', { cols: 2 }))); await wait(300);
    await page.screenshot({ path: `${dir}/columns.png` }); ok('two columns', await T.pages() <= one + 1 && await S(() => { const x = [...window.documentStudio.editor.flow.querySelectorAll('span')].flatMap(p => [...p.getClientRects()].map(r => Math.round(r.left / 40))); return new Set(x).size >= 2; }), [one, await T.pages()]);
    await S(() => window.documentStudio.undo()); await wait(100);
    await S(() => { const e = window.documentStudio.editor; e.select({ p: e.allParas()[6], o: 0 }); e.insertBreak('section'); const d = window.documentStudio.state.active; d.change('Orientation', x => { const s = x.sections[1]; x.setSection(s.id, { w: s.h, h: s.w }); }); }); await wait(300);
    const sz = await S(() => window.documentStudio.editor.pager.pages.map(p => { const s = window.documentStudio.state.active.section(p.sec?.id || p.sec) || p.sec; return Math.round(s?.w || 0); })); ok('landscape section', new Set(sz).size === 2, sz);
    await S(() => window.documentStudio.state.active.change('Columns', d => d.setSection(d.sections[1].id, { cols: 2 }))); await wait(200); await T.out('sections.docx', 'docx'); await T.out('sections.pdf', 'pdf'); fs.writeFileSync(`${dir}/sections.pages`, String(await T.pages()));
    const pic = fs.readFileSync(`${dir}/in/pic.png`).toString('base64');
    await T.fresh(); await type('Before '); await S(async p => window.documentStudio.openFiles([new File([Uint8Array.from(atob(p), c => c.charCodeAt(0))], 'pic.png', { type: 'image/png' })]), pic); await wait(300);
    ok('picture is inserted and selected', await page.locator('.insp-sec textarea').count() === 1 && await S(() => window.documentStudio.editor.flow.querySelectorAll('img').length) === 1);
    await page.fill('.insp-sec textarea', 'A sun'); await page.locator('.insp-sec textarea').dispatchEvent('change'); await S(() => window.documentStudio.editor.updateImage({ wr: 'left' }, 'Text flow')); await wait(200); ok('picture description and text flow', /A sun/.test(await T.html()) && /&quot;wr&quot;:&quot;left/.test(await T.html()), await T.html());
    await S(async () => { const s = window.documentStudio, h = s.editor, e = h; h.select({ p: e.allParas()[0], o: 0 }); s.insertToc(e); }).catch(() => {}); await T.out('picture.docx', 'docx'); await T.out('picture.pdf', 'pdf');
    await page.evaluate(() => { window.PRINT = 0; }); await wait(50);
  }],

  templates: [async T => {
    const { ok, S, page } = T;
    for (const id of ['letter', 'report', 'invoice', 'minutes', 'essay', 'cancel', 'notice', 'application', 'contract', 'agenda', 'certificate']) { await T.fresh(id); ok(`${id}: unchanged, fits`, !(await S(() => window.documentStudio.state.active.dirty)) && await T.pages() <= 3); await T.out(`tpl-${id}.docx`, 'docx'); await T.out(`tpl-${id}.pdf`, 'pdf'); fs.writeFileSync(`${dir}/tpl-${id}.pages`, String(await T.pages())); }
    for (const d of ['office', 'plain', 'book', 'academic', 'modern', 'warm', 'bold']) { await S(x => window.documentStudio.actions.design(x), d); await page.waitForTimeout(60); } await S(() => window.documentStudio.actions.design('modern')); ok('designs', await S(() => window.documentStudio.state.active.dirty));
    await T.fresh('report'); await S(() => window.documentStudio.updateToc(window.documentStudio.editor)); ok('contents with page numbers', /Results\s*3|Results3/.test(await S(() => document.querySelector('.toc').textContent)), await S(() => document.querySelector('.toc').textContent));
  }],

  files: [async T => {
    const { page, ctx, ok, S, wait, type } = T;
    await T.fresh(); await type('Draft text');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]); await dl.saveAs(`${dir}/saved.docx`); ok('saves as .docx', /\.docx$/.test(dl.suggestedFilename()) && fs.readFileSync(`${dir}/saved.docx`).subarray(0, 2).toString() === 'PK', dl.suggestedFilename()); await wait(200); ok('no longer changed', !(await S(() => window.documentStudio.state.active.dirty)));
    await page.keyboard.press('Control+e'); await wait(250); const [pdf] = await Promise.all([page.waitForEvent('download'), T.accept()]); ok('exports a PDF', /\.pdf$/.test(pdf.suggestedFilename()), pdf.suggestedFilename());
    const p0 = page.waitForEvent('download', { timeout: 6000 }); await page.keyboard.press('Control+Alt+p'); ok('Ctrl+Alt+P saves a PDF', /\.pdf$/.test((await p0.catch(() => null))?.suggestedFilename() || ''));
    await S(() => window.documentStudio.editor.focus()); await type(' more'); await wait(3600);
    const p2 = await ctx.newPage(); await page.close({ runBeforeUnload: false }); await p2.goto(url); await p2.waitForSelector('.start-lost .recent'); ok('unsaved document is offered after a crash', true);
    ok('recent document is listed', await p2.waitForSelector('.start-recent:not(.start-lost) .recent').then(() => true));
    await p2.click('.start-lost .recent'); await p2.waitForTimeout(500); ok('draft comes back with its text', /more/.test(await p2.evaluate(() => window.documentStudio.editor.flow.textContent)) && await p2.evaluate(() => window.documentStudio.state.active.dirty));
    void p2.evaluate(() => { void window.documentStudio.closeDoc(window.documentStudio.state.active); }); await p2.waitForSelector('.backdrop.show .dialog'); ok('asks before closing', /Save changes/.test(await p2.textContent('.backdrop.show .dialog'))); await p2.click('.dlg-footer .btn:first-child'); await p2.waitForSelector('.start-recent .recent'); await p2.click('.start-recent .recent'); await p2.waitForTimeout(500); ok('recent file opens again', /Draft text/.test(await p2.evaluate(() => window.documentStudio.editor.flow.textContent)));
    await p2.goto(`${url}?new=invoice`); await p2.waitForSelector('.flow td'); ok('link ?new=invoice', true);
    await p2.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['# Dropped'], 'd.md')); document.querySelector('#viewerWrap').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }); await p2.waitForTimeout(600); ok('dropped file opens', /Dropped/.test(await p2.evaluate(() => window.documentStudio.editor.flow.textContent)));
  }],

  phone: [async T => {
    const { page, ok, S, wait } = T, wide = () => S(() => document.documentElement.scrollWidth - innerWidth);
    ok('start screen fits', await wide() <= 0, await wide()); await page.screenshot({ path: `${dir}/phone-start.png` });
    await T.load(`${dir}/in/report.docx`); await wait(300); ok('page fits the width', await wide() <= 0 && await S(() => { const r = window.documentStudio.editor.flow.querySelector('p').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })); await page.screenshot({ path: `${dir}/phone-doc.png` });
    await page.click('#menuBtn'); await wait(250); await page.screenshot({ path: `${dir}/phone-menu.png` }); ok('menu opens', await page.locator('.menu-item').count() > 3); await page.keyboard.press('Escape'); await wait(150);
    await S(() => window.documentStudio.actions.inspector('text')); await wait(350); ok('properties open as a sheet', await S(() => { const r = document.querySelector('#inspector').getBoundingClientRect(); return r.width > 300 && r.left >= 0 && r.bottom <= innerHeight + 1 && r.top < innerHeight - 100; })); await page.screenshot({ path: `${dir}/phone-props.png` });
    await page.mouse.click(180, 40); await wait(300); await S(() => window.documentStudio.actions.side('outline')); await wait(350); ok('outline opens as a sheet', await page.locator('.ol-row').first().isVisible()); await page.screenshot({ path: `${dir}/phone-side.png` });
    for (const x of ['newTool', 'tableTool', 'charTool', 'exportTool']) { await S(n => { void window.documentStudio.tools[n](); }, x); await wait(250); ok(`${x} fits`, await S(() => { const r = document.querySelector('.backdrop.show .dialog').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1; })); await page.keyboard.press('Escape'); await wait(220); }
  }, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }],

  offline: [async T => {
    const { page, ctx, ok, S, wait } = T;
    await S(async () => { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; }); await page.reload(); await page.waitForFunction(() => window.documentStudio && navigator.serviceWorker.controller);
    await ctx.setOffline(true); await page.reload(); await page.waitForSelector('.start-card'); await T.fresh('invoice'); await wait(200);
    ok('works without a connection, PDF and DOCX included', await S(async () => { const s = window.documentStudio, a = await s.tools.pdfBytes(), b = await s.writeDocx(s.state.active); await s.actions.design('academic'); const c = await s.tools.pdfBytes(); return a.length > 5000 && b.length > 3000 && c.length > 5000; }));
    await ctx.setOffline(false);
  }],
};

const only = process.env.SECTIONS?.split(',');
const queue = Object.entries(sections).filter(([n]) => !only || only.includes(n));
await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) { const [n, [fn, opts]] = queue.shift(); await section(n, fn, opts); } }));
await browser.close();
console.log(`\n${passed} passed, ${failed.length} failed${failed.length ? `:\n  ${failed.join('\n  ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
