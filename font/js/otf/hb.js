// otf/hb.js
// HarfBuzz subsetter: keep only some characters, pin variation axes, drop glyphs cleanly
// (OpenType features included).

import { harfbuzz } from '../lib.js';

const TAG = s => [...s].reduce((a, ch) => (a << 8) + ch.charCodeAt(0), 0);
const F = { noHinting: 1, retainGids: 2, desubroutinize: 4, notdefOutline: 0x40, glyphNames: 0x80, legacyNames: 8, passthrough: 0x20, keepRanges: 0x100, noLayoutClosure: 0x200, downgradeCff2: 0x4000 };

const SET_NAME_ID = 4;

/**
 * opts: unicodes (iterable) | gids (iterable) | neither = everything;
 *       web (drop what browsers ignore), axes { wght: 700 … } to pin, pinDefaults, noHinting, retainGids, noLayoutClosure, names
 */
export async function subset(sfnt, opts = {}) {
  const out = await run(sfnt, opts, 0) || await run(sfnt, opts, F.desubroutinize);   // needs less memory for big CJK fonts
  if (!out) throw new Error('HarfBuzz');
  return out;
}

async function run(sfnt, opts, extra) {
  const hb = await harfbuzz();
  const heap = () => new Uint8Array(hb.memory.buffer);
  const ptr = hb.malloc(sfnt.length);
  if (!ptr) return null;
  heap().set(sfnt, ptr);
  const blob = hb.hb_blob_create(ptr, sfnt.length, 2, 0, 0), face = hb.hb_face_create(blob, 0);
  const input = hb.hb_subset_input_create_or_fail();
  hb.hb_subset_input_keep_everything(input);             // all names, languages, features, glyph names
  let flags = hb.hb_subset_input_get_flags(input) | F.notdefOutline | F.glyphNames | extra;
  if (opts.noHinting) flags |= F.noHinting;
  if (opts.retainGids) flags |= F.retainGids;
  if (opts.noLayoutClosure) flags |= F.noLayoutClosure;
  if (opts.pinDefaults || opts.axes) flags |= F.downgradeCff2;
  if (opts.web) {
    flags &= ~(F.glyphNames | F.passthrough | F.legacyNames | F.keepRanges);
    const ids = hb.hb_subset_input_set(input, SET_NAME_ID);
    hb.hb_set_clear(ids);
    for (const id of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 13, 14, 16, 17, 25]) hb.hb_set_add(ids, id);
  }
  hb.hb_subset_input_set_flags(input, flags);
  if (opts.unicodes || opts.gids) {
    const us = hb.hb_subset_input_unicode_set(input), gs = hb.hb_subset_input_glyph_set(input);
    hb.hb_set_clear(us); hb.hb_set_clear(gs);
    for (const u of opts.unicodes || []) hb.hb_set_add(us, u);
    for (const g of opts.gids || []) hb.hb_set_add(gs, g);
  }
  if (opts.pinDefaults) hb.hb_subset_input_pin_all_axes_to_default(input, face);
  for (const [tag, v] of Object.entries(opts.axes || {})) hb.hb_subset_input_pin_axis_location(input, face, TAG(tag), v);
  const sub = hb.hb_subset_or_fail(face, input);
  if (!sub) return null;
  const res = hb.hb_face_reference_blob(sub), off = hb.hb_blob_get_data(res, 0), len = hb.hb_blob_get_length(res);
  return len ? heap().slice(off, off + len) : null;
}
