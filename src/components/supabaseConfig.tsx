import {createClient} from '@supabase/supabase-js';
import appConfig from '../../app.json';

type SupabaseConfig = {
  supabaseUrl?: string;
  supabasePublishableKey?: string;
};

const nativeConfig: SupabaseConfig = appConfig as SupabaseConfig;
const url = process.env.VITE_SUPABASE_URL ?? nativeConfig.supabaseUrl;
const key =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  nativeConfig.supabasePublishableKey;

let client: ReturnType<typeof createClient> | undefined;

export function getSupabaseClient() {
  if (!url || !key) {
    throw new Error('Supabase is not configured.');
  }

  client ??= createClient(url, key);
  return client;
}
