// Selfwage — Money (ledger) view.

import { h } from '../ui.js';
import { formatMoney, formatDate, todayISO } from '../format.js';
import { computeBalances, monthlySeries, ledgerSorted, ledgerToCSV } from '../engine.js';
import { downloadFile } from '../ui.js';
import { openRecordIncome, openRecordExpense, openPayYourself } from '../actions.js';
import { ledgerRow } from './today.js';
import { icon } from '../icons.js';

let moneyFilter = 'all';

const FILTERS = [
  ['all', 'All'],
  ['payment', 'Payments'],
  ['expense', 'Expenses'],
  ['draw', 'Paychecks'],
  ['tax_payment', 'Tax paid'],
];

export function renderMoney(app, root) {
  const state = app.store.getState();
  const cur = state.profile.currency;
  const today = app.today();
  const bal = computeBalances(state);
  const series = monthlySeries(state, 6, today);
  const maxIncome = Math.max(1, ...series.map((m) => m.income));
  const ledger = ledgerSorted(state);
  const filtered = moneyFilter === 'all' ? ledger : ledger.filter((e) => e.type === moneyFilter);

  root.appendChild(
    h('header', { class: 'page-head' },
      h('div', null,
        h('p', { class: 'eyebrow' }, 'Ledger'),
        h('h1', { class: 'page-title' }, 'Money')
      ),
      h('div', { class: 'head-actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => openRecordExpense(app) }, 'Record expense'),
        h('button', { class: 'btn btn-primary', type: 'button', onClick: () => openRecordIncome(app) }, h('span', { class: 'btn-ico', html: icon('plus', 18) }), 'Record payment')
      )
    )
  );

  root.appendChild(
    h('section', { class: 'stat-grid', 'aria-label': 'Money summary' },
      h('div', { class: 'stat-tile stat-tile--income' },
        h('p', { class: 'stat-label' }, 'Money in'),
        h('p', { class: 'stat-value' }, formatMoney(bal.totals.income, cur)),
        h('p', { class: 'stat-sub' }, `${bal.totals.incomeCount} payment${bal.totals.incomeCount === 1 ? '' : 's'} received`)
      ),
      h('div', { class: 'stat-tile' },
        h('p', { class: 'stat-label' }, 'Business costs'),
        h('p', { class: 'stat-value' }, formatMoney(bal.totals.expenses, cur)),
        h('p', { class: 'stat-sub' }, 'Logged expenses')
      ),
      h('div', { class: 'stat-tile' },
        h('p', { class: 'stat-label' }, 'Paid yourself'),
        h('p', { class: 'stat-value' }, formatMoney(bal.totals.draws, cur)),
        h('p', { class: 'stat-sub' }, `Available now: ${formatMoney(bal.owner, cur)}`)
      ),
      h('div', { class: 'stat-tile' },
        h('p', { class: 'stat-label' }, 'Paid to tax'),
        h('p', { class: 'stat-value' }, formatMoney(bal.totals.taxPaid, cur)),
        h('p', { class: 'stat-sub' }, `Reserve now: ${formatMoney(bal.tax, cur)}`)
      )
    )
  );

  // ---------- 6 month chart ----------
  const chart = h('section', { class: 'card chart-card', 'aria-labelledby': 'chart-title' },
    h('div', { class: 'card-head' },
      h('div', null,
        h('h2', { class: 'card-title', id: 'chart-title' }, 'Income, last six months'),
        h('p', { class: 'card-sub' }, 'Each bar is money received. The green base is the part that became yours.')
      ),
      h('ul', { class: 'chart-legend' },
        h('li', null, h('span', { class: 'dot dot--owner' }), 'Yours'),
        h('li', null, h('span', { class: 'dot dot--reserved' }), 'Reserved (tax · costs · cushion)')
      )
    )
  );
  const hasAny = series.some((m) => m.income > 0);
  if (!hasAny) {
    chart.appendChild(h('div', { class: 'chart-empty' }, 'No payments in the last six months yet.'));
  } else {
    chart.appendChild(
      h('div', { class: 'chart', role: 'img', 'aria-label': 'Monthly income chart for the last six months' },
        series.map((m) => {
          const heightPct = Math.round((m.income / maxIncome) * 100);
          const ownerShare = m.income > 0 ? (m.owner / m.income) * 100 : 0;
          return h('div', { class: 'chart-col' },
            h('div', { class: 'chart-bar-area' },
              h('div', {
                class: `chart-bar ${m.income === 0 ? 'chart-bar--zero' : ''}`,
                style: { height: `${Math.max(heightPct, m.income > 0 ? 4 : 2)}%` },
                title: `${m.label}: ${formatMoney(m.income, cur)} in · ${formatMoney(m.owner, cur)} yours`,
              },
                m.income > 0 ? h('span', { class: 'chart-seg chart-seg--reserved', style: { height: `${100 - ownerShare}%` } }) : null,
                m.income > 0 ? h('span', { class: 'chart-seg chart-seg--owner', style: { height: `${ownerShare}%` } }) : null
              ),
              m.income > 0 ? h('span', { class: 'chart-value' }, formatMoney(m.income, cur).replace(/\.00$/, '')) : null
            ),
            h('span', { class: 'chart-label' }, m.label)
          );
        })
      )
    );
  }
  root.appendChild(chart);

  // ---------- ledger list ----------
  const listHead = h('div', { class: 'section-head' },
    h('div', null,
      h('h2', { class: 'section-title' }, 'Every movement'),
      h('p', { class: 'section-sub' }, 'Newest first. Payments show how they were split.')
    ),
    h('div', { class: 'head-actions' },
      ledger.length > 0 ? h('button', {
        class: 'btn btn-ghost btn-sm', type: 'button',
        onClick: () => { downloadFile(`selfwage-ledger-${todayISO()}.csv`, ledgerToCSV(state), 'text/csv;charset=utf-8'); },
      }, h('span', { class: 'btn-ico', html: icon('download', 16) }), 'Export CSV') : null
    )
  );
  root.appendChild(h('section', { class: 'section' }, listHead));

  if (ledger.length === 0) {
    root.appendChild(
      h('div', { class: 'card empty-state empty-state--page' },
        h('div', { class: 'empty-ico', html: icon('receipt', 26) }),
        h('h2', { class: 'empty-title' }, 'No money has moved yet'),
        h('p', { class: 'empty-text' }, 'Record a payment you received and watch it split into tax, costs, cushion and yours.'),
        h('div', { class: 'empty-actions' },
          h('button', { class: 'btn btn-primary', type: 'button', onClick: () => openRecordIncome(app) }, 'Record a payment'),
          h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => openRecordExpense(app) }, 'Record an expense')
        )
      )
    );
    return;
  }

  root.appendChild(
    h('div', { class: 'filter-row' },
      h('div', { class: 'segmented segmented--wrap', role: 'tablist', 'aria-label': 'Filter ledger' },
        FILTERS.map(([key, label]) => {
          const count = key === 'all' ? ledger.length : ledger.filter((e) => e.type === key).length;
          return h('button', {
            class: `segmented-btn ${moneyFilter === key ? 'is-active' : ''}`, type: 'button', role: 'tab',
            'aria-selected': moneyFilter === key ? 'true' : 'false',
            onClick: () => { moneyFilter = key; app.refresh(); },
          }, label, count > 0 ? h('span', { class: 'segmented-count' }, String(count)) : null);
        })
      )
    )
  );

  if (filtered.length === 0) {
    root.appendChild(
      h('div', { class: 'card empty-state empty-state--slim' },
        h('p', { class: 'empty-title' }, `No ${FILTERS.find((f) => f[0] === moneyFilter)[1].toLowerCase()} yet`),
        h('p', { class: 'empty-text' }, 'Choose “All” to see every movement.')
      )
    );
    return;
  }

  root.appendChild(h('div', { class: 'card list-card' }, filtered.map((e) => ledgerRow(e, cur))));

  if (bal.owner > 0) {
    root.appendChild(
      h('section', { class: 'section' },
        h('div', { class: 'inline-cta' },
          h('div', null,
            h('p', { class: 'inline-cta-title' }, `${formatMoney(bal.owner, cur)} is yours to pay yourself.`),
            h('p', { class: 'inline-cta-sub' }, 'Paychecks come out of the “Yours” bucket and are logged here as owner’s draws.')
          ),
          h('button', { class: 'btn btn-primary', type: 'button', onClick: () => openPayYourself(app) }, 'Pay yourself')
        )
      )
    );
  }
}
