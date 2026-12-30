# Invoice Studio (/invoice/)

Invoices, quotes and credit notes with a logo, exported as PDF, ZUGFeRD / Factur-X and XRechnung.
Everything runs in the browser; the app uses the shared shell in `/shared/`.

| Module | What it does |
| --- | --- |
| `js/doc.js` | The document (plain JSON), undo, field addresses such as `item.<id>.price` |
| `js/calc.js` | All sums, in cents, rounded per line and per tax rate as EN 16931 asks |
| `js/layout.js` | Lays a document out on pages; the screen (`viewer.js`) and the PDF (`ops.js`) draw the same result |
| `js/einvoice.js` | Writes CII (ZUGFeRD, XRechnung) and UBL (XRechnung) |
| `js/eimport.js` | Opens own PDFs, ZUGFeRD PDFs, XRechnung files and JSON |
| `js/check.js` | What is missing by law, for e-invoices and for XRechnung |
| `js/ops.js` | PDF/A-3 writer with the attachments `factur-x.xml` and `invoice-studio.json` |
| `js/contacts.js` | Company, customers, products and the number sequences (localStorage) |
| `js/labels.js` | Words printed on documents, units, countries, number formats |
| `js/giro.js` | Payment QR code (EPC069-12) |

## Formats (as of December 2026)

- XRechnung 3.0.x. Version 4.0 is expected for 2027: the identifier is `XRECHNUNG` in `einvoice.js`.
- ZUGFeRD 2.x / Factur-X 1.x, profile EN 16931. Files stay valid under ZUGFeRD 2.6.

## Numbers

- Invoices, quotes and credit notes each have their own row. The next number continues from the one set last, on the page, in the panel or under Document › Invoice numbers.
- A number counts as soon as the document has a customer, an item or a number you typed. Until it is saved, exported or printed it is a draft: changing the number or removing the document from the recent list frees it.
- Numbers of opened invoices from others and of untouched examples do not count.
- With the year in the number, the count starts at 1 again each year; this can be switched off.

## Limits

- Prices are without VAT; one tax treatment per document (several rates are fine).
- Opening a foreign e-invoice drops attachments and adds up several surcharges; the user is told, and also
  when the recalculated total differs from the file.

## Tests

Serve the repository root (`python3 -m http.server 8765`), then:

    node invoice/tests/run.mjs           # works through the app
    node invoice/tests/i18n.mjs          # every text in every language
    SUITE=<xrechnung-testsuite>/src/test node invoice/tests/files.mjs   # writes 118 files, opens foreign ones
    MUSTANG=Mustang-CLI.jar python3 invoice/tests/verify.py             # official rules, sums, letters in PDFs

`python3 invoice/tests/i18n_src.py` regenerates `js/i18n-*.js` from its table.
