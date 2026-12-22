#!/usr/bin/env python3
"""Independent check of a PDF exported by Resume Studio.

Usage: python3 verify_pdf.py resume.pdf resume.json [--layout single|two]

resume.json is the document as Resume Studio saves it (File > Save). The check
does not use any of the app's code. It reads the PDF with two different
libraries (pypdf and pdfplumber) and asserts:

  * every piece of text you entered is in the PDF as real, selectable text
    (both extractors find it; nothing is an image),
  * the text comes out in logical reading order: name, title, then each section
    heading followed by its entries, each entry's title before its bullet points,
    bullet points in order (per column for two-column templates),
  * the page size matches the document (A4 or US Letter),
  * all fonts are embedded,
  * every letter is really drawn on the page (rendered, see shared/tests/pdf_ink.py),
  * contact links are real link annotations,
  * the editable source is attached (when it was included).
Exit code 0 when everything passes.
"""
import json, os, re, sys, unicodedata
from pypdf import PdfReader
import pdfplumber

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'shared', 'tests'))
from pdf_ink import describe, missing_letters

SIZES = {'A4': (595.28, 841.89), 'Letter': (612, 792)}
SINGLE_PROFILE_FIELDS = ['fullName', 'title', 'email', 'phone', 'location', 'website', 'linkedin']


def norm(s):
    s = unicodedata.normalize('NFC', s or '')
    s = s.replace('**', '')
    s = s.replace('­', '')
    s = re.sub(r'\s+', ' ', s)
    return s.strip().casefold()


