// Selfwage — Today view.

import { h, iconEl, toast } from '../ui.js';
import {
  currencyInfo,
  formatMoney,
  formatDate,
  formatPercent,
  greeting,
  relativeDayLabel,
  daysBetween,
  parseNumber,
  todayISO,
} from '../format.js';
import {
  computeBalances,
  paydayRunway,
  splitPayment,
  invoicesSummary,
  ledgerSorted,
  invoiceViewStatus,
} from '../engine.js';
import { nextDeadline } from '../deadlines.js';
import { openPayYourself, openMarkPaid, openRecordIncome } from '../actions.js';
import { icon } from '../icons.js';

const BUCKETS = [
  { key: 'tax', label: 'Tax reserve', icon: 'shield' },
  { key: 'costs', label: 'Business costs', icon: 'briefcase' },
  { key: 'cushion', label: 'Cushion', icon: 'lock' },
  { key: 'owner', label: 'Yours', icon: 'wallet' },
];

export function renderToday(app, root) {
  const state = app.store.getState();
  const { profile } = state;
  const cur = profile.currency;
  const today = app.today();
  const bal = computeBalances(state);
  const runway = paydayRunway({
    ownerBalance: Math.max(0, bal.owner),
    payAmount: profile.payAmount,
    anchorISO: profile.payAnchor,
    frequency: profile.payFrequency,
    todayISO: today,
  });
  const isBrandNew = state.invoices.length === 0 && state.ledger.length === 0;
  const firstName = (profile.ownerName || '').trim().split(/\s+/)[0] || 'there';
  const nextDl = nextDeadline(state, today);
  const nextDlDays = nextDl ? daysBetween(today, nextDl.date) : null;
  const invSum = invoicesSummary(state, today);

  // ---------- page head ----------
  root.appendChild(
    h('header', { class: 'page-head page-head--today' },
      h('div', null,
        h('p', { class: 'eyebrow' }, `${greeting()}, ${firstName}`),
        h('h1', { class: 'page-title' }, 'Today')
      ),
      h('div', { class: 'page-head-side' },
        state.meta.sample ? h('a', { class: 'pill pill--sample', href: '#/settings', title: 'This is sample data — manage it in Settings' }, 'Sample data') : null,
        h('span', { class: 'page-date' }, formatDate(today, 'long'))
      )
    )
  );

  // ---------- hero ----------
  const barValues = BUCKETS.map((b) => Math.max(0, bal[b.key]));
  const barTotal = barValues.reduce((a, b) => a + b, 0);
  const stackBar = h('div', { class: 'stack-bar', role: 'img', 'aria-label': 'How your money is allocated across the four buckets' },
    BUCKETS.map((b, i) => {
      const v = barValues[i];
      if (barTotal <= 0 || v <= 0) return null;
      return h('span', {
        class: `stack-seg stack-seg--${b.key}`,
        style: { width: `${(v / barTotal) * 100}%` },
        title: `${b.label}: ${formatMoney(v, cur)} (${formatPercent((v / barTotal) * 100)})`,
      });
    })
  );

  const hero = h('section', { class: 'hero', 'aria-labelledby': 'hero-label' },
    h('div', { class: 'hero-main' },
      h('p', { class: 'hero-eyebrow', id: 'hero-label' }, 'Safe to pay yourself'),
      h('p', { class: 'hero-amount' }, formatMoney(bal.owner, cur)),
      runway.fundedCount > 0
        ? h('p', { class: 'hero-status hero-status--ok' },
            iconEl('check', 16),
            h('span', null, `Paid through ${formatDate(runway.fundedThrough)}`, h('span', { class: 'hero-status-dim' }, ` · ${runway.fundedCount} paycheck${runway.fundedCount === 1 ? '' : 's'} ahead`))
          )
        : h('p', { class: 'hero-status hero-status--warn' },
            iconEl('alert', 16),
            h('span', null, profile.payAmount > 0
              ? `Next paycheck isn’t funded yet — ${formatMoney(runway.shortfall, cur)} to go`
              : 'Set a target paycheck in Settings')
          ),
      h('p', { class: 'hero-sub' },
        `Next payday ${formatDate(runway.next)} · ${formatMoney(profile.payAmount, cur)} ${profile.payFrequency === 'monthly' ? 'a month' : profile.payFrequency === 'biweekly' ? 'every two weeks' : 'a week'}`
      ),
      h('div', { class: 'hero-actions' },
        h('button', { class: 'btn btn-primary btn-lg', type: 'button', disabled: bal.owner <= 0, onClick: () => openPayYourself(app) },
          h('span', { class: 'btn-ico', html: icon('wallet', 18) }), 'Pay yourself'),
        h('a', { class: 'btn btn-ghost btn-lg', href: '#/invoices/new' },
          h('span', { class: 'btn-ico', html: icon('plus', 18) }), 'New invoice')
      )
    ),
    h('div', { class: 'hero-side' },
      h('div', { class: 'hero-bar-head' },
        h('span', null, 'Your money today'),
        h('span', { class: 'hero-bar-total' }, formatMoney(barTotal, cur))
      ),
      stackBar,
      h('ul', { class: 'hero-legend' },
        BUCKETS.map((b) =>
          h('li', { class: `legend-item legend-item--${b.key}` },
            h('a', { href: b.key === 'tax' ? '#/calendar' : b.key === 'cushion' || b.key === 'owner' ? '#/settings' : '#/money', class: 'legend-link' },
              h('span', { class: `dot dot--${b.key}` }),
              h('span', { class: 'legend-label' }, b.label),
              h('span', { class: 'legend-value' }, formatMoney(bal[b.key], cur))
            )
          )
        )
      )
    )
  );
  root.appendChild(hero);

  if (isBrandNew) {
    root.appendChild(
      h('section', { class: 'empty-banner' },
        h('div', { class: 'empty-banner-ico', html: icon('sparkle', 22) }),
        h('div', { class: 'empty-banner-text' },
          h('h2', null, 'Your studio is empty — and that’s a fine place to start.'),
          h('p', null, 'Create an invoice, record a payment you already received, or look around with a sample studio first.')
        ),
        h('div', { class: 'empty-banner-actions' },
          h('a', { class: 'btn btn-ghost', href: '#/invoices/new' }, 'Create an invoice'),
          h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => openRecordIncome(app) }, 'Record a payment'),
          h('button', {
            class: 'btn btn-quiet', type: 'button',
            onClick: () => { app.loadSample(); toast('Sample studio loaded — explore freely.', 'success'); },
          }, 'Load sample studio')
        )
      )
    );
  }

  // ---------- bucket cards ----------
  const cushionPct = profile.cushionTarget > 0 ? Math.min(100, Math.max(0, (bal.cushion / profile.cushionTarget) * 100)) : 0;
  const bucketMeta = {
    tax: {
      line: nextDl
        ? `Next: ${formatDate(nextDl.date, 'short')} · ${relativeDayLabel(nextDlDays)}`
        : 'No filing dates in the next year',
      sub: `${formatPercent(profile.taxRate)} of every payment, held for the tax office.`,
      warn: bal.tax < 0 ? `Short by ${formatMoney(Math.abs(bal.tax), cur)}` : null,
      href: '#/calendar',
      link: 'Deadlines',
    },
    costs: {
      line: `${formatPercent(profile.costsRate)} of every payment pays business bills`,
      sub: 'Expenses you log are paid from this bucket.',
      warn: bal.costs < 0 ? `Short by ${formatMoney(Math.abs(bal.costs), cur)} — each new payment adds its costs share to refill it.` : null,
      href: '#/money',
      link: 'Money',
    },
    cushion: {
      line: `${formatMoney(bal.cushion, cur)} of ${formatMoney(profile.cushionTarget, cur)} target`,
      sub: 'A buffer for slow months and surprises. When it’s full, its share goes to you.',
      warn: null,
      href: '#/settings',
      link: 'Adjust',
    },
    owner: {
      line: runway.fundedCount > 0 ? `${runway.fundedCount} paycheck${runway.fundedCount === 1 ? '' : 's'} ahead` : 'Not yet funding a paycheck',
      sub: 'Yours to pay yourself. Draws come out of this bucket.',
      warn: bal.owner < 0 ? 'More has been paid out than earned' : null,
      href: null,
      link: null,
    },
  };
  root.appendChild(
    h('section', { class: 'section', 'aria-labelledby': 'buckets-title' },
      h('div', { class: 'section-head' },
        h('h2', { class: 'section-title', id: 'buckets-title' }, 'Your buckets'),
        h('p', { class: 'section-sub' }, 'Every payment is split the same way, the moment it lands.')
      ),
      h('div', { class: 'bucket-grid' },
        BUCKETS.map((b) => {
          const meta = bucketMeta[b.key];
          const card = h('article', { class: `bucket-card bucket-card--${b.key}` },
            h('div', { class: 'bucket-card-head' },
              h('span', { class: `bucket-ico bucket-ico--${b.key}`, html: icon(BUCKETS.find((x) => x.key === b.key).icon, 18) }),
              h('h3', { class: 'bucket-name' }, b.label)
            ),
            h('p', { class: 'bucket-value' }, formatMoney(bal[b.key], cur)),
            b.key === 'cushion'
              ? h('div', { class: 'meter', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(cushionPct)), 'aria-label': 'Cushion progress' },
                  h('span', { class: 'meter-fill meter-fill--cushion', style: { width: `${cushionPct}%` } })
                )
              : null,
            h('p', { class: 'bucket-line' }, meta.line),
            h('p', { class: 'bucket-sub' }, meta.sub),
            meta.warn ? h('p', { class: 'bucket-warn' }, iconEl('alert', 14), h('span', null, meta.warn)) : null,
            meta.href ? h('a', { class: 'bucket-link', href: meta.href }, meta.link, iconEl('chevronRight', 14)) : null
          );
          return card;
        })
      )
    )
  );

  // ---------- split preview + needs attention ----------
  const playground = buildSplitPlayground({ profile, bal });
  const attention = buildAttention({ state, cur, today, invSum, nextDl, nextDlDays, bal, runway });

  root.appendChild(
    h('section', { class: 'section two-col' },
      playground,
      attention
    )
  );

  // ---------- recent activity ----------
  const recent = ledgerSorted(state).slice(0, 5);
  root.appendChild(
    h('section', { class: 'section', 'aria-labelledby': 'recent-title' },
      h('div', { class: 'section-head' },
        h('h2', { class: 'section-title', id: 'recent-title' }, 'Recent activity'),
        state.ledger.length > 0 ? h('a', { class: 'section-link', href: '#/money' }, 'See all money', iconEl('chevronRight', 14)) : null
      ),
      recent.length === 0
        ? h('div', { class: 'card empty-state empty-state--slim' },
            h('div', { class: 'empty-ico', html: icon('receipt', 22) }),
            h('p', { class: 'empty-title' }, 'Nothing has moved yet'),
            h('p', { class: 'empty-text' }, 'Payments, expenses and paychecks will appear here as you record them.')
          )
        : h('div', { class: 'card list-card' }, recent.map((e) => ledgerRow(e, cur)))
    )
  );
}

