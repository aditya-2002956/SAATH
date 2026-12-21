import { useEffect, useSyncExternalStore } from 'react';
import { Alert as Popup, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { readContacts } from './contactsService';
import { getBestLocation } from './locationService';
import { openSms } from './smsService';
import {
  currentUserId,
  getBlockers,
  hasWaitingAlerts,
  isOwnerless,
  isWaiting,
  lastKnownUserId,
  noteOwner,
  onSaveChange,
  onUserChange,
  ownerOf,
  recordAlertForSave,
  resumeAlertSave,
  retryPendingSaves,
  saveAlert,
  stopOpenAlert,
  userRightNow,
} from './alertService';
import { startTracking, stopTracking } from './tracker';
import { sosMessage, safeMessage } from './message';
import { makeId, withTimeout } from './utils';

const ACTIVE_KEY = 'saath.activeAlert';

export const CONFIRM_MS = 7000; // the "Need help?" check
const LOCATION_LIMIT_MS = 10000; // whole location step, permission question included
const CONTACTS_LIMIT_MS = 3000;
const RESTORE_LIMIT_MS = 5000;
const STORE_LIMIT_MS = 2000; // how long an SOS waits for phone storage
const LOGOUT_UPLOAD_LIMIT_MS = 5000;

/* ------------------------------------------------------------------ */
/* One SOS for the whole app                                           */
/* ------------------------------------------------------------------ */

// There is exactly one state object, kept here and not inside a screen.
// useSOS() only reads it, so every screen always sees the same SOS.
/**
 * @typedef {object} SOSState
 * @property {'loading' | 'ready' | 'sending' | 'active' | 'ending'} status
 * @property {any} alert the active SOS, newest version, or null
 * @property {any[]} contacts
 * @property {'loading' | 'ok' | 'empty' | 'unreadable'} contactsStatus
 *   'empty': there are none. 'unreadable': phone storage could not be read.
 * @property {{ id: string, deadline: number } | null} pendingConfirm
 *   set while the "Need help?" check is running
 * @property {boolean} preparing the SMS app will be opened soon, by itself
 * @property {boolean} locating the location is still being looked up
 * @property {{ failed: boolean, startedAt: string } | null} ending
 *   set until the end of an SOS is safely stored on the phone. failed: storing
 *   it did not work so far; it is tried again.
 * @property {{ alertId: string, point: any } | null} livePoint
 *   the newest tracked location, only to show that there is one. Never stored.
 * @property {boolean} waitingUpload the active SOS is not in the database yet
 * @property {boolean} ownerless
 *   the active SOS is not linked to an account, so it is never uploaded
 * @property {{ id: string, startedAt: string, onThisPhone: boolean }[]} earlierOpen
 *   older SOSs of the same user that are still active next to the current one
 * @property {boolean} stoppingEarlier
 * @property {{ id: string, kind: Outcome } | null} outcome
 *   the last thing the user (or the countdown) decided, only to tell them.
 *   Never stored. App.tsx clears it after a few seconds (clearOutcome); the
 *   next SOS clears it too.
 */
/**
 * 'yes', 'timeout'   the SOS goes on after the "Need help?" check
 * 'declined'         NO was pressed; nobody was messaged
 * 'notMessaged'      stopped; nobody was messaged
 * 'notTold'          stopped; the contacts were not told
 * 'safeOpened'       stopped; the "I am safe" message was opened
 * 'safeFailed'       stopped; the "I am safe" message was not sent
 * @typedef {'yes' | 'timeout' | 'declined' | 'notMessaged' | 'notTold' | 'safeOpened' | 'safeFailed'} Outcome
 */
/** @type {SOSState} */
let state = {
  status: 'loading',
  alert: null,
  contacts: [],
  contactsStatus: 'loading',
  pendingConfirm: null,
  preparing: false,
  locating: false,
  ending: null,
  livePoint: null,
  waitingUpload: false,
  ownerless: false,
  earlierOpen: [],
  stoppingEarlier: false,
  outcome: null,
};
const listeners = new Set();

/** @param {Partial<SOSState>} changes */
function setState(changes) {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
}
const getState = () => state;
function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let activating = false; // an SOS is being created right now
const endedIds = new Set(); // SOSs that are ending or have ended: never shown again
const isLive = (id) => state.alert?.id === id;

/* ------------------------------------------------------------------ */
/* The copy on the phone (survives the app being closed)               */
/* ------------------------------------------------------------------ */

// Every SOS writes only to its own slot, so one SOS can never overwrite
// another. Normally the slot is ACTIVE_KEY. If that one could not be read, or
// still holds another SOS, a new SOS gets its own extra slot instead.
const EXTRA_SLOT = `${ACTIVE_KEY}.sos.`;
const slots = new Map(); // alert id -> storage key
let mainSlot = 'unknown'; // 'unknown' (not read yet: never write there), 'free' or 'taken'

function claimSlot(id) {
  if (mainSlot === 'free') {
    mainSlot = 'taken';
    slots.set(id, ACTIVE_KEY);
  } else {
    slots.set(id, EXTRA_SLOT + id);
  }
}

// Wait for something, but never longer than `ms` and never with an error.
const waitUpTo = (promise, ms) => withTimeout(promise, ms).catch(() => undefined);

// Changes to one slot run one at a time, in order. Resolves to true if it
// worked. A storage problem must never stop someone calling for help.
const queues = new Map(); // storage key -> last change
/** @param {string} id @param {(key: string) => unknown} change @returns {Promise<boolean>} */
function onSlot(id, change) {
  const key = slots.get(id);
  const run = (queues.get(key) ?? Promise.resolve())
    .then(() => change(key))
    .then(
      () => true,
      (e) => {
        console.warn(`[SOS] the alert could not be updated on the phone (alert ${id})`, e?.message);
        return false;
      },
    );
  queues.set(key, run);
  return run;
}

const storeActive = (id) =>
  onSlot(id, async (key) => {
    // Checked when its turn comes: a slow save can't bring back an ended SOS.
    if (isLive(id)) await AsyncStorage.setItem(key, JSON.stringify(state.alert));
  });

const storeEnded = (ended) =>
  onSlot(ended.id, (key) => AsyncStorage.setItem(key, JSON.stringify(ended)));

const clearSlot = (id) =>
  onSlot(id, async (key) => {
    await AsyncStorage.removeItem(key);
    if (key === ACTIVE_KEY) mainSlot = 'free';
  });

// Add details (location, contacts, SMS result) to the active SOS. Does
// nothing if that SOS has ended, so it can never bring one back.
async function updateLive(id, changes) {
  if (!isLive(id)) return;
  setState({ alert: { ...state.alert, ...changes } });
  await storeActive(id);
}

/* ------------------------------------------------------------------ */
/* Ending: only finished once the end is stored on the phone           */
/* ------------------------------------------------------------------ */

const END_RETRY_MS = [1000, 3000, 10000, 30000]; // then every 30 seconds
const endings = new Map(); // alert id -> { failed, startedAt }; failed = not stored so far
const wakeUps = new Set(); // endings waiting for their next try

function showEndings() {
  const all = [...endings.values()];
  const ending = all.find((e) => e.failed) ?? all[0] ?? null;
  const status = state.status === 'ending' && !ending ? 'ready' : state.status;
  setState({ ending, status });
}

function retryEnding() {
  wakeUps.forEach((wake) => wake());
}

function pause(ms) {
  return new Promise((resolve) => {
    const wake = () => {
      clearTimeout(timer);
      wakeUps.delete(wake);
      resolve(undefined);
    };
    const timer = setTimeout(wake, ms);
    wakeUps.add(wake);
  });
}

// Store the end on the phone, trying until it works; resolves once it has.
// The database save (alertService, with its own retries) doesn't wait for it.
async function finishEnding(ended) {
  const { id } = ended;
  let safeElsewhere = false; // the end is in alertService's list or the database
  let uploading = false;
  const upload = () => {
    if (uploading) return;
    uploading = true;
    saveAlert(ended).then((result) => {
      if (!result?.ok) return;
      const wasSafe = safeElsewhere;
      safeElsewhere = true;
      if (!wasSafe && !endings.has(id)) clearSlot(id); // was kept only for this
    });
  };
  // Safe = after a restart the phone knows it ended: the ended version
  // replaced the active one, or it is stored elsewhere and the active one is gone.
  const store = async () => {
    if (await storeEnded(ended)) return true;
    if (!safeElsewhere) safeElsewhere = await recordAlertForSave(ended);
    upload();
    return safeElsewhere && clearSlot(id);
  };

  for (let attempt = 0; ; attempt += 1) {
    const stored = store();
    if (!(await waitUpTo(stored, STORE_LIMIT_MS))) {
      endings.set(id, { failed: true, startedAt: ended.startedAt });
      showEndings(); // say so: the end is not safely stored yet
      if (!(await stored)) {
        await pause(END_RETRY_MS[Math.min(attempt, END_RETRY_MS.length - 1)]);
        continue;
      }
    }
    break;
  }
  endings.delete(id);
  showEndings();
  cleanUpEnded(ended, () => safeElsewhere, upload);
}

// The end is safe on the phone. Hand it to alertService, then free the slot.
async function cleanUpEnded(
  ended,
  isSafeElsewhere = () => false,
  upload = () => {
    saveAlert(ended);
  },
) {
  if (isSafeElsewhere() || (await recordAlertForSave(ended))) await clearSlot(ended.id);
  upload();
}

/* ------------------------------------------------------------------ */
/* Restore after the app was closed (once per app run)                 */
/* ------------------------------------------------------------------ */

/** @type {Promise<void> | null} */
let restoring = null;
let earlier = []; // older SOSs that are still active, shown when no other SOS is

// Whose SOS it is: a user id, null (nobody's: started while signed out) or
// undefined (never recorded). Throws if the owner can't be read.
async function findOwner({ id, createdBy }) {
  const recorded = await ownerOf(id).catch((e) => {
    if (createdBy === undefined) throw e;
  });
  return recorded ?? createdBy ?? recorded;
}

// A saved SOS is only shown to the user it belongs to. One that is nobody's is
// always shown: it may be an emergency, and only this phone knows about it.
// If the owner was never recorded, it is only shown while signed out. If the
// owner can't be read this throws: it is not shown, and stays saved as it is.
async function mayBeShown(saved) {
  const owner = await findOwner(saved);
  return owner === null || (owner ?? null) === (await currentUserId());
}

let userVersion = 0; // changes with every sign-in and sign-out

function restoreOnce() {
  if (!restoring) restoring = restore();
  return restoring;
}

// Show an SOS that was saved as active before the app was closed.
function adopt(saved, isEarlier = false) {
  setState({
    alert: {
      ...saved,
      contacts: Array.isArray(saved.contacts) ? saved.contacts : [],
      point: saved.point ? { ...saved.point, isLastKnown: true } : null,
      isEarlier,
    },
    status: 'active',
    livePoint: null,
  });
  showSaveState();
  // Make sure it reaches the database, in case the app closed before its
  // first save succeeded. Same id; never overwrites. No SMS from here.
  resumeAlertSave(state.alert);
  track();
}

// Read one slot. Damaged text is copied to a backup key before the slot may
// be used again; if that fails too, the slot stays untouched.
async function readSlot(key) {
  const json = await AsyncStorage.getItem(key);
  if (!json) {
    if (key === ACTIVE_KEY && mainSlot === 'unknown') mainSlot = 'free';
    return null;
  }
  let saved = null;
  try {
    saved = JSON.parse(json);
  } catch (e) {
    // damaged; handled below
  }
  if (typeof saved?.id === 'string' && typeof saved.status === 'string') {
    if (key === ACTIVE_KEY) mainSlot = 'taken';
    slots.set(saved.id, key);
    return saved;
  }
  if (key === ACTIVE_KEY && mainSlot === 'unknown') {
    const backup = `${ACTIVE_KEY}.unreadable.${Date.now()}`;
    await AsyncStorage.setItem(backup, json);
    mainSlot = 'free';
    console.warn(`[SOS] the saved alert was damaged; the original was kept in ${backup}`);
  }
  return null;
}

async function readSlots() {
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(EXTRA_SLOT));
  return Promise.all([ACTIVE_KEY, ...keys].map(readSlot));
}

