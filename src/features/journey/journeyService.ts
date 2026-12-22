import AsyncStorage from '@react-native-async-storage/async-storage';

export type JourneyCheckIn = {
  destination: string;
  startedAt: string;
  expectedArrivalAt: string;
  lastCheckInAt: string;
  checkInCount: number;
};

const journeyKey = (userId: string) => `saath.journey:${userId}`;

export async function loadJourneyCheckIn(userId: string): Promise<JourneyCheckIn | null> {
  const stored = await AsyncStorage.getItem(journeyKey(userId));
  if (!stored) return null;
  try {
    const value = JSON.parse(stored) as JourneyCheckIn;
    if (!value.destination || !value.startedAt || !value.expectedArrivalAt || !value.lastCheckInAt) return null;
    return value;
  } catch {
    return null;
  }
}

export async function startJourneyCheckIn(userId: string, destination: string, etaMinutes: number): Promise<JourneyCheckIn> {
  const now = new Date();
  const journey: JourneyCheckIn = {
    destination: destination.trim(),
    startedAt: now.toISOString(),
    expectedArrivalAt: new Date(now.getTime() + etaMinutes * 60_000).toISOString(),
    lastCheckInAt: now.toISOString(),
    checkInCount: 0,
  };
  await AsyncStorage.setItem(journeyKey(userId), JSON.stringify(journey));
  return journey;
}

export async function markJourneySafe(userId: string): Promise<JourneyCheckIn> {
  const journey = await loadJourneyCheckIn(userId);
  if (!journey) throw new Error('There is no active journey check-in.');
  const updated = { ...journey, lastCheckInAt: new Date().toISOString(), checkInCount: journey.checkInCount + 1 };
  await AsyncStorage.setItem(journeyKey(userId), JSON.stringify(updated));
  return updated;
}

export async function endJourneyCheckIn(userId: string): Promise<void> {
  await AsyncStorage.removeItem(journeyKey(userId));
}
