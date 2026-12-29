// Tek çizgi simgeler. Program içinde çizilir; dışarıdan dosya ya da kod yüklenmez.
const NS = 'http://www.w3.org/2000/svg';
const PATHS = {
  discover: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14', 'M16 16l4.5 4.5'],
  studio: ['M4 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1', 'M16 10l5-3v10l-5-3'],
  workshop: ['M6 6a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5', 'M6 14a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5', 'M8 10l12 8', 'M8 15l12-8'],
  music: ['M9 18V6l11-2v12', 'M6.5 15.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5', 'M17.5 13.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5'],
  auto: ['M4 12a8 8 0 0 1 13.7-5.6L20 9', 'M20 4v5h-5', 'M20 12a8 8 0 0 1-13.7 5.6L4 15', 'M4 20v-5h5'],
  library: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  settings: ['M4 7h9', 'M17 7h3', 'M15 5v4', 'M4 17h3', 'M11 17h9', 'M9 15v4', 'M4 12h14', 'M20 10v4'],
  help: ['M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1', 'M8.5 10.5h7'],
  lock: ['M6 11h12v9H6z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3'],
  bolt: ['M13 3L5 14h6l-1 7 8-11h-6z'],
  cards: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
  list: ['M4 6h3v3H4z', 'M10 7.5h10', 'M4 15h3v3H4z', 'M10 16.5h10'],
  rows: ['M4 6h16', 'M4 10h16', 'M4 14h16', 'M4 18h16'],
};

export function icon(name, size = 20) {
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon-svg' })) svg.setAttribute(k, v);
  for (const d of PATHS[name] || []) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
