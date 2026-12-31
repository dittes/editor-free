// site-templates.js
// Complete one-page websites for a restaurant, an event, a craft business, a club and a
// wedding, plus the blocks they brought along (Picture banner, Menu, Programme, Opening
// hours). Their texts are in the language of the interface; blocks.js puts the pages together.

import { t, LANG } from './i18n.js';
import { SCENES, tile } from './site-art.js';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Translated text, ready to go into HTML. */
const h = (s, p) => esc(t(s, p));
/** Sample prices in the currency of the language, at a level that is usual there. */
export const money = n => { const [cur, k, step] = { cs: ['CZK', 25, 5], pl: ['PLN', 4.3, 1] }[LANG] || ['EUR', 1, 0.5], v = Math.round(n * k / step) * step; return new Intl.NumberFormat(LANG, { style: 'currency', currency: cur, minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(v); };
/** Times like 9:30 am or 09:30, a date some months ahead, names of days. */
const time = s => { const [H, M] = s.split(':').map(Number); return new Intl.DateTimeFormat(LANG === 'en' ? navigator.language.startsWith('en') ? navigator.language : 'en-GB' : LANG, { hour: 'numeric', minute: '2-digit' }).format(new Date(2024, 0, 1, H, M)); };
const saturday = months => { const d = new Date(); d.setMonth(d.getMonth() + months, 1); while (d.getDay() !== 6) d.setDate(d.getDate() + 1); return d; };
const longDate = d => new Intl.DateTimeFormat(LANG, { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
const dayName = n => { const s = new Intl.DateTimeFormat(LANG, { weekday: 'long' }).format(new Date(2024, 0, 7 + n)); return s[0].toLocaleUpperCase(LANG) + s.slice(1); };
const days = (a, b) => `${dayName(a)} – ${dayName(b)}`;

const ICON = {
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  tools: '<path d="M14.5 6.500a4 4 0 0 0-5.300 5.300L3 18l3 3l6.200-6.200a4 4 0 0 0 5.300-5.300L15 12l-3-3z"/>',
  people: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.500c2.300.700 3.500 2.600 3.500 5.500"/>',
  home: '<path d="M4 11l8-7l8 7v9H4zM10 20v-6h4v6"/>',
  ruler: '<path d="M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l2 2M13 6l2 2"/>',
  star: '<path d="m12 3 2.700 5.700 6.300.800-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.800z"/>',
  sprout: '<path d="M12 21v-9M12 12C12 7 8 5 4 5c0 5 3 7 8 7zM12 14c0-4 3-6 8-6c0 4-3 6-8 6z"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
};
const icon = name => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

// ─── Parts ────────────────────────────────────────────────────────────────────

const nav = (links, [cta, href]) => `<header class="navbar">
<div class="container navbar-inner"><a class="brand" href="index.html">Brand</a><nav class="nav-links">${links.map(([s, to]) => `<a href="${to}">${h(s)}</a>`).join('')}</nav><a class="btn btn-sm" href="${href}">${h(cta)}</a></div>
</header>`;
const head = (eyebrow, title, lead) => `<div class="section-head"><span class="eyebrow">${h(eyebrow)}</span><h2>${h(title)}</h2>${lead ? `<p class="lead">${h(lead)}</p>` : ''}</div>`;
const section = (id, cls, body, alt) => `<section class="section${alt ? ' section-alt' : ''} ${cls}" id="${id}">
<div class="container">${body}</div>
</section>`;
/** Texts are HTML here (already escaped), because names and dates go into them. */
const banner = ({ eyebrow, title, lead, buttons, img, alt }) => `<section class="banner">
<img class="banner-img" src="assets/${img}" alt="${h(alt)}" width="1600" height="900">
<div class="container banner-inner"><div class="banner-copy"><span class="eyebrow">${eyebrow}</span><h1>${title}</h1><p class="lead">${lead}</p><div class="btn-row">${buttons.map(([s, to], i) => `<a class="btn${i ? ' btn-ghost' : ''}" href="${to}">${h(s)}</a>`).join('')}</div></div></div>
</section>`;
const features = (id, top, items, alt) => section(id, 'features', `${head(...top)}<div class="feature-grid">${items.map(([ic, s, p]) => `<article class="feature"><div class="feature-icon">${ICON[ic] ? icon(ic) : `<strong>${ic}</strong>`}</div><h3>${h(s)}</h3><p>${h(p)}</p></article>`).join('')}</div>`, alt);
const about = (id, eyebrow, title, lead, text, img, alt, link) => section(id, 'about', `<div class="about-inner"><img class="about-img" src="assets/${img}" alt="${h(alt)}" width="600" height="700"><div><span class="eyebrow">${h(eyebrow)}</span><h2>${h(title)}</h2><p class="lead">${h(lead)}</p><p>${h(text)}</p>${link ? `<a class="btn" href="${link[1]}">${h(link[0])}</a>` : ''}</div></div>`);
const dishes = (id, top, groups, note) => section(id, 'dishes', `${head(...top)}<div class="dish-grid">${groups.map(([s, items]) => `<div class="dish-group"><h3>${h(s)}</h3><ul class="dish-list">${items.map(([n, p, price]) => `<li class="dish"><div class="dish-top"><strong>${h(n)}</strong><span class="dish-price">${money(price)}</span></div><p>${h(p)}</p></li>`).join('')}</ul></div>`).join('')}</div>${note ? `<p class="muted dish-note">${h(note)}</p>` : ''}`, true);
const programme = (id, top, items, alt) => section(id, 'programme', `${head(...top)}<ol class="programme-list">${items.map(([at, s, p]) => `<li class="programme-item"><time>${esc(at)}</time><div><h3>${h(s)}</h3><p>${h(p)}</p></div></li>`).join('')}</ol>`, alt);
const hours = (id, top, [title, rows], cards) => section(id, 'visit', `${head(...top)}<div class="visit-grid"><div class="visit-card"><h3>${h(title)}</h3><dl class="visit-hours">${rows.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl></div>${cards.map(([s, ...lines]) => `<div class="visit-card"><h3>${h(s)}</h3>${lines.map(x => `<p>${x}</p>`).join('')}</div>`).join('')}</div>`);
const gallery = (id, top, items) => section(id, 'gallery', `${head(...top)}<div class="gallery-grid">${items.map(([img, s, p]) => `<figure class="gallery-item"><img src="assets/${img}" alt="${h(s)}" width="800" height="600"><figcaption><strong>${h(s)}</strong><span>${p instanceof Date ? longDate(p) : h(p)}</span></figcaption></figure>`).join('')}</div>`, true);
const quotes = (top, items, alt) => section('voices', 'testimonials', `${head(...top)}<div class="quote-grid">${items.map(([q, who, role]) => `<figure class="quote"><blockquote>${h(q)}</blockquote><figcaption><span class="avatar">${who.split(' ').map(x => x[0]).join('')}</span><span><strong>${who}</strong><br>${h(role)}</span></figcaption></figure>`).join('')}</div>`, alt);
const plans = (id, top, items, button) => section(id, 'pricing', `${head(...top)}<div class="plan-grid">${items.map(([s, price, per, list, badge]) => `<article class="plan${badge ? ' plan-featured' : ''}">${badge ? `<span class="plan-badge">${h(badge)}</span>` : ''}<h3>${h(s)}</h3><p class="price">${money(price)}${per ? `<span>/${h(per)}</span>` : ''}</p><ul class="plan-list">${list.map(x => `<li>${h(x)}</li>`).join('')}</ul><a class="btn${badge ? '' : ' btn-outline'}" href="${button[1]}">${h(button[0])}</a></article>`).join('')}</div>`, true);
const faq = (id, top, items) => `<section class="section faq" id="${id}">
<div class="container faq-inner">${head(...top)}${items.map(([q, a], i) => `<details class="faq-item"${i ? '' : ' open'}><summary>${h(q)}</summary><p>${h(a)}</p></details>`).join('')}</div>
</section>`;
/** fields: [label, name, type]; type "textarea" makes a large box. */
const form = (id, top, fields, button) => `<section class="section section-alt contact" id="${id}">
<div class="container contact-inner">${head(...top)}<form class="form" action="mailto:hello@example.com" method="post" enctype="text/plain">${fields.map(([s, name, type = 'text', more = ' required']) => `<label>${h(s)}${type === 'textarea' ? `<textarea name="${name}" rows="4"></textarea>` : `<input type="${type}" name="${name}"${more}>`}</label>`).join('')}<button class="btn" type="submit">${h(button)}</button></form></div>
</section>`;
const cta = (id, title, text, button) => `<section class="cta" id="${id}">
<div class="container cta-inner"><h2>${h(title)}</h2><p>${h(text)}</p><a class="btn btn-light" href="mailto:hello@example.com">${h(button)}</a></div>
</section>`;
const footer = (line, links) => `<footer class="footer">
<div class="container footer-inner"><div><a class="brand" href="index.html">Brand</a><p class="muted">${h(line)}</p></div><nav class="footer-links">${links.map(([s, to]) => `<a href="${to}">${h(s)}</a>`).join('')}</nav></div>
<div class="container footer-bottom"><small>© 2026 Brand. ${h('All rights reserved.')}</small></div>
</footer>`;
const LEGAL = [['Imprint', '#'], ['Privacy', '#']];
const address = ['12 Example Street', '12345 Town'].map(x => h(x)).join('<br>');
const MAIL = '<a href="mailto:hello@example.com">hello@example.com</a>', PHONE = '<a href="tel:+490123456789">0123 456789</a>';

// ─── Content that a block and a template share ────────────────────────────────

const restaurantMenu = () => dishes('menu', ['Menu', 'Fresh from our kitchen', 'We cook with what the market has today. This is a small selection.'], [
  ['Starters', [['Tomato soup', 'With basil and toasted bread', 6.5], ['Burrata', 'With peach, rocket and hazelnuts', 11], ['Beetroot carpaccio', 'With goat’s cheese and walnuts', 9.5]]],
  ['Main courses', [['Homemade tagliatelle', 'With cherry tomatoes and basil', 14.5], ['Grilled sea bream', 'With lemon potatoes and fennel', 22], ['Mushroom risotto', 'With Parmesan and thyme', 16.5]]],
  ['Desserts', [['Tiramisu', 'After our grandmother’s recipe', 7], ['Panna cotta', 'With seasonal berries', 6.5], ['Cheese plate', 'Three kinds with fig mustard', 9]]],
  ['Drinks', [['House wine', 'Red or white, 0.2 l', 6], ['Homemade lemonade', 'Lemon and mint, 0.4 l', 4.5], ['Espresso', 'From a small local roastery', 2.5]]],
], 'Ask us about allergens and vegan dishes. We are happy to help.');
const restaurantHours = () => hours('visit', ['Visit us', 'Opening hours and address'], ['Opening hours', [[dayName(1), t('Closed')], [days(2, 5), `${time('17:00')} – ${time('23:00')}`], [days(6, 0), `${time('12:00')} – ${time('23:00')}`]]], [
  ['Address', address, h('Two minutes from the station, parking behind the house.')], ['Contact', PHONE, MAIL]]);
const eventProgramme = () => programme('programme', ['Programme', 'One day, eight hours, many ideas'], [
  [time('09:00'), 'Doors open', 'Coffee, name badges and first conversations'], [time('10:00'), 'Opening talk', 'What moves us this year, and why it matters'], [time('11:15'), 'Workshops, part one', 'Four rooms, four topics, small groups'],
  [time('12:45'), 'Lunch', 'A warm buffet with vegetarian and vegan dishes'], [time('14:00'), 'Panel discussion', 'Three guests, one question, and plenty of time for yours'], [time('17:00'), 'Get-together', 'Music, drinks and good company until late']]);

// ─── New blocks ───────────────────────────────────────────────────────────────

const art = (filename, svg) => ({ filename, mime: 'image/svg+xml', svg });

export const MORE_BLOCKS = [
  {
    id: 'banner', name: 'Picture banner', icon: 'bHero', desc: 'Wide picture with text on top',
    get html() { return banner({ eyebrow: h('Welcome'), title: h('A headline on top of a picture'), lead: h('One or two sentences that say what visitors can expect here.'), buttons: [['Learn more', '#'], ['Contact', '#contact']], img: 'banner.svg', alt: 'Background picture' }); },
    assets: [art('banner.svg', SCENES.club())],
    css: `/* block: banner */
.banner {
  position: relative;
  display: grid;
  align-items: center;
  min-height: min(86vh, 720px);
  overflow: hidden;
  background: #1c1917;
  color: #fff;
}

.banner-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 72% 50%;
}

.banner::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, rgba(0, 0, 0, 0.72), rgba(0, 0, 0, 0.45) 45%, rgba(0, 0, 0, 0) 78%);
}

.banner-inner {
  position: relative;
  z-index: 1;
  padding-block: clamp(4rem, 10vw, 7rem);
}

.banner-copy {
  max-width: 34rem;
}

.banner .eyebrow {
  color: #fff;
}

.banner .lead {
  margin-bottom: 2rem;
  color: rgba(255, 255, 255, 0.92);
}

.btn-ghost {
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.7);
  color: #fff;
}

@media (max-width: 900px) {
  .banner::after {
    background: rgba(0, 0, 0, 0.58);
  }
}`,
  },
  {
    id: 'dishes', name: 'Menu', icon: 'bPricing', desc: 'Dishes or services with prices', get html() { return restaurantMenu(); },
    css: `/* block: dishes */
.dish-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2.5rem clamp(2rem, 6vw, 5rem);
}

.dish-group h3 {
  padding-bottom: 0.6rem;
  border-bottom: 2px solid var(--color-primary);
}

.dish-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.dish {
  padding-block: 0.8rem;
  border-bottom: 1px solid var(--color-border);
}

.dish-top {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
}

.dish-price {
  font-weight: 700;
  white-space: nowrap;
  color: var(--color-primary);
}

.dish p {
  margin: 0;
  color: var(--color-muted);
}

.dish-note {
  margin: 2.5rem 0 0;
  text-align: center;
}

@media (max-width: 900px) {
  .dish-grid {
    grid-template-columns: 1fr;
  }
}`,
  },
  {
    id: 'programme', name: 'Programme', icon: 'bFaq', desc: 'Times and what happens when', get html() { return eventProgramme(); },
    css: `/* block: programme */
.programme-list {
  max-width: 760px;
  margin: 0 auto;
  padding: 0;
  list-style: none;
}

.programme-item {
  display: grid;
  grid-template-columns: 7.5rem 1fr;
  gap: 1.5rem;
  padding-block: 1.25rem;
  border-bottom: 1px solid var(--color-border);
}

.programme-item time {
  font-family: var(--font-heading);
  font-size: 1.15rem;
  font-weight: 700;
  color: var(--color-primary);
}

.programme-item h3 {
  margin: 0 0 0.25rem;
}

.programme-item p {
  margin: 0;
  color: var(--color-muted);
}

@media (max-width: 600px) {
  .programme-item {
    grid-template-columns: 1fr;
    gap: 0.25rem;
  }
}`,
  },
  {
    id: 'visit', name: 'Opening hours', icon: 'bText', desc: 'Hours, address and contact side by side', get html() { return restaurantHours(); },
    css: `/* block: visit */
.visit-grid {
  display: grid;
  grid-template-columns: 1.4fr 1fr 1fr;
  gap: 1.5rem;
}

.visit-card {
  padding: 1.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg);
}

.visit-card p:last-child {
  margin-bottom: 0;
}

.visit-hours {
  margin: 0;
}

.visit-hours div {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding-block: 0.4rem;
}

.visit-hours dd {
  margin: 0;
  font-weight: 600;
  text-align: right;
}

@media (max-width: 900px) {
  .visit-grid {
    grid-template-columns: 1fr;
  }
}`,
  },
];

// ─── Templates ────────────────────────────────────────────────────────────────
// primary and heading are the template's own look; they apply until the user picks others.

const SERIF = 'Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, serif', OLD = '"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, Georgia, serif', GEO = '"Avenir Next", Avenir, Montserrat, Corbel, "URW Gothic", source-sans-pro, sans-serif';

export const SITE_TEMPLATES = [
  {
    id: 'restaurant', name: 'Restaurant', desc: 'Menu, opening hours, directions and table bookings', sample: 'Trattoria Olivia', primary: '#9a3412', heading: SERIF, bg: '#fffdf9',
    title: '{name} – Restaurant', description: 'Menu, opening hours and table bookings of {name}.', uses: ['navbar', 'banner', 'about', 'dishes', 'visit', 'contact', 'footer'],
    assets: () => [art('restaurant.svg', SCENES.restaurant()), art('kitchen.svg', tile('chef', 18, 600, 700))],
    html: ({ name }) => [
      nav([['Menu', '#menu'], ['About us', '#about'], ['Opening hours', '#visit']], ['Book a table', '#book']),
      banner({ eyebrow: h('Welcome to {name}', { name }), title: h('Good food needs no big words'), lead: h('Fresh pasta, a short menu and a table where you can stay as long as you like.'), buttons: [['Book a table', '#book'], ['See the menu', '#menu']], img: 'restaurant.svg', alt: 'A plate of pasta on a wooden table' }),
      about('about', 'About us', 'A family kitchen since 1998', 'What began with six tables is still a place where we know our guests by name.', 'We make the pasta ourselves every morning, buy vegetables from farmers nearby and change the menu with the seasons.', 'kitchen.svg', 'Our kitchen', ['Opening hours', '#visit']),
      restaurantMenu(), restaurantHours(),
      form('book', ['Bookings', 'Book a table', 'Tell us when you would like to come. We confirm by e-mail.'], [['Name', 'name'], ['E-mail', 'email', 'email'], ['Date', 'date', 'date'], ['Time', 'time', 'time'], ['Number of people', 'guests', 'number', ' min="1" max="20" value="2" required'], ['Wishes or allergies', 'message', 'textarea']], 'Send request'),
      footer('Fresh pasta, good wine and time for each other.', LEGAL),
    ],
  },
  {
    id: 'event', name: 'Event', desc: 'Conference or festival with programme, speakers and tickets', sample: 'Northlight', primary: '#6d28d9', heading: GEO,
    title: '{name} – Programme and tickets', description: 'Programme, speakers and tickets for {name}.', uses: ['navbar', 'banner', 'features', 'programme', 'testimonials', 'pricing', 'faq', 'cta', 'footer'],
    assets: () => [art('stage.svg', SCENES.event())],
    html: ({ name }) => [
      nav([['Programme', '#programme'], ['Speakers', '#voices'], ['Tickets', '#tickets'], ['FAQ', '#faq']], ['Get tickets', '#tickets']),
      banner({ eyebrow: `${esc(longDate(saturday(5)))} · ${h('City Hall')}`, title: esc(name), lead: h('A day for people who want to make things better: talks, workshops and time to meet.'), buttons: [['Get tickets', '#tickets'], ['See the programme', '#programme']], img: 'stage.svg', alt: 'A stage with lights and an audience' }),
      features('features', ['What to expect', 'Three good reasons to come'], [['mic', 'Inspiring talks', 'Twelve speakers share what worked for them, and what did not.'], ['tools', 'Hands-on workshops', 'Try things out in small groups and take the results home.'], ['people', 'New contacts', 'Long breaks and an evening together make it easy to talk.']]),
      eventProgramme().replace('class="section programme"', 'class="section section-alt programme"'),
      quotes(['Speakers', 'Who you will meet'], [['Good ideas rarely start at a desk. How curiosity changes teams.', 'Mara Lind', 'Researcher and author'], ['Small steps, big effect: ten years of building with little money.', 'Tomas Berg', 'Founder of a workshop collective'], ['Listening is a skill. A talk with exercises for everybody.', 'Ines Costa', 'Radio journalist']]),
      plans('tickets', ['Tickets', 'Choose your ticket'], [['Early bird', 49, '', ['All talks', 'Lunch and drinks', 'Limited number']], ['Standard', 79, '', ['All talks and workshops', 'Lunch and drinks', 'Evening get-together'], 'Most popular'], ['Students', 29, '', ['All talks and workshops', 'Lunch and drinks', 'Please bring your student card']]], ['Order', '#order']),
      faq('faq', ['FAQ', 'Frequently asked questions'], [['How do I get there?', 'City Hall is a five-minute walk from the main station. Please come by train or bike if you can.'], ['Can I return my ticket?', 'Yes, up to 14 days before the event. After that you can pass it on to someone else.'], ['Is the venue accessible?', 'Yes. All rooms can be reached without steps. Tell us if you need help.']]),
      cta('order', 'See you there?', 'Write to us to order your ticket. We reply with all the details.', 'Order a ticket'),
      footer('Talks, workshops and good company.', LEGAL),
    ],
  },
  {
    id: 'craft', name: 'Craft business', desc: 'Services, projects, how you work and a quote request', sample: 'Miller Carpentry', primary: '#a34a0b', heading: GEO,
    title: '{name} – Quality from the workshop', description: 'Services, finished projects and contact details of {name}.', uses: ['navbar', 'banner', 'features', 'gallery', 'programme', 'testimonials', 'contact', 'footer'],
    assets: () => [art('workshop.svg', SCENES.craft()), art('stairs.svg', tile('stairs', 25)), art('kitchen.svg', tile('kitchen', 195)), art('door.svg', tile('door', 150)), art('table.svg', tile('table', 345))],
    html: () => [
      nav([['Services', '#services'], ['Projects', '#work'], ['How we work', '#steps']], ['Request a quote', '#contact']),
      banner({ eyebrow: h('Master workshop in your area'), title: h('Made to measure, built to last'), lead: h('Kitchens, stairs and furniture from real wood. Planned with you and fitted by our own team.'), buttons: [['Request a quote', '#contact'], ['See our projects', '#work']], img: 'workshop.svg', alt: 'Tools above a workbench' }),
      features('services', ['Services', 'What we do for you'], [['home', 'Interior fittings', 'Built-in wardrobes, kitchens and shelves that use every corner.'], ['ruler', 'Stairs and doors', 'New ones made to measure, old ones carefully restored.'], ['tools', 'Repairs', 'Quick help when something sticks, squeaks or is broken.']]),
      gallery('work', ['Projects', 'Finished recently'], [['stairs.svg', 'Oak staircase', 'House in the old town'], ['kitchen.svg', 'Fitted kitchen', 'Flat with a sloping roof'], ['door.svg', 'Front door', 'Restored, from 1912'], ['table.svg', 'Dining table', 'Seats ten people']]),
      programme('steps', ['How we work', 'Four steps to your piece'], [['1', 'Visit', 'We come to you, measure and listen. This is free of charge.'], ['2', 'Quote', 'Within a week you receive a drawing and a fixed price.'], ['3', 'Workshop', 'We build your piece and keep you up to date.'], ['4', 'Fitting', 'We deliver, fit it and leave everything clean.']]),
      quotes(['Customers', 'What our customers say'], [['On time, friendly and precise to the millimetre.', 'Clara Voss', 'Fitted kitchen'], ['The old door looks like new and still has its character.', 'Peter Novak', 'Restored front door'], ['The price stayed exactly as agreed. We would do it again.', 'Lena Roth', 'Oak staircase']], true),
      form('contact', ['Contact', 'Request a quote', 'Tell us briefly what you have in mind. We call you back within two working days.'], [['Name', 'name'], ['Phone', 'phone', 'tel'], ['E-mail', 'email', 'email'], ['What would you like us to build?', 'message', 'textarea']], 'Send request').replace('section section-alt contact', 'section contact'),
      footer('Your workshop for furniture and interior fittings.', LEGAL),
    ],
  },
  {
    id: 'club', name: 'Club', desc: 'Groups, training times, news and membership', sample: 'Riverside Sports Club', primary: '#047857', heading: GEO,
    title: '{name} – Sport for everyone', description: 'Groups, training times, news and membership of {name}.', uses: ['navbar', 'banner', 'features', 'visit', 'gallery', 'pricing', 'contact', 'footer'],
    assets: () => [art('pitch.svg', SCENES.club()), art('party.svg', tile('trophy', 40)), art('team.svg', tile('people', 160))],
    html: ({ name }) => [
      nav([['Groups', '#groups'], ['Training', '#training'], ['News', '#news'], ['Membership', '#join']], ['Join us', '#contact']),
      banner({ eyebrow: h('Sport for everyone'), title: h('Together we move more'), lead: h('{name} brings people of all ages together. Come by for a free trial session.', { name }), buttons: [['Try it for free', '#contact'], ['Training times', '#training']], img: 'pitch.svg', alt: 'A football on a green pitch' }),
      features('groups', ['Groups', 'Something for every age'], [['sprout', 'Children', 'Games, movement and first teams from the age of four.'], ['bolt', 'Teenagers and adults', 'Training twice a week, matches at the weekend.'], ['heart', 'Seniors', 'Gentle exercise for body and mind, with coffee afterwards.']]),
      hours('training', ['Training', 'When and where we train'], ['Training times', [[`${dayName(1)} · ${t('Children')}`, `${time('16:00')} – ${time('17:30')}`], [`${dayName(2)} · ${t('Seniors')}`, `${time('10:00')} – ${time('11:00')}`], [`${dayName(3)} · ${t('Teenagers')}`, `${time('17:30')} – ${time('19:00')}`], [`${dayName(4)} · ${t('Adults')}`, `${time('19:00')} – ${time('20:30')}`]]], [['Sports ground', address, h('In winter we train in the school gym.')], ['Contact', PHONE, MAIL]]),
      gallery('news', ['News', 'What is going on'], [['party.svg', 'Summer party', saturday(4)], ['team.svg', 'Coaches wanted', 'For our youngest group']]),
      plans('join', ['Membership', 'Fees per month'], [['Children', 6, 'month', ['All children’s groups', 'Insurance included', 'Summer camp at a lower price']], ['Family', 18, 'month', ['Two adults and all children', 'All groups', 'Insurance included'], 'Best value'], ['Adults', 11, 'month', ['All groups', 'Insurance included', 'Vote at the general meeting']]], ['Become a member', '#contact']),
      form('contact', ['Contact', 'Come and try it out', 'Write to us which group interests you. The first session is free.'], [['Name', 'name'], ['E-mail', 'email', 'email'], ['Message', 'message', 'textarea']], 'Send message').replace('section section-alt contact', 'section contact'),
      footer('Sport, fun and good company.', LEGAL),
    ],
  },
  {
    id: 'wedding', name: 'Wedding', desc: 'Invitation with the day’s plan, directions and replies', sample: 'Anna & Paul', primary: '#97505c', heading: OLD, bg: '#fffcfb',
    title: '{name} – We are getting married', description: 'All about the wedding of {name}: plan of the day, directions and replies.', uses: ['navbar', 'banner', 'text', 'programme', 'visit', 'faq', 'contact', 'footer'],
    assets: () => [art('rings.svg', SCENES.wedding())],
    html: ({ name }) => [
      nav([['The day', '#day'], ['Directions', '#place'], ['Good to know', '#faq']], ['Reply', '#reply']),
      banner({ eyebrow: h('We are getting married'), title: esc(name), lead: esc(longDate(saturday(7))), buttons: [['Reply', '#reply'], ['See the plan of the day', '#day']], img: 'rings.svg', alt: 'Two wedding rings with flowers' }),
      `<section class="section text-block" id="story"><div class="container prose"><span class="eyebrow">${h('Our story')}</span><h2>${h('It began with a missed train')}</h2><p>${h('We both stood on the platform, late and a little annoyed. An hour later we shared a coffee, and seven years later we want to share the rest of our lives.')}</p><p>${h('We would love to celebrate this day with you.')}</p></div></section>`,
      programme('day', ['The day', 'Our plan'], [[time('14:00'), 'Ceremony', 'In the garden, or in the chapel if it rains'], [time('15:00'), 'Drinks and photos', 'Time to say hello to everyone'], [time('16:00'), 'Cake', 'Many cakes, some of them homemade'], [time('18:30'), 'Dinner', 'A long table under the trees'], [time('21:00'), 'Dancing', 'Until the last song has been played']], true),
      hours('place', ['Directions', 'Where we celebrate'], ['Getting there', [[t('By car'), t('Parking next to the house')], [t('By train'), t('Station two kilometres away')], [t('Shuttle'), `${time('13:15')} · ${t('from the station')}`]]], [['Rose Manor', address], ['Staying the night', h('We have reserved rooms. Mention our names when you book.')]]),
      faq('faq', ['Good to know', 'Questions and answers'], [['Is there a dress code?', 'Festive and comfortable. The garden is grass, so think of your shoes.'], ['Can we bring our children?', 'Of course. There is a play corner and someone who looks after it.'], ['What would you like as a present?', 'Your company is enough. If you still want to give something, we are saving for our honeymoon.']]),
      form('reply', ['Reply', 'Will you be there?', 'Please let us know at least four weeks before the wedding.'], [['Name', 'name'], ['E-mail', 'email', 'email'], ['Number of people', 'guests', 'number', ' min="0" max="12" value="2" required'], ['Allergies or a song you would like to hear', 'message', 'textarea']], 'Send reply'),
      footer('We look forward to seeing you!', [['The day', '#day'], ['Directions', '#place']]),
    ],
  },
];
