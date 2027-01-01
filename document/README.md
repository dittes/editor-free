# Document Studio

Free word processor for DOCX files at [editor-free.com/document/](https://editor-free.com/document/).
Runs entirely in the browser: nothing is uploaded, no account, works offline (service worker `documentstudio-v1`).

## Features
- Open, edit and save Word files (.docx, .dotx) on real pages: styles, lists, tables, pictures, links, sections, columns,
  headers and footers, page numbers, footnotes and endnotes, table of contents.
- Parts that cannot be edited here (charts, formulas …) are kept and written back unchanged. Content controls around
  paragraphs stay around them when their text is edited; a control inside a line goes when that paragraph is edited.
- Comments with replies; tracked changes to accept or reject; find and replace.
- Templates (letter, report, invoice, minutes, essay, cancellation, notice), seven designs, own styles.
- Import Markdown, web pages and text. Export PDF (real text, links, bookmarks, same page breaks), HTML, Markdown, text.
- Undo/redo, drafts that survive a closed window, recent files, 6 languages, light/dark, phone layout under 760 px.
- OpenDocument files (.odt, .ott, from LibreOffice and others) are turned into a Word file while opening
  (`../shared/odt.js`) and saved as .docx. Text boxes become normal paragraphs, drawings and tracked changes are left out.

Not supported: old .doc files, password-protected files. The page break of an opened file can differ from
Word's where Word uses a font this app replaces (Calibri → Carlito, Cambria → Caladea, Georgia → Gelasio, Arial, Times
New Roman and Courier New → Liberation, all with the same widths; Verdana and others → the closest one).

## Code
Plain ES modules, no build step.
- `js/model.js`: how a document looks as HTML (its header describes the vocabulary); `js/props.js`: formatting keys;
  `js/doc.js`: WordDoc with undo through `doc.change(label, fn)`; `js/styles.js`, `js/lists.js`, `js/toc.js`.
- `js/docx-read.js`, `js/docx-write.js`, `js/ox.js`: DOCX. Untouched parts of an opened file are written back as they were.
- `js/pager.js`: page breaks (one editable flow with gaps and overlays for paper, notes, headers); `js/view.js`: zoom, positions.
- `js/editor.js`: all editing, always through `edit(label, fn)`; `js/tables.js`, `js/clip.js` (clipboard), `js/search.js`.
- `js/pdf.js`: PDF from the page as laid out on screen; `js/importers.js`, `js/exporters.js`, `js/templates.js`.
- `js/sidebar.js`, `js/inspector.js`, `js/tools.js` (dialogs), `js/drafts.js`, `js/app.js` (shell, menus, shortcuts).
- On phones (`shared/phone.js`) the text flows at the width of the screen (`setTextView` in `js/view.js`); `paged(job)` lays out real pages for exports, thumbnails and the table of contents.

Shared shell modules, pdf-lib and fontkit come from `/shared/`. Vendored: fflate (MIT), marked (MIT) and fonts (OFL, DejaVu).
`lib.js` pads the glyphs of the fonts before pdf-lib makes subsets of them; without it letters are missing in PDFs.

## Run and test
```
./start.command                          # or: python3 -m http.server 8765 in the repo root
python3 tests/fixtures.py /tmp/document-out/in                             # Word files made with python-docx and LibreOffice
node tests/run.mjs http://localhost:8765/document/ /tmp/document-out       # all sections, about 20 seconds
python3 tests/verify.py /tmp/document-out                                  # python-docx, LibreOffice page counts, letters in the PDFs
node tests/i18n.mjs http://localhost:8765/document/ de,fr,es,cs,pl         # every text translated, no overflow
python3 tests/i18n_src.py                # regenerates js/i18n-<lang>.js from the text table
```
`SECTIONS=edit,docx,import,review,layout,templates,files,phone,offline` limits `run.mjs`.
