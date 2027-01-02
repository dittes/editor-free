# Video Studio

A video editor that runs entirely in the browser. Videos are opened, edited and exported on your own computer; nothing is uploaded. Part of the editor-free.com suite (route `/video/`), built on the same shell, design system and no-build architecture as PDF Studio.

## Start

Double-click `start.command` (macOS), or run in this folder:

    python3 -m http.server 8000

then open http://localhost:8000/. Any plain static server works. No build step, no special headers (no SharedArrayBuffer, no COOP/COEP).

## What it does

**Editor (WYSIWYG)**
- Live preview with play/pause (Space), frame step (← →, Shift = 10 frames), J/K/L, loop, timecode, save frame as PNG, full screen.
- Move, scale, rotate, crop (R) and type text (T) directly on the video, with centre and edge snapping.
- Multi-track timeline (video, audio, text, subtitles): zoomable ruler, draggable playhead, drag to move, trim handles, split at playhead (S), razor tool (B), ripple delete (Shift+Delete), snapping (Alt disables it), thumbnails and waveforms, pinch zoom on touch.
- Inspector: In/Out/Start/Duration timecodes, speed 0.25×–4×, volume 0–200 %, mute, fades, detach audio, Fit/Fill/blurred background, scale/rotation/opacity/flip, crop with aspect presets, text font/size/colour/background/outline/position.
- Sidebar: Media bin (drag to timeline), text presets, Subtitles (SRT/VTT import, cue editor, export), Export presets.
- Undo/redo for every edit, copy/paste/duplicate clips, projects saved as `.vstudio` (zip with the media inside).

**Templates**: 15 projects (intros and endings, Reels and Stories, slideshows) for 16:9, 9:16, 1:1 and 4:5, and 8 lower thirds. A template is a function in `js/templates.js` that fills an ordinary project with ordinary clips, so everything stays editable. Places for the visitor's own files are "slots" (coloured clips that a dropped file replaces).

**Transitions**: 12, set on the cut buttons in the timeline or in the sidebar. A transition belongs to the incoming clip (`clip.transition = {type, dir, dur}`) and plays during its first seconds while the clip before runs on; without spare footage its last picture is held. The length of the video never changes.

**Colour and green screen** (`js/effects.js`): 8 looks with strength, warmth and dark edges (`clip.fx`), and one colour made transparent (`clip.key`; its colour is read from the edges of the picture, or picked in the video). One WebGL shader draws both for the preview and every export. It also does brightness, contrast and saturation where the canvas has no filters (Safari).

