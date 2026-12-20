import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert as Popup } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadContacts } from './contactsService';
import { getBestLocation } from './locationService';
import { openSms } from './smsService';
import { recordAlertForSave, resumeAlertSave, saveAlert } from './alertService';
import { startTracking, stopTracking } from './tracker';
import { sosMessage, safeMessage } from './message';
import { makeId } from './utils';

const ACTIVE_KEY = 'saath.activeAlert';

// Database writes run one after another, so "ended" can never be overwritten by "active".
// The queue itself now lives in alertService.js, so offline retries share it too.
const queueSave = (alert) => saveAlert(alert);

// Shared by every visit to the SOS screen, so leaving and reopening it
// can't start a second SOS.
let activating = false; // an SOS is being created right now
let liveAlert = null; // the SOS that is currently active, newest version

// Store the active alert on the phone, so it survives the app being closed.
const storeActive = (alert) =>
  AsyncStorage.setItem(ACTIVE_KEY, JSON.stringify(alert)).catch((e) => {
    // Keep going: a storage problem must not stop someone calling for help.
    console.warn(`[SOS] active alert could not be stored on the phone (alert ${alert.id})`, e?.message);
  });

// Add details (location, SMS result) to the active alert and store it.
// Does nothing if that SOS has ended, so it can never bring one back.
async function updateLive(id, changes) {
  if (liveAlert?.id !== id) return;
  liveAlert = { ...liveAlert, ...changes };
  await storeActive(liveAlert);
}

// status: 'loading' -> 'ready' -> 'sending' -> 'active' -> 'ready'
export function useSOS() {
  const [status, setStatus] = useState('loading');
  const [alert, setAlert] = useState(null);
  const [contacts, setContacts] = useState([]);
  const busy = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        const restored = liveAlert ?? JSON.parse(await AsyncStorage.getItem(ACTIVE_KEY));
        if (restored) {
          if (restored.status !== 'active') {
            // An ended alert left here because storing it for saving failed
            // last time (see endSOS). Save it now; the SOS stays ended.
            if (await recordAlertForSave(restored)) {
              await AsyncStorage.removeItem(ACTIVE_KEY).catch(() => {});
            }
            queueSave(restored);
            setStatus('ready');
            return;
          }
          liveAlert = restored;
          setAlert(restored);
          setStatus('active');
          // Make sure it reaches the database, in case the app closed before
          // its first save succeeded. Same id; never overwrites; no SMS.
          resumeAlertSave(restored);
          startTracking(restored);
          return;
        }
      } catch (e) {
        // ignore a broken saved value
      }
      setStatus('ready');
    })();
    loadContacts().then(setContacts).catch(() => {});
  }, []);

  // Open the SMS app and note what happened. Never ends the SOS: whatever the
  // SMS app does, the alert and the tracking carry on.
  const composeSms = useCallback(async (id, list, point) => {
    if (liveAlert?.id !== id) return; // ended: don't open an SOS message any more
    const result = await openSms(list, sosMessage(point));
    // 'sent' is only reported by iOS, after the user pressed Send. Keep it.
    if (liveAlert?.smsResult !== 'sent') await updateLive(id, { smsResult: result });
    if (liveAlert?.id === id) setAlert(liveAlert);
  }, []);

  const sendSOS = useCallback(async () => {
    if (activating) return;
    if (liveAlert) {
      // Already active: show it instead of starting another one.
      setAlert(liveAlert);
      setStatus('active');
      return;
    }
    activating = true;
    setStatus('sending');
    let id;
    let list;
    try {
      list = await loadContacts();
      setContacts(list);
      if (!list.length) {
        Popup.alert('No emergency contacts', 'Add a contact first. In danger, call 112 now.');
        setStatus('ready');
        return;
      }

      // 1. Create the alert and store it on the phone before anything slow.
      id = makeId();
      liveAlert = {
        id,
        status: 'active',
        startedAt: new Date().toISOString(),
        point: null, // added below, once we have it
        contacts: list,
        smsResult: null, // the SMS app has not been opened yet
      };
      await storeActive(liveAlert);
      queueSave(liveAlert);
    } catch (e) {
      Popup.alert('Could not prepare the SOS', `${e.message}\nCall 112 if you are in danger.`);
      setStatus('ready');
      return;
    } finally {
      activating = false;
    }

    // 2. Get the location. This also asks for permission, which tracking needs.
    const point = await getBestLocation();
    if (liveAlert?.id !== id) return; // ended while we were waiting
    if (point) {
      await updateLive(id, { point });
      if (liveAlert?.id !== id) return;
      queueSave(liveAlert);
    }

    // 3. Show it as active and start tracking, whatever happens with the SMS.
    setAlert(liveAlert);
    setStatus('active');
    startTracking(liveAlert);

    // 4. Open the SMS app last.
    try {
      await composeSms(id, list, point);
    } catch (e) {
      if (liveAlert?.id !== id) return;
      await updateLive(id, { smsResult: 'failed' });
      if (liveAlert?.id === id) setAlert(liveAlert);
      Popup.alert(
        'SMS could not be opened',
        `Your SOS is still active, but your contacts have not been messaged. Call them, or call 112 if you are in danger.\n(${e.message})`
      );
    }
  }, [composeSms]);

  const resend = useCallback(async () => {
    if (!alert) return;
    try {
      const fresh = await getBestLocation();
      const point = fresh ?? (alert.point && { ...alert.point, isLastKnown: true });
      await composeSms(alert.id, alert.contacts, point);
    } catch (e) {
      Popup.alert('Could not open SMS', e.message);
    }
  }, [alert, composeSms]);

  // endStatus: 'resolved' (I'm safe, tell contacts) or 'cancelled' (stop without SMS)
  const endSOS = useCallback(
    async (endStatus) => {
      if (!alert || busy.current) return;
      busy.current = true;
      try {
        stopTracking();
        // Use the newest version, which may have a location this screen lacks.
        const latest = liveAlert?.id === alert.id ? liveAlert : alert;
        liveAlert = null; // from here on, nothing can update or re-store it as active
        const ended = { ...latest, status: endStatus, endedAt: new Date().toISOString() };
        // Store the ended alert for saving BEFORE removing the local active copy,
        // so being closed in between can't lose it.
        if (await recordAlertForSave(ended)) {
          await AsyncStorage.removeItem(ACTIVE_KEY).catch(() => {});
        } else {
          // Couldn't store it for saving: keep the ENDED version under the
          // active key instead, so the next app start can finish saving it.
          console.warn(`[SOS] ended alert kept on the phone for a later save (alert ${ended.id})`);
          await AsyncStorage.setItem(ACTIVE_KEY, JSON.stringify(ended)).catch(() => {});
        }
        queueSave(ended);
        setAlert(null);
        setStatus('ready');
        if (endStatus === 'resolved') {
          await openSms(ended.contacts, safeMessage());
        }
      } catch (e) {
        Popup.alert('Alert stopped', `The "I am safe" SMS could not be opened: ${e.message}`);
      } finally {
        busy.current = false;
      }
    },
    [alert]
  );

  return { status, alert, contacts, sendSOS, resend, endSOS };
}
