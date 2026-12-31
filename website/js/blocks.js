// blocks.js
// The section library (Navbar, Hero, Features, Pricing, Testimonials, FAQ, CTA,
// Footer and more), the starter templates (SaaS, Portfolio, Link-in-Bio,
// Coming Soon; more in site-templates.js) and the e-mail templates. Every block brings its own CSS
// section, marked with a comment, that is added to the site stylesheet the
// first time the block is used. All colours and fonts come from the theme
// tokens in :root, so changing the theme restyles every block.

import { beautifyHtml, formatCss } from './ops.js';
import { t, LANG } from './i18n.js';
import { SITE_TEMPLATES, MORE_BLOCKS, money } from './site-templates.js';
import { localize, sample } from './samples.js';

// ─── Theme ────────────────────────────────────────────────────────────────────

export const FONT_STACKS = [
  ['system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', 'System sans-serif'],
  ['"Avenir Next", Avenir, Montserrat, Corbel, "URW Gothic", source-sans-pro, sans-serif', 'Geometric'],
  ['Seravek, "Gill Sans Nova", Ubuntu, Calibri, "DejaVu Sans", source-sans-pro, sans-serif', 'Humanist'],
  ['ui-rounded, "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, Manjari, "Arial Rounded MT", Calibri, sans-serif', 'Rounded'],
  ['Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, serif', 'Transitional serif'],
  ['"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, Georgia, serif', 'Old-style serif'],
  ['Didot, "Bodoni MT", "Noto Serif Display", "URW Palladio L", P052, Sylfaen, serif', 'Didone'],
  ['ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, "DejaVu Sans Mono", monospace', 'Monospace'],
];

export function themeCss({ primary = '#ea580c', heading = FONT_STACKS[0][0], body = FONT_STACKS[0][0], bg = '#ffffff', text = '#1f2328' } = {}) {
  return `:root {
  --color-primary: ${primary};
  --color-primary-contrast: #ffffff;
  --color-text: ${text};
  --color-muted: #5b616e;
  --color-bg: ${bg};
  --color-surface: #f5f6f8;
  --color-border: #e4e6ea;
  --font-heading: ${heading};
  --font-body: ${body};
  --radius: 14px;
  --max-width: 1120px;
}`;
}

const BASE_CSS = `/* block: base */
*,
*::before,
*::after {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: var(--font-body);
  font-size: 1.0625rem;
  line-height: 1.6;
  color: var(--color-text);
  background: var(--color-bg);
  -webkit-font-smoothing: antialiased;
}

img {
  max-width: 100%;
  height: auto;
  display: block;
}

h1, h2, h3, h4 {
  font-family: var(--font-heading);
  line-height: 1.15;
  letter-spacing: -0.02em;
  margin: 0 0 0.5em;
}

h1 {
  font-size: clamp(2.25rem, 5.2vw, 3.75rem);
}

h2 {
  font-size: clamp(1.75rem, 3.6vw, 2.6rem);
}

h3 {
  font-size: 1.25rem;
}

p {
  margin: 0 0 1em;
}

a {
  color: var(--color-primary);
}

.container {
  width: min(100% - 2.5rem, var(--max-width));
  margin-inline: auto;
}

.section {
  padding-block: clamp(3.5rem, 8vw, 6rem);
}

.section-alt {
  background: var(--color-surface);
}

.section-head {
  max-width: 640px;
  margin: 0 auto 3rem;
  text-align: center;
}

.eyebrow {
  display: inline-block;
  margin-bottom: 0.75rem;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-primary);
}

.lead {
  font-size: 1.2rem;
  color: var(--color-muted);
}

.muted {
  color: var(--color-muted);
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.8rem 1.4rem;
  border: 2px solid var(--color-primary);
  border-radius: calc(var(--radius) * 0.7);
  background: var(--color-primary);
  color: var(--color-primary-contrast);
  font-weight: 600;
  line-height: 1.2;
  text-decoration: none;
  transition: filter 0.15s, transform 0.15s;
}

.btn:hover {
  filter: brightness(1.08);
  transform: translateY(-1px);
}

.btn-outline {
  background: transparent;
  border-color: var(--color-border);
  color: var(--color-text);
}

.btn-sm {
  padding: 0.55rem 1rem;
  font-size: 0.95rem;
}

.btn-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}`;

// ─── Small inline icons for feature cards ─────────────────────────────────────

const ICON = {
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  shield: '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z"/>',
  sparkle: '<path d="M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
};
const svgIcon = (name, size = 24) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

// ─── Placeholder images (added to Assets when a block needs them) ─────────────

export function placeholderSvg(w, h, hue = 24, label = '') {
  const a = `hsl(${hue} 85% 62%)`, b = `hsl(${(hue + 40) % 360} 80% 52%)`, c = `hsl(${hue} 70% 92%)`;
  const s = Math.min(w, h);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#g)"/>
<circle cx="${w * 0.72}" cy="${h * 0.32}" r="${s * 0.12}" fill="${c}" fill-opacity=".9"/>
<path d="M0 ${h * 0.82} L${w * 0.3} ${h * 0.48} L${w * 0.52} ${h * 0.7} L${w * 0.68} ${h * 0.56} L${w} ${h * 0.86} V${h} H0Z" fill="#fff" fill-opacity=".28"/>
${label ? `<text x="${w / 2}" y="${h * 0.93}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="${Math.round(s * 0.07)}" font-weight="600" fill="#fff" fill-opacity=".85">${label}</text>` : ''}
</svg>`;
}

export function avatarSvg(initials = 'AB', hue = 24) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 85% 60%)"/><stop offset="1" stop-color="hsl(${(hue + 50) % 360} 75% 48%)"/></linearGradient></defs>
<rect width="240" height="240" rx="120" fill="url(#g)"/>
<text x="120" y="142" text-anchor="middle" font-family="system-ui, sans-serif" font-size="78" font-weight="700" fill="#fff">${initials}</text>
</svg>`;
}

