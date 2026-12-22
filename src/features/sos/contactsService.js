
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../lib/supabase';
import { colors } from '../../theme/colors';

const CACHE_PREFIX = 'saath.contacts:';
const AVATAR_TINTS = [colors.primarySurface, colors.surfaceSecondary, colors.warningSurface, colors.surfaceCool];

function cacheKey(userId) {
  return `${CACHE_PREFIX}${userId}`;
}

function toContact(row, index) {
  return {
    id: row.id,
    name: row.name,
    relation: row.relation ?? '',
    phone: row.phone,
    tint: AVATAR_TINTS[index % AVATAR_TINTS.length],
  };
}

async function getUserId() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user.id ?? null;
}

async function writeCache(userId, contacts) {
  await AsyncStorage.setItem(cacheKey(userId), JSON.stringify(contacts));
}

async function readCache(userId) {
  try {
    const saved = await AsyncStorage.getItem(cacheKey(userId));
    const contacts = saved ? JSON.parse(saved) : [];
    return Array.isArray(contacts) ? contacts : [];
  } catch {
    return [];
  }
}

export async function loadContactsWithStatus() {
  const userId = await getUserId();
  if (!userId) return { contacts: [], source: 'empty' };

  try {
    const { data, error } = await supabase
      .from('emergency_contacts')
      .select('id,name,relation,phone,created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });
    if (error) throw error;
    const contacts = (data ?? []).map(toContact);
    await writeCache(userId, contacts).catch(() => {});
    return { contacts, source: 'remote' };
  } catch (error) {
    const contacts = await readCache(userId);
    if (contacts.length) return { contacts, source: 'cache' };
    throw error;
  }
}

export async function loadContacts() {
  try {
    return (await loadContactsWithStatus()).contacts;
  } catch (error) {
    console.warn('Could not load trusted contacts:', error?.message ?? error);
    return [];
  }
}

async function saveMutationResult(userId, row, previousContacts, removedId) {
  let next;
  if (removedId) {
    next = previousContacts.filter((contact) => contact.id !== removedId);
  } else {
    const index = previousContacts.findIndex((contact) => contact.id === row.id);
    const saved = toContact(row, index < 0 ? previousContacts.length : index);
    next = index < 0
      ? [...previousContacts, saved]
      : previousContacts.map((contact) => (contact.id === row.id ? saved : contact));
  }
  await writeCache(userId, next).catch(() => {});
  return next;
}

export async function createEmergencyContact(input) {
  const userId = await getUserId();
  if (!userId) throw new Error('Sign in before adding a trusted contact.');
  const { data, error } = await supabase
    .from('emergency_contacts')
    .insert({ user_id: userId, name: input.name.trim(), relation: input.relation.trim() || null, phone: input.phone.trim() })
    .select('id,name,relation,phone,created_at')
    .single();
  if (error) throw error;
  const previous = await readCache(userId);
  const index = previous.length;
  await saveMutationResult(userId, data, previous);
  return toContact(data, index);
}

export async function updateEmergencyContact(contact) {
  const userId = await getUserId();
  if (!userId) throw new Error('Sign in before editing a trusted contact.');
  const { data, error } = await supabase
    .from('emergency_contacts')
    .update({ name: contact.name.trim(), relation: contact.relation.trim() || null, phone: contact.phone.trim() })
    .eq('id', contact.id)
    .eq('user_id', userId)
    .select('id,name,relation,phone,created_at')
    .single();
  if (error) throw error;
  const previous = await readCache(userId);
  const index = previous.findIndex((contact) => contact.id === data.id);
  await saveMutationResult(userId, data, previous);
  return toContact(data, index < 0 ? previous.length : index);
}

export async function removeEmergencyContact(contactId) {
  const userId = await getUserId();
  if (!userId) throw new Error('Sign in before removing a trusted contact.');
  const { error } = await supabase
    .from('emergency_contacts')
    .delete()
    .eq('id', contactId)
    .eq('user_id', userId);
  if (error) throw error;
  const previous = await readCache(userId);
  await saveMutationResult(userId, null, previous, contactId);
}

// Retained for compatibility with older callers; caches are scoped to the
// authenticated user and are never shared between accounts.
export async function saveContacts(contacts) {
  const userId = await getUserId();
  if (!userId) return;
  await writeCache(userId, contacts);
}

export async function clearContactsCache(userId) {
  if (userId) {
    await AsyncStorage.removeItem(cacheKey(userId));
    return;
  }
  const keys = await AsyncStorage.getAllKeys();
  const contactKeys = keys.filter((key) => key.startsWith(CACHE_PREFIX));
  if (contactKeys.length) await AsyncStorage.multiRemove(contactKeys);
}
