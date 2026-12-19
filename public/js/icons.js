// Selfwage — inline SVG icons (static strings, stroke = currentColor).

const PATHS = {
  today: '<path d="M4 19V9.5a8 8 0 0 1 16 0V19"/><path d="M2.5 19h19"/><path d="M12 19v-6"/><path d="M12 13l3.2-3.2"/>',
  invoices: '<path d="M6 2.75h8.5L19 7.25v14l-2.6-1.6-2.2 1.6-2.2-1.6-2.2 1.6-2.2-1.6L6 19.25v-16.5z"/><path d="M14 2.75v4.5h5"/><path d="M9 11h6M9 14.5h6"/>',
  money: '<rect x="2.75" y="6" width="18.5" height="12" rx="2.5"/><path d="M2.75 10.2h18.5"/><circle cx="16.6" cy="14.2" r="1.05" fill="currentColor" stroke="none"/>',
  calendar: '<rect x="3.25" y="4.75" width="17.5" height="16" rx="2.5"/><path d="M3.25 9.5h17.5"/><path d="M8 2.75v3.6M16 2.75v3.6"/><path d="M8 14h2.2M13.8 14H16M8 17.4h2.2"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2.2"/><circle cx="8" cy="17" r="2.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowUpRight: '<path d="M7 17L17 7M8.5 7H17v8.5"/>',
  arrowDownLeft: '<path d="M17 7L7 17M15.5 17H7V8.5"/>',
  check: '<path d="M4.5 12.5l5 5L19.5 6.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  alert: '<path d="M12 3.6L2.8 19.2h18.4L12 3.6z"/><path d="M12 9.6v4.6"/><circle cx="12" cy="16.6" r="0.9" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.3l3.4 2"/>',
  download: '<path d="M12 3.5v11.5M7.5 10.5L12 15l4.5-4.5"/><path d="M4 19.5h16"/>',
  upload: '<path d="M12 15.5V4M7.5 8.5L12 4l4.5 4.5"/><path d="M4 19.5h16"/>',
  trash: '<path d="M4.5 6.75h15M9.2 6.75V4.5h5.6v2.25M6.5 6.75l.9 13h9.2l.9-13M10 10.5v6M14 10.5v6"/>',
  edit: '<path d="M4 20h4.2L19 9.2l-4.2-4.2L4 15.8V20z"/><path d="M13.2 6.6l4.2 4.2"/>',
  printer: '<path d="M7 8.5V3.5h10v5"/><rect x="3.5" y="8.5" width="17" height="8.5" rx="2"/><path d="M7 14h10v6.5H7z"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>',
  shield: '<path d="M12 3l7.5 3v5.6c0 4.4-3 8-7.5 9.4-4.5-1.4-7.5-5-7.5-9.4V6L12 3z"/><path d="M8.8 12.1l2.3 2.3 4.3-4.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.2"/><circle cx="12" cy="7.9" r="0.95" fill="currentColor" stroke="none"/>',
  chevronRight: '<path d="M9 5.5l6.5 6.5L9 18.5"/>',
  chevronLeft: '<path d="M15 5.5L8.5 12 15 18.5"/>',
  sparkle: '<path d="M12 3.2l1.9 5.1 5.1 1.9-5.1 1.9L12 17.2l-1.9-5.1L5 10.2l5.1-1.9L12 3.2z"/><path d="M18.5 15.5l.8 2.1 2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8.8-2.1z"/>',
  wallet: '<path d="M3.5 7.5a2.5 2.5 0 0 1 2.5-2.5h11.5v3.5"/><rect x="3.5" y="7.5" width="17" height="12.5" rx="2.5"/><path d="M16.5 13.5h2"/>',
  user: '<circle cx="12" cy="8.2" r="4"/><path d="M4.5 20.2c1.2-3.6 4-5.4 7.5-5.4s6.3 1.8 7.5 5.4"/>',
  briefcase: '<rect x="3" y="7.2" width="18" height="13" rx="2.5"/><path d="M8.5 7.2V5.3A2 2 0 0 1 10.5 3.3h3a2 2 0 0 1 2 2v1.9M3 12.6h18"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.8 6.5L12 12.8l8.2-6.3"/>',
  repeat: '<path d="M4 11.2a7.5 7.5 0 0 1 12.8-5.3L19 8.2M19.5 4.5v3.7h-3.7"/><path d="M20 12.8a7.5 7.5 0 0 1-12.8 5.3L5 15.8M4.5 19.5v-3.7h3.7"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.6a4 4 0 0 1 8 0v2.9"/><circle cx="12" cy="15.4" r="1.15" fill="currentColor" stroke="none"/>',
  pie: '<path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5H12V3.5z"/><path d="M15 3.9a8.5 8.5 0 0 1 5.1 5.1H15V3.9z"/>',
  flag: '<path d="M5.5 21V4.2M5.5 4.5h11l-2 3.8 2 3.8h-11"/>',
  receipt: '<path d="M5.5 3.2h13v17.6l-2.6-1.7-2.4 1.7-2.5-1.7-2.5 1.7-3-1.7V3.2z"/><path d="M8.8 8h6.4M8.8 11.5h6.4M8.8 15h4"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
  external: '<path d="M14 4.5h5.5V10M19 5L10.5 13.5M9 5.5H5.5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V14.5"/>',
};

export function icon(name, size = 20, className = '') {
  const body = PATHS[name] || '';
  return `<svg class="icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}
