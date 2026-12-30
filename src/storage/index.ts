import {isSupabaseConfigured} from '../components/supabaseConfig';
import {STORAGE_BACKEND} from './config';
import {sqliteBackend} from './sqliteBackend';
import {supabaseBackend} from './supabaseBackend';
import type {StorageBackend, StorageBackendName} from './types';

export * from './types';

const backends: Record<StorageBackendName, StorageBackend> = {
  supabase: supabaseBackend,
  sqlite: sqliteBackend,
};

function selected(): StorageBackendName {
  if (STORAGE_BACKEND === 'sqlite') {
    return 'sqlite';
  }
  // Never fail on a missing Supabase configuration: fall back to the device.
  return isSupabaseConfigured() ? 'supabase' : 'sqlite';
}

/** The configured storage backend (see config.ts). */
export const storage: StorageBackend = backends[selected()];
