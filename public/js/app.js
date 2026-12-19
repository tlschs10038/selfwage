// Selfwage — app bootstrap, hash router and navigation.

import { createStore } from './store.js';
import { h, clear, toast } from './ui.js';
import { todayISO } from './format.js';
import { icon } from './icons.js';
import { buildSampleState } from './sample.js';
import { renderWelcome } from './views/welcome.js';
import { renderToday } from './views/today.js';
import { renderInvoiceList, renderInvoiceDetail, renderInvoiceComposer } from './views/invoices.js';
import { renderMoney } from './views/money.js';
import { renderCalendar } from './views/calendar.js';
import { renderSettings } from './views/settings.js';

const NAV = [
  { key: 'today', href: '#/today', label: 'Today', icon: 'today' },
  { key: 'invoices', href: '#/invoices', label: 'Invoices', icon: 'invoices' },
  { key: 'money', href: '#/money', label: 'Money', icon: 'money' },
  { key: 'calendar', href: '#/calendar', label: 'Deadlines', icon: 'calendar' },
  { key: 'settings', href: '#/settings', label: 'Settings', icon: 'settings' },
];

const store = createStore();

const app = {
  store,
  today: () => todayISO(),
  refresh: () => render({ keepScroll: true }),
  navigate: (hash) => {
    if (location.hash === hash) render();
    else location.hash = hash;
  },
  loadSample: () => {
    store.loadSample(buildSampleState(todayISO()));
  },
};

let lastRouteKey = null;

function parseRoute() {
  const raw = location.hash || '#/today';
  const path = raw.replace(/^#/, '').split('?')[0];
  const seg = path.split('/').filter(Boolean).map((s) => {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  });
  if (seg.length === 0 || seg[0] === 'today') return { name: 'today', nav: 'today' };
  if (seg[0] === 'invoices') {
    if (seg[1] === 'new') return { name: 'invoice-new', nav: 'invoices' };
    if (seg[1]) {
      if (seg[2] === 'edit') return { name: 'invoice-edit', nav: 'invoices', id: seg[1] };
      return { name: 'invoice-detail', nav: 'invoices', id: seg[1] };
    }
    return { name: 'invoices', nav: 'invoices' };
  }
  if (seg[0] === 'money') return { name: 'money', nav: 'money' };
  if (seg[0] === 'calendar') return { name: 'calendar', nav: 'calendar' };
  if (seg[0] === 'settings') return { name: 'settings', nav: 'settings' };
  if (seg[0] === 'welcome') return { name: 'welcome', nav: null };
  return { name: 'today', nav: 'today' };
}

function buildNav() {
  const sidebarNav = document.getElementById('sidebar-nav');
  const tabbar = document.getElementById('tabbar');
  if (sidebarNav) {
    sidebarNav.replaceChildren(
      ...NAV.map((n) =>
        h('a', { class: 'nav-link', href: n.href, dataset: { nav: n.key } },
          h('span', { class: 'nav-ico', html: icon(n.icon, 20) }),
          h('span', { class: 'nav-label' }, n.label)
        )
      )
    );
  }
  if (tabbar) {
    tabbar.replaceChildren(
      ...NAV.map((n) =>
        h('a', { class: 'tab-link', href: n.href, dataset: { nav: n.key } },
          h('span', { class: 'tab-ico', html: icon(n.icon, 21) }),
          h('span', { class: 'tab-label' }, n.label)
        )
      )
    );
  }
}

function updateNav(activeKey) {
  document.querySelectorAll('[data-nav]').forEach((el) => {
    const on = el.dataset.nav === activeKey;
    el.classList.toggle('is-active', on);
    if (on) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  const titles = { today: 'Today', invoices: 'Invoices', money: 'Money', calendar: 'Deadlines', settings: 'Settings' };
  document.title = activeKey ? `${titles[activeKey] || 'Selfwage'} · Selfwage` : 'Selfwage — Payroll for one';
}

function render({ keepScroll = false } = {}) {
  const state = store.getState();
  const onboarding = !state.meta.onboarded;
  document.body.classList.toggle('is-onboarding', onboarding);

  const route = onboarding ? { name: 'welcome', nav: null } : parseRoute();
  const view = document.getElementById('view');
  const routeKey = `${route.name}:${route.id || ''}:${onboarding ? 'ob' : 'app'}`;

  clear(view);

  try {
    switch (route.name) {
      case 'welcome': renderWelcome(app, view); break;
      case 'today': renderToday(app, view); break;
      case 'invoices': renderInvoiceList(app, view); break;
      case 'invoice-new': renderInvoiceComposer(app, view, null); break;
      case 'invoice-edit': renderInvoiceComposer(app, view, route.id); break;
      case 'invoice-detail': renderInvoiceDetail(app, view, route.id); break;
      case 'money': renderMoney(app, view); break;
      case 'calendar': renderCalendar(app, view); break;
      case 'settings': renderSettings(app, view); break;
      default: renderToday(app, view);
    }
  } catch (err) {
    console.error(err);
    view.appendChild(
      h('div', { class: 'card empty-state empty-state--page' },
        h('h2', { class: 'empty-title' }, 'Something went wrong on this screen'),
        h('p', { class: 'empty-text' }, 'Your data is safe. Try reloading, or go back to Today.'),
        h('div', { class: 'empty-actions' }, h('a', { class: 'btn btn-primary', href: '#/today' }, 'Back to Today'))
      )
    );
  }

  updateNav(route.nav);

  if (!keepScroll && routeKey !== lastRouteKey) {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }
  lastRouteKey = routeKey;
}

// ---------- boot ----------

buildNav();
store.setOnPersistError((msg) => toast(msg, 'error'));

window.addEventListener('hashchange', () => render());

render();

const warning = store.getLoadWarning();
if (warning) {
  toast(warning, 'error');
}
