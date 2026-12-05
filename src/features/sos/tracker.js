// Keeps location updates running while the user moves between screens.
// Foreground only: updates pause when the app is in the background or closed.
import { watchLocation } from './locationService';
import { saveLocation } from './alertService';

let current = null;

export async function startTracking(alert) {
  if (current?.id === alert.id) return;
  stopTracking();
  const session = { id: alert.id, subscription: null };
  current = session;
  const isActive = () => current === session;
  try {
    const subscription = await watchLocation((point) => {
      if (isActive()) saveLocation(alert, point, isActive);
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
