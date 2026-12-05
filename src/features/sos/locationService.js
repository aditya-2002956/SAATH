import * as Location from 'expo-location';
import { withTimeout } from './utils';

const toPoint = (pos, isLastKnown) => ({
  latitude: pos.coords.latitude,
  longitude: pos.coords.longitude,
  accuracy: pos.coords.accuracy,
  isLastKnown,
});

// Never throws: an SOS must still go out when location is unavailable.
export async function getBestLocation() {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    try {
      const pos = await withTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        8000
      );
      return toPoint(pos, false);
    } catch (e) {
      const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 });
      return last ? toPoint(last, true) : null;
    }
  } catch (e) {
    return null;
  }
}

export async function watchLocation(onPoint) {
  const { status } = await Location.getForegroundPermissionsAsync();
  if (status !== 'granted') return null;
  return Location.watchPositionAsync(
    { accuracy: Location.Accuracy.High, timeInterval: 15000, distanceInterval: 20 },
    (pos) => onPoint(toPoint(pos, false))
  );
}
