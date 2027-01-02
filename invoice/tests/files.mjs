// files.mjs: writes invoices of every kind in every format, for tests/verify.py,
// and opens e-invoices of others (folder in SUITE, e.g. KoSIT's xrechnung-testsuite).
//   python3 -m http.server 8765   (in the repository root)
//   node invoice/tests/files.mjs [out folder]
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const out = process.argv[2] || '/tmp/invoice-out', url = process.env.URL_ || 'http://localhost:8765/invoice/';
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const b = await pw.chromium.launch(), p = await b.newPage();
let bad = 0;
p.on('pageerror', e => { bad++; console.log('page error', e.message); });
await p.goto(url); await p.waitForFunction(() => window.invoiceStudio);

const files = await p.evaluate(async () => {
  const I = invoiceStudio, res = [];
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
  const y = new Date().getFullYear();
  const logo = (() => { const c = document.createElement('canvas'); c.width = 300; c.height = 100; const g = c.getContext('2d'); g.fillStyle = '#c2410c'; g.beginPath(); g.arc(50, 50, 45, 0, 7); g.fill(); return c.toDataURL('image/png'); })();
  const V = {
    plain: () => {},
    leitweg: d => { d.meta.buyerRef = '04011000-12345-03'; d.buyer.email = ''; },
    small: d => { d.taxMode = 'small'; d.seller.vatId = ''; },
    reverse: d => { d.taxMode = 'reverse'; d.buyer.country = 'AT'; d.buyer.vatId = 'ATU12345678'; },
    intra: d => { d.taxMode = 'intra'; d.buyer.country = 'FR'; d.buyer.vatId = 'FR12345678901'; d.lang = 'fr'; },
    export: d => { d.taxMode = 'export'; d.buyer.country = 'US'; d.lang = 'en'; },
    exempt: d => { d.taxMode = 'exempt'; d.taxReason = 'Steuerfrei nach § 4 Nr. 21 UStG'; },
    zero: d => { d.items[2].vat = 0; },
    discount: d => { d.discount = { type: 'percent', value: 7.5 }; },
    amountoff: d => { d.discount = { type: 'amount', value: 100.01 }; d.shipping = { amount: 12.9, vat: 19 }; },
    shipping: d => { d.shipping = { amount: 6.9, vat: 0 }; d.items[0].vat = 0; },
    skonto: d => { d.pay.skontoPct = 2; d.pay.skontoDays = 10; d.paid = 500; },
    period: d => { d.meta.deliveryMode = 'period'; d.meta.from = `${y}-11-01`; d.meta.to = `${y}-11-30`; },
    paid: d => { d.paid = new I.InvoiceDoc(d).totals().gross / 100; },
    cash: d => { d.pay.means = 'cash'; d.pay.iban = ''; d.pay.bic = ''; },
    online: d => { d.pay.means = 'online'; },
    chf: d => { d.currency = 'CHF'; d.seller.country = 'CH'; d.seller.vatId = 'CHE123456789'; d.items.forEach(i => { i.vat = 8.1; }); d.pay.iban = 'CH9300762011623852957'; d.pay.bic = ''; },
    odd: d => { d.items = [[3.333, 0.0749, 0], [1.005, 1.005, 33.333], [-1, 19.99, 0], [7, 1234.5678, 2.5]].map(([qty, price, disc], i) => ({ ...d.items[0], id: `x${i}`, name: `Teil ${i} <&> "ß"`, desc: 'Zeile 1\nZeile 2', sku: `A-${i}`, unit: ['KGM', 'MTR', 'C62', 'DAY'][i], qty, price, disc, vat: [19, 7, 19, 7][i] })); d.discount = { type: 'percent', value: 3 }; },
    long: d => { d.items = Array.from({ length: 70 }, (_, i) => ({ ...d.items[i % 3], id: `y${i}`, name: `Position ${i + 1}: Ćwikła, žluťoučký kůň, Ελλάδα, Привет` })); },
    logo: d => { d.logo = logo; },
    letter: d => { d.style.pageSize = 'Letter'; d.lang = 'en'; },
  };
  const put = async (name, data) => {
    const doc = new I.InvoiceDoc(data);
    const wrong = doc.kind === 'quote' ? [] : I.findings(doc).filter(i => i.level === 'error' && !['ks', 'pp'].includes(i.scope));
    if (wrong.length) res.push([`${name}.blocked`, btoa(unescape(encodeURIComponent(JSON.stringify(wrong)))) ]);
    res.push([`${name}.json`, b64(new TextEncoder().encode(JSON.stringify({ data: doc.data, totals: doc.totals() })))]);
    if (doc.kind !== 'quote') for (const syntax of ['cii', 'ubl']) res.push([`${name}.${syntax}.xml`, b64((await I.output(doc, 'xrechnung', { syntax })).bytes)]);
    if (doc.kind !== 'quote') res.push([`${name}.zugferd.pdf`, b64((await I.output(doc, 'zugferd')).bytes)]);
    else res.push([`${name}.pdf`, b64((await I.output(doc, 'pdf')).bytes)]);
  };
  for (const [k, fn] of Object.entries(V)) { const d = I.sampleData('invoice', { lang: 'de' }); fn(d); await put(`invoice-${k}`, d); }
  await put('credit', I.sampleData('credit', { lang: 'de' }));
  await put('quote', I.sampleData('quote', { lang: 'de' }));
  // Poland (KSeF) and Belgium (Peppol)
  const H = {
    plain: () => {}, small: d => { d.taxMode = 'small'; }, exempt: d => { d.taxMode = 'exempt'; d.taxReason = 'art. 43 ust. 1 pkt 29 ustawy'; },
    reverse: d => { d.taxMode = 'reverse'; }, abroad: d => { d.taxMode = 'reverse'; Object.assign(d.buyer, { country: 'DE', vatId: 'DE123456788', peppol: '9930:de123456788' }); },
    intra: d => { d.taxMode = 'intra'; Object.assign(d.buyer, { country: 'GR', vatId: 'EL123456789', peppol: '9933:EL123456789' }); }, export: d => { d.taxMode = 'export'; Object.assign(d.buyer, { country: 'US', vatId: '', peppol: '0088:5798000000001' }); },
    discount: d => { d.discount = { type: 'percent', value: 7.5 }; }, amountoff: d => { d.discount = { type: 'amount', value: 100.01 }; d.shipping = { amount: 12.9, vat: d.items[0].vat }; },
    zero: d => { d.items[2].vat = 0; }, period: d => { d.meta.deliveryMode = 'period'; d.meta.from = `${y - 1}-11-01`; d.meta.to = `${y - 1}-11-30`; }, paid: d => { d.paid = 500; d.pay.skontoPct = 2; d.pay.skontoDays = 10; },
    cash: d => { d.pay.means = 'cash'; d.pay.iban = ''; d.splitPay = true; d.cashAcc = true; }, currency: d => { d.currency = 'USD'; d.meta.rate = d.seller.country === 'PL' ? 3.5567 : 0.8612; },
    odd: d => { d.items = [[3.333, 0.0749, 0], [1.005, 1.005, 33.333], [7, 1234.5678, 2.5]].map(([qty, price, disc], i) => ({ ...d.items[0], id: `x${i}`, name: `Teil ${i} <&> "ß"\u0085`, desc: `Zeile ${i}\n`.repeat(60), sku: `A-${i}`, unit: ['KGM', 'MTR', 'DAY'][i], qty, price, disc, vat: d.items[2 - i].vat })); d.discount = { type: 'percent', value: 3 }; },
  };
  for (const format of ['ksef', 'peppol']) for (const kind of ['invoice', 'credit']) for (const [k, fn] of Object.entries(H)) {
    const lang = format === 'ksef' ? 'pl' : 'nl', d = I.sampleData(kind, { lang, format }); d.items = I.sampleData('invoice', { lang, format }).items; fn(d);
    if (kind === 'credit' && k === 'plain') d.meta.refKsef = '5251234560-20270115-0100A0C1D2E3-5F';
    const doc = new I.InvoiceDoc(d), name = `${format}-${kind}-${k}`, wrong = I.blockers(I.findings(doc), format);
    if (wrong.length) res.push([`${name}.blocked`, btoa(unescape(encodeURIComponent(JSON.stringify(wrong))))]);
    res.push([`${name}.json`, b64(new TextEncoder().encode(JSON.stringify({ data: doc.data, totals: doc.totals() })))], [`${name}.${format}.xml`, b64((await I.output(doc, format, { page: k === 'plain' })).bytes)]);
  }
  let i = 0;
  for (const tp of ['classic', 'modern', 'bold', 'elegant', 'minimal', 'stripe', 'compact']) for (const font of ['inter', 'sourceSerif', 'plex', 'dejavu']) {
    const lang = ['de', 'en', 'fr', 'es', 'cs', 'pl'][i++ % 6], d = I.sampleData('invoice', { lang, templateId: tp });
    d.style.font = font; d.logo = i % 2 ? logo : ''; d.discount.value = 5; d.pay.skontoPct = 2; d.pay.skontoDays = 7;
    const doc = new I.InvoiceDoc(d);
    res.push([`look-${tp}-${font}-${lang}.pdf`, b64((await I.output(doc, 'zugferd')).bytes)]);
  }
  return res;
});
for (const [name, data] of files) { fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64')); if (name.endsWith('.blocked')) { bad++; console.log('blocked', name, Buffer.from(data, 'base64').toString()); } }
console.log(files.length, 'files written');

// Our own XML opened again gives the same sums
const again = await p.evaluate(async list => {
  // A percentage comes back as an amount, so a sum may move by a cent per tax rate (invoice-odd)
  const { fromXml } = await import('./js/eimport.js'), res = [];
  for (const [name, b64, want] of list) {
    const text = new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
    try { const r = fromXml(text), d = r.data, w = want.data, t = new invoiceStudio.InvoiceDoc(d).totals();
      const diff = [], home = /^(ksef|peppol)-/.exec(name)?.[1], back = /-credit-/.test(name) && home === 'ksef';   // a credit note in KSeF says nothing about payment
      for (const k of back ? ['net', 'vat', 'gross'] : ['net', 'vat', 'gross', 'paid', 'due']) if (Math.abs(t[k] - want.totals[k]) > (/(^|-)(invoice|credit)-odd/.test(name) ? 2 : 0)) diff.push(`${k} ${want.totals[k]} → ${t[k]}`);
      for (const [a, k] of [['seller', 'name'], ['seller', 'vatId'], ['seller', 'taxNo'], ['seller', 'phone'], ['buyer', 'name'], ['buyer', 'city'], ['buyer', 'customerNo'], ['meta', 'number'], ['meta', 'date'], ['meta', 'delivery'], ['meta', 'from'], ['pay', 'iban'], ['pay', 'skontoPct']]) { const tel = v => (home === 'ksef' && k === 'phone' ? v.replace(/ /g, '') : v), x = tel(w[a][k]), y = d[a][k]; const skip = (k === 'delivery' && w.meta.deliveryMode === 'period') || (k === 'iban' && (w.pay.means !== 'transfer' || back)) || (k === 'skontoPct' && home); if (!skip && x !== y) diff.push(`${a}.${k} ${x} → ${y}`); }
      if (w.taxMode !== d.taxMode) diff.push(`mode ${w.taxMode} → ${d.taxMode}`);
      if (r.notes.some(n => !(home === 'peppol' && /^Attached files/.test(n[0]))) && !/(^|-)(invoice|credit)-odd/.test(name)) diff.push(JSON.stringify(r.notes));
      if (diff.length) res.push(`${name}: ${diff.join('; ')}`);
    } catch (e) { res.push(`${name}: ${e.message}`); }
  }
  return res;
}, files.filter(f => /\.(cii|ubl|ksef|peppol)\.xml$/.test(f[0])).map(([n, d]) => [n, d, JSON.parse(fs.readFileSync(path.join(out, n.replace(/\.(cii|ubl|ksef|peppol)\.xml$/, '.json')), 'utf8'))]));
again.forEach(l => console.log('round trip', l)); bad += again.length;

if (process.env.SUITE) {
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.xml$/.test(e.name) ? [path.join(d, e.name)] : []));
  const list = walk(process.env.SUITE); let ok = 0, exact = 0;
  for (const f of list) {
    const r = await p.evaluate(async text => { const { fromXml } = await import('./js/eimport.js'); try { const r = fromXml(text), t = new invoiceStudio.InvoiceDoc(r.data).totals(); await invoiceStudio.prepareLayout(r.data); return { gross: t.gross, stated: r.stated.gross, notes: r.notes, items: r.data.items.length }; } catch (e) { return { error: e.message }; } }, fs.readFileSync(f, 'utf8'));
    if (r.error) { bad++; console.log('open', path.basename(f), r.error); continue; }
    ok++;
    if (Math.abs(r.gross - r.stated) <= 1) exact++;
    else { const told = r.notes.some(n => /amounts differ/.test(n[0])); if (!told) bad++; console.log('open', path.basename(f), r.gross, 'file says', r.stated, told ? '(user is told)' : ''); }
  }
  console.log(`${ok} of ${list.length} foreign invoices opened, ${exact} with the same total`);
}
await b.close();
console.log(bad ? `${bad} problems` : 'all good');
process.exit(bad ? 1 : 0);
