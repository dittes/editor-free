# E-book Studio

Free EPUB editor and e-book maker at [editor-free.com/ebook/](https://editor-free.com/ebook/).
Runs entirely in the browser: nothing is uploaded, no account, works offline (service worker `ebookstudio-v8`).

## Features
- Write a new book from a template (novel, non-fiction, poetry, empty) or open an existing EPUB 2 or EPUB 3 file.
- Import manuscripts: Word (.docx) and OpenDocument (.odt, with headings, lists, tables, pictures and footnotes), Markdown, HTML and plain text;
  several files at once, as a new book or into the open one. Chapters are split at headings or page breaks.
- Write view with paragraph styles, footnotes, pictures, tables, links and scene breaks; code view with a live XHTML
  check; reading preview on an e-reader, phone or tablet in white, sepia or dark.
- Pages: 20 kinds (title page, copyright, dedication, part, chapter, glossary …), drag to reorder, split, merge.
- Table of contents: built from the headings or edited by hand, optionally also as a page in the book.
- Cover designer with eight layouts, own picture, fonts and colours (1600 × 2560 pixels).
- Six book designs, own fonts and own CSS. A book that comes with its own styles keeps them until you choose a design.
- Details: title, people and roles, series, ISBN check, publisher, keywords, reading direction.
- Book check: broken links, missing pictures and descriptions, invalid markup. Accessibility metadata is written on save.
- Export EPUB, Word (.docx with styles, contents, footnotes, tables and pictures; `js/docx.js`), PDF through the print dialog, one HTML file, Markdown (ZIP when there are pictures), text, cover JPG.
- Undo/redo, drafts that survive a closed window, recent files, 6 languages, light/dark, phone layout under 760 px.

Books protected by DRM are refused. Kindle files (.azw, .mobi) cannot be opened.

## Code
Plain ES modules, no build step.
- `js/doc.js`: BookDoc (chapters as XHTML strings, assets, contents, design, metadata), undo via `doc.change(label, fn)`.
- `js/epub.js`: reads and writes EPUB. Saved books are EPUB 3 with an NCX file for older readers.
- `js/xhtml.js`: clean-up between the browser's HTML and valid XHTML; `js/page.js`: chapter ↔ editing surface.
- `js/writer.js`: editing commands inside a sandboxed iframe that never runs scripts; `js/viewer.js`: the three views;
  `js/code.js`, `js/preview.js`: code view and paged preview.
- `js/importers.js`, `js/exporters.js`, `js/cover.js`, `js/check.js`, `js/themes.js`, `js/templates.js`.
- `js/sidebar.js`, `js/inspector.js`, `js/tools.js` (dialogs), `js/drafts.js`, `js/app.js` (shell, menus, shortcuts).

Shared shell modules come from `/shared/`. Vendored: fflate (MIT), marked (MIT), and fonts under the OFL.

## Run and test
```
./start.command                          # or: python3 -m http.server 8765 in the repo root
python3 tests/fixtures.py /tmp/ebook-out/in                          # manuscripts and test books
node tests/run.mjs http://localhost:8765/ebook/ /tmp/ebook-out       # desktop + phone, light + dark
python3 tests/verify.py /tmp/ebook-out   # epubcheck on every saved book, plus HTML, Markdown and PDF
node tests/i18n.mjs http://localhost:8765/ebook/ de,fr,es,cs,pl
python3 tests/i18n_src.py                # regenerates js/i18n-<lang>.js from the text table
```
`SECTIONS=desktop,import,epub2,phone` limits `run.mjs`. `verify.py` needs `pip install epubcheck` and Java.
