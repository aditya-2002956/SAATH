import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../lib/supabase';

// Database logging for SOS alerts, with offline recovery.
// Nothing here ever throws: a failed database write must never block an
// emergency. The SMS composer and the on-phone alert work without it.
//
// How offline recovery works:
//  1. saveAlert() first remembers the alert as "pending" (in memory AND in
//     AsyncStorage, so it survives an app restart), then queues a save.
//  2. Each alert belongs to the user who was signed in when it was created.
//     It is only ever uploaded under that same account; if someone else is
//     signed in, it waits on the phone.
//  3. All sos_alerts writes run one at a time through a single queue, and
//     each save sends the LATEST remembered version of that alert.
//  4. A pending alert can go active -> ended, never ended -> active.
//  5. If a save fails for a temporary reason (offline, expired login), it is
//     retried on a slow timer (15s, 30s, 1m, 2m, then every 5m).
//  6. If it fails for another reason, it is kept on the phone ("parked") and
//     tried again when the app is reopened or a user signs in. Pending alerts
//     are only removed once they are saved.
//  7. If another alert is still active in the database, it is never cancelled
//     or overwritten to make room. It is only updated if this phone already
//     knows it ended (then with its real status and end time). Otherwise the
//     new alert waits on the phone and is retried until the database allows it.
//  No SMS is ever sent from here.
//
// writeAlert() results:
//   { ok: true,  kind: 'saved' }
//   { ok: false, kind: 'no-owner',         retryable: false }  owner unknown: never uploaded
//   { ok: false, kind: 'not-signed-in',    retryable: true }
//   { ok: false, kind: 'other-user',       retryable: false }  someone else is signed in
//   { ok: false, kind: 'session-error',    retryable: true,  error }
//   { ok: false, kind: 'duplicate-active', retryable: true,  error }  another alert is active
//   { ok: false, kind: 'db-error',         retryable: true/false, error }
// flush() can also return:
//   { ok: false, kind: 'storage-unavailable', retryable: true }  saved data not readable yet

const UNIQUE_VIOLATION = '23505'; // Postgres: a unique rule was broken
const ACTIVE_ALERT_INDEX = 'one_active_alert_per_user';
const PERMISSION_DENIED = '42501'; // RLS rule or table permission said no
const FOREIGN_KEY_VIOLATION = '23503'; // the alert row does not exist

const PENDING_KEY = 'saath.pendingAlertSaves';
const OWNERS_KEY = 'saath.sosAlertOwners'; // alert id -> user id (or null)
const LAST_USER_KEY = 'saath.sosLastUserId'; // only the user id, never tokens
const RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 120_000, 300_000];
const SAVED = { ok: true, kind: 'saved' };

// Developer-only warning. Logs the alert id and the error's code/message,
// never the location, phone numbers or login tokens.
function warn(what, alert, error) {
  const info = error
    ? { code: error.code, message: error.message, details: error.details, hint: error.hint }
    : undefined;
  console.warn(`[SOS] ${what} (alert ${alert?.id})`, info ?? '');
}

// True only for a duplicate caused by the "one active alert per user" rule,
// not for any other unique rule (e.g. a repeated id).
function isDuplicateActiveAlert(error) {
  if (error?.code !== UNIQUE_VIOLATION) return false;
  const text = `${error.message ?? ''} ${error.details ?? ''}`;
  return text.includes(ACTIVE_ALERT_INDEX);
}

// Postgres errors that usually clear up on their own:
// 57014 statement timeout, 40001 serialization failure, 53300 too many connections.
const TEMPORARY_PG_CODES = new Set(['57014', '40001', '53300']);

// PGRST301 / PGRST303: the login token was rejected, usually because it
// expired. Supabase renews it automatically, so trying again later works.
const EXPIRED_LOGIN_CODES = new Set(['PGRST301', 'PGRST303']);

