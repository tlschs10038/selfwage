// Selfwage — Settings view.

import { h, iconEl, toast, confirmDialog, downloadFile } from '../ui.js';
import {
  CURRENCIES,
  currencyInfo,
  formatMoney,
  formatDate,
  formatPercent,
  parseNumber,
  todayISO,
  isValidISODate,
  roundMoney,
} from '../format.js';
import {
  computeBalances,
  paydayRunway,
  normalizeRates,
  ratesTotal,
  ledgerToCSV,
  STORAGE_KEY,
} from '../engine.js';
import { JURISDICTION_LIST, getJurisdiction } from '../taxrules.js';
import { icon } from '../icons.js';

export function renderSettings(app, root) {
  const state = app.store.getState();
  const p = state.profile;
  const today = app.today();
  const bal = computeBalances(state);
  const cur = p.currency;
  const sym = currencyInfo(cur).symbol;

  root.appendChild(
    h('header', { class: 'page-head' },
      h('div', null,
        h('p', { class: 'eyebrow' }, 'Preferences'),
        h('h1', { class: 'page-title' }, 'Settings')
      )
    )
  );

  // =========================================================
  // 1. Business profile
  // =========================================================
  const nameInput = h('input', { id: 'set-biz', class: 'input', type: 'text', value: p.businessName, maxlength: '80', placeholder: 'e.g. Mira Chen Design' });
  const ownerInput = h('input', { id: 'set-owner', class: 'input', type: 'text', value: p.ownerName, maxlength: '80', placeholder: 'Your name' });
  const curSelect = h('select', { id: 'set-currency', class: 'input' }, CURRENCIES.map((c) => h('option', { value: c.code, selected: c.code === p.currency }, c.label)));
  const jurSelect = h('select', { id: 'set-jur', class: 'input' },
    JURISDICTION_LIST.map((j) => h('option', { value: j.code, selected: j.code === p.jurisdiction }, j.name))
  );
  const jurNote = h('p', { class: 'field-hint' }, getJurisdiction(p.jurisdiction).rateNote);
  const suggestBox = h('div', { class: 'suggest-box', hidden: true });
  const profileErr = h('div', { class: 'form-error', role: 'alert', hidden: true });

  jurSelect.addEventListener('change', () => {
    const j = getJurisdiction(jurSelect.value);
    jurNote.textContent = j.rateNote;
    if (j.code === p.jurisdiction) { suggestBox.hidden = true; return; }
    suggestBox.hidden = false;
    suggestBox.replaceChildren(
      h('div', { class: 'suggest-text' },
        h('strong', null, `Suggested for ${j.name}: `),
        `${j.currency ? `currency ${j.currency} · ` : ''}tax ${j.rates.taxRate}% · costs ${j.rates.costsRate}% · cushion ${j.rates.cushionRate}%`
      ),
      h('button', {
        class: 'btn btn-ghost btn-sm', type: 'button',
        onClick: () => {
          if (j.currency) curSelect.value = j.currency;
          taxInput.value = String(j.rates.taxRate);
          costsInput.value = String(j.rates.costsRate);
          cushionInput.value = String(j.rates.cushionRate);
          suggestBox.hidden = true;
          updateSplitUI();
        },
      }, 'Apply suggested rates')
    );
  });

  const saveProfileBtn = h('button', {
    class: 'btn btn-primary', type: 'button',
    onClick: () => {
      const patch = {
        businessName: nameInput.value.trim(),
        ownerName: ownerInput.value.trim(),
        currency: curSelect.value,
        jurisdiction: jurSelect.value,
      };
      if (!patch.ownerName) {
        profileErr.hidden = false;
        profileErr.textContent = 'Add your name so the dashboard can greet you.';
        ownerInput.focus();
        return;
      }
      profileErr.hidden = true;
      app.store.updateProfile(patch);
      toast('Business profile saved.', 'success');
      app.refresh();
    },
  }, 'Save profile');

  root.appendChild(
    h('section', { class: 'card form-card', 'aria-labelledby': 'set-profile-title' },
      h('div', { class: 'form-card-head' },
        h('h2', { class: 'form-card-title', id: 'set-profile-title' }, 'Business profile'),
        h('p', { class: 'form-card-sub' }, 'Shown at the top of your invoices and used for greetings.')
      ),
      h('div', { class: 'field-row' },
        h('div', { class: 'field field--grow' }, h('label', { class: 'field-label', for: 'set-biz' }, 'Business name'), nameInput),
        h('div', { class: 'field field--grow' }, h('label', { class: 'field-label', for: 'set-owner' }, 'Your name ', h('span', { class: 'req' }, '*')), ownerInput)
      ),
      h('div', { class: 'field-row' },
        h('div', { class: 'field field--grow' }, h('label', { class: 'field-label', for: 'set-currency' }, 'Currency'), curSelect),
        h('div', { class: 'field field--grow' },
          h('label', { class: 'field-label', for: 'set-jur' }, 'Tax system'),
          jurSelect,
          jurNote
        )
      ),
      suggestBox,
      h('div', { class: 'form-card-foot' }, profileErr, saveProfileBtn)
    )
  );

  // =========================================================
  // 2. Split rules
  // =========================================================
  const taxInput = h('input', { id: 'set-tax', class: 'input input--pct', type: 'number', inputmode: 'decimal', min: '0', max: '100', step: '0.5', value: String(p.taxRate) });
  const costsInput = h('input', { id: 'set-costs', class: 'input input--pct', type: 'number', inputmode: 'decimal', min: '0', max: '100', step: '0.5', value: String(p.costsRate) });
  const cushionInput = h('input', { id: 'set-cushion', class: 'input input--pct', type: 'number', inputmode: 'decimal', min: '0', max: '100', step: '0.5', value: String(p.cushionRate) });
  const targetInput = h('input', { id: 'set-target', class: 'input input--money', type: 'number', inputmode: 'decimal', min: '0', step: '100', value: String(p.cushionTarget) });
  const pctSummary = h('div', { class: 'pct-summary' });
  const splitErr = h('div', { class: 'form-error', role: 'alert', hidden: true });

  function updateSplitUI() {
    const draft = {
      taxRate: parseNumber(taxInput.value),
      costsRate: parseNumber(costsInput.value),
      cushionRate: parseNumber(cushionInput.value),
    };
    const total = ratesTotal(draft);
    const r = normalizeRates(draft);
    const invalid = !Number.isFinite(total) || total > 100;
    const children = [
      h('span', { class: 'pct-summary-label' }, 'Yours'),
      h('strong', { class: `pct-summary-value ${invalid ? 'is-invalid' : ''}` }, `${Number.isFinite(total) ? Math.round((100 - total) * 10) / 10 : 0}%`),
    ];
    if (invalid) children.push(h('span', { class: 'pct-summary-warn' }, `Tax + costs + cushion cannot exceed 100% (now ${Number.isFinite(total) ? total : '—'}%).`));
    pctSummary.replaceChildren(...children);
    // live sample on 1,000
    const sampleAmt = 1000;
    const t = roundMoney((sampleAmt * r.tax) / 100, cur);
    const c = roundMoney((sampleAmt * r.costs) / 100, cur);
    const b = roundMoney((sampleAmt * r.cushion) / 100, cur);
    const o = roundMoney(sampleAmt - t - c - b, cur);
    pctSummary.appendChild(
      h('span', { class: 'pct-summary-sample' },
        invalid ? '' : `On ${formatMoney(sampleAmt, cur)}: tax ${formatMoney(t, cur)} · costs ${formatMoney(c, cur)} · cushion ${formatMoney(b, cur)} · yours ${formatMoney(o, cur)}`
      )
    );
    return { total, invalid };
  }
  [taxInput, costsInput, cushionInput].forEach((el) => el.addEventListener('input', () => { splitErr.hidden = true; updateSplitUI(); }));
  updateSplitUI();

  const saveSplitBtn = h('button', {
    class: 'btn btn-primary', type: 'button',
    onClick: () => {
      const tax = parseNumber(taxInput.value);
      const costs = parseNumber(costsInput.value);
      const cushion = parseNumber(cushionInput.value);
      const target = parseNumber(targetInput.value);
      const problems = [];
      if (![tax, costs, cushion].every((v) => Number.isFinite(v) && v >= 0 && v <= 100)) problems.push('Each percentage must be between 0 and 100.');
      if (Number.isFinite(tax + costs + cushion) && tax + costs + cushion > 100) problems.push('Tax, costs and cushion cannot add up to more than 100%.');
      if (!Number.isFinite(target) || target < 0) problems.push('Enter a cushion target of zero or more.');
      if (problems.length) {
        splitErr.hidden = false;
        splitErr.textContent = problems.join(' ');
        return;
      }
      splitErr.hidden = true;
      app.store.updateProfile({ taxRate: tax, costsRate: costs, cushionRate: cushion, cushionTarget: roundMoney(target, cur) });
      toast('Split rules saved — they apply to future payments.', 'success');
      app.refresh();
    },
  }, 'Save split rules');

  root.appendChild(
    h('section', { class: 'card form-card', 'aria-labelledby': 'set-split-title' },
      h('div', { class: 'form-card-head' },
        h('h2', { class: 'form-card-title', id: 'set-split-title' }, 'How each payment is split'),
        h('p', { class: 'form-card-sub' }, 'Taken in order from every payment: tax first, then costs, then a cushion top-up, and the rest is yours.')
      ),
      h('div', { class: 'field-row field-row--3' },
        h('div', { class: 'field' },
          h('label', { class: 'field-label', for: 'set-tax' }, 'Tax reserve'),
          h('div', { class: 'input-suffix-wrap' }, taxInput, h('span', { class: 'input-suffix' }, '%')),
          h('p', { class: 'field-hint' }, 'Held for the tax office.')
        ),
        h('div', { class: 'field' },
          h('label', { class: 'field-label', for: 'set-costs' }, 'Business costs'),
          h('div', { class: 'input-suffix-wrap' }, costsInput, h('span', { class: 'input-suffix' }, '%')),
          h('p', { class: 'field-hint' }, 'Pays software, workspace and other bills.')
        ),
        h('div', { class: 'field' },
          h('label', { class: 'field-label', for: 'set-cushion' }, 'Cushion'),
          h('div', { class: 'input-suffix-wrap' }, cushionInput, h('span', { class: 'input-suffix' }, '%')),
          h('p', { class: 'field-hint' }, 'Stops once your cushion target is reached.')
        )
      ),
      h('div', { class: 'field-row' },
        h('div', { class: 'field field--grow' },
          h('label', { class: 'field-label', for: 'set-target' }, 'Cushion target'),
          h('div', { class: 'input-money-wrap' }, h('span', { class: 'input-prefix' }, sym), targetInput),
          h('p', { class: 'field-hint' }, `Three months of business costs is a common target. Cushion today: ${formatMoney(bal.cushion, cur)}.`)
        )
      ),
      pctSummary,
      h('p', { class: 'panel-note' }, 'Changes apply to future payments only. Every past payment keeps the rates it was recorded with.'),
      h('div', { class: 'form-card-foot' }, splitErr, saveSplitBtn)
    )
  );

  // =========================================================
  // 3. Payday
  // =========================================================
  const freqSelect = h('select', { id: 'set-freq', class: 'input' },
    [['weekly', 'Every week'], ['biweekly', 'Every two weeks'], ['monthly', 'Every month']].map(([v, l]) => h('option', { value: v, selected: v === p.payFrequency }, l))
  );
  const payAmountInput = h('input', { id: 'set-payamount', class: 'input input--money', type: 'number', inputmode: 'decimal', min: '0', step: '50', value: String(p.payAmount) });
  const anchorInput = h('input', { id: 'set-anchor', class: 'input', type: 'date', value: p.payAnchor });
  const paydayPreview = h('div', { class: 'preview-box' });
  const payErr = h('div', { class: 'form-error', role: 'alert', hidden: true });

  function updatePayPreview() {
    const amount = parseNumber(payAmountInput.value);
    const anchor = isValidISODate(anchorInput.value) ? anchorInput.value : p.payAnchor;
    const freq = freqSelect.value;
    const runway = paydayRunway({
      ownerBalance: Math.max(0, bal.owner),
      payAmount: Number.isFinite(amount) ? amount : 0,
      anchorISO: anchor,
      frequency: freq,
      todayISO: today,
    });
    const rows = [
      h('div', { class: 'preview-line' }, h('span', null, 'Next payday'), h('strong', null, formatDate(runway.next))),
      runway.fundedCount > 0
        ? h('div', { class: 'preview-line' }, h('span', null, 'With today’s balance you are paid through'), h('strong', null, `${formatDate(runway.fundedThrough)} (${runway.fundedCount} paycheck${runway.fundedCount === 1 ? '' : 's'})`))
        : h('div', { class: 'preview-line preview-line--warn' }, h('span', null, 'Next paycheck is short by'), h('strong', null, formatMoney(runway.shortfall, cur))),
    ];
    paydayPreview.replaceChildren(...rows);
  }
  [freqSelect, payAmountInput, anchorInput].forEach((el) => el.addEventListener('input', () => { payErr.hidden = true; updatePayPreview(); }));
  [freqSelect, anchorInput].forEach((el) => el.addEventListener('change', updatePayPreview));
  updatePayPreview();

  const savePaydayBtn = h('button', {
    class: 'btn btn-primary', type: 'button',
    onClick: () => {
      const amount = parseNumber(payAmountInput.value);
      const problems = [];
      if (!Number.isFinite(amount) || amount <= 0) problems.push('Enter a target paycheck greater than zero.');
      if (!isValidISODate(anchorInput.value)) problems.push('Choose a next payday date.');
      if (problems.length) { payErr.hidden = false; payErr.textContent = problems.join(' '); return; }
      payErr.hidden = true;
      app.store.updateProfile({ payFrequency: freqSelect.value, payAmount: roundMoney(amount, cur), payAnchor: anchorInput.value });
      toast('Payday saved.', 'success');
      app.refresh();
    },
  }, 'Save payday');

  root.appendChild(
    h('section', { class: 'card form-card', 'aria-labelledby': 'set-payday-title' },
      h('div', { class: 'form-card-head' },
        h('h2', { class: 'form-card-title', id: 'set-payday-title' }, 'Payday'),
        h('p', { class: 'form-card-sub' }, 'The paycheck you want to give yourself, and how often. Selfwage tells you how far ahead you are funded.')
      ),
      h('div', { class: 'field-row field-row--3' },
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'set-freq' }, 'Frequency'), freqSelect),
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'set-payamount' }, 'Target paycheck'), h('div', { class: 'input-money-wrap' }, h('span', { class: 'input-prefix' }, sym), payAmountInput)),
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'set-anchor' }, 'Next payday'), anchorInput)
      ),
      paydayPreview,
      h('div', { class: 'form-card-foot' }, payErr, savePaydayBtn)
    )
  );

  // =========================================================
  // 4. Data & backup
  // =========================================================
  const bytes = new Blob([app.store.exportJSON()]).size;
  const kb = Math.max(0.1, bytes / 1024).toFixed(1);
  const importErr = h('div', { class: 'form-error', role: 'alert', hidden: true });
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'import-file', tabindex: '-1' });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { importErr.hidden = false; importErr.textContent = 'That file is larger than 5 MB — is it really a Selfwage backup?'; return; }
    let text = '';
    try { text = await file.text(); } catch (e) { importErr.hidden = false; importErr.textContent = 'Could not read that file.'; return; }
    const okConfirm = await confirmDialog({
      title: 'Replace your data with this backup?',
      message: 'Your current invoices, ledger and deadlines will be replaced by the contents of the file. Export a backup first if you are unsure.',
      confirmLabel: 'Import backup',
    });
    if (!okConfirm) return;
    const res = app.store.importJSON(text);
    if (!res.ok) {
      importErr.hidden = false;
      importErr.textContent = `Import failed: ${res.errors.join(' ')}`;
      return;
    }
    importErr.hidden = true;
    toast('Backup imported.', 'success');
    app.navigate('#/today');
    app.refresh();
  });

  const dataCard = h('section', { class: 'card form-card', 'aria-labelledby': 'set-data-title' },
    h('div', { class: 'form-card-head' },
      h('h2', { class: 'form-card-title', id: 'set-data-title' }, 'Data & backup'),
      h('p', { class: 'form-card-sub' }, `Everything lives in this browser (localStorage key “${STORAGE_KEY}”) · about ${kb} KB. Nothing is uploaded.`)
    ),
    h('div', { class: 'data-grid' },
      h('div', { class: 'data-item' },
        h('h3', { class: 'data-title' }, 'Take your data with you'),
        h('p', { class: 'data-text' }, 'A JSON backup holds every invoice, payment, split and deadline. CSV is a plain ledger for your accountant or spreadsheet.'),
        h('div', { class: 'data-actions' },
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onClick: () => { downloadFile(`selfwage-backup-${today}.json`, app.store.exportJSON(), 'application/json'); toast('Backup downloaded.', 'success'); } }, h('span', { class: 'btn-ico', html: icon('download', 16) }), 'Export backup (.json)'),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onClick: () => { downloadFile(`selfwage-ledger-${today}.csv`, ledgerToCSV(state), 'text/csv;charset=utf-8'); toast('Ledger CSV downloaded.', 'success'); } }, h('span', { class: 'btn-ico', html: icon('download', 16) }), 'Export ledger (.csv)'),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onClick: () => { fileInput.click(); } }, h('span', { class: 'btn-ico', html: icon('upload', 16) }), 'Import backup'),
          fileInput
        ),
        importErr
      ),
      h('div', { class: 'data-item' },
        h('h3', { class: 'data-title' }, 'Start over'),
        h('p', { class: 'data-text' }, 'Load the sample studio to explore, clear records while keeping your profile, or reset everything.'),
        h('div', { class: 'data-actions data-actions--wrap' },
          h('button', {
            class: 'btn btn-ghost btn-sm', type: 'button',
            onClick: async () => {
              const ok = await confirmDialog({ title: 'Load the sample studio?', message: 'Your current invoices, ledger and deadlines will be replaced by sample data for “Mira Chen Design”.', confirmLabel: 'Load sample' });
              if (!ok) return;
              app.loadSample();
              toast('Sample studio loaded.', 'success');
              app.navigate('#/today');
              app.refresh();
            },
          }, 'Load sample studio'),
          h('button', {
            class: 'btn btn-ghost btn-sm', type: 'button',
            onClick: async () => {
              const ok = await confirmDialog({ title: 'Clear all records?', message: 'Invoices, payments, deadlines and custom dates will be removed. Your business profile and split rules stay.', confirmLabel: 'Clear records', danger: true });
              if (!ok) return;
              app.store.clearAllData();
              toast('All records cleared.', 'success');
              app.refresh();
            },
          }, 'Clear records'),
          h('button', {
            class: 'btn btn-quiet btn-sm btn-quiet--danger', type: 'button',
            onClick: async () => {
              const ok = await confirmDialog({ title: 'Reset everything?', message: 'This erases your profile, rules and every record, and returns Selfwage to the welcome screen. Export a backup first if you might want it back.', confirmLabel: 'Reset everything', danger: true });
              if (!ok) return;
              app.store.reset();
              app.navigate('#/welcome');
              app.refresh();
            },
          }, 'Reset everything')
        )
      )
    )
  );
  root.appendChild(dataCard);

  // =========================================================
  // 5. About
  // =========================================================
  root.appendChild(
    h('section', { class: 'card about-card' },
      h('div', { class: 'about-mark', html: brandMark(34) }),
      h('div', null,
        h('h2', { class: 'about-title' }, 'Selfwage', h('span', { class: 'about-ver' }, ' v0.1.0')),
        h('p', { class: 'about-text' },
          'Payroll for one. A local-first planning tool for solo businesses: split every payment into tax, business costs, a cushion and what is yours — then pay yourself on a schedule you can trust.'
        ),
        h('p', { class: 'about-text about-text--dim' },
          'Selfwage is a planning aid, not accounting, legal or tax advice. No accounts, no bank connections, no analytics, no tracking.'
        )
      )
    )
  );
}

export function brandMark(size = 28) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 40 40" fill="none" aria-hidden="true" focusable="false">
    <rect x="2" y="2" width="36" height="36" rx="10" fill="#16302A"/>
    <path d="M20 20V7a13 13 0 0 1 13 13H20z" fill="#E9A178"/>
    <path d="M20 20h13a13 13 0 0 1-13 13V20z" fill="#8DB4D9"/>
    <path d="M20 20v13A13 13 0 0 1 7 20h13z" fill="#B6A7E0"/>
    <path d="M20 20H7a13 13 0 0 1 13-13v13z" fill="#6FC3A4"/>
    <circle cx="20" cy="20" r="3.2" fill="#FFFDF9"/>
  </svg>`;
}
