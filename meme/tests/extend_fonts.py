#!/usr/bin/env python3
"""Builds the missing Central European letters for Comic Neue and Permanent Marker.

  python3 -I meme/tests/extend_fonts.py        (needs fonttools and brotli)

The two fonts only have Western European letters. Each new letter is put together from the font's
own shapes: a base letter and an accent (the caron is a turned circumflex, the ogonek a mirrored
cedilla). The result is a second file per font, <name>-latin-ext.woff2, with only these letters.
Both licences (OFL without a reserved name, Apache 2.0) allow this.
"""
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.reverseContourPen import ReverseContourPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont

DIR = Path(__file__).resolve().parent.parent / "vendor" / "fonts"
ABOVE = {
    "caron": "cčCČeěEĚnňNŇrřRŘsšSŠzžZŽDĎTŤ", "acute": "cćCĆnńNŃsśSŚzźZŹrŕRŔLĹlĺ", "ring": "uůUŮ", "dot": "zżZŻIİeėEĖ",
    "double": "oőOŐuűUŰ", "breve": "gğGĞaăAĂ", "macron": "aāAĀeēEĒuūUŪ",
}
BELOW = {"ogonek": "aąAĄeęEĘiįIĮuųUŲ", "cedilla": "sşSŞ"}
QUOTE = "dďtťlľLĽ"       # these take a small apostrophe on the right instead of a caron
STROKE = "lłLŁdđDĐ"


