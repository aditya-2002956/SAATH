// SHARED FILE - the whole team uses this one client.
// If your repo already has a Supabase client, keep that one and fix the imports.
import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const hasPlaceholder = (value) => /YOUR-PROJECT|xxxxx|placeholder/i.test(value || '');
export const isSupabaseConfigured = Boolean(url && key && !hasPlaceholder(url) && !hasPlaceholder(key));

if (!isSupabaseConfigured) {
  console.warn('Supabase keys are missing. Create a .env file from .env.example.');
}

// Placeholders stop a missing .env from crashing the app (SMS still works from cache).
export const supabase = createClient(url || 'https://missing.supabase.co', key || 'missing-key', {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
