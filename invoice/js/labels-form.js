// labels-form.js
// What the fields are called in the interface, by their address in the document.

import { t } from './i18n.js';
import { pt } from '../../shared/phone.js';

const PARTY = { name: 'Name', contact: 'Contact person', street: 'Street and number', line2: 'Address line 2', zip: 'Postcode', city: 'City', country: 'Country', email: 'E-mail', vatId: 'VAT ID', customerNo: 'Customer number', phone: 'Phone', web: 'Website', taxNo: 'Tax number', regNo: 'Register number', court: 'Register court', ceo: 'Management' };
const FIELDS = {
  seller: PARTY, buyer: PARTY,
  item: { name: 'Item or service', desc: 'Details (optional)', qty: 'Quantity', unit: 'Unit', price: 'Unit price', disc: 'Discount in %', vat: 'VAT', sku: 'Article number' },
  meta: { number: 'Number', date: 'Date', due: 'Due date', valid: 'Valid until', delivery: 'Date of supply', from: 'From', to: 'To', orderNo: 'Order number', contractNo: 'Contract number', buyerRef: 'Leitweg-ID or customer’s reference', refNo: 'Corrects invoice', refDate: 'Dated' },
  text: { intro: 'Introduction', terms: 'Terms', outro: 'Closing text' },
  pay: { iban: 'IBAN', bic: 'BIC', bank: 'Bank', holder: 'Account holder' },
};
export function fieldLabel(bind) {
  const part = bind.split('.'), name = FIELDS[part[0]]?.[part.at(-1)];
  return bind === 'text.title' ? pt('Title') : name ? t(name) : t('Edit text');
}
