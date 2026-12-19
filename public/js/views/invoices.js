// Selfwage — Invoices: list, detail, and composer.

import { h, iconEl, toast } from '../ui.js';
import {
  formatMoney,
  formatDate,
  parseNumber,
  roundMoney,
  todayISO,
  daysBetween,
  relativeDayLabel,
  addDaysISO,
  uid,
  isValidISODate,
} from '../format.js';
import {
  invoiceSubtotal,
  invoiceViewStatus,
  invoicesSummary,
  nextInvoiceNumber,
  computeBalances,
  splitPayment,
} from '../engine.js';
import { openMarkPaid, duplicateInvoice, deleteInvoiceFlow } from '../actions.js';
import { icon } from '../icons.js';

let listFilter = 'all';

const STATUS_LABEL = { draft: 'Draft', sent: 'Sent', overdue: 'Overdue', paid: 'Paid' };

export function statusPill(status) {
  return h('span', { class: `status-pill status-pill--${status}` },
    h('span', { class: 'status-dot' }),
    STATUS_LABEL[status] || status
  );
}

function statusRank(status) {
  return { overdue: 0, sent: 1, draft: 2, paid: 3 }[status] ?? 4;
}

// ============================================================
// List
// ============================================================

export function renderInvoiceList(app, root) {
  const state = app.store.getState();
  const cur = state.profile.currency;
  const today = app.today();
  const sum = invoicesSummary(state, today);
  const rowsData = state.invoices
    .map((inv) => ({ inv, status: invoiceViewStatus(inv, today), total: invoiceSubtotal(inv, cur) }))
    .sort((a, b) => {
      const r = statusRank(a.status) - statusRank(b.status);
      if (r !== 0) return r;
      if (a.inv.issueDate !== b.inv.issueDate) return a.inv.issueDate < b.inv.issueDate ? 1 : -1;
      return (b.inv.number || '').localeCompare(a.inv.number || '');
    });
  const counts = {
    all: rowsData.length,
    draft: rowsData.filter((r) => r.status === 'draft').length,
    sent: rowsData.filter((r) => r.status === 'sent').length,
    overdue: rowsData.filter((r) => r.status === 'overdue').length,
    paid: rowsData.filter((r) => r.status === 'paid').length,
  };
  const filtered = listFilter === 'all' ? rowsData : rowsData.filter((r) => r.status === listFilter);

  root.appendChild(
    h('header', { class: 'page-head' },
      h('div', null,
        h('p', { class: 'eyebrow' }, 'Get paid'),
        h('h1', { class: 'page-title' }, 'Invoices')
      ),
      h('a', { class: 'btn btn-primary', href: '#/invoices/new' }, h('span', { class: 'btn-ico', html: icon('plus', 18) }), 'New invoice')
    )
  );

  // summary tiles
  root.appendChild(
    h('section', { class: 'stat-grid', 'aria-label': 'Invoice summary' },
      h('div', { class: 'stat-tile' },
        h('p', { class: 'stat-label' }, 'Outstanding'),
        h('p', { class: 'stat-value' }, formatMoney(sum.outstanding, cur)),
        h('p', { class: 'stat-sub' }, `${sum.outstandingCount} invoice${sum.outstandingCount === 1 ? '' : 's'} waiting`)
      ),
      h('div', { class: `stat-tile ${sum.overdueCount > 0 ? 'stat-tile--warn' : ''}` },
        h('p', { class: 'stat-label' }, 'Overdue'),
        h('p', { class: 'stat-value' }, formatMoney(sum.overdue, cur)),
        h('p', { class: 'stat-sub' }, sum.overdueCount > 0 ? `${sum.overdueCount} past the due date` : 'Nothing past due')
      ),
      h('div', { class: 'stat-tile' },
        h('p', { class: 'stat-label' }, 'Paid'),
        h('p', { class: 'stat-value' }, formatMoney(sum.paidTotal, cur)),
        h('p', { class: 'stat-sub' }, `${sum.paidCount} invoice${sum.paidCount === 1 ? '' : 's'} settled`)
      ),
      h('div', { class: 'stat-tile' },
        h('p', { class: 'stat-label' }, 'Drafts'),
        h('p', { class: 'stat-value' }, String(sum.draftCount)),
        h('p', { class: 'stat-sub' }, 'Not sent yet')
      )
    )
  );

  if (state.invoices.length === 0) {
    root.appendChild(
      h('div', { class: 'card empty-state empty-state--page' },
        h('div', { class: 'empty-ico', html: icon('receipt', 26) }),
        h('h2', { class: 'empty-title' }, 'No invoices yet'),
        h('p', { class: 'empty-text' }, 'Send your first invoice in about thirty seconds. When a client pays, Selfwage splits the money automatically.'),
        h('div', { class: 'empty-actions' },
          h('a', { class: 'btn btn-primary', href: '#/invoices/new' }, 'Create your first invoice'),
          state.profile && state.meta && !state.meta.sample
            ? h('button', { class: 'btn btn-quiet', type: 'button', onClick: () => { app.loadSample(); toast('Sample studio loaded.', 'success'); } }, 'Or look at a sample studio')
            : null
        )
      )
    );
    return;
  }

  // filter tabs
  const tabs = [
    ['all', 'All'],
    ['draft', 'Drafts'],
    ['sent', 'Sent'],
    ['overdue', 'Overdue'],
    ['paid', 'Paid'],
  ];
  root.appendChild(
    h('div', { class: 'filter-row' },
      h('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Filter invoices' },
        tabs.map(([key, label]) =>
          h('button', {
            class: `segmented-btn ${listFilter === key ? 'is-active' : ''}`,
            type: 'button', role: 'tab', 'aria-selected': listFilter === key ? 'true' : 'false',
            onClick: () => { listFilter = key; app.refresh(); },
          }, label, counts[key] > 0 ? h('span', { class: 'segmented-count' }, String(counts[key])) : null)
        )
      )
    )
  );

  if (filtered.length === 0) {
    root.appendChild(
      h('div', { class: 'card empty-state empty-state--slim' },
        h('div', { class: 'empty-ico', html: icon('receipt', 22) }),
        h('p', { class: 'empty-title' }, `No ${listFilter} invoices`),
        h('p', { class: 'empty-text' }, 'Try another filter to see the rest of your invoices.')
      )
    );
    return;
  }

  root.appendChild(
    h('div', { class: 'card list-card invoice-list' },
      h('div', { class: 'invoice-row invoice-row--head', 'aria-hidden': 'true' },
        h('span', null, 'Invoice'),
        h('span', null, 'Client'),
        h('span', null, 'Due'),
        h('span', { class: 'ta-right' }, 'Amount'),
        h('span', { class: 'ta-right' }, 'Status'),
        h('span', null, '')
      ),
      filtered.map(({ inv, status, total }) => {
        const dueDelta = daysBetween(today, inv.dueDate);
        return h('a', { class: `invoice-row invoice-row--link invoice-row--${status}`, href: `#/invoices/${inv.id}` },
          h('span', { class: 'inv-num' }, inv.number),
          h('span', { class: 'inv-client' }, inv.clientName || 'Untitled client'),
          h('span', { class: 'inv-due' },
            formatDate(inv.dueDate, 'short'),
            status === 'overdue'
              ? h('span', { class: 'inv-due-sub inv-due-sub--overdue' }, ` ${Math.abs(dueDelta)}d late`)
              : status === 'sent'
                ? h('span', { class: 'inv-due-sub' }, ` ${relativeDayLabel(dueDelta)}`)
                : null
          ),
          h('span', { class: 'inv-amount ta-right' }, formatMoney(total, cur)),
          h('span', { class: 'inv-status ta-right' }, statusPill(status)),
          h('span', { class: 'inv-chevron', html: icon('chevronRight', 16) })
        );
      })
    )
  );
}

