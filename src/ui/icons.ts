/** Line icons of the menus, drawn for this game on a 24 x 24 grid. */
const PATHS = {
  arrow: '<path d="M4 12h16M13 5l7 7-7 7"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  play: '<path d="M7 4.5v15l12-7.5Z"/>',
  wheel: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.2"/><path d="M3.8 10.5c3-1 5-1.2 6.2-.4M20.2 10.5c-3-1-5-1.2-6.2-.4M12 14.2v6.2"/>',
  flag: '<path d="M6 21V4M6 5h12l-2.5 4L18 13H6"/>',
  save: '<path d="M12 4v10M7.5 10 12 14.5 16.5 10M4.5 15.5v4h15v-4"/>',
  open: '<path d="M12 14.5V4.5M7.5 9 12 4.5 16.5 9M4.5 15.5v4h15v-4"/>',
  pump: '<path d="M5 20V5h8v15M3.5 20h11M7.5 8.5h3M13 11h2.5v5.5a1.7 1.7 0 0 0 3.4 0V9L16 6"/>',
  photo: '<path d="M3 8h4l2-3h6l2 3h4v11H3Z"/><circle cx="12" cy="13" r="3.5"/>',
  replay: '<path d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5"/><path d="M10.5 9.5v5l4-2.5Z"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  keys: '<path d="M3 7h18v10H3ZM6.5 10.5h.01M10 10.5h.01M14 10.5h.01M17.5 10.5h.01M8 14h8"/>',
  screen: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  map: '<path d="M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2ZM9 4.5v13M15 6.5v13"/>',
  home: '<path d="M4 11 12 4.5 20 11M6.5 9.5V20h11V9.5"/>',
  sound: '<path d="M4 10v4h3.5L12 18V6L7.5 10ZM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10.5 10.5v6M13.5 10.5v6"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.4 9.4a2.7 2.7 0 1 1 3.6 2.5c-.5.2-.8.7-.8 1.2v.4M12 16.6h.01"/>',
} as const;
export type IconName = keyof typeof PATHS;
export const icon = (name: IconName) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;
