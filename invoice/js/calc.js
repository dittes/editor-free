// calc.js
// All amounts of a document. Money is calculated in whole cents with integer
// arithmetic and rounded the way EN 16931 asks for: every line, every discount and
// every VAT group on its own, half away from zero. The page, the PDF and the
// e-invoice all use these numbers, so they can never differ.

const SCALE = 1000000;
const big = n => BigInt(Math.round((Number(n) || 0) * SCALE));

/** a / b rounded half away from zero. */
function div(a, b) {
  const neg = (a < 0n) !== (b < 0n);
  const x = a < 0n ? -a : a, y = b < 0n ? -b : b;
  const q = (2n * x + y) / (2n * y);
  return neg ? -q : q;
}

/** quantity × price in cents. */
export const times = (qty, price) => Number(div(big(qty) * big(price), 10000000000n));
/** percent of an amount in cents, in cents. */
export const percent = (cents, pct) => Number(div(BigInt(cents) * big(pct), 100000000n));
export const toCents = n => Number(div(big(n), 10000n));

/** How a sale is taxed. Codes are those of EN 16931 (UNTDID 5305) and the VATEX list. */
export const TAX_MODES = {
  standard: { cat: null },
  small: { cat: 'E' },                                 // small business, § 19 UStG
  reverse: { cat: 'AE', code: 'VATEX-EU-AE' },          // reverse charge
  intra: { cat: 'K', code: 'VATEX-EU-IC' },             // supply within the EU
  export: { cat: 'G', code: 'VATEX-EU-G' },             // export outside the EU
  exempt: { cat: 'E' },                                // other exemption, with a reason
};

export function taxOf(data, rate) {
  const m = TAX_MODES[data.taxMode] || TAX_MODES.standard;
  if (m.cat) return { cat: m.cat, rate: 0 };
  const r = Math.max(0, Number(rate) || 0);
  return { cat: r > 0 ? 'S' : 'Z', rate: r };
}

export function totals(data) {
  const groups = new Map();
  const group = tax => {
    const key = `${tax.cat}|${tax.rate}`;
    if (!groups.has(key)) groups.set(key, { ...tax, lines: 0, discount: 0, shipping: 0, basis: 0, tax: 0 });
    return groups.get(key);
  };
  const lines = data.items.map(it => {
    const gross = times(it.qty, it.price);
    const discount = percent(gross, it.disc);
    const tax = taxOf(data, it.vat);
    const net = gross - discount;
    group(tax).lines += net;
    return { id: it.id, gross, discount, net, ...tax };
  });
  const lineSum = lines.reduce((s, l) => s + l.net, 0);

  // A discount on the whole document is split over the VAT groups
  const d = data.discount;
  if (d.value) {
    const list = [...groups.values()];
    if (d.type === 'amount') {
      const total = toCents(d.value);
      let left = total;
      for (const g of list) { g.discount = lineSum ? Number(div(BigInt(total) * BigInt(g.lines), BigInt(lineSum))) : 0; left -= g.discount; }
      const biggest = list.reduce((a, g) => (!a || Math.abs(g.lines) > Math.abs(a.lines) ? g : a), null);
      if (biggest) biggest.discount += left;
    } else for (const g of list) g.discount = percent(g.lines, d.value);
  }
  if (data.shipping.amount) group(taxOf(data, data.shipping.vat)).shipping += toCents(data.shipping.amount);

  let discount = 0, shipping = 0, net = 0, vat = 0;
  const taxes = [...groups.values()].sort((a, b) => b.rate - a.rate);
  for (const g of taxes) {
    g.basis = g.lines - g.discount + g.shipping;
    g.tax = percent(g.basis, g.rate);
    discount += g.discount; shipping += g.shipping; net += g.basis; vat += g.tax;
  }
  const gross = net + vat, paid = toCents(data.paid);
  return { lines, taxes, lineSum, discount, shipping, net, vat, gross, paid, due: gross - paid };
}
