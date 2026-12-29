import type { CSSProperties, ReactNode } from 'react';

const PATHS = {
  up: <><path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4V4h11v1"/></>,
  ext: <><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/></>,
  ban: <><circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/></>,
  warn: <><path d="M12 3 2 20h20L12 3zM12 10v4M12 17v.5"/></>,
  check: <><path d="m4 12.5 5 5L20 6.5"/></>,
  x: <><path d="M5 5l14 14M19 5 5 19"/></>,
  refresh: <><path d="M20 11a8 8 0 1 0-2 6M20 5v6h-6"/></>,
  dots: <><path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3"/></>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
  grid: <><path d="M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z"/></>,
  bldg: <><path d="M4 21V4h10v17M14 9h6v12M2 21h20M8 8h2M8 12h2M8 16h2"/></>,
  file: <><path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h6M9 17h6"/></>,
  shield: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.500-1 8-4 8-9V6zM8.500 12l2.500 2.500 4.500-5"/></>,
  bank: <><path d="M3 9l9-5 9 5zM5 9v8M10 9v8M14 9v8M19 9v8M3 20h18"/></>,
  bot: <><rect x="4" y="8" width="16" height="11" rx="2"/><path d="M12 8V4M9 13v1.500M15 13v1.500M1.500 12v3M22.500 12v3"/></>,
  scale: <><path d="M12 4v16M7 20h10M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z"/></>,
  scroll: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/></>,
  key: <><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/></>,
  down: <><path d="M12 4v12m-5-5 5 5 5-5M4 20h16"/></>,
  chev: <><path d="m6 9 6 6 6-6"/></>,
  play: <><path d="M7 4v16l13-8z"/></>,
  finger: <><path d="M6 10a6 6 0 0 1 12 0v3M9 20c-1.500-3-1.500-6-1.500-10a4.500 4.500 0 0 1 9 0c0 4 0 6-1 9M12 10c0 4 0 7 .5 11"/></>,
  info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.500v.5"/></>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, color = 'currentColor', style }: { name: IconName; size?: number; color?: string; style?: CSSProperties }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', ...style }}>
      {PATHS[name]}
    </svg>
  );
}
