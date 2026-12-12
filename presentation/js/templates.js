// templates.js
// Eight ready-made decks. Each builds {aspect, theme, slides} with real content,
// speaker notes, charts and tables, all editable.

import { newSlide, newText, newShape, newTable, newChart, paras } from './doc.js';
import { slideFromLayout } from './layouts.js';
import { themeById, cloneTheme } from './themes.js';

export const TEMPLATES = [
  { id: 'pitch', name: 'Startup Pitch Deck', desc: 'Problem, solution, market, traction and the ask in 10 slides', icon: 'rocket', theme: 'coral' },
  { id: 'proposal', name: 'Business Proposal', desc: 'Summary, scope, timeline, pricing and next steps', icon: 'briefcase', theme: 'ocean' },
  { id: 'kpi', name: 'Quarterly KPI Report', desc: 'KPI cards, revenue chart, regional table and goals', icon: 'chartLine', theme: 'forest' },
  { id: 'launch', name: 'Product Launch Keynote', desc: 'A dark keynote with big statements and feature cards', icon: 'sparkles', theme: 'midnight' },
  { id: 'portfolio', name: 'Portfolio & Case Study', desc: 'About you, a case study, process and results', icon: 'image', theme: 'editorial' },
  { id: 'workshop', name: 'Workshop & Lecture', desc: 'Agenda, objectives, exercises and a recap', icon: 'school', theme: 'paper' },
  { id: 'roadmap', name: 'Project Roadmap & Timeline', desc: 'Milestones on a timeline, phases, risks and owners', icon: 'roadmap', theme: 'lavender' },
  { id: 'event', name: 'Event & Marketing', desc: 'Why attend, speakers, schedule and a call to action', icon: 'megaphone', theme: 'graphite' },
];

// ─── Building blocks ──────────────────────────────────────────────────────────

const L = (layout, text, extra = [], notes = '', o = {}) => newSlide({ layout, objects: [...slideFromLayout(layout, text), ...extra], notes, ...o });
const txt = (s, o = {}) => newText({ paras: paras(s, { align: o.align || 'left', bullets: o.bullets }), ...o });

/** A card: rounded box with a heading and a line of text. */
function card(x, y, w, h, title, body, { fill = 'surface', accent = 'accent', size = 18, head = 22 } = {}) {
  return [
    newShape('roundRect', { x, y, w, h, fill, radius: 0.12 }),
    newShape('rect', { x: x + 0.025, y: y + 0.05, w: 0.035, h: 0.008, fill: accent }),
    txt(title, { x: x + 0.02, y: y + 0.07, w: w - 0.04, h: 0.09, font: 'heading', size: head }),
    txt(body, { x: x + 0.02, y: y + 0.17, w: w - 0.04, h: h - 0.2, size, color: 'muted' }),
  ];
}

/** A big number with a caption. */
function stat(x, y, w, value, caption, { color = 'accent', size = 54 } = {}) {
  return [
    txt(value, { x, y, w, h: 0.16, font: 'heading', size, color, align: 'left' }),
    txt(caption, { x, y: y + 0.16, w, h: 0.1, size: 16, color: 'muted' }),
  ];
}

function title(s, o = {}) { return txt(s, { x: 0.06, y: 0.07, w: 0.88, h: 0.14, font: 'heading', size: 34, valign: 'middle', role: 'title', ...o }); }

function timeline(items, y = 0.5, { x0 = 0.08, x1 = 0.92 } = {}) {
  const out = [newShape('line', { x: x0, y, w: x1 - x0, h: 0, stroke: 'muted', strokeW: 3 })];
  const step = (x1 - x0) / (items.length - 1 || 1);
  items.forEach(([when, what], i) => {
    const x = x0 + step * i;
    out.push(newShape('ellipse', { x: x - 0.013, y: y - 0.023, w: 0.026, h: 0.046, fill: i === 0 ? 'accent' : 'bg', stroke: 'accent', strokeW: 4 }));
    out.push(txt(when, { x: x - 0.09, y: y - 0.16, w: 0.18, h: 0.08, font: 'heading', size: 18, color: 'accent', align: 'center', valign: 'bottom' }));
    out.push(txt(what, { x: x - 0.1, y: y + 0.05, w: 0.2, h: 0.18, size: 15, color: 'muted', align: 'center' }));
  });
  return out;
}

