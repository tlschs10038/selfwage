// Selfwage — shared interactive flows (modals that write to the store).

import { h, openModal, confirmDialog, toast } from './ui.js';
import {
  currencyInfo,
  formatMoney,
  formatDate,
  parseNumber,
  roundMoney,
  todayISO,
  isValidISODate,
  addDaysISO,
} from './format.js';
import {
  computeBalances,
  splitPayment,
  paydayRunway,
  paydayAt,
  invoiceSubtotal,
  nextInvoiceNumber,
} from './engine.js';

function splitPreviewRows(split, currency) {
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
        h('span', { class: 'split-row-value' }, formatMoney(value, currency))
      )
    )
  );
}

function errorBox() {
  const el = h('div', { class: 'form-error', role: 'alert', hidden: true });
  return el;
}

function showError(box, message) {
  box.textContent = message;
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
}

function clearError(box) {
  box.hidden = true;
  box.textContent = '';
}

// ---------- Pay yourself ----------

export function openPayYourself(app) {
  const state = app.store.getState();
  const { profile } = state;
  const cur = profile.currency;
  const bal = computeBalances(state);
  const owner = Math.max(0, bal.owner);
  if (owner <= 0) {
    toast('Nothing is yours to pay right now — record a payment first.', 'info');
    return;
  }
  const suggested = Math.min(owner, profile.payAmount > 0 ? profile.payAmount : owner);

  const amountInput = h('input', { id: 'pay-amount', class: 'input input--money', type: 'number', inputmode: 'decimal', min: '0', step: '0.01', value: String(roundMoney(suggested, cur)), 'aria-describedby': 'pay-amount-hint' });
  const dateInput = h('input', { id: 'pay-date', class: 'input', type: 'date', value: todayISO(), max: todayISO() });
  const memoInput = h('input', { id: 'pay-memo', class: 'input', type: 'text', value: 'Owner paycheck', maxlength: '80' });
  const err = errorBox();
  const preview = h('div', { class: 'preview-box' });

  function updatePreview() {
    const amt = parseNumber(amountInput.value);
    const after = roundMoney(owner - (Number.isFinite(amt) ? amt : 0), cur);
    const runway = paydayRunway({
      ownerBalance: after,
      payAmount: profile.payAmount,
      anchorISO: profile.payAnchor,
      frequency: profile.payFrequency,
      todayISO: app.today(),
    });
    const rows = [
      h('div', { class: 'preview-line' }, h('span', null, 'Yours after this paycheck'), h('strong', null, formatMoney(after, cur))),
    ];
    if (runway.fundedCount > 0) {
      rows.push(h('div', { class: 'preview-line' }, h('span', null, 'You will be paid through'), h('strong', null, formatDate(runway.fundedThrough))));
    } else {
      rows.push(h('div', { class: 'preview-line preview-line--warn' }, h('span', null, 'Next paycheck after this'), h('strong', null, 'not funded yet')));
    }
    if (after < 0) {
      rows.push(h('p', { class: 'preview-note preview-note--warn' }, `That is ${formatMoney(Math.abs(after), cur)} more than is yours right now.`));
    }
    preview.replaceChildren(...rows);
  }
  amountInput.addEventListener('input', () => { clearError(err); updatePreview(); });
  updatePreview();

  const m = openModal({ title: 'Pay yourself', subtitle: 'Move money you have earned out of the business. This records an owner\u2019s draw.', size: 'sm' });
  m.body.append(
    h('div', { class: 'field' },
      h('label', { class: 'field-label', for: 'pay-amount' }, 'Amount'),
      h('div', { class: 'input-money-wrap' }, h('span', { class: 'input-prefix' }, currencyInfo(cur).symbol), amountInput),
      h('p', { class: 'field-hint', id: 'pay-amount-hint' }, `Yours to pay: ${formatMoney(owner, cur)} · Target paycheck: ${formatMoney(profile.payAmount, cur)}`)
    ),
    h('div', { class: 'field-row' },
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'pay-date' }, 'Date'), dateInput),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'pay-memo' }, 'Note'), memoInput)
    ),
    preview,
    err
  );
  m.footer.append(
    h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => m.close() }, 'Cancel'),
    h('button', {
      class: 'btn btn-primary', type: 'button',
      onClick: () => {
        const amt = parseNumber(amountInput.value);
        if (!Number.isFinite(amt) || amt <= 0) { showError(err, 'Enter an amount greater than zero.'); return; }
        if (amt > owner + 1e-9) { showError(err, `You can pay yourself up to ${formatMoney(owner, cur)} right now.`); return; }
        if (!isValidISODate(dateInput.value)) { showError(err, 'Choose a date.'); return; }
        try {
          app.store.recordDraw({ amount: amt, date: dateInput.value, memo: memoInput.value.trim() || 'Owner paycheck' });
          m.close();
          toast(`Paid yourself ${formatMoney(roundMoney(amt, cur), cur)}.`, 'success');
          app.refresh();
        } catch (e) {
          showError(err, e.message || 'Could not record the paycheck.');
        }
      },
    }, 'Pay yourself')
  );
}