// Active SOSs of someone else are left out here, and left alone in storage.
async function readOwnSlots() {
  const found = (await readSlots()).filter(Boolean);
  const own = await Promise.all(
    found.map((saved) => saved.status !== 'active' || mayBeShown(saved)),
  );
  return found.filter((_, i) => own[i]);
}

/** @returns {Promise<void>} */
async function restore() {
  const version = userVersion;
  let found = [];
  try {
    found = await withTimeout(readOwnSlots(), RESTORE_LIMIT_MS);
  } catch (e) {
    // Unreadable is not the same as "no SOS": what is saved stays untouched
    // (see claimSlot) and reading is tried again later (see showEarlier).
    console.warn('[SOS] could not check the phone for a running SOS', e?.message);
    if (version === userVersion) restoring = null;
  }
  // Someone else signed in meanwhile: this was read for the wrong user, and
  // onUserChange reads again. Not waited for, so a new SOS is not delayed.
  if (version !== userVersion) return;
  const known = [state.alert, ...earlier].map((alert) => alert?.id);
  for (const saved of found) {
    if (endedIds.has(saved.id) || known.includes(saved.id)) continue;
    if (saved.status === 'active') {
      earlier.push(saved);
    } else {
      // It ended, but the app closed before that was fully saved. Finish now.
      endedIds.add(saved.id);
      cleanUpEnded(saved);
    }
  }
  earlier.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))); // newest first
  if (!state.alert && earlier.length) adopt(earlier.shift());
  else if (state.status === 'loading') setState({ status: 'ready' });
  showSaveState();
}

