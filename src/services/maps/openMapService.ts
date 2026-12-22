export type Coordinates = { latitude: number; longitude: number };
export type MapTravelMode = 'foot' | 'car' | 'bike';

export type PlaceSuggestion = {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
};

export type RouteAlternative = {
  id: string;
  distanceMeters: number;
  durationSeconds: number;
  coordinates: [number, number][]; // GeoJSON longitude, latitude pairs.
  efficiencyScore: number;
};

type PhotonFeature = {
  geometry?: { coordinates?: number[] };
  properties?: {
    osm_type?: string;
    osm_id?: number;
    name?: string;
    housenumber?: string;
    street?: string;
    district?: string;
    city?: string;
    state?: string;
    country?: string;
  };
};

type NominatimPlace = {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
};
let lastNominatimRequestAt = 0;

export async function searchPlaces(
  query: string,
  near?: Coordinates,
  signal?: AbortSignal,
  options: { fallbackToNominatim?: boolean } = {},
): Promise<PlaceSuggestion[]> {
  const cleanQuery = query.trim();
  if (cleanQuery.length < 2) return [];

  const params = new URLSearchParams({
    q: cleanQuery,
    limit: '6',
    lang: 'en',
    lat: String(near?.latitude ?? 12.9716),
    lon: String(near?.longitude ?? 77.5946),
    zoom: '13',
  });
  let features: PhotonFeature[] = [];
  try {
    const response = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, { signal });
    if (!response.ok) throw new Error('Photon returned an error.');
    const body = await response.json() as { features?: PhotonFeature[] };
    features = body.features ?? [];
    if (!features.length && options.fallbackToNominatim) {
      return await searchNominatim(cleanQuery, signal);
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    if (options.fallbackToNominatim) return await searchNominatim(cleanQuery, signal);
    throw new Error('Place search could not connect. Tap Search to try the backup map search.');
  }
  const suggestions: PlaceSuggestion[] = [];
  const seenLabels = new Set<string>();

  for (const feature of features) {
    const properties = feature.properties ?? {};
    const coordinates = feature.geometry?.coordinates;
    if (!coordinates || coordinates.length < 2 || !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) continue;

    const street = [properties.housenumber, properties.street].filter(Boolean).join(' ');
    const label = [properties.name || street || properties.district || properties.city, properties.city, properties.state, properties.country]
      .filter((part, index, all) => Boolean(part) && all.indexOf(part) === index)
      .join(', ');
    if (!label || seenLabels.has(label.toLowerCase())) continue;
    seenLabels.add(label.toLowerCase());
    suggestions.push({
      id: `${properties.osm_type ?? 'place'}-${properties.osm_id ?? suggestions.length}`,
      label,
      longitude: coordinates[0],
      latitude: coordinates[1],
    });
  }

  return suggestions;
}

// Nominatim is only called after the user taps Search, never while they type.
// Its public service does not support autocomplete and has strict usage limits.
async function searchNominatim(query: string, signal?: AbortSignal): Promise<PlaceSuggestion[]> {
  const waitMs = Math.max(0, 1000 - (Date.now() - lastNominatimRequestAt));
  if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
  if (signal?.aborted) throw new Error('Place search was cancelled.');
  lastNominatimRequestAt = Date.now();
  const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: '6', countrycodes: 'in', addressdetails: '0' });
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    signal,
    headers: { 'User-Agent': 'SAATH-WomenSafetyApp/1.0 (open-source student project)' },
  });
  if (!response.ok) throw new Error('Both place search services are unavailable. Check your connection and retry.');
  const places = await response.json() as NominatimPlace[];
  return places
    .map((place) => ({
      id: `nominatim-${place.place_id}`,
      label: place.display_name,
      latitude: Number(place.lat),
      longitude: Number(place.lon),
    }))
    .filter((place) => Number.isFinite(place.latitude) && Number.isFinite(place.longitude));
}

type OsrmRoute = { distance: number; duration: number; geometry?: { coordinates?: [number, number][] } };

export async function fetchRouteAlternatives(
  origin: Coordinates,
  destination: Coordinates,
  mode: MapTravelMode,
  signal?: AbortSignal,
): Promise<RouteAlternative[]> {
  const service = mode === 'foot' ? 'routed-foot' : mode === 'bike' ? 'routed-bike' : 'routed-car';
  const coordinates = `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`;
  const url = `https://routing.openstreetmap.de/${service}/route/v1/driving/${coordinates}?alternatives=true&overview=full&geometries=geojson&steps=false`;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('The open routing service did not return routes. Try again shortly.');
  const body = await response.json() as { code?: string; routes?: OsrmRoute[] };
  if (body.code !== 'Ok' || !body.routes?.length) throw new Error('No route was found for those places and travel mode.');

  const fastest = Math.min(...body.routes.map((route) => route.duration));
  const shortest = Math.min(...body.routes.map((route) => route.distance));
  return body.routes
    .filter((route) => route.geometry?.coordinates?.length)
    .map((route, index) => ({
      id: `route-${index + 1}`,
      distanceMeters: route.distance,
      durationSeconds: route.duration,
      coordinates: route.geometry!.coordinates!,
      // Convenience score only: 65% relative duration and 35% relative distance.
      efficiencyScore: Math.round(65 * fastest / route.duration + 35 * shortest / route.distance),
    }))
    .sort((a, b) => b.efficiencyScore - a.efficiencyScore)
    .map((route, index) => ({ ...route, id: `route-${index + 1}` }));
}
