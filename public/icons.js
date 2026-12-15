// Line icons (24x24, drawn to match each other). Colour comes from `currentColor`.
const P = {
  moon: '<path d="M19.5 14.2A8 8 0 1 1 9.8 4.5a6.4 6.4 0 0 0 9.7 9.7z"/><path d="M15 3.5h4l-4 4h4"/>',
  moonDay: '<path d="M18.5 15.5A7 7 0 1 1 8.5 5.5a5.6 5.6 0 0 0 10 10z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>',
  bottle: '<path d="M10.2 2.5h3.6l.4 2.2h-4.4z"/><path d="M9.2 7c0-1.2.6-2.3 1.4-2.3h2.8c.8 0 1.4 1.1 1.4 2.3"/><path d="M8.2 9.5c0-1.4 1-2.5 2.2-2.5h3.2c1.2 0 2.2 1.1 2.2 2.5v9.4a2.6 2.6 0 0 1-2.6 2.6h-2.4a2.6 2.6 0 0 1-2.6-2.6z"/><path d="M8.2 12.5h3M8.2 16h3"/>',
  nursing: '<path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.7a4.3 4.3 0 0 1 7.5 2.6c0 5.6-7.5 10.2-7.5 10.2z"/>',
  pump: '<path d="M12 3s6 6.2 6 10.5a6 6 0 0 1-12 0C6 9.2 12 3 12 3z"/><path d="M9.2 14a2.8 2.8 0 0 0 2.8 2.8"/>',
  diaper: '<path d="M3 6.5h18V10c0 5-4 8.6-9 10.5C7 18.6 3 15 3 10z"/><path d="M3 6.5c1.6 1.7 4.2 2.7 9 2.7s7.4-1 9-2.7"/><path d="M6.2 9v1.6M17.8 9v1.6"/>',
  check: '<path d="M5 12.8l4.2 4.2L19 7"/>',
};
export const icon = (name, size = 28) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
