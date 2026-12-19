// Selfwage — merges generated statutory deadlines with custom ones and done state.

import { generateDeadlines } from './taxrules.js';
import { addDaysISO } from './format.js';

export function collectDeadlines(state, fromISO, toISO, presetFromISO = null) {
  const jurisdiction = state.profile.jurisdiction;
  const preset = generateDeadlines(jurisdiction, presetFromISO || fromISO, toISO);
  const custom = (state.deadlines && state.deadlines.custom ? state.deadlines.custom : [])
    .filter((c) => c.date >= fromISO && c.date <= toISO)
    .map((c) => ({
      key: c.id,
      date: c.date,
      title: c.title,
      detail: c.note || 'Added by you',
      kind: 'custom',
      region: 'Custom',
      isCustom: true,
    }));
  const done = (state.deadlines && state.deadlines.done) || {};
  return [...preset, ...custom]
    .map((d) => ({ ...d, done: done[d.key] ? done[d.key] : null }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.title).localeCompare(String(b.title))));
}

export function nextDeadline(state, todayISO) {
  const list = collectDeadlines(state, todayISO, addDaysISO(todayISO, 430)).filter((d) => !d.done);
  return list[0] || null;
}

export function upcomingDeadlines(state, todayISO, days = 30) {
  return collectDeadlines(state, todayISO, addDaysISO(todayISO, days)).filter((d) => !d.done);
}