**Sound**: voice-overs recorded while the video plays, removing background noise (`js/sound.js`, `../shared/denoise.js`; the result is a FLAC file on an audio track), and speed changes that keep the pitch (`clip.keepPitch`; Audio Studio's worker does the export, the browser the preview).

**Several clips at once**: Shift or Ctrl/Cmd + click, a frame drawn with the mouse on empty ground of the timeline, Ctrl/Cmd + A, or the button "Select several clips" (for touch screens). `state.selected` holds their ids, `state.selection` is the one chosen last. They are moved (also on the video and to other tracks), copied, split, deleted, muted and changed together; `doc.resolveOverlaps(clip, group)` keeps them from cutting each other.

**Movement path** (P, `js/path.js`): a clip travels along a line that is drawn on the video (`clip.path`). Points are distances from the clip's own place, so moving the clip moves the path. `placed(clip, time, aspect)` gives the clip as it is at a moment; preview, handles and exports all use it.

**Videos the browser cannot play** (HEVC from iPhones in many browsers): one question when they are opened and before an export, and a notice above the black picture. `ops.transcodeForEditing` makes an H.264 MP4 of at most Full HD and reads the file from disk bit by bit.

**Freeze frame** (F): splits the clip and puts the picture between the halves. **Unsaved work** is kept in the browser until it is saved or closed (`../shared/keep.js`), up to 2 GB of media.

**Automatic subtitles**: Whisper base (int8, multilingual) with ONNX Runtime Web in a worker (`js/speech-worker.js`). About 92 MB are loaded from `vendor/` when the feature is first used and kept in the cache `videospeech-base-1`; `sw.js` leaves these files alone. One thread only, because GitHub Pages cannot send the headers for more. Roughly half the length of the recording on a laptop.

**Start screen tasks**: Trim & cut (fast key-frame copy or frame-accurate), Compress (size estimates, fit into 8/25/50 MB), Convert (MP4 H.264, WebM VP9, GIF), Merge, Crop & resize (16:9, 9:16, 1:1, 4:5, 4:3, 21:9 with bars/fill/blurred background), Audio (extract MP3/WAV, mute, replace), Change speed, Add subtitles (burned in).

**Languages**: English, Deutsch (du), Français, Español, Čeština, Polski (Help > Language). **Mobile** (< 760 px): hamburger menu with drill-down, sidebar drawer, inspector bottom sheet, touch timeline.

## How export works

1. **WebCodecs** (default): frames are composed on an OffscreenCanvas and encoded with the browser's hardware encoder, muxed with mp4-muxer (H.264 + AAC) or webm-muxer (VP9 + Opus). Where the browser has no AAC encoder (e.g. Chrome on Linux), Mediabunny's AAC WebAssembly encoder is used.
2. **Compatibility (ffmpeg.wasm, single-threaded)**: used automatically when WebCodecs is missing, or on request (Export > Advanced). Produces H.264/AAC MP4 or VP8/Vorbis WebM (VP9 and stereo Opus crash in this ffmpeg.wasm build). Also used for GIF and for converting files the browser cannot decode.
3. **Fast trim**: Mediabunny copies the packets without re-encoding.

Decoding and probing use Mediabunny. Libraries load only when needed.

## Folder layout

    index.html, manifest.webmanifest, sw.js (offline cache), start.command
    css/app.css      shared design system (verbatim copy), css/video.css (violet accent + video UI)
    js/ui.js, store.js, i18n.js, icons.js, recent.js, lib.js   shared shell modules (copied)
    js/templates.js, gallery.js   templates, lower thirds, the gallery with its form
    js/transitions.js, transition-panel.js   the effects and their sidebar tab
    js/titles.js, backdrops.js   text designs and animations, drawn backgrounds
    js/speech*.js    automatic subtitles: dialog, model files, recogniser, worker (shared window: ../shared/speech.js)
    js/path.js       movement along a path
    js/effects.js    looks, green screen (WebGL); js/sound.js voice-over, noise
    tests/           see below
    js/doc.js        VideoDoc: sources, settings, tracks, clips, snapshot undo/redo
    js/media.js      probing, thumbnails, waveforms
    js/render.js     frame compositor shared by preview and export
    js/player.js     real-time preview
    js/viewer.js     preview + stage handles + timeline layout
    js/timeline.js   multi-track timeline
    js/sidebar.js, inspector.js, tools.js (task dialogs), ops.js (export/convert/trim/subtitles), app.js
    js/i18n-de|fr|es|cs|pl.js   translations (keys are the English text)
    vendor/          mediabunny, mp4-muxer, webm-muxer, ffmpeg.wasm, fflate, onnxruntime, whisper, fonts (Anton)

Storage keys use the prefix `videostudio.`.

`../shared/sound-spans.js` finds holes in the sound of browser recordings (Chrome drops sound on a busy computer) and
puts what follows back in its place; Screen Recorder uses it too.

## Tests

Need ffmpeg and ffprobe. Serve the repository root first (`python3 -m http.server 8140`).

    sh tests/fixtures.sh /tmp/video-fx
    node tests/run.mjs http://localhost:8140/video/ /tmp/video-out /tmp/video-fx     (SECTIONS=cuts,speech picks parts)
    node tests/i18n.mjs                                                              (nothing untranslated)

The export tests compare the finished file with the preview at the same moments. Firefox and WebKit: `shared/tests/README.md`.

## Licenses

Video Studio code: same terms as the rest of editor-free.com. Bundled: Mediabunny (MPL-2.0), mp4-muxer and webm-muxer (MIT; their author now recommends Mediabunny as the successor), fflate (MIT), ONNX Runtime Web (MIT), Whisper base (Apache-2.0, see `vendor/whisper/NOTICE.txt`), Anton (OFL-1.1), @ffmpeg/ffmpeg (MIT) and @ffmpeg/core (GPL-2.0-or-later, contains FFmpeg and x264). See the LICENSE files in `vendor/`.