// Worth trying again soon? A network failure comes back with no Postgres
// error code; PGRST000-PGRST003 mean the server couldn't reach the database;
// class 08 (08000, 08006, ...) is a Postgres connection error.
// Anything else (bad column, permission, rule) will fail the same way again
// until something is fixed, so it is parked instead (see flush).
function isTemporary(error) {
  const code = error?.code;
  return (
    !code ||
    /^PGRST00[0-3]$/.test(code) ||
    TEMPORARY_PG_CODES.has(code) ||
    EXPIRED_LOGIN_CODES.has(code) ||
    /^08[0-9A-Z]{3}$/.test(code)
  );
}

/* ------------------------------------------------------------------ */
/* Who is signed in, and who owns each alert                           */
/* ------------------------------------------------------------------ */

let lastUserId; // undefined = not loaded yet, null = signed out
let owners = {}; // alert id -> user id who created it (null = nobody signed in)
const ownerLookups = new Map();

function rememberUser(id) {
  if (lastUserId === id) return;
  lastUserId = id;
  persistUser();
}

// The user signed in on this phone right now. If the login could not be
// renewed (e.g. offline with an expired token), Supabase reports no session
// even though nobody signed out, so fall back to the last known user.
async function signedInUserId() {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (data?.session) {
      rememberUser(data.session.user.id);
      return data.session.user.id;
    }
    if (error) return lastUserId ?? null;
    rememberUser(null); // genuinely signed out
    return null;
  } catch (e) {
    return lastUserId ?? null;
  }
}

// The owner is fixed once and never changes, not even to make an upload
// succeed. It is only looked up when an SOS is first created
// (assignIfUnknown). An alert whose owner was never recorded (e.g. restored
// from an older version of the app) is locked as "no owner" and never
// uploaded, so it can't be claimed by whoever signs in later.
async function ownerFor(id, { assignIfUnknown = false } = {}) {
  const ready = await ensureLoaded(); // owners saved earlier must be known first
  if (id in owners) return owners[id];
  if (ownerLookups.has(id)) return ownerLookups.get(id);
  if (!assignIfUnknown) {
    // Storage not read yet: the real owner may be stored there, so record
    // nothing now. It is looked up again once storage can be read.
    if (!ready) return null;
    owners[id] = null;
    persist();
    return null;
  }
  const lookup = signedInUserId().then((userId) => {
    if (!(id in owners)) owners[id] = userId ?? null; // null = nobody signed in
    ownerLookups.delete(id);
    persist();
    return owners[id];
  });
  ownerLookups.set(id, lookup);
  return lookup;
}

// One database write for one alert. No queue, no retry: callers handle that.
// owner: the user the alert belongs to. It is only uploaded if that user is
// the one signed in, and always with that user's id.
// onlyIfMissing: create the row if it isn't there, but never overwrite an
// existing one (so it can't turn an ended alert back into an active one).
async function writeAlert(alert, { onlyIfMissing = false, owner = null } = {}) {
  try {
    if (!owner) {
      warn('alert kept on the phone: it was created while nobody was signed in', alert);
      return { ok: false, kind: 'no-owner', retryable: false };
    }
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) {
      warn('alert not saved: could not read the login session', alert, sessionError);
      return { ok: false, kind: 'session-error', retryable: true, error: sessionError };
    }
    if (!data.session) {
      warn('alert not saved: nobody is signed in', alert);
      return { ok: false, kind: 'not-signed-in', retryable: true };
    }
    if (data.session.user.id !== owner) {
      warn('alert kept on the phone: a different user is signed in', alert);
      return { ok: false, kind: 'other-user', retryable: false };
    }

    const { error } = await supabase.from('sos_alerts').upsert(
      {
        id: alert.id,
        user_id: owner,
        status: alert.status,
        started_at: alert.startedAt,
        ended_at: alert.endedAt ?? null,
        latitude: alert.point?.latitude ?? null,
        longitude: alert.point?.longitude ?? null,
      },
      { onConflict: 'id', ignoreDuplicates: onlyIfMissing },
    );

    if (!error) return SAVED;

    if (isDuplicateActiveAlert(error)) {
      warn('alert not saved yet: another SOS is still active for this user (will retry)', alert, error);
      return { ok: false, kind: 'duplicate-active', retryable: true, error };
    }
    const retryable = isTemporary(error);
    warn(`alert not saved: database error${retryable ? ' (will retry)' : ''}`, alert, error);
    return { ok: false, kind: 'db-error', retryable, error };
  } catch (e) {
    // e.g. no internet. Supabase usually returns errors, but be safe.
    warn('alert not saved: unexpected error (will retry)', alert, e);
    return { ok: false, kind: 'db-error', retryable: true, error: e };
  }
}

