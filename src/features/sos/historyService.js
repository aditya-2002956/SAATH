import { supabase } from '../../lib/supabase';
import { withTimeout } from './utils';

// Reads the user's past SOS alerts from the database. It never changes them.

export const HISTORY_LIMIT = 100; // the newest ones
const LIMIT_MS = 15000; // then it counts as failed, e.g. with a bad connection

/**
 * @typedef {object} PastAlert
 * @property {string} id
 * @property {'active' | 'resolved' | 'cancelled'} status
 * @property {string} started_at
 * @property {string | null} ended_at
 * @property {number | null} latitude
 * @property {number | null} longitude
 */

/**
 * The signed-in user's alerts, newest first. Never throws.
 * @returns {Promise<{ kind: 'ok', alerts: PastAlert[] } | { kind: 'signed-out' } | { kind: 'error' }>}
 */
export async function loadHistory() {
  try {
    return await withTimeout(readAlerts(), LIMIT_MS);
  } catch (e) {
    console.warn('[SOS] history could not be loaded', e?.code ?? '', e?.message ?? '');
    return { kind: 'error' };
  }
}

async function readAlerts() {
  const { data: login, error: loginError } = await supabase.auth.getSession();
  if (loginError) throw loginError; // e.g. offline: we can't tell who is signed in
  if (!login.session) return { kind: 'signed-out' };

  // The database's own rules (RLS) only return the user's own rows. Asking
  // for just those here as well is a second safeguard.
  const { data, error } = await supabase
    .from('sos_alerts')
    .select('id, status, started_at, ended_at, latitude, longitude')
    .eq('user_id', login.session.user.id)
    .order('started_at', { ascending: false })
    .limit(HISTORY_LIMIT);
  if (error) throw error;
  return { kind: 'ok', alerts: data };
}

/**
 * Calls `listener` after someone signs in or out. Returns a function that
 * stops it.
 * @param {() => void} listener
 */
export function onSignInChange(listener) {
  const { data } = supabase.auth.onAuthStateChange((event) => {
    // Later, not inside this callback: Supabase must not be called from here.
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') setTimeout(listener, 0);
  });
  return () => data.subscription.unsubscribe();
}
