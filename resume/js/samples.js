// samples.js
// Example content for new documents, so people see a finished resume at once and
// only replace the words. English and German examples; other languages use the
// English example with translated section headings.

import { t, LANG } from './i18n.js';
import { newSection, newItem, defaultStyle, blankLetter } from './doc.js';

const EN = {
  profile: {
    fullName: 'Alex Morgan', title: 'Senior Product Designer', email: 'alex.morgan@example.com', phone: '+44 20 7946 0958',
    location: 'London, UK', website: 'alexmorgan.design', linkedin: 'linkedin.com/in/alexmorgan', photoDataUrl: '',
  },
  summary: 'Product designer with 8 years of experience turning complex workflows into simple, accessible products. Led design for a B2B platform used by **40,000 people**, cut onboarding time by 35 % and built a design system adopted by 6 teams.',
  experience: [
    { title: 'Senior Product Designer', org: 'Northwind Software', location: 'London', start: 'Mar 2021', end: 'Present', bullets: [
      'Led the redesign of the analytics dashboard, raising weekly active use by **28 %** within two quarters.',
      'Built and documented a design system with 120 components, adopted by 6 product teams.',
      'Ran 40+ usability sessions a year and turned the findings into a shared research library.',
    ] },
    { title: 'Product Designer', org: 'Brightlane', location: 'Manchester', start: 'Jun 2017', end: 'Feb 2021', bullets: [
      'Designed the mobile onboarding flow, cutting time to first value from 9 to 5 minutes.',
      'Worked with engineers to ship accessible components that meet WCAG 2.1 AA.',
    ] },
  ],
  education: [
    { title: 'BA (Hons) Interaction Design', org: 'University of Leeds', location: 'Leeds', start: '2013', end: '2016', bullets: ['First-class honours; thesis on accessible data visualisation.'] },
  ],
  skills: [['Figma', 5], ['User research', 5], ['Design systems', 5], ['Prototyping', 4], ['Accessibility (WCAG)', 4], ['HTML & CSS', 3]],
  languages: [['English', 'Native', 5], ['German', 'Professional (C1)', 4], ['Spanish', 'Conversational (B1)', 3]],
  certs: [['Certified Usability Analyst', 'Human Factors International', '2020']],
  letter: {
    recipient: 'Jordan Lee\nHead of Design\nContoso Ltd.\n1 King Street, London',
    subject: 'Application for the position of Lead Product Designer',
    body: 'I am writing to apply for the Lead Product Designer role at Contoso. For eight years I have helped teams turn complex workflows into products people enjoy using, most recently as Senior Product Designer at Northwind Software.\n\nAt Northwind I led the redesign of our analytics dashboard, which raised weekly active use by 28 %, and I built a design system that six teams now rely on. I would love to bring the same mix of research, craft and collaboration to Contoso.\n\nThank you for your time. I look forward to telling you more in a conversation.',
  },
};

