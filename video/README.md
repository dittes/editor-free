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
- Inspector: In/Out/Start/Duration timecodes, speed 0.25×–4×, volume 0–200 %, mute, fades, detach audio, Fit/Fill/blurred background, scale/rotation/opacity/flip, crop with aspect presets, brightness/contrast/saturation, text font/size/colour/background/outline/position.
- Sidebar: Media bin (drag to timeline), text presets, Subtitles (SRT/VTT import, cue editor, export), Export presets.
- Undo/redo for every edit, copy/paste/duplicate clips, projects saved as `.vstudio` (zip with the media inside).

**Start screen tasks**: Trim & cut (fast key-frame copy or frame-accurate), Compress (size estimates, fit into 8/25/50 MB), Convert (MP4 H.264, WebM VP9, GIF), Merge, Crop & resize (16:9, 9:16, 1:1, 4:5, 4:3, 21:9 with bars/fill/blurred background), Audio (extract MP3/WAV, mute, replace), Change speed, Add subtitles (burned in).

**Languages**: English, Deutsch (du), Français, Español, Čeština, Polski (Help > Language). **Mobile** (< 760 px): hamburger menu with drill-down, sidebar drawer, inspector bottom sheet, touch timeline.

## How export works

1. **WebCodecs** (default): frames are composed on an OffscreenCanvas and encoded with the browser's hardware encoder, muxed with mp4-muxer (H.264 + AAC) or webm-muxer (VP9 + Opus). Where the browser has no AAC encoder (e.g. Chrome on Linux), Mediabunny's AAC WebAssembly encoder is used.
2. **Compatibility (ffmpeg.wasm, single-threaded)**: used automatically when WebCodecs is missing, or on request (Export > Advanced). Produces H.264/AAC MP4 or VP8/Vorbis WebM (VP9 and stereo Opus crash in this ffmpeg.wasm build). Also used for GIF and for converting files the browser cannot decode.
3. **Fast trim**: Mediabunny copies the packets without re-encoding.

Decoding and probing use Mediabunny. Libraries load only when needed.

## Folder layout

    index.html, manifest.webmanifest, sw.js (offline cache "videostudio-v1"), start.command
    css/app.css      shared design system (verbatim copy), css/video.css (violet accent + video UI)
    js/ui.js, store.js, i18n.js, icons.js, recent.js, lib.js   shared shell modules (copied)
    js/doc.js        VideoDoc: sources, settings, tracks, clips, snapshot undo/redo
    js/media.js      probing, thumbnails, waveforms
    js/render.js     frame compositor shared by preview and export
    js/player.js     real-time preview
    js/viewer.js     preview + stage handles + timeline layout
    js/timeline.js   multi-track timeline
    js/sidebar.js, inspector.js, tools.js (task dialogs), ops.js (export/convert/trim/subtitles), app.js
    js/i18n-de|fr|es|cs|pl.js   translations (keys are the English text)
    vendor/          mediabunny, mp4-muxer, webm-muxer, ffmpeg.wasm, fflate

Storage keys use the prefix `videostudio.`.

## Licenses

Video Studio code: same terms as the rest of editor-free.com. Bundled: Mediabunny (MPL-2.0), mp4-muxer and webm-muxer (MIT; their author now recommends Mediabunny as the successor), fflate (MIT), @ffmpeg/ffmpeg (MIT) and @ffmpeg/core (GPL-2.0-or-later, contains FFmpeg and x264). See the LICENSE files in `vendor/`.