class Checker:
    def __init__(self):
        self.fails, self.passes = [], 0

    def ok(self, cond, msg):
        if cond: self.passes += 1
        else: self.fails.append(msg)
        return cond


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    pdf_path, json_path = args[0], args[1]
    layout = 'two' if '--layout=two' in sys.argv else 'single'
    doc = json.load(open(json_path, encoding='utf-8'))
    data = doc.get('data', doc)
    c = Checker()

    reader = PdfReader(pdf_path)
    t1 = norm('\n'.join(p.extract_text() or '' for p in reader.pages))
    with pdfplumber.open(pdf_path) as pl:
        # Content-stream order (what a parser reading the PDF's text gets) ...
        t2 = norm('\n'.join(p.extract_text(use_text_flow=True) or '' for p in pl.pages))
        # ... and pure position-based order (top to bottom, left to right), which a
        # single-column resume must survive too.
        t3 = norm('\n'.join(p.extract_text() or '' for p in pl.pages))
        chars = sum(len(p.chars) for p in pl.pages)
        images = sum(len(p.images) for p in pl.pages)
    c.ok(chars > 50, f'too little selectable text ({chars} characters)')

    # Page size
    want = SIZES[data['style']['pageSize']]
    for i, p in enumerate(reader.pages):
        w, h = float(p.mediabox.width), float(p.mediabox.height)
        c.ok(abs(w - want[0]) < 1 and abs(h - want[1]) < 1, f'page {i + 1} is {w:.1f}x{h:.1f}, expected {data["style"]["pageSize"]}')

    # Fonts embedded
    fonts = set()
    for p in reader.pages:
        res = p.get('/Resources') or {}
        for name, ref in (res.get('/Font') or {}).items():
            f = ref.get_object()
            desc = None
            if '/DescendantFonts' in f:
                desc = f['/DescendantFonts'][0].get_object().get('/FontDescriptor')
            else:
                desc = f.get('/FontDescriptor')
            desc = desc.get_object() if desc else {}
            emb = any(k in desc for k in ('/FontFile', '/FontFile2', '/FontFile3'))
            fonts.add(str(f.get('/BaseFont')))
            c.ok(emb, f'font {f.get("/BaseFont")} is not embedded')

    # Every letter leaves ink on the rendered page
    checked, missing = missing_letters(pdf_path)
    c.ok(checked and not missing, describe(checked, missing))

    # Every entered string is present, in both extractions
    expected = []  # (label, text)
    prof = data.get('profile', {})
    is_letter = data.get('kind') == 'coverLetter'
    for k in SINGLE_PROFILE_FIELDS:
        if prof.get(k): expected.append((f'profile.{k}', prof[k]))
    if is_letter:
        L = data.get('letter', {})
        for k in ['recipient', 'subject', 'greeting', 'body', 'closing']:
            for part in re.split(r'\n+', L.get(k) or ''):
                if part.strip(): expected.append((f'letter.{k}', part))
    else:
        for s in data['sections']:
            if not s.get('visible', True): continue
            expected.append((f'{s["type"]}.heading', s['title']))
            for it in s.get('items', []):
                for k in ['title', 'org', 'location', 'start', 'end', 'url', 'text']:
                    v = it.get(k)
                    if isinstance(v, str) and v.strip():
                        for part in re.split(r'\n+', v):
                            if part.strip(): expected.append((f'{s["type"]}.{k}', part))
                for b in it.get('bullets') or []:
                    if b.strip(): expected.append((f'{s["type"]}.bullet', b))
    for label, txt in expected:
        n = norm(txt)
        c.ok(n in t1, f'pypdf: missing {label}: {txt[:60]!r}')
        c.ok(n in t2, f'pdfplumber: missing {label}: {txt[:60]!r}')
        if layout == 'single': c.ok(n in t3, f'pdfplumber (by position): missing {label}: {txt[:60]!r}')

    # Reading order
    def order(seq, text, what):
        pos = -1
        for label, txt in seq:
            i = text.find(norm(txt), pos + 1)
            if not c.ok(i > pos, f'{what}: "{txt[:40]}" ({label}) is out of reading order'):
                return
            pos = i

    if prof.get('fullName') and prof.get('title'):
        order([('name', prof['fullName']), ('title', prof['title'])], t1, 'header')
    if not is_letter:
        cols = {'main': [], 'side': []}
        for s in data['sections']:
            if not s.get('visible', True): continue
            col = s.get('column', 'main') if layout == 'two' else 'main'
            seq = [('heading', s['title'])]
            for it in s.get('items', []):
                head = it.get('title') or it.get('name') or it.get('text')
                if head: seq.append(('entry', head))
                for b in it.get('bullets') or []:
                    if b.strip(): seq.append(('bullet', b))
            cols[col].append(seq)
            order(seq, t1, f'section "{s["title"]}"')
        for col, seqs in cols.items():
            order([('heading', s[0][1]) for s in seqs], t1, f'{col} column section order')
        if layout == 'two' and cols['side'] and cols['main']:
            # whole sidebar is read before the main column, never interleaved
            last_side = max(t1.find(norm(s[-1][1])) for s in cols['side'])
            first_main = min(t1.find(norm(s[0][1])) for s in cols['main'])
            c.ok(last_side < first_main, 'sidebar and main column text are interleaved')
    else:
        L = data.get('letter', {})
        seq = [(k, L[k].split('\n')[0]) for k in ['subject', 'greeting', 'body', 'closing'] if (L.get(k) or '').strip()]
        order(seq, t1, 'letter')

    # Links
    links = []
    for p in reader.pages:
        for a in p.get('/Annots') or []:
            a = a.get_object()
            if a.get('/Subtype') == '/Link' and '/A' in a:
                links.append(str(a['/A'].get('/URI')))
    if prof.get('email'):
        c.ok(any(l.startswith('mailto:') for l in links), 'email is not a clickable mailto: link')
    if prof.get('website') or prof.get('linkedin'):
        c.ok(any(l.startswith('http') for l in links), 'website/LinkedIn is not a clickable link')

    # Attachment
    if '--attachment' in sys.argv:
        names = list((reader.attachments or {}).keys())
        c.ok('resume-studio.json' in names, f'editable source not attached (found {names})')

    print(f'{pdf_path}: {len(reader.pages)} page(s), {chars} characters, {len(expected)} entered texts, '
          f'{len(fonts)} fonts, {len(links)} links, {images} images')
    if c.fails:
        print(f'FAIL ({len(c.fails)} of {len(c.fails) + c.passes} checks)')
        for f in c.fails[:40]: print('  -', f)
        sys.exit(1)
    print(f'PASS ({c.passes} checks)')


if __name__ == '__main__':
    main()
