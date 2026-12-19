// Selfwage — jurisdiction presets and tax-deadline rules.
//
// Every date below is generated from the published statutory rule for each
// jurisdiction and shifted to the next business day where the tax authority
// allows it. Deadlines are general planning dates, not tax advice. Sources are
// listed per jurisdiction and shown in the app's Deadlines page.
//
// Last reviewed: 2026-12-19.

import { parseISODate, toISODate } from './format.js';

// ---------- calendar helpers ----------

function ymd(y, m, d) {
  return toISODate(new Date(y, m - 1, d));
}

function dow(iso) {
  const d = parseISODate(iso);
  return d ? d.getDay() : 0; // 0 = Sunday
}

function isWeekend(iso) {
  const w = dow(iso);
  return w === 0 || w === 6;
}

function shiftDays(iso, delta) {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + delta);
  return toISODate(d);
}

function nthWeekday(y, month, weekday, n) {
  // weekday: 0=Sun..6=Sat, n: 1-based
  const first = new Date(y, month - 1, 1);
  const offset = (weekday - first.getDay() + 7) % 7;
  return new Date(y, month - 1, 1 + offset + (n - 1) * 7);
}

function lastWeekday(y, month, weekday) {
  const last = new Date(y, month, 0); // last day of `month`
  const offset = (last.getDay() - weekday + 7) % 7;
  return new Date(y, month - 1, last.getDate() - offset);
}

function observedFixed(y, month, day) {
  // US-style observation: Saturday -> Friday before, Sunday -> Monday after
  const iso = ymd(y, month, day);
  const w = dow(iso);
  if (w === 6) return shiftDays(iso, -1);
  if (w === 0) return shiftDays(iso, 1);
  return iso;
}

function usHolidays(y) {
  const set = new Set();
  set.add(observedFixed(y, 1, 1));
  set.add(observedFixed(y + 1, 1, 1));
  if (dow(ymd(y, 1, 1)) === 6) set.add(ymd(y - 1, 12, 31)); // Jan 1 observed the Friday before
  set.add(toISODate(nthWeekday(y, 1, 1, 3))); // MLK Day
  set.add(toISODate(nthWeekday(y, 2, 1, 3))); // Washington's Birthday
  set.add(toISODate(lastWeekday(y, 5, 1))); // Memorial Day
  set.add(observedFixed(y, 6, 19)); // Juneteenth
  set.add(observedFixed(y, 7, 4)); // Independence Day
  set.add(toISODate(nthWeekday(y, 9, 1, 1))); // Labor Day
  set.add(toISODate(nthWeekday(y, 10, 1, 2))); // Columbus Day
  set.add(observedFixed(y, 11, 11)); // Veterans Day
  set.add(toISODate(nthWeekday(y, 11, 4, 4))); // Thanksgiving
  set.add(observedFixed(y, 12, 25)); // Christmas
  set.add(observedFixed(y, 4, 16)); // DC Emancipation Day (counts for federal filing deadlines)
  return set;
}

let _usHolidayCache = {};
function isUsHoliday(iso) {
  const y = Number(iso.slice(0, 4));
  for (const yy of [y - 1, y, y + 1]) {
    if (!_usHolidayCache[yy]) _usHolidayCache[yy] = usHolidays(yy);
    if (_usHolidayCache[yy].has(iso)) return true;
  }
  return false;
}

const KR_FIXED_HOLIDAYS = ['01-01', '03-01', '05-05', '06-06', '08-15', '10-03', '10-09', '12-25'];
function isKrHoliday(iso) {
  const mmdd = iso.slice(5);
  if (KR_FIXED_HOLIDAYS.includes(mmdd)) return true;
  // Lunar holidays (Seollal, Buddha's Birthday, Chuseok) move every year and are
  // not embedded here; none of the four core filing deadlines falls on them.
  return false;
}

const CA_FIXED_HOLIDAYS = ['01-01', '07-01', '12-25', '12-26'];
function victoriaDay(y) {
  // Monday preceding May 25.
  const d = new Date(y, 4, 24);
  const offset = (d.getDay() - 1 + 7) % 7;
  d.setDate(24 - offset);
  return toISODate(d);
}
function isCaHoliday(iso) {
  const y = Number(iso.slice(0, 4));
  const mmdd = iso.slice(5);
  if (CA_FIXED_HOLIDAYS.includes(mmdd)) return true;
  if (iso === toISODate(nthWeekday(y, 9, 1, 1))) return true; // Labour Day
  if (iso === toISODate(nthWeekday(y, 10, 1, 2))) return true; // Thanksgiving
  if (iso === victoriaDay(y)) return true;
  return false;
}

