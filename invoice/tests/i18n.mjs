// Opens the menus, dialogs, panels and messages in each language; window.__missingStrings()
// has to stay empty and the console clean. Usage: node invoice/tests/i18n.mjs [screenshotDir]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const url = process.env.URL_ || 'http://localhost:8765/invoice/', shots = process.argv[2];
const browser = await pw.chromium.launch();
let fail = 0;

async function check(lang) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.stack));
  await page.goto(url); await page.waitForSelector('.start-card');
  const wait = ms => page.waitForTimeout(ms), shot = n => shots && page.screenshot({ path: `${shots}/${lang}-${n}.png` });
  const esc = async () => { await page.keyboard.press('Escape'); await wait(250); };
  await shot('start');
  await page.click('.start-card >> nth=0'); await wait(400); await shot('new'); await esc();
  // Everything that can be missing or wrong
  await page.evaluate(async () => {
    const I = invoiceStudio, y = new Date().getFullYear(), nap = ms => new Promise(r => setTimeout(r, ms));
    I.create({ kind: 'invoice' }); await nap(200);
    const seen = async fn => { I.state.active.change('Edit text', fn); await nap(90); };
    await seen(d => { d.seller.vatId = 'DE1'; d.buyer.vatId = 'x'; d.pay.iban = 'DE00'; d.pay.bic = '1'; d.meta.due = '2020-01-01'; d.meta.deliveryMode = 'none'; d.meta.date = ''; d.meta.number = ''; d.items[0].qty = 0; d.discount = { type: 'amount', value: 9 }; d.meta.buyerRef = '04011000-12345-99'; d.items[0].name = '漢'; });
    await seen(d => { d.items[0].qty = 1; d.items[0].vat = 0; d.items.push({ ...d.items[0], id: 'zz' }); d.meta.deliveryMode = 'period'; d.meta.from = `${y}-02-02`; d.meta.to = `${y}-01-01`; d.taxMode = 'intra'; d.paid = 99; d.meta.due = ''; });
    await seen(d => { d.taxMode = 'export'; d.items.length = 0; }); await seen(d => { d.taxMode = 'exempt'; }); await seen(d => { d.taxMode = 'reverse'; });
    I.state.active.savedSnap = I.state.active.snapshot(); I.state.active.dirty = false;
    I.create({ sample: true, kind: 'credit' }); await nap(250);
    await seen(d => { d.meta.refNo = ''; });
    I.derive('credit'); I.create({ sample: true, kind: 'quote' }); await nap(200); I.derive('invoice'); await nap(200); I.create({ sample: true });
  });
  await wait(500); await shot('doc');
  for (const [i, h] of (await page.locator('.acc-head').all()).entries()) { if (await h.getAttribute('aria-expanded') !== 'true') await h.click().catch(() => {}); await wait(120); await shot(`panel-${i}`); }
  await page.evaluate(async () => {
    const I = invoiceStudio, nap = ms => new Promise(r => setTimeout(r, ms)), a = I.actions, id = () => I.state.active.data.items[0].id;
    for (const m of ['small', 'reverse', 'intra', 'export', 'exempt', 'standard']) { I.state.active.change('Change VAT', d => { d.taxMode = m; }); a.goTo({ sec: 'tax', bind: 'taxMode' }); await nap(40); }
    for (const m of ['cash', 'online', 'transfer']) { I.state.active.change('Edit text', d => { d.pay.means = m; }); a.goTo({ sec: 'pay' }); await nap(40); }
    for (const m of ['period', 'none', 'date']) { I.state.active.change('Edit text', d => { d.meta.deliveryMode = m; }); a.goTo({ sec: 'doc' }); await nap(40); }
    a.addItem(); await nap(120); a.duplicateItem(id()); a.moveItem(id(), 1); a.deleteItem(id()); a.setTemplate('modern'); a.setKind('quote'); a.setKind('credit'); a.setKind('invoice'); a.setDocLang('es');
    a.goTo({ sec: 'item', bind: `item.${id()}.price` }); await nap(80);
    const c = document.createElement('canvas'); c.width = 60; c.height = 30; const blob = await new Promise(r => c.toBlob(r));
    await I.openFiles([new File([blob], 'a.png', { type: 'image/png' })]); await nap(200);
    await I.openFiles([new File(['x'], 'b.png', { type: 'image/png' }), new File(['x'], 'a.pdf'), new File(['%PDF-1.4 x'], 'a.pdf'), new File(['{'], 'a.json'), new File(['{}'], 'b.json'), new File(['<a/>'], 'a.xml'), new File(['<CrossIndustryDocument/>'], 'b.xml'), new File(['<a'], 'c.xml')]);
  });
  await shot('design');
  await page.evaluate(() => { const I = invoiceStudio; I.actions.goTo({ sec: 'einv' }); }); await wait(150); await page.click('[data-eformat="pdf"]'); await wait(80); await page.click('[data-eformat="xrechnung"]'); await wait(150); await shot('einvoice');
  await page.evaluate(() => { void invoiceStudio.actions.editNumbers(); }); await wait(300); await page.fill('[data-next="quote"]', 'x'); await page.evaluate(() => invoiceStudio.contacts.setNext('credit', 'K1')); await shot('numbers'); await page.fill('[data-next="quote"]', '1'); await page.evaluate(() => { localStorage['invoicestudio.numbers'] = JSON.stringify([{ key: 'invoice|Z9', id: 'other' }]); const n = document.querySelector('[data-next="invoice"]'); n.value = 'Z9'; n.dispatchEvent(new Event('input')); }); await page.evaluate(() => document.querySelector('.num-dialog .primary').click()); await wait(300);
  // Overview with every status, its menus, the payment dialog and a reminder
  await page.evaluate(async () => {
    const I = invoiceStudio, day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
    const put = (kind, number, due, more = {}) => { const d = I.sampleData(kind); d.docId = `e${number}xxx`; Object.assign(d.meta, { number, due, valid: due, date: day(-500), ...more }); I.ledger.record(new I.InvoiceDoc(d)); return I.ledger.entry(d.docId); };
    put('invoice', 'E1', day(9)); const e = put('invoice', 'E2', day(-9)); put('invoice', 'E3', day(-1)); put('invoice', 'E5', day(-1), { date: day(0) }); I.ledger.pay('eE3xxx', day(0), 100); put('quote', 'E4', day(5)); put('credit', 'E6', '', { refNo: 'E5' }); I.ledger.pay('eE1xxx', day(0), 1e9); I.ledger.update('eE2xxx', x => { x.reminders.push({ id: 'r', date: day(-2), level: 1 }); });
    I.actions.goTo({ sec: 'doc' }); void I.openOverview(); await new Promise(r => setTimeout(r, 300)); void e;
  });
  await page.locator('.ov-tools .segmented button').last().click(); await shot('overview');
  for (const n of ['E1', 'E2', 'E4']) { await page.locator(`.ov-row[data-id="e${n}xxx"]`).locator('.ov-act .icon-btn').click(); await wait(100); await page.locator('.dlg-title').first().click(); await wait(80); }
  await page.locator('.ov-pay').first().click(); await wait(150); await shot('payment'); await page.locator('.pay-dialog .btn').first().click(); await wait(200);
  await page.locator('.ov-row[data-id="eE4xxx"]').locator('.ov-act .icon-btn').click(); await page.locator('.menu-item').last().click(); await wait(100);
  await page.locator('.ov-tools input[type=search]').fill('zzz'); await wait(80); await page.evaluate(() => { localStorage['invoicestudio.ledger'] = '[]'; }); await page.locator('.ov-tools .segmented button').first().click(); await wait(80); await page.locator('.ov-dialog .dlg-x').click(); await wait(200);
  await page.evaluate(async () => { const I = invoiceStudio; I.create({ sample: true }); I.remindActive(); await new Promise(r => setTimeout(r, 200)); I.actions.goTo({ sec: 'doc' }); I.actions.setLevel(3); I.actions.addFee(); await new Promise(r => setTimeout(r, 200)); I.state.active.change('Edit text', d => { d.meta.refNo = ''; d.meta.due = ''; d.pay.iban = ''; }); await new Promise(r => setTimeout(r, 300)); I.state.active.change('Edit text', d => { d.pay.iban = 'DE00'; }); await new Promise(r => setTimeout(r, 300)); }); await shot('reminder');
  await page.evaluate(() => { const s = invoiceStudio; s.state.active.dirty = false; void s.closeDoc(s.state.active, { force: true }); }); await wait(200);
  for (const n of [1, 2, 0]) { await page.locator('#rail button').nth(n).click(); await wait(120); await shot(`side-${n}`); }
  for (const f of ['zugferd', 'xrechnung', 'pdf']) { await page.evaluate(x => { void invoiceStudio.exportAs(x); }, f); await wait(900); await shot(`export-${f}`); await esc(); }
  // Poland and Belgium: what the checks say, the fields and the export
  await page.evaluate(async () => {
    const I = invoiceStudio, nap = ms => new Promise(r => setTimeout(r, ms));
    for (const format of ['ksef', 'peppol']) {
      I.create({ sample: true, format, kind: 'credit' }); await nap(150);
      const seen = async fn => { I.state.active.change('Edit text', fn); I.actions.goTo({ sec: 'einv' }); await nap(110); };
      await seen(d => { d.currency = 'USD'; d.seller.vatId = 'PL1'; d.buyer.vatId = 'PL2'; d.buyer.peppol = 'x'; d.seller.peppol = 'x'; d.items[0].vat = 19; d.items[0].qty = -1; d.meta.refDate = ''; d.meta.refKsef = ''; d.meta.orderNo = ''; d.meta.date = '2099-01-01'; });
      await seen(d => { d.meta.refKsef = 'x'; d.meta.rate = 2; d.buyer.vatId = ''; d.buyer.peppol = ''; }); await seen(d => { d.buyer.country = 'DE'; }); await seen(d => { d.kind = 'invoice'; d.taxMode = 'small'; d.splitPay = d.cashAcc = true; });
      for (const sec of ['seller', 'buyer', 'doc', 'tax', 'pay', 'einv']) { I.actions.goTo({ sec }); await nap(60); }
      await seen(d => { d.seller.country = 'DE'; });
    }
  });
  await page.locator('#rail button').nth(0).click(); await wait(150);
  for (const f of ['ksef', 'peppol']) { await page.evaluate(x => { invoiceStudio.create({ sample: true, format: x }); void invoiceStudio.exportAs(x); }, f); await wait(900); await shot(`export-${f}`); await esc(); }
  // Repeating invoices: empty window, every state, menus, dialog with its errors
  await page.evaluate(() => { void invoiceStudio.actions.repeats(); }); await wait(250); await shot('repeats-empty'); await esc();
  await page.evaluate(async () => {
    const R = await import('./js/repeat.js'), d = invoiceStudio.sampleData('invoice'); d.items[0].name = 'Service 01/2027'; d.meta.date = '2027-01-01';
    for (const [i, x] of [{ unit: 'month', every: 1, first: '2020-01-01' }, { unit: 'week', every: 2, first: '2099-01-01', left: 3 }, { unit: 'year', every: 1, first: '2099-01-01', until: '2120-01-01' }, { unit: 'month', every: 3, first: '2099-01-01', paused: true }, { unit: 'year', every: 2, first: '2099-01-01', left: 0 }, { unit: 'week', every: 1, first: '2099-02-01' }].entries()) await R.save({ id: `rep${i}`, ...x }, d);
    void invoiceStudio.actions.repeats();
  }); await wait(250); await shot('repeats');
  for (const n of [0, 3]) { await page.locator('.rp-row .icon-btn').nth(n).click(); await wait(80); await page.locator('.dlg-title').first().click(); await wait(60); }
  await page.locator('.rp-row .ov-main').first().click(); await wait(200);
  for (const v of ['date', 'count', 'never']) { await page.locator('.rp-dialog select').nth(1).selectOption(v); await wait(50); }
  await page.locator('.rp-dialog select').nth(1).selectOption('date'); await page.locator('.rp-dialog input[type=date]').nth(1).fill('2001-01-01'); await page.locator('.rp-dialog input[type=date]').first().fill(''); await shot('repeat-change'); await esc(); await esc();
  await page.evaluate(async () => { const I = invoiceStudio, R = await import('./js/repeat.js'); I.create({ sample: true }); void I.actions.repeatInvoice(); await new Promise(r => setTimeout(r, 250)); document.querySelector('.rp-dialog .primary').click(); await new Promise(r => setTimeout(r, 300)); for (const e of R.repeats()) await R.remove(e.id); });
  // A foreign invoice with everything this app says about differences
  await page.evaluate(async () => {
    const I = invoiceStudio, d = structuredClone(I.sampleData('invoice')); d.items[0].unit = 'XPX';
    let x = I.toCii(d, 'en16931').replace(/<ram:GrandTotalAmount>[^<]*/, '<ram:GrandTotalAmount>1.00').replace(/<ram:LineTotalAmount>1530.00/, '<ram:LineTotalAmount>1600.00').replace('</ram:BuyerTradeParty>', '</ram:BuyerTradeParty><ram:AdditionalReferencedDocument><ram:AttachmentBinaryObject filename="a.pdf">eA==</ram:AttachmentBinaryObject></ram:AdditionalReferencedDocument>');
    void I.openBytes(new TextEncoder().encode(x), 'Other.xml');
  }); await wait(500); await shot('foreign'); await esc();
  const tops = await page.locator('#menubar .menubar-item').count();
  for (let i = 0; i < tops; i++) {
    await page.locator('#menubar .menubar-item').nth(i).click(); await wait(80); await shot(`menu-${i}`);
    for (const s of await page.locator('.menu-item:has(.mi-key svg)').all()) { await s.hover({ timeout: 300 }).catch(() => {}); await wait(40); }
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  }
  for (const k of [0, 1, 2]) { await page.locator('#menubar .menubar-item').nth(tops - 1).click(); await page.locator('.menu-item').nth(k).click(); await wait(300); await shot(`help-${k}`); await esc(); }
  await page.evaluate(() => { for (const n of document.querySelectorAll('[data-tip]')) n.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); });
  await page.evaluate(() => { const s = invoiceStudio; s.state.active = s.state.docs.at(-2); while (s.state.active.canUndo) s.undo(); while (s.state.active.canRedo) s.redo(); s.state.docs.at(-1).dirty = true; void s.closeDoc(s.state.docs.at(-1)); }); await wait(300); await shot('close'); await esc();
  const overflow = await page.evaluate(() => { const b = document.querySelector('#toolbar'); return b.scrollWidth - b.clientWidth; });
  // Names that are the same everywhere, and the choices that labels.js already translates
  const known = new Set([...await page.evaluate(async () => { const m = await import('./js/labels.js'); return m.DOC_LANGS.flatMap(([l, n]) => [n, ...m.countryList(l).map(c => c[1]), ...Object.keys(m.UNITS).map(u => m.unitName(u, l))]).concat(m.CURRENCIES.flat()); }), 'Logo', 'KSeF', 'Peppol', 'ZUGFeRD', 'XRechnung', 'IBAN', 'BIC', 'UBL', 'CII', 'A4', 'Inter', 'Source Serif 4', 'IBM Plex Sans', 'DejaVu Sans']);
  const missing = (await page.evaluate(() => window.__missingStrings())).filter(m => !known.has(m));
  const ok = !missing.length && !errors.length && overflow <= 0;
  if (!ok) fail++;
  console.log([`${ok ? '✓' : '✗'} ${lang}: ${missing.length} missing strings, ${errors.length} console errors, toolbar overflow ${overflow} px`, ...missing.map(m => `   missing: ${JSON.stringify(m)}`), ...errors.map(e => `   ${e.slice(0, 300)}`)].join('\n'));
  await ctx.close();
}
for (const group of [['de', 'fr', 'es'], ['cs', 'pl']]) await Promise.all(group.map(l => check(l).catch(e => { fail++; console.log(`✗ ${l}: ${e.stack.slice(0, 500)}`); })));
await browser.close();
process.exit(fail ? 1 : 0);
