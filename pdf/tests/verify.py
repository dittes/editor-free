#!/usr/bin/env python3
"""Independent check of a PDF saved by PDF Studio, printed as JSON.

  verify.py <file> [text ...]              every text is in the PDF and every letter is really drawn
  verify.py <file> --fields [name=value …]  form fields hold these values
"""
import json, os, sys
from pypdf import PdfReader

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'shared', 'tests'))
from pdf_ink import describe, missing_letters

path, texts = sys.argv[1], sys.argv[2:]
if texts[:1] == ['--fields']:
    fields = PdfReader(path).get_fields() or {}
    for name, value in (t.split('=', 1) for t in texts[1:]):
        got = (fields.get(name) or {}).get('/V')
        if got != value:
            sys.exit(print(f'field {name!r} is {got!r}, not {value!r}') or 1)
    sys.exit(print(json.dumps({'fields': len(fields)})))
found = ' '.join(' '.join((p.extract_text() or '').split()) for p in PdfReader(path).pages)
for t in texts:
    if t not in found:
        sys.exit(print(f'text {t!r} not found in {found[:300]!r}') or 1)
checked, missing = missing_letters(path)
if missing or not checked:
    sys.exit(print(describe(checked, missing) if missing else 'no text found') or 1)
print(json.dumps({'letters': checked}))