const DE = {
  profile: {
    fullName: 'Alex Morgan', title: 'Senior Product Designer', email: 'alex.morgan@example.com', phone: '+49 30 1234567',
    location: 'Berlin', website: 'alexmorgan.design', linkedin: 'linkedin.com/in/alexmorgan', photoDataUrl: '',
  },
  summary: 'Product Designer mit 8 Jahren Erfahrung darin, komplexe Abläufe in einfache, barrierefreie Produkte zu verwandeln. Design-Leitung einer B2B-Plattform mit **40.000 Nutzer:innen**, Onboarding-Zeit um 35 % gesenkt, Designsystem für 6 Teams aufgebaut.',
  experience: [
    { title: 'Senior Product Designer', org: 'Northwind Software GmbH', location: 'Berlin', start: '03/2021', end: 'heute', bullets: [
      'Redesign des Analytics-Dashboards geleitet; wöchentliche Nutzung um **28 %** gesteigert.',
      'Designsystem mit 120 Komponenten aufgebaut und dokumentiert, genutzt von 6 Produktteams.',
      'Über 40 Usability-Tests pro Jahr durchgeführt und die Ergebnisse in einer Research-Bibliothek gebündelt.',
    ] },
    { title: 'Product Designer', org: 'Brightlane AG', location: 'Hamburg', start: '06/2017', end: '02/2021', bullets: [
      'Mobiles Onboarding neu gestaltet; Zeit bis zum ersten Erfolg von 9 auf 5 Minuten reduziert.',
      'Barrierefreie Komponenten nach WCAG 2.1 AA gemeinsam mit der Entwicklung umgesetzt.',
    ] },
  ],
  education: [
    { title: 'B.A. Interaction Design', org: 'Universität der Künste Berlin', location: 'Berlin', start: '2013', end: '2016', bullets: ['Abschluss mit Auszeichnung; Bachelorarbeit über barrierefreie Datenvisualisierung.'] },
  ],
  skills: [['Figma', 5], ['User Research', 5], ['Designsysteme', 5], ['Prototyping', 4], ['Barrierefreiheit (WCAG)', 4], ['HTML & CSS', 3]],
  languages: [['Deutsch', 'Muttersprache', 5], ['Englisch', 'Verhandlungssicher (C1)', 4], ['Spanisch', 'Gute Kenntnisse (B1)', 3]],
  certs: [['Certified Usability Analyst', 'Human Factors International', '2020']],
  letter: {
    recipient: 'Jordan Lee\nHead of Design\nContoso GmbH\nKönigstraße 1, 10115 Berlin',
    subject: 'Bewerbung als Lead Product Designer',
    body: 'mit großem Interesse habe ich Ihre Ausschreibung für die Position Lead Product Designer gelesen. Seit acht Jahren helfe ich Teams dabei, komplexe Abläufe in Produkte zu verwandeln, die Menschen gerne nutzen – zuletzt als Senior Product Designer bei Northwind Software.\n\nDort habe ich das Redesign unseres Analytics-Dashboards geleitet, das die wöchentliche Nutzung um 28 % gesteigert hat, und ein Designsystem aufgebaut, auf das sich heute sechs Teams verlassen. Diese Mischung aus Research, Handwerk und Zusammenarbeit möchte ich gerne bei Contoso einbringen.\n\nIch freue mich darauf, mich Ihnen in einem persönlichen Gespräch vorzustellen.',
  },
};

export function sampleData(templateId, kind = 'resume') {
  const S = LANG === 'de' ? DE : EN;
  const sameLang = LANG === 'de' || LANG === 'en';
  const title = key => (sameLang ? t(key) : key);
  const data = {
    version: 1, kind,
    profile: { ...S.profile },
    style: defaultStyle(templateId),
    meta: { lang: sameLang ? LANG : 'en', present: sameLang ? t('Present') : 'Present', contact: title('Contact') },
    sections: [],
  };
  if (kind === 'coverLetter') {
    data.letter = { ...blankLetter(), ...S.letter, greeting: LANG === 'de' ? 'Sehr geehrte Damen und Herren,' : 'Dear Jordan Lee,', closing: LANG === 'de' ? 'Mit freundlichen Grüßen' : 'Kind regards,' };
    return data;
  }
  data.sections = [
    newSection('summary', { title: title('Summary'), items: [newItem('summary', { text: S.summary })] }),
    newSection('experience', { title: title('Experience'), items: S.experience.map(e => newItem('experience', { ...e, bullets: [...e.bullets] })) }),
    newSection('education', { title: title('Education'), items: S.education.map(e => newItem('education', { ...e, bullets: [...e.bullets] })) }),
    newSection('skills', { title: title('Skills'), items: S.skills.map(([n, l]) => newItem('skills', { title: n, level: l })) }),
    newSection('languages', { title: title('Languages'), items: S.languages.map(([n, o, l]) => newItem('languages', { title: n, org: o, level: l })) }),
    newSection('certifications', { title: title('Certifications'), items: S.certs.map(([n, o, d]) => newItem('certifications', { title: n, org: o, end: d })) }),
  ];
  return data;
}
