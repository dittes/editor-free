// templates.js
// The kinds of pages a book is made of, and the starting points for a new book.
// Page texts are translated with t(), so a new book starts in the interface language.

import { t } from './i18n.js';
import { esc } from './xhtml.js';

/** type = epub:type, icon, group (front | main | back), nest = goes below a part, main = where reading starts */
export const KINDS = {
  cover: { label: 'Cover', icon: 'image', group: 'front', type: 'cover', special: true },
  titlepage: { label: 'Title page', icon: 'textT', group: 'front', type: 'titlepage' },
  copyright: { label: 'Copyright page', icon: 'copyright', group: 'front', type: 'copyright-page' },
  dedication: { label: 'Dedication', icon: 'heart', group: 'front', type: 'dedication' },
  epigraph: { label: 'Epigraph', icon: 'quote', group: 'front', type: 'epigraph' },
  toc: { label: 'Table of contents', icon: 'list', group: 'front', special: true },
  foreword: { label: 'Foreword', icon: 'fileText', group: 'front', type: 'foreword' },
  preface: { label: 'Preface', icon: 'fileText', group: 'front', type: 'preface' },
  introduction: { label: 'Introduction', icon: 'fileText', group: 'main', type: 'introduction' },
  prologue: { label: 'Prologue', icon: 'fileText', group: 'main', type: 'prologue', main: true },
  part: { label: 'Part', icon: 'layers', group: 'main', type: 'part', main: true },
  chapter: { label: 'Chapter', icon: 'fileText', group: 'main', type: 'chapter', nest: true, main: true },
  epilogue: { label: 'Epilogue', icon: 'fileText', group: 'main', type: 'epilogue' },
  afterword: { label: 'Afterword', icon: 'fileText', group: 'back', type: 'afterword' },
  acknowledgments: { label: 'Acknowledgements', icon: 'heart', group: 'back', type: 'acknowledgments' },
  about: { label: 'About the author', icon: 'person', group: 'back' },
  glossary: { label: 'Glossary', icon: 'list', group: 'back', type: 'glossary' },
  bibliography: { label: 'Bibliography', icon: 'list', group: 'back', type: 'bibliography' },
  appendix: { label: 'Appendix', icon: 'fileText', group: 'back', type: 'appendix' },
  other: { label: 'Other page', icon: 'file', group: 'main', nest: true },
};
export const GROUPS = [['front', 'Before the text'], ['main', 'Main text'], ['back', 'After the text']];

const p = (s, cls = '') => `<p${cls ? ` class="${cls}"` : ''}>${s ? esc(s) : '<br/>'}</p>`;
const author = m => m.creators.filter(c => c.role === 'aut').map(c => c.name).join(', ');

/** Starting content for a page of the given kind. n = number for chapters and parts. */
export function pageContent(kind, meta, n = 1) {
  const year = String(meta.date || '').slice(0, 4) || new Date().getFullYear();
  switch (kind) {
    case 'titlepage': return { title: t('Title page'), html: `<div class="ef-titlepage">\n<h1 class="bk-title">${esc(meta.title || t('Untitled book'))}</h1>\n<p class="bk-subtitle">${meta.subtitle ? esc(meta.subtitle) : '<br/>'}</p>\n<p class="bk-author">${esc(author(meta) || t('Author'))}</p>\n<p class="bk-publisher">${meta.publisher ? esc(meta.publisher) : '<br/>'}</p>\n</div>` };
    case 'copyright': return { title: t('Copyright page'), html: `<div class="ef-copyright">\n<p><span class="bk-title">${esc(meta.title || t('Untitled book'))}</span></p>\n<p>${esc(t('Copyright © {year}', { year }))} <span class="bk-author">${esc(author(meta) || t('Author'))}</span></p>\n${p(t('All rights reserved. No part of this book may be reproduced or shared without permission of the author, except for brief quotations in reviews.'))}\n${meta.isbn ? `${p(`ISBN ${meta.isbn}`)}\n` : ''}${p(t('First edition'))}\n</div>` };
    case 'dedication': return { title: t('Dedication'), html: `<div class="ef-dedication">\n${p(t('For …'))}\n</div>` };
    case 'epigraph': return { title: t('Epigraph'), html: `<div class="ef-epigraph">\n${p(t('A quotation that sets the mood of the book.'))}\n${p(t('— Name of the author'), 'ef-right')}\n</div>` };
    case 'part': return { title: t('Part {n}', { n }), html: `<div class="ef-part">\n<h1>${esc(t('Part {n}', { n }))}</h1>\n</div>` };
    case 'chapter': return { title: t('Chapter {n}', { n }), html: `<h1>${esc(t('Chapter {n}', { n }))}</h1>\n<p><br/></p>` };
    case 'glossary': return { title: t('Glossary'), html: `<h1>${esc(t('Glossary'))}</h1>\n<dl>\n<dt>${esc(t('Term'))}</dt>\n<dd>${esc(t('What it means.'))}</dd>\n</dl>` };
    default: {
      const label = kind === 'other' ? t('New page') : t(KINDS[kind].label);
      return { title: label, html: `<h1>${esc(label)}</h1>\n<p><br/></p>` };
    }
  }
}

export const BOOK_TEMPLATES = [
  { id: 'novel', name: 'Novel', desc: 'Title page, copyright, dedication and numbered chapters', icon: 'bookOpen', theme: 'novel', cover: 'photo', pages: ['titlepage', 'copyright', 'dedication', 'chapter', 'chapter', 'chapter', 'acknowledgments', 'about'] },
  { id: 'nonfiction', name: 'Non-fiction', desc: 'Visible contents, introduction, parts and chapters', icon: 'fileText', theme: 'textbook', cover: 'typographic', pages: ['titlepage', 'copyright', 'toc', 'introduction', 'part', 'chapter', 'chapter', 'part', 'chapter', 'bibliography', 'about'] },
  { id: 'poetry', name: 'Poetry or stories', desc: 'Epigraph, contents and one page per piece', icon: 'quote', theme: 'poetry', cover: 'minimal', pages: ['titlepage', 'copyright', 'epigraph', 'toc', 'chapter', 'chapter', 'chapter', 'about'] },
  { id: 'blank', name: 'Empty book', desc: 'Just a cover and the first chapter', icon: 'filePlus', theme: 'classic', cover: 'classic', pages: ['chapter'] },
];
