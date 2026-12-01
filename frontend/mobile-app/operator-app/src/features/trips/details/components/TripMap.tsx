/**
 * The trip on a MapLibre map (OpenFreeMap tiles, as on the web).
 *
 * Owner, 1 Dec (operator app maps: straight lines across the country, a pin in Yemen, a duty
 * map with one grey pin and no idea what the truck is doing):
 * - Lines follow the roads: the route through the stops comes from the routing service (the
 *   same as the Fleet map). Until it answers nothing is drawn; if routing is down, a faint dotted
 *   guess. A duty has no route — only the road it actually drove.
 * - Pins that are plainly wrong (shared-types placeMapStops: a region centre on a duty, a guess
 *   hundreds of km from every real pin) are left off, and the map says how many.
 * - Pins carry the Stops tab's numbers, coloured by kind (amber loading, green offloading) and
 *   filled once done; the next stop is blue with its name; a guessed pin has a dashed edge.
 *   Tapping a pin opens that stop in the Stops tab.
 * - The truck points where it's heading; a truck whose GPS is old is grey with how old.
 *
 * MapLibre is native code. A build made before it was added doesn't have it, so the map falls
 * back to a plain card with an "Open in Maps" button instead of crashing.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking, ActivityIndicator } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { MapPin, MapPinOff, Navigation2, Truck } from 'lucide-react-native';
import { placeMapStops } from '@mercon/shared-types';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { operatorService, type TripOverview, type TripPhase } from '../../../../lib/operator';
import { ago, mapsLink, stopName, type Stop } from '../tripDetailsModel';
import { ML } from '../../../../lib/maplibre';

export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

const DONE = '#1F9D55';
const NEXT = '#2F5FD0';
const LOAD = '#D97706';
const OFFLOAD = '#16A34A';
const PLAN = '#7651D6';
const DRIVEN = '#3F3F46';
/** The routing service takes this many points at most. */
const MAX_ROUTE_POINTS = 25;

interface Props {
  stops: Stop[];
  overview: TripOverview | null;
  phase: TripPhase;
  /** A 10 / 12 h duty: no route to draw, and pins far from its city are left off. */
  duty?: boolean;
  /** Tapping a pin: open that stop (Stops tab). */
  onStopPress?: (stopId: string) => void;
  /** Fixed height; leave out to fill the parent. */
  height?: number;
  interactive?: boolean;
  /** Extra space kept clear at the top/bottom (overlaid buttons, the sheet). */
  padding?: { top: number; bottom: number };
}

type LngLat = [number, number];

