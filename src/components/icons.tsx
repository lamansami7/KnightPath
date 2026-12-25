/** One consistent line-icon family, drawn on a 24px grid. */
const PATHS = {
  home: "M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5",
  play: "M12 3a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM9 10h6M10 10c0 4-1.500 6-4 8h12c-2.500-2-4-4-4-8M5 21h14",
  puzzle: "M5 8h4a2.500 2.500 0 115 0h5v4a2.500 2.500 0 100 5v4h-5a2 2 0 10-4 0H5v-5a2.500 2.500 0 100-4z",
  learn: "M2 9l10-5 10 5-10 5zM6 11.500V17c3 2.500 9 2.500 12 0v-5.500M22 9v6",
  review: "M12 3l2.700 5.600 6.100.8-4.500 4.200 1.200 6-5.500-3-5.500 3 1.200-6L3.200 9.400l6.100-.8z",
  games: "M4 4h16v16H4zM4 9h16M4 14.500h16M9 9v11",
  position: "M10.500 4a6.500 6.500 0 110 13 6.500 6.500 0 010-13zM15.500 15.500L21 21M8 10.500h5M10.500 8v5",
  stats: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  target: "M12 3a9 9 0 110 18 9 9 0 010-18zM12 8a4 4 0 110 8 4 4 0 010-8zM12 11.500v1",
  openings: "M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14",
  endgames: "M4 19h16M5 16L3 7l5 4 4-7 4 7 5-4-2 9z",
  profile: "M12 4a4 4 0 110 8 4 4 0 010-8zM4 21c0-4.500 3.500-7 8-7s8 2.500 8 7",
  search: "M10.500 4a6.500 6.500 0 110 13 6.500 6.500 0 010-13zM15.500 15.500L21 21",
  gear: "M12 9a3 3 0 110 6 3 3 0 010-6zM19 12a7 7 0 00-.100-1.200l2-1.600-2-3.400-2.400 1a7 7 0 00-2-1.200L14 3h-4l-.400 2.600a7 7 0 00-2 1.200l-2.500-1-2 3.400 2 1.600a7 7 0 000 2.400l-2 1.600 2 3.400 2.500-1a7 7 0 002 1.200L10 21h4l.400-2.600a7 7 0 002-1.200l2.500 1 2-3.400-2-1.600c.100-.400.100-.800.100-1.200z",
  friends: "M9 5a3.500 3.500 0 110 7 3.500 3.500 0 010-7zM2.500 20c0-3.500 3-5.500 6.500-5.500s6.500 2 6.500 5.500M16 5.500a3.200 3.200 0 010 6M18 15c2.200.700 3.500 2.300 3.500 5",
  sound: "M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 010 6M18.500 6.500a8 8 0 010 11",
  mute: "M4 9h4l5-4v14l-5-4H4zM16 9.500l5 5M21 9.500l-5 5",
  bots: "M4 7h16v12H4zM12 3v4M9 12h.010M15 12h.010M9 16h6M1.500 11v4M22.500 11v4",
  menu: "M4 6h16M4 12h16M4 18h16",
  collapse: "M15 5l-7 7 7 7",
  link: "M10 14a4 4 0 005.700 0l3-3a4 4 0 00-5.700-5.700l-1 1M14 10a4 4 0 00-5.700 0l-3 3A4 4 0 0011 18.700l1-1",
  moon: "M20 14.500A8.500 8.500 0 019.500 4a8.500 8.500 0 1010.500 10.500z",
  sun: "M12 8a4 4 0 110 8 4 4 0 010-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  timer: "M12 5a8 8 0 110 16 8 8 0 010-16zM12 9v4l2.500 2.500M10 2.500h4",
  hint: "M9 18h6M10 21h4M12 3a6 6 0 00-3.500 10.900V16h7v-2.100A6 6 0 0012 3z",
  dice: "M4 4h16v16H4zM8.500 8.500h.010M15.500 15.500h.010M12 12h.010M8.500 15.500h.010M15.500 8.500h.010",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3",
} as const;

export type IconName = keyof typeof PATHS;

function draw(name: IconName, size: number) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

export const Icons = Object.fromEntries((Object.keys(PATHS) as IconName[]).map((name) => [name, (size = 22) => draw(name, size)])) as Record<IconName, (size?: number) => ReturnType<typeof draw>>;
