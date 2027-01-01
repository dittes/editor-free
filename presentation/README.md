# Presentation Studio

A presentation editor that runs entirely in the browser. Decks are opened, edited, presented and exported on your computer and are never uploaded. Part of the editor-free.com suite, served from `/presentation/`.

## Start it

Browsers do not load the app's modules from a `file://` address, so it needs a small local web server. The app uses the suite's shared files in `../shared/`, so serve the whole `editor-free` folder.

- **Mac:** double-click `start.command` (the first time, right-click it and choose Open). It starts a server and opens http://localhost:8000/presentation/.
- **Any system with Python 3:** in the `editor-free` folder run `python3 -m http.server 8000`, then open http://localhost:8000/presentation/.

Chrome or Edge give the best experience. There, Ctrl/Cmd+S saves straight back to the .pptx you opened, and the app can be installed as a desktop app from the address bar (it then opens .pptx and .odp files from the system). Firefox and Safari work too, but they save by downloading a copy.

## What it does

- **Files:** opens PowerPoint (.pptx, .ppsx, .potx) and OpenDocument (.odp) decks with text, bullets, shapes, pictures, tables, charts, backgrounds, hidden slides, transitions and speaker notes. Saves PowerPoint (.pptx) and exports PDF (fonts embedded, optional notes pages), PNG, JPEG or SVG images (zipped), a standalone HTML slideshow and JSON.
- **Editor:** select, move, resize and rotate objects with handles, smart guides and snapping; marquee selection, arrow-key nudging, align and distribute, z-order, copy and paste, undo and redo for every change. Rich text editing in place with bold, italic, underline, colour, size, alignment, bullets, numbering and indent levels. Text boxes, 18 shapes, lines and arrows (dashed, with one or two heads), groups, find and replace, slide numbers and a footer, images (drag, paste or pick), editable tables and charts (column, bar, line, area, pie, donut, scatter) with a data editor.
- **Videos:** insert, drop or paste a video, move and resize it, crop, trim, loop or mute it, and choose the preview picture. It starts on the next click or by itself, and plays in the slideshow and in the HTML export. PowerPoint files keep the original video file with its trim, crop and playback settings, also when the browser cannot play its format. PDF and image exports show the preview picture.
- **Slides:** thumbnails you drag to reorder, eight layouts, backgrounds (theme, colour, gradient or picture), transitions (fade, slide, zoom), hidden slides, 16:9 or 4:3, speaker notes.
- **Design:** eight themes and a theme & brand colours dialog that recolours and refonts the whole deck (Inter, Plus Jakarta Sans and Source Serif 4, self-hosted).
- **Animations:** objects or single paragraphs appear, fade or fly in on a click, with or after the one before. They play in the slideshow and in the HTML export, and are read from and written to PowerPoint files.
- **Templates:** startup pitch deck, project proposal, quarterly KPI report, product launch keynote, portfolio, workshop, roadmap and event deck, each with its own cover. The sample text is in the visitor's language (`js/template-text.js`).
- **Present:** F5 starts a full-screen slideshow with transitions, black and white screens, slide jumping, a presenter view with timer, notes and next slide (also in a window of its own for a second screen), a pen, a laser pointer and an overview of all slides, and swipe on touch screens.
- **Tools:** convert PowerPoint or ODP files to PDF in bulk, merge presentations, export slides as images.
- **Languages:** English, German, French, Spanish, Czech and Polish.
- **Phones and tablets:** below 760 px wide the menus move into a menu button, the slide list becomes a drawer and the format panel a bottom sheet. Larger handles, pinch to zoom, swipe in the slideshow.

## Files from PowerPoint

An opened .pptx is kept as it is, and saving writes into it: what nobody edited goes back unchanged, also what this editor does not show (layouts, sections, SmartArt, effects).

- `js/pptx-keep.js` holds the opened file and puts it together again on saving. Every slide and object from it carries `xl`, the place it came from. New and heavily changed objects are written by PptxGenJS and copied in.
- `js/pptx-patch.js` changes only what was edited in a shape's XML (place, text, fill, line, table cells).
- `js/pptx-outline.js` turns PowerPoint shapes without a counterpart here into an outline, so they show and can be recoloured.

With another slide size (16:9 or 4:3) the file is built anew, and the app says so.

## Tests

`tests/run.mjs` drives the app with Playwright on desktop and a Pixel 7, in light and dark mode and in all six languages. The video tests make their clips with ffmpeg. Every exported file is checked independently with Python (`tests/verify.py`: python-pptx for slides, text, tables, charts and notes; pypdf for PDF pages, text and fonts; zipfile and Pillow for images).

```
python3 -m http.server 8130 &          # in the editor-free folder
node tests/run.mjs http://localhost:8130/presentation/
```

Libraries (in `vendor/`, loaded only when needed): PptxGenJS (MIT), pdf-lib with fontkit (MIT), fflate (MIT), and the fonts Inter, Plus Jakarta Sans and Source Serif 4 (SIL OFL).
