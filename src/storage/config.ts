import type {StorageBackendName} from './types';

/**
 * Which storage backend the React Native app uses:
 *  - 'supabase': shared remote database (everyone in the group sees the same data)
 *  - 'sqlite':   local on-device database (works offline, data stays on this phone)
 *  - 'auto':     Supabase when it is configured, otherwise on-device SQLite
 *
 * The web app (src/trips) is configured separately, see src/backendConfig.ts.
 */
export const STORAGE_BACKEND: StorageBackendName | 'auto' = 'auto';
