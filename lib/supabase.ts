// Gives React Native a browser-style `localStorage`, backed by an on-device
// SQLite database. Must be imported BEFORE the Supabase client is created.
import 'expo-sqlite/localStorage/install';

import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

// Values come from the .env file in the project root. Expo only exposes
// variables that start with EXPO_PUBLIC_ to the app.
// Only the PUBLISHABLE key belongs here - never a secret/service-role key.
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// Fail early with a clear message instead of a confusing network error later.
if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    'Missing Supabase config. Add EXPO_PUBLIC_SUPABASE_URL and ' +
      'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env, then restart with `npx expo start --clear`.',
  );
}

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    storage: localStorage, // where the login session is saved on the phone
    autoRefreshToken: true, // renew the session before it expires
    persistSession: true, // stay signed in after the app is closed
    detectSessionInUrl: false, // mobile apps have no browser URL to read
  },
});

// Only refresh the session while the app is open on screen.
// Saves battery and avoids failed refreshes while the app is in the background.
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});
