#!/usr/bin/env python3
"""Independent checks of Presentation Studio's files, printed as JSON.

  verify.py pptx <file>        slides, text, tables, charts, pictures, notes, hidden
  verify.py pdf <file>         page count, sizes, text, embedded fonts, letters missing when rendered
  verify.py zip <file>         image files in a zip and their pixel sizes
  verify.py image <file>       one image's size
  verify.py fixture <dir>      writes sample.pptx (python-pptx) and sample.odp
  verify.py keep <dir>         writes kept.pptx: a deck with things this app shows but cannot make
  verify.py same <orig> <file> which parts of two files differ, and whether the second is sound
  verify.py videos <dir>       writes test clips (needs ffmpeg) and movies.pptx
"""
import json, sys, zipfile, io, os

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'shared', 'tests'))
from pdf_ink import describe, missing_letters

def video_info(sh):
    """A video on a slide: its file, trim, crop, frame and how it starts, from the raw XML."""
    import hashlib
    ns = {'a': 'http://schemas.openxmlformats.org/drawingml/2006/main', 'p': 'http://schemas.openxmlformats.org/presentationml/2006/main',
          'p14': 'http://schemas.microsoft.com/office/powerpoint/2010/main', 'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
    el = sh._element
    link = el.find('.//a:videoFile', ns)
    if link is None:
        return None
    media = el.find('.//p14:media', ns)
    part = sh.part.related_part(media.get('{%s}embed' % ns['r']))
    trim, crop = media.find('p14:trim', ns), el.find('.//a:srcRect', ns)
    timing = sh.part._element.find('p:timing', ns)
    ids = [t.get('id') for t in timing.iter('{%s}cTn' % ns['p'])] if timing is not None else []
    node = next(n for n in timing.iter('{%s}cMediaNode' % ns['p']) if n.find('.//p:spTgt', ns).get('spid') == str(sh.shape_id))
    plays = [c for c in timing.iter('{%s}cmd' % ns['p']) if c.get('cmd', '').startswith('play') and c.find('.//p:spTgt', ns).get('spid') == str(sh.shape_id)]
    return {'name': sh.name, 'type': part.content_type, 'part': str(part.partname), 'sha1': hashlib.sha1(part.blob).hexdigest(), 'poster': sh.part.related_part(el.find('.//a:blip', ns).get('{%s}embed' % ns['r'])).content_type,
            'linked': sh.part.related_part(link.get('{%s}link' % ns['r'])) is part, 'trim': dict(trim.attrib) if trim is not None else {}, 'crop': dict(crop.attrib) if crop is not None else {},
            'geom': el.find('.//a:prstGeom', ns).get('prst'), 'box': [sh.left, sh.top, sh.width, sh.height], 'mute': node.get('mute') == '1', 'loop': node.find('p:cTn', ns).get('repeatCount') == 'indefinite',
            'start': [c.getparent().getparent().get('nodeType') for c in plays], 'unique_ids': len(ids) == len(set(ids))}

def pptx_info(path):
    from pptx import Presentation
    from pptx.util import Emu
    prs = Presentation(path)
    out = {'width': prs.slide_width, 'height': prs.slide_height, 'slides': []}
    for s in prs.slides:
        info = {'texts': [], 'tables': [], 'charts': [], 'pictures': 0, 'videos': [], 'shapes': 0, 'notes': '', 'hidden': s._element.get('show') == '0'}
        for sh in s.shapes:
            info['shapes'] += 1
            if sh.has_text_frame and sh.text_frame.text.strip():
                info['texts'].append(sh.text_frame.text)
            if getattr(sh, 'has_table', False) and sh.has_table:
                info['tables'].append([[c.text for c in r.cells] for r in sh.table.rows])
            if getattr(sh, 'has_chart', False) and sh.has_chart:
                ch = sh.chart
                plot = ch.plots[0]
                info['charts'].append({'type': str(ch.chart_type), 'categories': [str(c) for c in plot.categories], 'series': [[s.name, list(s.values)] for s in plot.series]})
            movie = video_info(sh)
            if movie:
                info['videos'].append(movie)
            if sh.shape_type == 13:
                info['pictures'] += 1
        if s.has_notes_slide:
            info['notes'] = s.notes_slide.notes_text_frame.text
        out['slides'].append(info)
    return out

def pdf_info(path):
    from pypdf import PdfReader
    r = PdfReader(path)
    checked, missing = missing_letters(path)
    fonts = set()
    for p in r.pages:
        res = p.get('/Resources') or {}
        fd = res.get('/Font') or {}
        for k in fd:
            f = fd[k].get_object()
            fonts.add(str(f.get('/BaseFont')))
    return {'pages': len(r.pages), 'sizes': [[round(float(p.mediabox.width)), round(float(p.mediabox.height))] for p in r.pages],
            'texts': [p.extract_text() or '' for p in r.pages], 'fonts': sorted(fonts),
            'letters': checked, 'missing': describe(checked, missing) if missing else ''}

def zip_info(path):
    from PIL import Image
    z = zipfile.ZipFile(path)
    files = []
    for n in z.namelist():
        data = z.read(n)
        if n.endswith('.pdf'):
            from pypdf import PdfReader
            files.append({'name': n, 'pdf_pages': len(PdfReader(io.BytesIO(data)).pages)})
        elif n.endswith('.svg'):
            files.append({'name': n, 'svg': data[:200].decode('utf8', 'replace').startswith('<svg') or b'<svg' in data[:400], 'bytes': len(data)})
        else:
            im = Image.open(io.BytesIO(data))
            files.append({'name': n, 'size': list(im.size), 'format': im.format})
    return {'files': files}

def image_info(path):
    from PIL import Image
    im = Image.open(path)
    return {'size': list(im.size), 'format': im.format}

def videos(d):
    """Clips made with ffmpeg (red, then green, then blue) and a python-pptx deck holding three of them."""
    import subprocess
    from pptx import Presentation
    from pptx.util import Inches
    src = ['-f', 'lavfi', '-i', 'color=red:s=640x360:r=25:d=1.5[a];color=lime:s=640x360:r=25:d=1.5[b];color=blue:s=640x360:r=25:d=1[c];[a][b][c]concat=n=3', '-f', 'lavfi', '-i', 'sine=440:d=4']
    out = lambda n: os.path.join(d, n)
    for name, args in {'clip.webm': ['-c:v', 'libvpx-vp9', '-c:a', 'libopus'], 'clip.mp4': ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac'], 'clip.wmv': ['-c:v', 'wmv2', '-c:a', 'wmav2'], 'clip-av1.mp4': ['-c:v', 'libsvtav1', '-c:a', 'libopus'],
                       'fade.webm': ['-vf', 'fade=in:0:20', '-c:v', 'libvpx', '-c:a', 'libvorbis']}.items():
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *src, *args, '-t', '4', out(name)], check=True, stderr=subprocess.DEVNULL)
    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
    s = prs.slides.add_slide(prs.slide_layouts[6])
    s.shapes.add_movie(out('clip.webm'), Inches(1), Inches(1), Inches(6.4), Inches(3.6), mime_type='video/webm')
    s.shapes.add_movie(out('clip.wmv'), Inches(8), Inches(1), Inches(3.2), Inches(1.8), mime_type='video/x-ms-wmv')
    s.shapes.add_movie(out('clip.mp4'), Inches(8), Inches(4), Inches(3.2), Inches(1.8), mime_type='video/mp4')
    prs.save(out('movies.pptx'))
    return {'ok': True}

