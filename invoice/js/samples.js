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
};

export function sampleData(kind = 'invoice', { lang = 'en', templateId = 'classic' } = {}) {
  const x = TEXT[lang] || TEXT.en;
  const d = blankData(kind, { lang, templateId, seller: { party: { name: 'Studio Berger GmbH', contact: 'Anna Berger', street: 'Lindenstraße 14', zip: '10969', city: 'Berlin', country: 'DE', vatId: 'DE123456788', taxNo: '30/123/45678', email: 'hallo@studio-berger.example', phone: '+49 30 1234567', web: 'studio-berger.example', regNo: 'HRB 12345 B', court: 'Amtsgericht Charlottenburg', ceo: 'Anna Berger' }, pay: { iban: 'DE02120300000000202051', bic: 'BYLADEM1001', bank: 'Musterbank' } } });
  Object.assign(d.buyer, { name: 'Muster & Söhne KG', contact: 'Jonas Muster', street: 'Hafenweg 7', zip: '20457', city: 'Hamburg', email: 'rechnung@muster-soehne.example', customerNo: 'K-1042' });
  const y = new Date().getFullYear();
  Object.assign(d.meta, { number: `${{ quote: 'AN', credit: 'RK' }[kind] || 'RE'}-${y}-018`, orderNo: '4500-771' });
  if (kind === 'credit') { d.meta.refNo = `RE-${y}-011`; d.meta.refDate = `${y}-01-15`; }
  d.items = [
    newItem({ name: x.design[0], desc: x.design[1], qty: 18, unit: 'HUR', price: 85, vat: 19 }),
    newItem({ name: x.text[0], desc: x.text[1], qty: 1, unit: 'LS', price: 480, vat: 19, disc: 5 }),
    newItem({ name: x.book[0], desc: x.book[1], qty: 40, unit: 'C62', price: 6.9, vat: 7 }),
  ];
  if (kind === 'credit') d.items.length = 1;
  d.text.outro = x.outro;
  return d;
}
