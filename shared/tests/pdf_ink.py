#!/usr/bin/env python3
"""Checks that the letters of an exported PDF are really drawn.

Usage: python3 shared/tests/pdf_ink.py file.pdf [more.pdf ...]

Text extraction reads a PDF's character codes, so it still finds every word when
the embedded font is broken and the page shows gaps. This check renders each page
(pdfplumber, which uses PDFium) and looks at the pixels where each character
should be: a visible character leaves ink there, a missing one leaves only the
plain background. Needs pdfplumber and numpy. Exit code 0 when all letters show.

Not for PDFs with deliberately invisible text (OCR layers).
"""
import sys
import unicodedata

import numpy as np
import pdfplumber

SCALE = 4        # pixels per PDF point
MIN_CONTRAST = 12  # of 255: enough for light grey on white, above rendering noise


def missing_letters(path):
    """Return (characters checked, [(page number, character, font), ...] not drawn)."""
    checked, missing = 0, []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            img = np.asarray(page.to_image(resolution=72 * SCALE).original.convert('RGB')).astype(np.int16)
            left, top = page.bbox[0], page.bbox[1]
            for ch in page.chars:
                # Spaces and control/format characters (soft hyphen, joiners) draw nothing.
                if not any(unicodedata.category(c)[0] not in 'ZC' for c in ch['text']):
                    continue
                # Trim the sides a little so a neighbour's edge does not count as ink.
                trim = (ch['x1'] - ch['x0']) * 0.08
                x0, x1 = (ch['x0'] + trim - left) * SCALE, (ch['x1'] - trim - left) * SCALE
                y0, y1 = (ch['top'] - top) * SCALE, (ch['bottom'] - top) * SCALE
                box = img[max(0, int(y0)):int(np.ceil(y1)), max(0, int(x0)):int(np.ceil(x1))]
                if not box.size:
                    continue  # outside the page
                checked += 1
                if (box.max(axis=(0, 1)) - box.min(axis=(0, 1))).max() < MIN_CONTRAST:
                    missing.append((page.page_number, ch['text'], ch['fontname']))
    return checked, missing


def describe(checked, missing):
    letters = ''.join(sorted({m[1] for m in missing}))
    fonts = ', '.join(sorted({m[2] for m in missing}))
    return f'{len(missing)} of {checked} letters are not drawn: {letters!r} in {fonts}'


if __name__ == '__main__':
    bad = False
    for path in sys.argv[1:]:
        checked, missing = missing_letters(path)
        bad |= bool(missing) or not checked
        print(f'{path}: ' + (describe(checked, missing) if missing else f'all {checked} letters are drawn' if checked else 'no text found'))
    sys.exit(1 if bad else 0)