// Someone else signed in, or the user signed out. An SOS of another user
// disappears from the screens, but stays saved, active, for its owner. A
// running SOS stays, with its check and tracking, after only a sign-out, and
// if it is nobody's: it may be an emergency. It is still never uploaded then.
onUserChange(async () => {
  userVersion += 1;
  const version = userVersion;
  earlier = [];
  restoring = null;
  const { alert } = state;
  const userId = await currentUserId();
  if (alert && userId) {
    const owner = await findOwner(alert).catch(() => undefined);
    if (version !== userVersion) return;
    if (owner && owner !== userId && isLive(alert.id)) {
      stopTracking();
      lastEnded = null;
      setState({
        alert: null,
        status: 'ready',
        pendingConfirm: null,
        preparing: false,
        locating: false,
        livePoint: null,
        outcome: null,
        contacts: [],
        contactsStatus: 'loading',
      });
      decide(alert.id, 'cancelled'); // only ends the check, not the SOS
      refreshContacts();
    }
  }
  showEarlier();
});

// What the screens may say about saving, and about older SOSs still open.
function showSaveState() {
  const { alert } = state;
  const open = new Map();
  if (alert) {
    getBlockers(alert.id).forEach((other) => open.set(other.id, { ...other, onThisPhone: false }));
    earlier.forEach(({ id, startedAt }) => open.set(id, { id, startedAt, onThisPhone: true }));
  }
  setState({
    waitingUpload: !!alert && isWaiting(alert.id),
    ownerless: !!alert && isOwnerless(alert.id),
    earlierOpen: [...open.values()].filter(({ id }) => id !== alert?.id && !endedIds.has(id)),
  });
}
onSaveChange(showSaveState);

