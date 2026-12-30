import React, {useState} from 'react';
import {applyTheme, nextTheme, readTheme, Theme} from './theme';

const labels: Record<Theme, string> = {
  system: 'Theme: automatic (follows your device)',
  light: 'Theme: light',
  dark: 'Theme: dark',
};

function Icon({theme}: {theme: Theme}) {
  const common = {
    width: 22,
    height: 22,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (theme === 'light') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    );
  }
  if (theme === 'dark') {
    return (
      <svg {...common}>
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
      </svg>
    );
  }
  // automatic: half-filled circle
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
    </svg>
  );
}

/** Cycles automatic → light → dark; the choice is kept on this device. */
export default function ThemeToggle() {
  const [theme, setTheme] = useState(readTheme);
  const next = nextTheme(theme);
  return (
    <button
      type="button"
      className="trip-theme-toggle"
      aria-label={`${labels[theme]}. Switch to ${
        next === 'system' ? 'automatic' : next
      }.`}
      title={labels[theme]}
      onClick={() => {
        applyTheme(next);
        setTheme(next);
      }}>
      <Icon theme={theme} />
    </button>
  );
}