// ---------- Mark invoice as paid / record income ----------

export function openMarkPaid(app, invoiceId) {
  const state = app.store.getState();
  const { profile } = state;
  const cur = profile.currency;
  const invoice = state.invoices.find((i) => i.id === invoiceId);
  if (!invoice) return;
  const total = invoiceSubtotal(invoice, cur);
  const bal = computeBalances(state);

  const dateInput = h('input', { id: 'mp-date', class: 'input', type: 'date', value: todayISO(), max: todayISO() });
  const memoInput = h('input', { id: 'mp-memo', class: 'input', type: 'text', value: `${invoice.clientName} — ${invoice.number}`.slice(0, 90), maxlength: '90' });
  const err = errorBox();
  const preview = h('div', { class: 'preview-box' });

  function renderPreview() {
    const split = splitPayment({ amount: total, profile, cushionBalance: Math.max(0, bal.cushion), currency: cur });
    const nodes = [
      h('p', { class: 'preview-title' }, `How ${formatMoney(total, cur)} will be split`),
      splitPreviewRows(split, cur),
    ];
    if (split.cushionCapped && split.cushionShare > split.cushion) {
      nodes.push(h('p', { class: 'preview-note' }, 'Your cushion reaches its target with this payment — the rest of its share goes to you.'));
    }
    nodes.push(h('p', { class: 'preview-note' }, 'The rates in effect today are saved with this payment. Changing them later will not rewrite it.'));
    preview.replaceChildren(...nodes);
  }
  renderPreview();

  const m = openModal({ title: 'Mark as paid', subtitle: `${invoice.number} · ${invoice.clientName}`, size: 'md' });
  m.body.append(
    h('div', { class: 'paid-amount-banner' },
      h('span', null, 'Amount received'),
      h('strong', null, formatMoney(total, cur))
    ),
    h('div', { class: 'field-row' },
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'mp-date' }, 'Payment date'), dateInput),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'mp-memo' }, 'Memo'), memoInput)
    ),
    preview,
    err
  );
  m.footer.append(
    h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => m.close() }, 'Cancel'),
    h('button', {
      class: 'btn btn-primary', type: 'button',
      onClick: () => {
        if (!isValidISODate(dateInput.value)) { showError(err, 'Choose a payment date.'); return; }
        if (dateInput.value > todayISO()) { showError(err, 'A payment date cannot be in the future.'); return; }
        try {
          const split = splitPayment({ amount: total, profile, cushionBalance: Math.max(0, bal.cushion), currency: cur });
          app.store.recordPayment({ invoiceId, amount: total, date: dateInput.value, memo: memoInput.value.trim() });
          m.close();
          toast(`Payment recorded — ${formatMoney(split.owner, cur)} is yours.`, 'success');
          app.refresh();
        } catch (e) {
          showError(err, e.message || 'Could not record the payment.');
        }
      },
    }, `Record payment · ${formatMoney(total, cur)}`)
  );
}