// After an SOS has ended: an older one may still be active. It is shown, not
// ended by itself, so that the user decides.
async function showEarlier() {
  await restoreOnce(); // reads again if reading failed before
  if (!state.alert && !activating && earlier.length) adopt(earlier.shift(), true);
}

/* ------------------------------------------------------------------ */
/* Contacts and location: helpful, but never needed to start an SOS    */
/* ------------------------------------------------------------------ */

// Read the contacts again. If reading fails, contacts read earlier are kept.
// An active SOS without contacts gets them as soon as there are some; a new
// SOS (forNewSOS) always gets the list just read.
async function refreshContacts(forNewSOS = false) {
  const result = await waitUpTo(readContacts(), CONTACTS_LIMIT_MS);
  const contacts = result?.ok ? result.contacts : state.contacts;
  setState({
    contacts,
    contactsStatus: contacts.length ? 'ok' : result?.ok ? 'empty' : 'unreadable',
  });
  if (state.alert && (forNewSOS || (!state.alert.contacts.length && contacts.length))) {
    updateLive(state.alert.id, { contacts });
  }
}

// True once tracking was started with location known to be allowed.
let trackingConfirmed = false;

// Track the active SOS. Each new point is also noted for display.
function track() {
  const { alert } = state;
  startTracking(alert, (point) => {
    if (isLive(alert.id)) setState({ livePoint: { alertId: alert.id, point } });
  });
}