def build(name, small_caps=False):
    font = TTFont(DIR / f"{name}-latin.woff2")
    em, cmap, glyphs, hmtx = font["head"].unitsPerEm, font.getBestCmap(), font.getGlyphSet(), font["hmtx"]

    def record(char):
        pen = DecomposingRecordingPen(glyphs)
        glyphs[cmap[ord(char)]].draw(pen)
        return pen

    def bounds(char):
        pen = BoundsPen(glyphs)
        glyphs[cmap[ord(char)]].draw(pen)
        return pen.bounds

    new = {}

    def compose(target, base, accents):
        out = TTGlyphPen(None)
        record(base).replay(out)
        for char, (a, b, c, d, e, f) in accents:
            pen = out if a * d - b * c > 0 else ReverseContourPen(out)      # mirrored shapes change direction
            record(char).replay(TransformPen(pen, (a, b, c, d, e, f)))
        new[target] = (out.glyph(), hmtx[cmap[ord(base)]][0])

    def place(char, cx, bottom=None, top=None, sx=1, sy=1):
        """Move an accent so that its middle is at cx and its lower or upper edge where asked."""
        x0, y0, x1, y1 = bounds(char)
        lo, hi = sorted((y0 * sy, y1 * sy))
        return char, (sx, 0, 0, sy, cx - (x0 + x1) / 2 * sx, bottom - lo if bottom is not None else top - hi)

    # The distance between letter and accent, as the font itself does it in é and É
    acute = bounds("´")
    gap = {False: bounds("é")[3] - (acute[3] - acute[1]) - bounds("e")[3], True: bounds("É")[3] - (acute[3] - acute[1]) - bounds("E")[3]}
    gap = {k: max(-0.02 * em, min(0.08 * em, v)) for k, v in gap.items()}
    pairs = lambda s: zip(s[::2], s[1::2])
    quote = QUOTE
    if small_caps: ABOVE["caron"], quote = ABOVE["caron"] + "dďtť", QUOTE[4:]      # its small letters look like capitals
    for kind, chars in ABOVE.items():
        for base, target in pairs(chars):
            x0, _, x1, y1 = bounds(base)
            cx, bottom = (x0 + x1) / 2, y1 + gap[base.isupper() or base == "l"]
            if kind == "caron": acc = [place("ˆ", cx, bottom, sy=-1)]
            elif kind == "breve": acc = [place("ˆ", cx, bottom, sx=1.05, sy=-0.8)]
            elif kind == "acute": acc = [place("´", cx + 0.02 * em, bottom)]
            elif kind == "ring": acc = [place("˚", cx, bottom)]
            elif kind == "macron": acc = [place("¯", cx, bottom + 0.02 * em)]
            elif kind == "dot": acc = [place(".", cx, bottom + 0.03 * em)]
            else:
                w = acute[2] - acute[0]
                acc = [place("´", cx + s * w * 0.42 + 0.02 * em, bottom, sx=0.85) for s in (-1, 1)]
            compose(target, base, acc)
    ced = bounds("¸")
    for kind, chars in BELOW.items():
        for base, target in pairs(chars):
            x0, y0, x1, _ = bounds(base)
            half = (ced[2] - ced[0]) / 2
            acc = place("¸", x1 - half * 1.1, top=y0 + 0.045 * em, sx=-1) if kind == "ogonek" else place("¸", (x0 + x1) / 2, top=y0 + 0.02 * em)
            compose(target, base, [acc])
    q = bounds("’")
    for base, target in pairs(quote):
        x0, _, x1, y1 = bounds(base)
        x = (x0 + x1) / 2 + 0.12 * em if base == "L" else x1
        w = (q[2] - q[0]) * 0.8
        compose(target, base, [place("’", x + w / 2 + (0.0 if base == "t" else 0.02) * em, top=y1 + (0.06 * em if base == "t" else 0), sx=0.8, sy=0.8)])
        if base != "L": new[target] = (new[target][0], new[target][1] + round(w))
    dash = bounds("-")
    for base, target in pairs(STROKE):
        x0, y0, x1, y1 = bounds(base)
        length = (0.34 if base == "l" else 0.36) * em
        s, slope = length / (dash[2] - dash[0]), 0.45 if base in "lL" else 0
        cx, cy = {"l": ((x0 + x1) / 2, (y0 + y1) / 2), "L": (x0 + 0.1 * em, (y0 + y1) * 0.5), "d": (x1 - 0.08 * em, y1 - 0.13 * em), "D": (x0 + 0.08 * em, (y0 + y1) / 2)}[base]
        mx, my = (dash[0] + dash[2]) / 2, (dash[1] + dash[3]) / 2
        compose(target, base, [("-", (s, s * slope, 0, 0.8, cx - mx * s, cy - my * 0.8 - mx * s * slope))])

    order, glyf, metrics, table = [".notdef"], {".notdef": TTGlyphPen(None).glyph()}, {".notdef": (em // 2, 0)}, {}
    for char, (glyph, width) in sorted(new.items()):
        g = f"uni{ord(char):04X}"
        glyph.recalcBounds(None)
        order.append(g); glyf[g] = glyph; table[ord(char)] = g; metrics[g] = (width, glyph.xMin)
    fb = FontBuilder(em, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(table)
    fb.setupGlyf(glyf)
    fb.setupHorizontalMetrics(metrics)
    h, o = font["hhea"], font["OS/2"]                      # same line metrics as the main file
    fb.setupHorizontalHeader(ascent=h.ascent, descent=h.descent, lineGap=h.lineGap)
    fb.setupNameTable({"familyName": f"{name} extended", "styleName": "Regular", "licenseDescription": f"See {name}-LICENSE.txt"})
    fb.setupOS2(version=4, fsSelection=o.fsSelection, usWeightClass=o.usWeightClass, sTypoAscender=o.sTypoAscender, sTypoDescender=o.sTypoDescender, sTypoLineGap=o.sTypoLineGap, usWinAscent=o.usWinAscent, usWinDescent=o.usWinDescent)
    fb.setupPost(keepGlyphNames=False)
    out = fb.font
    out.flavor = "woff2"
    path = DIR / f"{name}-latin-ext.woff2"
    out.save(path)
    print(path.name, len(table), "letters,", path.stat().st_size, "bytes")


build("ComicNeue")
build("PermanentMarker", small_caps=True)