// ============================================================
// Detail
// ============================================================

export function renderInvoiceDetail(app, root, id) {
  const state = app.store.getState();
  const cur = state.profile.currency;
  const today = app.today();
  const inv = state.invoices.find((i) => i.id === id);
  if (!inv) {
    root.appendChild(
      h('div', { class: 'card empty-state empty-state--page' },
        h('div', { class: 'empty-ico', html: icon('alert', 26) }),
        h('h2', { class: 'empty-title' }, 'Invoice not found'),
        h('p', { class: 'empty-text' }, 'It may have been deleted, or the link is out of date.'),
        h('div', { class: 'empty-actions' }, h('a', { class: 'btn btn-primary', href: '#/invoices' }, 'Back to invoices'))
      )
    );
    return;
  }

  const status = invoiceViewStatus(inv, today);
  const total = invoiceSubtotal(inv, cur);
  const bal = computeBalances(state);

  root.appendChild(
    h('div', { class: 'back-row' },
      h('a', { class: 'back-link', href: '#/invoices' }, iconEl('chevronLeft', 16), 'Invoices')
    )
  );

  root.appendChild(
    h('header', { class: 'page-head page-head--detail' },
      h('div', null,
        h('p', { class: 'eyebrow' }, inv.clientName || 'Invoice'),
        h('h1', { class: 'page-title' }, inv.number, h('span', { class: 'title-pill' }, statusPill(status)))
      ),
      h('div', { class: 'head-actions no-print' },
        status === 'draft' ? h('button', {
          class: 'btn btn-ghost', type: 'button',
          onClick: () => { app.store.markInvoiceSent(inv.id); toast(`${inv.number} marked as sent.`, 'success'); app.refresh(); },
        }, 'Mark as sent') : null,
        status === 'sent' || status === 'overdue' ? h('button', {
          class: 'btn btn-primary', type: 'button', onClick: () => openMarkPaid(app, inv.id),
        }, h('span', { class: 'btn-ico', html: icon('check', 18) }), 'Mark as paid') : null,
        status !== 'paid' ? h('a', { class: 'btn btn-ghost', href: `#/invoices/${inv.id}/edit` }, h('span', { class: 'btn-ico', html: icon('edit', 16) }), 'Edit') : null,
        h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => window.print() }, h('span', { class: 'btn-ico', html: icon('printer', 16) }), 'Print / PDF'),
        h('button', { class: 'btn btn-quiet', type: 'button', onClick: () => duplicateInvoice(app, inv.id) }, 'Duplicate'),
        status !== 'paid' ? h('button', { class: 'btn btn-quiet btn-quiet--danger', type: 'button', onClick: () => deleteInvoiceFlow(app, inv.id) }, 'Delete') : null
      )
    )
  );

  // ---------- printable invoice document ----------
  const bizName = state.profile.businessName || 'Your business';
  const doc = h('article', { class: 'invoice-doc', id: 'invoice-doc' },
    h('div', { class: 'doc-top' },
      h('div', { class: 'doc-brand' },
        h('p', { class: 'doc-biz' }, bizName),
        state.profile.ownerName ? h('p', { class: 'doc-owner' }, state.profile.ownerName) : null
      ),
      h('div', { class: 'doc-title-wrap' },
        h('p', { class: 'doc-kicker' }, 'Invoice'),
        h('p', { class: 'doc-number' }, inv.number)
      )
    ),
    h('div', { class: 'doc-meta' },
      h('div', { class: 'doc-meta-block' },
        h('p', { class: 'doc-label' }, 'Billed to'),
        h('p', { class: 'doc-strong' }, inv.clientName || '—'),
        inv.clientEmail ? h('p', { class: 'doc-dim' }, inv.clientEmail) : null
      ),
      h('div', { class: 'doc-meta-block doc-meta-dates' },
        h('div', null, h('p', { class: 'doc-label' }, 'Issued'), h('p', { class: 'doc-strong' }, formatDate(inv.issueDate))),
        h('div', null, h('p', { class: 'doc-label' }, 'Due'), h('p', { class: 'doc-strong' }, formatDate(inv.dueDate)))
      )
    ),
    h('table', { class: 'doc-table' },
      h('thead', null,
        h('tr', null,
          h('th', { class: 'doc-th doc-th--desc' }, 'Description'),
          h('th', { class: 'doc-th doc-th--num' }, 'Qty'),
          h('th', { class: 'doc-th doc-th--num' }, 'Rate'),
          h('th', { class: 'doc-th doc-th--num' }, 'Amount')
        )
      ),
      h('tbody', null,
        (inv.items || []).map((it) =>
          h('tr', null,
            h('td', { class: 'doc-td' }, it.desc || '—'),
            h('td', { class: 'doc-td doc-td--num' }, formatQty(it.qty)),
            h('td', { class: 'doc-td doc-td--num' }, formatMoney(Number(it.rate) || 0, cur)),
            h('td', { class: 'doc-td doc-td--num doc-td--amount' }, formatMoney(roundMoney((Number(it.qty) || 0) * (Number(it.rate) || 0), cur), cur))
          )
        )
      )
    ),
    h('div', { class: 'doc-total' },
      h('span', null, 'Total due'),
      h('strong', null, formatMoney(total, cur))
    ),
    inv.notes ? h('div', { class: 'doc-notes' }, h('p', { class: 'doc-label' }, 'Notes'), h('p', null, inv.notes)) : null,
    h('div', { class: 'doc-foot' },
      h('span', null, `Thank you — ${bizName}`)
    ),
    status === 'paid'
      ? h('div', { class: 'paid-stamp', 'aria-label': 'Paid' },
          h('span', { class: 'paid-stamp-main' }, 'Paid'),
          h('span', { class: 'paid-stamp-date' }, inv.paidAt ? formatDate(inv.paidAt, 'short') : '')
        )
      : null
  );
  root.appendChild(doc);

  // ---------- payment / split panel ----------
  const payment = [...(state.ledger || [])].reverse().find((e) => e.type === 'payment' && e.invoiceId === inv.id);
  const panel = h('section', { class: 'card split-panel no-print' });
  if (status === 'paid' && payment) {
    panel.appendChild(
      h('div', { class: 'card-head' },
        h('div', null,
          h('h2', { class: 'card-title' }, 'How this payment was split'),
          h('p', { class: 'card-sub' }, `Received ${formatDate(payment.date, 'long')} · recorded with the rates in effect that day.`)
        ),
        h('span', { class: 'pill pill--ok' }, 'Recorded')
      )
    );
    panel.appendChild(splitRows(payment.split, cur));
    panel.appendChild(h('p', { class: 'panel-note' }, 'Rates are saved on each payment, so changing your tax rate later never rewrites history.'));
  } else {
    const split = splitPayment({ amount: total, profile: state.profile, cushionBalance: Math.max(0, bal.cushion), currency: cur });
    panel.appendChild(
      h('div', { class: 'card-head' },
        h('div', null,
          h('h2', { class: 'card-title' }, 'When this invoice is paid'),
          h('p', { class: 'card-sub' }, `At today’s rates, ${formatMoney(total, cur)} would be split like this.`)
        )
      )
    );
    panel.appendChild(splitRows(split, cur));
    if (split.cushionCapped && split.cushionShare > split.cushion) {
      panel.appendChild(h('p', { class: 'panel-note' }, 'Your cushion would reach its target — the rest of its share goes to you.'));
    }
  }
  root.appendChild(panel);
}