function restartTracking() {
  if (!state.alert) return;
  stopTracking();
  track();
}

// Look up the location for a new SOS. May take long (the permission question
// can stay unanswered), so sendSOS() waits with a limit. A late answer still
// counts: the location is added and tracking starts then.
async function locate(id) {
  const point = await getBestLocation();
  if (!isLive(id)) return; // ended while we were waiting
  if (point) {
    trackingConfirmed = true;
    updateLive(id, { point });
    saveAlert(state.alert);
  }
  setState({ locating: false });
  restartTracking();
}

// Back in the app: permission may have been given in the phone's settings.
// This never shows the permission question itself.
AppState.addEventListener('change', (appState) => {
  if (appState !== 'active') return;
  if (!state.locating && !trackingConfirmed) restartTracking();
  retryEnding();
});

/* ------------------------------------------------------------------ */
/* The "Need help?" check                                              */
/* ------------------------------------------------------------------ */

// Only opening the SMS app waits for it; the SOS itself is already saved and
// tracked. It lives here, so switching screens can't lose it.
let decision = null; // { id, timer, resolve }
let lastEnded = null; // the SOS that ended last, until a new one is started

// Settle the check for alert `id` (once; later calls do nothing).
/** @param {string} id @param {'yes' | 'cancelled'} answer @param {Outcome} [kind] */
function decide(id, answer, kind = 'yes') {
  if (decision?.id !== id) return;
  const { timer, resolve } = decision;
  clearTimeout(timer);
  decision = null;
  setState(answer === 'yes' ? { pendingConfirm: null, outcome: { id, kind } } : { pendingConfirm: null });
  resolve(answer);
}

// Resolves 'yes' on YES or when time runs out, 'cancelled' if the SOS ends.
function askForHelp(id) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => decide(id, 'yes', 'timeout'), CONFIRM_MS);
    decision = { id, timer, resolve };
    setState({ pendingConfirm: { id, deadline: Date.now() + CONFIRM_MS } });
  });
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

// smsResult of an alert:
//   null                 the SMS app was never opened for it
//   'opened'             it was opened; no answer yet
//   'unknown'            it was opened; we can't tell if Send was pressed
//                        (always the case on Android)
//   'sent', 'cancelled'  as reported by iOS
//   'failed'             it could not be opened
// notMessaged: we know that no SOS message can have gone out.
const notMessaged = (alert) => [null, undefined, 'failed', 'cancelled'].includes(alert.smsResult);

