// formats.js
// Page sizes. Print sizes in mm, screen sizes in pixels.

import { MM } from './doc.js';

// id: [group, name, w, h, unit]
const F = {
  post: ['social', 'Instagram post', 1080, 1350, 'px'], square: ['social', 'Square post', 1080, 1080, 'px'], story: ['social', 'Story or reel', 1080, 1920, 'px'], fbpost: ['social', 'Facebook post', 1200, 630, 'px'], fbcover: ['social', 'Facebook cover', 1640, 624, 'px'],
  liposts: ['social', 'LinkedIn post', 1200, 1200, 'px'], libanner: ['social', 'LinkedIn banner', 1584, 396, 'px'], thumb: ['social', 'YouTube thumbnail', 1280, 720, 'px'], ytbanner: ['social', 'YouTube banner', 2560, 1440, 'px'], pin: ['social', 'Pinterest pin', 1000, 1500, 'px'], xheader: ['social', 'X header', 1500, 500, 'px'], podcast: ['social', 'Podcast cover', 3000, 3000, 'px'],
  a5: ['print', 'Flyer A5', 148, 210, 'mm'], a6: ['print', 'Flyer A6', 105, 148, 'mm'], dl: ['print', 'Flyer DIN long', 99, 210, 'mm'], a4: ['print', 'Poster A4', 210, 297, 'mm'], a3: ['print', 'Poster A3', 297, 420, 'mm'], a2: ['print', 'Poster A2', 420, 594, 'mm'], letter: ['print', 'US Letter', 215.9, 279.4, 'mm'], tabloid: ['print', 'US Tabloid', 279.4, 431.8, 'mm'],
  card: ['cards', 'Business card', 85, 55, 'mm'], uscard: ['cards', 'US business card', 88.9, 50.8, 'mm'], invite: ['cards', 'Invitation A6', 105, 148, 'mm'], sqcard: ['cards', 'Square card', 148, 148, 'mm'], postcard: ['cards', 'Postcard', 148, 105, 'mm'], voucher: ['cards', 'Gift voucher', 210, 99, 'mm'], ticket: ['cards', 'Ticket', 150, 60, 'mm'], badge: ['cards', 'Name badge', 90, 55, 'mm'], bookmark: ['cards', 'Bookmark', 50, 180, 'mm'], label: ['cards', 'Label', 90, 65, 'mm'], sticker: ['cards', 'Round sticker', 60, 60, 'mm'],
  cert: ['office', 'Certificate A4', 297, 210, 'mm'], menu: ['office', 'Menu A4', 210, 297, 'mm'], letterhead: ['office', 'Letterhead A4', 210, 297, 'mm'], cal: ['office', 'Calendar A4', 210, 297, 'mm'], calwide: ['office', 'Calendar A4 landscape', 297, 210, 'mm'],
};
export const FORMAT_GROUPS = [['social', 'Social media'], ['print', 'Flyers and posters'], ['cards', 'Cards and small things'], ['office', 'Certificates, menus and more']];
export const FORMATS = Object.entries(F).map(([id, [group, name, w, h, unit]]) => ({ id, group, name, w, h, unit }));
export const format = id => FORMATS.find(f => f.id === id);
export const toUnits = (v, unit) => (unit === 'mm' ? v * MM : unit === 'in' ? v * 96 : v);
export const fromUnits = (v, unit) => (unit === 'mm' ? v / MM : unit === 'in' ? v / 96 : v);
export const sizeText = (w, h, unit) => `${[w, h].map(v => +fromUnits(v, unit).toFixed(unit === 'px' ? 0 : unit === 'in' ? 2 : 1)).join(' × ')} ${unit}`;
