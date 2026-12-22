// themes.js
// The look of a book: ready-made designs, typography options and the stylesheet made from them.

import { fontBytes, fontUrl } from './lib.js';

export const BASE_CSS_PATH = 'styles/ef-book.css';

export const DEFAULT_DESIGN = {
  theme: 'classic',         // original | classic | modern | novel | elegant | textbook | poetry
  font: '',                 // '' = as the design says, 'reader' | serif | sans | custom:<path>
  headingFont: '',          // same choices
  paragraphs: '',           // '' = as the design says | indent | space
  align: '',                // '' | left | justify
  lineHeight: 0,            // 0 = as the design says
  dropCaps: null,           // null = as the design says
  headingAlign: '',         // '' | left | center
  accent: '',               // '' = as the design says
  ornament: '',             // scene break: '' | stars | line | dots | leaf | space
};

export const THEMES = [
  { id: 'classic', name: 'Classic', desc: 'Serif text, centred titles, indented paragraphs', font: 'serif', headingFont: 'serif', paragraphs: 'indent', align: 'justify', lineHeight: 1.45, dropCaps: false, headingAlign: 'center', accent: '#3f3f46', ornament: 'stars' },
  { id: 'novel', name: 'Novel', desc: 'Drop caps and small-cap chapter openings', font: 'serif', headingFont: 'display', paragraphs: 'indent', align: 'justify', lineHeight: 1.5, dropCaps: true, headingAlign: 'center', accent: '#7f1d1d', ornament: 'leaf' },
  { id: 'modern', name: 'Modern', desc: 'Clean sans-serif with space between paragraphs', font: 'sans', headingFont: 'sans', paragraphs: 'space', align: 'left', lineHeight: 1.55, dropCaps: false, headingAlign: 'left', accent: '#0f766e', ornament: 'dots' },
  { id: 'elegant', name: 'Elegant', desc: 'Fine lines and wide, airy headings', font: 'serif', headingFont: 'sans', paragraphs: 'indent', align: 'justify', lineHeight: 1.6, dropCaps: false, headingAlign: 'center', accent: '#8b5e34', ornament: 'line' },
  { id: 'textbook', name: 'Textbook', desc: 'Clear heading levels for guides and non-fiction', font: 'serif', headingFont: 'sans', paragraphs: 'space', align: 'left', lineHeight: 1.5, dropCaps: false, headingAlign: 'left', accent: '#1d4ed8', ornament: 'line' },
  { id: 'poetry', name: 'Poetry', desc: 'Narrow text with plenty of white space', font: 'serif', headingFont: 'serif', paragraphs: 'space', align: 'left', lineHeight: 1.7, dropCaps: false, headingAlign: 'left', accent: '#52525b', ornament: 'space' },
];

export const FONT_CHOICES = [
  ['reader', 'Reader’s own font'], ['serif', 'Source Serif'], ['sans', 'IBM Plex Sans'], ['display', 'DM Serif Display'],
];
const FAMILY = {
  serif: { css: '"Source Serif 4", Georgia, "Times New Roman", serif', name: 'Source Serif 4', files: [['SourceSerif4-Regular', 400, 'normal'], ['SourceSerif4-Italic', 400, 'italic'], ['SourceSerif4-Bold', 700, 'normal'], ['SourceSerif4-BoldItalic', 700, 'italic']] },
  sans: { css: '"IBM Plex Sans", "Helvetica Neue", Arial, sans-serif', name: 'IBM Plex Sans', files: [['IBMPlexSans-Regular', 400, 'normal'], ['IBMPlexSans-Italic', 400, 'italic'], ['IBMPlexSans-Bold', 700, 'normal'], ['IBMPlexSans-BoldItalic', 700, 'italic']] },
  display: { css: '"DM Serif Display", Georgia, serif', name: 'DM Serif Display', files: [['DMSerifDisplay-Regular', 400, 'normal']] },
};
export const ORNAMENTS = { stars: '* * *', line: '', dots: '• • •', leaf: '❦', space: '' };

export const themeOf = id => THEMES.find(x => x.id === id);

/** The design with every "as the design says" filled in. */
export function resolveDesign(design) {
  const th = themeOf(design.theme);
  if (!th) return null;
  const out = { ...th, theme: th.id };
  for (const k of ['font', 'headingFont', 'paragraphs', 'align', 'lineHeight', 'dropCaps', 'headingAlign', 'accent', 'ornament']) if (design[k] !== '' && design[k] !== 0 && design[k] != null) out[k] = design[k];
  return out;
}

const customName = path => path.slice(path.lastIndexOf('/') + 1).replace(/\.\w+$/, '');
const fontCss = f => (f?.startsWith('custom:') ? `"${customName(f.slice(7))}", serif` : FAMILY[f]?.css || '');