// Open the SMS app and note what happened. Never ends the SOS: whatever the
// SMS app does, the alert and the tracking carry on.
async function composeSms(id, point) {
  if (!isLive(id)) return; // ended: don't open an SOS message any more
  setState({ preparing: false });
  const { contacts, smsResult: before } = state.alert;
  if (!contacts.length) return; // nobody to message; the screens say so
  // Once a message may have gone out, a later failure can't undo that.
  const mayBeOut = !notMessaged(state.alert);
  // Store this (and the location) first: the phone may close SAATH while the
  // SMS app is in front.
  await waitUpTo(updateLive(id, { smsResult: before === 'sent' ? 'sent' : 'opened' }), STORE_LIMIT_MS);
  if (!isLive(id)) return; // ended while we were waiting
  try {
    const result = await openSms(contacts, sosMessage(point));
    if (before === 'sent') return;
    await updateLive(id, { smsResult: result === 'cancelled' && mayBeOut ? before : result });
  } catch (e) {
    await updateLive(id, { smsResult: mayBeOut ? before : 'failed' });
    throw e;
  }
}

// Start an SOS. Contacts, location, SMS and storage problems never stop it.
// askFirst: show the 7-second check, and open the SMS app only on YES or when
// time runs out (NO cancels the SOS).
// Resolves to 'existing' if an SOS was already active: no second one is made.
async function sendSOS({ askFirst = false } = {}) {
  if (state.alert) return 'existing';
  if (activating) return undefined;
  activating = true; // set before any waiting, so a second press stops above
  // Also before any waiting: whose SOS this is. Someone who signs in from here
  // on doesn't become its owner.
  const owner = userRightNow();
  const createdBy = lastKnownUserId();
  lastEnded = null;
  setState({ status: 'sending', outcome: null });
  let id;
  try {
    await restoreOnce(); // an SOS from before a restart may still be loading
    if (state.alert) return 'existing';
    id = makeId();
    noteOwner(id, owner);
    claimSlot(id);
    trackingConfirmed = false;
    setState({
      status: 'active',
      alert: {
        id,
        status: 'active',
        startedAt: new Date().toISOString(),
        point: null, // added by locate()
        contacts: state.contacts, // replaced by a fresh list below
        smsResult: null, // the SMS app has not been opened yet
        createdBy, // so that only this user gets it back
      },
      livePoint: null,
      preparing: true,
      locating: true,
    });
  } finally {
    activating = false;
  }
  showSaveState();

  // 1. Store it on the phone and queue the database save.
  await waitUpTo(storeActive(id), STORE_LIMIT_MS);
  if (!isLive(id)) return undefined; // ended while we were waiting
  saveAlert(state.alert);

  // 2. All at the same time: the check, the contacts and the location.
  const answer = askFirst ? askForHelp(id) : Promise.resolve('yes');
  const contactsRead = refreshContacts(true);
  await waitUpTo(locate(id), LOCATION_LIMIT_MS);
  if (isLive(id) && state.locating) {
    // No location in time. Carry on without it; locate() may still add it.
    setState({ locating: false });
    restartTracking();
  }
  await contactsRead;

  // 3. Open the SMS app last, with the location if we have it by now.
  if ((await answer) !== 'yes' || !isLive(id)) return undefined; // NO or ended
  try {
    await composeSms(id, state.alert.point);
  } catch (e) {
    if (!isLive(id)) return undefined;
    console.warn('[SOS] the SMS app could not be opened', e?.message);
    Popup.alert('Could not open SMS', 'Contacts not messaged. Call them or 112. SOS is still active.');
  }
  return undefined;
}

// Open the SOS message by hand (again, or for the first time after a restart).
async function resend() {
  if (decision) {
    decide(decision.id, 'yes'); // same as pressing YES
    return;
  }
  if (!state.alert || state.preparing) return; // it is about to open already
  const { id } = state.alert;
  setState({ preparing: true });
  try {
    if (!state.alert.contacts.length) await refreshContacts();
    if (!isLive(id)) return;
    let point = null;
    if (state.alert.contacts.length) {
      const fresh = await waitUpTo(getBestLocation(), LOCATION_LIMIT_MS);
      if (!isLive(id)) return;
      if (fresh) updateLive(id, { point: fresh });
      point = fresh ?? (state.alert.point && { ...state.alert.point, isLastKnown: true });
    }
    await composeSms(id, point);
  } catch (e) {
    console.warn('[SOS] the SMS app could not be opened', e?.message);
    Popup.alert('Could not open SMS', 'Try again, or call your contacts or 112.');
  }
}