function buildSplitPlayground({ profile, bal }) {
  const cur = profile.currency;
  const zeroDec = ['KRW', 'JPY'].includes(cur);
  const presets = zeroDec ? [100000, 500000, 1000000] : [500, 1000, 2500];
  const defaultAmount = presets[1];

  const input = h('input', {
    id: 'split-amount', class: 'input input--money', type: 'number', inputmode: 'decimal',
    min: '0', step: zeroDec ? '1' : '0.01', value: String(defaultAmount),
    'aria-describedby': 'split-result',
  });
  const bar = h('div', { class: 'stack-bar stack-bar--tall', 'aria-hidden': 'true' });
  const rows = h('div', { class: 'split-rows', id: 'split-result', 'aria-live': 'polite' });
  const note = h('p', { class: 'playground-note' });

  function update() {
    const amt = parseNumber(input.value);
    const valid = Number.isFinite(amt) && amt > 0;
    const split = splitPayment({ amount: valid ? amt : 0, profile, cushionBalance: Math.max(0, bal.cushion), currency: cur });
    const base = split.amount || 1;
    const parts = [
      ['tax', 'Tax reserve', split.tax],
      ['costs', 'Business costs', split.costs],
      ['cushion', 'Cushion', split.cushion],
      ['owner', 'Yours', split.owner],
    ];
    bar.replaceChildren(
      ...parts.map(([kind, label, v]) =>
        v > 0
          ? h('span', {
              class: `stack-seg stack-seg--${kind}`,
              style: { width: `${(v / base) * 100}%` },
              title: `${label}: ${formatMoney(v, cur)}`,
            })
          : null
      )
    );
    rows.replaceChildren(
      ...parts.map(([kind, label, v]) =>
        h('div', { class: `split-row split-row--${kind}` },
          h('span', { class: 'split-row-label' }, h('span', { class: `dot dot--${kind}` }), label),
          h('span', { class: 'split-row-value' },
            h('strong', null, formatMoney(v, cur)),
            h('span', { class: 'split-row-pct' }, valid ? formatPercent((v / base) * 100) : '—')
          )
        )
      )
    );
    if (!valid) {
      note.textContent = 'Enter an amount to preview the split.';
    } else if (split.cushionCapped && split.cushionShare > split.cushion) {
      note.textContent = `Your cushion reaches its ${formatMoney(profile.cushionTarget, cur)} target — the rest of its share (${formatMoney(split.cushionShare - split.cushion, cur)}) goes to you.`;
    } else {
      note.textContent = `On ${formatMoney(split.amount, cur)}: ${formatMoney(split.tax, cur)} is held for tax, ${formatMoney(split.costs, cur)} for costs, ${formatMoney(split.cushion, cur)} tops up the cushion, and ${formatMoney(split.owner, cur)} is yours.`;
    }
  }

  input.addEventListener('input', update);
  update();

  const quick = h('div', { class: 'quick-amounts' },
    presets.map((p) =>
      h('button', {
        class: 'chip-btn', type: 'button',
        onClick: () => { input.value = String(p); update(); input.focus(); },
      }, formatMoney(p, cur).replace(/\.00$/, ''))
    )
  );

  return h('article', { class: 'card playground', 'aria-labelledby': 'playground-title' },
    h('div', { class: 'card-head' },
      h('div', null,
        h('h2', { class: 'card-title', id: 'playground-title' }, 'Split preview'),
        h('p', { class: 'card-sub' }, 'Type in a payment and see where each dollar goes.')
      ),
      h('span', { class: 'kbd-hint', title: 'This is a preview — nothing is recorded' }, 'Preview')
    ),
    h('div', { class: 'playground-input' },
      h('label', { class: 'sr-only', for: 'split-amount' }, 'Payment amount'),
      h('div', { class: 'input-money-wrap input-money-wrap--lg' }, h('span', { class: 'input-prefix' }, currencyInfo(cur).symbol), input),
      quick
    ),
    bar,
    rows,
    note
  );
}