/* ------------------------------------------------------------------ */
/* Pending alerts: saved on the phone until the database confirms      */
/* ------------------------------------------------------------------ */

let pending = {}; // alert id -> latest version still to be saved
const endedIds = new Set(); // alerts known to have ended (never reactivate)
const parked = new Map(); // alert id -> why it is waiting (not retried by the timer)
let loading = null;
// False until the saved pending list and owners have been read successfully.
// Until then nothing is written to phone storage (it would replace the saved
// lists with incomplete ones) and nothing is uploaded.
let storageReady = false;
/** @type {Promise<unknown>} */
let persistChain = Promise.resolve();
const STORAGE_UNAVAILABLE = { ok: false, kind: 'storage-unavailable', retryable: true };

// Only the fields the database needs. Contacts are not copied here.
const toSnapshot = (alert) => ({
  id: alert.id,
  status: alert.status,
  startedAt: alert.startedAt,
  endedAt: alert.endedAt ?? null,
  point: alert.point
    ? { latitude: alert.point.latitude, longitude: alert.point.longitude }
    : null,
});

const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStoredAlert = (id, a) =>
  isPlainObject(a) && a.id === id && typeof a.status === 'string';
const isStoredOwner = (_id, userId) => userId === null || typeof userId === 'string';

// Read one saved list (an object keyed by alert id). If the text is damaged
// or holds entries we can't use, the ORIGINAL text is first copied to a
// backup key, so nothing is lost, and only the usable entries are returned.
// If even the backup can't be written, this throws: storage is treated as
// unavailable and nothing is overwritten.
async function readStoredMap(key, json, isValid) {
  if (!json) return {};
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    parsed = undefined;
  }
  const usable = {};
  let damaged = !isPlainObject(parsed);
  if (!damaged) {
    for (const [id, value] of Object.entries(parsed)) {
      if (isValid(id, value)) usable[id] = value;
      else damaged = true;
    }
  }
  if (damaged) {
    const backupKey = `${key}.unreadable.${Date.now()}`;
    await AsyncStorage.setItem(backupKey, json);
    warn(`saved SOS data in ${key} was damaged; the original was kept in ${backupKey}`, null);
  }
  return usable;
}

// Read the saved lists and combine them with anything that happened in
// memory before they could be read.
async function loadStored() {
  const [pendingJson, ownersJson, userJson] = await Promise.all(
    [PENDING_KEY, OWNERS_KEY, LAST_USER_KEY].map((k) => AsyncStorage.getItem(k)),
  );
  const storedPending = await readStoredMap(PENDING_KEY, pendingJson, isStoredAlert);
  const storedOwners = await readStoredMap(OWNERS_KEY, ownersJson, isStoredOwner);
  let storedUser = null;
  try {
    storedUser = userJson ? JSON.parse(userJson) : null;
  } catch (e) {
    storedUser = null;
  }
  if (typeof storedUser !== 'string') storedUser = null;

  // Pending: a newer in-memory version wins, except that a saved ended
  // version is never replaced by an active one, and a restart placeholder
  // ("only if missing") never replaces a real saved version.
  const merged = { ...storedPending };
  for (const [id, mine] of Object.entries(pending)) {
    const saved = merged[id];
    if (saved && saved.status !== 'active' && mine.status === 'active') continue;
    if (saved && mine.onlyIfMissing) continue;
    merged[id] = mine;
  }
  pending = merged;
  // Owners: an owner recorded earlier is never changed.
  owners = { ...owners, ...storedOwners };
  if (lastUserId === undefined) lastUserId = storedUser;

  Object.values(pending).forEach((a) => {
    if (a.status !== 'active') endedIds.add(a.id);
    // Saved by an older version of the app, with no owner recorded:
    // we can't know whose it is, so it is never uploaded.
    if (!(a.id in owners)) owners[a.id] = null;
  });

  storageReady = true;
  // Store the combined lists only if they differ from what was saved.
  if (
    JSON.stringify(pending) !== JSON.stringify(storedPending) ||
    JSON.stringify(owners) !== JSON.stringify(storedOwners)
  ) {
    persist();
  }
  if ((lastUserId ?? null) !== storedUser) persistUser();
}

