import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
const hasPlaceholder = [url, key].some((value) =>
  value?.toUpperCase().includes('YOUR_PROJECT') ||
  value?.toUpperCase().includes('YOUR_SUPABASE')
);
const hasValidUrl = /^https?:\/\/[^/\s]+(?:\/.*)?$/i.test(url || '');

export const isSupabaseConfigured = Boolean(url && key && !hasPlaceholder && hasValidUrl);
export const supabaseConfigError = isSupabaseConfigured
  ? ''
  : 'Supabase is not configured. Add valid VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY values to .env.';

let client = null;
if (isSupabaseConfigured) {
  try {
    client = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  } catch {
    // The configuration is surfaced by the app instead of crashing module initialization.
  }
}

export const supabase = client;
