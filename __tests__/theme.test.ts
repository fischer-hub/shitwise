import {afterEach, expect, it} from '@jest/globals';
import {
  applyTheme,
  nextTheme,
  readTheme,
  themeStorageKey,
} from '../src/trips/theme';

const g = globalThis as any;
const original = {window: g.window, document: g.document};

function browser() {
  const stored = new Map<string, string>();
  const metas = [
    {media: '(prefers-color-scheme: light)', content: ''},
    {media: '(prefers-color-scheme: dark)', content: ''},
  ];
  const root = {dataset: {} as Record<string, string>};
  g.window = {
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
  };
  g.document = {documentElement: root, querySelectorAll: () => metas};
  return {stored, metas, root};
}

afterEach(() => {
  g.window = original.window;
  g.document = original.document;
});

it('cycles automatic, light and dark', () => {
  expect(nextTheme('system')).toBe('light');
  expect(nextTheme('light')).toBe('dark');
  expect(nextTheme('dark')).toBe('system');
});

it('keeps the choice and forces the palette and bar colour', () => {
  const {stored, metas, root} = browser();
  expect(readTheme()).toBe('system');

  applyTheme('dark');
  expect(stored.get(themeStorageKey)).toBe('dark');
  expect(root.dataset.theme).toBe('dark');
  expect(metas.map(meta => meta.content)).toEqual(['#161219', '#161219']);
  expect(readTheme()).toBe('dark');

  applyTheme('system');
  expect(stored.has(themeStorageKey)).toBe(false);
  expect(root.dataset.theme).toBeUndefined();
  expect(metas.map(meta => meta.content)).toEqual(['#f4edf7', '#161219']);
});

it('ignores unknown stored values', () => {
  const {stored} = browser();
  stored.set(themeStorageKey, 'purple');
  expect(readTheme()).toBe('system');
});