// endStatus: 'resolved' (I'm safe, tell contacts) or 'cancelled' (stop without SMS)
/** @param {'resolved' | 'cancelled'} endStatus @param {Outcome} [kind] */
async function endSOS(endStatus, kind) {
  if (!state.alert) return; // nothing active, or already ending
  const ended = { ...state.alert, status: endStatus, endedAt: new Date().toISOString() };
  // First, before any waiting: it has ended for every screen.
  endedIds.add(ended.id);
  stopTracking();
  lastEnded = ended.id;
  endings.set(ended.id, { failed: false, startedAt: ended.startedAt });
  setState({
    alert: null,
    status: 'ending',
    pendingConfirm: null,
    preparing: false,
    locating: false,
    livePoint: null,
    outcome: {
      id: ended.id,
      kind: kind ?? (notMessaged(ended) ? 'notMessaged' : 'notTold'), // 'resolved': until the SMS below
    },
  });
  showEndings();
  showSaveState();
  decide(ended.id, 'cancelled'); // stop a running "Need help?" check

  // 'ending' turns into 'ready' only once the end is stored. The "I am safe"
  // SMS below doesn't wait longer than this for it.
  const finished = finishEnding(ended);
  finished.then(showEarlier);
  await waitUpTo(finished, STORE_LIMIT_MS);
  if (endStatus !== 'resolved' || !ended.contacts.length) return;
  // Not if a new SOS was started meanwhile: that one is shown then.
  const tell = (result) => {
    if (lastEnded === ended.id) setState({ outcome: { id: ended.id, kind: result } });
  };
  tell('safeOpened'); // says that Send must be pressed, not that it was sent
  try {
    const result = await openSms(ended.contacts, safeMessage());
    tell(result === 'cancelled' ? 'safeFailed' : 'safeOpened'); // again, now that the user is back
  } catch (e) {
    tell('safeFailed');
    console.warn('[SOS] the "I am safe" SMS could not be opened', e?.message);
    Popup.alert('Could not open SMS', 'SOS is stopped. Tell your contacts you are safe.');
  }
}

// Stop an older SOS while a newer one keeps running. Only call this after the
// user confirmed exactly this one. Resolves to true once it is stopped; the
// newer SOS is then uploaded straight away, if there is a connection.
async function stopEarlier(id) {
  const current = state.alert;
  if (!current || state.stoppingEarlier || !state.earlierOpen.some((open) => open.id === id)) return false;
  setState({ stoppingEarlier: true });
  let stopped = false;
  try {
    await restoreOnce();
    const saved = earlier.find((alert) => alert.id === id);
    if (saved) {
      if (await mayBeShown(saved)) {
        const ended = { ...saved, status: 'cancelled', endedAt: new Date().toISOString() };
        earlier = earlier.filter((alert) => alert.id !== id);
        endedIds.add(id);
        endings.set(id, { failed: false, startedAt: ended.startedAt });
        showEndings();
        await waitUpTo(finishEnding(ended), STORE_LIMIT_MS); // carries on if slower
        stopped = true;
      }
    } else if (restoring) {
      // Not on this phone (we could read everything): only in the database.
      stopped = await stopOpenAlert(current.id, id);
      if (stopped) endedIds.add(id);
    }
  } catch (e) {
    console.warn(`[SOS] the earlier alert could not be stopped (alert ${id})`, e?.message);
  }
  setState({ stoppingEarlier: false });
  showSaveState();
  if (!stopped) {
    Popup.alert(
      'Earlier SOS not stopped',
      'Check your connection and try again. Your current SOS keeps running.',
    );
  }
  return stopped;
}

/**
 * Call this BEFORE signing out, and sign out only if `ok` is true. It never
 * stops an SOS and never deletes a saved one, or one still to be uploaded.
 *
 * reason: 'active-sos'      an SOS is running; the user must stop it first
 *         'not-saved'       it was stopped, but the phone could not store that yet
 *         'storage'         the phone's storage can't be read, so we can't be sure
 *         'waiting-upload'  stopped and stored, but not online yet. Try again
 *                           with a connection, or, if the user accepts that it
 *                           is uploaded at their next sign-in, pass
 *                           { allowWaitingUploads: true }.
 * @param {{ allowWaitingUploads?: boolean }} [options]
 * @returns {Promise<{ ok: boolean, reason?: 'active-sos' | 'not-saved' | 'storage' | 'waiting-upload', message?: string }>}
 */
