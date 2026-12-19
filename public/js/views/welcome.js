// Selfwage — welcome screen and first-run setup.

import { h, openModal, toast } from '../ui.js';
import {
  CURRENCIES,
  currencyInfo,
  formatMoney,
  formatDate,
  parseNumber,
  todayISO,
  isValidISODate,
  roundMoney,
} from '../format.js';
import { JURISDICTION_LIST, getJurisdiction } from '../taxrules.js';
import { defaultPayAnchor, ratesTotal } from '../engine.js';
import { brandMark } from './settings.js';
import { icon } from '../icons.js';

export function renderWelcome(app, root) {
  const visual = h('div', { class: 'welcome-card', 'aria-hidden': 'true' },
    h('div', { class: 'wc-top' },
      h('div', null,
        h('p', { class: 'wc-label' }, 'Client payment'),
        h('p', { class: 'wc-amount' }, '$3,800.00')
      ),
      h('span', { class: 'wc-chip' }, 'Halcyon Coffee Co.')
    ),
    h('div', { class: 'stack-bar stack-bar--tall' },
      h('span', { class: 'stack-seg stack-seg--tax', style: { width: '25%' } }),
      h('span', { class: 'stack-seg stack-seg--costs', style: { width: '12%' } }),
      h('span', { class: 'stack-seg stack-seg--cushion', style: { width: '8%' } }),
      h('span', { class: 'stack-seg stack-seg--owner', style: { width: '55%' } })
    ),
    h('ul', { class: 'wc-rows' },
      h('li', null, h('span', { class: 'dot dot--tax' }), 'Tax reserve', h('strong', null, '$950.00')),
      h('li', null, h('span', { class: 'dot dot--costs' }), 'Business costs', h('strong', null, '$456.00')),
      h('li', null, h('span', { class: 'dot dot--cushion' }), 'Cushion', h('strong', null, '$304.00')),
      h('li', { class: 'wc-row--owner' }, h('span', { class: 'dot dot--owner' }), 'Yours', h('strong', null, '$2,090.00'))
    ),
    h('div', { class: 'wc-foot' },
      h('span', { class: 'wc-check', html: icon('check', 16) }),
      h('span', null, 'Paid through Jan 25, 2027 · 2 paychecks ahead')
    )
  );

  root.appendChild(
    h('div', { class: 'welcome' },
      h('header', { class: 'welcome-top' },
        h('div', { class: 'brand brand--welcome' },
          h('span', { class: 'brand-mark', html: brandMark(34) }),
          h('span', { class: 'brand-text' }, h('span', { class: 'brand-name' }, 'Selfwage'), h('span', { class: 'brand-tag' }, 'Payroll for one'))
        )
      ),
      h('main', { class: 'welcome-hero' },
        h('div', { class: 'welcome-copy' },
          h('p', { class: 'eyebrow' }, 'For solo businesses'),
          h('h1', { class: 'welcome-title' }, 'Give yourself a real paycheck.'),
          h('p', { class: 'welcome-lead' },
            'Clients pay late. Taxes arrive later. Selfwage splits every payment the moment it lands — tax, business costs, cushion, and yours — then tells you exactly how far ahead you are paid.'
          ),
          h('ul', { class: 'welcome-points' },
            h('li', null, h('span', { class: 'pt-ico', html: icon('pie', 18) }), 'A four-way split on every payment, saved with the rates of that day'),
            h('li', null, h('span', { class: 'pt-ico', html: icon('wallet', 18) }), 'A “paid through” date instead of a vague guess'),
            h('li', null, h('span', { class: 'pt-ico', html: icon('calendar', 18) }), 'Filing dates for your tax system, ready for your calendar')
          ),
          h('div', { class: 'welcome-actions' },
            h('button', { class: 'btn btn-primary btn-lg', type: 'button', onClick: () => openSetupModal(app) }, 'Set up my business'),
            h('button', {
              class: 'btn btn-ghost btn-lg', type: 'button',
              onClick: () => {
                app.loadSample();
                app.navigate('#/today');
                toast('Sample studio loaded — look around freely.', 'success');
              },
            }, 'Explore the sample studio')
          ),
          h('p', { class: 'welcome-note' }, 'No account. No bank connection. Nothing leaves this browser.')
        ),
        visual
      ),
      h('footer', { class: 'welcome-foot' },
        h('span', null, 'Local-first · runs entirely in your browser'),
        h('span', null, 'v0.1.0')
      )
    )
  );
}

