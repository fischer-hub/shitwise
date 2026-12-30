import {isSupabaseConfigured} from './components/supabaseConfig';

/**
 * Where the web app keeps its data:
 *  - 'supabase': a Supabase project (VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY)
 *  - 'sqlite':   the Shitwise server (server/), which manages a SQLite database
 *
 * Select it with VITE_BACKEND. When unset, Supabase is used if it is
 * configured and the SQLite server otherwise, so a missing Supabase
 * configuration never breaks the app.
 */
export type BackendKind = 'supabase' | 'sqlite';

let warned = false;

export function backendKind(): BackendKind {
  const requested = String(process.env.VITE_BACKEND ?? '')
    .trim()
    .toLowerCase();
  if (requested === 'sqlite' || requested === 'server') {
    return 'sqlite';
  }
  if (isSupabaseConfigured()) {
    return 'supabase';
  }
  if (requested === 'supabase' && !warned) {
    warned = true;
    console.warn(
      'VITE_BACKEND=supabase but Supabase is not configured; using the SQLite server instead.',
    );
  }
  return 'sqlite';
}

/** Base URL of the Shitwise server; empty means the same origin as the app. */
export function apiBaseUrl() {
  return String(process.env.VITE_API_URL ?? '').replace(/\/+$/, '');
}