function chevrons(items, y = 0.42, h = 0.2) {
  const gap = 0.01, w = (0.88 - gap * (items.length - 1)) / items.length;
  return items.flatMap(([head, body], i) => {
    const x = 0.06 + i * (w + gap);
    return [
      newShape('chevron', { x, y, w, h, fill: i % 2 ? 'accent2' : 'accent', paras: paras(head, { align: 'center', b: true }), size: 18, color: null }),
      txt(body, { x, y: y + h + 0.04, w, h: 0.2, size: 15, color: 'muted', align: 'center' }),
    ];
  });
}

const accentBar = () => newShape('rect', { x: 0, y: 0, w: 1, h: 0.012, fill: 'accent' });

// ─── The templates ────────────────────────────────────────────────────────────

const BUILD = {
  pitch: () => [
    L('title', { title: 'Brightloop', subtitle: 'Energy dashboards for small businesses · Seed round 2027' }, [newShape('rect', { x: 0.44, y: 0.25, w: 0.12, h: 0.012, fill: 'accent' })], 'Open with the one-line pitch. Keep it under 15 seconds.'),
    L('titleContent', { title: 'The problem', body: '- Small businesses overpay 20–30% on energy\n- Bills arrive monthly, long after the waste happened\n- Existing tools are built for factories, not cafés and shops' }, [], 'Tell the story of a real customer: the bakery that paid for ovens running all weekend.'),
    L('twoColumn', { title: 'Our solution', body: '- Clip-on sensors installed in 10 minutes\n- Live dashboard on any phone\n- Alerts when something is left running', body2: '- Weekly savings report\n- Tariff comparison built in\n- Works with any utility' }, [], 'Show the dashboard screenshot next time; for now walk through the three steps.'),
    newSlide({ layout: 'blank', notes: 'TAM from the EU small business census; SAM is the five launch markets.', objects: [
      title('A large, underserved market'),
      ...stat(0.06, 0.32, 0.28, '€38B', 'Total addressable market'),
      ...stat(0.36, 0.32, 0.28, '€6.2B', 'Serviceable market, 5 countries', { color: 'accent2' }),
      ...stat(0.66, 0.32, 0.28, '24M', 'Small businesses in the EU', { color: 'text' }),
      txt('Energy is the third-largest fixed cost for shops, cafés and studios, and nobody is helping them manage it.', { x: 0.06, y: 0.68, w: 0.88, h: 0.14, size: 20, color: 'muted' }),
    ] }),
    L('imageText', { title: 'Product', body: 'A sensor kit, an app and a weekly report. Customers see savings within the first month, and the kit pays for itself in under a quarter.' }, [], 'Replace the left panel with a product photo.'),
    newSlide({ layout: 'blank', notes: 'Pricing is per location. Most customers have one or two.', objects: [
      title('Business model'),
      newTable(4, 3, { x: 0.06, y: 0.28, w: 0.88, h: 0.42, size: 18, rows: [['Plan', 'Price', 'Includes'], ['Starter', '€19 / month', '3 sensors, app, alerts'], ['Business', '€49 / month', '10 sensors, reports, tariff check'], ['Multi-site', '€39 / site', 'Everything plus central view']] }),
      txt('Hardware sold at cost; 82% gross margin on subscriptions.', { x: 0.06, y: 0.76, w: 0.88, h: 0.08, size: 18, color: 'muted' }),
    ] }),
    newSlide({ layout: 'blank', notes: 'Growth is organic so far: 70% of sign-ups come from referrals.', objects: [
      title('Traction'),
      newChart({ chart: 'line', x: 0.06, y: 0.25, w: 0.58, h: 0.66, title: 'Paying locations', legend: false, data: { categories: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug'], series: [{ name: 'Locations', values: [40, 65, 110, 160, 240, 330, 450, 610] }], fmt: '' } }),
      ...stat(0.68, 0.3, 0.27, '610', 'Paying locations'),
      ...stat(0.68, 0.58, 0.27, '1.8%', 'Monthly churn', { color: 'accent2' }),
    ] }),
    newSlide({ layout: 'blank', notes: 'Be honest about competitors; investors know them.', objects: [
      title('Competition'),
      newTable(4, 4, { x: 0.06, y: 0.27, w: 0.88, h: 0.46, size: 18, rows: [['', 'Brightloop', 'Utility apps', 'Industrial EMS'], ['Setup time', '10 minutes', 'None', 'Weeks'], ['Live data', 'Yes', 'No', 'Yes'], ['Price', 'From €19', 'Free', '€500+']] }),
    ] }),
    newSlide({ layout: 'blank', notes: 'Mention the advisors if asked.', objects: [
      title('Team'),
      ...[['Maya Lind', 'CEO · ex-Tibber'], ['Jonas Weber', 'CTO · IoT, 12 years'], ['Ana Ruiz', 'Growth · built SMB sales at Holded']].flatMap(([n, r], i) => [
        newShape('ellipse', { x: 0.12 + i * 0.29, y: 0.28, w: 0.13, h: 0.23, fill: i === 1 ? 'accent2' : 'accent', paras: paras(n.split(' ').map(w => w[0]).join(''), { align: 'center', b: true }), size: 32 }),
        txt(n, { x: 0.06 + i * 0.29, y: 0.56, w: 0.25, h: 0.07, font: 'heading', size: 22, align: 'center' }),
        txt(r, { x: 0.06 + i * 0.29, y: 0.63, w: 0.25, h: 0.08, size: 16, color: 'muted', align: 'center' }),
      ]),
    ] }),
    L('statement', { statement: 'Raising €1.5M to reach 5,000 locations', caption: '18 months of runway · hello@brightloop.example' }, [], 'End on the ask. Pause, then open for questions.'),
  ],

  proposal: () => [
    L('title', { title: 'Website Relaunch Proposal', subtitle: 'Prepared for Nordwind AG · March 2027' }, [accentBar()], 'Thank them for the briefing call.'),
    L('titleContent', { title: 'Executive summary', body: '- A faster, accessible website that converts visitors into leads\n- Delivered in 12 weeks by a team of four\n- Fixed price with three clear milestones' }, [], 'Keep this slide short; details follow.'),
    L('twoColumn', { title: 'Scope', body: 'Included\n- Design system and 20 page templates\n- CMS migration of 300 pages\n- Accessibility to WCAG 2.2 AA', body2: 'Not included\n- Copywriting for new pages\n- Paid advertising\n- Hosting costs' }),
    newSlide({ layout: 'blank', notes: 'Each phase ends with a review meeting.', objects: [title('Timeline'), ...chevrons([['Discover', 'Weeks 1–2: interviews, analytics, sitemap'], ['Design', 'Weeks 3–6: design system, key pages'], ['Build', 'Weeks 7–11: templates, migration'], ['Launch', 'Week 12: QA, go-live, training']])] }),
    newSlide({ layout: 'blank', objects: [
      title('Investment'),
      newTable(5, 3, { x: 0.06, y: 0.26, w: 0.88, h: 0.5, size: 18, rows: [['Phase', 'Effort', 'Price'], ['Discover', '8 days', '€9,600'], ['Design', '20 days', '€24,000'], ['Build & migrate', '30 days', '€33,000'], ['Total', '58 days', '€66,600']] }),
      txt('Payment in three instalments at each milestone. Prices excl. VAT.', { x: 0.06, y: 0.8, w: 0.88, h: 0.07, size: 16, color: 'muted' }),
    ] }),
    L('titleContent', { title: 'Next steps', body: '1. Confirm scope and start date\n2. Sign the agreement\n3. Kick-off workshop in week 1' }, [], 'Propose a date for the kick-off before leaving the room.'),
  ],

  kpi: () => [
    L('title', { title: 'Q3 2027 Business Review', subtitle: 'Key results, trends and goals for Q4' }, [accentBar()]),
    newSlide({ layout: 'blank', notes: 'All numbers compared with Q2.', objects: [
      title('Key metrics'),
      ...[['€4.8M', 'Revenue · +12%'], ['38%', 'Gross margin · +2 pts'], ['1,240', 'New customers · +18%'], ['92', 'NPS · +4']].flatMap(([v, c], i) => [
        newShape('roundRect', { x: 0.06 + i * 0.225, y: 0.3, w: 0.205, h: 0.4, fill: 'surface', radius: 0.1 }),
        txt(v, { x: 0.075 + i * 0.225, y: 0.36, w: 0.18, h: 0.14, font: 'heading', size: 40, color: i % 2 ? 'accent2' : 'accent' }),
        txt(c, { x: 0.075 + i * 0.225, y: 0.52, w: 0.18, h: 0.12, size: 16, color: 'muted' }),
      ]),
    ] }),
    newSlide({ layout: 'blank', notes: 'September was the strongest month on record.', objects: [
      title('Revenue by month'),
      newChart({ chart: 'column', x: 0.06, y: 0.24, w: 0.88, h: 0.68, data: { categories: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep'], series: [{ name: '2027', values: [1.2, 1.3, 1.4, 1.4, 1.5, 1.6, 1.5, 1.6, 1.7] }, { name: '2026', values: [1.0, 1.1, 1.1, 1.2, 1.2, 1.3, 1.2, 1.3, 1.4] }], fmt: '€' }, title: 'Revenue (€M)' }),
    ] }),
    newSlide({ layout: 'blank', objects: [
      title('Results by region'),
      newTable(5, 4, { x: 0.06, y: 0.26, w: 0.56, h: 0.5, size: 17, rows: [['Region', 'Revenue', 'Growth', 'Share'], ['DACH', '€2.1M', '+9%', '44%'], ['Nordics', '€1.2M', '+21%', '25%'], ['Benelux', '€0.9M', '+7%', '19%'], ['CEE', '€0.6M', '+15%', '12%']] }),
      newChart({ chart: 'donut', x: 0.66, y: 0.24, w: 0.3, h: 0.56, legend: true, data: { categories: ['DACH', 'Nordics', 'Benelux', 'CEE'], series: [{ name: 'Share', values: [44, 25, 19, 12] }], fmt: '%' } }),
    ] }),
    L('comparison', { title: 'Highlights and lowlights', head1: 'Went well', body: '- Nordics grew 21%\n- Churn fell to 1.6%\n- Self-serve onboarding launched', head2: 'Needs work', body2: '- Enterprise deals slipped\n- Support backlog in August\n- Hiring behind plan' }),
    L('titleContent', { title: 'Goals for Q4', body: '- Revenue €5.3M\n- Close three enterprise deals\n- Cut first response time to 4 hours\n- Hire 6 engineers' }, [], 'Ask each owner to confirm their goal.'),
  ],

  launch: () => [
    L('title', { title: 'Introducing Aurora', subtitle: 'The calmest way to run your day' }, [], 'Lights down. Let the title breathe for a moment.', { background: { type: 'gradient', from: '#0b1020', to: '#1e1b4b', angle: 135 } }),
    L('statement', { statement: 'Your calendar should work for you, not the other way around.', caption: 'Why we built Aurora' }),
    newSlide({ layout: 'blank', notes: 'One sentence per feature; demo comes next.', objects: [
      title('What is new'),
      ...card(0.06, 0.3, 0.28, 0.5, 'Focus blocks', 'Aurora protects deep work and moves meetings around it.'),
      ...card(0.36, 0.3, 0.28, 0.5, 'Smart agenda', 'One view of tasks, meetings and travel time.', { accent: 'accent2' }),
      ...card(0.66, 0.3, 0.28, 0.5, 'Daily brief', 'A 30-second summary every morning.'),
    ] }),
    newSlide({ layout: 'blank', objects: [
      title('Where time goes today'),
      newChart({ chart: 'pie', x: 0.06, y: 0.24, w: 0.5, h: 0.68, data: { categories: ['Meetings', 'Email', 'Deep work', 'Admin'], series: [{ name: 'Hours', values: [14, 9, 11, 6] }], fmt: '' } }),
      txt('Knowledge workers spend only 28% of their week on focused work. Aurora doubles it.', { x: 0.6, y: 0.36, w: 0.34, h: 0.3, size: 24 }),
    ] }),
    newSlide({ layout: 'blank', objects: [
      title('Pricing'),
      ...stat(0.06, 0.32, 0.28, 'Free', 'For personal use'),
      ...stat(0.36, 0.32, 0.28, '€8', 'Pro, per month', { color: 'accent2' }),
      ...stat(0.66, 0.32, 0.28, '€12', 'Teams, per seat', { color: 'text' }),
    ] }),
    L('statement', { statement: 'Available today.', caption: 'aurora.example · iOS, Android, web' }, [], 'Thank the team; invite to the demo area.', { background: { type: 'gradient', from: '#1e1b4b', to: '#0b1020', angle: 135 } }),
  ],

  portfolio: () => [
    L('title', { title: 'Lena Novak', subtitle: 'Product designer · Selected work 2024–2027' }),
    L('twoColumn', { title: 'About me', body: 'I design calm, useful software for complex work: logistics, health and finance.', body2: '- 9 years in product design\n- Led design at two scale-ups\n- Speaker at UX Prague and Config' }),
    L('imageText', { title: 'Case study: Freightly', body: 'Redesigned the dispatcher app used by 3,000 trucking companies. Fewer clicks, fewer errors, happier dispatchers.' }, [], 'Swap in the before/after screenshot.'),
    newSlide({ layout: 'blank', objects: [title('Process'), ...chevrons([['Listen', '20 interviews and 2 days of shadowing'], ['Frame', 'Journey maps and the top 5 pain points'], ['Prototype', 'Weekly tests with real dispatchers'], ['Ship', 'Staged rollout with metrics'],])] }),
    newSlide({ layout: 'blank', objects: [
      title('Results'),
      ...stat(0.06, 0.32, 0.28, '−42%', 'Time to dispatch a load'),
      ...stat(0.36, 0.32, 0.28, '−61%', 'Booking errors', { color: 'accent2' }),
      ...stat(0.66, 0.32, 0.28, '+27', 'NPS points in 6 months', { color: 'text' }),
    ] }),
    L('statement', { statement: 'Let’s work together.', caption: 'lena@novak.example · novak.example/work' }),
  ],

  workshop: () => [
    L('title', { title: 'Data Storytelling', subtitle: 'A hands-on workshop · 3 hours' }, [accentBar()]),
    L('titleContent', { title: 'Agenda', body: '1. Why stories beat dashboards\n2. Choosing the right chart\n3. Exercise: one slide, one message\n4. Feedback round\n5. Recap and resources' }, [], 'Point out the breaks: 10 minutes after part 2.'),
    L('titleContent', { title: 'By the end you will be able to', body: '- State the one message of a chart\n- Pick a chart type that fits the data\n- Remove clutter that hides the message\n- Present numbers with confidence' }),
    L('section', { title: 'Part 2: Choosing the right chart', subtitle: 'Comparison, trend, share or relationship?' }),
    newSlide({ layout: 'blank', notes: 'Give 15 minutes. Walk around and help.', objects: [
      title('Exercise'),
      ...card(0.06, 0.28, 0.42, 0.55, '1 · Pick a dataset', 'Use your own data or one of the three sample files on the shared drive.'),
      ...card(0.52, 0.28, 0.42, 0.55, '2 · Make one slide', 'One chart, one headline that states the message. 15 minutes.', { accent: 'accent2' }),
    ] }),
    L('twoColumn', { title: 'Recap', body: '- One message per slide\n- The headline is the message\n- Highlight, don’t decorate', body2: 'Questions?\nslides and files: workshop.example' }),
  ],

  roadmap: () => [
    L('title', { title: 'Platform Roadmap 2027', subtitle: 'Milestones, phases and owners' }, [accentBar()]),
    newSlide({ layout: 'blank', notes: 'Dates are targets; risks on the next slide.', objects: [title('Milestones'), ...timeline([['Jan', 'Kick-off and team setup'], ['Mar', 'New data model live'], ['Jun', 'Public API beta'], ['Sep', 'Mobile app 2.0'], ['Dec', 'General availability']])] }),
    newSlide({ layout: 'blank', objects: [
      title('Phases and owners'),
      newTable(5, 4, { x: 0.06, y: 0.26, w: 0.88, h: 0.52, size: 17, rows: [['Phase', 'Owner', 'Dates', 'Status'], ['Foundation', 'Platform team', 'Jan – Mar', 'On track'], ['API', 'Integrations', 'Apr – Jun', 'On track'], ['Mobile', 'Apps team', 'Jul – Sep', 'At risk'], ['Launch', 'Product & marketing', 'Oct – Dec', 'Planned']] }),
    ] }),
    L('comparison', { title: 'Risks and mitigations', head1: 'Risks', body: '- Two open senior roles\n- Vendor contract renewal in May\n- Data migration complexity', head2: 'Mitigations', body2: '- Contractors for Q1\n- Start renewal talks in February\n- Dry runs on a copy every sprint' }),
    L('titleContent', { title: 'Next steps', body: '- Approve the roadmap this week\n- Publish it on the wiki\n- Monthly review in the all-hands' }),
  ],

  event: () => [
    L('title', { title: 'Build Summit 2027', subtitle: 'Prague · 14–15 October · 600 makers, 40 talks' }, [newShape('rect', { x: 0.4, y: 0.25, w: 0.2, h: 0.012, fill: 'accent' })]),
    newSlide({ layout: 'blank', objects: [
      title('Why attend'),
      ...card(0.06, 0.28, 0.28, 0.52, 'Learn', 'Talks from teams shipping at scale, no sales pitches.'),
      ...card(0.36, 0.28, 0.28, 0.52, 'Meet', 'Hallway track, workshops and a community dinner.', { accent: 'accent2' }),
      ...card(0.66, 0.28, 0.28, 0.52, 'Build', 'Hack day with mentors and prizes.'),
    ] }),
    newSlide({ layout: 'blank', objects: [
      title('Speakers'),
      ...[['Priya Shah', 'Staff engineer'], ['Tom Becker', 'Founder'], ['Ewa Nowak', 'Design lead'], ['Marc Dubois', 'CTO']].flatMap(([n, r], i) => [
        newShape('ellipse', { x: 0.09 + i * 0.22, y: 0.28, w: 0.12, h: 0.213, fill: i % 2 ? 'accent2' : 'accent', paras: paras(n.split(' ').map(w => w[0]).join(''), { align: 'center', b: true }), size: 28 }),
        txt(n, { x: 0.05 + i * 0.22, y: 0.54, w: 0.2, h: 0.07, font: 'heading', size: 20, align: 'center' }),
        txt(r, { x: 0.05 + i * 0.22, y: 0.61, w: 0.2, h: 0.07, size: 15, color: 'muted', align: 'center' }),
      ]),
    ] }),
    newSlide({ layout: 'blank', objects: [
      title('Schedule'),
      newTable(5, 3, { x: 0.06, y: 0.26, w: 0.88, h: 0.52, size: 17, rows: [['Time', 'Day 1', 'Day 2'], ['09:00', 'Opening keynote', 'Workshops'], ['11:00', 'Talks: platforms', 'Talks: product'], ['14:00', 'Talks: data', 'Hack day'], ['19:00', 'Community dinner', 'Awards']] }),
    ] }),
    L('imageText', { title: 'The venue', body: 'Forum Karlín, a restored factory hall 10 minutes from the centre. Step-free access, quiet room and childcare on request.' }),
    L('statement', { statement: 'Get your ticket', caption: 'Early bird until 31 July · buildsummit.example' }, [newShape('roundRect', { x: 0.38, y: 0.76, w: 0.24, h: 0.1, fill: 'accent', radius: 0.5, paras: paras('Register now', { align: 'center', b: true }), size: 20 })], 'Show the QR code on the screen if the venue has one.'),
  ],
};

export function buildTemplate(id) {
  const tpl = TEMPLATES.find(x => x.id === id) || TEMPLATES[0];
  const theme = cloneTheme(themeById(tpl.theme));
  return { aspect: '16:9', theme, slides: BUILD[tpl.id]() };
}
