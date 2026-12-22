import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { colors } from '../../theme/colors';
import { radius, spacing } from '../../theme';
import { buildDirectionsUrl, buildNearbyHelpUrl } from '../../services/maps/mapsUrls';
import {
  fetchRouteAlternatives,
  searchPlaces,
  type MapTravelMode,
  type PlaceSuggestion,
  type RouteAlternative,
} from '../../services/maps/openMapService';

type PlaceField = 'origin' | 'destination';
type MapPayload = {
  origin: [number, number] | null;
  destination: [number, number] | null;
  routes: RouteAlternative[];
  selectedRoute: number;
};

const MODES: { key: MapTravelMode; label: string }[] = [
  { key: 'foot', label: 'Walk' },
  { key: 'car', label: 'Drive' },
  { key: 'bike', label: 'Cycle' },
];
const ROUTE_COLORS = [colors.primary, colors.routeSecondary, colors.warning];

const MAP_HTML = `<!doctype html>
<html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
html,body,#map{height:100%;width:100%;margin:0;background:${colors.mapBackground};font-family:Arial,sans-serif}.leaflet-container{background:${colors.mapBackground}}.leaflet-control-attribution{font-size:9px!important}.saath-marker{width:28px;height:28px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:2px solid #fff;box-shadow:0 2px 7px #0009;display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:700}.saath-marker span{transform:rotate(45deg)}.start-marker{background:${colors.success}}.end-marker{background:${colors.emergency}}.route-marker{width:25px;height:25px;border-radius:50%;border:2px solid #fff;color:white;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:bold;box-shadow:0 2px 7px #0009}
</style><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script></head>
<body><div id="map"></div><script>
const map=L.map('map',{zoomControl:false,attributionControl:true}).setView([12.9716,77.5946],12);
const baseTiles=L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png',{maxZoom:20,attribution:'© OpenStreetMap contributors, © CARTO'}).addTo(map);
baseTiles.on('tileerror',()=>window.ReactNativeWebView&&window.ReactNativeWebView.postMessage('tile-error'));
baseTiles.on('load',()=>window.ReactNativeWebView&&window.ReactNativeWebView.postMessage('tile-ready'));
L.control.zoom({position:'bottomright'}).addTo(map);
let layer=L.layerGroup().addTo(map); const routeColors=${JSON.stringify(ROUTE_COLORS)};
function pin(label,kind){return L.divIcon({className:'',html:'<div class="saath-marker '+kind+'"><span>'+label+'</span></div>',iconSize:[30,36],iconAnchor:[15,34]});}
function setRouteData(data){
 layer.clearLayers(); const bounds=[];
 if(data.origin){const p=[data.origin[0],data.origin[1]];L.marker(p,{icon:pin('S','start-marker')}).addTo(layer).bindPopup('Starting point');bounds.push(p);}
 if(data.destination){const p=[data.destination[0],data.destination[1]];L.marker(p,{icon:pin('D','end-marker')}).addTo(layer).bindPopup('Destination');bounds.push(p);}
 data.routes.forEach((r,i)=>{const line=r.coordinates.map(c=>[c[1],c[0]]);const selected=i===data.selectedRoute;const color=routeColors[i%routeColors.length];const poly=L.polyline(line,{color:color,weight:selected?7:4,opacity:selected?0.96:0.7,lineCap:'round',lineJoin:'round'}).addTo(layer);poly.on('click',()=>window.ReactNativeWebView.postMessage('route:'+i));if(line.length){const mid=line[Math.floor(line.length/2)];L.marker(mid,{icon:L.divIcon({className:'',html:'<div class="route-marker" style="background:'+color+'">'+String.fromCharCode(65+i)+'</div>',iconSize:[25,25],iconAnchor:[12,12]})}).addTo(layer);bounds.push(...line);}});
 if(bounds.length===1)map.setView(bounds[0],15);else if(bounds.length>1)map.fitBounds(bounds,{padding:[32,32],maxZoom:15});
}
window.saathSetRouteData=setRouteData;
window.ReactNativeWebView&&window.ReactNativeWebView.postMessage('map-ready');
</script></body></html>`;

