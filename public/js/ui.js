// Selfwage — tiny DOM helper, toasts, modal dialogs and file downloads.

import { icon } from './icons.js';

/** Create an element. Children are appended as text nodes unless they are nodes. */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      setProp(el, k, v);
    }
  }
  append(el, children);
  return el;
}

function setProp(el, k, v) {
  if (k === 'class' || k === 'className') { el.className = v; return; }
  if (k === 'html') { el.innerHTML = v; return; } // trusted static markup only (icons)
  if (k === 'text') { el.textContent = v; return; }
  if (k === 'dataset') { Object.assign(el.dataset, v); return; }
  if (k === 'style') {
    if (typeof v === 'string') el.setAttribute('style', v);
    else Object.assign(el.style, v);
    return;
  }
  if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'readOnly' || k === 'required' || k === 'autofocus' || k === 'hidden' || k === 'multiple') {
    try { el[k] = v; } catch (e) { /* ignore */ }
    if (['disabled', 'required', 'readOnly', 'hidden'].includes(k)) {
      if (v) el.setAttribute(k.toLowerCase(), '');
      else el.removeAttribute(k.toLowerCase());
    }
    return;
  }
  if (k.startsWith('on') && typeof v === 'function') {
    el.addEventListener(k.slice(2).toLowerCase(), v);
    return;
  }
  el.setAttribute(k === 'htmlFor' ? 'for' : k, v === true ? '' : String(v));
}

function append(el, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) { append(el, child); continue; }
    if (child instanceof Node) { el.appendChild(child); continue; }
    el.appendChild(document.createTextNode(String(child)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function iconEl(name, size = 20, className = '') {
  return h('span', { class: `icon-wrap ${className}`.trim(), html: icon(name, size) });
}

export function moneyClass(kind) {
  return { tax: 'tax', costs: 'costs', cushion: 'cushion', owner: 'owner' }[kind] || '';
}

// ---------- toasts ----------

export function toast(message, kind = 'info') {
  let host = document.getElementById('toasts');
  if (!host) {
    host = h('div', { id: 'toasts', class: 'toasts', 'aria-live': 'polite', 'aria-atomic': 'false' });
    document.body.appendChild(host);
  }
  const glyph = kind === 'error' ? 'alert' : kind === 'success' ? 'check' : 'info';
  const el = h('div', { class: `toast toast--${kind}`, role: kind === 'error' ? 'alert' : 'status' },
    h('span', { class: 'toast-icon', html: icon(glyph, 18) }),
    h('span', { class: 'toast-text' }, message)
  );
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-in'));
  const timer = setTimeout(() => {
    el.classList.remove('is-in');
    setTimeout(() => el.remove(), 260);
  }, kind === 'error' ? 6000 : 3800);
  el.addEventListener('click', () => {
    clearTimeout(timer);
    el.classList.remove('is-in');
    setTimeout(() => el.remove(), 260);
  });
}

// ---------- modals ----------

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function visibleFocusable(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement);
}

let openModals = 0;

export function openModal({ title, subtitle = '', size = 'md', onClose = null }) {
  const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const titleId = `modal-title-${Math.random().toString(36).slice(2, 8)}`;

  const overlay = h('div', { class: 'modal-overlay' });
  const closeBtn = h('button', {
    class: 'icon-btn modal-close', type: 'button', 'aria-label': 'Close dialog',
    html: icon('x', 20), onClick: () => close(),
  });
  const body = h('div', { class: 'modal-body' });
  const footer = h('div', { class: 'modal-footer' });
  const titleEl = h('h2', { class: 'modal-title', id: titleId }, title);
  const subtitleEl = subtitle ? h('p', { class: 'modal-sub' }, subtitle) : null;
  const dialog = h('div', { class: `modal modal--${size}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('div', { class: 'modal-head' },
      h('div', { class: 'modal-title-wrap' }, titleEl, subtitleEl),
      closeBtn
    ),
    body,
    footer
  );
  overlay.appendChild(dialog);

  let closed = false;
  function close(result) {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeydown, true);
    overlay.classList.remove('is-in');
    const finish = () => {
      overlay.remove();
      openModals = Math.max(0, openModals - 1);
      if (openModals === 0) document.body.classList.remove('modal-open');
      if (previouslyFocused && document.contains(previouslyFocused)) {
        try { previouslyFocused.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }
      if (typeof onClose === 'function') onClose(result);
    };
    setTimeout(finish, 160);
  }

  function onKeydown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab') {
      const items = visibleFocusable(dialog);
      if (items.length === 0) { e.preventDefault(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) close();
  });

  document.addEventListener('keydown', onKeydown, true);
  openModals += 1;
  document.body.classList.add('modal-open');
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('is-in'));

  // Focus the first input inside the body, or the dialog itself.
  setTimeout(() => {
    const target = body.querySelector('input:not([type="hidden"]):not([disabled]), select, textarea') || visibleFocusable(dialog)[0] || closeBtn;
    try { target.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }, 30);

  return { overlay, dialog, body, footer, close, titleEl, subtitleEl };
}

export function confirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let result = false;
    const m = openModal({ title, size: 'sm', onClose: () => resolve(result) });
    m.body.appendChild(h('p', { class: 'confirm-text' }, message));
    m.footer.append(
      h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => m.close() }, cancelLabel),
      h('button', {
        class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, type: 'button',
        onClick: () => { result = true; m.close(); },
      }, confirmLabel)
    );
  });
}

export function downloadFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, style: 'display:none' });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 500);
}

export function field({ label, id, hint = '', error = '', control }) {
  return h('div', { class: 'field' },
    h('label', { class: 'field-label', for: id }, label),
    control,
    hint ? h('p', { class: 'field-hint', id: `${id}-hint` }, hint) : null,
    h('p', { class: 'field-error', id: `${id}-error`, role: 'alert' })
  );
}
