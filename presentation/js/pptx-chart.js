// pptx-chart.js
// Charts in PowerPoint files. PptxGenJS places the chart on the slide; the chart part
// and its workbook are written here, strictly in the order and with the elements the
// file format prescribes. PptxGenJS's own chart parts have three axes per chart and
// elements in the wrong places: PowerPoint forgives that, Keynote leaves the chart out.

import { chartColors } from './render.js';
import { tint } from './themes.js';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
const hex = c => c.replace('#', '').toUpperCase();
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const colName = i => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(+v) ? null : +v);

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
  const d = o.data;
  const pie = o.chart === 'pie' || o.chart === 'donut', scatter = o.chart === 'scatter', horiz = o.chart === 'bar';
  const list = pie ? d.series.slice(0, 1) : d.series;
  const n = d.categories.length, last = n + 1;
  const colors = chartColors(o, theme).map(hex);
  const code = esc(numberFormat(d));
  const text = hex(theme.colors.text), muted = hex(theme.colors.muted), grid = hex(tint(theme.colors.muted, 0.6));
  const solid = c => `<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>`;
  const props = (size, color, font, b = 0) => `<a:defRPr sz="${size}" b="${b}">${solid(color)}<a:latin typeface="${esc(font)}"/></a:defRPr>`;
  const txPr = (size, color) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr>${props(size, color, theme.bodyFont)}</a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
  const strs = (ref, items) => `<c:strRef><c:f>${ref}</c:f><c:strCache><c:ptCount val="${items.length}"/>${items.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join('')}</c:strCache></c:strRef>`;
  const nums = (ref, items, f) => `<c:numRef><c:f>${ref}</c:f><c:numCache><c:formatCode>${f}</c:formatCode><c:ptCount val="${items.length}"/>${items.map((v, i) => (num(v) === null ? '' : `<c:pt idx="${i}"><c:v>${num(v)}</c:v></c:pt>`)).join('')}</c:numCache></c:numRef>`;
  const cats = `Sheet1!$A$2:$A$${last}`;
  const xs = d.categories.map((c, i) => num(c) ?? i + 1);
  // Values above columns only where they fit, as on the slide
  const values = !!o.labels && !scatter && (pie || (n * (o.stacked ? 1 : list.length) <= 14 && o.chart !== 'area'));
  const labels = values
    ? `<c:dLbls><c:numFmt formatCode="${pie ? '0%' : code}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${txPr(1200, pie || o.stacked ? 'FFFFFF' : text)}${pie || o.stacked ? '' : `<c:dLblPos val="${o.chart === 'line' ? 't' : 'outEnd'}"/>`}<c:showLegendKey val="0"/><c:showVal val="${pie ? 0 : 1}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="${pie ? 1 : 0}"/><c:showBubbleSize val="0"/></c:dLbls>`
    : '<c:dLbls><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>';

  const ser = list.map((s, k) => {
    const c = colors[k % colors.length], col = colName(k + 1);
    const head = `<c:idx val="${k}"/><c:order val="${k}"/><c:tx>${strs(`Sheet1!$${col}$1`, [s.name])}</c:tx>`;
    const cat = `<c:cat>${strs(cats, d.categories.map(String))}</c:cat>`;
    const vals = nums(`Sheet1!$${col}$2:$${col}$${last}`, d.categories.map((_, i) => s.values[i]), code);
    const line = `<a:ln w="28575" cap="rnd">${solid(c)}<a:round/></a:ln>`;
    if (pie) return `<c:ser>${head}${d.categories.map((_, i) => `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/><c:spPr>${solid(colors[i % colors.length])}<a:ln w="19050">${solid(hex(theme.colors.bg))}</a:ln></c:spPr></c:dPt>`).join('')}${labels}${cat}<c:val>${vals}</c:val></c:ser>`;
    if (scatter) return `<c:ser>${head}<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="8"/><c:spPr>${solid(c)}<a:ln><a:noFill/></a:ln></c:spPr></c:marker><c:xVal>${nums(cats, xs, 'General')}</c:xVal><c:yVal>${vals}</c:yVal><c:smooth val="0"/></c:ser>`;
    if (o.chart === 'line') return `<c:ser>${head}<c:spPr>${line}</c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${solid(hex(theme.colors.bg))}<a:ln w="19050">${solid(c)}</a:ln></c:spPr></c:marker>${labels}${cat}<c:val>${vals}</c:val><c:smooth val="0"/></c:ser>`;
    if (o.chart === 'area') return `<c:ser>${head}<c:spPr><a:solidFill><a:srgbClr val="${c}"><a:alpha val="${o.stacked ? 85000 : 30000}"/></a:srgbClr></a:solidFill>${line}</c:spPr>${labels}${cat}<c:val>${vals}</c:val></c:ser>`;
    return `<c:ser>${head}<c:spPr>${solid(c)}</c:spPr><c:invertIfNegative val="0"/>${labels}${cat}<c:val>${vals}</c:val></c:ser>`;
  }).join('');

  const A = 111111111, B = 222222222, axes = `<c:axId val="${A}"/><c:axId val="${B}"/>`;
  const group = `<c:grouping val="${o.stacked ? 'stacked' : 'standard'}"/>`;
  let plot;
  if (o.chart === 'pie') plot = `<c:pieChart><c:varyColors val="1"/>${ser}<c:firstSliceAng val="0"/></c:pieChart>`;
  else if (o.chart === 'donut') plot = `<c:doughnutChart><c:varyColors val="1"/>${ser}<c:firstSliceAng val="0"/><c:holeSize val="58"/></c:doughnutChart>`;
  else if (scatter) plot = `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${ser}${axes}</c:scatterChart>`;
  else if (o.chart === 'line') plot = `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${ser}<c:marker val="1"/>${axes}</c:lineChart>`;
  else if (o.chart === 'area') plot = `<c:areaChart>${group}<c:varyColors val="0"/>${ser}${axes}</c:areaChart>`;
  else plot = `<c:barChart><c:barDir val="${horiz ? 'bar' : 'col'}"/><c:grouping val="${o.stacked ? 'stacked' : 'clustered'}"/><c:varyColors val="0"/>${ser}<c:gapWidth val="${list.length > 1 && !o.stacked ? 60 : 40}"/>${o.stacked ? '<c:overlap val="100"/>' : ''}${axes}</c:barChart>`;

  if (!pie) {
    const axLine = `<c:spPr><a:ln w="9525">${solid('94A3B8')}</a:ln></c:spPr>`;
    const axis = (id, other, pos, isVal) => `<c:axId val="${id}"/><c:scaling><c:orientation val="${horiz && !isVal ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>`
      + (isVal ? `<c:majorGridlines><c:spPr><a:ln w="6350">${solid(grid)}</a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="${code}" sourceLinked="0"/>` : `<c:numFmt formatCode="General" sourceLinked="0"/>`)
      + `<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="${isVal ? 'nextTo' : 'low'}"/>${isVal ? '<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>' : axLine}${txPr(1200, isVal ? muted : text)}<c:crossAx val="${other}"/><c:crosses val="${horiz && isVal ? 'max' : 'autoZero'}"/>`;
    plot += scatter
      ? `<c:valAx>${axis(A, B, 'b', false)}<c:crossBetween val="midCat"/></c:valAx><c:valAx>${axis(B, A, 'l', true)}<c:crossBetween val="midCat"/></c:valAx>`
      : `<c:catAx>${axis(A, B, horiz ? 'l' : 'b', false)}<c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx><c:valAx>${axis(B, A, horiz ? 'b' : 'l', true)}<c:crossBetween val="between"/></c:valAx>`;
  }
  const title = o.title ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr>${props(1600, text, theme.headingFont, 1)}</a:pPr><a:r><a:rPr lang="en-US" sz="1600" b="1">${solid(text)}<a:latin typeface="${esc(theme.headingFont)}"/></a:rPr><a:t>${esc(o.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` : '';
  const legend = o.legend !== false && (pie || list.length > 1) ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${txPr(1200, text)}</c:legend>` : '';
  return `${HEAD}<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:date1904 val="0"/><c:roundedCorners val="0"/>`
    + `<c:chart>${title}<c:autoTitleDeleted val="${o.title ? 0 : 1}"/><c:plotArea><c:layout/>${plot}<c:spPr><a:noFill/></c:spPr></c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>`
    + `<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr><c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`;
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
