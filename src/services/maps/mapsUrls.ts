export type MapTravelMode = 'walking' | 'driving' | 'transit' | 'bicycling';
export type NearbyHelpKind = 'police station' | 'hospital';

export function buildDirectionsUrl(origin: string, destination: string, travelMode: MapTravelMode) {
  const params = new URLSearchParams({
    api: '1',
    origin: origin.trim(),
    destination: destination.trim(),
    travelmode: travelMode,
  });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function buildNearbyHelpUrl(origin: string, kind: NearbyHelpKind) {
  const params = new URLSearchParams({ api: '1', query: `${kind} near ${origin.trim()}` });
  return `https://www.google.com/maps/search/?${params.toString()}`;
}
