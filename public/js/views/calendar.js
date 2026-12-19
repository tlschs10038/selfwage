// Selfwage — Deadlines (tax calendar) view.

import { h, iconEl, toast, confirmDialog } from '../ui.js';
import {
  formatMoney,
  formatDate,
  relativeDayLabel,
  daysBetween,
  addDaysISO,
  parseISODate,
  isValidISODate,
} from '../format.js';
import { computeBalances, buildICS } from '../engine.js';
import { getJurisdiction } from '../taxrules.js';
import { collectDeadlines } from '../deadlines.js';
import { openTaxPayment, openAddDeadline } from '../actions.js';
import { downloadFile } from '../ui.js';
import { icon } from '../icons.js';

function monthKey(iso) {
  return iso.slice(0, 7);
}

function countdownLabel(days) {
  if (days === 0) return 'Due today';
  if (days > 0) return `in ${days} day${days === 1 ? '' : 's'}`;
  return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`;
}

function countdownShort(days) {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days > 0) return `in ${days} days`;
  return `Overdue by ${Math.abs(days)}d`;
}

export function renderCalendar(app, root) {
  const state = app.store.getState();
  const cur = state.profile.currency;
  const today = app.today();
  const meta = getJurisdiction(state.profile.jurisdiction);
  const bal = computeBalances(state);

  const from = addDaysISO(today, -180);
  const to = addDaysISO(today, 430);
  // Statutory dates that fell before this business was set up are not shown as overdue.
  const createdISO = String(state.profile.createdAt || '').slice(0, 10);
  const setupISO = isValidISODate(createdISO) ? createdISO : today;
  const presetFrom = setupISO > from ? setupISO : from;
  const all = collectDeadlines(state, from, to, presetFrom);
  const pending = all.filter((d) => !d.done);
  const upcoming = pending.filter((d) => d.date >= today);
  const overdue = pending.filter((d) => d.date < today).reverse();
  const doneList = all.filter((d) => d.done).reverse();
  const next = upcoming[0] || null;

  root.appendChild(
    h('header', { class: 'page-head' },
      h('div', null,
        h('p', { class: 'eyebrow' }, 'Filing dates'),
        h('h1', { class: 'page-title' }, 'Deadlines'),
        h('p', { class: 'page-sub' }, `${meta.name} · ${meta.short}. Dates follow the published rule and move to the next business day when the date falls on a weekend or holiday.`)
      ),
      h('div', { class: 'head-actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => openAddDeadline(app) }, h('span', { class: 'btn-ico', html: icon('plus', 16) }), 'Add deadline'),
        h('button', {
          class: 'btn btn-primary', type: 'button', disabled: pending.length === 0,
          onClick: () => {
            const ics = buildICS(upcoming.concat(overdue.slice().reverse()), `Selfwage — ${meta.short}`);
            downloadFile(`selfwage-deadlines-${today}.ics`, ics, 'text/calendar;charset=utf-8');
            toast(`${upcoming.length + overdue.length} deadline${upcoming.length + overdue.length === 1 ? '' : 's'} exported to your calendar.`, 'success');
          },
        }, h('span', { class: 'btn-ico', html: icon('download', 16) }), 'Download .ics')
      )
    )
  );

  // ---------- next-up hero ----------
  if (next) {
    const days = daysBetween(today, next.date);
    const isTax = next.kind === 'tax';
    root.appendChild(
      h('section', { class: `dl-hero ${days <= 14 ? 'dl-hero--soon' : ''}`, 'aria-labelledby': 'dl-hero-title' },
        h('div', { class: 'dl-hero-count' },
          h('span', { class: 'dl-hero-num' }, days === 0 ? 'Today' : String(days)),
          h('span', { class: 'dl-hero-unit' }, days === 0 ? '' : days === 1 ? 'day to go' : 'days to go')
        ),
        h('div', { class: 'dl-hero-main' },
          h('p', { class: 'eyebrow' }, `Next deadline · ${formatDate(next.date, 'long')}`),
          h('h2', { class: 'dl-hero-title', id: 'dl-hero-title' }, next.title),
          h('p', { class: 'dl-hero-detail' }, next.detail || ''),
          h('div', { class: 'dl-hero-foot' },
            h('span', { class: 'pill pill--region' }, next.region),
            isTax ? h('span', { class: 'pill pill--reserve' }, `Tax reserve: ${formatMoney(bal.tax, cur)}`) : null
          )
        ),
        h('div', { class: 'dl-hero-actions' },
          isTax
            ? h('button', { class: 'btn btn-primary', type: 'button', onClick: () => openTaxPayment(app, next) }, 'Record tax payment')
            : h('button', { class: 'btn btn-primary', type: 'button', onClick: () => { app.store.markDeadlineDone(next.key); toast('Deadline marked as done.', 'success'); app.refresh(); } }, 'Mark as done'),
          h('button', {
            class: 'btn btn-ghost', type: 'button',
            onClick: () => { app.store.markDeadlineDone(next.key); toast('Deadline marked as done.', 'success'); app.refresh(); },
          }, 'Mark done only')
        )
      )
    );
  } else {
    root.appendChild(
      h('section', { class: 'dl-hero dl-hero--empty' },
        h('div', { class: 'dl-hero-main' },
          h('p', { class: 'eyebrow' }, meta.name),
          h('h2', { class: 'dl-hero-title' }, 'No filing dates on the calendar yet'),
          h('p', { class: 'dl-hero-detail' },
            state.profile.jurisdiction === 'CUSTOM'
              ? 'You chose a custom schedule. Add your own filings and renewal dates — they will show up here.'
              : 'Everything generated for your jurisdiction is marked done. Add your own dates any time.'
          )
        ),
        state.profile.jurisdiction === 'CUSTOM'
          ? h('div', { class: 'dl-hero-actions' }, h('button', { class: 'btn btn-primary', type: 'button', onClick: () => openAddDeadline(app) }, 'Add your first deadline'))
          : null
      )
    );
  }

  // ---------- overdue ----------
  if (overdue.length > 0) {
    root.appendChild(
      h('section', { class: 'section' },
        h('div', { class: 'section-head' },
          h('h2', { class: 'section-title section-title--warn' }, 'Past due — still open'),
          h('p', { class: 'section-sub' }, 'These dates have passed and are not marked done. Handle them, or mark them done if they do not apply to you.')
        ),
        h('ul', { class: 'dl-list' }, overdue.map((d) => deadlineItem(app, d, today, cur, true)))
      )
    );
  }

  // ---------- timeline ----------
  const groups = [];
  for (const d of upcoming) {
    const k = monthKey(d.date);
    let g = groups[groups.length - 1];
    if (!g || g.key !== k) { g = { key: k, items: [] }; groups.push(g); }
    g.items.push(d);
  }

  root.appendChild(
    h('section', { class: 'section' },
      h('div', { class: 'section-head' },
        h('h2', { class: 'section-title' }, 'Coming up'),
        h('p', { class: 'section-sub' }, `Next 14 months · ${upcoming.length} date${upcoming.length === 1 ? '' : 's'}`)
      ),
      groups.length === 0
        ? h('div', { class: 'card empty-state empty-state--slim' },
            h('p', { class: 'empty-title' }, 'Nothing else scheduled'),
            h('p', { class: 'empty-text' }, 'Add a date above, or change your tax system in Settings.')
          )
        : groups.map((g) =>
            h('div', { class: 'dl-group' },
              h('h3', { class: 'dl-month' }, formatDate(`${g.key}-01`, 'monthYear')),
              h('ul', { class: 'dl-list' }, g.items.map((d) => deadlineItem(app, d, today, cur, false)))
            )
          )
    )
  );

  // ---------- completed ----------
  if (doneList.length > 0) {
    root.appendChild(
      h('section', { class: 'section' },
        h('div', { class: 'section-head' },
          h('h2', { class: 'section-title' }, 'Completed'),
          h('p', { class: 'section-sub' }, 'Marked done — undo if you marked one by mistake.')
        ),
        h('ul', { class: 'dl-list dl-list--done' }, doneList.map((d) => deadlineItem(app, d, today, cur, false)))
      )
    );
  }

  // ---------- sources & disclaimer ----------
  const sources = meta.sources || [];
  root.appendChild(
    h('section', { class: 'card disclaimer-card' },
      h('div', { class: 'disclaimer-ico', html: icon('info', 20) }),
      h('div', null,
        h('h2', { class: 'disclaimer-title' }, 'About these dates'),
        h('p', { class: 'disclaimer-text' },
          'Selfwage lists general statutory filing dates to help you plan. It is not tax advice, and special situations (disaster postponements, fiscal years, extensions, or your own elections) can change a date. Confirm with your tax authority or accountant before filing.'
        ),
        sources.length > 0
          ? h('ul', { class: 'source-list' },
              sources.map((s) => h('li', null, h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.label, iconEl('external', 13))))
            )
          : null,
        h('p', { class: 'disclaimer-meta' }, 'Rules reviewed 19 December 2026.')
      )
    )
  );
}

function deadlineItem(app, d, today, cur, isOverdue) {
  const days = daysBetween(today, d.date);
  const date = parseISODate(d.date);
  const dayNum = date ? String(date.getDate()) : '—';
  const mon = formatDate(d.date, 'short').split(' ')[0];
  const isDone = Boolean(d.done);
  const isTax = d.kind === 'tax';

  const actions = h('div', { class: 'dl-item-actions' });
  if (isDone) {
    actions.appendChild(
      h('button', {
        class: 'btn btn-quiet btn-sm', type: 'button',
        onClick: () => { app.store.unmarkDeadlineDone(d.key); toast('Marked as not done.', 'info'); app.refresh(); },
      }, 'Undo')
    );
  } else {
    if (isTax) {
      actions.appendChild(h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onClick: () => openTaxPayment(app, d) }, 'Record payment'));
      actions.appendChild(h('button', {
        class: 'btn btn-quiet btn-sm', type: 'button',
        onClick: () => { app.store.markDeadlineDone(d.key); toast('Deadline marked as done.', 'success'); app.refresh(); },
      }, 'Mark done'));
    } else {
      actions.appendChild(h('button', {
        class: 'btn btn-ghost btn-sm', type: 'button',
        onClick: () => { app.store.markDeadlineDone(d.key); toast('Deadline marked as done.', 'success'); app.refresh(); },
      }, 'Mark done'));
    }
    if (d.isCustom) {
      actions.appendChild(h('button', {
        class: 'icon-btn icon-btn--danger', type: 'button', 'aria-label': `Delete ${d.title}`,
        html: icon('trash', 16),
        onClick: async () => {
          const ok = await confirmDialog({ title: 'Delete this deadline?', message: `“${d.title}” will be removed from your calendar.`, confirmLabel: 'Delete', danger: true });
          if (!ok) return;
          app.store.removeCustomDeadline(d.key);
          toast('Deadline deleted.', 'success');
          app.refresh();
        },
      }));
    }
  }

  return h('li', { class: `dl-item ${isDone ? 'is-done' : ''} ${isOverdue ? 'is-overdue' : ''} ${isTax ? 'dl-item--tax' : 'dl-item--custom'}` },
    h('div', { class: 'dl-date', 'aria-hidden': 'true' },
      h('span', { class: 'dl-day' }, dayNum),
      h('span', { class: 'dl-mon' }, mon)
    ),
    h('div', { class: 'dl-main' },
      h('div', { class: 'dl-title-row' },
        h('h4', { class: 'dl-title' }, d.title),
        h('span', { class: `dl-chip dl-chip--${d.kind}` }, d.region || d.kind)
      ),
      d.detail ? h('p', { class: 'dl-detail' }, d.detail) : null,
      h('p', { class: `dl-meta ${isOverdue ? 'dl-meta--warn' : ''}` },
        isDone
          ? `Done${d.done && d.done.date ? ` ${formatDate(d.done.date, 'short')}` : ''}${d.done && d.done.amount ? ` · ${formatMoney(d.done.amount, cur)} paid` : ''}`
          : `${formatDate(d.date, 'medium')} · ${countdownShort(days)}`
      )
    ),
    actions
  );
}
