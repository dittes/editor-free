// labels.js
// Words printed on the document. A document has its own language, separate from the
// language of the app: a German user can write an invoice in English.

export const DOC_LANGS = [['de', 'Deutsch'], ['en', 'English'], ['fr', 'Français'], ['es', 'Español'], ['cs', 'Čeština'], ['pl', 'Polski'], ['nl', 'Nederlands']];
const LOCALE = { de: 'de-DE', en: 'en-GB', fr: 'fr-FR', es: 'es-ES', cs: 'cs-CZ', pl: 'pl-PL', nl: 'nl-BE' };
export const localeOf = lang => LOCALE[lang] || LOCALE.en;

const TABLE = `
invoice|Rechnung|Invoice|Facture|Factura|Faktura|Faktura
quote|Angebot|Quote|Devis|Presupuesto|Nabídka|Oferta
credit|Rechnungskorrektur|Credit note|Avoir|Factura rectificativa|Dobropis|Faktura korygująca
number_invoice|Rechnungsnr.|Invoice no.|Facture n°|N.º de factura|Číslo faktury|Nr faktury
number_quote|Angebotsnr.|Quote no.|Devis n°|N.º de presupuesto|Číslo nabídky|Nr oferty
number_credit|Belegnr.|Credit note no.|Avoir n°|N.º de documento|Číslo dokladu|Nr korekty
date|Datum|Date|Date|Fecha|Datum|Data
delivery|Leistungsdatum|Date of supply|Date de livraison|Fecha de entrega|Datum plnění|Data dostawy
period|Leistungszeitraum|Service period|Période|Periodo|Období plnění|Okres usługi
due|Fällig am|Due date|Échéance|Vencimiento|Splatnost|Termin płatności
valid|Gültig bis|Valid until|Valable jusqu’au|Válido hasta|Platí do|Ważna do
customerNo|Kundennr.|Customer no.|Client n°|N.º de cliente|Číslo zákazníka|Nr klienta
buyerRef|Leitweg-ID / Referenz|Your reference|Votre référence|Su referencia|Vaše značka|Numer referencyjny
orderNo|Bestellnr.|Order no.|Commande n°|N.º de pedido|Číslo objednávky|Nr zamówienia
contractNo|Vertragsnr.|Contract no.|Contrat n°|N.º de contrato|Číslo smlouvy|Nr umowy
refNo|Zu Rechnung|For invoice|Facture d’origine|Factura original|K faktuře|Do faktury
buyerVat|Ihre USt-IdNr.|Your VAT ID|Votre n° TVA|Su NIF-IVA|Vaše DIČ|NIP nabywcy
contact|Ansprechpartner|Contact|Contact|Contacto|Kontakt|Kontakt
pos|Pos.|No.|N°|N.º|Č.|Lp.
item|Beschreibung|Description|Description|Descripción|Popis|Opis
qty|Menge|Qty|Qté|Cant.|Množství|Ilość
unit|Einheit|Unit|Unité|Unidad|Jedn.|Jedn.
price|Einzelpreis|Unit price|Prix unitaire|Precio unit.|Cena/jedn.|Cena jedn.
disc|Rabatt|Discount|Remise|Dto.|Sleva|Rabat
vat|USt.|VAT|TVA|IVA|DPH|VAT
amount|Betrag|Amount|Montant|Importe|Částka|Kwota
subtotal|Zwischensumme|Subtotal|Sous-total|Subtotal|Mezisoučet|Suma częściowa
discount|Rabatt|Discount|Remise|Descuento|Sleva|Rabat
shipping|Versand|Shipping|Livraison|Envío|Doprava|Wysyłka
net|Nettobetrag|Net total|Total HT|Base imponible|Celkem bez DPH|Razem netto
vatOn|USt. {rate} % auf {basis}|VAT {rate}% on {basis}|TVA {rate} % sur {basis}|IVA {rate} % sobre {basis}|DPH {rate} % z {basis}|VAT {rate}% od {basis}
total|Gesamtbetrag|Total|Total TTC|Total|Celkem|Razem brutto
totalNoVat|Gesamtbetrag|Total|Total|Total|Celkem|Razem
paid|Bereits gezahlt|Already paid|Déjà payé|Ya pagado|Již uhrazeno|Zapłacono
dueAmount|Zahlbetrag|Amount due|Net à payer|Importe a pagar|K úhradě|Do zapłaty
page|Seite {n} von {m}|Page {n} of {m}|Page {n} sur {m}|Página {n} de {m}|Strana {n} z {m}|Strona {n} z {m}
bank|Bankverbindung|Bank details|Coordonnées bancaires|Datos bancarios|Bankovní spojení|Dane bankowe
holder|Kontoinhaber|Account holder|Titulaire|Titular|Majitel účtu|Właściciel konta
reference|Verwendungszweck|Payment reference|Référence|Concepto|Zpráva pro příjemce|Tytuł przelewu
scan|Mit Banking-App scannen|Scan with your banking app|À scanner avec l’appli bancaire|Escanear con la app del banco|Naskenujte v bankovní aplikaci|Zeskanuj w aplikacji banku
bankname|Bank|Bank|Banque|Banco|Banka|Bank
vatId|USt-IdNr.|VAT ID|N° TVA|NIF-IVA|DIČ|NIP UE
taxNo|Steuernr.|Tax no.|N° fiscal|N.º fiscal|Daňové č.|Nr podatkowy
phone|Tel.|Phone|Tél.|Tel.|Tel.|Tel.
mode_small|Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Steuerbefreiung für Kleinunternehmer).|No VAT is charged (exemption for small enterprises).|TVA non applicable (franchise en base pour les petites entreprises).|Exento de IVA (régimen de pequeñas empresas).|DPH se neúčtuje (osvobození pro malé podniky).|Podatek VAT nie jest naliczany (zwolnienie dla małych przedsiębiorstw).
mode_reverse|Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge).|Reverse charge: VAT is payable by the customer.|Autoliquidation : la TVA est due par le client.|Inversión del sujeto pasivo.|Přenesená daňová povinnost: daň odvede zákazník.|Odwrotne obciążenie: podatek rozlicza nabywca.
mode_intra|Steuerfreie innergemeinschaftliche Lieferung.|VAT-exempt supply within the EU.|Livraison intracommunautaire exonérée de TVA.|Entrega intracomunitaria exenta de IVA.|Dodání zboží v rámci EU osvobozené od DPH.|Wewnątrzwspólnotowa dostawa towarów zwolniona z VAT.
mode_export|Steuerfreie Ausfuhrlieferung.|VAT-exempt export.|Exportation exonérée de TVA.|Exportación exenta de IVA.|Vývoz zboží osvobozený od DPH.|Eksport towarów zwolniony z VAT.
mode_exempt|Umsatzsteuerfrei.|Exempt from VAT.|Exonéré de TVA.|Exento de IVA.|Osvobozeno od DPH.|Zwolnione z VAT.
terms_due|Zahlbar bis {date} ohne Abzug.|Payable by {date} without deduction.|Payable au plus tard le {date}, sans escompte.|A pagar antes del {date} sin descuento.|Splatné do {date} bez srážky.|Płatne do {date} bez potrąceń.
terms_skonto|Bei Zahlung innerhalb von {days} Tagen gewähren wir {pct} % Skonto ({amount}).|{pct}% discount ({amount}) if paid within {days} days.|Escompte de {pct} % ({amount}) pour paiement sous {days} jours.|{pct} % de descuento ({amount}) si paga en {days} días.|Při platbě do {days} dnů poskytujeme slevu {pct} % ({amount}).|Przy płatności w ciągu {days} dni udzielamy rabatu {pct}% ({amount}).
terms_paid|Der Betrag ist bereits beglichen.|The amount has already been paid.|Le montant a déjà été réglé.|El importe ya está pagado.|Částka již byla uhrazena.|Kwota została już zapłacona.
terms_quote|Dieses Angebot ist gültig bis {date}.|This quote is valid until {date}.|Ce devis est valable jusqu’au {date}.|Este presupuesto es válido hasta el {date}.|Tato nabídka platí do {date}.|Oferta jest ważna do {date}.
terms_credit|Der Betrag wird erstattet oder verrechnet.|The amount will be refunded or set off.|Le montant sera remboursé ou déduit.|El importe se reembolsará o compensará.|Částka bude vrácena nebo započtena.|Kwota zostanie zwrócona lub rozliczona.
pay_cash|Zahlung in bar.|Payment in cash.|Paiement en espèces.|Pago en efectivo.|Platba v hotovosti.|Płatność gotówką.
pay_online|Zahlung per Online-Zahlungsdienst.|Payment by online payment service.|Paiement en ligne.|Pago en línea.|Platba online.|Płatność online.
signature|Ort, Datum, Unterschrift|Place, date, signature|Lieu, date, signature|Lugar, fecha, firma|Místo, datum, podpis|Miejscowość, data, podpis
accept|Angebot angenommen:|Quote accepted:|Bon pour accord :|Presupuesto aceptado:|Nabídka přijata:|Akceptuję ofertę:
intro_invoice|Vielen Dank für Ihren Auftrag. Wir berechnen Ihnen folgende Leistungen:|Thank you for your order. We charge for the following:|Merci pour votre commande. Nous vous facturons les prestations suivantes :|Gracias por su pedido. Le facturamos lo siguiente:|Děkujeme za vaši objednávku. Účtujeme vám následující položky:|Dziękujemy za zamówienie. Rozliczamy następujące pozycje:
intro_quote|Vielen Dank für Ihre Anfrage. Gern bieten wir Ihnen an:|Thank you for your enquiry. We are pleased to offer you:|Merci pour votre demande. Nous vous proposons :|Gracias por su solicitud. Le ofrecemos:|Děkujeme za vaši poptávku. Rádi vám nabízíme:|Dziękujemy za zapytanie. Z przyjemnością oferujemy:
intro_credit|Wir korrigieren die genannte Rechnung wie folgt:|We credit the following from the invoice named above:|Nous corrigeons la facture citée comme suit :|Rectificamos la factura indicada como sigue:|Uvedenou fakturu opravujeme takto:|Korygujemy wskazaną fakturę w następujący sposób:
reminder_1|Zahlungserinnerung|Payment reminder|Rappel de paiement|Recordatorio de pago|Upomínka platby|Przypomnienie o płatności
reminder_2|Mahnung|Second payment reminder|Deuxième rappel de paiement|Segundo recordatorio de pago|Druhá upomínka platby|Wezwanie do zapłaty
reminder_3|Letzte Mahnung|Final payment reminder|Dernier rappel de paiement|Último recordatorio de pago|Poslední upomínka platby|Ostateczne wezwanie do zapłaty
intro_reminder_1|Sicher haben Sie es nur übersehen: Für die folgende Rechnung haben wir noch keinen Zahlungseingang festgestellt.|You may have overlooked it: we have not yet received payment for the following invoice.|Il s’agit sans doute d’un oubli : nous n’avons pas encore reçu le paiement de la facture suivante.|Seguramente se trata de un descuido: aún no hemos recibido el pago de la siguiente factura.|Pravděpodobně jste to jen přehlédli: za následující fakturu jsme zatím neobdrželi platbu.|Zapewne to przeoczenie: nie otrzymaliśmy jeszcze zapłaty za następującą fakturę.
intro_reminder_2|Trotz unserer Zahlungserinnerung ist die folgende Rechnung noch nicht bezahlt.|Despite our reminder, the following invoice has not been paid yet.|Malgré notre rappel, la facture suivante n’est toujours pas réglée.|A pesar de nuestro recordatorio, la siguiente factura sigue sin pagar.|I přes naši upomínku nebyla následující faktura dosud uhrazena.|Pomimo naszego przypomnienia następująca faktura nie została jeszcze opłacona.
intro_reminder_3|Leider haben Sie auf unsere Mahnungen nicht reagiert. Wir fordern Sie letztmalig auf, die folgende Rechnung zu bezahlen.|Unfortunately you have not responded to our reminders. We ask you for the last time to pay the following invoice.|Nos rappels sont malheureusement restés sans réponse. Nous vous demandons une dernière fois de régler la facture suivante.|Lamentablemente no ha respondido a nuestros recordatorios. Le pedimos por última vez que pague la siguiente factura.|Na naše upomínky jste bohužel nereagovali. Naposledy vás žádáme o úhradu následující faktury.|Niestety nasze wezwania pozostały bez odpowiedzi. Po raz ostatni wzywamy do zapłaty następującej faktury.
terms_reminder|Bitte überweisen Sie den offenen Betrag bis {date}. Falls Sie inzwischen gezahlt haben, betrachten Sie dieses Schreiben bitte als gegenstandslos.|Please pay the open amount by {date}. If you have paid in the meantime, please disregard this letter.|Merci de régler le montant dû avant le {date}. Si vous avez payé entre-temps, veuillez ne pas tenir compte de ce courrier.|Le rogamos que pague el importe pendiente antes del {date}. Si ya ha pagado, no tenga en cuenta esta carta.|Uhraďte prosím dlužnou částku do {date}. Pokud jste mezitím zaplatili, považujte tento dopis za bezpředmětný.|Prosimy o zapłatę zaległej kwoty do {date}. Jeśli płatność została już dokonana, prosimy uznać to pismo za nieaktualne.
claim|Rechnung {no}|Invoice {no}|Facture {no}|Factura {no}|Faktura {no}|Faktura {no}
claim_due|vom {date}, fällig am {due}|dated {date}, due on {due}|du {date}, échue le {due}|del {date}, vencida el {due}|ze dne {date}, splatná {due}|z dnia {date}, termin płatności {due}
claim_date|vom {date}|dated {date}|du {date}|del {date}|ze dne {date}|z dnia {date}
payBy|Zahlbar bis|Pay by|À régler avant le|A pagar antes del|Uhradit do|Zapłacić do
openAmount|Offener Betrag|Amount outstanding|Montant dû|Importe pendiente|Dlužná částka|Kwota do zapłaty
fee|Mahngebühr|Reminder fee|Frais de rappel|Gastos de reclamación|Poplatek za upomínku|Opłata za wezwanie
vatHome|USt. in {cur}: {sum} (1 {from} = {rate} {cur})|VAT in {cur}: {sum} (1 {from} = {rate} {cur})|TVA en {cur} : {sum} (1 {from} = {rate} {cur})|IVA en {cur}: {sum} (1 {from} = {rate} {cur})|DPH v {cur}: {sum} (1 {from} = {rate} {cur})|VAT w {cur}: {sum} (1 {from} = {rate} {cur})
ksefNo|KSeF-Nummer|KSeF number|Numéro KSeF|Número KSeF|Číslo KSeF|Numer KSeF
`;
/** Dutch, for invoices in Belgium; the app itself is not translated into it. */
const DUTCH = `
invoice|Factuur
quote|Offerte
credit|Creditnota
number_invoice|Factuurnr.
number_quote|Offertenr.
number_credit|Creditnotanr.
date|Datum
delivery|Leveringsdatum
period|Periode
due|Vervaldatum
valid|Geldig tot
customerNo|Klantnr.
buyerRef|Uw referentie
orderNo|Bestelnr.
contractNo|Contractnr.
refNo|Bij factuur
buyerVat|Uw btw-nummer
contact|Contact
pos|Nr.
item|Omschrijving
qty|Aantal
unit|Eenheid
price|Eenheidsprijs
disc|Korting
vat|Btw
amount|Bedrag
subtotal|Subtotaal
discount|Korting
shipping|Verzending
net|Totaal excl. btw
vatOn|Btw {rate} % op {basis}
total|Totaal incl. btw
totalNoVat|Totaal
paid|Reeds betaald
dueAmount|Te betalen
page|Pagina {n} van {m}
bank|Bankgegevens
holder|Rekeninghouder
reference|Mededeling
scan|Scan met uw bankapp
bankname|Bank
vatId|Btw-nr.
taxNo|Fiscaal nr.
phone|Tel.
mode_small|Btw niet toepasselijk (vrijstellingsregeling voor kleine ondernemingen).
mode_reverse|Btw verlegd: de btw is verschuldigd door de afnemer.
mode_intra|Vrijgestelde intracommunautaire levering.
mode_export|Uitvoer vrijgesteld van btw.
mode_exempt|Vrijgesteld van btw.
terms_due|Te betalen uiterlijk op {date}, zonder korting.
terms_skonto|{pct} % korting ({amount}) bij betaling binnen {days} dagen.
terms_paid|Het bedrag is al betaald.
terms_quote|Deze offerte is geldig tot {date}.
terms_credit|Het bedrag wordt terugbetaald of verrekend.
pay_cash|Contante betaling.
pay_online|Online betaling.
signature|Plaats, datum, handtekening
accept|Offerte aanvaard:
intro_invoice|Bedankt voor uw opdracht. Wij rekenen u het volgende aan:
intro_quote|Bedankt voor uw aanvraag. Graag bieden wij u het volgende aan:
intro_credit|Wij corrigeren de genoemde factuur als volgt:
reminder_1|Betalingsherinnering
reminder_2|Tweede betalingsherinnering
reminder_3|Laatste betalingsherinnering
intro_reminder_1|Waarschijnlijk is het aan uw aandacht ontsnapt: voor de volgende factuur hebben wij nog geen betaling ontvangen.
intro_reminder_2|Ondanks onze herinnering is de volgende factuur nog niet betaald.
intro_reminder_3|Helaas hebt u niet gereageerd op onze herinneringen. Wij vragen u voor de laatste keer om de volgende factuur te betalen.
terms_reminder|Gelieve het openstaande bedrag te betalen uiterlijk op {date}. Hebt u intussen betaald, dan mag u deze brief als niet geschreven beschouwen.
claim|Factuur {no}
claim_due|van {date}, vervallen op {due}
claim_date|van {date}
payBy|Te betalen voor
openAmount|Openstaand bedrag
fee|Aanmaningskosten
vatHome|Btw in {cur}: {sum} (1 {from} = {rate} {cur})
ksefNo|KSeF-nummer
unit_C62|st.
unit_HUR|uur
unit_DAY|dagen
unit_WEE|weken
unit_MON|maanden
unit_ANN|jaar
unit_LS|forfait
unit_KMT|km
unit_MTR|m
unit_MTK|m²
unit_MTQ|m³
unit_KGM|kg
unit_TNE|t
unit_LTR|l
unit_KWH|kWh
unit_MIN|min
unit_SET|set
unit_E48|dienst
`;
const ORDER = ['de', 'en', 'fr', 'es', 'cs', 'pl'];
const L = {};
for (const line of TABLE.trim().split('\n')) { const [k, ...v] = line.split('|'); L[k] = Object.fromEntries(ORDER.map((l, i) => [l, v[i]])); }
for (const line of DUTCH.trim().split('\n')) { const [k, v] = line.split('|'); (L[k] ||= {}).nl = v; }