export function SafeRouteScreen({ onBack }: { onBack: () => void }) {
  const mapRef = useRef<WebView<{}>>(null);
  const [origin, setOrigin] = useState<PlaceSuggestion | null>(null);
  const [destination, setDestination] = useState<PlaceSuggestion | null>(null);
  const [originText, setOriginText] = useState('');
  const [destinationText, setDestinationText] = useState('');
  const [activeField, setActiveField] = useState<PlaceField | null>(null);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [suggestionStatus, setSuggestionStatus] = useState('');
  const [searchTrigger, setSearchTrigger] = useState(0);
  const searchRequestId = useRef(0);
  const forceSearchRef = useRef(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isGettingLocation, setIsGettingLocation] = useState(false);
  const [isRouting, setIsRouting] = useState(false);
  const [mode, setMode] = useState<MapTravelMode>('foot');
  const [routes, setRoutes] = useState<RouteAlternative[]>([]);
  const [selectedRoute, setSelectedRoute] = useState(0);
  const [message, setMessage] = useState('');
  const [mapReady, setMapReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [mapTilesFailed, setMapTilesFailed] = useState(false);
  const [helpType, setHelpType] = useState<'police station' | 'hospital'>('police station');

  useEffect(() => {
    const query = activeField === 'origin' ? originText : activeField === 'destination' ? destinationText : '';
    setSuggestions([]);
    setSuggestionStatus('');
    const requestId = ++searchRequestId.current;
    if (query.trim().length < 2) {
      setIsSearching(false);
      setSuggestionStatus(query.trim().length === 1 ? 'Type one more character to search.' : '');
      return;
    }
    const near = activeField === 'destination' && origin
      ? { latitude: origin.latitude, longitude: origin.longitude }
      : undefined;
    setIsSearching(true);
    setSuggestionStatus('Searching places near Bengaluru…');
    const useBackupSearch = forceSearchRef.current;
    const delay = useBackupSearch ? 0 : 550;
    forceSearchRef.current = false;
    const timer = setTimeout(async () => {
      try {
        const result = await searchPlaces(query, near, undefined, { fallbackToNominatim: useBackupSearch });
        if (requestId !== searchRequestId.current) return;
        setSuggestions(result);
        setSuggestionStatus(result.length ? `${result.length} places found. Tap one to set this location.` : 'No matches. Try a nearby landmark or a longer name.');
      } catch (error) {
        if (requestId === searchRequestId.current) {
          setSuggestions([]);
          setSuggestionStatus(error instanceof Error ? error.message : 'Place search could not connect. Tap Search to try again.');
        }
      } finally {
        if (requestId === searchRequestId.current) setIsSearching(false);
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [activeField, originText, destinationText, origin?.latitude, origin?.longitude, searchTrigger]);

  const mapPayload = useMemo<MapPayload>(() => ({
    origin: origin ? [origin.latitude, origin.longitude] : null,
    destination: destination ? [destination.latitude, destination.longitude] : null,
    routes,
    selectedRoute,
  }), [origin, destination, routes, selectedRoute]);

  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.injectJavaScript(`window.saathSetRouteData(${JSON.stringify(mapPayload)}); true;`);
  }, [mapReady, mapPayload]);

  const useCurrentLocation = async (): Promise<PlaceSuggestion | null> => {
    setMessage('');
    setIsGettingLocation(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setMessage('Location permission was not granted. Search for a starting place instead.');
        return null;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const point: PlaceSuggestion = {
        id: 'device-current-location',
        label: 'Current location',
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
      setOrigin(point);
      setOriginText(point.label);
      setActiveField(null);
      setSuggestions([]);
      setRoutes([]);
      setMessage('Current location is set as the starting point.');
      return point;
    } catch {
      setMessage('Could not get your location. Check location services or search for a starting place.');
      return null;
    } finally {
      setIsGettingLocation(false);
    }
  };

  const selectPlace = (field: PlaceField, place: PlaceSuggestion) => {
    if (field === 'origin') {
      setOrigin(place);
      setOriginText(place.label);
    } else {
      setDestination(place);
      setDestinationText(place.label);
    }
    setActiveField(null);
    setSuggestions([]);
    setRoutes([]);
    setMessage('');
  };

  const updateText = (field: PlaceField, value: string) => {
    if (field === 'origin') {
      setOriginText(value);
      setOrigin(null);
    } else {
      setDestinationText(value);
      setDestination(null);
    }
    setRoutes([]);
    setMessage('');
    setSuggestionStatus('');
    setActiveField(field);
  };

  const searchField = (field: PlaceField) => {
    forceSearchRef.current = true;
    setActiveField(field);
    setSearchTrigger((value) => value + 1);
  };

  const findRoutes = async () => {
    let routeOrigin = origin;
    if (!origin && /^(current location|my location)$/i.test(originText.trim())) {
      routeOrigin = await useCurrentLocation();
      if (!routeOrigin) return;
    }
    if (!routeOrigin && originText.trim().length >= 2) {
      forceSearchRef.current = true;
      setActiveField('origin');
      setSearchTrigger((value) => value + 1);
      setMessage('Choose a matching starting place from the suggestions.');
      return;
    }
    if (!destination && destinationText.trim().length >= 2) {
      forceSearchRef.current = true;
      setActiveField('destination');
      setSearchTrigger((value) => value + 1);
      setMessage('Choose a matching destination from the suggestions.');
      return;
    }
    if (!routeOrigin || !destination) {
      setMessage('Choose a place suggestion for both the starting point and destination.');
      return;
    }
    setIsRouting(true);
    setMessage('');
    try {
      const result = await fetchRouteAlternatives(routeOrigin, destination, mode);
      setRoutes(result);
      setSelectedRoute(0);
      if (result.length === 1) setMessage('One route was returned. Try another travel mode to compare options.');
    } catch (error) {
      setRoutes([]);
      setMessage(error instanceof Error ? error.message : 'Could not calculate routes. Please try again.');
    } finally {
      setIsRouting(false);
    }
  };

  const openSelectedInGoogleMaps = async () => {
    if (!origin || !destination) return;
    const googleMode = mode === 'foot' ? 'walking' : mode === 'bike' ? 'bicycling' : 'driving';
    const mapsOrigin = origin.id === 'device-current-location'
      ? `${origin.latitude},${origin.longitude}`
      : originText;
    try {
      await Linking.openURL(buildDirectionsUrl(mapsOrigin, destinationText, googleMode));
    } catch {
      setMessage('Could not open Google Maps.');
    }
  };

  const openNearbyHelp = async () => {
    if (!origin) {
      setMessage('Choose a starting place to search nearby help.');
      return;
    }
    const mapsOrigin = origin.id === 'device-current-location'
      ? `${origin.latitude},${origin.longitude}`
      : originText;
    try {
      await Linking.openURL(buildNearbyHelpUrl(mapsOrigin, helpType));
    } catch {
      setMessage('Could not open Google Maps.');
    }
  };

  const onMapMessage = (event: WebViewMessageEvent) => {
    const value = event.nativeEvent.data;
    if (value === 'map-ready') setMapReady(true);
    if (value === 'tile-error') setMapTilesFailed(true);
    if (value === 'tile-ready') setMapTilesFailed(false);
    if (value.startsWith('route:')) setSelectedRoute(Number(value.split(':')[1]) || 0);
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
          <Text style={styles.backText}>‹  Back to dashboard</Text>
        </Pressable>

        <View style={styles.heading}>
          <View style={styles.headingMark}><Text style={styles.headingMarkText}>↗</Text></View>
          <View style={styles.flex}>
            <Text style={styles.eyebrow}>PLAN A JOURNEY</Text>
            <Text style={styles.title}>Safer route</Text>
            <Text style={styles.subtitle}>Compare open map routes before you go.</Text>
          </View>
        </View>

        <View style={styles.mapFrame}>
          <WebView<{}>
            ref={mapRef}
            source={{ html: MAP_HTML }}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            onMessage={onMapMessage}
            onError={() => setMapFailed(true)}
            style={styles.map}
          />
          {mapFailed && <View style={styles.mapError}><Text style={styles.mapErrorText}>The map could not load. Check your internet connection.</Text></View>}
          {mapTilesFailed && !mapFailed && <View pointerEvents="none" style={styles.mapTileNotice}><Text style={styles.mapTileNoticeText}>Map tiles are unavailable. Route lines and markers remain available.</Text></View>}
          {!routes.length && <View pointerEvents="none" style={styles.mapHint}><Text style={styles.mapHintText}>Map preview · OpenStreetMap + CARTO</Text></View>}
        </View>
        <View style={styles.mapLegend}>
          <Legend color={colors.success} label="Start" />
          <Legend color={colors.emergency} label="Destination" />
          {routes.length > 0 && <Legend color={ROUTE_COLORS[selectedRoute % ROUTE_COLORS.length]} label={`Route ${String.fromCharCode(65 + selectedRoute)}`} />}
          <Text style={styles.attribution}>© OpenStreetMap · © CARTO</Text>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Where to?</Text>
            <Text style={styles.cardMeta}>Open map search</Text>
          </View>
          <Text style={styles.searchDisclosure}>Suggestions send the text you type to Photon. Route requests send selected coordinates to the OpenStreetMap routing demo.</Text>
          <PlaceInput
            label="Starting point"
            value={originText}
            placeholder="Search a place or use current location"
            active={activeField === 'origin'}
            suggestions={activeField === 'origin' ? suggestions : []}
            searching={activeField === 'origin' && isSearching}
            suggestionStatus={activeField === 'origin' ? suggestionStatus : ''}
            onFocus={() => setActiveField('origin')}
            onChangeText={(value) => updateText('origin', value)}
            onSearch={() => searchField('origin')}
            onSelect={(place) => selectPlace('origin', place)}
          />
          <Pressable accessibilityRole="button" disabled={isGettingLocation} onPress={useCurrentLocation} style={styles.locationButton}>
            {isGettingLocation ? <ActivityIndicator color={colors.foreground} size="small" /> : <Text style={styles.locationButtonText}>◎  Use my current location</Text>}
          </Pressable>
          <PlaceInput
            label="Destination"
            value={destinationText}
            placeholder="Enter a drop-off location"
            active={activeField === 'destination'}
            suggestions={activeField === 'destination' ? suggestions : []}
            searching={activeField === 'destination' && isSearching}
            suggestionStatus={activeField === 'destination' ? suggestionStatus : ''}
            onFocus={() => setActiveField('destination')}
            onChangeText={(value) => updateText('destination', value)}
            onSearch={() => searchField('destination')}
            onSelect={(place) => selectPlace('destination', place)}
          />

          <Text style={styles.fieldLabel}>Travel mode</Text>
          <View style={styles.modeRow}>
            {MODES.map((item) => {
              const selected = mode === item.key;
              return (
                <Pressable key={item.key} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => { setMode(item.key); setRoutes([]); }} style={[styles.modeButton, selected && styles.modeSelected]}>
                  <Text style={[styles.modeText, selected && styles.modeTextSelected]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable accessibilityRole="button" disabled={isRouting} onPress={findRoutes} style={[styles.primaryButton, isRouting && styles.disabled]}>
            {isRouting ? <ActivityIndicator color={colors.foreground} /> : <Text style={styles.primaryButtonText}>Show route options</Text>}
          </Pressable>
          {message ? <Text accessibilityRole="alert" style={styles.message}>{message}</Text> : null}
        </View>

        {routes.length > 0 && (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Route options</Text>
              <Text style={styles.cardMeta}>{routes.length} option{routes.length === 1 ? '' : 's'}</Text>
            </View>
            <View style={styles.scoreNotice}>
              <Text style={styles.scoreNoticeTitle}>Route efficiency · time + distance</Text>
              <Text style={styles.scoreNoticeBody}>Scores compare these routes only. They are not safety ratings.</Text>
            </View>
            {routes.map((route, index) => (
              <RouteCard
                key={route.id}
                route={route}
                index={index}
                color={ROUTE_COLORS[index % ROUTE_COLORS.length]}
                selected={selectedRoute === index}
                onPress={() => setSelectedRoute(index)}
              />
            ))}
            <Pressable accessibilityRole="button" onPress={openSelectedInGoogleMaps} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Continue with selected route in Google Maps</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Nearby help</Text>
            <Text style={styles.cardMeta}>Open in Maps</Text>
          </View>
          <Text style={styles.body}>Search around your selected starting point.</Text>
          <View style={styles.modeRow}>
            {(['police station', 'hospital'] as const).map((item) => {
              const selected = helpType === item;
              return <Pressable key={item} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => setHelpType(item)} style={[styles.modeButton, selected && styles.modeSelected]}><Text style={[styles.modeText, selected && styles.modeTextSelected]}>{item === 'police station' ? 'Police' : 'Hospital'}</Text></Pressable>;
            })}
          </View>
          <Pressable accessibilityRole="button" onPress={openNearbyHelp} style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>Search nearby help</Text>
          </Pressable>
          <Text style={styles.disclaimer}>Maps results are not verified by SAATH. Confirm the location and availability before relying on it.</Text>
        </View>

        <View style={styles.notice}>
          <Text style={styles.noticeTitle}>Safety information is unavailable</Text>
          <Text style={styles.body}>No verified lighting, crowd, or crime reports are connected. Route colors and efficiency scores describe travel time and distance only; they do not indicate safety or guarantee a safe route.</Text>
        </View>
        <Text style={styles.privacyNote}>Place suggestions use Photon. If you tap Search and Photon is unavailable, SAATH sends one search to OpenStreetMap Nominatim. Route requests send selected coordinates to the OpenStreetMap routing demo. Public services may be unavailable and are for demonstration use.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function PlaceInput({
  label, value, placeholder, active, suggestions, searching, suggestionStatus, onFocus, onChangeText, onSearch, onSelect,
}: {
  label: string;
  value: string;
  placeholder: string;
  active: boolean;
  suggestions: PlaceSuggestion[];
  searching: boolean;
  suggestionStatus: string;
  onFocus: () => void;
  onChangeText: (value: string) => void;
  onSearch: () => void;
  onSelect: (place: PlaceSuggestion) => void;
}) {
  return (
    <View style={styles.placeField}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.inputRow}>
        <TextInput
          accessibilityLabel={label}
          value={value}
          onFocus={onFocus}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          autoCapitalize="words"
          returnKeyType="search"
          onSubmitEditing={onSearch}
          style={[styles.input, styles.inputFlex]}
        />
        <Pressable accessibilityRole="button" onPress={onSearch} style={styles.searchButton}>
          <Text style={styles.searchButtonText}>Search</Text>
        </Pressable>
      </View>
      {active && (searching || suggestions.length > 0 || suggestionStatus) && (
        <View style={styles.suggestionList}>
          {searching && <ActivityIndicator color={colors.primary} size="small" style={styles.suggestionSpinner} />}
          {!!suggestionStatus && !searching && <Text style={styles.suggestionStatus}>{suggestionStatus}</Text>}
          {suggestions.map((place) => (
            <Pressable key={place.id} onPress={() => onSelect(place)} style={styles.suggestionRow}>
              <View style={styles.suggestionGlyph}><Text style={styles.suggestionGlyphText}>⌖</Text></View>
              <Text numberOfLines={2} style={styles.suggestionText}>{place.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

function RouteCard({ route, index, color, selected, onPress }: {
  route: RouteAlternative;
  index: number;
  color: string;
  selected: boolean;
  onPress: () => void;
}) {
  const minutes = Math.max(1, Math.round(route.durationSeconds / 60));
  const distance = route.distanceMeters >= 1000
    ? `${(route.distanceMeters / 1000).toFixed(1)} km`
    : `${Math.round(route.distanceMeters)} m`;
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={onPress} style={[styles.routeCard, selected && styles.routeCardSelected]}>
      <View style={[styles.routeSwatch, { backgroundColor: color }]} />
      <View style={styles.routeTextWrap}>
        <Text style={styles.routeTitle}>Route {String.fromCharCode(65 + index)} {index === 0 ? '· Suggested' : ''}</Text>
        <Text style={styles.routeMeta}>{minutes} min  ·  {distance}</Text>
        <Text style={styles.routeScoreLabel}>Efficiency score</Text>
      </View>
      <View style={styles.scorePill}><Text style={styles.scoreValue}>{route.efficiencyScore}</Text><Text style={styles.scoreOutOf}>/100</Text></View>
    </Pressable>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: color }]} /><Text style={styles.legendText}>{label}</Text></View>;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 30, gap: spacing.x4 },
  flex: { flex: 1 },
  backButton: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center', paddingRight: 12 },
  backText: { color: colors.foreground, fontSize: 13, fontWeight: '600' },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 2 },
  headingMark: { width: 42, height: 42, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  headingMarkText: { color: colors.emergency, fontSize: 23, fontWeight: '700' },
  eyebrow: { color: colors.emergency, fontSize: 9, letterSpacing: 1.4, fontWeight: '700' },
  title: { color: colors.foreground, fontSize: 25, fontWeight: '700', marginTop: 1 },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 2 },
  mapFrame: { height: 285, borderRadius: radius.card, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised },
  map: { flex: 1, backgroundColor: colors.mapBackground },
  mapError: { ...StyleSheet.absoluteFill, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', padding: 24 },
  mapErrorText: { color: colors.foreground, fontSize: 13, textAlign: 'center' },
  mapHint: { position: 'absolute', top: 10, left: 10, backgroundColor: colors.background, borderRadius: 9, paddingHorizontal: 9, paddingVertical: 6 },
  mapHintText: { color: colors.foreground, fontSize: 10, fontWeight: '600' },
  mapTileNotice: { position: 'absolute', left: 8, right: 8, bottom: 8, backgroundColor: colors.surface, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  mapTileNoticeText: { color: colors.warning, fontSize: 11, textAlign: 'center' },
  mapLegend: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: -7, paddingHorizontal: 2, flexWrap: 'wrap' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { color: colors.muted, fontSize: 10 },
  attribution: { color: colors.muted, fontSize: 10, marginLeft: 'auto' },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, padding: spacing.x4, gap: spacing.x3 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { color: colors.foreground, fontSize: 16, fontWeight: '700' },
  cardMeta: { color: colors.muted, fontSize: 10 },
  searchDisclosure: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: -5 },
  placeField: { gap: 6 },
  fieldLabel: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  input: { minHeight: 48, borderRadius: radius.input, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised, color: colors.foreground, paddingHorizontal: 12, fontSize: 14 },
  inputFlex: { flex: 1 },
  searchButton: { minHeight: 48, borderRadius: radius.input, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceSecondary, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  searchButtonText: { color: colors.foreground, fontSize: 11, fontWeight: '700' },
  suggestionList: { borderRadius: 11, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised, overflow: 'hidden', marginTop: 1 },
  suggestionStatus: { color: colors.muted, fontSize: 10, lineHeight: 15, padding: 10 },
  suggestionSpinner: { marginVertical: 10 },
  suggestionRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 11, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  suggestionGlyph: { width: 25, height: 25, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tint },
  suggestionGlyphText: { color: colors.emergency, fontSize: 15, fontWeight: '700' },
  suggestionText: { color: colors.foreground, fontSize: 12, flex: 1 },
  locationButton: { alignSelf: 'flex-start', paddingVertical: 3, paddingRight: 8, minHeight: 48, justifyContent: 'center' },
  locationButtonText: { color: colors.primaryText, fontSize: 12, fontWeight: '600' },
  modeRow: { flexDirection: 'row', gap: 7 },
  modeButton: { flex: 1, minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  modeSelected: { borderColor: colors.primary, backgroundColor: colors.primarySurface },
  modeText: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  modeTextSelected: { color: colors.foreground },
  primaryButton: { minHeight: 48, borderRadius: radius.button, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  primaryButtonText: { color: colors.foreground, fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  message: { color: colors.emergencyText, fontSize: 12, lineHeight: 17 },
  scoreNotice: { borderRadius: 11, backgroundColor: colors.surfaceRaised, padding: 11, gap: 3 },
  scoreNoticeTitle: { color: colors.foreground, fontSize: 11, fontWeight: '700' },
  scoreNoticeBody: { color: colors.muted, fontSize: 10, lineHeight: 15 },
  routeCard: { minHeight: 71, borderRadius: 13, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised, padding: 11, flexDirection: 'row', alignItems: 'center', gap: 10 },
  routeCardSelected: { borderColor: colors.primary },
  routeSwatch: { width: 5, height: 40, borderRadius: 4 },
  routeTextWrap: { flex: 1, gap: 2 },
  routeTitle: { color: colors.foreground, fontSize: 12, fontWeight: '700' },
  routeMeta: { color: colors.muted, fontSize: 10 },
  routeScoreLabel: { color: colors.muted, fontSize: 10, marginTop: 2 },
  scorePill: { minWidth: 47, borderRadius: 10, backgroundColor: colors.tint, paddingVertical: 6, alignItems: 'center' },
  scoreValue: { color: colors.foreground, fontSize: 16, fontWeight: '700' },
  scoreOutOf: { color: colors.muted, fontSize: 9 },
  secondaryButton: { minHeight: 48, borderRadius: 15, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  secondaryButtonText: { color: colors.foreground, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  body: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  disclaimer: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  notice: { borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: 16, gap: 6 },
  noticeTitle: { color: colors.warning, fontSize: 12, fontWeight: '700' },
  privacyNote: { color: colors.muted, fontSize: 9, lineHeight: 14, paddingHorizontal: 3 },
});