const svgAsset = (filename, svg) => ({ filename, mime: 'image/svg+xml', svg });

// ─── Blocks ───────────────────────────────────────────────────────────────────
// { id, name, icon, desc, html, css, assets? }

export const BLOCKS = [
  {
    id: 'navbar', name: 'Navbar', icon: 'bNavbar', desc: 'Logo, links and a button',
    html: `<header class="navbar">
  <div class="container navbar-inner">
    <a class="brand" href="index.html">Brand</a>
    <nav class="nav-links">
      <a href="#features">Features</a>
      <a href="#pricing">Pricing</a>
      <a href="#faq">FAQ</a>
    </nav>
    <a class="btn btn-sm" href="#signup">Get started</a>
  </div>
</header>`,
    css: `/* block: navbar */
.navbar {
  position: sticky;
  top: 0;
  z-index: 10;
  background: color-mix(in srgb, var(--color-bg) 88%, transparent);
  backdrop-filter: saturate(1.6) blur(12px);
  border-bottom: 1px solid var(--color-border);
}

.navbar-inner {
  display: flex;
  align-items: center;
  gap: 2rem;
  min-height: 68px;
}

.brand {
  font-family: var(--font-heading);
  font-size: 1.25rem;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: var(--color-text);
  text-decoration: none;
}

.nav-links {
  display: flex;
  gap: 1.5rem;
  margin-right: auto;
}

.nav-links a {
  color: var(--color-muted);
  font-weight: 500;
  text-decoration: none;
}

.nav-links a:hover {
  color: var(--color-text);
}

@media (max-width: 600px) {
  .navbar-inner {
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
    padding-block: 0.75rem;
  }

  .nav-links {
    order: 3;
    width: 100%;
    overflow-x: auto;
    gap: 1.25rem;
  }
}`,
  },
  {
    id: 'hero', name: 'Hero', icon: 'bHero', desc: 'Big headline with buttons',
    html: `<section class="hero">
  <div class="container hero-inner">
    <div class="hero-copy">
      <span class="eyebrow">New · Version 2.0</span>
      <h1>Build something people love</h1>
      <p class="lead">A short sentence that explains what you offer and why it matters. Keep it clear and friendly.</p>
      <div class="btn-row">
        <a class="btn" href="#signup">Start for free</a>
        <a class="btn btn-outline" href="#features">See how it works</a>
      </div>
    </div>
    <div class="hero-visual" aria-hidden="true">
      <div class="hero-card">
        <span class="hero-dot"></span>
        <span class="hero-line"></span>
        <span class="hero-line short"></span>
        <span class="hero-bar"></span>
      </div>
    </div>
  </div>
</section>`,
    css: `/* block: hero */
.hero {
  padding-block: clamp(4rem, 10vw, 7.5rem);
  background: radial-gradient(60% 80% at 85% 10%, color-mix(in srgb, var(--color-primary) 16%, transparent), transparent 70%), var(--color-bg);
}

.hero-inner {
  display: grid;
  grid-template-columns: 1.1fr 0.9fr;
  align-items: center;
  gap: 3rem;
}

.hero-copy .lead {
  max-width: 34rem;
  margin-bottom: 2rem;
}

.hero-visual {
  aspect-ratio: 4 / 3;
  border-radius: calc(var(--radius) * 1.6);
  background: linear-gradient(135deg, var(--color-primary), color-mix(in srgb, var(--color-primary) 55%, #7c3aed));
  display: grid;
  place-items: center;
  box-shadow: 0 30px 60px -20px color-mix(in srgb, var(--color-primary) 45%, transparent);
}

.hero-card {
  width: 70%;
  padding: 1.5rem;
  border-radius: var(--radius);
  background: rgba(255, 255, 255, 0.92);
  display: grid;
  gap: 0.75rem;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.15);
}

.hero-dot {
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 50%;
  background: var(--color-primary);
}

.hero-line {
  height: 0.7rem;
  border-radius: 1rem;
  background: #e5e7eb;
}

.hero-line.short {
  width: 60%;
}

.hero-bar {
  height: 2.25rem;
  border-radius: 0.6rem;
  background: color-mix(in srgb, var(--color-primary) 18%, #fff);
}

@media (max-width: 900px) {
  .hero-inner {
    grid-template-columns: 1fr;
  }

  .hero-visual {
    max-width: 520px;
  }
}`,
  },
  {
    id: 'features', name: 'Features', icon: 'bFeatures', desc: 'Three cards with icons',
    html: `<section class="section features" id="features">
  <div class="container">
    <div class="section-head">
      <span class="eyebrow">Features</span>
      <h2>Everything you need, nothing you don't</h2>
      <p class="lead">Three reasons people choose us. Replace them with yours.</p>
    </div>
    <div class="feature-grid">
      <article class="feature">
        <div class="feature-icon">${svgIcon('bolt')}</div>
        <h3>Fast by default</h3>
        <p>Pages load in a blink on every device, even on slow connections.</p>
      </article>
      <article class="feature">
        <div class="feature-icon">${svgIcon('shield')}</div>
        <h3>Private and secure</h3>
        <p>Your data stays yours. No tracking, no surprises, no small print.</p>
      </article>
      <article class="feature">
        <div class="feature-icon">${svgIcon('chart')}</div>
        <h3>Grows with you</h3>
        <p>Start small and add more when you need it. No migrations, no stress.</p>
      </article>
    </div>
  </div>
</section>`,
    css: `/* block: features */
.feature-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1.5rem;
}

.feature {
  padding: 2rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg);
}

.feature p {
  margin: 0;
  color: var(--color-muted);
}

.feature-icon {
  display: grid;
  place-items: center;
  width: 3rem;
  height: 3rem;
  margin-bottom: 1.25rem;
  border-radius: 0.8rem;
  background: color-mix(in srgb, var(--color-primary) 12%, transparent);
  color: var(--color-primary);
}

@media (max-width: 900px) {
  .feature-grid {
    grid-template-columns: 1fr;
  }
}`,
  },
  {
    id: 'pricing', name: 'Pricing', icon: 'bPricing', desc: 'Three plans side by side',
    html: `<section class="section section-alt pricing" id="pricing">
  <div class="container">
    <div class="section-head">
      <span class="eyebrow">Pricing</span>
      <h2>Simple, honest pricing</h2>
      <p class="lead">Start free. Upgrade when you're ready.</p>
    </div>
    <div class="plan-grid">
      <article class="plan">
        <h3>Starter</h3>
        <p class="price">$0<span>/month</span></p>
        <ul class="plan-list">
          <li>1 project</li>
          <li>Community support</li>
          <li>Basic analytics</li>
        </ul>
        <a class="btn btn-outline" href="#signup">Choose Starter</a>
      </article>
      <article class="plan plan-featured">
        <span class="plan-badge">Most popular</span>
        <h3>Pro</h3>
        <p class="price">$19<span>/month</span></p>
        <ul class="plan-list">
          <li>Unlimited projects</li>
          <li>Priority support</li>
          <li>Advanced analytics</li>
        </ul>
        <a class="btn" href="#signup">Choose Pro</a>
      </article>
      <article class="plan">
        <h3>Team</h3>
        <p class="price">$49<span>/month</span></p>
        <ul class="plan-list">
          <li>Everything in Pro</li>
          <li>10 team members</li>
          <li>Single sign-on</li>
        </ul>
        <a class="btn btn-outline" href="#signup">Choose Team</a>
      </article>
    </div>
  </div>
</section>`,
    css: `/* block: pricing */
.plan-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1.5rem;
  align-items: start;
}

.plan {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 2rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg);
}

.plan-featured {
  border: 2px solid var(--color-primary);
  box-shadow: 0 24px 50px -24px color-mix(in srgb, var(--color-primary) 55%, transparent);
}

.plan-badge {
  position: absolute;
  top: -0.8rem;
  left: 2rem;
  padding: 0.2rem 0.7rem;
  border-radius: 1rem;
  background: var(--color-primary);
  color: var(--color-primary-contrast);
  font-size: 0.8rem;
  font-weight: 700;
}

.price {
  margin: 0.25rem 0 1rem;
  font-family: var(--font-heading);
  font-size: 2.75rem;
  font-weight: 800;
  letter-spacing: -0.03em;
}

.price span {
  font-size: 1rem;
  font-weight: 500;
  color: var(--color-muted);
}

.plan-list {
  list-style: none;
  margin: 0 0 1.75rem;
  padding: 0;
  display: grid;
  gap: 0.6rem;
}

.plan-list li::before {
  content: "✓";
  margin-right: 0.6rem;
  font-weight: 700;
  color: var(--color-primary);
}

@media (max-width: 900px) {
  .plan-grid {
    grid-template-columns: 1fr;
    max-width: 440px;
    margin-inline: auto;
  }
}`,
  },
  {
    id: 'testimonials', name: 'Testimonials', icon: 'bQuote', desc: 'What customers say',
    html: `<section class="section testimonials">
  <div class="container">
    <div class="section-head">
      <span class="eyebrow">Testimonials</span>
      <h2>Loved by people like you</h2>
    </div>
    <div class="quote-grid">
      <figure class="quote">
        <blockquote>“We launched in a weekend. It just works, and our customers noticed.”</blockquote>
        <figcaption><span class="avatar">AM</span><span><strong>Alex Morgan</strong><br>Founder, Brightside</span></figcaption>
      </figure>
      <figure class="quote">
        <blockquote>“The best tool we've adopted this year. Clear, quick and a joy to use.”</blockquote>
        <figcaption><span class="avatar">SK</span><span><strong>Sam Kim</strong><br>Product lead, Northwind</span></figcaption>
      </figure>
      <figure class="quote">
        <blockquote>“Support answered in minutes. I didn't know software could feel this friendly.”</blockquote>
        <figcaption><span class="avatar">JR</span><span><strong>Jo Rivera</strong><br>Designer, Studio Ro</span></figcaption>
      </figure>
    </div>
  </div>
</section>`,
    css: `/* block: testimonials */
.quote-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1.5rem;
}

.quote {
  margin: 0;
  padding: 2rem;
  border-radius: var(--radius);
  background: var(--color-surface);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 1.5rem;
}

.quote blockquote {
  margin: 0;
  font-size: 1.1rem;
}

.quote figcaption {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  font-size: 0.95rem;
  color: var(--color-muted);
}

.quote strong {
  color: var(--color-text);
}

.avatar {
  flex: none;
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  border-radius: 50%;
  background: var(--color-primary);
  color: var(--color-primary-contrast);
  font-weight: 700;
}

@media (max-width: 900px) {
  .quote-grid {
    grid-template-columns: 1fr;
  }
}`,
  },
  {
    id: 'faq', name: 'FAQ', icon: 'bFaq', desc: 'Questions that open and close',
    html: `<section class="section faq" id="faq">
  <div class="container faq-inner">
    <div class="section-head">
      <span class="eyebrow">FAQ</span>
      <h2>Frequently asked questions</h2>
    </div>
    <details class="faq-item" open>
      <summary>Is there a free plan?</summary>
      <p>Yes. The Starter plan is free forever, with no credit card needed.</p>
    </details>
    <details class="faq-item">
      <summary>Can I cancel at any time?</summary>
      <p>Of course. You can cancel or change your plan with one click.</p>
    </details>
    <details class="faq-item">
      <summary>Where is my data stored?</summary>
      <p>Explain where and how you keep data safe. Short and clear answers build trust.</p>
    </details>
  </div>
</section>`,
    css: `/* block: faq */
.faq-inner {
  max-width: 760px;
}

.faq-item {
  border-bottom: 1px solid var(--color-border);
  padding: 1.1rem 0;
}

.faq-item summary {
  cursor: pointer;
  list-style: none;
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  font-family: var(--font-heading);
  font-size: 1.1rem;
  font-weight: 600;
}

.faq-item summary::-webkit-details-marker {
  display: none;
}

.faq-item summary::after {
  content: "+";
  font-size: 1.4rem;
  line-height: 1;
  color: var(--color-primary);
}

.faq-item[open] summary::after {
  content: "−";
}

.faq-item p {
  margin: 0.75rem 0 0;
  color: var(--color-muted);
}`,
  },
  {
    id: 'cta', name: 'Call to action', icon: 'bCta', desc: 'Coloured band with a button',
    html: `<section class="cta" id="signup">
  <div class="container cta-inner">
    <h2>Ready to get started?</h2>
    <p>Join thousands of happy customers. It takes less than a minute.</p>
    <a class="btn btn-light" href="#">Create your account</a>
  </div>
</section>`,
    css: `/* block: cta */
.cta {
  padding-block: clamp(3.5rem, 8vw, 5.5rem);
  background: linear-gradient(120deg, var(--color-primary), color-mix(in srgb, var(--color-primary) 60%, #7c3aed));
  color: var(--color-primary-contrast);
  text-align: center;
}

.cta-inner {
  max-width: 720px;
}

.cta p {
  font-size: 1.15rem;
  opacity: 0.9;
  margin-bottom: 2rem;
}

.btn-light {
  background: #fff;
  border-color: #fff;
  color: var(--color-text);
}`,
  },
  {
    id: 'footer', name: 'Footer', icon: 'bFooter', desc: 'Links and copyright',
    html: `<footer class="footer">
  <div class="container footer-inner">
    <div>
      <a class="brand" href="index.html">Brand</a>
      <p class="muted">Made with care. Built in your browser.</p>
    </div>
    <nav class="footer-links">
      <a href="#features">Features</a>
      <a href="#pricing">Pricing</a>
      <a href="mailto:hello@example.com">Contact</a>
    </nav>
  </div>
  <div class="container footer-bottom">
    <small>© 2026 Brand. All rights reserved.</small>
  </div>
</footer>`,
    css: `/* block: footer */
.footer {
  padding-top: 3rem;
  border-top: 1px solid var(--color-border);
  background: var(--color-bg);
}

.footer-inner {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 2rem;
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  gap: 1.5rem;
}

.footer-links a {
  color: var(--color-muted);
  text-decoration: none;
}

.footer-links a:hover {
  color: var(--color-text);
}

.footer-bottom {
  margin-top: 2rem;
  padding-block: 1.5rem;
  border-top: 1px solid var(--color-border);
  color: var(--color-muted);
}`,
  },
  {
    id: 'text', name: 'Text', icon: 'bText', desc: 'Heading and paragraphs',
    html: `<section class="section text-block">
  <div class="container prose">
    <h2>A heading for this section</h2>
    <p>Write a few sentences here. Double-click any text to change it, and use the panel on the right to adjust spacing, colours and fonts.</p>
    <p>Short paragraphs are easier to read on phones. Use headings to break long pages into parts.</p>
  </div>
</section>`,
    css: `/* block: text */
.prose {
  max-width: 720px;
}

.prose p {
  font-size: 1.1rem;
}`,
  },
  {
    id: 'gallery', name: 'Gallery', icon: 'bGallery', desc: 'Grid of images with captions',
    html: `<section class="section gallery" id="work">
  <div class="container">
    <div class="section-head">
      <span class="eyebrow">Selected work</span>
      <h2>Recent projects</h2>
    </div>
    <div class="gallery-grid">
      <figure class="gallery-item">
        <img src="assets/project-1.svg" alt="Project one" width="800" height="600">
        <figcaption><strong>Project one</strong><span>Branding · 2026</span></figcaption>
      </figure>
      <figure class="gallery-item">
        <img src="assets/project-2.svg" alt="Project two" width="800" height="600">
        <figcaption><strong>Project two</strong><span>Web design · 2025</span></figcaption>
      </figure>
      <figure class="gallery-item">
        <img src="assets/project-3.svg" alt="Project three" width="800" height="600">
        <figcaption><strong>Project three</strong><span>Illustration · 2025</span></figcaption>
      </figure>
      <figure class="gallery-item">
        <img src="assets/project-4.svg" alt="Project four" width="800" height="600">
        <figcaption><strong>Project four</strong><span>App design · 2024</span></figcaption>
      </figure>
    </div>
  </div>
</section>`,
    assets: [
      svgAsset('project-1.svg', placeholderSvg(800, 600, 24)),
      svgAsset('project-2.svg', placeholderSvg(800, 600, 200)),
      svgAsset('project-3.svg', placeholderSvg(800, 600, 280)),
      svgAsset('project-4.svg', placeholderSvg(800, 600, 150)),
    ],
    css: `/* block: gallery */
.gallery-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 2rem;
}

.gallery-item {
  margin: 0;
}

.gallery-item img {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: var(--radius);
  transition: transform 0.2s;
}

.gallery-item img:hover {
  transform: scale(1.015);
}

.gallery-item figcaption {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding-top: 0.85rem;
}

.gallery-item figcaption span {
  color: var(--color-muted);
}

@media (max-width: 600px) {
  .gallery-grid {
    grid-template-columns: 1fr;
  }
}`,
  },
  {
    id: 'about', name: 'Image and text', icon: 'bSplit', desc: 'Photo next to a short story',
    html: `<section class="section about" id="about">
  <div class="container about-inner">
    <img class="about-img" src="assets/portrait.svg" alt="Portrait" width="600" height="700">
    <div>
      <span class="eyebrow">About</span>
      <h2>Hi, nice to meet you</h2>
      <p class="lead">Tell visitors who you are, what you do and what you care about.</p>
      <p>Add a second paragraph with a little more detail, such as clients you have worked with or how you like to work.</p>
      <a class="btn" href="#contact">Get in touch</a>
    </div>
  </div>
</section>`,
    assets: [svgAsset('portrait.svg', placeholderSvg(600, 700, 32))],
    css: `/* block: about */
.about-inner {
  display: grid;
  grid-template-columns: 0.8fr 1fr;
  align-items: center;
  gap: clamp(2rem, 6vw, 5rem);
}

.about-img {
  width: 100%;
  border-radius: calc(var(--radius) * 1.4);
}

@media (max-width: 900px) {
  .about-inner {
    grid-template-columns: 1fr;
  }

  .about-img {
    max-width: 420px;
  }
}`,
  },
  {
    id: 'contact', name: 'Contact form', icon: 'bForm', desc: 'Name, e-mail and message',
    html: `<section class="section section-alt contact" id="contact">
  <div class="container contact-inner">
    <div class="section-head">
      <span class="eyebrow">Contact</span>
      <h2>Let's work together</h2>
      <p class="lead">Send a message and I'll reply within two working days.</p>
    </div>
    <form class="form" action="mailto:hello@example.com" method="post" enctype="text/plain">
      <label>Name<input type="text" name="name" required></label>
      <label>E-mail<input type="email" name="email" required></label>
      <label>Message<textarea name="message" rows="5" required></textarea></label>
      <button class="btn" type="submit">Send message</button>
    </form>
  </div>
</section>`,
    css: `/* block: contact */
.contact-inner {
  max-width: 640px;
}

.form {
  display: grid;
  gap: 1rem;
}

.form label {
  display: grid;
  gap: 0.4rem;
  font-weight: 600;
  font-size: 0.95rem;
}

.form input,
.form textarea {
  width: 100%;
  padding: 0.8rem 1rem;
  border: 1px solid var(--color-border);
  border-radius: calc(var(--radius) * 0.6);
  background: var(--color-bg);
  color: var(--color-text);
  font: inherit;
  font-weight: 400;
}

.form input:focus,
.form textarea:focus {
  outline: 2px solid var(--color-primary);
  outline-offset: 1px;
}

.form .btn {
  justify-self: start;
  cursor: pointer;
}`,
  },
  {
    id: 'links', name: 'Link list', icon: 'bLinks', desc: 'Avatar, bio and big link buttons',
    html: `<main class="bio">
  <img class="bio-avatar" src="assets/avatar.svg" alt="Profile picture" width="120" height="120">
  <h1 class="bio-name">Your Name</h1>
  <p class="bio-text">Designer, writer and coffee enthusiast. All my links in one place.</p>
  <nav class="bio-links">
    <a class="bio-link" href="#">My latest project</a>
    <a class="bio-link" href="#">Read my blog</a>
    <a class="bio-link" href="#">Shop my prints</a>
    <a class="bio-link" href="mailto:hello@example.com">Say hello</a>
  </nav>
  <p class="bio-social"><a href="#">Instagram</a> · <a href="#">YouTube</a> · <a href="#">LinkedIn</a></p>
</main>`,
    assets: [svgAsset('avatar.svg', avatarSvg('YN', 24))],
    css: `/* block: links */
.bio {
  width: min(100% - 2.5rem, 480px);
  margin: 0 auto;
  padding-block: clamp(3rem, 10vw, 5rem);
  text-align: center;
}

.bio-avatar {
  width: 120px;
  height: 120px;
  margin: 0 auto 1.25rem;
  border-radius: 50%;
  box-shadow: 0 0 0 4px var(--color-bg), 0 10px 30px rgba(0, 0, 0, 0.15);
}

.bio-name {
  font-size: 1.75rem;
  margin-bottom: 0.35rem;
}

.bio-text {
  color: var(--color-muted);
  margin-bottom: 2rem;
}

.bio-links {
  display: grid;
  gap: 0.85rem;
}

.bio-link {
  display: block;
  padding: 1rem 1.25rem;
  border-radius: var(--radius);
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  color: var(--color-text);
  font-weight: 600;
  text-decoration: none;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.05);
  transition: transform 0.15s, border-color 0.15s;
}

.bio-link:hover {
  transform: translateY(-2px);
  border-color: var(--color-primary);
}

.bio-social {
  margin-top: 2rem;
  color: var(--color-muted);
}

.bio-social a {
  color: inherit;
}`,
  },
  {
    id: 'signup', name: 'Sign-up', icon: 'bSignup', desc: 'Headline with an e-mail field',
    html: `<main class="soon">
  <div class="soon-inner">
    <span class="eyebrow">Coming soon</span>
    <h1>Something exciting is on its way</h1>
    <p class="lead">We're putting the finishing touches on it. Leave your e-mail and be the first to know when we launch.</p>
    <form class="signup" action="#" method="post">
      <input type="email" name="email" placeholder="you@example.com" aria-label="E-mail address" required>
      <button class="btn" type="submit">Notify me</button>
    </form>
    <p class="soon-note">No spam. Unsubscribe at any time.</p>
  </div>
</main>`,
    css: `/* block: signup */
.soon {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 3rem 1.25rem;
  text-align: center;
  background: radial-gradient(70% 60% at 50% 0%, color-mix(in srgb, var(--color-primary) 18%, transparent), transparent 70%), var(--color-bg);
}

.soon-inner {
  max-width: 640px;
}

.signup {
  display: flex;
  gap: 0.6rem;
  max-width: 460px;
  margin: 2rem auto 0.75rem;
}

.signup input {
  flex: 1;
  min-width: 0;
  padding: 0.8rem 1rem;
  border: 1px solid var(--color-border);
  border-radius: calc(var(--radius) * 0.7);
  font: inherit;
  background: var(--color-bg);
  color: var(--color-text);
}

.signup .btn {
  cursor: pointer;
}

.soon-note {
  font-size: 0.9rem;
  color: var(--color-muted);
}

@media (max-width: 600px) {
  .signup {
    flex-direction: column;
  }
}`,
  },
  ...MORE_BLOCKS,
];