function fontList(design, resources) {
  const d = resolveDesign(design);
  if (!d) return [];
  const out = [];
  for (const f of new Set([d.font, d.headingFont])) {
    if (f?.startsWith('custom:')) { const path = f.slice(7); if (resources.has(path)) out.push({ family: customName(path), weight: 400, style: 'normal', path }); }
    else for (const [file, weight, style] of FAMILY[f]?.files || []) out.push({ family: FAMILY[f].name, weight, style, file });
  }
  return out;
}
/** Font files the design embeds: [{ family, weight, style, file, data } | { family, …, path }]. */
export async function designFonts(design, resources) {
  return Promise.all(fontList(design, resources).map(async f => (f.file ? { ...f, data: await fontBytes(f.file) } : f)));
}
/** The same list with addresses for showing the book on screen. */
export const screenFaces = (design, resources, urlFor) => fontList(design, resources).map(f => ({ ...f, url: f.file ? fontUrl(f.file) : urlFor(f.path) }));

/** Classes the editor itself uses (captions, footnotes, alignment…). Works on top of any book's own styles. */
export const BASE_CSS = `/* E-book Studio: building blocks */
.ef-center { text-align: center; text-indent: 0; }
.ef-right { text-align: right; text-indent: 0; }
.ef-left { text-align: left; }
.ef-justify { text-align: justify; }
.ef-noindent { text-indent: 0; }
.ef-smallcaps { font-variant: small-caps; }
.ef-verse { text-indent: -1.5em; margin: 0 0 0 1.5em; text-align: left; }
.ef-lead { font-size: 1.15em; text-indent: 0; }
.ef-figure { margin: 1.2em 0; text-align: center; page-break-inside: avoid; break-inside: avoid; }
.ef-figure img { max-width: 100%; height: auto; }
.ef-figure figcaption { font-size: .85em; margin-top: .4em; text-align: center; text-indent: 0; }
.ef-figure.ef-float-left { float: left; margin: .3em 1.2em .6em 0; }
.ef-figure.ef-float-right { float: right; margin: .3em 0 .6em 1.2em; }
.ef-box { margin: 1.2em 0; padding: .8em 1em; border: 1px solid #a1a1aa; border-radius: .4em; page-break-inside: avoid; break-inside: avoid; }
.ef-table { border-collapse: collapse; margin: 1.2em 0; width: 100%; }
.ef-table th, .ef-table td { border: 1px solid #a1a1aa; padding: .35em .6em; text-align: left; vertical-align: top; }
.ef-table p { margin: 0; text-indent: 0; }
.ef-noteref { font-size: .75em; line-height: 0; vertical-align: super; text-decoration: none; }
.ef-note { font-size: .85em; margin: .5em 0; }
.ef-note p { text-indent: 0; margin: 0; }
.ef-note a[role="doc-backlink"] { text-decoration: none; margin-right: .4em; }
.ef-pagebreak { page-break-after: always; break-after: page; border: 0; margin: 0; height: 0; }
.ef-cover-page { margin: 0; padding: 0; text-align: center; }
.ef-cover { margin: 0; text-align: center; }
.ef-cover img { max-width: 100%; max-height: 100%; height: 100vh; object-fit: contain; }
.ef-titlepage { text-align: center; margin-top: 18%; }
.ef-titlepage p { text-indent: 0; text-align: center; }
.ef-titlepage .bk-title { font-size: 2.1em; line-height: 1.15; margin: 0 0 .3em; }
.ef-titlepage .bk-subtitle { font-size: 1.15em; font-style: italic; margin: 0 0 2.4em; }
.ef-titlepage .bk-author { font-size: 1.2em; margin: 0 0 4em; }
.ef-titlepage .bk-publisher { font-size: .9em; }
.ef-copyright p { font-size: .85em; text-indent: 0; text-align: left; margin: 0 0 .7em; }
.ef-dedication { margin-top: 28%; text-align: center; font-style: italic; }
.ef-dedication p { text-indent: 0; text-align: center; }
.ef-epigraph { margin: 22% 12% 0; font-style: italic; }
.ef-epigraph p { text-indent: 0; }
.ef-part { margin-top: 30%; text-align: center; }
.ef-toc ol { list-style: none; margin: 0; padding: 0; }
.ef-toc ol ol { padding-left: 1.4em; }
.ef-toc li { margin: .35em 0; }
.ef-toc a { text-decoration: none; }
`;

