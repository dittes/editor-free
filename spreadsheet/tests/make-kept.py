#!/usr/bin/env python3
"""Makes kept.xlsm: a small workbook as Excel writes it, with things this app shows but doesn't edit. Needs XlsxWriter and Pillow.
The macro part is only a few bytes of filler, there is no macro in it."""
import io, os
import xlsxwriter
from PIL import Image

here = os.path.dirname(os.path.abspath(__file__))
pic, vba = io.BytesIO(), io.BytesIO(b'not a real macro, only to see that the bytes stay')
Image.new('RGB', (60, 40), '#cc3355').save(pic, 'PNG')
w = xlsxwriter.Workbook(os.path.join(here, 'kept.xlsm'))
w.add_vba_project(vba, True)
s = w.add_worksheet('Data')
bold = w.add_format({'bold': True, 'bg_color': '#DDEEFF'})
for c, h in enumerate(['Region', 'Qty', 'Price', 'Total', 'Trend']):
    s.write(0, c, h, bold)
for r in range(1, 13):
    s.write(r, 0, ['North', 'South', 'East'][r % 3])
    s.write(r, 1, r * 3 % 17 + 1)
    s.write(r, 2, 9.5 + r)
    s.write_formula(r, 3, f'=B{r + 1}*C{r + 1}', None, (r * 3 % 17 + 1) * (9.5 + r))
    s.add_sparkline(r, 4, {'range': f'Data!B{r + 1}:D{r + 1}'})
    if r % 3:
        s.set_row(r, None, None, {'hidden': True})
s.autofilter(0, 0, 12, 3)
s.filter_column_list('A', ['North'])
s.conditional_format('B2:B13', {'type': 'icon_set', 'icon_style': '3_arrows'})
s.data_validation('C2:C13', {'validate': 'decimal', 'criteria': '<', 'value': '=$B$20', 'error_message': 'Too much'})
s.data_validation('B2:B13', {'validate': 'integer', 'criteria': '>=', 'value': 1, 'input_title': 'Pieces', 'input_message': 'Whole numbers'})
s.write_rich_string('A15', 'One ', bold, 'bold', ' word')
chart = w.add_chart({'type': 'column'})
chart.add_series({'categories': '=Data!$A$2:$A$13', 'values': '=Data!$D$2:$D$13', 'name': 'Total', 'trendline': {'type': 'linear'}})
chart.set_title({'name': 'Totals'})
s.insert_chart('G2', chart)
s.insert_image('G20', 'dot.png', {'image_data': pic})
s.insert_textbox('G25', 'A box')
s.set_landscape()
s.repeat_rows(0)
s.set_header('&CMy header')
s.set_h_pagebreaks([6])
t = w.add_worksheet('Table')
t.add_table('A1:C5', {'name': 'Costs', 'data': [['a', 1, 2], ['b', 3, 4], ['c', 5, 6]], 'columns': [{'header': 'K'}, {'header': 'X'}, {'header': 'Y'}], 'total_row': 1})
t.write_formula('E1', '=SUM(Costs[X])', None, 9)
t.set_column('G:H', 12, None, {'level': 1})
w.close()