/** English block HTML with the sample texts and prices of the interface language. */
const translate = html => (LANG === 'en' ? html : localize(html).replace(/>\$(\d+)</g, (_, n) => `>${money(+n)}<`));
// `source` stays English, because the starter pages adjust it by its texts
const inLanguage = list => { for (const b of list) if (!MORE_BLOCKS.includes(b)) { b.source = b.html; b.html = translate(b.html); } };
inLanguage(BLOCKS);

export const blockById = id => BLOCKS.find(b => b.id === id);

/** The CSS sections a list of blocks needs (base first), skipping those already present. */
export function cssFor(blockIds, existing = '') {
  const parts = [];
  if (!/\/\*\s*block:\s*base\s*\*\//.test(existing)) parts.push(BASE_CSS);
  for (const id of blockIds) {
    const b = blockById(id);
    if (b?.css && !new RegExp(`/\\*\\s*block:\\s*${id}\\s*\\*/`).test(existing) && !parts.includes(b.css)) parts.push(b.css);
  }
  return parts.join('\n\n');
}

export const assetFile = a => ({ filename: a.filename, mime: a.mime, blob: new Blob([a.svg], { type: a.mime }) });

// ─── Site templates ───────────────────────────────────────────────────────────

const brandify = (html, name) => html.replace(/>Brand</g, `>${escapeHtml(name)}<`).replace(/© 2026 Brand\./g, `© ${new Date().getFullYear()} ${escapeHtml(name)}.`);
const escapeHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const TEMPLATES = [
  { id: 'saas', name: 'SaaS product', desc: 'Navbar, hero, features, pricing, testimonials, FAQ and call to action', blocks: ['navbar', 'hero', 'features', 'pricing', 'testimonials', 'faq', 'cta', 'footer'], title: '{name} – Build something people love', description: '{name} helps you launch faster. Simple pricing, friendly support and everything you need to grow.' },
  { id: 'portfolio', name: 'Portfolio', desc: 'Introduction, project gallery, about and contact', blocks: ['navbar', 'hero', 'gallery', 'about', 'contact', 'footer'], title: '{name} – Portfolio', description: 'Selected work, projects and contact details of {name}.' },
  { id: 'bio', name: 'Link-in-Bio', desc: 'One page with your photo and all your links', blocks: ['links'], title: '{name} – Links', description: 'All links of {name} in one place.' },
  { id: 'soon', name: 'Coming Soon', desc: 'Launch page with an e-mail sign-up', blocks: ['signup'], title: '{name} – Coming soon', description: '{name} is launching soon. Sign up to be the first to know.' },
  ...SITE_TEMPLATES,
  { id: 'blank', name: 'Blank page', desc: 'Start from an empty page with the theme ready', blocks: [], title: '{name}', description: '' },
];

/** Adjust a block for a template (navigation links that fit the page, and so on). */
function tune(tplId, id, html) {
  if (tplId === 'portfolio') {
    if (id === 'navbar') html = html.replace(/<nav class="nav-links">[\s\S]*?<\/nav>/, '<nav class="nav-links">\n      <a href="#work">Work</a>\n      <a href="#about">About</a>\n      <a href="#contact">Contact</a>\n    </nav>').replace('href="#signup">Get started', 'href="#contact">Hire me');
    if (id === 'hero') html = html.replace('New · Version 2.0', 'Designer &amp; developer').replace('Build something people love', "Hi, I'm {name}. I design calm, useful things.").replace('A short sentence that explains what you offer and why it matters. Keep it clear and friendly.', 'I help small teams turn ideas into products people enjoy. Currently open for new projects.').replace('Start for free', 'See my work').replace('href="#signup"', 'href="#work"').replace('See how it works', 'Contact me').replace('href="#features"', 'href="#contact"');
    if (id === 'footer') html = html.replace('<a href="#features">Features</a>', '<a href="#work">Work</a>').replace('<a href="#pricing">Pricing</a>', '<a href="#about">About</a>');
  }
  if (tplId === 'bio' && id === 'links') html = html.replace('Your Name', '{name}');
  if (tplId === 'soon' && id === 'signup') html = html.replace('Something exciting is on its way', '{name} is coming soon');
  return html;
}

/** Build { pages, css, assets } for a template. */
export function buildTemplate(tplId, { name = 'My Website', primary, heading, body } = {}) {
  const tpl = TEMPLATES.find(x => x.id === tplId) || TEMPLATES.at(-1);
  primary ||= tpl.primary || '#ea580c';
  heading ||= tpl.heading;
  const html = tpl.html ? tpl.html({ name }).map(s => brandify(s, name)).join('\n') : tpl.blocks.map(id => brandify(translate(tune(tpl.id, id, blockById(id).source)).replaceAll('{name}', escapeHtml(name)), name)).join('\n');
  let css = `${themeCss({ primary, heading, body, bg: tpl.bg })}\n\n${cssFor(tpl.uses || tpl.blocks)}`;
  if (tpl.id === 'bio') css += `\n\nbody {\n  background: linear-gradient(160deg, color-mix(in srgb, var(--color-primary) 14%, #fff), #fff 60%);\n}`;
  const assets = (tpl.assets?.() || []).map(assetFile);
  for (const id of tpl.blocks || []) for (const a of blockById(id).assets || []) assets.push(assetFile(id === 'links' ? svgAsset(a.filename, avatarSvg(initialsOf(name), 24)) : a));
  if (tpl.id !== 'blank') assets.push(assetFile(svgAsset('favicon.svg', faviconSvg(initialsOf(name).slice(0, 1), primary))));
  const fill = s => s.replaceAll('{name}', name);
  const page = {
    filename: 'index.html',
    title: fill(tpl.html ? t(tpl.title) : sample(tpl.title)),
    meta: { description: fill(tpl.html ? t(tpl.description) : sample(tpl.description)), favicon: tpl.id !== 'blank' ? 'assets/favicon.svg' : '' },
    bodyHtml: html ? `${beautifyHtml(html)}\n` : '',
  };
  return { pages: [page], css: formatCss(css), assets, lang: LANG };
}

export const initialsOf = name => (String(name).trim().split(/\s+/).map(w => w[0] || '').join('').slice(0, 2) || 'W').toUpperCase();

export function faviconSvg(letter = 'W', color = '#ea580c', shape = 'rounded') {
  const bg = shape === 'circle' ? `<circle cx="32" cy="32" r="30" fill="${color}"/>` : shape === 'square' ? `<rect width="64" height="64" fill="${color}"/>` : `<rect x="2" y="2" width="60" height="60" rx="14" fill="${color}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${bg}<text x="32" y="44" text-anchor="middle" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="36" font-weight="700" fill="#fff">${escapeHtml(letter)}</text></svg>`;
}

// ─── E-mail ───────────────────────────────────────────────────────────────────
// Table layouts that work in Outlook and Gmail. Styles live in a <style> while
// editing; "Inline CSS" or the e-mail export moves them into style="" attributes.

const EMAIL_BASE = `/* block: email-base */
:root {
  --color-primary: #ea580c;
  --color-text: #1f2328;
  --color-muted: #6b7280;
  --color-bg: #f3f4f6;
  --color-card: #ffffff;
  --font-body: Helvetica, Arial, sans-serif;
}

body {
  margin: 0;
  padding: 0;
  background: var(--color-bg);
  font-family: var(--font-body);
  color: var(--color-text);
}

.wrapper {
  width: 100%;
  background: var(--color-bg);
}

.container {
  width: 600px;
  max-width: 600px;
  margin: 0 auto;
}

.card {
  background: var(--color-card);
  border-radius: 12px;
}

.pad {
  padding: 32px 40px;
}

.preheader {
  display: none;
  max-height: 0;
  overflow: hidden;
}

.logo {
  font-size: 22px;
  font-weight: bold;
  color: var(--color-text);
  text-decoration: none;
}

h1 {
  margin: 0 0 16px;
  font-size: 28px;
  line-height: 1.25;
  color: var(--color-text);
}

h2 {
  margin: 0 0 12px;
  font-size: 20px;
  line-height: 1.3;
  color: var(--color-text);
}

p {
  margin: 0 0 16px;
  font-size: 16px;
  line-height: 1.6;
  color: var(--color-text);
}

.muted {
  color: var(--color-muted);
  font-size: 13px;
}

.button {
  display: inline-block;
  padding: 14px 28px;
  border-radius: 8px;
  background: var(--color-primary);
  color: #ffffff;
  font-weight: bold;
  font-size: 16px;
  text-decoration: none;
}

.hero-img {
  display: block;
  width: 100%;
  height: auto;
  border: 0;
  border-radius: 12px 12px 0 0;
}

.divider {
  border-top: 1px solid #e5e7eb;
  height: 1px;
  line-height: 1px;
  font-size: 1px;
}

.footer {
  padding: 24px 40px;
  text-align: center;
}

.col {
  width: 50%;
  vertical-align: top;
}

a {
  color: var(--color-primary);
}

@media (max-width: 620px) {
  .container {
    width: 100% !important;
  }

  .pad {
    padding: 24px 20px !important;
  }

  .col {
    display: block !important;
    width: 100% !important;
  }
}`;

export const EMAIL_BLOCKS = [
  { id: 'e-header', name: 'Header', icon: 'bNavbar', desc: 'Logo or brand name', html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="pad" align="center"><a class="logo" href="#">Brand</a></td></tr></table>` },
  { id: 'e-hero', name: 'Hero image', icon: 'bHero', desc: 'Wide picture on top', html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td><img class="hero-img" src="assets/email-hero.svg" width="600" alt="Hero image"></td></tr></table>`, assets: [svgAsset('email-hero.svg', placeholderSvg(1200, 520, 24))] },
  { id: 'e-text', name: 'Text', icon: 'bText', desc: 'Heading and paragraph', html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="pad"><h2>A heading for this part</h2><p>Write your message here. Keep paragraphs short: most people read e-mails on their phones.</p></td></tr></table>` },
  { id: 'e-button', name: 'Button', icon: 'bCta', desc: 'A big, tappable link', html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="pad" align="center"><a class="button" href="#">Call to action</a></td></tr></table>` },
  { id: 'e-columns', name: 'Two columns', icon: 'bSplit', desc: 'Side by side, stacked on phones', html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="col pad"><h2>First point</h2><p>Something worth knowing, in one or two sentences.</p></td><td class="col pad"><h2>Second point</h2><p>Another thing worth knowing, kept just as short.</p></td></tr></table>` },
  { id: 'e-divider', name: 'Divider', icon: 'bDivider', desc: 'A thin line between parts', html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="pad"><div class="divider">&nbsp;</div></td></tr></table>` },
  { id: 'e-footer', name: 'Footer', icon: 'bFooter', desc: 'Address and unsubscribe link', html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="footer"><p class="muted">Brand · 123 Example Street · 10115 Berlin</p><p class="muted">You get this e-mail because you signed up on our website. <a href="#">Unsubscribe</a></p></td></tr></table>` },
];
inLanguage(EMAIL_BLOCKS);

const wrapEmail = (inner, preheader) => `<div class="preheader">${preheader}</div>
<table role="presentation" class="wrapper" width="100%" cellpadding="0" cellspacing="0">
  <tr>
    <td align="center" style="padding: 24px 12px;">
      <table role="presentation" class="container" width="600" cellpadding="0" cellspacing="0">
        <tr>
          <td class="card">
${inner}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;

export const EMAIL_TEMPLATES = [
  { id: 'newsletter', name: 'Newsletter', desc: 'Picture, two stories and a button', blocks: ['e-header', 'e-hero', 'e-text', 'e-columns', 'e-button', 'e-divider', 'e-footer'], subject: 'Our news this month' },
  { id: 'announce', name: 'Announcement', desc: 'One big message with a button', blocks: ['e-header', 'e-text', 'e-button', 'e-footer'], subject: 'Something new for you' },
  { id: 'welcome', name: 'Welcome', desc: 'Greet new sign-ups and show next steps', blocks: ['e-header', 'e-hero', 'e-text', 'e-button', 'e-footer'], subject: 'Welcome aboard!' },
];

export function buildEmail(tplId, { name = 'Brand', primary = '#ea580c' } = {}) {
  const tpl = EMAIL_TEMPLATES.find(t => t.id === tplId) || EMAIL_TEMPLATES[0];
  let inner = tpl.blocks.map(id => EMAIL_BLOCKS.find(b => b.id === id).source).join('\n');
  if (tpl.id === 'welcome') inner = inner.replace('A heading for this part', 'Welcome to {name}!').replace('Call to action', 'Get started');
  if (tpl.id === 'announce') inner = inner.replace('A heading for this part', 'Big news: something new is here').replace('Call to action', 'Find out more');
  inner = translate(inner).replaceAll('{name}', escapeHtml(name)).replace(/>Brand</g, `>${escapeHtml(name)}<`).replace(/Brand ·/g, `${escapeHtml(name)} ·`);
  const subject = sample(tpl.subject);
  const assets = [];
  for (const id of tpl.blocks) for (const a of EMAIL_BLOCKS.find(b => b.id === id).assets || []) assets.push(assetFile(a));
  const css = EMAIL_BASE.replace('--color-primary: #ea580c', `--color-primary: ${primary}`);
  return {
    kind: 'email',
    pages: [{ filename: 'email.html', title: subject, meta: {}, bodyHtml: `${beautifyHtml(wrapEmail(inner, sample('{subject} – a short preview line shown in the inbox.').replace('{subject}', subject)))}\n` }],
    lang: LANG,
    css: formatCss(css),
    assets,
  };
}