export function openSetupModal(app) {
  const today = app.today();
  const cur = app.store.getState().profile.currency || 'USD';

  const nameInput = h('input', { id: 'ob-biz', class: 'input', type: 'text', placeholder: 'e.g. Mira Chen Design', maxlength: '80' });
  const ownerInput = h('input', { id: 'ob-owner', class: 'input', type: 'text', placeholder: 'Your name', maxlength: '80' });
  const jurSelect = h('select', { id: 'ob-jur', class: 'input' }, JURISDICTION_LIST.map((j) => h('option', { value: j.code }, j.name)));
  const curSelect = h('select', { id: 'ob-currency', class: 'input' }, CURRENCIES.map((c) => h('option', { value: c.code, selected: c.code === cur }, c.label)));
  const taxInput = h('input', { id: 'ob-tax', class: 'input input--pct', type: 'number', inputmode: 'decimal', min: '0', max: '100', step: '0.5', value: '25' });
  const costsInput = h('input', { id: 'ob-costs', class: 'input input--pct', type: 'number', inputmode: 'decimal', min: '0', max: '100', step: '0.5', value: '12' });
  const cushionInput = h('input', { id: 'ob-cushion', class: 'input input--pct', type: 'number', inputmode: 'decimal', min: '0', max: '100', step: '0.5', value: '8' });
  const targetInput = h('input', { id: 'ob-target', class: 'input input--money', type: 'number', inputmode: 'decimal', min: '0', step: '100', value: '4000' });
  const freqSelect = h('select', { id: 'ob-freq', class: 'input' },
    [['monthly', 'Every month'], ['biweekly', 'Every two weeks'], ['weekly', 'Every week']].map(([v, l]) => h('option', { value: v }, l))
  );
  const payInput = h('input', { id: 'ob-pay', class: 'input input--money', type: 'number', inputmode: 'decimal', min: '0', step: '50', value: '3000' });
  const anchorInput = h('input', { id: 'ob-anchor', class: 'input', type: 'date', value: defaultPayAnchor(today) });
  const jurHint = h('p', { class: 'field-hint' }, getJurisdiction('US').rateNote);
  const yoursSummary = h('p', { class: 'ob-yours' });
  const err = h('div', { class: 'form-error', role: 'alert', hidden: true });

  function applyJurisdictionDefaults() {
    const j = getJurisdiction(jurSelect.value);
    if (j.currency) curSelect.value = j.currency;
    taxInput.value = String(j.rates.taxRate);
    costsInput.value = String(j.rates.costsRate);
    cushionInput.value = String(j.rates.cushionRate);
    jurHint.textContent = j.rateNote;
    updateYours();
  }
  jurSelect.addEventListener('change', applyJurisdictionDefaults);

  function updateYours() {
    const total = ratesTotal({ taxRate: parseNumber(taxInput.value), costsRate: parseNumber(costsInput.value), cushionRate: parseNumber(cushionInput.value) });
    const yours = Number.isFinite(total) ? roundMoney(100 - total, 'USD') : 0;
    const over = !Number.isFinite(total) || total > 100;
    yoursSummary.className = `ob-yours ${over ? 'is-invalid' : ''}`;
    yoursSummary.textContent = over ? 'Tax + costs + cushion must add up to 100% or less.' : `Yours: ${yours}% of every payment`;
  }
  [taxInput, costsInput, cushionInput].forEach((el) => el.addEventListener('input', updateYours));
  updateYours();

  const m = openModal({ title: 'Set up your business', subtitle: 'Two minutes of setup, then Selfwage does the math on every payment.', size: 'lg' });
  m.body.append(
    h('div', { class: 'field-row' },
      h('div', { class: 'field field--grow' }, h('label', { class: 'field-label', for: 'ob-owner' }, 'Your name ', h('span', { class: 'req' }, '*')), ownerInput),
      h('div', { class: 'field field--grow' }, h('label', { class: 'field-label', for: 'ob-biz' }, 'Business name'), nameInput)
    ),
    h('div', { class: 'field-row' },
      h('div', { class: 'field field--grow' }, h('label', { class: 'field-label', for: 'ob-jur' }, 'Tax system'), jurSelect, jurHint),
      h('div', { class: 'field field--grow' }, h('label', { class: 'field-label', for: 'ob-currency' }, 'Currency'), curSelect)
    ),
    h('div', { class: 'ob-section' },
      h('h3', { class: 'ob-section-title' }, 'How should each payment be split?'),
      h('div', { class: 'field-row field-row--3' },
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'ob-tax' }, 'Tax reserve'), h('div', { class: 'input-suffix-wrap' }, taxInput, h('span', { class: 'input-suffix' }, '%'))),
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'ob-costs' }, 'Business costs'), h('div', { class: 'input-suffix-wrap' }, costsInput, h('span', { class: 'input-suffix' }, '%'))),
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'ob-cushion' }, 'Cushion'), h('div', { class: 'input-suffix-wrap' }, cushionInput, h('span', { class: 'input-suffix' }, '%')))
      ),
      yoursSummary,
      h('div', { class: 'field' },
        h('label', { class: 'field-label', for: 'ob-target' }, 'Cushion target'),
        h('div', { class: 'input-money-wrap' }, h('span', { class: 'input-prefix', id: 'ob-cur-prefix' }, currencyInfo(curSelect.value).symbol), targetInput),
        h('p', { class: 'field-hint' }, 'The cushion stops filling once it reaches this amount. You can change it later.')
      )
    ),
    h('div', { class: 'ob-section' },
      h('h3', { class: 'ob-section-title' }, 'Your payday'),
      h('div', { class: 'field-row field-row--3' },
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'ob-freq' }, 'Frequency'), freqSelect),
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'ob-pay' }, 'Target paycheck'), h('div', { class: 'input-money-wrap' }, h('span', { class: 'input-prefix', id: 'ob-cur-prefix2' }, currencyInfo(curSelect.value).symbol), payInput)),
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'ob-anchor' }, 'Next payday'), anchorInput)
      )
    ),
    err
  );
  curSelect.addEventListener('change', () => {
    const sym = currencyInfo(curSelect.value).symbol;
    const p1 = m.body.querySelector('#ob-cur-prefix'); if (p1) p1.textContent = sym;
    const p2 = m.body.querySelector('#ob-cur-prefix2'); if (p2) p2.textContent = sym;
  });

  m.footer.append(
    h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => m.close() }, 'Cancel'),
    h('button', {
      class: 'btn btn-primary', type: 'button',
      onClick: () => {
        const ownerName = ownerInput.value.trim();
        const tax = parseNumber(taxInput.value);
        const costs = parseNumber(costsInput.value);
        const cushion = parseNumber(cushionInput.value);
        const target = parseNumber(targetInput.value);
        const pay = parseNumber(payInput.value);
        const problems = [];
        if (!ownerName) problems.push('Add your name so the dashboard can greet you.');
        if (![tax, costs, cushion].every((v) => Number.isFinite(v) && v >= 0 && v <= 100)) problems.push('Each percentage must be between 0 and 100.');
        if (Number.isFinite(tax + costs + cushion) && tax + costs + cushion > 100) problems.push('Tax, costs and cushion cannot add up to more than 100%.');
        if (!Number.isFinite(target) || target < 0) problems.push('Enter a cushion target of zero or more.');
        if (!Number.isFinite(pay) || pay <= 0) problems.push('Enter a target paycheck greater than zero.');
        if (!isValidISODate(anchorInput.value)) problems.push('Choose your next payday.');
        if (problems.length) {
          err.hidden = false;
          err.textContent = problems.join(' ');
          if (!ownerName) ownerInput.focus();
          return;
        }
        err.hidden = true;
        app.store.onboard({
          ownerName,
          businessName: nameInput.value.trim(),
          currency: curSelect.value,
          jurisdiction: jurSelect.value,
          taxRate: tax,
          costsRate: costs,
          cushionRate: cushion,
          cushionTarget: roundMoney(target, curSelect.value),
          payFrequency: freqSelect.value,
          payAmount: roundMoney(pay, curSelect.value),
          payAnchor: anchorInput.value,
        });
        m.close();
        app.navigate('#/today');
        toast('You’re all set. Record a payment or send your first invoice.', 'success');
        app.refresh();
      },
    }, 'Start using Selfwage')
  );
}
