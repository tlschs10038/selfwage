// Selfwage — pure calculation engine.
// Everything here is deterministic and side-effect free so it can be unit-tested.

import {
  roundMoney,
  addDaysISO,
  addMonthsISO,
  parseISODate,
  formatMonthKey,
  uid,
} from './format.js';

export const STATE_VERSION = 1;
export const STORAGE_KEY = 'selfwage.v1';

export function defaultPayAnchor(todayISO) {
  // The first day of next month, unless we are already on the 1st.
  const d = parseISODate(todayISO);
  if (!d) return todayISO;
  if (d.getDate() === 1) return todayISO;
  const n = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-01`;
}

export function emptyState(todayISO) {
  const now = new Date().toISOString();
  return {
    version: STATE_VERSION,
    profile: {
      businessName: '',
      ownerName: '',
      currency: 'USD',
      jurisdiction: 'US',
      taxRate: 25,
      costsRate: 12,
      cushionRate: 8,
      cushionTarget: 4000,
      payFrequency: 'monthly',
      payAmount: 3000,
      payAnchor: defaultPayAnchor(todayISO),
      createdAt: now,
      updatedAt: now,
    },
    invoices: [],
    ledger: [],
    deadlines: { done: {}, custom: [] },
    meta: { onboarded: false, sample: false },
  };
}

// ---------- rounding & rates ----------

export function normalizeRates(profile) {
  const clamp = (v) => Math.max(0, Math.min(100, Number.isFinite(Number(v)) ? Number(v) : 0));
  let tax = clamp(profile.taxRate);
  let costs = clamp(profile.costsRate);
  let cushion = clamp(profile.cushionRate);
  const sum = tax + costs + cushion;
  if (sum > 100) {
    const f = 100 / sum;
    tax *= f;
    costs *= f;
    cushion *= f;
  }
  return { tax, costs, cushion, owner: Math.max(0, 100 - tax - costs - cushion) };
}

export function ratesTotal(profile) {
  const clamp = (v) => Math.max(0, Math.min(100, Number.isFinite(Number(v)) ? Number(v) : 0));
  return clamp(profile.taxRate) + clamp(profile.costsRate) + clamp(profile.cushionRate);
}

/**
 * The Selfwage waterfall. A payment is split, in order, into:
 *   1. Tax reserve      — amount × taxRate
 *   2. Business costs   — amount × costsRate
 *   3. Cushion top-up   — amount × cushionRate, capped at the cushion target
 *   4. Yours            — whatever remains (including any capped cushion overflow)
 */
export function splitPayment({ amount, profile, cushionBalance = 0, currency }) {
  const cur = currency || profile.currency || 'USD';
  const a = roundMoney(Math.max(0, Number(amount) || 0), cur);
  const rates = normalizeRates(profile);
  const tax = roundMoney((a * rates.tax) / 100, cur);
  const costs = roundMoney((a * rates.costs) / 100, cur);
  const cushionShare = roundMoney((a * rates.cushion) / 100, cur);
  const target = roundMoney(Math.max(0, Number(profile.cushionTarget) || 0), cur);
  const gap = Math.max(0, roundMoney(target - roundMoney(cushionBalance, cur), cur));
  const cushion = Math.min(cushionShare, gap);
  const owner = roundMoney(a - tax - costs - cushion, cur);
  return {
    amount: a,
    tax,
    costs,
    cushion,
    owner,
    cushionShare,
    cushionCapped: cushion < cushionShare,
    cushionGapAfter: roundMoney(gap - cushion, cur),
    rates: { tax: rates.tax, costs: rates.costs, cushion: rates.cushion },
  };
}

// ---------- balances ----------

export function computeBalances(state) {
  const cur = state.profile.currency || 'USD';
  let tax = 0;
  let costs = 0;
  let cushion = 0;
  let owner = 0;
  let income = 0;
  let expenses = 0;
  let draws = 0;
  let taxPaid = 0;
  let incomeCount = 0;
  for (const e of state.ledger || []) {
    if (e.type === 'payment' && e.split) {
      tax += e.split.tax;
      costs += e.split.costs;
      cushion += e.split.cushion;
      owner += e.split.owner;
      income += e.amount;
      incomeCount += 1;
    } else if (e.type === 'expense') {
      costs -= e.amount;
      expenses += e.amount;
    } else if (e.type === 'draw') {
      owner -= e.amount;
      draws += e.amount;
    } else if (e.type === 'tax_payment') {
      tax -= e.amount;
      taxPaid += e.amount;
    }
  }
  return {
    tax: roundMoney(tax, cur),
    costs: roundMoney(costs, cur),
    cushion: roundMoney(cushion, cur),
    owner: roundMoney(owner, cur),
    totals: {
      income: roundMoney(income, cur),
      expenses: roundMoney(expenses, cur),
      draws: roundMoney(draws, cur),
      taxPaid: roundMoney(taxPaid, cur),
      incomeCount,
    },
  };
}

// ---------- paydays ----------

export function stepPayday(iso, frequency) {
  if (frequency === 'weekly') return addDaysISO(iso, 7);
  if (frequency === 'biweekly') return addDaysISO(iso, 14);
  return addMonthsISO(iso, 1);
}

export function nextPaydayOnOrAfter(anchorISO, frequency, fromISO) {
  if (!anchorISO) return fromISO;
  let cur = anchorISO;
  let guard = 0;
  while (cur < fromISO && guard < 5000) {
    cur = stepPayday(cur, frequency);
    guard += 1;
  }
  return cur;
}

export function paydayAt(anchorISO, frequency, fromISO, index) {
  let cur = nextPaydayOnOrAfter(anchorISO, frequency, fromISO);
  for (let i = 0; i < index; i += 1) cur = stepPayday(cur, frequency);
  return cur;
}

/**
 * How long can the owner keep paying themselves the target paycheck from the
 * money already earned and set aside as "Yours"?
 */
export function paydayRunway({ ownerBalance, payAmount, anchorISO, frequency, todayISO }) {
  const balance = Math.max(0, Number(ownerBalance) || 0);
  const amount = Math.max(0, Number(payAmount) || 0);
  const next = nextPaydayOnOrAfter(anchorISO, frequency, todayISO);
  const fundedCount = amount > 0 ? Math.floor(balance / amount + 1e-9) : 0;
  let fundedThrough = null;
  if (fundedCount > 0) {
    fundedThrough = next;
    for (let i = 1; i < fundedCount; i += 1) fundedThrough = stepPayday(fundedThrough, frequency);
  }
  const shortfall = fundedCount === 0 ? roundMoney(Math.max(0, amount - balance), 'USD') : 0;
  const progress = amount > 0 ? Math.min(1, Math.max(0, balance / amount)) : 0;
  return { next, fundedCount, fundedThrough, shortfall, progress, amount };
}

// ---------- invoices ----------

export function invoiceSubtotal(invoice, currency = 'USD') {
  let sum = 0;
  for (const it of invoice.items || []) {
    const qty = Number.isFinite(Number(it.qty)) ? Number(it.qty) : 0;
    const rate = Number.isFinite(Number(it.rate)) ? Number(it.rate) : 0;
    sum += roundMoney(qty * rate, currency);
  }
  return roundMoney(sum, currency);
}

export function invoiceViewStatus(invoice, todayISO) {
  if (invoice.status === 'paid') return 'paid';
  if (invoice.status === 'draft') return 'draft';
  if (invoice.dueDate && invoice.dueDate < todayISO) return 'overdue';
  return 'sent';
}

export function nextInvoiceNumber(state, year) {
  let max = 0;
  for (const inv of state.invoices || []) {
    const m = /(\d+)\s*$/.exec(inv.number || '');
    if (m) max = Math.max(max, Number(m[1]));
  }
  const y = year || new Date().getFullYear();
  return `INV-${y}-${String(max + 1).padStart(3, '0')}`;
}

export function invoicesSummary(state, todayISO) {
  const cur = state.profile.currency || 'USD';
  const s = { outstanding: 0, outstandingCount: 0, overdue: 0, overdueCount: 0, paidTotal: 0, paidCount: 0, draftCount: 0 };
  for (const inv of state.invoices || []) {
    const status = invoiceViewStatus(inv, todayISO);
    const total = invoiceSubtotal(inv, cur);
    if (status === 'draft') s.draftCount += 1;
    if (status === 'sent' || status === 'overdue') {
      s.outstanding = roundMoney(s.outstanding + total, cur);
      s.outstandingCount += 1;
    }
    if (status === 'overdue') {
      s.overdue = roundMoney(s.overdue + total, cur);
      s.overdueCount += 1;
    }
    if (status === 'paid') {
      s.paidTotal = roundMoney(s.paidTotal + total, cur);
      s.paidCount += 1;
    }
  }
  return s;
}

// ---------- reporting ----------

export function monthlySeries(state, months = 6, todayISO) {
  const cur = state.profile.currency || 'USD';
  const today = parseISODate(todayISO) || new Date();
  const arr = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    arr.push({ key, label: formatMonthKey(key), income: 0, owner: 0, expenses: 0, draws: 0 });
  }
  const map = Object.fromEntries(arr.map((a) => [a.key, a]));
  for (const e of state.ledger || []) {
    const key = (e.date || '').slice(0, 7);
    const row = map[key];
    if (!row) continue;
    if (e.type === 'payment' && e.split) {
      row.income += e.amount;
      row.owner += e.split.owner;
    } else if (e.type === 'expense') {
      row.expenses += e.amount;
    } else if (e.type === 'draw') {
      row.draws += e.amount;
    }
  }
  return arr.map((r) => ({
    ...r,
    income: roundMoney(r.income, cur),
    owner: roundMoney(r.owner, cur),
    expenses: roundMoney(r.expenses, cur),
    draws: roundMoney(r.draws, cur),
  }));
}

export function ledgerSorted(state) {
  return [...(state.ledger || [])].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ledgerToCSV(state) {
  const rows = [['date', 'type', 'description', 'amount', 'tax_reserve', 'business_costs', 'cushion', 'yours']];
  for (const e of ledgerSorted(state).slice().reverse()) {
    if (e.type === 'payment' && e.split) {
      rows.push([e.date, 'payment', e.memo || '', e.amount, e.split.tax, e.split.costs, e.split.cushion, e.split.owner]);
    } else if (e.type === 'expense') {
      rows.push([e.date, 'expense', `${e.memo || ''}${e.category ? ` [${e.category}]` : ''}`, -e.amount, '', '', '', '']);
    } else if (e.type === 'draw') {
      rows.push([e.date, 'owner_draw', e.memo || '', -e.amount, '', '', '', '']);
    } else if (e.type === 'tax_payment') {
      rows.push([e.date, 'tax_payment', e.memo || '', -e.amount, -e.amount, '', '', '']);
    }
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

// ---------- .ics calendar export ----------

function icsEscape(s) {
  return String(s == null ? '' : s)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function icsDate(iso) {
  return iso.replace(/-/g, '');
}

export function buildICS(deadlines, calendarName = 'Selfwage deadlines') {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Selfwage//Deadlines//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${icsEscape(calendarName)}`,
  ];
  for (const d of deadlines) {
    const end = addDaysISO(d.date, 1);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${icsEscape(d.key)}@selfwage.app`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(d.date)}`,
      `DTEND;VALUE=DATE:${icsDate(end)}`,
      `SUMMARY:${icsEscape(d.title)}`,
      `DESCRIPTION:${icsEscape(d.detail || '')}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-P3D',
      `DESCRIPTION:${icsEscape(d.title)}`,
      'END:VALARM',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

// ---------- import / validation ----------

export function validateImportedState(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['The file is not a Selfwage backup.'] };
  if (raw.version !== STATE_VERSION) errors.push(`Unsupported backup version (expected ${STATE_VERSION}).`);
  if (!raw.profile || typeof raw.profile !== 'object') errors.push('Missing business profile.');
  if (!Array.isArray(raw.invoices)) errors.push('Missing invoices list.');
  if (!Array.isArray(raw.ledger)) errors.push('Missing ledger list.');
  if (errors.length) return { ok: false, errors };

  const p = raw.profile;
  const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
  const profile = {
    businessName: String(p.businessName || ''),
    ownerName: String(p.ownerName || ''),
    currency: typeof p.currency === 'string' ? p.currency : 'USD',
    jurisdiction: typeof p.jurisdiction === 'string' ? p.jurisdiction : 'US',
    taxRate: Math.max(0, Math.min(100, num(p.taxRate, 0))),
    costsRate: Math.max(0, Math.min(100, num(p.costsRate, 0))),
    cushionRate: Math.max(0, Math.min(100, num(p.cushionRate, 0))),
    cushionTarget: Math.max(0, num(p.cushionTarget, 0)),
    payFrequency: ['weekly', 'biweekly', 'monthly'].includes(p.payFrequency) ? p.payFrequency : 'monthly',
    payAmount: Math.max(0, num(p.payAmount, 0)),
    payAnchor: typeof p.payAnchor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.payAnchor) ? p.payAnchor : defaultPayAnchor(new Date().toISOString().slice(0, 10)),
    createdAt: p.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const invoices = raw.invoices
    .filter((inv) => inv && typeof inv === 'object')
    .map((inv) => ({
      id: String(inv.id || uid('inv')),
      number: String(inv.number || 'INV-000'),
      clientName: String(inv.clientName || ''),
      clientEmail: String(inv.clientEmail || ''),
      issueDate: String(inv.issueDate || ''),
      dueDate: String(inv.dueDate || ''),
      items: Array.isArray(inv.items)
        ? inv.items.map((it) => ({ desc: String(it.desc || ''), qty: num(it.qty, 0), rate: num(it.rate, 0) }))
        : [],
      notes: String(inv.notes || ''),
      status: ['draft', 'sent', 'paid'].includes(inv.status) ? inv.status : 'draft',
      paidAt: inv.paidAt || null,
      createdAt: inv.createdAt || new Date().toISOString(),
      updatedAt: inv.updatedAt || new Date().toISOString(),
    }));

  const ledger = raw.ledger
    .filter((e) => e && typeof e === 'object' && ['payment', 'expense', 'draw', 'tax_payment'].includes(e.type))
    .map((e) => {
      const base = {
        id: String(e.id || uid('txn')),
        type: e.type,
        date: String(e.date || ''),
        amount: roundMoney(num(e.amount, 0), profile.currency),
        memo: String(e.memo || ''),
        createdAt: e.createdAt || new Date().toISOString(),
      };
      if (e.type === 'payment') {
        const sp = e.split || {};
        base.invoiceId = e.invoiceId || null;
        base.split = {
          tax: num(sp.tax, 0),
          costs: num(sp.costs, 0),
          cushion: num(sp.cushion, 0),
          owner: num(sp.owner, 0),
          rates: sp.rates || { tax: profile.taxRate, costs: profile.costsRate, cushion: profile.cushionRate },
        };
      }
      if (e.type === 'expense') base.category = String(e.category || 'Other');
      if (e.type === 'tax_payment') base.deadlineKey = e.deadlineKey || null;
      return base;
    });

  const deadlines = {
    done: raw.deadlines && raw.deadlines.done && typeof raw.deadlines.done === 'object' ? raw.deadlines.done : {},
    custom: raw.deadlines && Array.isArray(raw.deadlines.custom)
      ? raw.deadlines.custom
          .filter((c) => c && c.date && /^\d{4}-\d{2}-\d{2}$/.test(c.date))
          .map((c) => ({ id: String(c.id || uid('dl')), title: String(c.title || 'Deadline'), date: c.date, note: String(c.note || '') }))
      : [],
  };

  return {
    ok: true,
    state: {
      version: STATE_VERSION,
      profile,
      invoices,
      ledger,
      deadlines,
      meta: { onboarded: true, sample: false },
    },
  };
}
