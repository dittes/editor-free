// templates.js
// Starter diagrams. Texts go through t(), so a template arrives in the interface language.

import { uid, emptyData } from './doc.js';
import { SHAPES } from './shapes.js';
import { normalize } from './tree.js';
import { layered } from './arrange.js';
import { outlineToData, mermaidToData } from './formats.js';
import { t, LANG } from './i18n.js';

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

/** A line that is not attached to anything. */
const rule = (b, x1, y1, x2, y2, extra = {}) => b.data.edges.push({ id: uid('e'), a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, route: 'straight', end: 'none', sw: 0.6, ...extra });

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
  { id: 'gantt', name: 'Gantt chart', desc: 'Tasks, dates and milestones of a project', build() {
    const b = builder(), { n, e } = b, X = 210, W = 74, H = 36, weeks = 10;
    const from = new Date(); from.setDate(from.getDate() + ((8 - from.getDay()) % 7 || 7));
    const day = i => { const d = new Date(from); d.setDate(d.getDate() + i * 7); return new Intl.DateTimeFormat(LANG, { day: 'numeric', month: 'short' }).format(d); };
    n('text', t('Project plan'), 0, -8, { w: 190, h: 34, size: 19, bold: true, align: 'left' });
    for (let i = 0; i < weeks; i++) n('rect', day(i), X + i * W, 0, { w: W, h: 30, c: 7, size: 12 });
    // [task, colour, start and length in weeks, starts after]; no length: a milestone
    const rows = [['Planning'], ['Goals and budget', 1, 0, 1], ['Requirements', 1, 1, 1.5, 1], ['Plan approved', 1, 2.5, 0, 2], ['Realisation'], ['Design', 0, 3, 1.5, 3], ['Development', 0, 4, 3], ['Content', 0, 4.5, 2, 5], ['Launch'], ['Tests', 2, 7, 1.5, 6], ['Training', 2, 7, 2], ['Go-live', 2, 9, 0, 10]];
    const bars = rows.map(([name, c, s, len], i) => {
      const y = 42 + i * H, head = c === undefined;
      n('text', t(name), head ? 0 : 12, y, { w: X - 22, h: H - 4, align: 'left', bold: head, size: head ? 14 : 13 });
      if (head) return null;
      return len ? n('round', '', X + s * W, y + 5, { w: len * W, h: H - 14, c, look: 'solid' }) : n('diamond', '', X + s * W - 12, y + 4, { w: 24, h: 24, c: 6, look: 'solid' });
    });
    for (let i = 0; i <= weeks; i++) rule(b, X + i * W, 30, X + i * W, 42 + rows.length * H, { dash: 'dot' });
    for (let i = 0; i <= rows.length; i++) rule(b, 0, 40 + i * H, X + weeks * W, 40 + i * H, { sw: rows[i] && rows[i].length === 1 ? 1.2 : 0.4 });
    rows.forEach(([, , , , after], i) => { if (after !== undefined) e(bars[after], bars[i], '', { a: { id: bars[after].id, p: 's' }, b: { id: bars[i].id, p: 'w' }, sw: 1.2 }); });
    return b.data;
  } },
  { id: 'uml', name: 'UML class diagram', desc: 'Classes with attributes, operations and relations', build() {
    const b = builder(), { n, e } = b;
    const k = (text, x, y, c) => n('table', text, x, y, { w: 230, c, size: 13 });
    const cu = k('Customer\n+ name: String\n+ email: String\n+ orders(): Order[]', 0, 24, 1), o = k('Order\n- number: Integer\n- date: Date\n- status: Status\n+ total(): Decimal\n+ cancel(): void', 350, 0, 0), i = k('OrderItem\n- quantity: Integer\n- price: Decimal\n+ subtotal(): Decimal', 350, 290, 0), p = k('Product\n+ name: String\n+ price: Decimal\n+ inStock(): Boolean', 0, 290, 4);
    const pay = k('«interface» Payment\n+ amount: Decimal\n+ pay(): Boolean', 775, 36, 2), card = k('CardPayment\n- cardNumber: String\n+ pay(): Boolean', 640, 290, 2), sepa = k('BankTransfer\n- iban: String\n+ pay(): Boolean', 910, 290, 2);
    e(cu, o, '1   *', { end: 'open', route: 'straight', a: { id: cu.id, p: 'e' }, b: { id: o.id, p: 'w' } });
    e(o, i, '1..*', { start: 'diamond', end: 'none' }); e(i, p, '1', { end: 'open' }); e(o, pay, '1', { end: 'open', a: { id: o.id, p: 'e' }, b: { id: pay.id, p: 'w' } });
    for (const q of [card, sepa]) e(q, pay, '', { end: 'triangle', dash: 'dash', a: { id: q.id, p: 'n' }, b: { id: pay.id, p: 's' } });
    return b.data;
  } },
  { id: 'sequence', name: 'Sequence diagram', desc: 'Who sends what to whom, from top to bottom', build: () => mermaidToData(['sequenceDiagram',
    `participant C as ${t('Customer')}`, `participant S as ${t('Online shop')}`, `participant P as ${t('Payment service')}`, `participant W as ${t('Warehouse')}`,
    `C->>S: ${t('Place order')}`, `S->>P: ${t('Request payment')}`, `P-->>S: ${t('Payment confirmed')}`,
    `alt ${t('In stock')}`, `S->>W: ${t('Pack the order')}`, `W-->>S: ${t('Tracking number')}`, `S-->>C: ${t('Order is on its way')}`,
    `else ${t('Sold out')}`, `S->>P: ${t('Refund')}`, `S-->>C: ${t('Money is returned')}`, 'end', `Note over C,S: ${t('The customer gets an email at every step')}`].join('\n')) },
  { id: 'state', name: 'State diagram', desc: 'The states of an order and what changes them', build: () => mermaidToData(['stateDiagram-v2',
    `state "${t('New')}" as a`, `state "${t('Paid')}" as b`, `state "${t('Shipped')}" as c`, `state "${t('Delivered')}" as d`, `state "${t('Cancelled')}" as x`,
    '[*] --> a', `a --> b: ${t('Payment received')}`, `b --> c: ${t('Parcel handed over')}`, `c --> d: ${t('Parcel accepted')}`, `a --> x: ${t('No payment in 14 days')}`, 'd --> [*]', 'x --> [*]'].join('\n')) },
  { id: 'floorplan', name: 'Floor plan', desc: 'Walls, doors, windows and furniture from above', build() {
    const b = builder(), { n } = b;
    const put = (shape, x, y, w, h, c = 7, turn = 0, extra = {}) => n(shape, '', x, y, { w, h, c, look: 'outline', ...(turn ? { turn } : {}), ...extra });
    const wall = (x, y, w, h) => put('wall', x, y, w, h, 7, 0, { look: 'solid' });
    const m = v => `${new Intl.NumberFormat(LANG).format(v)} m`;
    // Walls: 60 px are one metre
    wall(0, 0, 620, 10); wall(610, 10, 10, 430); wall(130, 430, 480, 10); wall(0, 430, 60, 10); wall(0, 10, 10, 420);
    wall(369, 10, 8, 160); wall(369, 230, 8, 70); wall(369, 355, 8, 75); wall(377, 249, 233, 8);
    put('window', 110, -1, 170, 12, 1); put('window', 450, -1, 110, 12, 1); put('window', 609, 310, 12, 70, 1);
    put('door', 60, 370, 70, 70, 0, 3); put('door', 372, 170, 60, 60, 0, 3); put('door', 372, 300, 55, 55, 0, 0);
    // Living room and kitchen
    put('sofa', 12, 60, 68, 160, 2, 3); put('round', 100, 108, 46, 66, 2); put('plant', 14, 14, 38, 38, 0); put('rect', 338, 60, 30, 130, 2);
    put('ellipse', 205, 232, 90, 90, 2); put('chair', 231, 192, 38, 36, 2, 0); put('chair', 299, 258, 36, 38, 2, 1); put('chair', 231, 326, 38, 36, 2, 2); put('chair', 165, 258, 36, 38, 2, 3);
    put('sink', 176, 380, 74, 50, 1, 2); put('stove', 250, 380, 60, 50, 1); put('rect', 310, 380, 58, 50, 1);
    // Bedroom and bathroom
    put('bed', 440, 12, 130, 150, 4); put('wardrobe', 454, 198, 154, 50, 4); put('plant', 572, 14, 34, 34, 0);
    put('bath', 540, 262, 66, 158, 1, 1); put('toilet', 450, 368, 40, 60, 1, 2); put('basin', 450, 258, 56, 40, 1);
    const label = (name, area, x, y) => n('text', `${t(name)}\n${new Intl.NumberFormat(LANG).format(area)} m²`, x, y, { w: 130, h: 40, bold: true, size: 13 });
    label('Living room', 42, 190, 74); label('Bedroom', 15.6, 440, 158); label('Bathroom', 11.3, 424, 312);
    const size = (x1, y1, x2, y2, v) => rule(b, x1, y1, x2, y2, { start: 'open', end: 'open', sw: 1, text: m(v) });
    size(0, -34, 620, -34, 10.3); size(-34, 0, -34, 440, 7.3);
    return b.data;
  } },
  { id: 'journey', name: 'Customer journey', desc: 'What customers do and feel, step by step', icons: ['smiley', 'smiley-sad'], build(ic) {
    const b = builder(), { n, e } = b, X = 124, W = 178;
    const phases = [['Discover', 0], ['Compare', 1], ['Buy', 2], ['Use', 4], ['Recommend', 3]];
    const lanes = [['Steps', 88, ['Sees an ad', 'Reads reviews', 'Orders online', 'Sets up the product', 'Tells friends']], ['Contact points', 70, ['Social media', 'Website', 'Shop', 'Help pages', 'Review']], ['Feelings', 190, [1, 0, -1, 0.3, 1.1]], ['Ideas', 116, ['Show a short video', 'Add a comparison', 'Fewer steps to pay', 'Send a welcome mail', 'Offer a reward']]];
    phases.forEach(([s, c], i) => n('step', t(s), X + i * W - (i ? 4 : 0), 0, { w: W + 4, h: 52, c, look: 'solid', bold: true, size: 15 }));
    let y = 62;
    for (const [name, h, cells] of lanes) {
      n('lane', t(name), 0, y, { w: X + phases.length * W + 6, h, c: 7 });
      let last = null;
      cells.forEach((v, i) => {
        const cx = X + i * W + W / 2, c = phases[i][1];
        if (name === 'Feelings') {
          const f = n('icon', '', cx - 20, y + h / 2 - 20 - v * 52, { icon: ic[v < 0 ? 'smiley-sad' : 'smiley']?.d, w: 40, h: 40, c: v < 0 ? 6 : 0 });
          if (last) e(last, f, '', { route: 'curve', end: 'none', sw: 2.4, a: { id: last.id, p: 'e' }, b: { id: f.id, p: 'w' } });
          last = f;
        } else if (name === 'Ideas') n('note', t(v), cx - 72, y + 14, { w: 144, h: 88, c: 2, size: 13 });
        else n(name === 'Steps' ? 'round' : 'pill', t(v), cx - 76, y + (h - (name === 'Steps' ? 58 : 38)) / 2, { w: 152, h: name === 'Steps' ? 58 : 38, c, size: 13, ...(name === 'Steps' ? {} : { look: 'outline' }) });
      });
      y += h;
    }
    return b.data;
  } },
  { id: 'family', name: 'Family tree', desc: 'Three generations with couples and children', build() {
    const b = builder('forest'), { n, e } = b;
    const p = (name, years, x, y, c) => n('card', `${name}\n${years}`, x, y, { w: 164, h: 58, c });
    const pair = (a, c) => { const d = n('connector', '', (a.x + a.w + c.x) / 2 - 7, a.y + 22, { w: 14, h: 14, c: 3, look: 'solid' }); e(a, d, '', { end: 'none', route: 'straight', a: { id: a.id, p: 'e' }, b: { id: d.id, p: 'w' } }); e(d, c, '', { end: 'none', route: 'straight', a: { id: d.id, p: 'e' }, b: { id: c.id, p: 'w' } }); return d; };
    const kids = (d, list) => list.forEach(k => e(d, k, '', { end: 'none', a: { id: d.id, p: 's' }, b: { id: k.id, p: 'n' } }));
    const g1 = pair(p('Karl Berger', '1938 – 2012', 0, 0, 0), p('Rosa Berger', '* 1941', 204, 0, 0)), g2 = pair(p('Pavel Novak', '* 1940', 488, 0, 2), p('Marie Novak', '1943 – 2020', 692, 0, 2));
    const aunt = p('Helen Berger', '* 1965', 0, 150, 0), dad = p('Thomas Berger', '* 1968', 204, 150, 0), mum = p('Eva Berger', '* 1970', 488, 150, 2), uncle = p('Jan Novak', '* 1974', 692, 150, 2);
    kids(g1, [aunt, dad]); kids(g2, [mum, uncle]);
    kids(pair(dad, mum), [p('Anna', '* 1996', 142, 300, 1), p('Paul', '* 1999', 346, 300, 1), p('Lena', '* 2004', 550, 300, 1)]);
    return b.data;
  } },
];
