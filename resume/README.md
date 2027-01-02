# Resume Studio

A resume and cover-letter editor for editor-free.com/resume that runs entirely in the browser. Your resume is written, laid out and exported on your computer and is never uploaded.

## Start it

Browsers do not load the app's modules from a `file://` address, so it needs a small local web server.

- **Mac:** double-click `start.command` (the first time, right-click it and choose Open). It starts a server and opens http://localhost:8000.
- **Any system with Python 3:** in this folder run `python3 -m http.server 8000`, then open http://localhost:8000.

To put it on a website, upload the whole folder to any static host (for example as `/resume/`). No server code is needed. It works offline once loaded and can be installed as an app from the address bar.

## What it does

- **Edit right on the page (WYSIWYG):** the page you see is exactly the PDF you get. Click any text to type in it. Hover an entry for handles to drag it, add a bullet below or delete it. In a bullet, Enter starts a new bullet and Backspace at the start joins it with the one above. `**double asterisks**` (or Ctrl/Cmd+B) make text bold. Everything has undo and redo.
- **10 ATS-safe templates** (single and two-column) with live thumbnails of your own content. Switching never loses anything.
- **Design:** four bundled fonts (Inter, Source Serif 4, IBM Plex Sans, DejaVu Sans), accent colours, A4 or US Letter, margins, font size, line and section spacing, Fit to one page, photo with crop and roundness.
- **Sections:** summary, experience, education, skills, projects, certifications, languages and custom sections. Drag to reorder, hide, rename, move between sidebar and main column.
- **ATS check:** contact details, reading order, length, weak verbs, measurable results, and keyword match against a pasted job description, with "Add to skills".
- **Matching cover letter** with the same name, contacts and design, in its own tab.
- **Export:** PDF with real, selectable text in logical reading order, embedded fonts, clickable links and metadata. Optionally the editable data is attached, so the PDF reopens in Resume Studio exactly as it was. Also Word (`.docx`, with real headings and lists, colours and columns of the template, and common Word fonts instead of the bundled ones), JSON Resume (`.json`), plain text (`.txt`) and print.
- **Import:** your existing PDF or Word resume (best effort, split into sections) or a JSON Resume file.
- **Phones and tablets:** below 760 px wide the menus move into a menu button, the sidebar becomes a drawer and the properties a bottom sheet. Pinch to zoom.
- **Languages:** English, German, French, Spanish, Czech and Polish, chosen from the browser language or under Help → Language.

## Folder layout

- `index.html`, `css/` and `js/` contain the app. `css/app.css`, `js/ui.js`, `store.js`, `i18n.js`, `icons.js` and `recent.js` follow PDF Studio (accent changed to indigo).
- `js/layout.js` lays out pages; the same result is drawn on screen (`viewer.js`) and written to the PDF (`ops.js`).
- `js/pdftext.js` reads any PDF as lines in reading order (columns, bold text, bullet points, page numbers), `js/docx.js` writes and reads Word files. `js/parse.js` sorts the lines of both into sections and entries: dates mark the entries, and the first entry of a section shows how the others are built.
- `js/i18n-<lang>.js` hold the translations; keys are the English text.
- `vendor/` contains pdf-lib, fontkit, PDF.js and the fonts (open licences, see `vendor/fonts/LICENSE.txt`).
- On phones (`shared/phone.js`) the panel fills the screen as a form; a field tapped on the page is edited in a large field above the keyboard.

## Tests

With the app served at http://127.0.0.1:8765 (`python3 -m http.server 8765 --bind 127.0.0.1`):

- `python3 tests/run_tests.py` runs Playwright on desktop and mobile in light and dark mode: no console errors, no missing strings in all six languages, Word files written and read back, 13 resumes in typical layouts read from PDF, inline editing with undo and redo, all templates, PDF export.
- Every exported PDF is checked by `tests/verify_pdf.py`, which uses only pypdf and pdfplumber: all entered text is selectable, in logical reading order, fonts are embedded, page size, links and the attached source. You can run it on any PDF: `python3 tests/verify_pdf.py resume.pdf resume.json`.

`RS_PART=desktop`, `mobile`, `languages`, `word` or `import` runs one part.

Needs `pip install playwright pypdf pdfplumber python-docx` and Chrome.
