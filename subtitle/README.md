# Subtitle Studio

Free subtitle editor at [editor-free.com/subtitle/](https://editor-free.com/subtitle/). Runs entirely in the
browser: nothing is uploaded, no account, works offline (service worker `subtitlestudio-v*`).

## Features
- **Opens and saves** SRT, WebVTT, ASS/SSA, SBV, MicroDVD SUB, LRC and TTML; also writes plain text and CSV. Damaged files are read as far
  as possible, old encodings are guessed and can be changed. Saving in the original format says once what that format cannot hold.
- **Own format** `.subs` (JSON): texts, translation, style and background. Video and sound are never stored in it.
- **Edit**: list, picture and timeline with waveform; split, join, bold/italic/underline, nine places.
- **Problems**: reading speed, line length, overlaps, gaps and more for online videos, films, children or Reels, with one-click repair.
- **Times**: shift, stretch between two points (key P while playing), frame rate, tap along.
- **Translate**: side by side; with the browser's own translator (Chrome and Edge, on the device) or by copy and paste of numbered lines.
- **From the sound**: speech recognition on the device (`shared/speech.js`, shared with Video Studio).
- **Style**: 32 looks, also word by word; exported as ASS or drawn into an MP4/WebM.
  An opened ASS file shows the style most of its subtitles use; changes under Style go into that one, other styles stay as they are.
- 18 samples and 6 templates, in the six languages of the interface.
- Start with `?task=write|text|style` or `?new=<sample id>`.

## Code
Plain ES modules, no build step. Without DOM: `js/markup.js` (tags inside a text), `js/formats.js` (reading and writing files),
`js/checks.js` (problems and repairs), `js/doc.js` (SubDoc: immutable cues, times in whole ms, undo). `js/styles.js` and
`js/render.js` (looks, drawing on a canvas; preview and export use the same code), `js/media.js` (sound, waveform, video export with
Mediabunny from `video/vendor/`), `js/player.js`, `js/viewer.js` (list and picture), `js/timeline.js`, `js/sidebar.js`, `js/inspector.js`,
`js/translate.js`, `js/tools.js` (dialogs), `js/samples.js` with `js/samples-<lang>.js`, `js/app.js` (shell, menus, shortcuts).

## Run and test
```
./start.command                              # or: python3 -m http.server 8765 in the repo root
node tests/run.mjs http://localhost:8765/subtitle/ /tmp/subtitle-out   # about a minute; ONLY=formats,video,… runs parts
node tests/i18n.mjs http://localhost:8765/subtitle/                    # every window in every language
node tests/strings.mjs de                    # texts without a German translation
```
