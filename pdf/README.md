# PDF Studio

A PDF editor that runs entirely in the browser. Files are opened, edited and saved on your computer and are never uploaded.

## Start it

Browsers do not load the app's modules from a `file://` address, so it needs a small local web server.

- **Mac:** double-click `start.command` (the first time, right-click it and choose Open). It starts a server and opens http://localhost:8000.
- **Any system with Python 3:** in this folder run `python3 -m http.server 8000`, then open http://localhost:8000.

Chrome or Edge give the best experience. There, Ctrl/Cmd+S saves straight back to the file you opened, and the app can be installed as a desktop app from the address bar. Firefox and Safari work too, but they save by downloading a copy.

To put it on a website, upload the whole folder to any static host. No server code is needed.

## What it does

- **View:** thumbnails, bookmarks, search with highlight, find and replace, zoom and fit modes, dark mode, tabs for several files, and a list of recent files.
- **Edit right on the page (WYSIWYG):**
  - With the Edit tool, every text paragraph and image is outlined. You can also double-click text with the Select tool.
  - Click text to type in it at that exact spot, in the font, colours and spacing the page already uses (letters missing in a partly embedded font are taken from a similar one). The original text is really removed from the PDF when you save, not hidden under a white box.
  - Drag an image to move it, use its handles to resize it, or press Delete to remove it. The original image data is kept, so nothing is re-compressed.
- **Annotate:**
  - Add new text.
  - Marking: highlight, underline and strike-through.
  - Drawing: pen, shapes, lines and arrows.
  - Other: notes, stamps, images and whiteout. Everything supports undo and redo.
- **Sign:** draw, type or upload a signature, and save it in the browser for next time.
- **Forms:** fill in form fields, then optionally flatten them. Create your own text fields, checkboxes, drop-down lists, option buttons and signature fields (Insert → Form field).
- **Unsaved work:** changes are kept in this browser (`js/drafts.js`, IndexedDB `pdfstudio-drafts`) until the file is saved or closed. After a crash the start screen offers them under “Not saved yet”.
- **Templates** (File → New from template): fillable forms, planners, a calendar for any month, checklists and writing paper, in A4 or US Letter and in the language of the app. They are drawn in `js/templates.js`. A link like `/pdf/?new=week` opens one directly.
- **Links:** drag a box and link it to a web address or a page in the document.
- **Pages:** reorder by drag and drop, rotate, delete, duplicate, insert blank pages or pages from other files, extract pages, and a full-window page organiser.
- **Tools:**
  - Merge, split and crop.
  - Compress, watermark, page numbers, and header and footer.
  - Redaction: content is really removed.
  - Password protection (AES-256), and OCR in English, German, French, Spanish, Czech and Polish.
  - Remove blank pages and edit metadata.
  - Export to images, text, Word or Excel, and create a PDF from images.
- **More tools:** export to PowerPoint, extract the images contained in a PDF, repair damaged files, optimise for the web, remove a known password, compare two documents side by side, convert to greyscale, several pages per sheet, change the page size, reverse the page order, and scan pages with the phone or laptop camera.
- **Phones and tablets:** below 760 px wide the menus move into a menu button, the sidebar becomes a drawer and the properties a bottom sheet. Pinch to zoom, draw with a finger. The camera needs https or localhost.
- **Languages:** English, German, French, Spanish, Czech and Polish, chosen from the browser language or in the menu under Language.

## Folder layout

- `index.html`, `css/` and `js/` contain the app.
- `js/ops.js` holds the PDF operations, taken from the ohfis tools.
- `vendor/` contains the bundled libraries: PDF.js, pdf-lib, qpdf (WebAssembly), Tesseract with data for English, German, French, Spanish, Czech and Polish (`tesseract/lang/`, the `4.0.0_best_int` files of the npm packages `@tesseract.js-data/<lang>`), fflate, and DejaVu fonts.
- On phones (`shared/phone.js`) text and form fields of a page are typed in a large field above the keyboard (`editDocked`, `dockField` in `js/viewer.js`).