def fixture(d):
    from pptx import Presentation
    from pptx.util import Inches, Pt
    from pptx.chart.data import CategoryChartData
    from pptx.enum.chart import XL_CHART_TYPE
    from pptx.dml.color import RGBColor
    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
    s = prs.slides.add_slide(prs.slide_layouts[0])
    s.shapes.title.text = 'Fixture deck'
    s.placeholders[1].text = 'Made with python-pptx'
    s.notes_slide.notes_text_frame.text = 'Notes on the first slide'
    s = prs.slides.add_slide(prs.slide_layouts[1])
    s.shapes.title.text = 'Bullets'
    tf = s.placeholders[1].text_frame
    tf.text = 'First point'
    p = tf.add_paragraph(); p.text = 'Second point'
    p = tf.add_paragraph(); p.text = 'Sub point'; p.level = 1
    s = prs.slides.add_slide(prs.slide_layouts[6])
    box = s.shapes.add_shape(1, Inches(1), Inches(1), Inches(3), Inches(1.5))
    box.fill.solid(); box.fill.fore_color.rgb = RGBColor(0x22, 0x88, 0xcc)
    box.text_frame.text = 'Blue box'
    rows = s.shapes.add_table(3, 2, Inches(5), Inches(1), Inches(6), Inches(2)).table
    for r, vals in enumerate([['Item', 'Price'], ['Tea', '3'], ['Cake', '4']]):
        for c, v in enumerate(vals): rows.cell(r, c).text = v
    cd = CategoryChartData(); cd.categories = ['Q1', 'Q2', 'Q3']; cd.add_series('Sales', (10, 20, 15))
    s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1), Inches(3.5), Inches(6), Inches(3.5), cd)
    s.notes_slide.notes_text_frame.text = 'Table and chart slide'
    prs.save(os.path.join(d, 'sample.pptx'))

    content = '''<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" office:version="1.2">
<office:body><office:presentation>
<draw:page draw:name="page1">
<draw:frame presentation:class="title" svg:x="2cm" svg:y="1cm" svg:width="24cm" svg:height="3cm"><draw:text-box><text:p>ODP title</text:p></draw:text-box></draw:frame>
<draw:frame presentation:class="outline" svg:x="2cm" svg:y="5cm" svg:width="24cm" svg:height="10cm"><draw:text-box><text:list><text:list-item><text:p>Alpha</text:p></text:list-item><text:list-item><text:p>Beta</text:p></text:list-item></text:list></draw:text-box></draw:frame>
<presentation:notes><draw:frame presentation:class="notes"><draw:text-box><text:p>ODP notes</text:p></draw:text-box></draw:frame></presentation:notes>
</draw:page>
<draw:page draw:name="page2">
<draw:custom-shape svg:x="3cm" svg:y="3cm" svg:width="6cm" svg:height="4cm"><text:p>Shape text</text:p><draw:enhanced-geometry draw:type="rectangle"/></draw:custom-shape>
</draw:page>
</office:presentation></office:body></office:document-content>'''
    styles = '''<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2">
<office:automatic-styles><style:page-layout style:name="PM1"><style:page-layout-properties fo:page-width="28cm" fo:page-height="15.75cm"/></style:page-layout></office:automatic-styles>
</office:document-styles>'''
    with zipfile.ZipFile(os.path.join(d, 'sample.odp'), 'w') as z:
        z.writestr(zipfile.ZipInfo('mimetype'), 'application/vnd.oasis.opendocument.presentation')
        z.writestr('content.xml', content)
        z.writestr('styles.xml', styles)
        z.writestr('META-INF/manifest.xml', '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.presentation"/></manifest:manifest>')
    return {'ok': True}