export function openRecordIncome(app) {
  const state = app.store.getState();
  const { profile } = state;
  const cur = profile.currency;
  const bal = computeBalances(state);

  const amountInput = h('input', { id: 'ri-amount', class: 'input input--money', type: 'number', inputmode: 'decimal', min: '0', step: '0.01', placeholder: '0.00' });
  const dateInput = h('input', { id: 'ri-date', class: 'input', type: 'date', value: todayISO(), max: todayISO() });
  const memoInput = h('input', { id: 'ri-memo', class: 'input', type: 'text', placeholder: 'e.g. Client retainer', maxlength: '90' });
  const err = errorBox();
  const preview = h('div', { class: 'preview-box' });
  preview.append(h('p', { class: 'preview-note' }, 'Enter an amount to see how it will be split.'));

  function update() {
    const amt = parseNumber(amountInput.value);
    if (!Number.isFinite(amt) || amt <= 0) {
      preview.replaceChildren(h('p', { class: 'preview-note' }, 'Enter an amount to see how it will be split.'));
      return;
    }
    const split = splitPayment({ amount: amt, profile, cushionBalance: Math.max(0, bal.cushion), currency: cur });
    const nodes = [h('p', { class: 'preview-title' }, `How ${formatMoney(split.amount, cur)} will be split`), splitPreviewRows(split, cur)];
    if (split.cushionCapped && split.cushionShare > split.cushion) {
      nodes.push(h('p', { class: 'preview-note' }, 'Your cushion reaches its target with this payment — the rest of its share goes to you.'));
    }
    preview.replaceChildren(...nodes);
  }
  amountInput.addEventListener('input', () => { clearError(err); update(); });

  const m = openModal({ title: 'Record a payment', subtitle: 'For money received without an invoice in Selfwage.', size: 'md' });
  m.body.append(
    h('div', { class: 'field-row' },
      h('div', { class: 'field' },
        h('label', { class: 'field-label', for: 'ri-amount' }, 'Amount received'),
        h('div', { class: 'input-money-wrap' }, h('span', { class: 'input-prefix' }, currencyInfo(cur).symbol), amountInput)
      ),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'ri-date' }, 'Date'), dateInput)
    ),
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'ri-memo' }, 'From (optional)'), memoInput),
    preview,
    err
  );
  m.footer.append(
    h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => m.close() }, 'Cancel'),
    h('button', {
      class: 'btn btn-primary', type: 'button',
      onClick: () => {
        const amt = parseNumber(amountInput.value);
        if (!Number.isFinite(amt) || amt <= 0) { showError(err, 'Enter an amount greater than zero.'); return; }
        if (!isValidISODate(dateInput.value)) { showError(err, 'Choose a date.'); return; }
        if (dateInput.value > todayISO()) { showError(err, 'A payment date cannot be in the future.'); return; }
        try {
          const r = app.store.recordPayment({ invoiceId: null, amount: amt, date: dateInput.value, memo: memoInput.value.trim() || 'Payment received' });
          m.close();
          toast(`Payment recorded — ${formatMoney(r.entry.split.owner, cur)} is yours.`, 'success');
          app.refresh();
        } catch (e) {
          showError(err, e.message || 'Could not record the payment.');
        }
      },
    }, 'Record payment')
  );
}

// ---------- Record expense ----------

const EXPENSE_CATEGORIES = ['Software', 'Workspace', 'Equipment', 'Contractor', 'Marketing', 'Travel', 'Other'];

