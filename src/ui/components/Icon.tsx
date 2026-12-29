// The app's own icons: drawn, so they are the same on every phone and take the colour of the text
// beside them. They are never read out: what they mean is written next to them, or is the button's name.
// The sports' are emojis: an admin chooses one for a new sport (sports.tsx).
const box = (x: number, y: number, w: number, h: number) => `M${x + 1} ${y}h${w - 2}a1 1 0 0 1 1 1v${h - 2}a1 1 0 0 1-1 1h-${w - 2}a1 1 0 0 1-1-1v-${h - 2}a1 1 0 0 1 1-1z`;
const ring = (r: number) => `M12 ${12 - r}a${r} ${r} 0 1 0 0 ${2 * r}a${r} ${r} 0 1 0 0-${2 * r}z`;

const PATHS = {
  // where to go
  home: 'M4 11l8-7 8 7v8.5a.5.5 0 0 1-.5.5H15v-6H9v6H4.5a.5.5 0 0 1-.5-.5z',
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16',
  events: `${box(4, 6, 16, 14)}M4 10.5h16M8 3.5v4M16 3.5v4`,
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-3.7 3.7-5.5 7.5-5.5s6.7 1.8 7.5 5.5',
  back: 'M20 12H4M10 6l-6 6 6 6',
  forward: 'M4 12h16M14 6l6 6-6 6',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  // what to do
  close: 'M6 6l12 12M18 6L6 18',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  edit: 'M4 20l1-4.5L16 4.5 19.5 8l-11 11zM13.5 7l3.5 3.5',
  undo: 'M9 5l-5 5 5 5M4 10h10a5 5 0 0 1 0 10h-4',
  later: 'M12 4v16M6 14l6 6 6-6',
  play: 'M8 5.5v13L18.5 12z',
  stop: 'M6.5 6.5h11v11h-11z',
  lock: `${box(5, 11, 14, 10)}M8 11V7.5a4 4 0 0 1 8 0V11`,
  print: `M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z`,
  /** iOS's: as it looks in Safari's toolbar. */
  share: 'M12 3v12M8 7l4-4 4 4M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2',
  screen: `${box(3, 5, 18, 12)}M8 21h8M12 17v4`,
  chat: 'M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  bell: 'M6 17v-6a6 6 0 0 1 12 0v6l1.5 2h-15zM10.5 21.5h3',
  // what it is like
  check: 'M5 12.5l4.5 4.5L19 7.5',
  info: `${ring(9)}M12 11v5.5M12 7.5h.01`,
  warn: 'M12 4l9 16H3zM12 10v4.5M12 17.2h.01',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z',
  heart: 'M12 20S4.5 15.4 4.5 10A4.3 4.3 0 0 1 12 7.2 4.3 4.3 0 0 1 19.5 10C19.5 15.4 12 20 12 20z',
  dice: `${box(4, 4, 16, 16)}M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01`,
  coin: ring(9) + ring(5),
};

export type IconName = keyof typeof PATHS;
const FILLED: readonly IconName[] = ['play', 'stop', 'star', 'heart'];

/** As big as the text it is in. */
export function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  return (
    <svg className={`icon ${FILLED.includes(name) ? 'icon-full' : ''} ${name === 'more' ? 'icon-dots' : ''} ${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