def keep(d):
    """A cylinder, gradient, free form, turned group, merged cells, cropped picture, link, empty placeholder, section, 11 layouts."""
    from pptx import Presentation
    from pptx.util import Inches
    from pptx.chart.data import CategoryChartData
    from pptx.enum.chart import XL_CHART_TYPE
    from lxml import etree
    from PIL import Image
    pic = io.BytesIO()
    im = Image.new('RGB', (100, 50), '#ff0000')
    im.paste('#0000ff', (50, 0, 100, 50))
    im.save(pic, 'PNG')
    P = Presentation()
    P.slide_width, P.slide_height = Inches(10), Inches(5.625)
    s = P.slides.add_slide(P.slide_layouts[0])
    s.shapes.title.text = 'First title'
    s.notes_slide.notes_text_frame.text = 'Say hello'
    s = P.slides.add_slide(P.slide_layouts[5])
    s.shapes.title.text = 'Second'
    can = s.shapes.add_shape(13, Inches(.5), Inches(1.5), Inches(1), Inches(1)); can.name = 'Can'
    box = s.shapes.add_shape(1, Inches(2), Inches(1.5), Inches(2), Inches(1)); box.name = 'Box'; box.fill.gradient()
    p = box.text_frame.paragraphs[0]
    a, b = p.add_run(), p.add_run()
    a.text, b.text = 'See ', 'the link'
    b.hyperlink.address = 'https://example.com/'
    f = s.shapes.build_freeform(Inches(4.5), Inches(1.5)); f.add_line_segments([(Inches(5.5), Inches(1.5)), (Inches(5), Inches(2.5))]); f.convert_to_shape().name = 'Free'
    g = s.shapes.add_group_shape(); g.name = 'Turned'
    g.shapes.add_shape(9, Inches(6), Inches(1.5), Inches(.5), Inches(.5)); g.shapes.add_shape(1, Inches(7), Inches(1.5), Inches(.5), Inches(.5)); g.rotation = 90
    t = s.shapes.add_table(3, 3, Inches(.5), Inches(3.2), Inches(4), Inches(1)).table
    for r in range(3):
        for c in range(3):
            t.cell(r, c).text = f'{r}{c}' if (r, c) != (1, 1) else ''
    t.cell(1, 0).merge(t.cell(1, 1))
    s.shapes.add_picture(pic, Inches(8), Inches(1.5), Inches(1), Inches(1)).crop_left = .5
    cd = CategoryChartData(); cd.categories = ['A', 'B', 'C']; cd.add_series('S', (1, None, 3))
    s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(5), Inches(3), Inches(4), Inches(2), cd)
    P.slides.add_slide(P.slide_layouts[1]).shapes.title.text = 'Third'   # its text placeholder stays empty
    el = P.part._element
    ids = [x.get('id') for x in el.sldIdLst]
    el.append(etree.fromstring('<p:extLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:section name="All" id="{11111111-2222-4333-8444-555555555555}"><p14:sldIdLst>%s</p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst>' % ''.join(f'<p14:sldId id="{i}"/>' for i in ids)))
    P.save(os.path.join(d, 'kept.pptx'))
    return {'ok': True}

