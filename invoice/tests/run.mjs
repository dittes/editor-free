// Works through the app like a person: typing on the page, items, undo, saving, reopening,
// contacts, phone layout, offline cache list. Usage: node invoice/tests/run.mjs [screenshotDir]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const url = process.env.URL_ || 'http://localhost:8765/invoice/', shots = process.argv[2];
// Headless Chromium needs a UTF-8 locale to keep umlauts in the names of downloads
const browser = await pw.chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
let n = 0, bad = 0;
const ok = (name, v, info = '') => { n++; if (!v) { bad++; console.log('✗', name, info); } };
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

async function open(opts = {}, lang = 'en') {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, ...opts });
  await ctx.addInitScript(l => { localStorage['editorfree.lang'] ??= l; delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const p = await ctx.newPage(); p.setDefaultTimeout(6000);
  p.on('pageerror', e => ok('no page error', false, e.stack));
  p.on('console', m => m.type() === 'error' && ok('no console error', false, m.text()));
  await p.goto(url); await p.waitForSelector('.start-card');
  return p;
}
const wait = (p, ms = 250) => p.waitForTimeout(ms);
const D = p => p.evaluate(() => JSON.parse(JSON.stringify({ ...invoiceStudio.state.active.data, sum: invoiceStudio.state.active.totals() })));
const field = async (p, bind, i = 0) => { await p.locator(`.rp-ui [data-bind$="${bind}"]`).nth(i).click(); await p.waitForSelector('.inline-ed'); };
const type = async (p, bind, text, i = 0) => { await field(p, bind, i); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type(text); await p.keyboard.press('Escape'); await wait(p, 120); };
const save = async p => { const [d] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+s')]); return { name: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()) }; };

// ─── From an empty invoice to a file ────────────────────────────────────────
async function desk() {
  const p = await open({}, 'de');
  await p.click('.start-card >> nth=0'); await p.click('.dlg-footer .primary'); await p.waitForSelector('.rp-ui [data-bind="buyer.name"]');
  for (const [b, v] of [['seller.name', 'Tischlerei Öztürk'], ['buyer.name', 'Müller GmbH'], ['buyer.street', 'Weg 1'], ['buyer.city', 'Köln']]) await type(p, b, v);
  await type(p, 'buyer.zip', '50667');
  await type(p, '.name"][data-bind^="item', 'Tisch');
  await type(p, '.qty', '2'); await type(p, '.price', '1.234,56');
  let d = await D(p);
  eq('typed on the page', [d.seller.name, d.buyer.name, d.buyer.zip, d.items[0].name, d.items[0].qty, d.items[0].price], ['Tischlerei Öztürk', 'Müller GmbH', '50667', 'Tisch', 2, 1234.56]);
  eq('sum', [d.sum.net, d.sum.vat, d.sum.gross], [246912, 46913, 293825]);
  // Panel
  await p.evaluate(() => invoiceStudio.actions.goTo({ sec: 'seller', bind: 'seller.street' }));
  await p.keyboard.type('Gasse 2'); await p.keyboard.press('Tab');
  await p.evaluate(() => invoiceStudio.actions.goTo({ sec: 'pay', bind: 'pay.iban' })); await p.keyboard.type('DE02 1203 0000 0000 2020 51'); await p.keyboard.press('Tab');
  await p.evaluate(() => invoiceStudio.state.active.change('x', d => { Object.assign(d.seller, { zip: '10115', city: 'Berlin', taxNo: '12/345/67890' }); })); await wait(p);
  ok('check says ready for ZUGFeRD', await p.locator('.chk-fmt.ok').count() === 1);
  // Items
  await p.keyboard.press('Escape'); await p.locator('body').press('Control+Enter'); await p.waitForSelector('.inline-ed'); await p.keyboard.type('Stuhl'); await p.keyboard.press('Escape'); await wait(p);
  eq('second item', (await D(p)).items.map(i => i.name), ['Tisch', 'Stuhl']);
  await p.keyboard.press('Control+d'); await wait(p); eq('duplicated', (await D(p)).items.length, 3);
  await p.keyboard.press('Alt+ArrowUp'); await p.keyboard.press('Delete'); await wait(p); eq('deleted', (await D(p)).items.map(i => i.name), ['Tisch', 'Stuhl']);
  await p.keyboard.press('Control+z'); await wait(p); eq('undo', (await D(p)).items.length, 3);
  await p.keyboard.press('Control+y'); await wait(p); eq('redo', (await D(p)).items.length, 2);
  await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z'); await wait(p);
  // Remove the empty chair, then VAT menu on the page
  await p.evaluate(() => { const s = invoiceStudio.state.active; s.change('x', d => { d.items = d.items.slice(0, 1); }); }); await wait(p);
  await p.locator('.rp-ui [data-bind$=".vat"]').first().click(); await p.locator('.menu-item', { hasText: '7' }).first().click(); await wait(p);
  eq('VAT from the menu', (await D(p)).items[0].vat, 7);
  await p.evaluate(() => { document.activeElement?.blur?.(); });
  const f = await save(p); ok('saved as PDF', f.name.endsWith('.pdf') && f.bytes.subarray(0, 5).toString() === '%PDF-', f.name);
  ok('e-invoice inside once complete', f.bytes.includes('GTS_PDFA1'));
  ok('not dirty after saving', !(await p.evaluate(() => invoiceStudio.state.active.dirty)));
  const before = await D(p);
  await p.evaluate(async b => { await invoiceStudio.openBytes(Uint8Array.from(atob(b), c => c.charCodeAt(0)), 'x.pdf'); }, f.bytes.toString('base64')); await wait(p);
  eq('own PDF opens again unchanged', await D(p), before); eq('its number is its own', await p.evaluate(() => invoiceStudio.findings(invoiceStudio.state.active).filter(i => /already used/.test(i.text)).length), 0);
  if (shots) await p.screenshot({ path: `${shots}/desk.png` });
  // The number was used, the next invoice counts on and has the company in it
  await p.evaluate(() => { void invoiceStudio.create({}); }); await wait(p, 400); d = await D(p);
  eq('next number', d.meta.number, before.meta.number.replace(/\d+$/, m => String(+m + 1).padStart(m.length, '0'))); eq('company remembered', [d.seller.name, d.seller.street, d.pay.iban.replace(/ /g, '')], ['Tischlerei Öztürk', 'Gasse 2', 'DE02120300000000202051']);
  // Recent list after a reload
  await wait(p, 1500); p.on('dialog', x => x.accept()); await p.reload(); await p.waitForSelector('.recent'); ok('recent documents', await p.locator('.recent').count() >= 2); await p.click('.recent >> nth=0'); await p.waitForSelector('.rp-ui');
  await p.context().close();
}

// ─── Kinds, contacts, templates, export dialog ──────────────────────────────
async function kinds() {
  const p = await open();
  await p.evaluate(() => { invoiceStudio.create({ kind: 'quote', sample: true }); }); await wait(p, 500);
  ok('a quote has no e-invoice menu', !(await p.evaluate(() => invoiceStudio.menus()[0][1].find(i => i.label === 'Export e-invoice').submenu.length)));
  await p.evaluate(() => { invoiceStudio.derive('invoice'); }); await wait(p, 400);
  let d = await D(p); eq('quote became an invoice', [d.kind, d.items.length, !!d.meta.due, d.meta.valid, d.meta.deliveryMode], ['invoice', 3, true, '', 'date']); ok('with the text of an invoice', /charge/.test(d.text.intro));
  const no = d.meta.number; await p.evaluate(() => { invoiceStudio.derive('credit'); }); await wait(p, 400); d = await D(p); eq('credit note refers to it', [d.kind, d.meta.refNo], ['credit', no]);
  // Contacts
  await p.evaluate(() => invoiceStudio.actions.goTo({ sec: 'buyer', bind: 'buyer.name' })); await p.locator('.insp-body button', { hasText: 'Save customer' }).click();
  await p.evaluate(() => { invoiceStudio.create({}); }); await wait(p, 300);
  await p.locator('#rail button').nth(2).click(); await p.locator('.book-use').first().click(); await wait(p); eq('customer from the list', (await D(p)).buyer.name, 'Muster & Söhne KG');
  await p.locator('.book-search input').fill('zzz'); eq('search', await p.locator('.book-use').count(), 0);
  const back = await p.evaluate(() => JSON.stringify(invoiceStudio.contacts.exportBook())); await p.evaluate(async b => { localStorage.removeItem('invoicestudio.customers'); await invoiceStudio.openBytes(new TextEncoder().encode(b), 'b.json'); }, back); eq('backup restores customers', await p.evaluate(() => invoiceStudio.contacts.customers().length), 1);
  // Language and template of the document
  await p.evaluate(() => { invoiceStudio.actions.setDocLang('de'); invoiceStudio.actions.setTemplate('bold'); }); await wait(p, 400); d = await D(p); ok('text follows the language', /Auftrag/.test(d.text.intro)); eq('template', d.style.template, 'bold');
  // Export: missing details lead to the field, then the file
  await p.keyboard.press('Control+e'); await p.waitForSelector('.exp-dialog'); await p.click('[data-fmt="xrechnung"]'); await wait(p); ok('export blocked', await p.locator('.exp-dialog .primary').isDisabled());
  await p.locator('.exp-issues .chk-item').first().click(); await wait(p, 400); ok('leads to the field', await p.evaluate(() => /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)));
  await p.evaluate(() => { invoiceStudio.create({ sample: true }); }); await wait(p, 400);
  for (const [fmt, start, ext] of [['xrechnung', '<?xml', '.xml'], ['zugferd', '%PDF-', '.pdf'], ['pdf', '%PDF-', '.pdf']]) {
    await p.keyboard.press('Control+e'); await p.click(`[data-fmt="${fmt}"]`); await p.waitForFunction(() => !document.querySelector('.exp-dialog .primary').disabled); 
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.exp-dialog .primary')]); const b = fs.readFileSync(await dl.path()); ok(`export ${fmt}`, b.subarray(0, 5).toString() === start && dl.suggestedFilename().endsWith(ext) && b.includes('factur-x') === (fmt === 'zugferd'), dl.suggestedFilename()); await wait(p, 300);
  }
  // Preview shows no helpers; menus open; dark mode
  await p.keyboard.press('Control+Shift+p'); await wait(p); eq('preview without helpers', await p.locator('.rp-ui button.rb').count(), 0); await p.keyboard.press('Escape'); await wait(p);   // the pages are drawn again
  // Dragging an item by its handle
  const box = i => p.locator('.rp-ui [data-bind$=".qty"]').nth(i).boundingBox(), first = (await D(p)).items[0].name;
  await p.mouse.move((await box(0)).x, (await box(0)).y + 4); await wait(p, 150); const g = await p.locator('.hov-grip').boundingBox().catch(() => null);
  ok('handle appears', !!g); if (g) { const to = await box(2); await p.mouse.move(g.x + 5, g.y + 5); await p.mouse.down(); await p.mouse.move(g.x + 5, to.y + 5, { steps: 6 }); await p.mouse.move(g.x + 5, to.y + 30, { steps: 4 }); await p.mouse.up(); await wait(p); eq('item dragged to the end', (await D(p)).items[2].name, first); }
  // Pages for many items, screen and PDF agree
  await p.evaluate(() => invoiceStudio.state.active.change('x', d => { d.items = Array.from({ length: 60 }, (_, i) => ({ ...d.items[0], id: `q${i}` })); })); await wait(p, 600);
  const pages = await p.locator('.rpage').count(); ok('several pages', pages > 2 && pages === (await p.evaluate(async () => (await invoiceStudio.output(invoiceStudio.state.active, 'pdf')).pages)), pages);
  await p.context().close();
}

// ─── Invoices of others and examples keep their origin ──────────────────────
async function origin() {
  const p = await open();
  await p.evaluate(async () => { const d = invoiceStudio.sampleData('invoice'); const x = invoiceStudio.toCii(d, 'en16931').replace(/<ram:GrandTotalAmount>[^<]*/, '<ram:GrandTotalAmount>1.00'); await invoiceStudio.openBytes(new TextEncoder().encode(x), 'Other.xml'); });
  await p.waitForSelector('.note-list'); await p.keyboard.press('Escape'); await wait(p, 1800);
  await p.reload(); await p.click('.recent >> nth=0'); await p.waitForSelector('.note-list'); ok('warning again from the recent list', /amounts differ/.test(await p.locator('.note-list').innerText())); await p.keyboard.press('Escape'); await wait(p, 400);
  const used = () => p.evaluate(() => invoiceStudio.contacts.exportBook());
  await save(p); eq('number of another company not counted', (await used()).numbers, []);
  await p.evaluate(() => { invoiceStudio.derive('invoice'); }); await wait(p, 400); const no = (await D(p)).meta.number;
  await save(p); eq('number of the copy counted', (await used()).numbers.map(x => x.key), [`invoice|${no}`]);
  await p.evaluate(() => { invoiceStudio.create({}); }); await wait(p, 300); ok('next number differs', (await D(p)).meta.number !== no);
  // An example from the recent list does not become the user's company
  await p.evaluate(() => { invoiceStudio.create({ sample: true }); }); await wait(p, 1800); p.on('dialog', x => x.accept()); await p.reload(); await p.click('.recent >> nth=0'); await p.waitForSelector('.rp-ui [data-bind="seller.name"]');
  await p.locator('.rp-ui .rb-area[data-bind="seller.name"]').click(); await wait(p); eq('footer leads to the panel', await p.evaluate(() => document.activeElement.dataset.bind), 'seller.name');
  await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('Test'); await p.keyboard.press('Tab'); await wait(p); eq('edited', (await D(p)).seller.name, 'Test'); eq('company stays empty', (await used()).company ?? null, null);
  await p.context().close();
}

// ─── Numbers count on from what you typed ───────────────────────────────────
async function numbers() {
  const p = await open(), y = new Date().getFullYear();
  const no = async () => (await D(p)).meta.number, plus = async () => { await p.click('.tab-add'); await p.click('.dlg-footer .primary'); await wait(p, 400); return no(); };
  const set = async (bind, v) => { await p.fill(`#inspector [data-bind="${bind}"]`, v); await p.keyboard.press('Tab'); await wait(p, 100); };
  await p.click('.start-card >> nth=0'); await p.click('.dlg-footer .primary'); await wait(p, 400);
  eq('first number', await no(), `INV-${y}-001`);
  await set('meta.number', `INV-${y}-500`); ok('panel names the next number', (await p.locator('.num-next').innerText()).endsWith('\u2011501'));
  eq('next invoice counts on without saving', await plus(), `INV-${y}-501`);
  // On the page, with the number still being typed when the next invoice is made
  await field(p, 'meta.number'); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('R-0099'); eq('own way of writing, typed on the page', await plus(), 'R-0100');
  await p.evaluate(() => { const s = invoiceStudio.state; s.docs[0].change('x', d => { d.buyer.name = 'A'; }); }); eq('finishing an older one does not turn the count back', await plus(), 'R-0101');
  // A corrected number is free again; undo takes the change back
  await set('meta.number', 'R-0200'); await set('meta.number', 'R-0150'); eq('correcting a typo', await plus(), 'R-0151');
  await set('meta.number', 'R-0900'); await p.keyboard.press('Escape'); await p.evaluate(() => { document.activeElement.blur(); invoiceStudio.undo(); }); await wait(p); eq('undo', [await no(), await plus()], ['R-0151', 'R-0152']);
  // Letters only cannot count, the row goes on
  await set('meta.number', 'ABC'); eq('letters only', await plus(), 'R-0152');
  // Other kinds have their own row
  await p.evaluate(() => { invoiceStudio.actions.setKind('quote'); }); await wait(p); eq('quote has its own row', await no(), `QU-${y}-001`); await p.evaluate(() => { invoiceStudio.actions.setKind('invoice'); }); await wait(p); eq('and back', await no(), 'R-0152');
  // Saved numbers stay used
  await save(p); await set('meta.number', 'R-0153'); await set('meta.number', 'R-0152'); ok('own saved number is no duplicate', !(await p.evaluate(() => invoiceStudio.findings(invoiceStudio.state.active).some(i => /already used/.test(i.text)))));
  await wait(p, 1500); p.on('dialog', x => x.accept()); await p.reload(); await p.waitForSelector('.recent');
  await p.click('.start-card >> nth=0'); await p.click('.dlg-footer .primary'); await wait(p, 400); eq('goes on after a reload', await no(), 'R-0153');
  // The dialog
  await p.click('.num-row .link-btn'); await p.waitForSelector('.num-dialog'); eq('dialog shows the next number', await p.inputValue('[data-next="invoice"]'), 'R-0154');
  await p.fill('[data-next="invoice"]', 'abc'); await p.click('.num-dialog .primary'); ok('a number needs a digit', await p.locator('.num-dialog .field-hint.bad').count() === 1);
  await p.fill('[data-next="invoice"]', '2025-07'); ok('preview', /2025-08|-01/.test(await p.locator('.num-dialog .field-hint').first().innerText()));
  await p.fill('[data-next="invoice"]', 'X-41'); if (shots) await p.screenshot({ path: `${shots}/numbers.png` }); await p.click('.num-dialog .primary'); await wait(p);
  eq('dialog sets the next number', [await plus(), await plus()], ['X-41', 'X-42']);
  await set('buyer.name', 'B').catch(() => {}); await type(p, 'buyer.name', 'B'); eq('and counts on', await plus(), 'X-43');
  // An example whose number you change counts too, an untouched one does not
  await p.evaluate(() => { invoiceStudio.create({ sample: true }); }); await wait(p, 400); await type(p, 'buyer.name', 'C'); eq('example does not count', await plus(), 'X-44');
  await p.evaluate(() => { invoiceStudio.create({ sample: true }); }); await wait(p, 400); await set('meta.number', 'X-70'); eq('changed example counts', await plus(), 'X-71');
  await p.evaluate(() => { localStorage.removeItem('invoicestudio.numbers'); invoiceStudio.create({ sample: true }); invoiceStudio.state.active.change('x', d => { d.meta.number = 'X-90'; }); invoiceStudio.undo(); }); eq('undone in an example: nothing counted', await p.evaluate(() => invoiceStudio.contacts.exportBook().numbers), []);
  eq('undo of the type keeps the number automatic', await p.evaluate(() => { const I = invoiceStudio; I.create({ kind: 'quote' }).change('x', d => { d.buyer.name = 'A'; }); I.actions.setKind('invoice'); I.actions.setKind('quote'); I.undo(); I.undo(); I.actions.setKind('credit'); return I.state.active.data.meta.number; }), `CN-${y}-001`);
  eq('new year', await p.evaluate(async () => { const { nextNumber: n } = await import('./js/doc.js'); return [n('RE-2026-057', { year: 2027 }), n('RE-2026-057', { year: 2027, restart: false }), n('2026/9', { year: 2026 }), n('R99', { year: 2027 })]; }), ['RE-2027-001', 'RE-2027-058', '2026/10', 'R100']);
  await p.context().close();
}

// ─── E-invoice is easy to find ──────────────────────────────────────────────
async function einvoice() {
  const p = await open({}, 'de');
  eq('start cards', await p.locator('.start-card strong', { hasText: 'E-Rechnung (' }).allInnerTexts(), ['E-Rechnung (ZUGFeRD)', 'E-Rechnung (XRechnung)']);
  await p.locator('.start-card', { hasText: 'XRechnung)' }).click(); await p.click('.dlg-footer .primary'); await wait(p, 500);
  eq('card sets the format', (await D(p)).eformat, 'xrechnung'); eq('panel open', await p.locator('[data-eformat="xrechnung"]').getAttribute('aria-checked'), 'true'); ok('asks for the Leitweg-ID', await p.locator('.insp-body [data-bind="meta.buyerRef"]').isVisible());
  ok('lists what is missing', await p.locator('.einv-status .chk-item').count() > 3); if (shots) await p.screenshot({ path: `${shots}/einvoice.png` });
  await p.evaluate(() => { invoiceStudio.create({ sample: true }); invoiceStudio.actions.goTo({ sec: 'einv' }); }); await wait(p, 500); ok('ready', await p.locator('.einv-status .chk-fmt.ok').count() === 1);
  await p.click('#toolbar [data-id="einvoice"]'); await p.waitForSelector('.exp-dialog'); eq('button opens ZUGFeRD', await p.locator('.exp-dialog .fmt-card[aria-checked="true"]').getAttribute('data-fmt'), 'zugferd'); await p.keyboard.press('Escape'); await wait(p, 250);
  await p.click('[data-eformat="xrechnung"]'); await p.locator('.insp-body .btn.primary').click(); await p.waitForSelector('.exp-dialog'); eq('choice carries over', await p.locator('.exp-dialog .fmt-card[aria-checked="true"]').getAttribute('data-fmt'), 'xrechnung'); await p.keyboard.press('Escape'); await wait(p, 250);
  await p.click('[data-eformat="pdf"]'); ok('Save without e-invoice when you want none', !(await save(p)).bytes.includes('factur-x')); await p.click('[data-eformat="zugferd"]'); ok('Save with it', (await save(p)).bytes.includes('factur-x'));
  await p.evaluate(() => { invoiceStudio.actions.setKind('quote'); }); await wait(p); ok('not for quotes', await p.locator('#toolbar [data-id="einvoice"]').isDisabled() && !(await p.locator('[data-sec="einv"]').count()));
  await p.context().close();
}

// ─── Hostile files, phone, service worker ───────────────────────────────────
async function rest() {
  const p = await open();
  await p.evaluate(async () => { const d = invoiceStudio.sampleData('invoice'); d.buyer.name = '<img src=x onerror="window.pwned=1">'; d.items[0].name = '"><script>window.pwned=1</script>'; d.logo = 'https://example.com/x.png'; d.style.accent = 'red"onload="1'; await invoiceStudio.openBytes(new TextEncoder().encode(JSON.stringify(d)), 'bad.json'); }); await wait(p, 600);
  ok('file contents stay text', !(await p.evaluate(() => window.pwned))); eq('no address as logo', (await D(p)).logo, '');
  const leit = await p.evaluate(async () => { const c = await import('./js/check.js'); return [c.leitwegOk('04011000-12345-03'), c.leitwegOk('04011000-12345-04'), c.ibanOk('DE02120300000000202051'), c.ibanOk('DE02120300000000202052')]; }); eq('check digits', leit, [true, false, true, false]);
  const giro = await p.evaluate(async () => { const g = await import('./js/giro.js'); return g.epcText.length ? g.epcText(invoiceStudio.sampleData('invoice'), new invoiceStudio.InvoiceDoc(invoiceStudio.sampleData('invoice')).totals()) : ''; }); ok('payment QR text', /^BCD\n002\n1\nSCT\nBYLADEM1001\nStudio Berger GmbH\nDE02120300000000202051\nEUR2658\.66\n/.test(giro), JSON.stringify(giro));
  const miss = await p.evaluate(async () => { const s = await (await fetch('sw.js')).text(), list = eval(s.match(/const CORE = (\[[\s\S]*?\]);/)[1]); const out = []; for (const u of list) if (!(await fetch(u)).ok) out.push(u); const used = performance.getEntriesByType('resource').map(r => r.name).filter(u => /\/invoice\/js\//.test(u)).map(u => u.replace(/.*\/invoice\//, '')); return [out, used.filter(u => !list.includes(u))]; }); eq('offline list complete', miss, [[], []]);
  await p.context().close();
  const m = await open({ ...pw.devices['iPhone 13'] });
  ok('start fits the phone', await m.evaluate(() => document.querySelector('#start').scrollWidth <= innerWidth));
  await m.evaluate(() => { invoiceStudio.create({ sample: true }); }); await wait(m, 700);
  ok('a phone starts with the form', await m.locator('.m-row').count() > 1); await m.locator('[data-view=page]').tap(); await wait(m, 300);
  await m.locator('.rp-ui [data-bind="buyer.name"]').tap(); await wait(m, 500); if (shots) await m.screenshot({ path: `${shots}/phone.png` });
  ok('a field of the page opens large on a phone', await m.evaluate(() => !!document.querySelector('.dock .inline-ed')));
  await m.context().close();
}
// ─── Overview, payments, reminders ──────────────────────────────────────────
async function overview() {
  const p = await open();
  await p.evaluate(() => { invoiceStudio.create({ sample: true }); }); await wait(p, 300); await save(p);
  eq('examples stay out of the overview', await p.evaluate(() => invoiceStudio.ledger.entries().length), 0);
  const make = (no, price, due) => p.evaluate(([no, price, due]) => { const I = invoiceStudio, doc = I.create({}); doc.change('x', d => { Object.assign(d.seller, { name: 'Me', street: 'S 1', zip: '1', city: 'B', taxNo: '1' }); d.pay.iban = 'DE02120300000000202051'; Object.assign(d.buyer, { name: 'Ann & Co', street: 'Way 1', zip: '2', city: 'C' }); Object.assign(d.meta, { number: no, due }); Object.assign(d.items[0], { name: 'Work', price, vat: 19 }); }); return doc.data.docId; }, [no, price, due]);
  const a = await make('A-1', 100, '2020-01-31'); await save(p); await make('A-2', 200, '2099-01-31'); await save(p); await save(p);
  await p.click('#toolbar [data-id="overview"]'); await p.waitForSelector('.ov-row');
  const states = () => p.$$eval('.ov-row', r => r.map(x => [x.querySelector('strong').textContent, x.dataset.status]));
  eq('saved invoices are listed once', (await states()).sort(), [['A-1', 'overdue'], ['A-2', 'open']]);
  ok('sums', /357\.00/.test(await p.locator('.ov-total').innerText()), await p.locator('.ov-total').innerText());
  const row = no => p.locator('.ov-row', { hasText: no });
  await row('A-2').locator('.ov-pay').click(); await p.locator('.pay-dialog input').nth(1).fill('38'); await p.locator('.pay-dialog .primary').click(); await wait(p, 300);
  ok('part payment', /200\.00 open/.test(await row('A-2').innerText()), await row('A-2').innerText());
  await row('A-2').locator('.ov-pay').click(); await p.locator('.pay-dialog .primary').click(); await wait(p, 300); eq('paid ones leave the list', await states(), [['A-1', 'overdue']]);
  const [csv] = await Promise.all([p.waitForEvent('download'), p.click('.ov-csv')]); ok('table for a spreadsheet', /Invoice,A-1,.*,2020-01-31,Ann & Co,100\.00,19\.00,119\.00,119\.00,EUR,Overdue/.test(fs.readFileSync(await csv.path(), 'utf8')));
  await row('A-1').locator('.ov-act .icon-btn').click(); await p.locator('.menu-item', { hasText: 'reminder' }).click(); await wait(p, 600);
  let d = await D(p); eq('reminder', [d.kind, d.level, d.meta.refNo, d.sum.gross, d.buyer.city, d.meta.number], ['reminder', 1, 'A-1', 11900, 'C', '']);
  ok('no e-invoice for a reminder', await p.locator('#toolbar [data-id="einvoice"]').isDisabled());
  const page = await p.locator('.rpage').innerText().catch(() => ''); void page;
  ok('page of the reminder', await p.evaluate(() => { const x = [...document.querySelectorAll('.rpage text')].map(n => n.textContent).join(' '); return /Payment reminder/.test(x) && /Pay by/.test(x) && !/Qty|VAT 0/.test(x) && /DE02/.test(x); }));
  const f = await save(p); ok('reminder saved', /^Payment reminder A-1/.test(f.name), f.name);
  eq('reminder noted', await p.evaluate(id => invoiceStudio.ledger.entry(id).reminders.map(r => r.level), a), [1]);
  await p.evaluate(async b => { await invoiceStudio.openBytes(Uint8Array.from(atob(b), c => c.charCodeAt(0)), 'x.pdf'); }, f.bytes.toString('base64')); await wait(p, 300); eq('reminder opens again', (await D(p)).kind, 'reminder');
  // Next level, credit note, backup into an empty browser
  await p.evaluate(id => { const I = invoiceStudio; I.remind(I.ledger.overview().find(e => e.id === id)); }, a); await wait(p, 300); eq('second level without the file', [(await D(p)).level, (await D(p)).buyer.name], [2, 'Ann & Co']);
  eq('a full credit note settles the invoice', await p.evaluate(id => { const I = invoiceStudio, d = I.blankData('credit'); Object.assign(d.meta, { number: 'C-1', refNo: 'A-1' }); Object.assign(d.items[0], { name: 'x', price: 100, vat: 19 }); I.ledger.record(new I.InvoiceDoc(d)); return I.ledger.overview().find(e => e.id === id).status; }, a), 'cancelled');
  eq('no reminder for a settled invoice', await p.evaluate(async id => { const I = invoiceStudio, n = I.state.docs.length; I.addDoc(new I.InvoiceDoc(await I.ledger.entry(id) && { ...I.blankData('invoice'), docId: id })); const r = I.remindActive(); const more = I.state.docs.length - n; I.state.active.dirty = false; await I.closeDoc(I.state.active, { force: true }); return [r, more]; }, a), [null, 1]);
  eq('reminders of an invoice made from an imported quote are noted', await p.evaluate(() => { const I = invoiceStudio, d = I.blankData('invoice'); Object.assign(d.meta, { number: 'Q-1', due: '2020-01-31' }); Object.assign(d.items[0], { name: 'x', price: 10 }); d.origin = { type: 'import', name: 'q', notes: [], derived: true }; const doc = new I.InvoiceDoc(d), id = doc.data.docId; I.ledger.record(doc); const levels = []; for (let i = 0; i < 2; i++) { const r = I.remind(I.ledger.overview().find(e => e.id === id), doc.data); levels.push(r.data.level); I.ledger.record(r); r.dirty = false; } const n = I.ledger.entry(id).reminders.length; I.ledger.remove(id); return [levels, n]; }), [[1, 2], 2]);
  const [bk] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => { void invoiceStudio.actions.saveBook(); })]), json = fs.readFileSync(await bk.path(), 'utf8');
  await p.context().close();
  const q = await open(); await q.evaluate(async s => { await invoiceStudio.openBytes(new TextEncoder().encode(s), 'b.json'); }, json); await wait(q, 300);
  eq('backup brings the overview back', await q.evaluate(() => invoiceStudio.ledger.entries().length), 3);
  await q.evaluate(() => { void invoiceStudio.openOverview(); }); await q.locator('.ov-tools .segmented button').last().click(); await q.locator('.ov-row', { hasText: 'A-2' }).locator('.ov-main').click(); await wait(q, 600); eq('and the documents', (await D(q)).meta.number, 'A-2');
  ok('hostile entries do no harm', await q.evaluate(async () => { localStorage['invoicestudio.ledger'] = JSON.stringify([null, 5, { id: 'x' }, { id: 'abcd', kind: 'invoice', no: '=1+1', buyer: '<img src=x onerror="window.pwned=1">', gross: 'x', payments: 3 }]); void invoiceStudio.openOverview(); await new Promise(r => setTimeout(r, 300)); return invoiceStudio.ledger.entries().length === 1 && !window.pwned && invoiceStudio.ledger.toCsv(invoiceStudio.ledger.overview(), { heads: ['a'], words: {} }).includes("'=1+1"); }));
  await q.context().close();
}
// ─── Repeating invoices ─────────────────────────────────────────────────────
async function repeating() {
  const p = await open(), iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // The logic: dates, texts, calendar
  const r = await p.evaluate(async () => {
    const R = await import('./js/repeat.js'), T = [
      ['Wartung Januar 2027', '2027-01-31', '2027-02-28', 'month'], ['01.01.2027 bis 31.01.2027', '2027-01-31', '2027-02-28', 'month'], ['1. bis 31. Januar 2027', '2027-01-01', '2027-02-01', 'month'],
      ['1st to 31st January 2027, for A-2027-01-003', '2027-01-01', '2027-02-01', 'month'], ['Dezember 2026', '2026-12-01', '2027-01-01', 'month'], ['Januar bis März 2027', '2027-01-01', '2027-04-01', 'month'], ['Q4 2026 / 4. Quartal 2026', '2026-10-01', '2027-01-01', 'month'],
      ['za styczeń 2027, od 1 stycznia 2027', '2027-01-01', '2027-02-01', 'month'], ['leden 2027, 1. 1. 2027', '2027-01-01', '2027-02-01', 'month'], ['enero de 2027', '2027-01-01', '2027-02-01', 'month'], ['01/2027, 2027-01-05', '2027-01-05', '2027-02-05', 'month'],
      ['Hosting 2027, Lizenz 2026/27', '2027-01-01', '2028-01-01', 'year'], ['Hosting 2027', '2027-01-01', '2027-02-01', 'month'], ['11.01.2027 – 17.01.2027', '2027-01-11', '2027-01-18', 'week']];
    const e = { id: 'abcd1234', unit: 'month', every: 1, first: '2027-01-31', n: 0, left: null, until: '' };
    return { texts: T.map(([s, a, b, unit]) => R.shiftText(s, a, b, { lang: 'de', unit }).text), dates: [R.dates(e, 4), R.dates({ ...e, first: '2027-01-30', left: 3 }, 9), R.dates({ ...e, unit: 'week', every: 2, until: '2027-02-28' }, 9)], ics: R.toIcs({ ...e, left: 3 }, { title: 'A; b', text: 'x' }) };
  });
  eq('months and dates in texts move on', r.texts, ['Wartung Februar 2027', '01.02.2027 bis 28.02.2027', '1. bis 28. Februar 2027', '1st to 28th February 2027, for A-2027-01-003', 'Januar 2027', 'April bis Juni 2027', 'Q1 2027 / 1. Quartal 2027', 'za luty 2027, od 1 lutego 2027', 'únor 2027, 1. 2. 2027', 'febrero de 2027', '02/2027, 2027-02-05', 'Hosting 2028, Lizenz 2027/28', 'Hosting 2027', '18.01.2027 – 24.01.2027']);
  eq('dates of a series', r.dates, [['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'], ['2027-01-30', '2027-02-28', '2027-03-30'], ['2027-01-31', '2027-02-14', '2027-02-28']]);
  ok('calendar entry', /RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-1;COUNT=3\r\nSUMMARY:A\\; b/.test(r.ics), r.ics);
  // Like a person: an invoice of two months ago, repeated every month
  const now = new Date(), back = n => new Date(now.getFullYear(), now.getMonth() - n, 1), name = d => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), start = iso(back(2));
  await p.evaluate(([date, text]) => { const I = invoiceStudio; I.create({}).change('x', d => { Object.assign(d.seller, { name: 'Me', street: 'S 1', zip: '1', city: 'B', taxNo: '1' }); d.pay.iban = 'DE02120300000000202051'; Object.assign(d.buyer, { name: 'Ann & Co', street: 'W', zip: '2', city: 'C' }); Object.assign(d.items[0], { name: text, price: 50, vat: 19 }); Object.assign(d.meta, { number: 'R-7', date, delivery: date, due: date }); d.paid = 10; }); }, [start, `Service ${name(back(2))}`]);
  await wait(p); await save(p);
  await p.locator('#menubar .menubar-item', { hasText: 'Document' }).click(); await p.locator('.menu-item', { hasText: 'Repeat this invoice' }).click(); await p.waitForSelector('.rp-dialog');
  ok('the preview names the new month', (await p.locator('.rp-preview').innerText()).includes(`Service`) || (await p.locator('.rp-preview').innerText()).includes('→'), await p.locator('.rp-preview').innerText());
  await p.locator('.rp-dialog input[type=date]').first().fill(''); await p.locator('.rp-dialog .primary').click(); ok('a date is needed', await p.locator('.rp-preview.bad').count() === 1);
  await p.locator('.rp-dialog input[type=date]').first().fill(iso(back(1))); if (shots) await p.screenshot({ path: `${shots}/repeat.png` });
  await p.locator('.rp-dialog .primary').click(); await wait(p, 400); ok('saving a series does not change the invoice', !(await p.evaluate(() => invoiceStudio.state.active.dirty)));
  const series = (await D(p)).series; ok('the invoice knows its series', /^\w{8}$/.test(series));
  p.on('dialog', x => x.accept()); await wait(p, 1400); await p.reload(); await p.waitForSelector('.start-due.repeat'); eq('the start screen reminds', await p.locator('.start-due.repeat strong').innerText(), '2 repeating invoices are due');
  await p.click('.start-due.repeat'); await p.waitForSelector('.rp-row'); ok('the list', /Ann & Co\s+Every month/.test(await p.locator('.rp-row').innerText()), await p.locator('.rp-row').innerText()); if (shots) await p.screenshot({ path: `${shots}/repeats.png` });
  await p.click('.rp-all'); await p.waitForFunction(() => invoiceStudio.state.docs.length === 2); await wait(p, 400);
  const made = await p.evaluate(() => invoiceStudio.state.docs.map(x => x.data)), today = iso(now);
  eq('two invoices with new numbers and months', made.map(d => [d.meta.number, d.items[0].name, d.meta.date, d.meta.delivery, d.meta.due, d.paid, d.series]), [1, 0].map((k, i) => [`R-${8 + i}`, `Service ${name(back(k))}`, today, iso(back(k)), today, 0, series]));
  ok('nothing is due twice', await p.evaluate(async () => !(await import('./js/repeat.js')).dueList().length));
  // Made late: the next one still counts from the planned day, and the calendar from the first date
  eq('a late invoice as the pattern', await p.evaluate(async () => {
    const R = await import('./js/repeat.js'), d = invoiceStudio.blankData('invoice'), e = { id: 'abcd', unit: 'month', every: 1, first: '2026-11-20', shift: true }; Object.assign(d.meta, { date: '2026-11-20', delivery: '2026-11-20', due: '2026-12-04' }); d.items[0].name = 'Service November 2026';
    const a = R.invoiceFor(d, e, '2026-12-20', { now: '2027-01-10' }).data, b = R.invoiceFor(a, e, '2027-01-20', { now: '2027-01-20' }).data; return [a, b].map(x => [x.items[0].name, x.meta.date, x.meta.delivery, x.meta.due]);
  }), [['Service December 2026', '2027-01-10', '2026-12-20', '2027-01-24'], ['Service January 2027', '2027-01-20', '2027-01-20', '2027-02-03']]);
  ok('calendar after February', await p.evaluate(async () => /DTSTART;VALUE=DATE:20270228[^]*BYMONTHDAY=28,29,30;BYSETPOS=-1/.test((await import('./js/repeat.js')).toIcs({ id: 'abcd', unit: 'month', every: 1, first: '2027-01-30', n: 1, left: null, until: '' }, { title: 'x', text: 'x' }))));
  ok('an invoice that could not be stored stays due', await p.evaluate(async id => {
    const R = await import('./js/repeat.js'), put = IDBObjectStore.prototype.put, before = R.repeatOf(id).n, n = invoiceStudio.state.docs.length; IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };
    try { void invoiceStudio.actions.repeats(); await new Promise(r => setTimeout(r, 200)); document.querySelector('.rp-make').click(); await new Promise(r => setTimeout(r, 900)); return R.repeatOf(id).n === before && invoiceStudio.state.docs.length === n + 1; }
    finally { IDBObjectStore.prototype.put = put; void invoiceStudio.closeDoc(invoiceStudio.state.active, { force: true }); await new Promise(r => setTimeout(r, 300)); }
  }, series));
  // Change the price in the newest one and repeat again: the next one follows it, and keeps its place
  await p.evaluate(() => { invoiceStudio.state.active.change('x', d => { d.items[0].price = 60; }); void invoiceStudio.actions.repeatInvoice(); }); await p.waitForSelector('.rp-dialog'); await p.locator('.rp-dialog .primary').click(); await wait(p, 400);
  await p.evaluate(() => { void invoiceStudio.actions.repeats(); }); await p.waitForSelector('.rp-row'); eq('still one series', await p.locator('.rp-row').count(), 1); ok('new amount', /71\.40/.test(await p.locator('.rp-row').innerText()));
  const menu = async text => { await p.locator('.rp-row .icon-btn').click(); await p.locator('.menu-item', { hasText: text }).click(); await wait(p, 200); };
  await menu('Pause'); eq('paused', [await p.locator('.rp-row .ov-badge').innerText(), await p.locator('.rp-make').count()], ['Paused', 0]); await menu('Continue');
  const next = () => p.evaluate(async id => { const R = await import('./js/repeat.js'); return R.nextDate(R.repeatOf(id)); }, series), a = await next(); await menu('Skip'); ok('one skipped', await next() > a);
  const [ics] = await Promise.all([p.waitForEvent('download'), menu('calendar')]); ok('calendar file', ics.suggestedFilename().endsWith('.ics') && /BEGIN:VEVENT/.test(fs.readFileSync(await ics.path(), 'utf8')));
  await menu('Delete'); eq('deleted', await p.locator('.rp-row').count(), 0); await p.locator('.toast button', { hasText: 'Undo' }).first().click(); await wait(p, 300); eq('and back', await p.locator('.rp-row').count(), 1); await p.keyboard.press('Escape');
  const [bk] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => { void invoiceStudio.actions.saveBook(); })]), json = fs.readFileSync(await bk.path(), 'utf8');
  // A browser that stores nothing says so and keeps no half series
  ok('a full storage is told', await p.evaluate(async () => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; const R = await import('./js/repeat.js'); try { await R.save({ id: 'zzzz', unit: 'month', every: 1, first: '2027-01-01' }, invoiceStudio.state.active.data); return false; } catch { return !R.repeatOf('zzzz'); } finally { IDBObjectStore.prototype.put = put; } }));
  await p.context().close();
  const q = await open(); await q.evaluate(async s => { await invoiceStudio.openBytes(new TextEncoder().encode(s), 'b.json'); }, json); await wait(q, 300);
  await q.evaluate(() => { void invoiceStudio.actions.repeats(); }); await q.click('.rp-make'); await q.waitForFunction(() => invoiceStudio.state.docs.length === 1); eq('a backup brings them back', [(await D(q)).buyer.name, (await D(q)).items[0].price], ['Ann & Co', 60]);
  await q.context().close();
}

