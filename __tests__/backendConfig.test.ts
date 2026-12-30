import {afterEach, expect, it, jest} from '@jest/globals';

const mockConfigured = jest.fn(() => false);
jest.mock('../src/components/supabaseConfig', () => ({
  isSupabaseConfigured: () => mockConfigured(),
}));

import {apiBaseUrl, backendKind} from '../src/backendConfig';

const original = {...process.env};
afterEach(() => {
  process.env = {...original};
});

it('uses Supabase when mockConfigured and the SQLite server otherwise', () => {
  delete process.env.VITE_BACKEND;
  mockConfigured.mockReturnValue(true);
  expect(backendKind()).toBe('supabase');
  mockConfigured.mockReturnValue(false);
  expect(backendKind()).toBe('sqlite');
});

it('honours an explicit choice without failing on a missing Supabase setup', () => {
  mockConfigured.mockReturnValue(true);
  process.env.VITE_BACKEND = 'sqlite';
  expect(backendKind()).toBe('sqlite');

  mockConfigured.mockReturnValue(false);
  process.env.VITE_BACKEND = 'supabase';
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  expect(backendKind()).toBe('sqlite');
  expect(warn).toHaveBeenCalledTimes(1);
});

it('normalizes the server URL', () => {
  process.env.VITE_API_URL = 'https://shitwise.example/';
  expect(apiBaseUrl()).toBe('https://shitwise.example');
});