def same(orig):
    import re, xml.etree.ElementTree as E
    from lxml import etree
    from pptx import Presentation
    a, b = zipfile.ZipFile(orig), zipfile.ZipFile(sys.argv[3])
    na, nb = set(a.namelist()), set(b.namelist())
    missing, twice = [], []
    for n in nb:
        if n.endswith('.rels'):
            home = os.path.dirname(n.replace('_rels/', ''))
            for rel in re.findall(r'<Relationship [^>]*>', b.read(n).decode()):
                to = re.search(r'Target="([^"]*)"', rel)[1]
                if 'External' not in rel and (to[1:] if to[0] == '/' else os.path.normpath(os.path.join(home, to))) not in nb:
                    missing.append(f'{n}: {to}')
    canon = lambda z, n: E.canonicalize(z.read(n).decode('utf8'), strip_text=True)
    P = Presentation(sys.argv[3])
    for s in P.slides:
        ids = [e.get('id') for e in s._element.iter() if str(e.tag).endswith('cNvPr')]
        if len(ids) != len(set(ids)):
            twice.append(str(s.part.partname))
    return {'lost': sorted(na - nb), 'new': sorted(nb - na), 'differ': sorted(n for n in na & nb if n.endswith('.xml') and n != '[Content_Types].xml' and canon(a, n) != canon(b, n)),
            'missing': missing, 'twice': twice, 'layouts': len(P.slide_layouts), 'sections': b.read('ppt/presentation.xml').count(b'14:sldId '),
            'slides': [etree.tostring(s._element).decode() for s in P.slides], 'notes': [s.notes_slide.notes_text_frame.text if s.has_notes_slide else '' for s in P.slides]}

if __name__ == '__main__':
    kind, path = sys.argv[1], sys.argv[2]
    fn = {'pptx': pptx_info, 'pdf': pdf_info, 'zip': zip_info, 'image': image_info, 'fixture': fixture, 'keep': keep, 'same': same, 'videos': videos}[kind]
    print(json.dumps(fn(path), default=str))