function buildAttention({ state, cur, today, invSum, nextDl, nextDlDays, bal, runway }) {
  const items = [];
  if (invSum.overdueCount > 0) {
    const overdue = state.invoices
      .filter((i) => invoiceViewStatus(i, today) === 'overdue')
      .sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1))[0];
    const lateDays = overdue ? Math.abs(daysBetween(today, overdue.dueDate)) : 0;
    items.push({
      tone: 'warn', icon: 'receipt',
      title: `${invSum.overdueCount} invoice${invSum.overdueCount === 1 ? '' : 's'} overdue — ${formatMoney(invSum.overdue, cur)}`,
      sub: overdue ? `${overdue.clientName} · ${overdue.number}, ${lateDays} day${lateDays === 1 ? '' : 's'} late` : '',
      href: '#/invoices', link: 'View invoices',
    });
  }
  if (nextDl && nextDlDays != null && nextDlDays <= 30) {
    items.push({
      tone: nextDlDays <= 7 ? 'warn' : 'info', icon: 'calendar',
      title: nextDl.title,
      sub: `${formatDate(nextDl.date)} · ${relativeDayLabel(nextDlDays)}`,
      href: '#/calendar', link: 'Open deadlines',
    });
  }
  if (bal.costs < 0) {
    items.push({
      tone: 'warn', icon: 'briefcase',
      title: `Business costs are ${formatMoney(Math.abs(bal.costs), cur)} short`,
      sub: 'The next payments will refill this bucket before anything else is paid from it.',
      href: '#/money', link: 'See money',
    });
  }
  if (runway.fundedCount === 0 && state.profile.payAmount > 0) {
    items.push({
      tone: 'info', icon: 'wallet',
      title: `Next paycheck is ${formatMoney(runway.shortfall, cur)} short`,
      sub: `Payday ${formatDate(runway.next)} · record incoming payments to fund it.`,
      href: '#/invoices', link: 'Open invoices',
    });
  }

  return h('article', { class: 'card attention', 'aria-labelledby': 'attention-title' },
    h('div', { class: 'card-head' },
      h('div', null,
        h('h2', { class: 'card-title', id: 'attention-title' }, 'Needs attention'),
        h('p', { class: 'card-sub' }, 'The things that cost money if you miss them.')
      ),
      items.length > 0 ? h('span', { class: 'count-badge' }, String(items.length)) : null
    ),
    items.length === 0
      ? h('div', { class: 'attention-empty' },
          h('span', { class: 'attention-check', html: icon('check', 18) }),
          h('div', null,
            h('p', { class: 'attention-empty-title' }, 'You’re all clear'),
            h('p', { class: 'attention-empty-text' }, 'No overdue invoices, no shortfall, and no filing date in the next 30 days.')
          )
        )
      : h('ul', { class: 'attention-list' },
          items.map((it) =>
            h('li', { class: `attention-item attention-item--${it.tone}` },
              h('span', { class: 'attention-ico', html: icon(it.icon, 18) }),
              h('div', { class: 'attention-text' },
                h('p', { class: 'attention-title' }, it.title),
                it.sub ? h('p', { class: 'attention-sub' }, it.sub) : null
              ),
              h('a', { class: 'attention-link', href: it.href, 'aria-label': `${it.link}: ${it.title}` }, it.link, iconEl('chevronRight', 14))
            )
          )
        )
  );
}

