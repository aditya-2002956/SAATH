import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

// How long temporary messages stay on the screen.
export const ACTIVATED_MS = 1500;
export const SUCCESS_MS = 2000;
export const ERROR_MS = 3000;

/**
 * Calls `clear(message)` once `message` has been shown for `ms`. Pass null
 * when there is nothing to clear.
 *
 * Every message must be a new object: a new message then always gets its own
 * full time, and the timer of an older one is cancelled. `clear` must stay the
 * same function between renders, and only clear the message it is given.
 *
 * Time only counts while SAATH is in front, so a message can't run out while
 * the user is in the SMS app. It starts again when they come back.
 * @template T
 * @param {T | null | undefined} message
 * @param {number} ms
 * @param {(message: T) => void} clear
 */
export function useAutoDismiss(message, ms, clear) {
  useEffect(() => {
    if (!message) return undefined;
    let timer;
    const start = () => {
      clearTimeout(timer);
      timer = setTimeout(() => clear(message), ms);
    };
    if (AppState.currentState !== 'background') start();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') start();
      else clearTimeout(timer);
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [message, ms, clear]);
}

/**
 * Like useState for one temporary message: it goes away by itself after `ms`,
 * and with the screen it belongs to.
 * @template T
 * @param {number} ms
 * @returns {[T | null, (message: T | null) => void]}
 */
export function useTimedMessage(ms) {
  const [message, setMessage] = useState(/** @type {T | null} */ (null));
  const clear = useCallback((old) => setMessage((now) => (now === old ? null : now)), []);
  useAutoDismiss(message, ms, clear);
  return [message, setMessage];
}