export async function clearSOSOnLogout({ allowWaitingUploads = false } = {}) {
  /** @param {'active-sos' | 'not-saved' | 'storage' | 'waiting-upload'} reason @param {string} message */
  const refuse = (reason, message) => ({ ok: false, reason, message });
  const isActive = () => !!state.alert || activating || earlier.length > 0;
  const active = refuse('active-sos', 'An SOS is still active. Stop it on the SOS screen before you log out.');

  let version;
  do {
    version = userVersion;
    await restoreOnce();
  } while (version !== userVersion); // read again for a user who just signed in
  if (isActive()) return active;
  if (endings.size) retryEnding();
  for (let i = 0; endings.size && i < 20; i += 1) await pause(100);
  if (endings.size) {
    return refuse(
      'not-saved',
      'Your SOS is stopped, but this is not saved on your phone yet. Keep SAATH open and try again.',
    );
  }
  if (!restoring) {
    return refuse('storage', 'SAATH could not check this phone for an active SOS. Please try again.');
  }
  const userId = await currentUserId();
  if (await hasWaitingAlerts(userId)) await waitUpTo(retryPendingSaves(), LOGOUT_UPLOAD_LIMIT_MS);
  if (!allowWaitingUploads && (await hasWaitingAlerts(userId))) {
    return refuse(
      'waiting-upload',
      'Your SOS is stopped, but SAATH could not tell the server yet. Connect to the internet and try again. If you log out now, it is sent the next time you log in on this phone.',
    );
  }
  if (isActive()) return active; // one was started while we were waiting
  // Only what is in memory. Saved alerts and owners stay for their user.
  stopTracking();
  setState({ contacts: [], contactsStatus: 'loading', livePoint: null });
  return { ok: true };
}

// "Need help?" answers. Repeated taps do nothing.
function confirmSOS() {
  if (decision) decide(decision.id, 'yes');
}
function declineSOS() {
  if (decision) endSOS('cancelled', 'declined');
}

// Forget one outcome message. Only that one: a newer message stays. Changes
// nothing about the SOS itself.
/** @param {SOSState['outcome']} old */
function clearOutcome(old) {
  if (old && state.outcome === old) setState({ outcome: null });
}

/* ------------------------------------------------------------------ */
/* The hook                                                            */
/* ------------------------------------------------------------------ */

const actions = {
  sendSOS,
  confirmSOS,
  declineSOS,
  resend,
  endSOS: (/** @type {'resolved' | 'cancelled'} */ endStatus) => endSOS(endStatus),
  retryEnding,
  stopEarlier,
  clearOutcome,
  refreshContacts: () => refreshContacts(),
};

// What we really know about the location. 'available' means this phone has
// found it; it doesn't say that anyone has received it.
/** @param {SOSState} shared @returns {'inactive' | 'available' | 'locating' | 'lastKnown' | 'unavailable'} */
function getLocationStatus({ alert, livePoint, locating }) {
  if (!alert) return 'inactive';
  if (livePoint?.alertId === alert.id || (alert.point && !alert.point.isLastKnown)) return 'available';
  if (locating) return 'locating';
  return alert.point ? 'lastKnown' : 'unavailable';
}

// status: 'loading' -> 'ready' -> 'sending' -> 'active' -> 'ending' -> 'ready'
export function useSOS() {
  const shared = useSyncExternalStore(subscribe, getState, getState);
  useEffect(() => {
    restoreOnce();
    refreshContacts();
  }, []);
  return {
    ...shared,
    ...actions,
    notMessaged: !!shared.alert && notMessaged(shared.alert),
    locationStatus: getLocationStatus(shared),
  };
}
