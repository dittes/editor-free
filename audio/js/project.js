// project.js
// Audio Studio projects (.audioproj): a ZIP with project.json (tracks, clips, effects, markers, tags)
// and the sounds the clips use: opened files as they were, recordings and calculated sounds as
// 32-bit WAV. The same parts are kept in the browser while a project has unsaved changes (shared/keep.js).

import { fflate } from './lib.js';
import { AudioDoc, DEFAULT_EFFECTS } from './doc.js';
import { decodeAudio, encodeFloatWav } from './ops.js';

export const EXT = 'audioproj', MIME = 'application/zip';
const FORMAT = 'editor-free-audio', VERSION = 1;

/** The bytes a sound is stored as. Made once: sounds never change. */
export function sourceBlob(src) {
  return src.blob ||= new Blob([encodeFloatWav(Array.from({ length: src.buffer.numberOfChannels }, (_, c) => src.buffer.getChannelData(c)), src.buffer.sampleRate)], { type: 'audio/wav' });
}

/** The document as plain data, with the sounds its clips use. */
export function describe(doc) {
  const used = new Set(doc.clips.map(c => c.sourceId));
  // A sound with a changed speed or pitch also needs the one it was made from
  for (const id of [...used]) { const b = doc.source(id)?.base; if (b) used.add(b.sourceId); }
  const list = [...used].map(id => doc.source(id)).filter(Boolean);
  const { tracks, clips, effects, markers, meta, channels } = doc.snapshot();
  return {
    data: {
      format: FORMAT, version: VERSION, name: doc.name, kind: doc.format, sampleRate: doc.sampleRate, channels, tracks, clips, effects, markers, meta,
      sources: list.map(s => ({ id: s.id, name: s.name, size: s.size || 0, rate: s.buffer.sampleRate, base: s.base || null })),
    },
    files: new Map(list.map(s => [s.id, sourceBlob(s)])),
  };
}

export async function packProject(doc) {
  const { data, files } = describe(doc), { zipSync, strToU8 } = await fflate();
  const entries = { 'project.json': [strToU8(JSON.stringify(data)), { level: 6 }] };
  for (const [id, blob] of files) entries[`audio/${id}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
  return zipSync(entries);
}

export const isProject = (bytes, name = '') => bytes[0] === 0x50 && bytes[1] === 0x4b && new RegExp(`\\.${EXT}$`, 'i').test(name);

/** Plain data and its sounds (Map of id → Blob) → a document. onProgress(0…1) */
export async function restoreProject(data, files, onProgress = () => {}) {
  if (data?.format !== FORMAT) throw new Error('not a project');
  if (data.version > VERSION) throw new Error('newer version');
  const doc = new AudioDoc(data.name, { sampleRate: data.sampleRate, channels: data.channels });
  let done = 0;
  for (const s of data.sources) {
    const blob = files.get(s.id);
    if (!blob) throw new Error('missing sound');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    doc.addSource(await decodeAudio(bytes, s.rate, s.rate), s.name, { id: s.id, size: s.size, blob, ...(s.base ? { base: s.base } : {}) });
    onProgress(++done / data.sources.length);
  }
  doc.restore({ tracks: data.tracks, clips: data.clips.filter(c => doc.source(c.sourceId)), effects: { ...DEFAULT_EFFECTS, ...data.effects }, markers: data.markers, meta: data.meta, channels: data.channels });
  if (!doc.tracks.length) doc.newTrack();
  doc.format = data.kind || null;
  return doc;
}

export async function readProject(bytes, onProgress) {
  const { unzipSync, strFromU8 } = await fflate(), parts = unzipSync(bytes);
  if (!parts['project.json']) throw new Error('not a project');
  const data = JSON.parse(strFromU8(parts['project.json']));
  const files = new Map(Object.entries(parts).filter(([k]) => k.startsWith('audio/')).map(([k, v]) => [k.slice(6), new Blob([v])]));
  return restoreProject(data, files, onProgress);
}