export function ledgerRow(e, cur) {
  const meta = {
    payment: { icon: 'arrowDownLeft', label: 'Payment', sign: '+', cls: 'in' },
    expense: { icon: 'arrowUpRight', label: 'Expense', sign: '−', cls: 'out' },
    draw: { icon: 'wallet', label: 'Paycheck', sign: '−', cls: 'draw' },
    tax_payment: { icon: 'shield', label: 'Tax paid', sign: '−', cls: 'taxout' },
  }[e.type] || { icon: 'receipt', label: e.type, sign: '', cls: '' };
  const sign = meta.sign === '+' ? '+' : '−';
  let sub = '';
  if (e.type === 'payment' && e.split) {
    sub = `Tax ${formatMoney(e.split.tax, cur)} · Costs ${formatMoney(e.split.costs, cur)} · Cushion ${formatMoney(e.split.cushion, cur)} · Yours ${formatMoney(e.split.owner, cur)}`;
  } else if (e.type === 'expense') {
    sub = e.category || 'Expense';
  } else if (e.type === 'draw') {
    sub = 'Owner’s draw';
  } else if (e.type === 'tax_payment') {
    sub = 'Paid to the tax authority';
  }
  return h('div', { class: `ledger-row ledger-row--${meta.cls}` },
    h('span', { class: 'ledger-ico', html: icon(meta.icon, 18) }),
    h('div', { class: 'ledger-main' },
      h('p', { class: 'ledger-memo' }, e.memo || meta.label),
      h('p', { class: 'ledger-sub' }, `${formatDate(e.date, 'short')} · ${sub}`)
    ),
    h('span', { class: `ledger-amount ledger-amount--${meta.cls}` }, `${sign}${formatMoney(e.amount, cur)}`)
  );
}
