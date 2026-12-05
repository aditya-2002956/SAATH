import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../lib/supabase';
import { withTimeout } from './utils';

const CACHE_KEY = 'saath.contacts';

// For testing before login/contacts screens exist. Put a teammate's number here,
// e.g. { name: 'Test', phone: '+91XXXXXXXXXX' }. Empty it before committing.
const DEV_TEST_CONTACTS = [];

async function fetchRemote() {
  const { data: auth } = await supabase.auth.getSession();
  if (!auth.session) throw new Error('Not logged in');
  const { data, error } = await supabase
    .from('emergency_contacts')
    .select('id, name, phone, is_primary')
    .order('is_primary', { ascending: false });
  if (error) throw error;
  return data;
}

async function readCache() {
  try {
    return JSON.parse(await AsyncStorage.getItem(CACHE_KEY)) ?? [];
  } catch (e) {
    return [];
  }
}

// Tries Supabase first, falls back to the copy saved on the phone.
// Call this after login and after any contact change so the offline copy stays fresh.
export async function loadContacts() {
  let contacts;
  try {
    contacts = await withTimeout(fetchRemote(), 4000);
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(contacts)).catch(() => {});
  } catch (e) {
    contacts = await readCache();
  }
  if (contacts.length) return contacts;
  return __DEV__ ? DEV_TEST_CONTACTS : [];
}

// Member 1: call this on logout.
export function clearContactsCache() {
  return AsyncStorage.removeItem(CACHE_KEY);
}