function formatQty(q) {
  const n = Number(q) || 0;
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

function splitRows(split, cur) {
  const rows = [
    ['tax', 'Tax reserve', split.tax],
    ['costs', 'Business costs', split.costs],
    ['cushion', 'Cushion', split.cushion],
    ['owner', 'Yours', split.owner],
  ];
  return h('div', { class: 'split-rows' },
    rows.map(([kind, label, value]) =>
      h('div', { class: `split-row split-row--${kind}` },
        h('span', { class: 'split-row-label' }, h('span', { class: `dot dot--${kind}` }), label),
        h('span', { class: 'split-row-value' }, h('strong', null, formatMoney(value, cur)))
      )
    )
  );
}

// ============================================================
// Composer
// ============================================================

export function renderInvoiceComposer(app, root, editId = null) {
  const state = app.store.getState();
  const cur = state.profile.currency;
  const today = app.today();
  const editing = editId ? state.invoices.find((i) => i.id === editId) : null;
  if (editId && !editing) {
    root.appendChild(
      h('div', { class: 'card empty-state empty-state--page' },
        h('div', { class: 'empty-ico', html: icon('alert', 26) }),
        h('h2', { class: 'empty-title' }, 'Invoice not found'),
        h('div', { class: 'empty-actions' }, h('a', { class: 'btn btn-primary', href: '#/invoices' }, 'Back to invoices'))
      )
    );
    return;
  }
  const lockedPaid = editing && editing.status === 'paid';

  root.appendChild(
    h('div', { class: 'back-row' },
      h('a', { class: 'back-link', href: editing ? `#/invoices/${editing.id}` : '#/invoices' }, iconEl('chevronLeft', 16), editing ? editing.number : 'Invoices')
    )
  );
  root.appendChild(
    h('header', { class: 'page-head' },
      h('div', null,
        h('p', { class: 'eyebrow' }, editing ? 'Edit invoice' : 'New invoice'),
        h('h1', { class: 'page-title' }, editing ? `Edit ${editing.number}` : 'New invoice')
      )
    )
  );

  const errSummary = h('div', { class: 'form-error form-error--summary', role: 'alert', hidden: true });
  const form = h('form', { class: 'invoice-form', novalidate: true });

  // ----- client & dates -----
  const numberInput = h('input', { id: 'inv-number', class: 'input', type: 'text', value: editing ? editing.number : nextInvoiceNumber(state, Number(today.slice(0, 4))), maxlength: '40', autocomplete: 'off' });
  const clientInput = h('input', { id: 'inv-client', class: 'input', type: 'text', value: editing ? editing.clientName : '', placeholder: 'Client or company name', maxlength: '80', autocomplete: 'off' });
  const emailInput = h('input', { id: 'inv-email', class: 'input', type: 'email', value: editing ? editing.clientEmail : '', placeholder: 'billing@client.com (optional)', maxlength: '120', autocomplete: 'off' });
  const issueInput = h('input', { id: 'inv-issue', class: 'input', type: 'date', value: editing ? editing.issueDate : today });
  const dueInput = h('input', { id: 'inv-due', class: 'input', type: 'date', value: editing ? editing.dueDate : addDaysISO(today, 14) });
  issueInput.addEventListener('change', () => {
    if (isValidISODate(issueInput.value) && (!dueInput.value || dueInput.value < issueInput.value || !editing)) {
      dueInput.value = addDaysISO(issueInput.value, 14);
    }
  });

  const fieldErr = (id) => h('p', { class: 'field-error', id: `${id}-error`, role: 'alert' });

  form.appendChild(errSummary);
  form.appendChild(
    h('section', { class: 'card form-card' },
      h('h2', { class: 'form-card-title' }, 'Client & dates'),
      h('div', { class: 'field-row' },
        h('div', { class: 'field field--grow' },
          h('label', { class: 'field-label', for: 'inv-client' }, 'Client name ', h('span', { class: 'req' }, '*')),
          clientInput, fieldErr('inv-client')
        ),
        h('div', { class: 'field field--grow' },
          h('label', { class: 'field-label', for: 'inv-email' }, 'Client email'),
          emailInput, fieldErr('inv-email')
        )
      ),
      h('div', { class: 'field-row field-row--3' },
        h('div', { class: 'field' },
          h('label', { class: 'field-label', for: 'inv-number' }, 'Invoice number'),
          numberInput, fieldErr('inv-number')
        ),
        h('div', { class: 'field' },
          h('label', { class: 'field-label', for: 'inv-issue' }, 'Issue date'),
          issueInput, fieldErr('inv-issue')
        ),
        h('div', { class: 'field' },
          h('label', { class: 'field-label', for: 'inv-due' }, 'Due date'),
          dueInput, fieldErr('inv-due')
        )
      )
    )
  );

  // ----- line items -----
  const itemsBody = h('div', { class: 'items-body' });
  const totalEl = h('strong', { class: 'composer-total-value' }, formatMoney(0, cur));
  const itemsError = h('p', { class: 'field-error', role: 'alert' });

  function recalc() {
    let total = 0;
    itemsBody.querySelectorAll('.item-row').forEach((row) => {
      const qty = parseNumber(row.querySelector('.item-qty').value);
      const rate = parseNumber(row.querySelector('.item-rate').value);
      const amt = Number.isFinite(qty) && Number.isFinite(rate) ? roundMoney(qty * rate, cur) : 0;
      row.querySelector('.item-amount').textContent = formatMoney(amt, cur);
      if (Number.isFinite(amt)) total = roundMoney(total + amt, cur);
    });
    totalEl.textContent = formatMoney(total, cur);
  }

  function addItemRow(item = { desc: '', qty: 1, rate: '' }) {
    const desc = h('input', { class: 'input item-desc', type: 'text', placeholder: 'What are you billing for?', value: item.desc || '', maxlength: '120', 'aria-label': 'Description' });
    const qty = h('input', { class: 'input item-qty', type: 'number', inputmode: 'decimal', min: '0', step: '0.01', value: item.qty == null ? '1' : String(item.qty), 'aria-label': 'Quantity' });
    const rate = h('input', { class: 'input item-rate', type: 'number', inputmode: 'decimal', min: '0', step: '0.01', placeholder: '0.00', value: item.rate == null || item.rate === '' ? '' : String(item.rate), 'aria-label': 'Rate' });
    const amount = h('output', { class: 'item-amount' }, formatMoney(0, cur));
    const remove = h('button', { class: 'icon-btn item-remove', type: 'button', 'aria-label': 'Remove line item', html: icon('x', 16) });
    const row = h('div', { class: 'item-row' },
      desc,
      h('div', { class: 'item-nums' },
        h('label', { class: 'item-mini-label' }, 'Qty', qty),
        h('label', { class: 'item-mini-label' }, 'Rate', rate),
        h('div', { class: 'item-amt-wrap' }, h('span', { class: 'item-mini-label' }, 'Amount'), amount)
      ),
      remove
    );
    remove.addEventListener('click', () => {
      if (itemsBody.querySelectorAll('.item-row').length <= 1) {
        desc.value = '';
        qty.value = '1';
        rate.value = '';
      } else {
        row.remove();
      }
      recalc();
    });
    row.addEventListener('input', recalc);
    itemsBody.appendChild(row);
    recalc();
  }

  const items = editing && editing.items && editing.items.length ? editing.items : [{ desc: '', qty: 1, rate: '' }];
  items.forEach((it) => addItemRow(it));

  const addItemBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onClick: () => { addItemRow(); const inputs = itemsBody.querySelectorAll('.item-desc'); inputs[inputs.length - 1].focus(); } },
    h('span', { class: 'btn-ico', html: icon('plus', 16) }), 'Add line item');

  const notesInput = h('textarea', { id: 'inv-notes', class: 'input textarea', rows: '3', maxlength: '600', placeholder: 'Payment terms, bank details, or a short thank-you.' }, editing ? editing.notes : '');

  form.appendChild(
    h('section', { class: 'card form-card' },
      h('div', { class: 'form-card-head' },
        h('h2', { class: 'form-card-title' }, 'Line items'),
        h('p', { class: 'form-card-sub' }, `Amounts in ${cur}. Charging VAT or GST? Add it as its own line item.`)
      ),
      h('div', { class: 'item-row item-row--head', 'aria-hidden': 'true' },
        h('span', null, 'Description'),
        h('span', { class: 'item-nums-head' }, 'Qty · Rate · Amount'),
        h('span', null, '')
      ),
      itemsBody,
      itemsError,
      h('div', { class: 'items-foot' },
        addItemBtn,
        h('div', { class: 'composer-total' },
          h('span', null, 'Total due'),
          totalEl
        )
      )
    )
  );

  form.appendChild(
    h('section', { class: 'card form-card' },
      h('h2', { class: 'form-card-title' }, 'Notes'),
      h('div', { class: 'field' },
        h('label', { class: 'sr-only', for: 'inv-notes' }, 'Notes for the client'),
        notesInput
      ),
      h('p', { class: 'field-hint' }, 'Notes appear at the bottom of the invoice.')
    )
  );

  // ----- actions -----
  const btnDraft = h('button', { class: 'btn btn-ghost', type: 'button' }, editing ? 'Save changes' : 'Save draft');
  const btnSent = editing && editing.status !== 'draft'
    ? null
    : h('button', { class: 'btn btn-primary', type: 'button' }, editing ? 'Save & mark as sent' : 'Save & mark as sent');

  const actions = h('div', { class: 'form-actions' },
    h('a', { class: 'btn btn-quiet', href: editing ? `#/invoices/${editing.id}` : '#/invoices' }, 'Cancel'),
    btnDraft,
    btnSent
  );
  form.appendChild(actions);
  root.appendChild(form);

  function markInvalid(el, message, id) {
    el.setAttribute('aria-invalid', 'true');
    const errEl = form.querySelector(`#${id}-error`);
    if (errEl) errEl.textContent = message;
  }
  function clearInvalid(el, id) {
    el.removeAttribute('aria-invalid');
    const errEl = form.querySelector(`#${id}-error`);
    if (errEl) errEl.textContent = '';
  }

  function validate() {
    const errors = [];
    form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
    form.querySelectorAll('.field-error').forEach((el) => { if (el !== itemsError) el.textContent = ''; });
    itemsError.textContent = '';

    if (!numberInput.value.trim()) { markInvalid(numberInput, 'Give this invoice a number.', 'inv-number'); errors.push(['inv-number', 'Invoice number is required.']); }
    if (!clientInput.value.trim()) { markInvalid(clientInput, 'Add a client name.', 'inv-client'); errors.push(['inv-client', 'Client name is required.']); }
    const email = emailInput.value.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { markInvalid(emailInput, 'That email address doesn’t look right.', 'inv-email'); errors.push(['inv-email', 'Check the client email address.']); }
    if (!isValidISODate(issueInput.value)) { markInvalid(issueInput, 'Choose an issue date.', 'inv-issue'); errors.push(['inv-issue', 'Issue date is required.']); }
    if (!isValidISODate(dueInput.value)) { markInvalid(dueInput, 'Choose a due date.', 'inv-due'); errors.push(['inv-due', 'Due date is required.']); }
    else if (isValidISODate(issueInput.value) && dueInput.value < issueInput.value) { markInvalid(dueInput, 'Due date must be on or after the issue date.', 'inv-due'); errors.push(['inv-due', 'Due date must be on or after the issue date.']); }

    const itemsOut = [];
    let itemProblem = null;
    itemsBody.querySelectorAll('.item-row').forEach((row, idx) => {
      const desc = row.querySelector('.item-desc').value.trim();
      const qty = parseNumber(row.querySelector('.item-qty').value);
      const rate = parseNumber(row.querySelector('.item-rate').value);
      if (!desc && !String(row.querySelector('.item-rate').value) && (qty === 1 || !Number.isFinite(qty))) {
        return; // untouched blank row
      }
      if (!desc) { itemProblem = itemProblem || `Line ${idx + 1} needs a description.`; row.querySelector('.item-desc').setAttribute('aria-invalid', 'true'); }
      if (!Number.isFinite(qty) || qty <= 0) { itemProblem = itemProblem || `Line ${idx + 1}: quantity must be greater than zero.`; row.querySelector('.item-qty').setAttribute('aria-invalid', 'true'); }
      if (!Number.isFinite(rate) || rate < 0) { itemProblem = itemProblem || `Line ${idx + 1}: enter a rate.`; row.querySelector('.item-rate').setAttribute('aria-invalid', 'true'); }
      itemsOut.push({ desc, qty, rate });
    });
    if (itemsOut.length === 0) itemProblem = itemProblem || 'Add at least one line item with a description, quantity and rate.';
    if (itemProblem) {
      itemsError.textContent = itemProblem;
      errors.push(['items', itemProblem]);
    }
    return { errors, itemsOut };
  }

  function save(intent) {
    if (lockedPaid && intent === 'sent') return;
    const { errors, itemsOut } = validate();
    if (errors.length) {
      errSummary.hidden = false;
      errSummary.textContent = `Please fix ${errors.length} thing${errors.length === 1 ? '' : 's'}: ${errors.map((e) => e[1]).join(' ')}`;
      errSummary.scrollIntoView({ block: 'nearest' });
      const firstKey = errors[0][0];
      const map = { 'inv-number': numberInput, 'inv-client': clientInput, 'inv-email': emailInput, 'inv-issue': issueInput, 'inv-due': dueInput };
      const target = map[firstKey] || itemsBody.querySelector('[aria-invalid]') || itemsBody.querySelector('.item-desc');
      if (target) target.focus();
      return;
    }
    errSummary.hidden = true;
    const now = new Date().toISOString();
    const invoice = {
      id: editing ? editing.id : uid('inv'),
      number: numberInput.value.trim(),
      clientName: clientInput.value.trim(),
      clientEmail: emailInput.value.trim(),
      issueDate: issueInput.value,
      dueDate: dueInput.value,
      items: itemsOut,
      notes: notesInput.value.trim(),
      status: editing ? (intent === 'sent' ? 'sent' : editing.status) : intent === 'sent' ? 'sent' : 'draft',
      paidAt: editing ? editing.paidAt : null,
      createdAt: editing ? editing.createdAt : now,
      updatedAt: now,
    };
    app.store.saveInvoice(invoice);
    toast(intent === 'sent' ? `${invoice.number} saved and marked as sent.` : `${invoice.number} saved.`, 'success');
    app.navigate(`#/invoices/${invoice.id}`);
  }

  btnDraft.addEventListener('click', (e) => { e.preventDefault(); save('draft'); });
  if (btnSent) btnSent.addEventListener('click', (e) => { e.preventDefault(); save('sent'); });
  form.addEventListener('submit', (e) => { e.preventDefault(); save('draft'); });
  // Clear errors while typing
  form.addEventListener('input', (e) => {
    const t = e.target;
    if (t && t.id) clearInvalid(t, t.id);
    if (t && t.classList && t.classList.contains('item-desc')) t.removeAttribute('aria-invalid');
  });
}