// Load what was saved before the app last closed. Resolves to true once it
// has been read. If reading fails, storage counts as unavailable (NOT as
// empty): it resolves to false, and loading is tried again on the next
// call, the retry timer, app reopen or sign-in.
function ensureLoaded() {
  if (storageReady) return Promise.resolve(true);
  if (!loading) {
    loading = loadStored().then(
      () => true,
      (e) => {
        loading = null;
        warn('phone storage could not be read; saved SOS data left untouched (will retry)', null, e);
        scheduleRetry();
        return false;
      },
    );
  }
  return loading;
}

// Write the pending list and the owners to the phone, together. Runs one at
// a time, so the last call always wins. Resolves to true if stored.
// Refuses (false) until the saved lists have been read, so incomplete lists
// can never replace them.
function persist() {
  if (!storageReady) {
    warn('pending alert saves not stored yet: phone storage has not been read', null);
    return Promise.resolve(false);
  }
  /** @type {[string, string][]} */
  const pairs = [
    [PENDING_KEY, JSON.stringify(pending)],
    [OWNERS_KEY, JSON.stringify(owners)],
  ];
  const stored = persistChain
    .then(() => AsyncStorage.multiSet(pairs))
    .then(
      () => true,
      (e) => {
        warn('could not store pending alert saves', null, e);
        return false;
      },
    );
  persistChain = stored;
  return stored;
}

function persistUser() {
  if (!storageReady) return; // written once storage has been read (loadStored)
  const json = JSON.stringify(lastUserId ?? null);
  persistChain = persistChain
    .then(() => AsyncStorage.setItem(LAST_USER_KEY, json))
    .catch((e) => warn('could not store the signed-in user', null, e));
}

// Remember the newest version of an alert. An ended version always wins:
// once an alert has ended, an "active" version of it is ignored.
// Resolves to true once it is stored on the phone (or was rightly ignored).
async function remember(alert) {
  if (alert.status !== 'active') endedIds.add(alert.id);
  else if (endedIds.has(alert.id)) return true;
  // A new active alert is being created: note who is signed in now.
  await ownerFor(alert.id, { assignIfUnknown: alert.status === 'active' });
  // Check again: the alert may have ended while the owner was looked up.
  if (alert.status === 'active' && endedIds.has(alert.id)) return true;
  pending[alert.id] = toSnapshot(alert);
  parked.delete(alert.id); // a new version gets a fresh try
  return persist();
}

// Remove an alert from the pending list once it is saved, unless a newer
// version arrived meanwhile. Ended alerts no longer need their owner noted.
function forget(id, snapshot) {
  if (pending[id] !== snapshot) return;
  delete pending[id];
  parked.delete(id);
  if (snapshot.status !== 'active') delete owners[id];
  persist();
}

const hasRetryable = () => Object.keys(pending).some((id) => !parked.has(id));

/* ------------------------------------------------------------------ */
/* Another alert is still active in the database                       */
/* ------------------------------------------------------------------ */

// Called when saving `alert` hit the one-active-alert rule. Runs inside the
// write queue. Another alert is still marked active in the database. It is
// only updated if this phone has reliable evidence that it already ended: an
// "ended" version of it waiting in the pending list. Then that real status
// and end time are saved. In every other case (another phone's genuine SOS,
// an alert whose state we don't know, a newer alert) it is left exactly as
// it is, and `alert` stays pending to be retried later.
// Returns true if something was cleared, so trying again now makes sense.
async function settleActiveConflict(alert, owner) {
  const { data: others, error } = await supabase
    .from('sos_alerts')
    .select('id')
    .eq('user_id', owner)
    .eq('status', 'active')
    .neq('id', alert.id);
  if (error) {
    warn('could not check which SOS is still active (will retry)', alert, error);
    return false;
  }
  let cleared = false;
  for (const other of others ?? []) {
    const local = pending[other.id];
    if (local && local.status !== 'active' && owners[other.id] === owner) {
      // We already know it ended; that save just hadn't gone through yet.
      const result = await writeAlert(local, { owner });
      if (result.ok) {
        forget(other.id, local);
        cleared = true;
      }
    } else {
      warn('another SOS is still active in the database; leaving it untouched', other);
    }
  }
  return cleared;
}

