import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert as Popup } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadContacts } from './contactsService';
import { getBestLocation } from './locationService';
import { openSms } from './smsService';
import { saveAlert } from './alertService';
import { startTracking, stopTracking } from './tracker';
import { sosMessage, safeMessage } from './message';
import { makeId } from './utils';

const ACTIVE_KEY = 'saath.activeAlert';

// Database writes run one after another, so "ended" can never be overwritten by "active".
let writes = Promise.resolve();
const queueSave = (alert) => {
  writes = writes.then(() => saveAlert(alert));
  return writes;
};

// status: 'loading' -> 'ready' -> 'sending' -> 'active' -> 'ready'
export function useSOS() {
  const [status, setStatus] = useState('loading');
  const [alert, setAlert] = useState(null);
  const [contacts, setContacts] = useState([]);
  const busy = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(ACTIVE_KEY);
        if (saved) {
          const restored = JSON.parse(saved);
          setAlert(restored);
          setStatus('active');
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

  const sendSOS = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setStatus('sending');
    try {
      const [list, point] = await Promise.all([loadContacts(), getBestLocation()]);
      setContacts(list);
      if (!list.length) {
        Popup.alert('No emergency contacts', 'Add a contact first. In danger, call 112 now.');
        setStatus('ready');
        return;
      }
      const result = await openSms(list, sosMessage(point));
      if (result === 'cancelled') {
        setStatus('ready');
        return;
      }
      const next = {
        id: makeId(),
        status: 'active',
        startedAt: new Date().toISOString(),
        point,
        contacts: list,
        smsResult: result,
      };
      await AsyncStorage.setItem(ACTIVE_KEY, JSON.stringify(next)).catch(() => {});
      setAlert(next);
      setStatus('active');
      queueSave(next);
      startTracking(next);
    } catch (e) {
      Popup.alert('Could not prepare the SOS', `${e.message}\nCall 112 if you are in danger.`);
      setStatus('ready');
    } finally {
      busy.current = false;
    }
  }, []);

  const resend = useCallback(async () => {
    if (!alert) return;
    try {
      const fresh = await getBestLocation();
      const point = fresh ?? (alert.point && { ...alert.point, isLastKnown: true });
      await openSms(alert.contacts, sosMessage(point));
    } catch (e) {
      Popup.alert('Could not open SMS', e.message);
    }
  }, [alert]);

  // endStatus: 'resolved' (I'm safe, tell contacts) or 'cancelled' (stop without SMS)
  const endSOS = useCallback(
    async (endStatus) => {
      if (!alert || busy.current) return;
      busy.current = true;
      try {
        stopTracking();
        const ended = { ...alert, status: endStatus, endedAt: new Date().toISOString() };
        await AsyncStorage.removeItem(ACTIVE_KEY).catch(() => {});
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
