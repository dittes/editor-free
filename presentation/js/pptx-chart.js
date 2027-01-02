// pptx-chart.js
// Charts in PowerPoint files. PptxGenJS places the chart on the slide; the chart part
// and its workbook are written here, strictly in the order and with the elements the
// file format prescribes. PptxGenJS's own chart parts have three axes per chart and
// elements in the wrong places: PowerPoint forgives that, Keynote leaves the chart out.

import { chartColors } from './render.js';
import { tint } from './themes.js';
import { chartXml as sharedChartXml, colName, num } from '../../shared/chart-xml.js';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Excel number format for a chart's unit ("€", "$", "%" or nothing). */
export function numberFormat(data) {
  const vals = data.series.flatMap(s => s.values).map(num).filter(v => v !== null);
  const digits = vals.some(v => Math.abs(v * 10 - Math.round(v * 10)) > 1e-6) ? 2 : vals.some(v => !Number.isInteger(v)) ? 1 : 0;
  const base = `#,##0${digits ? `.${'0'.repeat(digits)}` : ''}`;
  if (!data.fmt) return base;
  const unit = `"${String(data.fmt).replace(/"/g, '')}"`;
  return data.fmt === '%' ? `${base}${unit}` : `${unit}${base}`;
}

/** The unit a number format stands for, when reading a file. */
export function unitOf(code) {
  const c = String(code || '');
  if (/%/.test(c)) return '%';
  return /["\\]?([€$£¥])/.exec(c)?.[1] || '';
}

export function chartXml(o, theme) {
  const c = theme.colors, last = o.data.categories.length + 1, col = k => `Sheet1!$${colName(k + 1)}$`;
  return sharedChartXml(o, {
    colors: chartColors(o, theme), code: numberFormat(o.data), external: true,
    text: c.text, muted: c.muted, grid: tint(c.muted, 0.6), bg: c.bg, bodyFont: theme.bodyFont, headingFont: theme.headingFont,
    refs: { cat: `Sheet1!$A$2:$A$${last}`, name: k => `${col(k)}1`, val: k => `${col(k)}2:$${colName(k + 1)}$${last}` },
  });
}

/** The workbook behind the chart ("Edit data" in PowerPoint). zipSync comes from fflate. */
export function chartWorkbook(o, zipSync) {
  const d = o.data, enc = s => new TextEncoder().encode(HEAD + s);
  const s = (ref, v) => `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  const scatter = o.chart === 'scatter';
  const rows = [`<row r="1">${s('A1', scatter ? 'X' : ' ')}${d.series.map((x, k) => s(`${colName(k + 1)}1`, x.name)).join('')}</row>`,
    ...d.categories.map((c, i) => `<row r="${i + 2}">${scatter ? `<c r="A${i + 2}"><v>${num(c) ?? i + 1}</v></c>` : s(`A${i + 2}`, c)}${d.series.map((x, k) => (num(x.values[i]) === null ? '' : `<c r="${colName(k + 1)}${i + 2}"><v>${num(x.values[i])}</v></c>`)).join('')}</row>`)];
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', off = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', pkg = 'http://schemas.openxmlformats.org/package/2006';
  return zipSync({
    '[Content_Types].xml': enc(`<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    '_rels/.rels': enc(`<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${off}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': enc(`<workbook xmlns="${main}" xmlns:r="${off}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': enc(`<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${off}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': enc(`<worksheet xmlns="${main}"><sheetData>${rows.join('')}</sheetData></worksheet>`),
  });
}
