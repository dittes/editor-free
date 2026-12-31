"""Writes the test files for run.mjs: a Word manuscript, Markdown, an EPUB 2 with its own look,
an EPUB with DRM and pictures. Usage: python3 tests/fixtures.py outDir"""
import io, sys, zipfile
from pathlib import Path
from PIL import Image, ImageDraw

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)


def picture(w, h, color, fmt):
    im = Image.effect_noise((w, h), 60).convert('RGB') if fmt == 'JPEG' else Image.new('RGB', (w, h), color)
    ImageDraw.Draw(im).ellipse((w * .2, h * .2, w * .8, h * .8), fill=color if fmt == 'JPEG' else 'white')
    b = io.BytesIO(); im.save(b, fmt); return b.getvalue()


jpg, png = picture(3000, 2000, '#c2410c', 'JPEG'), picture(320, 200, '#0f766e', 'PNG')
(out / 'photo.jpg').write_bytes(jpg); (out / 'chart.png').write_bytes(png)

# ── Word ──
W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'


def r(text, props=''):
    return f'<w:r>{f"<w:rPr>{props}</w:rPr>" if props else ""}<w:t xml:space="preserve">{text}</w:t></w:r>'


def p(*runs, style='', extra=''):
    return f'<w:p><w:pPr>{f"<w:pStyle w:val={chr(34)}{style}{chr(34)}/>" if style else ""}{extra}</w:pPr>{"".join(runs)}</w:p>'