const AU_FIXED_HOLIDAYS = ['01-01', '01-26', '04-25', '12-25', '12-26'];
function isAuHoliday(iso) {
  return AU_FIXED_HOLIDAYS.includes(iso.slice(5));
}

function shiftToBusinessDay(iso, isHoliday) {
  let cur = iso;
  let guard = 0;
  while ((isWeekend(cur) || isHoliday(cur)) && guard < 10) {
    cur = shiftDays(cur, 1);
    guard += 1;
  }
  return cur;
}

function ukNote(iso) {
  if (!isWeekend(iso)) return '';
  const wd = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dow(iso)];
  return ` This date falls on a ${wd}: HMRC asks that bank-transfer payments reach it by the last working day before; Faster Payments and card payments can be made up to the deadline.`;
}

// ---------- jurisdiction definitions ----------

export const JURISDICTIONS = {
  US: {
    code: 'US',
    name: 'United States',
    short: 'US federal',
    currency: 'USD',
    rates: { taxRate: 25, costsRate: 12, cushionRate: 8 },
    rateNote:
      'Starts at 25%: self-employment tax (15.3%) plus a federal income-tax estimate. Add state tax if your state charges income tax.',
    sources: [
      { label: 'IRS — When are quarterly estimated tax payments due?', url: 'https://www.irs.gov/faqs/estimated-tax/individuals/individuals-2' },
      { label: 'IRS — Form 1040-ES', url: 'https://www.irs.gov/forms-pubs/about-form-1040-es' },
    ],
    deadlines(fromYear, toYear) {
      const out = [];
      for (let y = fromYear; y <= toYear; y += 1) {
        const add = (key, baseISO, title, detail) => {
          const date = shiftToBusinessDay(baseISO, isUsHoliday);
          out.push({ key: `US-${key}`, date, title, detail, kind: 'tax', region: 'US federal' });
        };
        add(`es1-${y}`, ymd(y, 4, 15), `Q1 estimated tax — Form 1040-ES (${y})`, `Covers January 1 – March 31, ${y}. Pay the IRS directly or through your IRS online account.`);
        add(`es2-${y}`, ymd(y, 6, 15), `Q2 estimated tax — Form 1040-ES (${y})`, `Covers April 1 – May 31, ${y}.`);
        add(`es3-${y}`, ymd(y, 9, 15), `Q3 estimated tax — Form 1040-ES (${y})`, `Covers June 1 – August 31, ${y}.`);
        add(`es4-${y}`, ymd(y + 1, 1, 15), `Q4 estimated tax — Form 1040-ES (${y})`, `Covers September 1 – December 31, ${y}. The last quarter's date can slip past January 15 when it falls on a weekend or a federal holiday.`);
        add(`return-${y}`, ymd(y + 1, 4, 15), `Federal tax return — Form 1040 (${y})`, `File your return and pay any balance for the ${y} tax year.`);
      }
      return out;
    },
  },

  UK: {
    code: 'UK',
    name: 'United Kingdom',
    short: 'HMRC Self Assessment',
    currency: 'GBP',
    rates: { taxRate: 28, costsRate: 12, cushionRate: 8 },
    rateNote:
      'Starts at 28%: income tax plus Class 4 National Insurance for a self-employed sole trader. Adjust to your own bracket.',
    sources: [
      { label: 'GOV.UK — Self Assessment deadlines', url: 'https://www.gov.uk/self-assessment-tax-returns/deadlines' },
      { label: 'GOV.UK — Payments on account', url: 'https://www.gov.uk/understand-self-assessment-bill/payments-on-account' },
    ],
    deadlines(fromYear, toYear) {
      const out = [];
      for (let y = fromYear; y <= toYear; y += 1) {
        // Tax year y runs 6 April y to 5 April y+1.
        const saDate = ymd(y + 1, 1, 31);
        out.push({
          key: `UK-sa-${y}`,
          date: saDate,
          title: `Self Assessment: file and pay (${y}/${String(y + 1).slice(2)})`,
          detail: `Online return deadline. Pay any balancing payment for ${y}/${String(y + 1).slice(2)} plus your first payment on account for the next tax year.${ukNote(saDate)}`,
          kind: 'tax',
          region: 'HMRC',
        });
        const poaDate = ymd(y + 1, 7, 31);
        out.push({
          key: `UK-poa2-${y}`,
          date: poaDate,
          title: `Second payment on account (${y}/${String(y + 1).slice(2)})`,
          detail: `The second half of your payments on account towards the next year's Self Assessment bill. Each payment is usually half of last year's tax.${ukNote(poaDate)}`,
          kind: 'tax',
          region: 'HMRC',
        });
      }
      return out;
    },
  },

  KR: {
    code: 'KR',
    name: 'South Korea',
    short: 'National Tax Service',
    currency: 'KRW',
    rates: { taxRate: 22, costsRate: 12, cushionRate: 8 },
    rateNote:
      'Starts at 22%: a planning rate for global income tax (종합소득세) and local income tax. Clients often withhold 3.3% at source — that covers part of the bill, not all of it.',
    sources: [
      { label: '국세법령정보시스템 — 소득세법 제70조 (종합소득세 신고)', url: 'https://www.law.go.kr/' },
      { label: '국세법령정보시스템 — 부가가치세법 제49조 (확정신고)', url: 'https://www.law.go.kr/' },
      { label: '국세기본법 제5조 — 기한이 공휴일인 경우', url: 'https://www.law.go.kr/' },
    ],
    deadlines(fromYear, toYear) {
      const out = [];
      for (let y = fromYear; y <= toYear; y += 1) {
        const add = (key, baseISO, title, detail) => {
          const date = shiftToBusinessDay(baseISO, isKrHoliday);
          out.push({ key: `KR-${key}`, date, title, detail, kind: 'tax', region: 'Korea, NTS' });
        };
        add(`vat2-${y}`, ymd(y, 1, 25), `VAT return — Jul–Dec ${y - 1} (부가가치세 2기 확정)`, `File and pay VAT for July–December ${y - 1}. General individual taxpayers file this return; simplified taxpayers file for the whole year.`);
        add(`income-${y}`, ymd(y, 5, 31), `Global income tax return — ${y - 1} (종합소득세 신고)`, `File and pay comprehensive income tax (plus local income tax) for the ${y - 1} tax year.`);
        add(`vat1-${y}`, ymd(y, 7, 25), `VAT return — Jan–Jun ${y} (부가가치세 1기 확정)`, `File and pay VAT for January–June ${y}.`);
        add(`prepay-${y}`, ymd(y, 11, 30), `Mid-year income tax prepayment (종합소득세 중간예납)`, `Prepay part of this year's income tax, usually half of last year's bill as notified by your tax office.`);
      }
      return out;
    },
  },

  CA: {
    code: 'CA',
    name: 'Canada',
    short: 'CRA',
    currency: 'CAD',
    rates: { taxRate: 25, costsRate: 12, cushionRate: 8 },
    rateNote:
      'Starts at 25%: federal and provincial income tax plus CPP contributions for a self-employed sole proprietor. Adjust to your province.',
    sources: [
      { label: 'Canada.ca — Income tax instalment due dates', url: 'https://www.canada.ca/en/revenue-agency/services/payments/payments-cra/individual-payments/income-tax-instalments/due-dates.html' },
      { label: 'Canada.ca — Important dates for individuals', url: 'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/important-dates-individuals.html' },
    ],
    deadlines(fromYear, toYear) {
      const out = [];
      const shift = (iso) => shiftToBusinessDay(iso, isCaHoliday);
      for (let y = fromYear; y <= toYear; y += 1) {
        const add = (key, baseISO, title, detail) => {
          out.push({ key: `CA-${key}`, date: shift(baseISO), title, detail, kind: 'tax', region: 'CRA' });
        };
        add(`inst1-${y}`, ymd(y, 3, 15), `Income tax instalment — Q1 (${y})`, `Quarterly instalment to the CRA for the ${y} tax year. Instalments are usually required when net tax owing is over CA$3,000 (CA$1,800 in Quebec).`);
        add(`inst2-${y}`, ymd(y, 6, 15), `Income tax instalment — Q2 (${y})`, `Quarterly instalment to the CRA for the ${y} tax year.`);
        add(`inst3-${y}`, ymd(y, 9, 15), `Income tax instalment — Q3 (${y})`, `Quarterly instalment to the CRA for the ${y} tax year.`);
        add(`inst4-${y}`, ymd(y, 12, 15), `Income tax instalment — Q4 (${y})`, `Quarterly instalment to the CRA for the ${y} tax year.`);
        add(`t1-${y}`, ymd(y, 4, 30), `Personal income tax return — T1 (${y - 1})`, `File your T1 return and pay any balance for ${y - 1}. Self-employed filers can file by June 15, but any balance is still due April 30.`);
      }
      return out;
    },
  },

  AU: {
    code: 'AU',
    name: 'Australia',
    short: 'ATO',
    currency: 'AUD',
    rates: { taxRate: 30, costsRate: 12, cushionRate: 8 },
    rateNote:
      'Starts at 30%: income tax plus the 2% Medicare levy. Adjust to your bracket.',
    sources: [
      { label: 'ATO — When are PAYG instalments due?', url: 'https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/payg-instalments/when-are-payg-instalments-due' },
      { label: 'ATO — Due dates by obligation type', url: 'https://www.ato.gov.au/' },
    ],
    deadlines(fromYear, toYear) {
      const out = [];
      const shift = (iso) => shiftToBusinessDay(iso, isAuHoliday);
      for (let y = fromYear; y <= toYear; y += 1) {
        const add = (key, baseISO, title, detail) => {
          out.push({ key: `AU-${key}`, date: shift(baseISO), title, detail, kind: 'tax', region: 'ATO' });
        };
        add(`q1-${y}`, ymd(y, 10, 28), `PAYG instalment — Q1 (Jul–Sep ${y})`, `Quarterly pay-as-you-go instalment for July–September ${y}. Most taxpayers pay quarterly; the ATO notice shows the amount.`);
        add(`q2-${y}`, ymd(y, 2, 28), `PAYG instalment — Q2 (Oct–Dec ${y - 1})`, `Quarterly pay-as-you-go instalment for October–December ${y - 1}.`);
        add(`q3-${y}`, ymd(y, 4, 28), `PAYG instalment — Q3 (Jan–Mar ${y})`, `Quarterly pay-as-you-go instalment for January–March ${y}.`);
        add(`q4-${y}`, ymd(y, 7, 28), `PAYG instalment — Q4 (Apr–Jun ${y})`, `Quarterly pay-as-you-go instalment for April–June ${y}.`);
        add(`return-${y}`, ymd(y, 10, 31), `Income tax return — year ended 30 June ${y}`, `Self-preparers lodge their income tax return for the ${y - 1}–${String(y).slice(2)} income year by 31 October ${y}.`);
      }
      return out;
    },
  },

  CUSTOM: {
    code: 'CUSTOM',
    name: 'Custom / other',
    short: 'Your own schedule',
    currency: null,
    rates: { taxRate: 20, costsRate: 10, cushionRate: 10 },
    rateNote: 'A neutral starting point. Set the percentages yourself and add your own filing dates on the Deadlines page.',
    sources: [],
    deadlines() {
      return [];
    },
  },
};

export const JURISDICTION_LIST = ['US', 'UK', 'CA', 'AU', 'KR', 'CUSTOM'].map((c) => JURISDICTIONS[c]);

export function getJurisdiction(code) {
  return JURISDICTIONS[code] || JURISDICTIONS.CUSTOM;
}

/**
 * Generate deadlines between two ISO dates (inclusive) for a jurisdiction.
 * @returns {Array<{key,date,title,detail,kind,region}>} sorted by date
 */
export function generateDeadlines(jurisdictionCode, fromISO, toISO) {
  const j = getJurisdiction(jurisdictionCode);
  const fromYear = Number(fromISO.slice(0, 4)) - 1;
  const toYear = Number(toISO.slice(0, 4)) + 1;
  let all = [];
  try {
    all = j.deadlines(fromYear, toYear) || [];
  } catch (e) {
    all = [];
  }
  const seen = new Set();
  return all
    .filter((d) => {
      if (seen.has(d.key)) return false;
      seen.add(d.key);
      return d.date >= fromISO && d.date <= toISO;
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function jurisdictionSources(jurisdictionCode) {
  return getJurisdiction(jurisdictionCode).sources || [];
}
