
import AsyncStorage from '@react-native-async-storage/async-storage';

const CACHE_KEY = 'saath.contacts';

// Save contacts on the phone.
export async function saveContacts(contacts) {
  await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(contacts));
}

// Load contacts saved on the phone.
export async function loadContacts() {
  try {
    const saved = await AsyncStorage.getItem(CACHE_KEY);
    return saved ? JSON.parse(saved) : [];
  } catch (error) {
    console.error('Could not load contacts:', error);
    return [];
  }
}

// Clear saved contacts when the user logs out.
export function clearContactsCache() {
  return AsyncStorage.removeItem(CACHE_KEY);
}
