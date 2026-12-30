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
  await m.locator('.rp-ui [data-bind="buyer.name"]').tap(); await wait(m, 500); if (shots) await m.screenshot({ path: `${shots}/phone.png` });
  ok('panel opens on a phone', await m.evaluate(() => document.body.classList.contains('insp-open') || !!document.querySelector('.inline-ed')));
  await m.context().close();
}
await Promise.all([desk, kinds, origin, numbers, einvoice, rest].map(f => f().catch(e => ok(f.name, false, e.stack.slice(0, 600)))));
await browser.close();
console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
