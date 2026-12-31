# QR Studio

Free QR code generator, styler and scanner at [editor-free.com/qr-code/](https://editor-free.com/qr-code/).
Runs entirely in the browser: nothing is uploaded, no account, works offline (service worker `qrstudio-v1`).
Every code is static: the content sits in the code itself, so it never expires and needs no redirect service.

## Features
- Content types: website, Wi-Fi, contact (vCard 3.0), payment (EPC/GiroCode, Czech SPAYD, Polish 2D), WhatsApp, e-mail, SMS, phone, location, calendar event, plain text.
- Style: square, dots, rounded or classy modules; finder-eye frame and centre shapes; colours, linear gradient,
  transparent background, quiet zone; centre logo with clear space and cut-out (error correction H forced);
  frames with a call to action (bottom/top banner, card, speech-bubble badge). 10 templates.
- Live checks: contrast and logo-size warnings, and "Verified scannable": every change is rendered and read back with jsQR.
- Scan & decode from a picture, a pasted image or the camera; the result opens as an editable, restylable code.
- Export SVG, PDF (vector, mm width or centred on A4), PNG and WebP (256–4096 px wide) with live file sizes;
  label sheets as PDF (one code on every label or a list, own grid or Avery sizes, `js/sheet.js`);
  bulk generator (paste a list or CSV) → ZIP of SVGs/PNGs plus index.csv.
- Native file = the exported SVG with the editable settings in `<metadata id="qrstudio">`; reopening it restores everything.
- Undo/redo, recent files, 6 languages (shared `editorfree.lang`), light/dark, mobile layout under 760 px.

## Code
Plain ES modules, no build step. `js/doc.js` (QrDoc model, snapshot undo), `js/ops.js` (payload formatting/parsing,
scene builder, SVG/PNG/PDF/ZIP export, decode), `js/payment.js` (payment codes, IBAN check), `js/viewer.js`, `js/sidebar.js` (Content / Templates / Scan),
`js/inspector.js` (Style), `js/tools.js` (export, bulk, camera dialogs), `js/app.js` (shell, menus, shortcuts).
Shared shell modules come from `/shared/`. Vendored: Nayuki qrcodegen (MIT), jsQR (Apache-2.0), fflate (MIT),
pdf-lib + fontkit (from `/shared/vendor/`), Inter Bold (OFL) for PDF labels.

## Run and test
```
./start.command                          # or: python3 -m http.server 8765 in the repo root
node tests/run.mjs http://localhost:8765/qr-code/ /tmp/qr-out   # desktop + Pixel 7, light + dark
python3 tests/verify.py /tmp/qr-out      # decodes every export with zbar, checks SVG/PNG/PDF/ZIP
node tests/i18n.mjs http://localhost:8765/qr-code/ de,fr,es,cs,pl
python3 tests/i18n_src.py                # regenerates js/i18n-<lang>.js from the string table
```
`verify.py` needs `pillow pyzbar pypdf cairosvg` (optionally `pymupdf`) and the `libzbar0` system package.