/* ------------------------------------------------------------------ */
/* One queue for every sos_alerts write                                */
/* ------------------------------------------------------------------ */

/** @type {Promise<unknown>} */
let writes = Promise.resolve();
const queued = new Map(); // alert id -> save that is waiting in the queue

/**
 * Run `job` after every earlier write has finished.
 * @template T
 * @param {() => Promise<T>} job
 * @returns {Promise<T>}
 */
function enqueue(job) {
  const run = writes.then(job);
  writes = run.catch(() => {}); // a failed job must not break the queue
  return run;
}

// Save whatever the latest pending version of this alert is.
function flush(id) {
  // A save for it is already waiting; it will send the latest version.
  if (queued.has(id)) return queued.get(id);
  const run = enqueue(async () => {
    queued.delete(id); // from here on, a newer version gets its own save
    // Saved data not read yet: we can't know this alert's full saved state
    // (e.g. an earlier ended version), so don't upload. Retried later.
    if (!storageReady) {
      scheduleRetry();
      return STORAGE_UNAVAILABLE;
    }
    let snapshot = pending[id];
    if (!snapshot) return SAVED; // already saved
    const owner = owners[id] ?? null;
    const write = (s) => writeAlert(s, { onlyIfMissing: !!s.onlyIfMissing, owner });

    let result = await write(snapshot);
    // Blocked by another active alert: save any end this phone already knows
    // about, then try once more. If still blocked, it stays pending (retryable).
    if (result.kind === 'duplicate-active' && (await settleActiveConflict(snapshot, owner))) {
      snapshot = pending[id];
      if (!snapshot) return SAVED;
      result = await write(snapshot);
    }

    if (result.ok) {
      forget(id, snapshot);
    } else if (result.retryable) {
      scheduleRetry();
    } else {
      parked.set(id, result.kind);
      warn(`alert kept on the phone (${result.kind}); will try again when the app reopens or someone signs in`, snapshot);
    }
    if (!hasRetryable()) resetRetries();
    return result;
  });
  queued.set(id, run);
  return run;
}

/* ------------------------------------------------------------------ */
/* Controlled retries                                                  */
/* ------------------------------------------------------------------ */

let retryAttempt = 0;
let retryTimer = null;

function resetRetries() {
  retryAttempt = 0;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
}

// At most one timer at a time, waiting longer after each failed round.
// While phone storage can't be read, the timer also retries reading it.
function scheduleRetry() {
  if (retryTimer || (storageReady && !hasRetryable())) return;
  const delay = RETRY_DELAYS_MS[Math.min(retryAttempt, RETRY_DELAYS_MS.length - 1)];
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    retryPendingSaves({ includeParked: false });
  }, delay);
}

// Ended alerts first (so an old "ended" lands before a new "active"), then
// oldest first.
const saveOrder = (a, b) =>
  Number(pending[a].status === 'active') - Number(pending[b].status === 'active') ||
  String(pending[a].startedAt).localeCompare(String(pending[b].startedAt));

// Try pending alerts once, now. The timer skips parked ones; reopening the
// app or signing in tries everything again.
export async function retryPendingSaves({ includeParked = true } = {}) {
  if (!(await ensureLoaded())) return; // storage unreadable; a retry is scheduled
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (includeParked) parked.clear();
  const ids = Object.keys(pending).filter((id) => !parked.has(id)).sort(saveOrder);
  if (ids.length === 0) resetRetries();
  await Promise.all(ids.map(flush));
}

// Coming back to the app is a good moment to try again (the network may
// be back). Also resume anything left over from the last app run.
AppState.addEventListener('change', (state) => {
  if (state === 'active') retryPendingSaves();
});

