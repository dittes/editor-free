# Audio Studio

Browser-only multitrack audio editor of the editor-free.com suite (route `/audio/`).
Everything runs on this computer: nothing is uploaded. No build step, plain ES modules.

## Start
Double-click `start.command` (macOS), or run `python3 -m http.server 8123` in this folder and open http://localhost:8123/.

## What it does
- Open MP3, WAV, FLAC, OGG, M4A and the sound of MP4/MOV/WebM videos; record from the microphone.
- Multitrack timeline: drag to select a range, drag clips by their title bar, trim by the edges,
  fade with the small squares on top, split tool, markers (M), loop (L), pinch zoom on touch.
- Properties panel: millisecond-exact selection, volume and normalize, fades (linear, exponential,
  S-curve), speed, 3-band EQ, voice cleanup (rumble filter, compression, normalize).
- Playback and export use the same Web Audio graph, so what you hear is what you export.
- Export WAV 16/24-bit and MP3 128/192/320 kbps (lamejs in a Web Worker) with live size estimates,
  ID3/INFO tags, merge with crossfade, remove silence, split at markers into a ZIP.
- Six languages (en, de, fr, es, cs, pl), light and dark theme, phone layout under 760 px.

## Files
`js/doc.js` document model and undo · `js/engine.js` playback/mixdown · `js/viewer.js` timeline ·
`js/sidebar.js`, `js/inspector.js` panels · `js/tools.js` dialogs and export · `js/ops.js` decode/encode ·
`js/app.js` shell. Shared shell modules (`ui.js`, `store.js`, `i18n.js`, `icons.js`, `recent.js`,
`css/app.css`) are copies from PDF Studio; `css/audio.css` holds the amber theme and audio layout.

## Tests
```
python3 tests/make-fixtures.py tests/out      # sine, voice, merge and video fixtures (needs ffmpeg)
python3 -m http.server 8123 &
CHROME=/path/to/chrome node tests/run.mjs     # SECTIONS=desktop,dark,phone,lang to run parts
```
Exported files are checked independently by `tests/verify.py` (Python wave + numpy, ffprobe).
