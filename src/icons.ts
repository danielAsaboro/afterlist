/** Line icons on a 24-unit grid; the same paths as android/…/Icons.kt. Static markup only, never model output. */
const PATHS = {
  home: ['M3.5 10.5L12 3.5l8.5 7V19.5a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z'],
  photos: ['M8 3.5h11.5a1 1 0 0 1 1 1V16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z', 'M3.5 7.5V19.5a1 1 0 0 0 1 1H16', 'M7.5 14l3.5-3.5 3 3 2-2 4 4'],
  person: ['M12 12a4 4 0 1 0 0-8a4 4 0 1 0 0 8z', 'M4.5 20.5a7.5 7.5 0 0 1 15 0'],
  settings: ['M4 6.5h9', 'M17 6.5h3', 'M15 4.5v4', 'M4 12h3', 'M11 12h9', 'M9 10v4', 'M4 17.5h11', 'M19 17.5h1', 'M17 15.5v4'],
  back: ['M19 12H5', 'M11 6l-6 6 6 6'],
  chevron: ['M9.5 6l6 6-6 6'],
  plus: ['M12 5v14', 'M5 12h14'],
  camera: ['M4 8.5a2 2 0 0 1 2-2h2l1.5-2h5l1.5 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M12 16.5a3.2 3.2 0 1 0 0-6.4a3.2 3.2 0 1 0 0 6.4z'],
  pen: ['M4 20h4L19 9l-4-4L4 16z', 'M13.5 6.5l4 4'],
  list: ['M9 6.5h11', 'M9 12h11', 'M9 17.5h11', 'M4.5 6.5h0.01', 'M4.5 12h0.01', 'M4.5 17.5h0.01'],
  export: ['M12 4v11', 'M7.5 10.5L12 15l4.5-4.5', 'M5 19.5h14'],
  share: ['M12 15V4', 'M8 7.5L12 4l4 3.5', 'M5.5 12.5v6a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-6'],
  import: ['M12 4v11', 'M7.5 10.5L12 15l4.5-4.5', 'M5.5 15.5v3a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-3'],
  wifi: ['M3 9.5a13 13 0 0 1 18 0', 'M6 13a8.5 8.5 0 0 1 12 0', 'M9 16.5a4 4 0 0 1 6 0', 'M12 20h0.01'],
  trash: ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'],
  phone: ['M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M11 17.5h2'],
  cloud: ['M7 18.5a4 4 0 0 1-0.6-7.95A6 6 0 0 1 17.6 9a4.75 4.75 0 0 1-0.6 9.5z'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  search: ['M10.5 17a6.5 6.5 0 1 0 0-13a6.5 6.5 0 1 0 0 13z', 'M15.5 15.5L20 20'],
  mic: ['M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3z', 'M5.5 11a6.5 6.5 0 0 0 13 0', 'M12 17.5v3'],
  tag: ['M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-9 9z', 'M8 8h0.01'],
  speaker: ['M4 9.5h3.5L12 5.5v13l-4.5-4H4z', 'M15.5 9a4 4 0 0 1 0 6', 'M18 6.5a7.5 7.5 0 0 1 0 11'],
  info: ['M12 20.5a8.5 8.5 0 1 0 0-17a8.5 8.5 0 1 0 0 17z', 'M12 11v5.5', 'M12 7.75h0.01'],
} as const;
export type IconName = keyof typeof PATHS;

const NS = 'http://www.w3.org/2000/svg';
export function icon(name: IconName, size = 20): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: String(size), height: String(size), fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon' })) svg.setAttribute(k, v);
  for (const d of PATHS[name]) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.append(p); }
  return svg;
}