export function TripMap({ stops, overview, phase, duty = false, onStopPress, height, interactive = false, padding = { top: 60, bottom: 40 } }: Props) {
  // Numbers as the Stops tab shows them: position in the trip's stop list.
  const numbered = useMemo(() => stops.map((s, i) => ({ s, n: i + 1 })), [stops]);
  const { placed, offMap } = useMemo(
    () => placeMapStops(numbered, ({ s }) => ({ lat: s.location_lat, lng: s.location_lng, precision: s.location_coordinate_precision ?? null }), { duty }),
    [numbered, duty],
  );
  // A round trip goes out and back over the same places, so stop 4 sat on top of
  // stop 1 and stop 3 on stop 2: on leg 1 the map showed "3" and "4" and the line
  // back home (TestFlight feedback). Until it is done, show only the leg under way.
  const leg = useMemo(() => {
    if (phase === 'done' || phase === 'cancelled' || !placed.some(({ s }) => (s.leg_index ?? 0) === 1)) return null;
    return placed.find(({ s }) => !s.actual_arrival)?.s.leg_index ?? 1;
  }, [placed, phase]);
  const shown = useMemo(() => (leg == null ? placed : placed.filter(({ s }) => (s.leg_index ?? 0) === leg)), [placed, leg]);
  const truck = overview?.unit?.position ?? null;
  const path = useMemo(() => overview?.path ?? [], [overview?.path]);
  const nextId = phase === 'active' ? stops.find((s) => !s.actual_arrival)?.id ?? null : null;

  // The road through the stops (not on a duty: it has no route, only where it drove).
  const routePts = useMemo(() => shown.map(({ s }) => ({ lat: s.location_lat, lng: s.location_lng })), [shown]);
  const routeKey = routePts.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join(';');
  const roadQ = useQuery({
    queryKey: ['trip-map-road', routeKey],
    queryFn: () => operatorService.liveRoute(routePts),
    enabled: !duty && routePts.length >= 2 && routePts.length <= MAX_ROUTE_POINTS,
    staleTime: 30 * 60_000,
    retry: 1,
  });
  const road = roadQ.data?.geometry && roadQ.data.geometry.length > 1 ? roadQ.data.geometry : null;
  // Routing down (or too many stops): a faint dotted guess, never a bold straight line.
  const guess = !duty && !road && routePts.length >= 2 && (roadQ.isFetched || routePts.length > MAX_ROUTE_POINTS);

  // Tiles come from the internet: on a first open the map stays blank for a
  // moment, which looked broken. Show a quiet loader until it has drawn (or
  // give up after a few seconds so a slow network never leaves it stuck).
  const [mapReady, setMapReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMapReady(true), 8000);
    return () => clearTimeout(t);
  }, []);

  const showTruck = !!truck && phase !== 'done' && phase !== 'cancelled';
  const bounds = useMemo(() => {
    const pts: LngLat[] = [
      ...shown.map(({ s }) => [s.location_lng, s.location_lat] as LngLat),
      ...(showTruck ? [[truck!.lng, truck!.lat] as LngLat] : []),
    ];
    if (pts.length === 0) return null;
    let [w, s, e, n] = [pts[0][0], pts[0][1], pts[0][0], pts[0][1]];
    for (const [x, y] of pts) {
      w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
    }
    // A single point still needs a box to frame.
    if (e - w < 0.02) { w -= 0.03; e += 0.03; }
    if (n - s < 0.02) { s -= 0.03; n += 0.03; }
    return [w, s, e, n] as [number, number, number, number];
  }, [shown, truck, showTruck]);

  const lineOf = (coords: LngLat[]): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });

  if (!ML || !bounds) {
    const target = truck ?? (shown[0] ? { lat: shown[0].s.location_lat, lng: shown[0].s.location_lng } : null);
    return (
      <View style={[styles.fallback, height ? { height } : { flex: 1 }]}>
        <View style={styles.fallbackIcon}>
          <MapPin size={22} color={Colors.charcoal} />
        </View>
        <Text style={styles.fallbackTitle}>
          {!bounds ? (offMap.length ? `${offMap.length} ${offMap.length === 1 ? 'stop needs' : 'stops need'} a pin` : 'No locations on this trip yet') : 'Map needs the latest app update'}
        </Text>
        {target ? (
          <TouchableOpacity style={styles.fallbackBtn} onPress={() => Linking.openURL(mapsLink(target.lat, target.lng)).catch(() => {})}>
            <Text style={styles.fallbackBtnText}>{truck ? 'Open truck in Maps' : 'Open in Maps'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  const { Map, Camera, GeoJSONSource, Layer, ViewAnnotation } = ML;
  const camPadding = { top: padding.top + 26, bottom: padding.bottom + 10, left: 44, right: 44 };
  const roadColor = phase === 'planned' ? PLAN : phase === 'done' ? DONE : '#94A3B8';
  const drivenColor = phase === 'done' ? DONE : DRIVEN;

  return (
    <View style={height ? { height } : { flex: 1 }}>
      <Map
        style={StyleSheet.absoluteFill}
        mapStyle={MAP_STYLE_URL}
        logo={false}
        compass={false}
        scaleBar={false}
        attributionPosition={{ bottom: padding.bottom + 4, right: 8 }}
        dragPan={interactive}
        touchZoom={interactive}
        doubleTapZoom={interactive}
        touchRotate={false}
        touchPitch={false}
        onDidFinishRenderingMapFully={() => setMapReady(true)}
        onDidFailLoadingMap={() => setMapReady(true)}
      >
        {interactive ? (
          // Frame the trip once and let the operator pan and zoom freely.
          <Camera initialViewState={{ bounds, padding: camPadding }} />
        ) : (
          <Camera bounds={bounds} padding={camPadding} duration={0} />
        )}

        {road ? (
          // The road through the stops. Under way it is a faint guide; the driven road is on top.
          <GeoJSONSource id="road" data={lineOf(road)}>
            <Layer id="road-casing" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': '#FFFFFF', 'line-width': 7, 'line-opacity': 0.9 }} />
            <Layer
              id="road-line"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': roadColor,
                'line-width': 4,
                'line-opacity': phase === 'active' ? 0.6 : 0.9,
                // Planned: dashed (not driven yet). Done without GPS: the road it took, solid.
                ...(phase === 'planned' ? { 'line-dasharray': [2, 1.6] } : {}),
              }}
            />
          </GeoJSONSource>
        ) : null}

        {guess ? (
          // A line needs two points; one stop drew an invalid line ("Invalid geometry in line layer").
          <GeoJSONSource id="guess" data={lineOf(routePts.map((p) => [p.lng, p.lat] as LngLat))}>
            <Layer id="guess-line" type="line" layout={{ 'line-cap': 'round' }} paint={{ 'line-color': '#71717A', 'line-width': 2, 'line-opacity': 0.4, 'line-dasharray': [0.5, 2] }} />
          </GeoJSONSource>
        ) : null}

        {path.length > 1 ? (
          <GeoJSONSource id="driven" data={lineOf(showTruck ? [...path, [truck!.lng, truck!.lat]] : path)}>
            <Layer id="driven-casing" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': '#FFFFFF', 'line-width': 8 }} />
            <Layer id="driven-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': drivenColor, 'line-width': 5 }} />
          </GeoJSONSource>
        ) : null}

        {shown.map(({ s, n }) => {
          const done = phase === 'done' || !!s.actual_arrival;
          const isNext = s.id === nextId;
          const load = s.stop_type === 'Pickup';
          const kind = load ? LOAD : OFFLOAD;
          const exact = s.location_coordinate_precision === 'EXACT';
          return (
            <ViewAnnotation key={s.id} id={`stop-${s.id}`} lngLat={[s.location_lng, s.location_lat]} anchor="bottom">
              <TouchableOpacity
                activeOpacity={0.8}
                disabled={!onStopPress}
                onPress={() => onStopPress?.(s.id)}
                hitSlop={10}
                style={styles.pinWrap}
                accessibilityLabel={`Stop ${n}, ${stopName(s, n - 1)}`}
              >
                {isNext ? (
                  <View style={styles.label}><Text style={styles.labelText} numberOfLines={1}>{stopName(s, n - 1)}</Text></View>
                ) : null}
                <View
                  style={[
                    styles.stop,
                    phase === 'planned' && !done ? { borderColor: PLAN } : { borderColor: done || isNext ? Colors.white : kind },
                    done ? { backgroundColor: kind } : isNext ? { backgroundColor: NEXT } : null,
                    !exact && styles.stopGuess,
                  ]}
                >
                  <Text style={[styles.stopText, (done || isNext) && { color: Colors.white }, !done && !isNext && { color: phase === 'planned' ? '#5B34B0' : kind }]}>{n}</Text>
                </View>
                <View style={[styles.stem, { backgroundColor: done ? kind : isNext ? NEXT : '#A1A1AA' }]} />
              </TouchableOpacity>
            </ViewAnnotation>
          );
        })}

        {showTruck ? (
          <ViewAnnotation id="truck" lngLat={[truck!.lng, truck!.lat]} anchor="center">
            <View style={styles.truckWrap}>
              <View style={[styles.truckHalo, !truck!.fresh && { backgroundColor: 'rgba(113,113,122,0.18)' }]}>
                <View style={[styles.truck, !truck!.fresh && { backgroundColor: Colors.gray500 }]}>
                  {truck!.fresh && truck!.heading_deg != null && (truck!.speed_kph ?? 0) > 3 ? (
                    <View style={{ transform: [{ rotate: `${truck!.heading_deg}deg` }] }}>
                      <Navigation2 size={15} color={Colors.white} fill={Colors.white} strokeWidth={2} />
                    </View>
                  ) : (
                    <Truck size={15} color={Colors.white} strokeWidth={2.2} />
                  )}
                </View>
              </View>
              {!truck!.fresh ? <View style={styles.truckAge}><Text style={styles.truckAgeText}>GPS {ago(truck!.recorded_at)}</Text></View> : null}
            </View>
          </ViewAnnotation>
        ) : null}
      </Map>

      {offMap.length ? (
        // Stops whose pin is missing or plainly wrong aren't drawn — say so, quietly.
        <View style={[styles.offMap, { top: padding.top + 30 }]} pointerEvents="none">
          <MapPinOff size={13} color={Colors.gray700} />
          <Text style={styles.offMapText}>
            {offMap.length === 1 ? `Stop ${offMap[0].n} isn't on the map — no exact pin` : `${offMap.length} stops aren't on the map — no exact pin`}
          </Text>
        </View>
      ) : null}

      {!mapReady ? (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator color={Colors.gray500} />
          <Text style={styles.loadingText}>Loading map…</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#EFEBE3', alignItems: 'center', justifyContent: 'center', gap: 8 },
  loadingText: { fontSize: 13, fontWeight: '600', color: Colors.gray500 },
  fallback: { backgroundColor: '#EFEBE3', alignItems: 'center', justifyContent: 'center', gap: 10, paddingTop: 30 },
  fallbackIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.white, alignItems: 'center', justifyContent: 'center' },
  fallbackTitle: { fontSize: 13, fontWeight: '600', color: Colors.gray700 },
  fallbackBtn: { backgroundColor: Colors.white, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9 },
  fallbackBtnText: { fontSize: 13, fontWeight: '700', color: Colors.charcoal },
  pinWrap: { alignItems: 'center' },
  label: { marginBottom: 3, maxWidth: 160, backgroundColor: 'rgba(255,255,255,0.97)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.12)' },
  labelText: { fontSize: 11, fontWeight: '700', color: NEXT },
  stop: {
    minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.white, borderWidth: 2.5,
  },
  stopGuess: { borderStyle: 'dashed' },
  stopText: { fontSize: 11, fontWeight: '800', color: Colors.gray700 },
  stem: { width: 2, height: 6, borderRadius: 1, marginTop: -1 },
  truckWrap: { alignItems: 'center' },
  truckHalo: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(47,95,208,0.18)', alignItems: 'center', justifyContent: 'center' },
  truck: {
    width: 30, height: 30, borderRadius: 15, backgroundColor: NEXT, borderWidth: 2.5, borderColor: Colors.white,
    alignItems: 'center', justifyContent: 'center',
  },
  truckAge: { marginTop: -4, backgroundColor: 'rgba(255,255,255,0.97)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  truckAgeText: { fontSize: 10, fontWeight: '700', color: Colors.gray700 },
  offMap: {
    position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5,
  },
  offMapText: { fontSize: 11.5, fontWeight: '600', color: Colors.gray700 },
});
