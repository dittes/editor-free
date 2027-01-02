// samples.js
// Example content, shown in template previews and used by "With example content".

import { blankData, newItem } from './doc.js';

const TEXT = {
  de: { design: ['Webdesign', 'Startseite und vier Unterseiten, für Smartphones optimiert'], text: ['Texte und Übersetzung', 'Deutsch und Englisch'], book: ['Handbuch, gedruckt', 'A5, 48 Seiten'], outro: 'Mit freundlichen Grüßen\nAnna Berger' },
  en: { design: ['Website design', 'Home page and four more pages, made for phones too'], text: ['Copywriting and translation', 'German and English'], book: ['Manual, printed', 'A5, 48 pages'], outro: 'Kind regards\nAnna Berger' },
  fr: { design: ['Conception du site web', 'Page d’accueil et quatre pages, adaptées aux smartphones'], text: ['Rédaction et traduction', 'Allemand et anglais'], book: ['Manuel imprimé', 'A5, 48 pages'], outro: 'Cordialement\nAnna Berger' },
  es: { design: ['Diseño del sitio web', 'Portada y cuatro páginas, adaptadas a móviles'], text: ['Redacción y traducción', 'Alemán e inglés'], book: ['Manual impreso', 'A5, 48 páginas'], outro: 'Un cordial saludo\nAnna Berger' },
  cs: { design: ['Návrh webu', 'Úvodní stránka a čtyři další, i pro mobily'], text: ['Texty a překlad', 'Němčina a angličtina'], book: ['Příručka, tištěná', 'A5, 48 stran'], outro: 'S pozdravem\nAnna Berger' },
  pl: { design: ['Projekt strony internetowej', 'Strona główna i cztery podstrony, także na telefony'], text: ['Teksty i tłumaczenie', 'Niemiecki i angielski'], book: ['Podręcznik drukowany', 'A5, 48 stron'], outro: 'Z poważaniem\nAnna Berger' },
  nl: { design: ['Webdesign', 'Startpagina en vier andere pagina’s, ook voor smartphones'], text: ['Teksten en vertaling', 'Duits en Engels'], book: ['Handleiding, gedrukt', 'A5, 48 pagina’s'], outro: 'Met vriendelijke groeten\nAnna Berger' },
};
/** Companies for the e-invoices of Poland and Belgium; names and numbers are made up. */
const HOME = {
  ksef: {
    rates: [23, 23, 8], code: 'FV',
    seller: { party: { name: 'Studio Berger sp. z o.o.', contact: 'Anna Berger', street: 'ul. Lipowa 14', zip: '00-123', city: 'Warszawa', country: 'PL', vatId: 'PL5251234560', email: 'biuro@studio-berger.example', phone: '+48 22 1234567', web: 'studio-berger.example', regNo: 'KRS 0000123456' }, pay: { iban: 'PL61109010140000071219812874', bank: 'Przykładowy Bank' } },
    buyer: { name: 'Przykład i Synowie S.A.', contact: 'Jan Przykład', street: 'ul. Portowa 7', zip: '80-001', city: 'Gdańsk', country: 'PL', vatId: 'PL7812345678', email: 'faktury@przyklad.example', customerNo: 'K-1042' },
  },
  peppol: {
    rates: [21, 21, 6], code: 'F',
    seller: { party: { name: 'Studio Berger BV', contact: 'Anna Berger', street: 'Lindestraat 14', zip: '1000', city: 'Brussel', country: 'BE', vatId: 'BE0123456749', email: 'info@studio-berger.example', phone: '+32 2 123 45 67', web: 'studio-berger.example' }, pay: { iban: 'BE68539007547034', bank: 'Voorbeeldbank' } },
    buyer: { name: 'Voorbeeld & Zonen NV', contact: 'Jan Voorbeeld', street: 'Havenweg 7', zip: '2000', city: 'Antwerpen', country: 'BE', vatId: 'BE0412589696', email: 'facturen@voorbeeld.example', customerNo: 'K-1042' },
  },
};

export function sampleData(kind = 'invoice', { lang = 'en', templateId = 'classic', format = null } = {}) {
  const x = TEXT[lang] || TEXT.en, home = HOME[format];
  const d = blankData(kind, { lang, templateId, seller: home?.seller || { party: { name: 'Studio Berger GmbH', contact: 'Anna Berger', street: 'Lindenstraße 14', zip: '10969', city: 'Berlin', country: 'DE', vatId: 'DE123456788', taxNo: '30/123/45678', email: 'hallo@studio-berger.example', phone: '+49 30 1234567', web: 'studio-berger.example', regNo: 'HRB 12345 B', court: 'Amtsgericht Charlottenburg', ceo: 'Anna Berger' }, pay: { iban: 'DE02120300000000202051', bic: 'BYLADEM1001', bank: 'Musterbank' } } });
  Object.assign(d.buyer, { name: 'Muster & Söhne KG', contact: 'Jonas Muster', street: 'Hafenweg 7', zip: '20457', city: 'Hamburg', email: 'rechnung@muster-soehne.example', customerNo: 'K-1042' }, home?.buyer);
  const y = new Date().getFullYear();
  Object.assign(d.meta, { number: `${{ quote: 'AN', credit: 'RK' }[kind] || home?.code || 'RE'}-${y}-018`, orderNo: '4500-771' });
  if (kind === 'credit') { d.meta.refNo = `${home?.code || 'RE'}-${y}-011`; d.meta.refDate = `${y}-01-15`; }
  d.items = [
    newItem({ name: x.design[0], desc: x.design[1], qty: 18, unit: 'HUR', price: 85, vat: 19 }),
    newItem({ name: x.text[0], desc: x.text[1], qty: 1, unit: 'LS', price: 480, vat: 19, disc: 5 }),
    newItem({ name: x.book[0], desc: x.book[1], qty: 40, unit: 'C62', price: 6.9, vat: 7 }),
  ];
  if (home) d.items.forEach((i, k) => { i.vat = home.rates[k]; });
  if (kind === 'credit') d.items.length = 1;
  d.text.outro = x.outro;
  return d;
}
