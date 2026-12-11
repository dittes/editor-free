# Photo Studio

Photo Studio is the photo editor of the editor-free.com suite (route `/photo/`). It runs entirely in
the browser, and photos never leave the device. It uses the same shell, design system and no-build
setup as PDF Studio (see `../../BLUEPRINT.md`). The accent colour is teal.

## Start

- Mac: double-click `start.command`. It serves this folder on http://localhost:8000 and opens it.
- Anywhere else: run `python3 -m http.server` in this folder and open the address it prints.

ES modules need an http server, so opening `index.html` directly from disk does not work.

## What it does

- **Open:** JPG, PNG, WebP, AVIF, GIF, BMP, SVG and HEIC/HEIF (HEIC through libheif, loaded on first use).
  You can also paste from the clipboard, drop files on the window, or take a photo on a phone.
- **Crop & rotate:** free or fixed aspect ratios (1:1, 4:5, 3:2, 4:3, 16:9, 9:16, original), rule-of-thirds grid,
  rotate in 90° steps and flip. Nothing is cut until you save, so a crop can be changed later.
- **Adjust & filters:** exposure, contrast, saturation, temperature, sharpness and vignette, plus Auto-enhance
  and the presets B&W, Warm, Cool, Vivid, Fade, Noir, Sepia and Vintage. Drag the split line to compare
  before and after (`\`).
- **Annotate & redact:** text, arrows, rectangles, ellipses, freehand drawing, blur and pixelate boxes. Each one
  is a layer that can be moved, restyled, hidden, reordered or deleted.
- **Watermark:** text or logo image, in a corner or tiled, with opacity and angle.
- **Resize:** pixels or percent, locked proportions, social media presets.
- **Compress:** the dialog shows the real file size for each level before you save, or finds the best quality
  under a target size in KB.
- **Convert / Save as:** JPG, PNG, WebP, AVIF (where the browser can encode it) and ICO (16–256 px), with live
  file sizes.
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
| `js/tools.js` | Dialogs: resize, compress, convert/save as, watermark, batch |
| `js/app.js` | Menus, toolbar, files, shortcuts, start screen, phone layout |
| `js/i18n-xx.js` | Translations; keys are the English text used in the code |
| `vendor/` | exifr, UPNG.js + pako, fflate, libheif (each with its licence) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and app install |
| `tests/` | Playwright tests (see below) |

## Tests

The tests in `tests/` use Playwright for Python with Chrome, and Pillow, pillow-heif and exiftool to check the
exported files independently.

```sh
python3 -m http.server 8765 &      # in this folder
cd tests && ./run_all.sh
```

They cover opening JPG/PNG/HEIC with EXIF orientation, crop, rotate, filters, every overlay type, undo/redo,
every tool dialog, exported dimensions and formats, GPS and EXIF removal, transparency, ICO sizes, the batch
ZIP, no missing translations in all five languages, the phone layout on a Pixel 7, light and dark themes, and
no console errors anywhere.