// ─── Poland and Belgium ─────────────────────────────────────────────────────
async function abroad() {
  const p = await open({}, 'pl');
  eq('the format of the own country comes first', await p.locator('.start-card strong', { hasText: /KSeF \(|ZUGFeRD/ }).first().innerText(), 'Faktura KSeF (Polska)');
  await p.locator('.start-card', { hasText: 'KSeF (' }).click(); await p.click('.dlg-footer .primary'); await wait(p, 500);
  let d = await D(p); eq('a Polish invoice', [d.seller.country, d.buyer.country, d.currency, d.eformat, d.items[0].vat], ['PL', 'PL', 'PLN', 'ksef', 23]);
  await p.evaluate(() => { document.activeElement?.blur?.(); invoiceStudio.state.active.change('x', d => { d.seller.vatId = '5251234560'; }); invoiceStudio.actions.goTo({ sec: 'seller', bind: 'seller.country' }); }); await p.locator('.insp-body [data-bind="seller.country"]').selectOption('BE'); await wait(p);
  d = await D(p); eq('the country brings currency, rate and format', [d.currency, d.eformat, d.items[0].vat], ['EUR', 'peppol', 21]);
  for (const [fmt, lang, re] of [['ksef', 'pl', /<Faktura xmlns="http:\/\/crd\.gov\.pl\/wzor\/2025\/06\/25\/13775\/"/], ['peppol', 'nl', /urn:fdc:peppol\.eu:2017:poacc:billing:3\.0/]]) {
    await p.evaluate(([format, lang]) => { invoiceStudio.create({ sample: true, format, lang }); }, [fmt, lang]); await wait(p, 500);
    ok(`${fmt}: nothing is missing in the example`, !(await p.evaluate(f => invoiceStudio.blockers(invoiceStudio.findings(invoiceStudio.state.active), f).length, fmt)));
    await p.keyboard.press('Escape'); await p.keyboard.press('Control+e'); await p.waitForFunction(() => { const b = document.querySelector('.exp-dialog .primary'); return b && !b.disabled; }); ok(`${fmt}: says what to do next`, await p.locator('.exp-next').isVisible()); if (shots) await p.screenshot({ path: `${shots}/export-${fmt}.png` });
    const want = await D(p), [dl] = await Promise.all([p.waitForEvent('download'), p.click('.exp-dialog .primary')]), xml = fs.readFileSync(await dl.path(), 'utf8'); ok(`${fmt}: file`, re.test(xml) && dl.suggestedFilename().endsWith('.xml')); if (fmt === 'peppol') ok('page inside', /EmbeddedDocumentBinaryObject[^>]+application\/pdf/.test(xml));
    await p.evaluate(async x => { await invoiceStudio.openBytes(new TextEncoder().encode(x), 'a.xml'); }, xml); await wait(p, 400); if (await p.locator('.note-list').count()) await p.keyboard.press('Escape'); await wait(p); const got = await D(p);
    eq(`${fmt}: opens again`, [got.sum.gross, got.buyer.name, got.meta.number, got.seller.vatId, got.eformat], [want.sum.gross, want.buyer.name, want.meta.number, want.seller.vatId, fmt]);
  }
  eq('check digits', await p.evaluate(async () => { const i = await import('./js/ids.js'); return [i.nipOk('5251234560'), i.nipOk('5251234561'), i.beOk('0123456749'), i.beOk('0123456740'), i.peppolOk('0208:0123456740'), i.ksefNoOk('5251234560-20270115-0100A0C1D2E3-5F'), i.ksefNoOk('5251234560-20271315-0100A0C1D2E3-5F')]; }), [true, false, true, false, false, true, false]);
  eq('wrong numbers stop the export', await p.evaluate(() => { const I = invoiceStudio, f = (format, fn) => { const d = I.sampleData('invoice', { format }); fn(d); return I.blockers(I.findings(new I.InvoiceDoc(d)), format).length; }; return [f('ksef', d => { d.seller.vatId = 'PL5251234561'; }), f('ksef', d => { d.items[0].vat = 19; }), f('peppol', d => { d.buyer.vatId = 'BE0412589690'; }) > 0]; }), [1, 1, true]);
  // The KSeF number goes into the credit note
  await p.evaluate(() => { const I = invoiceStudio; I.create({ sample: true, format: 'ksef' }); I.state.active.change('x', d => { d.meta.ksefNo = '5251234560-20270115-0100A0C1D2E3-5F'; }); I.derive('credit'); }); await wait(p, 400); d = await D(p); eq('credit note names the KSeF number', [d.meta.ksefNo, d.meta.refKsef], ['', '5251234560-20270115-0100A0C1D2E3-5F']);
  await p.context().close();
}

await Promise.all([desk, overview, kinds, origin, numbers, einvoice, rest, repeating, abroad].filter(f => !process.env.ONLY || process.env.ONLY.split(',').includes(f.name)).map(f => f().catch(e => ok(f.name, false, e.stack.slice(0, 600)))));
await browser.close();
console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
