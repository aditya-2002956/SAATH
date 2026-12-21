// Keeps location updates running while the user moves between screens.
// Foreground only: updates pause when the app is in the background or closed.
import { watchLocation } from './locationService';
import { saveLocation } from './alertService';

let current = null;

// onPoint (optional) is told about each new point, after it was handed over
// for saving. For display only.
/** @param {any} alert @param {(point: any) => void} [onPoint] */
export async function startTracking(alert, onPoint) {
  if (current?.id === alert.id) return;
  stopTracking();
  const session = { id: alert.id, subscription: null };
  current = session;
  const isActive = () => current === session;
  try {
    const subscription = await watchLocation((point) => {
      if (!isActive()) return;
      saveLocation(alert, point, isActive);
      onPoint?.(point);
    });
    if (isActive()) session.subscription = subscription;
    else subscription?.remove();
  } catch (e) {
    if (isActive()) current = null;
  }
}

export function stopTracking() {
  current?.subscription?.remove();
  current = null;
}
