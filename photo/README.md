# Photo Studio

Photo Studio is the photo editor of the editor-free.com suite (route `/photo/`). It runs entirely in
the browser, and photos never leave the device. It uses the same shell, design system and no-build
setup as PDF Studio (see `../../BLUEPRINT.md`). The accent colour is teal.

## Start

- Mac: double-click `start.command`. It serves this folder on http://localhost:8000 and opens it.
- Anywhere else: run `python3 -m http.server` in this folder and open the address it prints.

ES modules need an http server, so opening `index.html` directly from disk does not work.

## What it does

- **Open:** JPG, PNG, WebP, AVIF, GIF, BMP, SVG, TIFF, HEIC/HEIF (HEIC through libheif, loaded on first use)
  and camera RAW files (the full-size preview that the camera stores inside).
  You can also paste from the clipboard, drop files on the window, or take a photo on a phone.
- **Crop & rotate:** free or fixed aspect ratios (1:1, 4:5, 3:2, 4:3, 16:9, 9:16, original), rule-of-thirds grid,
  straighten by any angle, rotate in 90° steps and flip. Nothing is cut until you save, so a crop can be changed later.
- **Adjust & filters:** light, colour and detail sliders, a tone curve with histogram (`shared/curves.js`),
  Auto-enhance, and 14 filters with adjustable strength. Drag the split line to compare
  before and after (`\`).
- **Annotate & redact:** text, arrows, rectangles, ellipses, freehand drawing, blur and pixelate boxes. Each one
  is a layer that can be moved, restyled, hidden, reordered or deleted.
- **Remove background:** cuts out people, animals and products with an AI model on the device. Refine the edges with a
  brush, keep the result transparent or put a colour, gradient, the blurred original or another picture behind it.
- **Remove objects:** paint over something and a second model fills the area from its surroundings.
- **Templates:** 12 social posts, 12 collage layouts, 6 product pictures (these cut out the product). A design is an
  empty canvas with picture frames, text and shapes; `?new=<template id>` opens one directly.
- **Passport photo:** sizes per country with a head guide, 600 dpi in the file, and a print sheet for photo paper or A4.
- **Watermark:** text or logo image, in a corner or tiled, with opacity and angle.
- **Resize:** pixels or percent, locked proportions, social media presets.
- **Compress:** the dialog shows the real file size for each level before you save, or finds the best quality
  under a target size in KB.
- **Convert / Save as:** JPG, PNG, WebP, AVIF (where the browser can encode it) and ICO (16–256 px), with live
  file sizes.
- **Project files:** `.photo` keeps the original picture and every edit. Unsaved work is offered again on the next visit
  (`shared/unsaved.js`).
- **Metadata:** the EXIF panel shows camera, lens, exposure and location. By default saving keeps camera details
  and removes the GPS location; "Strip all metadata" removes everything.
- **Batch convert:** many photos in one go to JPG/PNG/WebP, optional resize and metadata removal, downloaded as a ZIP.
- Full undo and redo with a history panel, keyboard shortcuts (press `?`), dark mode, offline use as an
  installable app, and six interface languages (English, German, French, Spanish, Czech, Polish).
- Phones (narrower than 760 px): hamburger menu, slide-in sidebar, properties as a bottom sheet,
  a compact crop bar, pinch to zoom, and "Take photo" opens the camera.

## Files

| Path | Purpose |
| --- | --- |
| `index.html`, `css/app.css` | Shell and design system, shared with the suite (only the accent tokens differ) |
| `css/photo.css` | Photo-specific workspace styles |
| `js/ui.js`, `js/store.js`, `js/i18n.js`, `js/icons.js`, `js/recent.js` | Shared modules (copied per app) |
| `js/doc.js` | `PhotoDoc`: the source photo plus crop, rotation, flips, adjustments and overlay objects, with undo |
| `js/pixels.js` | Adjustment and filter pipeline, blur, pixelate, auto-enhance |
| `js/objects.js` | Drawing, hit-testing and geometry of overlay objects |
| `js/ops.js` | Decoding, full-resolution rendering, encoders (JPG/PNG/WebP/AVIF/ICO), EXIF cleaning, batch conversion |
| `js/viewer.js`, `js/sidebar.js`, `js/inspector.js` | Canvas view with tools, side panels, properties panel |
| `js/templates.js`, `js/gallery.js` | Template definitions and sizes; gallery, passport photo, print sheet, filling frames |
| `js/ai.js`, `js/ai-worker.js` | Download, cache and run the models; cutout edges and patches |
| `js/tools.js` | Dialogs: resize, compress, convert/save as, watermark, batch |
| `js/app.js` | Menus, toolbar, files, shortcuts, start screen, phone layout |
| `js/i18n-xx.js` | Translations; keys are the English text used in the code |
| `vendor/` | exifr, UPNG.js + pako, fflate, libheif, ONNX Runtime Web, fonts for templates (each with its licence) |
| `vendor/models/` | The two AI models, see [vendor/models/README.md](vendor/models/README.md) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and app install |
| `tests/` | Playwright tests (see below) |

## AI models

Nothing is loaded until somebody uses the feature and agrees to the download. The models and ONNX Runtime come from this
site, never from another host. They are kept in their own cache (`photomodels-1`), so an app update does not download
them again; raise that name when a model file changes. WebGPU is used on computers that have it;
without it a background takes 10 to 20 seconds. If WebGPU fails, the app switches to WebAssembly by itself.

`PhotoDoc` stores a cutout as a mask plus brush strokes and a removed object as a patch, all in pixels of the original
photo. The photo itself is never changed, so every step can be undone.

## Tests

The tests in `tests/` use Playwright for Python with Chrome, and Pillow, pillow-heif and exiftool to check the
exported files independently.

```sh
python3 -m http.server 8765 &      # in this folder
cd tests && ./run_all.sh
```

`t_cutout.py` runs the real models and takes about a minute. The tests cover opening JPG/PNG/HEIC with EXIF orientation, crop, rotate, filters, every overlay type, undo/redo,
every tool dialog, exported dimensions and formats, GPS and EXIF removal, transparency, ICO sizes, the batch
ZIP, no missing translations in all five languages, the phone layout on a Pixel 7, light and dark themes, and
no console errors anywhere.
