// templates.js
// Starter diagrams. Texts go through t(), so a template arrives in the interface language.

import { uid, emptyData } from './doc.js';
import { SHAPES } from './shapes.js';
import { normalize } from './tree.js';
import { layered } from './arrange.js';
import { outlineToData } from './formats.js';
import { t } from './i18n.js';

/** Small builder: n(shape, text, x, y, extra) adds a node, e(a, b, text, extra) a connector. */
function builder(theme = 'fresh') {
  const data = { ...emptyData(), theme };
  const n = (shape, text, x = 0, y = 0, extra = {}) => {
    const s = SHAPES[shape];
    const o = { id: uid(), shape, text, x, y, w: s.w, h: s.h, ...extra };
    data.nodes.push(o);
    return o;
  };
  const e = (a, b, text, extra = {}) => { data.edges.push({ id: uid('e'), a: { id: a.id }, b: { id: b.id }, route: 'ortho', end: 'arrow', ...(text ? { text } : {}), ...extra }); };
  return { data, n, e };
}
const flow = (b, dir) => { normalize(b.data); layered(b.data.nodes, b.data.edges, dir); return b.data; };

export const TEMPLATES = [
  { id: 'flowchart', name: 'Flowchart', desc: 'Steps, decisions and a loop back', build() {
    const b = builder(), { n, e } = b;
    const s = n('terminator', t('Order received'), 0, 0, { look: 'solid' }), c = n('decision', t('In stock?'), 0, 0, { c: 2 });
    const p = n('process', t('Pack the order'), 0, 0, { c: 1 }), r = n('process', t('Reorder item'), 0, 0, { c: 6 }), q = n('decision', t('Payment OK?'), 0, 0, { c: 2 });
    const d = n('process', t('Ship to customer'), 0, 0, { c: 1 }), m = n('process', t('Send reminder'), 0, 0, { c: 6 }), z = n('terminator', t('Done'), 0, 0, { look: 'solid' });
    e(s, c); e(c, p, t('Yes')); e(c, r, t('No')); e(p, q); e(q, d, t('Yes')); e(q, m, t('No')); e(d, z);
    flow(b, 'down');
    b.data.edges.push({ id: uid('e'), a: { id: m.id, p: 'e' }, b: { id: q.id, p: 'n' }, route: 'ortho', end: 'arrow', dash: 'dash' });
    return b.data;
  } },
  { id: 'mindmap', name: 'Mind map', desc: 'Ideas around one central topic', build: () => outlineToData([
    t('Product launch'),
    ...[['Research', 'Target group', 'Competitors', 'Survey'], ['Product', 'Features', 'Design', 'Tests'], ['Marketing', 'Website', 'Social media', 'Press'], ['Sales', 'Pricing', 'Partners', 'Support']]
      .flatMap(([h, ...k]) => [`  ${t(h)}`, ...k.map(x => `    ${t(x)}`)]),
  ].join('\n')) },
  { id: 'org', name: 'Org chart', desc: 'Teams and reporting lines', build: () => {
    const c = (lv, name, role) => `${'  '.repeat(lv)}${name}\\n${t(role)}`;
    const d = outlineToData([c(0, 'Anna Berger', 'Managing Director'), c(1, 'David Cole', 'Head of Sales'), c(2, 'Mia Novak', 'Key Account Manager'), c(2, 'Leo Martin', 'Sales Assistant'), c(1, 'Sofia Rossi', 'Head of Product'), c(2, 'Jan Kowalski', 'Developer'), c(2, 'Emma Dubois', 'Designer'), c(2, 'Tom Weber', 'Test Engineer'), c(1, 'Lucas Garcia', 'Head of Finance'), c(2, 'Eva Svobodova', 'Accountant')].join('\n'), { layout: 'down', look: 'org', line: 'elbow' });
    d.nodes[0].tree.hang = true;
    normalize(d);
    return d;
  } },
  { id: 'swimlanes', name: 'Swimlanes', desc: 'Who does what in a process', build() {
    const b = builder(), { n, e } = b;
    [['Customer', 1], ['Sales', 0], ['Warehouse', 2]].forEach(([s, c], i) => n('lane', t(s), 0, i * 140, { w: 800, h: 140, c }));
    const a = n('terminator', t('Place order'), 135, 46, { c: 1, look: 'solid' }), c = n('process', t('Check order'), 135, 178), d = n('decision', t('In stock?'), 330, 158, { c: 2 }), f = n('process', t('Send invoice'), 625, 178), g = n('process', t('Pack the order'), 340, 318, { c: 2 }), h = n('process', t('Ship'), 625, 318, { c: 2 }), z = n('terminator', t('Receive goods'), 625, 46, { c: 1, look: 'solid' });
    e(a, c); e(c, d); e(d, g, t('Yes')); e(d, z, t('No'), { a: { id: d.id, p: 'n' }, b: { id: z.id, p: 'w' }, dash: 'dash' }); e(g, h); e(h, f); e(f, z);
    return b.data;
  } },
  { id: 'decision', name: 'Decision tree', desc: 'Options and their outcomes', build() {
    const d = outlineToData([t('New laptop?'), `  ${t('Repair the old one')}`, `    ${t('Low cost, short life')}`, `    ${t('Slow, but works')}`, `  ${t('Buy used')}`, `    ${t('Good value')}`, `    ${t('No warranty')}`, `  ${t('Buy new')}`, `    ${t('Fast and reliable')}`, `    ${t('Highest price')}`].join('\n'), { layout: 'right', look: 'tree', line: 'elbow' });
    d.nodes[0].look = 'solid';
    normalize(d);
    return d;
  } },
  { id: 'swot', name: 'SWOT analysis', desc: 'Strengths, weaknesses, opportunities, threats', build() {
    const b = builder(), { n } = b;
    [['Strengths', 0], ['Weaknesses', 6], ['Opportunities', 1], ['Threats', 2]].forEach(([s, c], i) => {
      const x = (i % 2) * 300, y = (i >> 1) * 210;
      n('container', t(s), x, y, { w: 284, h: 194, c });
      n('text', `• ${t('First point')}\n• ${t('Second point')}\n• ${t('Third point')}`, x + 14, y + 48, { w: 250, h: 80, align: 'left', valign: 'top' });
    });
    return b.data;
  } },
  { id: 'network', name: 'Network diagram', desc: 'Devices, servers and the cloud', icons: ['laptop', 'device-mobile', 'wifi-high', 'shield-check', 'hard-drives', 'database'], build(ic) {
    const b = builder('ocean'), { n, e } = b;
    const i = (name, text, x, y, c) => n('icon', text, x, y, { icon: ic[name]?.d, ...(ic[name]?.rule ? { rule: ic[name].rule } : {}), c });
    const net = n('cloud', t('Internet'), 250, 0, { c: 1 }), fw = i('shield-check', t('Firewall'), 289, 150, 6), sw = i('wifi-high', t('Router'), 289, 300, 0);
    const l = i('laptop', t('Office'), 60, 450, 2), m = i('device-mobile', t('Guests'), 210, 450, 2), s = i('hard-drives', t('Web server'), 370, 450, 3), d = i('database', t('Database'), 520, 450, 3);
    const o = { end: 'none' };
    e(net, fw, '', o); e(fw, sw, '', o); for (const q of [l, m, s, d]) e(sw, q, '', { ...o, a: { id: sw.id, p: 's' }, b: { id: q.id, p: 'n' } });
    return b.data;
  } },
  { id: 'data', name: 'Data model', desc: 'Tables with their relations', build() {
    const b = builder(), { n, e } = b;
    const c = n('table', 'customers\nid  PK\nname\nemail\ncreated_at', 0, 40, { c: 1 }), o = n('table', 'orders\nid  PK\ncustomer_id  FK\ndate\nstatus', 290, 40), i = n('table', 'order_items\nid  PK\norder_id  FK\nproduct_id  FK\nquantity', 580, 40, { c: 2 }), p = n('table', 'products\nid  PK\nname\nprice', 580, 260, { c: 3 });
    e(c, o, '', { start: 'one', end: 'many' }); e(o, i, '', { start: 'one', end: 'many' }); e(p, i, '', { start: 'one', end: 'many' });
    return b.data;
  } },
  { id: 'cycle', name: 'Cycle', desc: 'Plan, do, check, act', build() {
    const b = builder(), { n, e } = b;
    const p = [['Plan', 0, 200, 0], ['Do', 1, 400, 150], ['Check', 2, 200, 300], ['Act', 3, 0, 150]].map(([s, c, x, y]) => n('ellipse', t(s), x, y, { c, w: 120, h: 92, look: 'solid', size: 17, bold: true }));
    const side = [['e', 'n'], ['s', 'e'], ['w', 's'], ['n', 'w']];
    p.forEach((q, i) => e(q, p[(i + 1) % 4], '', { route: 'curve', sw: 2.4, a: { id: q.id, p: side[i][0] }, b: { id: p[(i + 1) % 4].id, p: side[i][1] } }));
    n('text', t('Continuous improvement'), 190, 180, { w: 140, h: 40, bold: true });
    return b.data;
  } },
  { id: 'timeline', name: 'Timeline', desc: 'Milestones in a row', build() {
    const b = builder(), { n } = b;
    ['Idea', 'Concept', 'Design', 'Build', 'Launch'].forEach((s, i) => {
      n('step', `${i + 1}. ${t(s)}`, i * 158, 0, { w: 170, h: 60, c: i, look: 'solid', bold: true });
      n('text', t('Describe this step'), i * 158 + 12, 74, { w: 134, h: 44, valign: 'top' });
    });
    return b.data;
  } },
];
