// Selfwage — sample studio data for the one-click demo.
// Dates are generated relative to "today" so the demo always looks current.

import { addDaysISO, parseISODate, roundMoney, uid } from './format.js';
import { splitPayment, STATE_VERSION } from './engine.js';

export function buildSampleState(todayISO) {
  const t = todayISO;
  const cur = 'USD';
  const d = parseISODate(t);
  const payAnchor = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-25`;
  const now = new Date().toISOString();

  const profile = {
    businessName: 'Mira Chen Design',
    ownerName: 'Mira Chen',
    currency: cur,
    jurisdiction: 'US',
    taxRate: 25,
    costsRate: 12,
    cushionRate: 8,
    cushionTarget: 6000,
    payFrequency: 'monthly',
    payAmount: 2600,
    payAnchor,
    createdAt: now,
    updatedAt: now,
  };

  const inv = (suffix, clientName, clientEmail, issueOffset, dueOffset, items, notes, status, paidOffset, yearFromOffset) => {
    const issueDate = addDaysISO(t, issueOffset);
    const y = yearFromOffset != null ? yearFromOffset : Number(issueDate.slice(0, 4));
    return {
      id: `inv_sample_${suffix}`,
      number: `INV-${y}-${String(Number(suffix)).padStart(3, '0')}`,
      clientName,
      clientEmail,
      issueDate,
      dueDate: addDaysISO(t, dueOffset),
      items,
      notes,
      status,
      paidAt: paidOffset != null ? addDaysISO(t, paidOffset) : null,
      createdAt: `${issueDate}T09:00:00.000Z`,
      updatedAt: now,
    };
  };

  const invoices = [
    inv('12', 'Meridian Health', 'ap@meridianhealth.example', -52, -37, [{ desc: 'Patient portal redesign — phase 1', qty: 1, rate: 4800 }], 'Thank you for the kickoff workshop. Bank details are on the invoice footer.', 'paid', -49),
    inv('13', 'Halcyon Coffee Co.', 'maya@halcyoncoffee.example', -36, -21, [{ desc: 'Brand identity sprint — 50% deposit', qty: 1, rate: 1900 }], 'Deposit for the two-week identity sprint. Second half invoiced on delivery.', 'paid', -31),
    inv('14', 'Halcyon Coffee Co.', 'maya@halcyoncoffee.example', -24, -9, [{ desc: 'Brand identity sprint — final', qty: 1, rate: 3800 }], 'Final payment. Includes logo suite, packaging layouts and a two-page usage guide.', 'paid', -16),
    inv('15', 'Northline Studio', 'hello@northline.example', -18, -3, [{ desc: 'Packaging illustration set', qty: 3, rate: 800 }], 'Three original illustrations, delivered as layered source files.', 'paid', -4),
    inv('16', 'Juniper Books', 'sam@juniperbooks.example', -9, 5, [
      { desc: 'Shopify storefront design', qty: 1, rate: 3400 },
      { desc: 'Product photography direction', qty: 1, rate: 800 },
    ], 'Net 14 from issue date. 50% is due on approval of the homepage design.', 'sent', null),
    inv('17', 'Orchard & Co.', 'accounts@orchardco.example', -18, -4, [{ desc: 'December design retainer', qty: 1, rate: 1600 }], 'Monthly retainer — 20 hours of design time.', 'sent', null),
    inv('18', 'Field Notes Co.', 'lea@fieldnotes.example', 0, 14, [{ desc: 'Editorial layout system', qty: 1, rate: 2800 }], 'Draft scope: cover system, two spread templates and a handoff guide.', 'draft', null),
  ];

  // Ledger — payments are processed in date order so the cushion top-up is right.
  const ledger = [];
  let cushionBalance = 0;

  const addPayment = (dateISO, amount, memo, invoiceId) => {
    const split = splitPayment({ amount, profile, cushionBalance, currency: cur });
    cushionBalance = roundMoney(cushionBalance + split.cushion, cur);
    ledger.push({
      id: uid('txn'),
      type: 'payment',
      date: dateISO,
      amount: split.amount,
      memo,
      invoiceId,
      split: { tax: split.tax, costs: split.costs, cushion: split.cushion, owner: split.owner, rates: split.rates },
      createdAt: `${dateISO}T16:20:00.000Z`,
    });
  };

  addPayment(addDaysISO(t, -49), 4800, 'Meridian Health — INV-012', 'inv_sample_12');
  addPayment(addDaysISO(t, -31), 1900, 'Halcyon Coffee Co. — INV-013', 'inv_sample_13');
  addPayment(addDaysISO(t, -16), 3800, 'Halcyon Coffee Co. — INV-014', 'inv_sample_14');
  addPayment(addDaysISO(t, -4), 2400, 'Northline Studio — INV-015', 'inv_sample_15');

  ledger.push(
    { id: uid('txn'), type: 'expense', date: addDaysISO(t, -18), amount: 220, memo: 'Coworking desk', category: 'Workspace', createdAt: `${addDaysISO(t, -18)}T10:00:00.000Z` },
    { id: uid('txn'), type: 'expense', date: addDaysISO(t, -16), amount: 59.99, memo: 'Adobe Creative Cloud', category: 'Software', createdAt: `${addDaysISO(t, -16)}T10:05:00.000Z` },
    { id: uid('txn'), type: 'expense', date: addDaysISO(t, -9), amount: 180, memo: 'Font licence (Söhne)', category: 'Software', createdAt: `${addDaysISO(t, -9)}T11:30:00.000Z` },
    { id: uid('txn'), type: 'draw', date: addDaysISO(t, -24), amount: 1800, memo: 'Owner paycheck — November', createdAt: `${addDaysISO(t, -24)}T09:00:00.000Z` }
  );

  // Keep ledger ordered by date ascending for readability in exports.
  ledger.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  return {
    version: STATE_VERSION,
    profile,
    invoices,
    ledger,
    deadlines: { done: {}, custom: [] },
    meta: { onboarded: true, sample: true },
  };
}
