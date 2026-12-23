#!/usr/bin/env python3
"""Independent check of the files tests/run.mjs exported (default /tmp/website-out).
Uses only Python's html.parser, lxml and zipfile, none of the app's code.
  python3 tests/verify.py [outDir]"""
import os, re, sys, zipfile
from html.parser import HTMLParser
from lxml import html as lhtml, etree

out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/website-out'
results = []
def check(name, ok, info=''):
    results.append(ok)
    print(('✓ ' if ok else '✗ ') + name + (f' ({info})' if info and not ok else ''))

VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
LEAKS = re.compile(r'data-ws-|contenteditable|spellcheck=|ws-edit|ws-editor|text/x-inert|blob:')

class Balance(HTMLParser):
    """Every non-void element is closed in order (well-formed tag nesting)."""
    def __init__(self):
        super().__init__(convert_charrefs=True); self.stack = []; self.errors = []
    def handle_starttag(self, tag, attrs):
        if tag not in VOID: self.stack.append(tag)
    def handle_startendtag(self, tag, attrs): pass
    def handle_endtag(self, tag):
        if tag in VOID: return
        if not self.stack or self.stack[-1] != tag:
            optional = {'p', 'li', 'td', 'th', 'tr', 'option', 'dt', 'dd', 'tbody', 'thead'}
            while self.stack and self.stack[-1] in optional and self.stack[-1] != tag: self.stack.pop()
            if not self.stack or self.stack[-1] != tag:
                self.errors.append(f'</{tag}> but open {self.stack[-3:]}'); return
        self.stack.pop()

def valid(name, text):
    p = Balance(); p.feed(text); p.close()
    check(f'{name}: tags balanced', not p.errors and not p.stack, '; '.join(p.errors[:3]) or str(p.stack[-3:]))
    check(f'{name}: starts with <!DOCTYPE html>', text.lstrip().lower().startswith('<!doctype html>'))
    doc = lhtml.document_fromstring(text.encode('utf-8'))
    check(f'{name}: has <title> and charset', doc.find('.//title') is not None and doc.find('.//meta[@charset]') is not None)
    m = LEAKS.search(text)
    check(f'{name}: no editor attributes leaked', not m, m and text[max(0, m.start() - 40):m.end() + 20])
    return doc

def path(n): return os.path.join(out, n)

# Landing page ZIP
z = zipfile.ZipFile(path('landing.zip'))
names = z.namelist()
check('landing.zip: index.html, styles.css and assets/', 'index.html' in names and 'styles.css' in names and any(n.startswith('assets/') for n in names), names)
check('landing.zip: zip integrity', z.testzip() is None)
idx = z.read('index.html').decode('utf-8')
doc = valid('landing.zip index.html', idx)
check('landing.zip: edited heading text', 'Rockets for everyone' in doc.text_content())
check('landing.zip: text typed in code view', doc.get_element_by_id('from-code', None) is not None)
check('landing.zip: links styles.css', doc.find('.//link[@rel="stylesheet"][@href="styles.css"]') is not None)
check('landing.zip: SEO description', (doc.find('.//meta[@name="description"]').get('content') or '').startswith('Acme builds'))
check('landing.zip: one h1', len(doc.findall('.//h1')) == 1)
for img in doc.iter('img'):
    src = img.get('src')
    if src.startswith('assets/'):
        check(f'landing.zip: image {src} in ZIP', src in names)
fav = doc.find('.//link[@rel="icon"]')
check('landing.zip: favicon file present', fav is not None and fav.get('href') in names)
css = z.read('styles.css').decode('utf-8')
check('landing.zip: CSS braces balanced', css.count('{') == css.count('}'))
check('landing.zip: theme variables in CSS', '--color-primary' in css)

# Single file
single = open(path('landing-single.html'), encoding='utf-8').read()
d2 = valid('landing-single.html', single)
check('single: styles inlined in <style>', d2.find('.//style') is not None and d2.find('.//link[@rel="stylesheet"]') is None)
check('single: images embedded as data: URLs', all((i.get('src') or '').startswith(('data:', 'http')) for i in d2.iter('img')))

# Imported hand-written page, edited and saved
page = open(path('edited-page.html'), encoding='utf-8').read()
d3 = valid('edited-page.html', page)
check('edited page: edit present', 'Frisches Brot und Brötchen' in d3.text_content())
check('edited page: lang kept', d3.get('lang') == 'de')
scripts = d3.findall('.//script')
check('edited page: script restored and runnable', len(scripts) == 1 and scripts[0].get('type') in (None, 'text/javascript') and 'function track' in scripts[0].text)
a = d3.find('.//a[@class="btn"]')
check('edited page: onclick handler restored', a is not None and a.get('onclick') == "track('cta')")
check('edited page: missing image keeps its address', d3.find('.//img').get('src') == 'images/brot.png')
check('edited page: Word junk removed', 'MsoNormal' not in page and 'o:p' not in page)
check('edited page: media query kept', '@media (max-width: 600px)' in page)

# ZIP round trip
z2 = zipfile.ZipFile(path('site-roundtrip.zip'))
n2 = z2.namelist()
check('round trip: both pages', 'index.html' in n2 and 'about.html' in n2, n2)
check('round trip: image kept byte for byte', any(n.endswith('dot.png') for n in n2) and z2.read([n for n in n2 if n.endswith('dot.png')][0]) == zipfile.ZipFile(os.path.join(os.path.dirname(__file__), 'fixtures', 'site.zip')).read('site/img/dot.png'))
about = z2.read('about.html').decode('utf-8')
d4 = valid('round trip about.html', about)
check('round trip: edit on second page', 'We are small. Very small.' in d4.text_content())
home = lhtml.document_fromstring(z2.read('index.html'))
check('round trip: link between pages kept', home.find('.//a[@href="about.html"]') is not None)
check('round trip: image reference points into ZIP', all(i.get('src') in n2 for i in home.iter('img')))
check('round trip: stylesheet colour kept', '#0f766e' in z2.read('styles.css').decode('utf-8'))

# E-mail
mail = open(path('email.html'), encoding='utf-8').read()
d5 = valid('email.html', mail)
check('email: table layout', d5.find('.//table') is not None)
styled = [e for e in d5.iter() if isinstance(e.tag, str) and e.get('style')]
loose = [e.tag for e in d5.find('body').iter('h1', 'h2', 'h3', 'p', 'a', 'img') if not e.get('style')]
check('email: styles inlined on elements', len(styled) > 10 and not loose, loose or len(styled))
check('email: no CSS variables left in inline styles', not any('var(' in e.get('style') for e in styled))

# Phone export
z3 = zipfile.ZipFile(path('phone.zip'))
valid('phone.zip index.html', z3.read('index.html').decode('utf-8'))

ok = sum(results)
print(f'\n{ok}/{len(results)} checks passed')
sys.exit(0 if ok == len(results) else 1)
