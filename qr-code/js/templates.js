// templates.js
// Styled presets. A template changes the look (style, frame, error correction).
import { t } from './i18n.js';

// Type-specific ones (Wi-Fi, vCard, event) also switch the content type while nothing has been typed yet.

export const TEMPLATES = [
  { id: 'classic', name: 'Classic Print', desc: 'Black squares on white, best for any printer',
    ecc: 'M',
    style: { moduleShape: 'square', finderOuter: 'square', finderInner: 'square', fgColor: '#000000', fgGradient: { enabled: false }, bgColor: '#ffffff', transparentBg: false, quietZone: 4 },
    frame: { style: 'none' } },
  { id: 'rounded', name: 'Rounded Brand', desc: 'Soft rounded modules in your brand colour',
    style: { moduleShape: 'rounded', finderOuter: 'rounded', finderInner: 'rounded', fgColor: '#0e7490', fgGradient: { enabled: false }, bgColor: '#ffffff', transparentBg: false, quietZone: 3 },
    frame: { style: 'card', labelText: 'SCAN ME', frameColor: '#0e7490', labelColor: '#ffffff' } },
  { id: 'wifi', name: 'Wi-Fi Guest Card', desc: 'Network code with a "Scan to join" banner', type: 'wifi',
    style: { moduleShape: 'rounded', finderOuter: 'rounded', finderInner: 'circle', fgColor: '#1e293b', fgGradient: { enabled: false }, bgColor: '#ffffff', transparentBg: false, quietZone: 3 },
    frame: { style: 'bottom-banner', labelText: 'SCAN TO JOIN WI-FI', frameColor: '#1e293b', labelColor: '#ffffff' } },
  { id: 'vcard', name: 'Business vCard', desc: 'Contact card in a calm navy, for business cards', type: 'vcard',
    ecc: 'Q',
    style: { moduleShape: 'classy', finderOuter: 'rounded', finderInner: 'square', fgColor: '#1e3a8a', fgGradient: { enabled: false }, bgColor: '#ffffff', transparentBg: false, quietZone: 3 },
    frame: { style: 'none' } },
  { id: 'pay', name: 'Payment Slip', desc: 'Plain code for invoices with a "Scan to pay" line', type: 'pay',
    ecc: 'M',
    style: { moduleShape: 'square', finderOuter: 'square', finderInner: 'square', fgColor: '#111827', fgGradient: { enabled: false }, bgColor: '#ffffff', transparentBg: false, quietZone: 4 },
    frame: { style: 'bottom-banner', labelText: 'SCAN TO PAY', frameColor: '#111827', labelColor: '#ffffff' } },
  { id: 'chat', name: 'Chat Bubble', desc: 'Green dots with a badge for messages', type: 'whatsapp',
    style: { moduleShape: 'dots', finderOuter: 'rounded', finderInner: 'circle', fgColor: '#166534', fgGradient: { enabled: false }, bgColor: '#ffffff', transparentBg: false, quietZone: 3 },
    frame: { style: 'badge', labelText: 'WRITE TO US', frameColor: '#166534', labelColor: '#ffffff' } },
  { id: 'menu', name: 'Restaurant Menu', desc: 'Warm dots with a MENU banner for tables', type: 'url',
    style: { moduleShape: 'dots', finderOuter: 'rounded', finderInner: 'circle', fgColor: '#7c2d12', fgGradient: { enabled: false }, bgColor: '#fffbeb', transparentBg: false, quietZone: 3 },
    frame: { style: 'top-banner', labelText: 'MENU', frameColor: '#7c2d12', labelColor: '#fffbeb' } },
  { id: 'event', name: 'Event Pass', desc: 'Calendar entry with a speech-bubble badge', type: 'event',
    style: { moduleShape: 'rounded', finderOuter: 'circle', finderInner: 'circle', fgColor: '#6d28d9', fgGradient: { enabled: false }, bgColor: '#ffffff', transparentBg: false, quietZone: 3 },
    frame: { style: 'badge', labelText: 'ADD TO CALENDAR', frameColor: '#6d28d9', labelColor: '#ffffff' } },
  { id: 'dark', name: 'Dark Mode', desc: 'Light modules on a dark background',
    style: { moduleShape: 'rounded', finderOuter: 'rounded', finderInner: 'rounded', fgColor: '#e2e8f0', fgGradient: { enabled: false }, bgColor: '#0f172a', transparentBg: false, quietZone: 4 },
    frame: { style: 'none' } },
  { id: 'gradient', name: 'Gradient Badge', desc: 'Cyan to violet gradient with a SCAN ME badge',
    ecc: 'Q',
    style: { moduleShape: 'dots', finderOuter: 'rounded', finderInner: 'rounded', fgColor: '#0e7490', fgGradient: { enabled: true, color2: '#7c3aed', angle: 45 }, bgColor: '#ffffff', transparentBg: false, quietZone: 3 },
    frame: { style: 'badge', labelText: 'SCAN ME', frameColor: '#7c3aed', labelColor: '#ffffff' } },
];

/** Sample content shown in template previews and used for new codes of a type. */
export const SAMPLES = {
  url: { url: 'https://editor-free.com' },
  wifi: { ssid: 'Guest Wi-Fi', password: 'welcome2026', encryption: 'WPA', hidden: false },
  vcard: { firstName: 'Alex', lastName: 'Morgan', org: 'Example Ltd', title: 'Designer', phone: '+44 20 7946 0000', email: 'alex@example.com', url: 'example.com', address: '' },
  event: { title: 'Launch party', start: '2027-03-12T19:00', end: '2027-03-12T23:00', allDay: false, location: 'Main Hall', description: '' },
};

/** Apply a template to a document's look (call inside doc.change). */
export function applyTemplateTo(doc, tpl) {
  const s = tpl.style;
  doc.style = { ...doc.style, ...s, fgGradient: { ...doc.style.fgGradient, ...s.fgGradient }, sizePx: doc.style.sizePx };
  doc.frame = { ...doc.frame, ...tpl.frame };
  if (tpl.frame.labelText) doc.frame.labelText = t(tpl.frame.labelText);
  if (tpl.ecc) doc.ecc = tpl.ecc;
  if (doc.logo.dataUrl && doc.ecc !== 'H') doc.ecc = 'H';
  const empty = Object.entries(doc.fields).every(([k, v]) => k === 'system' || v === '' || v === false || v == null);
  if (tpl.type && tpl.type !== doc.payloadType && empty) doc.setType(tpl.type);
}
