
import AsyncStorage from '@react-native-async-storage/async-storage';

const CACHE_KEY = 'saath.contacts';

// True once the saved contacts have been read successfully in this app run.
// Until then saveContacts() refuses to write, so a list built after a failed
// read can never replace the real saved contacts.
let storageVerified = false;
// Damaged texts already backed up in this app run (so each is copied once).
const backedUp = new Set();

// Usable for an SOS: anything with a phone number. Kept exactly as saved.
// (Deliberately lenient: a contact must never be dropped from an SOS just
// because, say, its id or name is missing.)
const isContact = (c) =>
  typeof c === 'object' && c !== null && typeof c.phone === 'string' && c.phone.trim() !== '';

// Read the saved contacts.
//   { ok: true,  contacts }  read worked (contacts may genuinely be [])
//   { ok: false, error }     storage could not be read: NOT the same as "no contacts"
// Damaged saved data: the ORIGINAL text is first copied to a backup key, then
// the usable contacts are returned. If the backup can't be written, this
// counts as a failed read, so nothing is overwritten.
/** @returns {Promise<{ ok: true, contacts: any[] } | { ok: false, error: unknown }>} */
export async function readContacts() {
  let saved;
  try {
    saved = await AsyncStorage.getItem(CACHE_KEY);
  } catch (error) {
    console.error('Could not read saved contacts:', error?.message);
    return { ok: false, error };
  }
  if (!saved) {
    storageVerified = true;
    return { ok: true, contacts: [] };
  }

  let parsed;
  try {
    parsed = JSON.parse(saved);
  } catch (e) {
    parsed = undefined; // damaged; handled below
  }
  const list = Array.isArray(parsed) ? parsed : [];
  const contacts = list.filter(isContact);

  if (!Array.isArray(parsed) || contacts.length !== list.length) {
    if (!backedUp.has(saved)) {
      const backupKey = `${CACHE_KEY}.unreadable.${Date.now()}`;
      try {
        await AsyncStorage.setItem(backupKey, saved);
      } catch (error) {
        // Never log the saved text itself: it holds names and phone numbers.
        console.error('Saved contacts are damaged and could not be backed up; left untouched:', error?.message);
        return { ok: false, error };
      }
      backedUp.add(saved);
      console.warn(
        `Saved contacts were damaged; the original was kept in ${backupKey}. ` +
          `${contacts.length} usable contact(s) recovered.`,
      );
    }
  }

  storageVerified = true;
  return { ok: true, contacts };
}

// Load contacts saved on the phone. Returns [] if they can't be read
// (kept for existing callers such as the SOS screen). To tell "no contacts"
// apart from "storage failed", use readContacts().
export async function loadContacts() {
  const result = await readContacts();
  return result.ok ? result.contacts : [];
}

// Save contacts on the phone. Refuses (throws) if the saved contacts have
// never been read successfully, so they can't be overwritten blindly.
export async function saveContacts(contacts) {
  if (!storageVerified) {
    const check = await readContacts();
    if (!check.ok) {
      throw new Error('Saved contacts could not be read, so they were not overwritten.');
    }
  }
  await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(contacts));
}

// Combine contacts read from storage with contacts added in memory while
// storage could not be read. Saved contacts come first and are kept as they
// are; an added contact is kept unless it has the same id or phone number.
export function mergeContacts(saved, added) {
  const digits = (p) => String(p ?? '').replace(/\D/g, '').slice(-10);
  const ids = new Set(saved.map((c) => c.id));
  const phones = new Set(saved.map((c) => digits(c.phone)));
  return [...saved, ...added.filter((c) => !ids.has(c.id) && !phones.has(digits(c.phone)))];
}

// Clear saved contacts when the user logs out.
export function clearContactsCache() {
  return AsyncStorage.removeItem(CACHE_KEY);
}
