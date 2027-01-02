#!/usr/bin/env python3
"""Checks the files written by files.mjs with tools that share no code with the app.

  python3 invoice/tests/verify.py [folder]          sums, text and drawn letters
  MUSTANG=Mustang-CLI.jar python3 .../verify.py     also the official rules: XML schema,
      EN 16931 and XRechnung Schematron, and PDF/A-3 (https://www.mustangproject.org)
  FA3_XSD=schemat.xsd python3 .../verify.py         the KSeF files against the schema FA(3)
      (http://crd.gov.pl/wzor/2025/06/25/13775/, with the schemas it imports next to it)
  SAXON=a.jar:b.jar PEPPOL_XSLT=folder python3 ...  the Peppol files against the rules CEN-EN16931-UBL
      and PEPPOL-EN16931-UBL (https://github.com/phax/phive-rules, peppol/external/schematron)
Needs lxml, pikepdf, pdftotext and pdftoppm.
"""
import concurrent.futures as cf, glob, json, os, re, shutil, subprocess, sys, tempfile
from decimal import Decimal, ROUND_HALF_UP
import pikepdf

here = os.path.dirname(os.path.abspath(__file__))
out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/invoice-out'
jar = os.environ.get('MUSTANG')
bad = []
fail = lambda f, m: (bad.append(f), print('FAIL', os.path.basename(f), m))
D = lambda v: Decimal(repr(v)) if isinstance(v, float) else Decimal(v)
cent = lambda v: v.quantize(Decimal('0.01'), ROUND_HALF_UP)

# 1. Sums, worked out again with decimal arithmetic
for f in glob.glob(f'{out}/*.json'):
    o = json.load(open(f)); d, t = o['data'], o['totals']; std = d['taxMode'] == 'standard'
    groups, total = {}, Decimal(0)
    for it, l in zip(d['items'], t['lines']):
        g = cent(D(it['qty']) * D(it['price'])); n = g - cent(g * D(it['disc']) / 100)
        if n * 100 != l['net']: fail(f, f"line {it['name']}: {n} != {l['net']}")
        r = D(it['vat']) if std else Decimal(0); groups[r] = groups.get(r, 0) + n; total += n
    if total * 100 != t['lineSum']: fail(f, 'sum of lines')
    if sum(x['tax'] for x in t['taxes']) != t['vat'] or sum(x['basis'] for x in t['taxes']) != t['net']: fail(f, 'tax groups')
    for x in t['taxes']:
        if x['lines'] != groups.get(D(x['rate']), 0) * 100: fail(f, f"group {x['rate']}")
        if cent(Decimal(x['basis']) / 100 * D(x['rate']) / 100) * 100 != x['tax']: fail(f, f"tax {x['rate']}")
    if t['net'] + t['vat'] != t['gross'] or t['gross'] - t['paid'] != t['due']: fail(f, 'totals')

# 2. PDFs: attachments, readable text, letters really drawn
pdfs = sorted(glob.glob(f'{out}/*.pdf'))
for f in pdfs:
    with pikepdf.open(f) as pdf:
        names = set(pdf.attachments.keys())
        want = {'invoice-studio.json'} | (set() if os.path.basename(f).startswith('quote') else {'factur-x.xml'})
        if names != want: fail(f, f'attachments {names}')
        src = json.loads(pdf.attachments['invoice-studio.json'].get_file().read_bytes())
    text = re.sub(r'\s+', ' ', subprocess.run(['pdftotext', '-raw', f, '-'], capture_output=True, text=True).stdout)
    for w in [src['meta']['number'], src['buyer']['name'], *[i['name'] for i in src['items']]]:
        if re.sub(r'\s+', ' ', w) not in text and w.split()[0] not in text: fail(f, f'text missing: {w}')
ink = subprocess.run([sys.executable, f'{here}/../../shared/tests/pdf_ink.py', *pdfs], capture_output=True, text=True)
if ink.returncode: fail('pdf_ink', (ink.stdout + ink.stderr)[-1500:])

# 3. The official validator
if jar:
    def run(f):
        r = subprocess.run(['java', '-jar', jar, '--action', 'validate', '--source', f], capture_output=True, text=True).stdout
        errs = re.findall(r'<(?:error|exception|fatal)[^>]*>(.*?)</(?:error|exception|fatal)>', r, re.S)
        states = re.findall(r'<summary status="(\w+)"', r)
        notes = [re.sub(r'\s+', ' ', n)[:220] for n in re.findall(r'<(?:warning|notice)[^>]*>(.*?)</(?:warning|notice)>', r, re.S)]
        return f, bool(states) and set(states) == {'valid'}, errs or r[-800:], notes
    seen = {}
    todo = sorted(f for f in glob.glob(f'{out}/*.xml') if not re.search(r'\.(ksef|peppol)\.xml$', f)) + [f for f in pdfs if not os.path.basename(f).startswith('quote')]
    with cf.ThreadPoolExecutor(os.cpu_count() or 2) as ex:
        for f, ok, errs, notes in ex.map(run, todo):
            if not ok: fail(f, str(errs)[:900])
            for n in notes: seen.setdefault(n, []).append(os.path.basename(f))
    for n, fs in seen.items(): print(f'note ({len(fs)}, e.g. {fs[0]}):', n)
    print(len(todo), 'files checked by the official rules')

# 4. Poland and Belgium
if os.environ.get('FA3_XSD'):
    from lxml import etree
    schema, todo = etree.XMLSchema(etree.parse(os.environ['FA3_XSD'])), sorted(glob.glob(f'{out}/*.ksef.xml'))
    for f in todo:
        if not schema.validate(etree.parse(f)): fail(f, str(schema.error_log)[:900])
    print(len(todo), 'KSeF files checked by the schema')
if os.environ.get('PEPPOL_XSLT'):
    todo = sorted(glob.glob(f'{out}/*.peppol.xml'))
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, 'in'); os.mkdir(src)
        for f in todo: shutil.copy(f, src)
        for rules in ['CEN-EN16931-UBL', 'PEPPOL-EN16931-UBL']:
            res = os.path.join(tmp, rules); os.mkdir(res)
            subprocess.run(['java', '-cp', os.environ['SAXON'], 'net.sf.saxon.Transform', f'-s:{src}', f"-xsl:{os.environ['PEPPOL_XSLT']}/{rules}.xslt", f'-o:{res}'], check=True, capture_output=True)
            reports = {os.path.splitext(g)[0]: open(os.path.join(res, g), encoding='utf-8').read() for g in os.listdir(res)}
            for f in todo:
                r = reports.get(os.path.splitext(os.path.basename(f))[0], '')
                if 'fired-rule' not in r: fail(f, f'{rules} did not run')
                for m in re.findall(r'<svrl:failed-assert.*?</svrl:failed-assert>', r, re.S): fail(f, re.sub(r'<[^>]+>|\s+', ' ', m)[:400].strip())
    print(len(todo), 'Peppol files checked by the official rules')
print(len(pdfs), 'PDFs;', f'{len(bad)} problems' if bad else 'all good')
sys.exit(bool(bad))