export function openRecordExpense(app) {
  const state = app.store.getState();
  const { profile } = state;
  const cur = profile.currency;
  const bal = computeBalances(state);

  const memoInput = h('input', { id: 're-memo', class: 'input', type: 'text', placeholder: 'e.g. Adobe Creative Cloud', maxlength: '80' });
  const amountInput = h('input', { id: 're-amount', class: 'input input--money', type: 'number', inputmode: 'decimal', min: '0', step: '0.01', placeholder: '0.00' });
  const dateInput = h('input', { id: 're-date', class: 'input', type: 'date', value: todayISO(), max: todayISO() });
  const catSelect = h('select', { id: 're-cat', class: 'input' }, EXPENSE_CATEGORIES.map((c) => h('option', { value: c }, c)));
  const err = errorBox();
  const preview = h('div', { class: 'preview-box' });

  function update() {
    const amt = parseNumber(amountInput.value);
    if (!Number.isFinite(amt) || amt <= 0) {
      preview.replaceChildren(h('p', { class: 'preview-note' }, `Business costs bucket today: ${formatMoney(bal.costs, cur)}.`));
      return;
    }
    const after = roundMoney(bal.costs - amt, cur);
    const rows = [h('div', { class: 'preview-line' }, h('span', null, 'Business costs after this expense'), h('strong', null, formatMoney(after, cur)))];
    if (after < 0) {
      rows.push(h('p', { class: 'preview-note preview-note--warn' }, `This puts your costs bucket ${formatMoney(Math.abs(after), cur)} short. The shortfall is shown on Today until new payments refill it.`));
    }
    preview.replaceChildren(...rows);
  }
  amountInput.addEventListener('input', () => { clearError(err); update(); });
  update();

  const m = openModal({ title: 'Record an expense', subtitle: 'Business costs are paid from the costs bucket of each payment.', size: 'md' });
  m.body.append(
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 're-memo' }, 'What was it?'), memoInput),
    h('div', { class: 'field-row' },
      h('div', { class: 'field' },
        h('label', { class: 'field-label', for: 're-amount' }, 'Amount'),
        h('div', { class: 'input-money-wrap' }, h('span', { class: 'input-prefix' }, currencyInfo(cur).symbol), amountInput)
      ),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 're-date' }, 'Date'), dateInput)
    ),
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 're-cat' }, 'Category'), catSelect),
    preview,
    err
  );
  m.footer.append(
    h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => m.close() }, 'Cancel'),
    h('button', {
      class: 'btn btn-primary', type: 'button',
      onClick: () => {
        const amt = parseNumber(amountInput.value);
        if (!Number.isFinite(amt) || amt <= 0) { showError(err, 'Enter an amount greater than zero.'); return; }
        if (!isValidISODate(dateInput.value)) { showError(err, 'Choose a date.'); return; }
        if (dateInput.value > todayISO()) { showError(err, 'An expense date cannot be in the future.'); return; }
        try {
          app.store.recordExpense({ amount: amt, date: dateInput.value, memo: memoInput.value.trim() || 'Business expense', category: catSelect.value });
          m.close();
          toast(`Expense recorded — ${formatMoney(roundMoney(amt, cur), cur)}.`, 'success');
          app.refresh();
        } catch (e) {
          showError(err, e.message || 'Could not record the expense.');
        }
      },
    }, 'Record expense')
  );
}

// ---------- Tax payment / deadline done ----------

export function openTaxPayment(app, deadline) {
  const state = app.store.getState();
  const { profile } = state;
  const cur = profile.currency;
  const bal = computeBalances(state);
  const reserve = Math.max(0, bal.tax);
  const suggested = reserve > 0 ? reserve : 0;

  const amountInput = h('input', { id: 'tp-amount', class: 'input input--money', type: 'number', inputmode: 'decimal', min: '0', step: '0.01', value: suggested ? String(roundMoney(suggested, cur)) : '', placeholder: '0.00' });
  const dateInput = h('input', { id: 'tp-date', class: 'input', type: 'date', value: todayISO() });
  const memoInput = h('input', { id: 'tp-memo', class: 'input', type: 'text', value: deadline.title.slice(0, 90), maxlength: '90' });
  const err = errorBox();
  const preview = h('div', { class: 'preview-box' });

  function update() {
    const amt = parseNumber(amountInput.value) || 0;
    const after = roundMoney(reserve - amt, cur);
    const rows = [h('div', { class: 'preview-line' }, h('span', null, 'Tax reserve after this payment'), h('strong', null, formatMoney(after, cur)))];
    if (after < 0) rows.push(h('p', { class: 'preview-note preview-note--warn' }, `This is ${formatMoney(Math.abs(after), cur)} more than you have set aside for tax.`));
    preview.replaceChildren(...rows);
  }
  amountInput.addEventListener('input', () => { clearError(err); update(); });
  update();

  const m = openModal({ title: 'Record tax payment', subtitle: `${deadline.title} · ${formatDate(deadline.date)}`, size: 'md' });
  m.body.append(
    h('div', { class: 'field-row' },
      h('div', { class: 'field' },
        h('label', { class: 'field-label', for: 'tp-amount' }, 'Amount paid'),
        h('div', { class: 'input-money-wrap' }, h('span', { class: 'input-prefix' }, currencyInfo(cur).symbol), amountInput),
        h('p', { class: 'field-hint' }, `Tax reserve today: ${formatMoney(reserve, cur)}`)
      ),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'tp-date' }, 'Date paid'), dateInput)
    ),
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'tp-memo' }, 'Memo'), memoInput),
    preview,
    err
  );
  m.footer.append(
    h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => m.close() }, 'Cancel'),
    h('button', {
      class: 'btn btn-quiet', type: 'button',
      onClick: () => {
        app.store.markDeadlineDone(deadline.key, { date: dateInput.value || todayISO() });
        m.close();
        toast('Deadline marked as done.', 'success');
        app.refresh();
      },
    }, 'Mark done without payment'),
    h('button', {
      class: 'btn btn-primary', type: 'button',
      onClick: () => {
        const amt = parseNumber(amountInput.value);
        if (!Number.isFinite(amt) || amt <= 0) { showError(err, 'Enter the amount you paid, or use “Mark done without payment”.'); return; }
        if (!isValidISODate(dateInput.value)) { showError(err, 'Choose a date.'); return; }
        try {
          app.store.recordTaxPayment({ amount: amt, date: dateInput.value, memo: memoInput.value.trim() || deadline.title, deadlineKey: deadline.key });
          m.close();
          toast(`Tax payment recorded — ${formatMoney(roundMoney(amt, cur), cur)}.`, 'success');
          app.refresh();
        } catch (e) {
          showError(err, e.message || 'Could not record the payment.');
        }
      },
    }, 'Record payment')
  );
}