note = lambda i: f'<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="{i}"/></w:r>'
image = '<w:r><w:drawing><wp:inline><wp:docPr id="1" name="x" descr="A green chart"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
num = lambda i, l=0: f'<w:numPr><w:ilvl w:val="{l}"/><w:numId w:val="{i}"/></w:numPr>'
cell = lambda s: f'<w:tc>{p(r(s))}</w:tc>'
body = ''.join([
    p(r('Of Tides &amp; Lamps'), style='Title'),
    p(r('Chapter One'), style='Heading1'),
    p(r('It was a '), r('dark', '<w:b/>'), r(' and '), r('stormy', '<w:i/>'), r(' night'), note(2), r('.')),
    p('<w:hyperlink r:id="rId6">' + r('The source') + '</w:hyperlink>', r(' is online.')),
    p(r('First'), extra=num(1)), p(r('Nested'), extra=num(1, 1)), p(r('Second'), extra=num(1)),
    p(r('Chapter Two'), style='Heading1'),
    p(r('A section'), style='Heading2'),
    p(image),
    f'<w:tbl><w:tr>{cell("Name")}{cell("Age")}</w:tr><w:tr>{cell("Ada")}{cell("36")}</w:tr></w:tbl>',
    p(r('Another note'), note(3), r('.')),
    p(r('Chapter Three'), style='Heading1'), p(r('The end.')),
])
styles = ''.join(f'<w:style w:type="paragraph" w:styleId="{i}"><w:name w:val="{n}"/>{f"<w:pPr><w:outlineLvl w:val={chr(34)}{o}{chr(34)}/></w:pPr>" if o is not None else ""}</w:style>' for i, n, o in [('Title', 'Title', None), ('Heading1', 'heading 1', 0), ('Heading2', 'heading 2', 1)])
rel = lambda i, t, target, ext='': f'<Relationship Id="{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{t}" Target="{target}"{ext}/>'
RELS = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{}</Relationships>'
with zipfile.ZipFile(out / 'manuscript.docx', 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>')
    z.writestr('_rels/.rels', HEAD + RELS.format(rel('rId1', 'officeDocument', 'word/document.xml')))
    z.writestr('word/_rels/document.xml.rels', HEAD + RELS.format(rel('rId5', 'image', 'media/image1.png') + rel('rId6', 'hyperlink', 'https://example.com/', ' TargetMode="External"')))
    z.writestr('word/document.xml', f'{HEAD}<w:document {W}><w:body>{body}</w:body></w:document>')
    z.writestr('word/styles.xml', f'{HEAD}<w:styles {W}>{styles}</w:styles>')
    z.writestr('word/numbering.xml', f'{HEAD}<w:numbering {W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>')
    z.writestr('word/footnotes.xml', f'{HEAD}<w:footnotes {W}><w:footnote w:id="2">{p(r("Or so they say."))}</w:footnote><w:footnote w:id="3">{p(r("Second note."))}</w:footnote></w:footnotes>')
    z.writestr('word/media/image1.png', png)
    z.writestr('docProps/core.xml', HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Of Tides &amp; Lamps</dc:title><dc:creator>Ann Example</dc:creator></cp:coreProperties>')

# ── The same kind of manuscript as OpenDocument, from LibreOffice and others ──
NS = ' '.join(f'xmlns:{k}="urn:oasis:names:tc:opendocument:xmlns:{v}:1.0"' for k, v in dict(office='office', text='text', table='table', style='style', draw='drawing', svg='svg-compatible', fo='xsl-fo-compatible').items()) + ' xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/"'
with zipfile.ZipFile(out / 'manuscript.odt', 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('mimetype', 'application/vnd.oasis.opendocument.text', zipfile.ZIP_STORED)
    z.writestr('META-INF/manifest.xml', HEAD + '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/></manifest:manifest>')
    z.writestr('content.xml', f'''{HEAD}<office:document-content {NS} office:version="1.3"><office:automatic-styles>
<style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style><style:style style:name="T2" style:family="text"><style:text-properties fo:font-style="italic"/></style:style>
<text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="."/><text:list-level-style-bullet text:level="2" text:bullet-char="•"/></text:list-style></office:automatic-styles>
<office:body><office:text><text:h text:style-name="Heading_20_1" text:outline-level="1">Harbour</text:h>
<text:p>It was <text:span text:style-name="T1">dark</text:span> and <text:span text:style-name="T2">stormy</text:span>.<text:note text:id="n1" text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>Or so they say.</text:p></text:note-body></text:note> <text:a xlink:href="https://example.com/">The source</text:a></text:p>
<text:list text:style-name="L1"><text:list-item><text:p>First</text:p><text:list><text:list-item><text:p>Nested</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>Second</text:p></text:list-item></text:list>
<text:h text:style-name="Heading_20_1" text:outline-level="1">Lamp</text:h>
<text:p><draw:frame svg:width="2cm" svg:height="2cm"><draw:image xlink:href="Pictures/a.png"/><svg:desc>A green chart</svg:desc></draw:frame></text:p>
<table:table><table:table-column table:number-columns-repeated="2"/><table:table-row><table:table-cell><text:p>Ada</text:p></table:table-cell><table:table-cell><text:p>36</text:p></table:table-cell></table:table-row></table:table>
<text:p>The end.</text:p></office:text></office:body></office:document-content>''')
    z.writestr('styles.xml', f'{HEAD}<office:document-styles {NS} office:version="1.3"><office:styles><style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph" style:default-outline-level="1"/></office:styles></office:document-styles>')
    z.writestr('meta.xml', f'{HEAD}<office:document-meta {NS} xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.3"><office:meta><dc:title>Of Harbours</dc:title><meta:initial-creator>Ann Example</meta:initial-creator></office:meta></office:document-meta>')
    z.writestr('Pictures/a.png', png)

# ── Markdown ──
(out / 'notes.md').write_text('---\ntitle: Field Notes\nauthor: Bo Writer\nlang: en\n---\n\n# Morning\n\nCoffee *first*.[^1]\n\n- one\n- two\n\n# Evening\n\n> Quiet.\n\n[^1]: Black.\n', 'utf-8')

# ── EPUB 2 with its own styles, NCX only, nested folders, HTML entities, an internal link ──
CONTAINER = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
DOCTYPE = '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">\n'
page = lambda title, b: f'{DOCTYPE}<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="fr">\n<head><title>{title}</title><link rel="stylesheet" type="text/css" href="../css/main.css"/></head>\n<body class="livre">\n{b}\n</body>\n</html>\n'
opf = '''<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="bid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
<dc:title>Le Phare</dc:title><dc:creator opf:role="aut" opf:file-as="Dupont, Marie">Marie Dupont</dc:creator><dc:contributor opf:role="trl">Jean Petit</dc:contributor>
<dc:language>fr</dc:language><dc:identifier id="bid" opf:scheme="UUID">urn:uuid:3f1c1f0e-9b1d-4b7e-8d52-0c5d8c0f9a11</dc:identifier><dc:subject>Roman</dc:subject>
<meta name="cover" content="cov"/><meta name="calibre:series" content="Mer"/><meta name="calibre:series_index" content="2"/>
</metadata>
<manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="css/main.css" media-type="text/css"/>
<item id="cov" href="img/cover.jpg" media-type="image/jpeg"/><item id="fig" href="img/fig 1.png" media-type="image/png"/>
<item id="c0" href="text/cover.xhtml" media-type="application/xhtml+xml"/><item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/two.xhtml" media-type="application/xhtml+xml"/></manifest>
<spine toc="ncx"><itemref idref="c0" linear="no"/><itemref idref="c1"/><itemref idref="c2"/></spine>
<guide><reference type="cover" title="Cover" href="text/cover.xhtml"/><reference type="text" title="Start" href="text/one.xhtml"/></guide>
</package>'''.replace('img/fig 1.png', 'img/fig%201.png')
ncx = '''<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="urn:uuid:3f1c1f0e-9b1d-4b7e-8d52-0c5d8c0f9a11"/></head><docTitle><text>Le Phare</text></docTitle>
<navMap><navPoint id="a" playOrder="1"><navLabel><text>Un</text></navLabel><content src="text/one.xhtml"/><navPoint id="b" playOrder="2"><navLabel><text>La mer</text></navLabel><content src="text/one.xhtml#mer"/></navPoint></navPoint><navPoint id="c" playOrder="3"><navLabel><text>Deux</text></navLabel><content src="text/two.xhtml"/></navPoint></navMap></ncx>'''
small = picture(600, 960, '#1e3a8a', 'JPEG')
with zipfile.ZipFile(out / 'phare.epub', 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('mimetype', 'application/epub+zip', zipfile.ZIP_STORED)
    z.writestr('META-INF/container.xml', CONTAINER); z.writestr('OPS/package.opf', opf); z.writestr('OPS/toc.ncx', ncx)
    z.writestr('OPS/css/main.css', '.livre { font-family: serif; } h1 { color: #1e3a8a; } .lettrine { font-size: 2em; }')
    z.writestr('OPS/img/cover.jpg', small); z.writestr('OPS/img/fig 1.png', png)
    z.writestr('OPS/text/cover.xhtml', page('Couverture', '<div><img src="../img/cover.jpg" alt="Le Phare"/></div>'))
    z.writestr('OPS/text/one.xhtml', page('Un', '<h1>Un</h1>\n<p class="lettrine">La&nbsp;nuit &eacute;tait noire.</p>\n<h2 id="mer">La mer</h2>\n<p>Voir <a href="two.xhtml#fin">la fin</a>.</p>\n<p><img src="../img/fig%201.png" alt=""/></p>'))
    z.writestr('OPS/text/two.xhtml', page('Deux', '<h1>Deux</h1>\n<p>Texte.</p>\n<p id="fin">Fin.</p>'))
with zipfile.ZipFile(out / 'locked.epub', 'w') as z:
    z.writestr('mimetype', 'application/epub+zip'); z.writestr('META-INF/container.xml', CONTAINER); z.writestr('OPS/package.opf', opf)
    z.writestr('META-INF/encryption.xml', '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><enc:CipherData><enc:CipherReference URI="OPS/text/one.xhtml"/></enc:CipherData></enc:EncryptedData></encryption>')
(out / 'broken.epub').write_bytes(b'not a zip')

# Pages next to the package file, and two different pictures with the same name
flat = '''<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:3f2b8c1e-7a55-4a6e-9d0b-2f1f5a1c7e11</dc:identifier><dc:title>Flat</dc:title><dc:language>en</dc:language><dc:creator>A. Tester</dc:creator><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="chapter1.xhtml" media-type="application/xhtml+xml" properties="svg"/><item id="a" href="a/photo.png" media-type="image/png"/><item id="b" href="b/photo.png" media-type="image/png"/></manifest><spine><itemref idref="c1"/></spine></package>'''
xhtml = '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Flat</title></head><body>{}</body></html>'
other = Image.new('RGB', (40, 40), '#b91c1c')
other.save(out / 'other.png')
with zipfile.ZipFile(out / 'flat.epub', 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('mimetype', 'application/epub+zip', zipfile.ZIP_STORED)
    z.writestr('META-INF/container.xml', CONTAINER.replace('OPS/', 'OEBPS/')); z.writestr('OEBPS/package.opf', flat)
    z.writestr('OEBPS/nav.xhtml', xhtml.format('<nav epub:type="toc"><ol><li><a href="chapter1.xhtml">One</a></li></ol></nav>'))
    z.writestr('OEBPS/chapter1.xhtml', xhtml.format('<h1>One</h1><p id="top">First part.</p><p><img src="a/photo.png" alt="A"/></p><p>Second part.</p><p><img src="b/photo.png" alt="B"/></p><p id="low"><a href="chapter1.xhtml#top">up</a> <a href="chapter1.xhtml#low">here</a></p><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 40 40"><title>C</title><image width="40" height="40" xlink:href="b/photo.png"/></svg>'))
    z.writestr('OEBPS/a/photo.png', png); z.write(out / 'other.png', 'OEBPS/b/photo.png')
