// One stroke vocabulary for the console, map controls and printout.
const shapes = {
  monitor: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  wave: '<path d="M2 9v6m4-9v12m4-15v18m4-13v8m4-11v14m4-10v6"/>',
  wire: '<path d="m7 6-6 6 6 6m10-12 6 6-6 6M14 4l-4 16"/>',
  folder: '<path d="M2 18V6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM2 10h20"/>',
  file: '<path d="M5 2h10l4 4v16H5zM14 2v5h5M8 11h8m-8 4h8m-8 4h5"/>',
  moon: '<path d="M21 14A9.2 9.2 0 0 1 10 3a9.3 9.3 0 1 0 11 11Z"/>',
  pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  muted: '<path d="M3 9h4l5-5v16l-5-5H3zM17 9l6 6m0-6-6 6"/>',
  sound: '<path d="M2 9h4l5-5v16l-5-5H2zM15 8q4 4 0 8m3-11q7 7 0 14"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9 9c0-4 6-4 6 0 0 2.5-3 2.5-3 5m0 2.8v.5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  arrow: '<path d="M3 12h18m-7-7 7 7-7 7"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/>',
  expand: '<path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/>',
  lamp: '<path d="M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9zM9 20h6m-5 3h4M12 17V9m-2 0h4"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  open: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8-1m-4 8v3"/>',
  film: '<circle cx="11" cy="11" r="9"/><path d="M11 20h11M11 6v1m0 8v1m-5-5h1m8 0h1" stroke-width="2.5"/>',
  eye: '<path d="M1 12q11-15 22 0-11 15-22 0Z"/><circle cx="12" cy="12" r="3"/>',
  tunnel: '<path d="M2 20v-9a10 10 0 0 1 20 0v9ZM6 20v-9a6 6 0 0 1 12 0v9M9 20l2-5m4 5-2-5"/>',
  flare: '<path d="M3 20l9-9m-7 11 9-9M9 12l4 4m2-14v4m7 3h-4m3-6-3 3M9 4l2 2m7 7 2 2"/>',
  key: '<circle cx="7" cy="15" r="5"/><path d="M11 11l9-9m-4 4 3 3m0-6 3 3"/>',
  gate: '<path d="M3 21V3h18v18H3Zm4 0V7h10v14m-5-14v14M9 14v-1m6 1v-1"/>',
  boat: '<path d="m2 12 10-4 10 4-3 6m-14 0-3-6m4-2V5h12v5M12 2v3M2 21q3 2 5-1 5 3 10 0 2 3 5 1"/>',
  ghost: '<path d="M4 22V10a8 8 0 0 1 16 0v12l-4-3-4 3-4-3zM9 10v2m6-2v2"/>',
  alert: '<path d="M12 2 1 21h22ZM12 9v5m0 3v.5"/>',
  pulse: '<path d="M1 12h5l3-9 5 18 3-9h6"/>',
  phone: '<path d="m7 2 3 6-3 2c2 4 4 6 8 8l2-3 5 2v4c-1 3-9 1-15-5S0 2 3 2z"/>',
  hang: '<path d="M2 13c1-7 19-7 20 0v3l-5 1-1-4a12 12 0 0 0-8 0l-1 4-5-1z"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-4 0h8"/>',
  send: '<path d="M22 2 9 15M22 2l-8 20-5-7-7-5z"/>',
  cut: '<path d="M2 10v4m4-7v10M10 4v6m4 4v6m4-13v10m4-7v4M20 2 4 22"/>',
  radio: '<circle cx="12" cy="12" r="2.5"/><path d="M7.5 7.5q-4.5 4.5 0 9m9-9q4.5 4.5 0 9M5 4q-8 8 0 16M19 4q8 8 0 16"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  close: '<path d="M5 5l14 14M5 19 19 5"/>',
  reset: '<path d="M3 4v6h6M3 10a9 9 0 1 1 2 8"/>',
  shield: '<path d="M12 2 3 6v6c0 5 5 8 9 10 4-2 9-5 9-10V6zM8 12l3 3 5-6"/>',
  download: '<path d="M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6"/>',
  print: '<path d="M6 8V3h12v5M6 17H2V8h20v9h-4M6 13h12v9H6zM18 11h1"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/>',
  time: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  ruler: '<path d="M3 17h18M3 12v5m4-3v3m5-5v5m5-3v3m4-5v5M3 7h18"/>',
  dial: Array.from({ length: 12 }, (_, i) =>
    `<circle cx="${5 + (i % 3) * 7}" cy="${3 + Math.floor(i / 3) * 6}" r="1.6" fill="currentColor" stroke="none"/>`).join(''),
};

export function icon(name, className = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [attr, value] of Object.entries({
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'aria-hidden': 'true',
    'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'icon ' + className,
  })) svg.setAttribute(attr, value);
  svg.innerHTML = shapes[name];
  return svg;
}