/** Word k in the document language, e.g. word('de', 'due'). */
export function word(lang, k, params) {
  const s = L[k]?.[lang] ?? L[k]?.en ?? k;
  return params ? s.replace(/\{(\w+)\}/g, (_, p) => params[p] ?? '') : s;
}
export const words = L;

/** Units with their UN/ECE Recommendation 20 codes, used in e-invoices. */
const UNIT_TABLE = `
C62|Stück|pcs|pce|ud.|ks|szt.
HUR|Std.|hrs|h|h|hod.|godz.
DAY|Tage|days|jours|días|dny|dni
WEE|Wochen|weeks|sem.|sem.|týdny|tyg.
MON|Monate|months|mois|meses|měsíce|mies.
ANN|Jahre|years|ans|años|roky|lata
LS|pauschal|flat rate|forfait|p. a.|paušál|ryczałt
KMT|km|km|km|km|km|km
MTR|m|m|m|m|m|m
MTK|m²|m²|m²|m²|m²|m²
MTQ|m³|m³|m³|m³|m³|m³
KGM|kg|kg|kg|kg|kg|kg
TNE|t|t|t|t|t|t
LTR|l|l|l|l|l|l
KWH|kWh|kWh|kWh|kWh|kWh|kWh
MIN|Min.|min|min|min|min|min
SET|Set|set|lot|juego|sada|zest.
E48|Leistung|service|prestation|servicio|služba|usługa
`;
export const UNITS = {};
for (const line of UNIT_TABLE.trim().split('\n')) { const [k, ...v] = line.split('|'); UNITS[k] = Object.fromEntries(ORDER.map((l, i) => [l, v[i]])); UNITS[k].nl = L[`unit_${k}`].nl; }
/** Codes other programs use for the same thing. */
const UNIT_ALIAS = { H87: 'C62', EA: 'C62', XPP: 'C62', NAR: 'C62' };
export const unitCode = c => UNIT_ALIAS[c] || c;
export const unitName = (code, lang) => UNITS[code]?.[lang] ?? code;

