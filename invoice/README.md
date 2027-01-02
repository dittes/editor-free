# Invoice Studio (/invoice/)

Invoices, quotes and credit notes with a logo, exported as PDF, ZUGFeRD / Factur-X, XRechnung,
KSeF (Poland) and Peppol (Belgium). Invoices can repeat every week, month or year.
Everything runs in the browser; the app uses the shared shell in `/shared/`.

| Module | What it does |
| --- | --- |
| `js/doc.js` | The document (plain JSON), undo, field addresses such as `item.<id>.price` |
| `js/calc.js` | All sums, in cents, rounded per line and per tax rate as EN 16931 asks |
| `js/layout.js` | Lays a document out on pages; the screen (`viewer.js`) and the PDF (`ops.js`) draw the same result |
| `js/einvoice.js` | Writes CII (ZUGFeRD, XRechnung) and UBL (XRechnung, Peppol) |
| `js/fa3.js` | Writes and reads KSeF files, structure FA(3); also reads FA(2) |
| `js/ids.js` | Polish and Belgian company numbers, Peppol and KSeF numbers, what each country uses by default |
| `js/eimport.js` | Opens own PDFs, ZUGFeRD PDFs, XRechnung, Peppol and KSeF files and JSON |
| `js/check.js` | What is missing by law, for e-invoices and for XRechnung, KSeF and Peppol (scopes `ks`, `pp`) |
| `js/ops.js` | PDF/A-3 writer with the attachments `factur-x.xml` and `invoice-studio.json` |
| `js/contacts.js` | Company, customers, products and the number sequences (localStorage) |
| `js/labels.js` | Words printed on documents, units, countries, number formats |
| `js/ledger.js` | Overview data: entries in localStorage (`ledger`), copies of the documents in IndexedDB `invoicestudio-documents`, open amounts, CSV, backup |
| `js/overview.js` | The window “Open and paid invoices”: filters, sums, payments |
| `js/repeat.js` | Repeating invoices: dates, moving months in texts on, calendar file, backup |
| `js/repeatview.js` | The dialog “Repeat invoice” and the window “Repeating invoices” |
| `js/giro.js` | Payment QR code (EPC069-12) |

On phones (`shared/phone.js`) the panel fills the screen as a form; a field tapped on the page is edited in a large field above the keyboard.

## Formats (as of January 2027)

- XRechnung 3.0.x. Version 4.0 is expected for 2027: the identifier is `XRECHNUNG` in `einvoice.js`.
- ZUGFeRD 2.x / Factur-X 1.x, profile EN 16931. Files stay valid under ZUGFeRD 2.6.
- KSeF: structure FA(3), in force since 1 February 2026 ([official page](https://ksef.podatki.gov.pl/informacje-ogolne-ksef-20/struktura-logiczna-fa-3/)). The app writes the file; the user adds it in the Aplikacja Podatnika KSeF. Credit notes are written as KOR with negative differences.
- Peppol BIS Billing 3.0, Belgian companies under scheme 0208. Release 3.1.0 is mandatory from 22 February 2027 ([release notes](https://docs.peppol.eu/poacc/billing/3.0/2026-Q4/release-notes/)) and rejects wrong check digits; `check.js` already does.
- The country of the seller sets the format, currency and VAT rate (`moveTo` in `doc.js`). Save still writes a PDF; for Poland and Belgium it has no ZUGFeRD inside.
- The dates in “About e-invoices” (`showEinvoiceHelp` in `app.js`) should be checked once a year.

## Repeating invoices

- The list is in localStorage (`repeats`), the invoice to repeat in IndexedDB `invoicestudio-documents` under `repeat-<id>`. Nothing runs while the app is closed: the start screen shows what is due, and a calendar file (.ics) can remind elsewhere.
- Dates are counted from the first one, so the 31st comes back after February. A new invoice carries today's date if its planned day has passed; period and texts follow the planned day.
- “Repeat this invoice…” on an invoice of a series (`data.series`) makes it the new pattern.

## Numbers

- Invoices, quotes and credit notes each have their own row. The next number continues from the one set last, on the page, in the panel or under Document › Invoice numbers.
- A number counts as soon as the document has a customer, an item or a number you typed. Until it is saved, exported or printed it is a draft: changing the number or removing the document from the recent list frees it.
- Numbers of opened invoices from others and of untouched examples do not count.
- With the year in the number, the count starts at 1 again each year; this can be switched off.

## Overview and payment reminders

- An invoice, quote or credit note gets into the overview when it is saved, exported or printed; saving it again updates the entry and keeps the payments. Examples and invoices of others stay out.
- Open amount = amount due − payments − credit notes that name the invoice number. Unpaid after the due date counts as overdue.
- A payment reminder is a document of the kind `reminder` (level 1 to 3, `claim` is the id of the invoice). It has no number and no e-invoice; the bank transfer names the invoice number. Saving it notes level and date in the overview.
- The backup in the sidebar contains the overview and its documents.

## Limits

- Prices are without VAT; one tax treatment per document (several rates are fine).
- Opening a foreign e-invoice drops attachments and adds up several surcharges; the user is told, and also
  when the recalculated total differs from the file.
- Not supported in KSeF: the margin scheme, advance and simplified invoices, VAT groups and local-government units (Podmiot3). Customers abroad and consumers need the QR code of KSeF on the page, which the official app prints.
- The app does not send anything to KSeF or Peppol.

## Tests

Serve the repository root (`python3 -m http.server 8765`), then:

    node invoice/tests/run.mjs           # works through the app
    node invoice/tests/i18n.mjs          # every text in every language
    SUITE=<xrechnung-testsuite>/src/test node invoice/tests/files.mjs   # writes 238 files, opens foreign ones
    MUSTANG=Mustang-CLI.jar python3 invoice/tests/verify.py             # official rules, sums, letters in PDFs

`verify.py` also takes the official rules for KSeF and Peppol, see its first lines. `ONLY=repeating,abroad` runs parts of `run.mjs`.

`python3 invoice/tests/i18n_src.py` regenerates `js/i18n-*.js` from its table.
