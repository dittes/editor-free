"""Makes the Word files the tests open: python3 fixtures.py <folder> (needs python-docx, Pillow, LibreOffice)."""
import io, os, subprocess, sys
from docx import Document
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_COLOR_INDEX, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import qn, nsdecls
from docx.shared import Cm, Pt, RGBColor
from PIL import Image, ImageDraw

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
LOREM = ('Word processors divide text into lines and lines into pages. Every paragraph here is long enough to wrap several '
         'times, so that differences in letter widths, spacing or line height would soon move a line from one page to another. ')

im = Image.new('RGB', (400, 240), '#1d4ed8')
ImageDraw.Draw(im).ellipse((120, 40, 280, 200), fill='#ffd166')
im.save(f'{out}/pic.png')


def field(p, instr, text='1'):
    for kind, val in (('begin', None), (None, instr), ('separate', None), ('t', text), ('end', None)):
        r = p.add_run()
        if kind == 't': r.text = val
        elif kind: c = OxmlElement('w:fldChar'); c.set(qn('w:fldCharType'), kind); r._r.append(c)
        else: c = OxmlElement('w:instrText'); c.set(qn('xml:space'), 'preserve'); c.text = f' {val} '; r._r.append(c)


# ── report.docx: a bit of everything ──
d = Document()
d.core_properties.title = 'Quarterly report'; d.core_properties.author = 'Test Author'
s = d.sections[0]; s.page_width, s.page_height = Cm(21), Cm(29.7); s.left_margin = s.right_margin = Cm(2.5)
s.header.paragraphs[0].text = 'Quarterly report'
fp = s.footer.paragraphs[0]; fp.alignment = WD_ALIGN_PARAGRAPH.CENTER; fp.add_run('Page '); field(fp, 'PAGE'); fp.add_run(' of '); field(fp, 'NUMPAGES')
d.add_heading('Quarterly report', 0)
d.add_heading('Introduction', 1)
p = d.add_paragraph('Normal text with '); p.add_run('bold').bold = True; p.add_run(', '); p.add_run('italic').italic = True; p.add_run(', ')
p.add_run('underlined').underline = True; p.add_run(', '); r = p.add_run('red'); r.font.color.rgb = RGBColor(200, 0, 0); p.add_run(', ')
r = p.add_run('highlighted'); r.font.highlight_color = WD_COLOR_INDEX.YELLOW; p.add_run(' and H'); r = p.add_run('2'); r.font.subscript = True; p.add_run('O, E=mc'); r = p.add_run('2'); r.font.superscript = True; p.add_run('. Žluťoučký kůň, Zażółć gęślą jaźń, Übergröße, œuvre.')
for i in range(3): d.add_paragraph(LOREM * 3).alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
d.add_heading('Lists', 2)
for x in ('First point', 'Second point', 'Third point'): d.add_paragraph(x, style='List Bullet')
for x in ('Step one', 'Step two', 'Step three'): d.add_paragraph(x, style='List Number')
d.add_paragraph('Nested', style='List Bullet 2')
d.add_heading('Picture', 2)
d.add_picture(f'{out}/pic.png', width=Cm(7)); d.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
d.add_heading('Table', 2)
t = d.add_table(rows=1, cols=4); t.style = 'Light Grid Accent 1'
for c, x in zip(t.rows[0].cells, ('Item', 'Q1', 'Q2', 'Total')): c.text = x
h = OxmlElement('w:tblHeader'); t.rows[0]._tr.get_or_add_trPr().append(h)
for i in range(40):
    for c, x in zip(t.add_row().cells, (f'Product {i + 1}', str(i * 3), str(i * 5), str(i * 8))): c.text = x
m = t.cell(1, 1).merge(t.cell(2, 2)); m.text = 'merged'
d.add_paragraph()
p = d.add_paragraph('A paragraph with a comment in it.'); d.add_comment(p.runs, text='Please check this number.', author='Mara', initials='M')
p = d.add_paragraph('Tabs'); p.paragraph_format.tab_stops.add_tab_stop(Cm(8), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS); p.add_run('\t12,50')
p = d.add_paragraph('Tracked: ')
p._p.append(parse_xml(f'<w:ins {nsdecls("w")} w:id="90" w:author="Jo" w:date="2026-01-05T10:00:00Z"><w:r><w:t>inserted</w:t></w:r></w:ins>'))
p._p.append(parse_xml(f'<w:del {nsdecls("w")} w:id="91" w:author="Jo" w:date="2026-01-05T10:00:00Z"><w:r><w:delText xml:space="preserve"> removed</w:delText></w:r></w:del>'))
p = d.add_paragraph('Before the break'); p.add_run().add_break(WD_BREAK.PAGE); p.add_run('After the break')
s2 = d.add_section(WD_SECTION.NEW_PAGE); s2.orientation = WD_ORIENT.LANDSCAPE; s2.page_width, s2.page_height = Cm(29.7), Cm(21)
d.add_heading('Landscape', 1); d.add_paragraph(LOREM * 6)
d.save(f'{out}/report.docx')

# ── control.docx: content controls around paragraphs ──
d = Document(); d.add_paragraph('Before'); body = d.element.body
for tag, pr, texts in (('choice', '<w:dropDownList><w:listItem w:displayText="Red" w:value="r"/><w:listItem w:displayText="Blue" w:value="b"/></w:dropDownList>', ['Red']), ('bound', '<w:dataBinding w:xpath="/a" w:storeItemID="{0}"/><w:text/>', ['Bound one', 'Bound two'])):
    body.insert(len(body) - 1, parse_xml(f'<w:sdt {nsdecls("w")}><w:sdtPr><w:tag w:val="{tag}"/>{pr}</w:sdtPr><w:sdtContent>' + ''.join(f'<w:p><w:r><w:t>{x}</w:t></w:r></w:p>' for x in texts) + '</w:sdtContent></w:sdt>'))
d.add_paragraph('After'); d.save(f'{out}/control.docx')

# ── long.docx: only text, for page breaks ──
d = Document(); s = d.sections[0]; s.page_width, s.page_height = Cm(21), Cm(29.7)
for i in range(30):
    d.add_heading(f'Chapter {i + 1}', 1)
    for k in range(3): d.add_paragraph(LOREM * (2 + (i + k) % 4))
d.save(f'{out}/long.docx')

# ── notes.docx: footnotes, endnotes, a contents list and floating picture written by LibreOffice ──
html = '<html><body><h1>Notes</h1>' + ''.join(f'<p>{LOREM * 3}<a class="sdfootnoteanc" name="sdfootnote{i}anc" href="#sdfootnote{i}sym"><sup>{i}</sup></a> {LOREM}</p>' for i in range(1, 9)) + ''.join(f'<div id="sdfootnote{i}"><p class="sdfootnote"><a class="sdfootnotesym" name="sdfootnote{i}sym" href="#sdfootnote{i}anc">{i}</a> Source number {i}, with a few more words.</p></div>' for i in range(1, 9)) + '</body></html>'
open(f'{out}/notes.html', 'w').write(html)
subprocess.run(['soffice', '--headless', '--convert-to', 'docx:Office Open XML Text', '--infilter=HTML (StarWriter)', '--outdir', out, f'{out}/notes.html'], check=True, capture_output=True)

# ── report.odt, notes.odt: the same as OpenDocument ──
subprocess.run(['soffice', '--headless', '--convert-to', 'odt', '--outdir', out, f'{out}/report.docx', f'{out}/notes.docx'], check=True, capture_output=True)
print('written to', out)