// ─── Numbers and dates ────────────────────────────────────────────────────────

const fmtCache = new Map();
function nf(lang, opts) {
  const key = lang + JSON.stringify(opts);
  if (!fmtCache.has(key)) fmtCache.set(key, new Intl.NumberFormat(localeOf(lang), { useGrouping: 'always', ...opts }));
  return fmtCache.get(key);
}
// Narrow and non-breaking spaces become a normal non-breaking space that every font has
const tidy = s => s.replace(/[\u202f\u2009\u00a0]/g, '\u00a0');

/** Cents as money: money(119900, 'EUR', 'de') → 1.199,00 € */
export const money = (cents, cur, lang) => {
  try { return tidy(nf(lang, { style: 'currency', currency: cur }).format(cents / 100)); } catch { return `${tidy(nf(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100))}\u00a0${cur}`; }
};
/** Unit prices keep up to four decimals. */
export const price = (n, cur, lang) => {
  try { return tidy(nf(lang, { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(n || 0)); } catch { return String(n); }
};
export const num = (n, lang) => tidy(nf(lang, { maximumFractionDigits: 4 }).format(n || 0));
/** A number the way you type it: no grouping. */
/** 19 % in most languages, 19% in English. */
export const pct = (n, lang) => `${num(n, lang)}${lang === 'en' ? '' : '\u00a0'}%`;
export const plainNum = (n, lang) => nf(lang, { maximumFractionDigits: 6, useGrouping: false }).format(n || 0);

/** Reads "1.234,50", "1,234.50", "12,5" or "80 €"; the language decides about "1.500". */
export function parseNum(s, lang) {
  let v = String(s ?? '').replace(/[^\d.,\-−]/g, '').replace('−', '-');
  const c = v.lastIndexOf(','), d = v.lastIndexOf('.');
  if (c >= 0 && d >= 0) v = c > d ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  else if (c >= 0 || d >= 0) {
    const sep = c >= 0 ? ',' : '.', groups = lang === 'en' ? ',' : '.';
    const many = v.split(sep).length > 2;
    if (many || (sep === groups && /^-?[1-9]\d{0,2}[.,]\d{3}$/.test(v))) v = v.split(sep).join('');
    else v = v.replace(sep, '.');
  }
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

export function dateText(iso, lang) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || '');
  if (!m) return iso || '';
  return tidy(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString(localeOf(lang), { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }));
}
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** n months later; the last day of a month stays the last day. */
export function addMonths(iso, n, day = +iso.slice(8)) {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1, last = (yy, mm) => new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  if (!/^\d{4}-\d\d-\d\d$/.test(iso)) return '';
  const d = new Date(Date.UTC(y, m + n, 1)), end = last(d.getUTCFullYear(), d.getUTCMonth());
  d.setUTCDate(+iso.slice(8) === last(y, m) ? end : Math.min(day, end));
  return d.toISOString().slice(0, 10);
}
export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(+d)) return '';
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

/** Country names come from the browser. */
const COUNTRY_CODES = 'DE AT CH LI LU BE NL FR IT ES PT IE GB DK SE NO FI IS PL CZ SK HU SI HR RO BG GR CY MT EE LV LT US CA AU NZ JP CN KR SG HK IN AE SA IL TR UA RS BA ME MK AL MD GE ZA EG MA TN BR MX AR CL CO PE VN TH MY ID PH TW'.split(' ');
export const EU = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' '));
const names = {};
export function countryName(code, lang) {
  names[lang] ||= new Intl.DisplayNames([lang], { type: 'region' });
  try { return names[lang].of(code) || code; } catch { return code; }
}
export function countryList(lang) {
  const rest = COUNTRY_CODES.map(c => [c, countryName(c, lang)]).sort((a, b) => a[1].localeCompare(b[1], lang));
  return rest;
}
export const CURRENCIES = ['EUR', 'CHF', 'GBP', 'USD', 'CZK', 'PLN', 'DKK', 'SEK', 'NOK', 'HUF', 'RON', 'BGN', 'CAD', 'AUD'];