export function bookCss(design, { faces = [], css = '' } = {}) {
  const d = resolveDesign(design);
  const parts = [];
  for (const f of faces) parts.push(`@font-face { font-family: "${f.family}"; font-weight: ${f.weight}; font-style: ${f.style}; src: url("${f.url}"); }`);
  if (d) {
    const body = fontCss(d.font), head = fontCss(d.headingFont) || body;
    const orn = ORNAMENTS[d.ornament] || '';
    const indent = d.paragraphs === 'indent';
    const bold = d.headingFont === 'display' ? 'normal' : 'bold';
    parts.push(`/* Design: ${d.theme} */
body { margin: 0 5%;${body ? ` font-family: ${body};` : ''} line-height: ${d.lineHeight}; }
p { margin: ${indent ? '0' : '0 0 .8em'}; text-indent: ${indent ? '1.4em' : '0'}; text-align: ${d.align}; widows: 2; orphans: 2; }
h1, h2, h3, h4, h5, h6 {${head ? ` font-family: ${head};` : ''} line-height: 1.2; font-weight: ${bold}; text-align: ${d.headingAlign}; page-break-after: avoid; break-after: avoid; hyphens: none; -webkit-hyphens: none; }
h1 { font-size: 1.8em; margin: ${d.headingAlign === 'center' ? '2.4em 0 1.6em' : '1.4em 0 1em'}; }
h2 { font-size: 1.35em; margin: 1.6em 0 .6em; }
h3 { font-size: 1.12em; margin: 1.3em 0 .4em; }
h4 { font-size: 1em; margin: 1.1em 0 .3em; font-style: italic; }
h1 + p, h2 + p, h3 + p, h4 + p, hr + p, blockquote + p, figure + p, ul + p, ol + p, table + p, p.ef-noindent, p:first-child { text-indent: 0; }
blockquote { margin: 1em 1.6em; font-style: italic; }
blockquote p { text-indent: 0; }
ul, ol { margin: .8em 0; padding-left: 1.6em; }
li { margin: .2em 0; }
li p { text-indent: 0; margin: 0; }
pre { font-size: .85em; line-height: 1.4; white-space: pre-wrap; background: #f4f4f5; color: #18181b; padding: .8em 1em; border-radius: .3em; margin: 1em 0; }
code { font-family: "Courier New", monospace; font-size: .92em; }
img { max-width: 100%; height: auto; }
a { color: ${d.accent}; }
hr { border: 0; margin: 1.6em auto; text-align: center; height: 1.2em; ${d.ornament === 'line' ? `width: 30%; height: 0; border-top: 1px solid ${d.accent};` : ''}}
${orn ? `hr::before { content: "${orn}"; color: ${d.accent}; letter-spacing: ${d.ornament === 'leaf' ? '0' : '.3em'};${d.ornament === 'leaf' ? ' font-size: 1.3em;' : ''} }` : ''}
.ef-noteref { color: ${d.accent}; }`);
    if (d.dropCaps) parts.push(`h1 + p::first-letter { float: left; font-size: 3.2em; line-height: .82; padding: .06em .08em 0 0; color: ${d.accent};${head ? ` font-family: ${head};` : ''} }\nh1 + p::first-line { font-variant: small-caps; }\n.ef-titlepage h1 + p::first-letter, .ef-dedication p::first-letter, .ef-part h1 + p::first-letter { float: none; font-size: inherit; line-height: inherit; padding: 0; color: inherit; font-family: inherit; }`);
    if (d.theme === 'elegant') parts.push(`h1 { font-weight: normal; letter-spacing: .14em; text-transform: uppercase; font-size: 1.4em; padding-bottom: .8em; border-bottom: 1px solid ${d.accent}; }\nh2 { font-weight: normal; letter-spacing: .06em; }\n.ef-titlepage h1 { border: 0; }`);
    if (d.theme === 'modern') parts.push(`h1 { font-size: 2em; letter-spacing: -.01em; }\nh2 { color: ${d.accent}; }\nblockquote { font-style: normal; margin: 1.2em 0; padding-left: 1em; border-left: 3px solid ${d.accent}; }`);
    if (d.theme === 'textbook') parts.push(`h1 { border-bottom: 2px solid ${d.accent}; padding-bottom: .3em; }\nh2 { color: ${d.accent}; }\n.ef-titlepage h1, .ef-part h1 { border: 0; }\nblockquote { font-style: normal; margin: 1.2em 0; padding-left: 1em; border-left: 3px solid ${d.accent}; }\n.ef-table th { background: #eef2ff; color: #18181b; }`);
    if (d.theme === 'poetry') parts.push(`body { margin: 0 12%; }\nh1 { font-size: 1.4em; font-style: italic; font-weight: normal; }`);
  }
  parts.push(BASE_CSS);
  if (css.trim()) parts.push(`/* Your own styles */\n${css.trim()}`);
  return `${parts.join('\n')}\n`;
}
