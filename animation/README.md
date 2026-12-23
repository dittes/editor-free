# Animation Studio

GIF maker and animation editor in the browser: `https://editor-free.com/animation/`. No build step, no server.
Start it locally with `start.command`, or serve the repository root and open `/animation/`.

## How it works

An open animation (`js/doc.js`) is plain data: size, frames per second, length, loop, background and a list of
layers (`text`, `shape`, `image`, `frames`). Undo keeps copies of that data. Pictures are stored once in
`doc.assets` and never change, a drawn frame becomes a new picture.

| File | Task |
| --- | --- |
| `js/app.js` | Shell: menus, toolbar, tabs, files, shortcuts, start screen, the `actions` used everywhere |
| `js/anim.js` | Easings, keyframes, ready-made movements (`ENTER`, `LOOP`) |
| `js/render.js` | Draws the animation at a point in time; the canvas, thumbnails and every export use it |
| `js/viewer.js` | Canvas: play, select, move, scale, rotate, draw frame by frame, type |
| `js/timeline.js` | Timeline with keyframes, frame strip, transport |
| `js/ops.js` | Edits to layers and frames |
| `js/sidebar.js`, `js/inspector.js` | Panels left and right |
| `js/tools.js` | Dialogs: new, size, crop, video and pictures to frames, export |
| `js/formats.js`, `js/exporters.js` | Reading and writing files, sticker presets, file size limit |
| `js/templates.js` | The 12 templates |
| `../shared/anim/` | GIF, APNG and animated WebP reader and writer (also for other studios) |

- Frame timing: if nothing moves smoothly, exports keep the exact duration of every frame (`doc.times()`).
- A repeated movement is rounded to a whole number of rounds, so loops have no jump.
- Projects are `.anim` files: a ZIP with `project.json` and the pictures.
- MP4 and WebM use Mediabunny with the browser's own encoders. Animated WebP needs a browser that can write WebP pictures.

## Tests

Serve the repository root on port 8140, then:

    node animation/tests/run.mjs            # SECTIONS=press,edit,motion,frames,files,export,phone,lang  LANGS=de,fr
    python3 animation/tests/verify.py       # opens the exported files with Pillow and ffprobe
    node shared/tests/anim.mjs && python3 shared/tests/anim_verify.py

Texts are in `tests/strings.tsv`; run `python3 animation/tests/i18n_build.py` after a change.
