# Font Studio

Create, edit and convert fonts in the browser. Route `/font/`, app-id `fontstudio`, storage prefix `fontstudio.`. Plain ES modules, no build step; the shell comes from `/shared/`.

## What it does

- Create a font from scratch (pen, brush, shapes), from one of nine templates, or from traced letters (SVG, PNG, photo).
- Turn handwriting into a font: print the sheet, fill it in, photograph or scan it. Crooked and shaded photos are straightened.
- Edit TTF, OTF, WOFF, WOFF2 and TTC: outlines, side bearings, kerning, names, licence, metrics.
- Build accented letters, space letters automatically, merge overlaps, check the font.
- Export TTF, OTF, WOFF2 and WOFF, whole or reduced to some characters; web-font kit; batch conversion; static fonts from variable ones; specimen PDF.

## Code

| File | Job |
| --- | --- |
| `js/otf/parse.js`, `build.js` | sfnt → `FontDoc` data and back; untouched tables of an opened font are kept |
| `js/otf/glyf.js`, `cff.js` | TrueType and PostScript outlines, both shown as cubic paths |
| `js/otf/hb.js` | Subsetting and instancing with HarfBuzz (WASM, a fresh instance per job because memory is fixed at 64 MB) |
| `js/doc.js` | `FontDoc`: glyphs, kerning, undo |
| `js/ops.js`, `outline.js`, `svgpath.js` | Spacing, accents, brush, tracing, booleans, SVG import |
| `js/sheet.js` | The handwriting sheet: PDF, and finding the letters in a photo of it |
| `js/templates.js`, `skeleton.js` | Templates: centre lines and pixel sheets that are expanded into outlines |
| `js/viewer.js`, `grid.js`, `editor.js`, `spacing.js`, `preview.js` | The four views |
| `js/tools.js` | Dialogs and exports |

A font made here is saved as TTF with a private `EFsd` table that holds the exact cubic drawing, so reopening it loses nothing. Exports in other formats leave the table out.

## Tests

```
python3 -m http.server 8140                                   # in the repo root
node font/tests/run.mjs http://localhost:8140/font/ /tmp/out  # FONTS=a.ttf,b.otf adds real fonts, PARTS=x.ttf one whose Ǎ is a composite, SECTIONS=desktop,edit,files,dark,phone
python3 -I font/tests/verify.py /tmp/out                      # fontTools and HarfBuzz check the exported files
node font/tests/i18n.mjs http://localhost:8140/font/          # no missing translations
```

Translations live in `tests/i18n_src.py`; run it to regenerate `js/i18n-*.js`.

Vendored: fflate, Paper.js core, woff2-encoder (Google's WOFF2 library) and HarfBuzz subset.
