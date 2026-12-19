// Selfwage — state store with localStorage persistence.
// The whole app state is one JSON document. Every mutation goes through an
// action here, is saved immediately, and notifies subscribers.

import {
  STORAGE_KEY,
  STATE_VERSION,
  emptyState,
  splitPayment,
  computeBalances,
  validateImportedState,
} from './engine.js';
import { todayISO, uid, roundMoney } from './format.js';

function safeStorage() {
  try {
    const k = '__sw_probe__';
    window.localStorage.setItem(k, '1');
    window.localStorage.removeItem(k);
    return window.localStorage;
  } catch (e) {
    return null;
  }
}

export function createStore() {
  const storage = safeStorage();
  const listeners = new Set();
  let state = null;
  let loadWarning = null;
  let saveError = null;
  let onPersistError = null;

  function readStorage() {
    if (!storage) {
      loadWarning = 'This browser blocks local storage, so changes will be lost when you close the tab.';
      return null;
    }
    let raw = null;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return null;
    }
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      const checked = validateImportedState(parsed);
      if (checked.ok) return checked.state;
      loadWarning = 'Your saved data could not be read, so Selfwage started fresh. The unreadable copy is kept as "selfwage.v1.corrupt" in this browser.';
      try { storage.setItem(`${STORAGE_KEY}.corrupt`, raw); } catch (e) { /* ignore */ }
      return null;
    } catch (e) {
      loadWarning = 'Your saved data was damaged, so Selfwage started fresh. The damaged copy is kept as "selfwage.v1.corrupt" in this browser.';
      try { storage.setItem(`${STORAGE_KEY}.corrupt`, raw); } catch (err) { /* ignore */ }
      return null;
    }
  }

  function persist() {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
      saveError = null;
      return true;
    } catch (e) {
      saveError = e && e.name === 'QuotaExceededError'
        ? 'Browser storage is full. Export a backup, then clear some data.'
        : 'Could not save to this browser\u2019s storage.';
      if (typeof onPersistError === 'function') onPersistError(saveError);
      return false;
    }
  }

  function notify() {
    for (const fn of listeners) {
      try { fn(state); } catch (e) { console.error(e); }
    }
  }

  function commit(next, { touch = true } = {}) {
    if (touch) next.profile.updatedAt = new Date().toISOString();
    state = next;
    persist();
    notify();
    return state;
  }

  function mutate(fn) {
    const draft = structuredClone(state);
    fn(draft);
    return commit(draft);
  }

  // ---------- init ----------

  state = readStorage();
  if (!state) state = emptyState(todayISO());

  // ---------- store API ----------

  const api = {
    getState: () => state,
    getLoadWarning: () => loadWarning,
    clearLoadWarning() { loadWarning = null; },
    getSaveError: () => saveError,
    setOnPersistError(fn) { onPersistError = fn; },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    onboard(patch) {
      return mutate((d) => {
        Object.assign(d.profile, patch);
        d.profile.updatedAt = new Date().toISOString();
        d.meta.onboarded = true;
      });
    },

    updateProfile(patch) {
      return mutate((d) => {
        Object.assign(d.profile, patch);
      });
    },

    loadSample(sampleState) {
      state = sampleState;
      persist();
      notify();
      return state;
    },

    reset() {
      const fresh = emptyState(todayISO());
      state = fresh;
      persist();
      notify();
      return state;
    },

    clearAllData() {
      // Keep the business profile, remove every record.
      return mutate((d) => {
        d.invoices = [];
        d.ledger = [];
        d.deadlines = { done: {}, custom: [] };
        d.meta.sample = false;
      });
    },

    // ----- invoices -----

    saveInvoice(invoice) {
      return mutate((d) => {
        const now = new Date().toISOString();
        const idx = d.invoices.findIndex((i) => i.id === invoice.id);
        if (idx >= 0) {
          d.invoices[idx] = { ...d.invoices[idx], ...invoice, updatedAt: now };
        } else {
          d.invoices.push({ ...invoice, id: invoice.id || uid('inv'), createdAt: now, updatedAt: now });
        }
      });
    },

    deleteInvoice(id) {
      return mutate((d) => {
        const inv = d.invoices.find((i) => i.id === id);
        if (!inv) return;
        if (inv.status === 'paid') throw new Error('A paid invoice is part of your records and cannot be deleted.');
        d.invoices = d.invoices.filter((i) => i.id !== id);
        if (inv && inv.status === 'sent') { /* nothing else to clean */ }
      });
    },

    markInvoiceSent(id) {
      return mutate((d) => {
        const inv = d.invoices.find((i) => i.id === id);
        if (!inv) return;
        inv.status = 'sent';
        inv.updatedAt = new Date().toISOString();
      });
    },

    // ----- ledger -----

    /**
     * Record money received. If invoiceId is given, the invoice is marked paid.
     * The split is computed with the cushion balance at this moment and the
     * rates are stored on the entry so later rate changes never rewrite history.
     */
    recordPayment({ invoiceId = null, amount, date, memo = '' }) {
      let created = null;
      let warning = null;
      const next = mutate((d) => {
        const cur = d.profile.currency;
        const amt = roundMoney(Number(amount), cur);
        if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter an amount greater than zero.');
        const bal = computeBalances(d);
        const split = splitPayment({ amount: amt, profile: d.profile, cushionBalance: bal.cushion, currency: cur });
        const entry = {
          id: uid('txn'),
          type: 'payment',
          date: date || todayISO(),
          amount: amt,
          memo,
          invoiceId,
          split: { tax: split.tax, costs: split.costs, cushion: split.cushion, owner: split.owner, rates: split.rates },
          createdAt: new Date().toISOString(),
        };
        d.ledger.push(entry);
        created = entry;
        if (invoiceId) {
          const inv = d.invoices.find((i) => i.id === invoiceId);
          if (inv) {
            inv.status = 'paid';
            inv.paidAt = entry.date;
            inv.updatedAt = new Date().toISOString();
          }
        }
      });
      return { state: next, entry: created, warning };
    },

    recordExpense({ amount, date, memo = '', category = 'Other' }) {
      let created = null;
      const next = mutate((d) => {
        const cur = d.profile.currency;
        const amt = roundMoney(Number(amount), cur);
        if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter an amount greater than zero.');
        const entry = {
          id: uid('txn'),
          type: 'expense',
          date: date || todayISO(),
          amount: amt,
          memo,
          category,
          createdAt: new Date().toISOString(),
        };
        d.ledger.push(entry);
        created = entry;
      });
      return { state: next, entry: created };
    },

    recordDraw({ amount, date, memo = 'Owner paycheck' }) {
      let created = null;
      const next = mutate((d) => {
        const cur = d.profile.currency;
        const amt = roundMoney(Number(amount), cur);
        if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter an amount greater than zero.');
        const bal = computeBalances(d);
        if (amt > bal.owner + 1e-9) {
          throw new Error('That is more than what is yours to pay yourself right now.');
        }
        const entry = {
          id: uid('txn'),
          type: 'draw',
          date: date || todayISO(),
          amount: amt,
          memo: memo || 'Owner paycheck',
          createdAt: new Date().toISOString(),
        };
        d.ledger.push(entry);
        created = entry;
      });
      return { state: next, entry: created };
    },

    recordTaxPayment({ amount, date, memo = 'Tax payment', deadlineKey = null }) {
      let created = null;
      const next = mutate((d) => {
        const cur = d.profile.currency;
        const amt = roundMoney(Number(amount), cur);
        if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter an amount greater than zero.');
        const entry = {
          id: uid('txn'),
          type: 'tax_payment',
          date: date || todayISO(),
          amount: amt,
          memo,
          deadlineKey,
          createdAt: new Date().toISOString(),
        };
        d.ledger.push(entry);
        created = entry;
        if (deadlineKey) {
          if (!d.deadlines) d.deadlines = { done: {}, custom: [] };
          d.deadlines.done[deadlineKey] = { date: entry.date, amount: amt, txnId: entry.id };
        }
      });
      return { state: next, entry: created };
    },

    // ----- deadlines -----

    markDeadlineDone(key, info = {}) {
      return mutate((d) => {
        if (!d.deadlines) d.deadlines = { done: {}, custom: [] };
        d.deadlines.done[key] = { date: info.date || todayISO(), amount: info.amount || null };
      });
    },

    unmarkDeadlineDone(key) {
      return mutate((d) => {
        if (!d.deadlines) d.deadlines = { done: {}, custom: [] };
        delete d.deadlines.done[key];
      });
    },

    addCustomDeadline({ title, date, note = '' }) {
      let created = null;
      const next = mutate((d) => {
        if (!d.deadlines) d.deadlines = { done: {}, custom: [] };
        created = { id: uid('dl'), title, date, note };
        d.deadlines.custom.push(created);
      });
      return { state: next, deadline: created };
    },

    removeCustomDeadline(id) {
      return mutate((d) => {
        if (!d.deadlines) return;
        d.deadlines.custom = d.deadlines.custom.filter((c) => c.id !== id);
        delete d.deadlines.done[id];
      });
    },

    // ----- backup -----

    exportJSON() {
      return JSON.stringify(state, null, 2);
    },

    importJSON(text) {
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        return { ok: false, errors: ['That file is not valid JSON.'] };
      }
      const checked = validateImportedState(parsed);
      if (!checked.ok) return checked;
      state = checked.state;
      persist();
      notify();
      return { ok: true, errors: [] };
    },
  };

  return api;
}

export { STORAGE_KEY, STATE_VERSION };
