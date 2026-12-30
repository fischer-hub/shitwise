/**
 * Light/dark theme choice. 'system' follows prefers-color-scheme; 'light' and
 * 'dark' set data-theme on <html>, which trips.css uses to force a palette.
 * index.html applies the stored choice before the first paint (keep the
 * storage key in sync with the inline script there).
 */
export type Theme = 'system' | 'light' | 'dark';

export const themeStorageKey = 'shitwise.theme';
export const themeOrder: Theme[] = ['system', 'light', 'dark'];

const barColor = {light: '#f4edf7', dark: '#161219'};

const isTheme = (value: unknown): value is Theme =>
  value === 'system' || value === 'light' || value === 'dark';

export function readTheme(): Theme {
  try {
    const stored = window.localStorage?.getItem(themeStorageKey);
    return isTheme(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function nextTheme(theme: Theme): Theme {
  return themeOrder[(themeOrder.indexOf(theme) + 1) % themeOrder.length];
}

export function applyTheme(theme: Theme) {
  try {
    if (theme === 'system') {
      window.localStorage?.removeItem(themeStorageKey);
    } else {
      window.localStorage?.setItem(themeStorageKey, theme);
    }
  } catch {
    // Private mode: the choice lasts until the page closes.
  }
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  if (theme === 'system') {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = theme;
  }
  // The browser/status bar colour: per scheme for 'system', fixed otherwise.
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach(meta => {
      const scheme = meta.media.includes('dark') ? 'dark' : 'light';
      meta.content = barColor[theme === 'system' ? scheme : theme];
    });
}