// Keep track of sign-ins and sign-outs. Never await Supabase inside this
// callback (it can deadlock the auth client), so retries are started later.
supabase.auth.onAuthStateChange((event, session) => {
  if (session?.user) rememberUser(session.user.id);
  else if (event === 'SIGNED_OUT') rememberUser(null);
  if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
    setTimeout(() => retryPendingSaves(), 0);
  }
});

retryPendingSaves();
// Note who is signed in at startup, so an SOS created later while offline
// with an expired login still gets the right owner.
ensureLoaded().then(signedInUserId);

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

// Save an alert (new, or ended). Remembered first, so it can be retried
// with the same id even after an app restart. Returns the writeAlert result.
export async function saveAlert(alert) {
  await ensureLoaded();
  await remember(alert);
  return flush(alert.id);
}

// Record an alert in the pending-save list and wait until it is stored on
// the phone (no database write yet). Resolves to true if stored, false if
// phone storage failed. Used before removing the local active alert.
export async function recordAlertForSave(alert) {
  await ensureLoaded();
  return remember(alert);
}

// After an app restart: make sure a still-active alert exists in the
// database, WITHOUT overwriting it if it's already there (it may even have
// ended). If a real pending version exists, that one is used instead.
export async function resumeAlertSave(alert) {
  await ensureLoaded();
  if (!pending[alert.id] && !endedIds.has(alert.id)) {
    await ownerFor(alert.id); // never assigns a new owner to a restored alert
    if (!pending[alert.id] && !endedIds.has(alert.id)) {
      pending[alert.id] = { ...toSnapshot(alert), onlyIfMissing: true };
      persist();
    }
  }
  return flush(alert.id);
}

// Retry only when Postgres says plainly that the alert row is missing (23503).
// 42501 is NOT treated as "missing": it can also mean not signed in, a
// permission problem or a genuine RLS rejection, and we can't tell which.
function isMissingAlertError(error) {
  return error?.code === FOREIGN_KEY_VIOLATION;
}

// Returns true if the location was saved, false otherwise.
// `alert` is the alert this tracking session belongs to, and `isActive()`
// says whether that session is still running. The row is built once from
// that alert, so a point can never be attached to a different alert.
export async function saveLocation(alert, point, isActive) {
  try {
    if (!isActive()) return false; // tracking stopped or moved to a new alert

    // The alert itself isn't in the database yet; this point would be
    // rejected. Skip it quietly: the pending save is retried on its own.
    if (pending[alert.id]) return false;

    const row = {
      alert_id: alert.id,
      latitude: point.latitude,
      longitude: point.longitude,
      accuracy: point.accuracy,
    };

    const first = await supabase.from('sos_locations').insert(row);
    if (!first.error) return true;

    if (first.error.code === PERMISSION_DENIED) {
      warn('location not saved: permission or RLS rule rejected it', alert, first.error);
      return false;
    }
    if (!isMissingAlertError(first.error)) {
      warn('location not saved: database error', alert, first.error);
      return false;
    }

    // The alert row is missing. Create it, then retry this location once.
    //  - only for a session that is still running and an alert that is
    //    still active on the phone, so an ended SOS is never re-created;
    //  - onlyIfMissing: if the row exists by now (even as ended), leave it
    //    untouched, so an ended alert can't be overwritten or reactivated;
    //  - only under the alert's own owner;
    //  - through the same queue as every other alert write.
    if (!isActive() || alert.status !== 'active' || alert.endedAt || endedIds.has(alert.id)) {
      return false;
    }
    const owner = await ownerFor(alert.id);
    const saved = await enqueue(() => writeAlert(alert, { onlyIfMissing: true, owner }));
    if (!saved.ok) {
      warn(`location not saved: alert could not be saved (${saved.kind})`, alert);
      return false;
    }

    if (!isActive()) return false; // the SOS ended while we were saving
    const retry = await supabase.from('sos_locations').insert(row);
    if (retry.error) {
      warn('location not saved after retry', alert, retry.error);
      return false;
    }
    return true;
  } catch (e) {
    warn('location not saved: unexpected error', alert, e);
    return false;
  }
}