export function openAddDeadline(app) {
  const titleInput = h('input', { id: 'ad-title', class: 'input', type: 'text', placeholder: 'e.g. Business licence renewal', maxlength: '80' });
  const dateInput = h('input', { id: 'ad-date', class: 'input', type: 'date', value: addDaysISO(todayISO(), 30) });
  const noteInput = h('input', { id: 'ad-note', class: 'input', type: 'text', placeholder: 'Optional note', maxlength: '140' });
  const err = errorBox();
  const m = openModal({ title: 'Add a deadline', subtitle: 'Anything with a date: a filing, a renewal, a renewal fee, a contract notice.', size: 'sm' });
  m.body.append(
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'ad-title' }, 'What is due?'), titleInput),
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'ad-date' }, 'Date'), dateInput),
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'ad-note' }, 'Note'), noteInput),
    err
  );
  m.footer.append(
    h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => m.close() }, 'Cancel'),
    h('button', {
      class: 'btn btn-primary', type: 'button',
      onClick: () => {
        const title = titleInput.value.trim();
        if (!title) { showError(err, 'Give the deadline a name.'); return; }
        if (!isValidISODate(dateInput.value)) { showError(err, 'Choose a date.'); return; }
        app.store.addCustomDeadline({ title, date: dateInput.value, note: noteInput.value.trim() });
        m.close();
        toast('Deadline added.', 'success');
        app.refresh();
      },
    }, 'Add deadline')
  );
}

// ---------- Invoice actions ----------

export function duplicateInvoice(app, invoiceId) {
  const state = app.store.getState();
  const orig = state.invoices.find((i) => i.id === invoiceId);
  if (!orig) return;
  const today = todayISO();
  const copy = {
    id: `inv_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    number: nextInvoiceNumber(state),
    clientName: orig.clientName,
    clientEmail: orig.clientEmail,
    issueDate: today,
    dueDate: addDaysISO(today, 14),
    items: orig.items.map((it) => ({ ...it })),
    notes: orig.notes,
    status: 'draft',
    paidAt: null,
  };
  app.store.saveInvoice(copy);
  toast('Invoice duplicated as a new draft.', 'success');
  app.navigate(`#/invoices/${copy.id}`);
}

export async function deleteInvoiceFlow(app, invoiceId) {
  const state = app.store.getState();
  const inv = state.invoices.find((i) => i.id === invoiceId);
  if (!inv) return;
  if (inv.status === 'paid') {
    toast('A paid invoice is part of your records and cannot be deleted.', 'error');
    return;
  }
  const ok = await confirmDialog({
    title: 'Delete this invoice?',
    message: `${inv.number} for ${inv.clientName} will be permanently removed. This cannot be undone.`,
    confirmLabel: 'Delete invoice',
    danger: true,
  });
  if (!ok) return;
  try {
    app.store.deleteInvoice(invoiceId);
    toast('Invoice deleted.', 'success');
    app.navigate('#/invoices');
  } catch (e) {
    toast(e.message || 'Could not delete the invoice.', 'error');
  }
}
