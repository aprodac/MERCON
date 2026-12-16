/**
 * Everything the trip details screen shows: the trip, the live overview
 * (phase, GPS, pre-trip checks, path driven) and the driver's photo updates.
 * Refreshes on its own while the screen is open and the trip is running, and
 * stops when the app goes to the background.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { autoTrackingUrl, operatorService, type DriverUpdate, type OperatorTripDetail, type TrackingLinkInfo, type TripOverview } from '../../../lib/operator';
import { legDestinationStop, phaseOf, remainingTo, stopName, type Remaining } from './tripDetailsModel';
import { savedTransitMinutes } from '../../transit/transitModel';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVE_REFRESH_MS = 20_000;
const IDLE_REFRESH_MS = 60_000;

export function useTripDetails(id: string | undefined) {
  const [trip, setTrip] = useState<OperatorTripDetail | null>(null);
  const [overview, setOverview] = useState<TripOverview | null>(null);
  const [updates, setUpdates] = useState<DriverUpdate[]>([]);
  const [whatsappApi, setWhatsappApi] = useState(false);
  const [tz, setTz] = useState('Asia/Riyadh');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The trip was deleted (not a network hiccup): no Retry.
  const [deleted, setDeleted] = useState(false);
  const inFlight = useRef(false);
  const queryClient = useQueryClient();

  const load = useCallback(async (mode: 'initial' | 'pull' | 'silent') => {
    if (!id || inFlight.current) return;
    inFlight.current = true;
    if (mode === 'pull') setRefreshing(true);
    try {
      // The overview and photos are extras: the page still works without them.
      // Those endpoints take the trip's UUID; when the route already has it,
      // ask for all three at once instead of waiting for the trip first.
      const extras = (tripId: string) => Promise.allSettled([
        operatorService.tripOverview(tripId),
        operatorService.tripDriverUpdates(tripId),
      ]);
      const early = UUID_RE.test(id) ? extras(id) : null;
      const t = await operatorService.tripById(id);
      setTrip(t);
      setError(null);
      const [ov, up] = await (early ?? extras(t.id));
      if (ov.status === 'fulfilled') setOverview(ov.value);
      if (up.status === 'fulfilled') {
        setUpdates(up.value.updates ?? []);
        setWhatsappApi(!!up.value.whatsapp_api_available);
      }
    } catch (e) {
      if (mode !== 'silent') setError(getApiErrorMessage(e));
      if ((e as { response?: { data?: { error?: { code?: string } } } })?.response?.data?.error?.code === 'TRIP_DELETED') setDeleted(true);
    } finally {
      inFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    operatorService.deploymentTimezone().then(setTz).catch(() => {});
  }, []);

  useEffect(() => {
    // Fetching on mount; load() only sets state after its request returns.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load('initial');
  }, [load]);

  const phase = trip ? overview?.phase ?? phaseOf(trip.status) : null;

  // Distance and drive time from the truck to the destination, for the status
  // message and the map chip. Re-asked only when the truck has moved ~1 km.
  const [remaining, setRemaining] = useState<Remaining | null>(null);
  const pos = overview?.unit?.position;
  // The end of the current leg: a round trip on its way out is heading to the turn-around point.
  const target = trip ? legDestinationStop(trip) : null;
  const dest = target?.stop ?? null;
  const posKey = pos && phase === 'active' ? `${pos.lat.toFixed(2)},${pos.lng.toFixed(2)}` : null;
  const destKey = dest && Number.isFinite(dest.location_lat) && (dest.location_lat || dest.location_lng) ? `${dest.location_lat},${dest.location_lng}` : null;
  const destName = dest ? (dest.location?.city || stopName(dest, target!.index)).toUpperCase() : '';

  useEffect(() => {
    if (!posKey || !destKey) return;
    let live = true;
    const [flat, flng] = posKey.split(',').map(Number);
    const [tlat, tlng] = destKey.split(',').map(Number);
    remainingTo({ lat: flat, lng: flng }, { lat: tlat, lng: tlng }, destName).then((r) => {
      if (live) setRemaining(r);
    });
    return () => { live = false; };
  }, [posKey, destKey, destName]);

  // The customer tracking link — asked for once per trip, and again on pull to
  // refresh (for "opened 3 times"). Without it (offline, older server) messages
  // simply go without a link.
  const [tracking, setTracking] = useState<TrackingLinkInfo | null>(null);
  const tripId = trip?.id;
  const trackable = !!trip && trip.status !== 'Draft' && trip.status !== 'Cancelled';
  const [trackingTick, setTrackingTick] = useState(0);
  useEffect(() => {
    if (!tripId || !trackable) return;
    let live = true;
    operatorService.trackingLink(tripId).then((l) => { if (live) setTracking(l); }).catch(() => {});
    return () => { live = false; };
  }, [tripId, trackable, trackingTick]);

  /** A new link; the old one stops working for everyone who has it. */
  const renewTracking = useCallback(async () => {
    if (!tripId) return null;
    const l = await operatorService.trackingLink(tripId, true);
    setTracking(l);
    return l;
  }, [tripId]);

  // Poll while this screen is focused and the app is in the foreground.
  useFocusEffect(
    useCallback(() => {
      const every = phase === 'active' ? ACTIVE_REFRESH_MS : IDLE_REFRESH_MS;
      // Coming back from Edit trip shows the change straight away (a no-op while the first load is running).
      load('silent');
      let timer: ReturnType<typeof setInterval> | null = setInterval(() => load('silent'), every);
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'active') {
          load('silent');
          if (!timer) timer = setInterval(() => load('silent'), every);
        } else if (timer) {
          clearInterval(timer);
          timer = null;
        }
      });
      return () => {
        if (timer) clearInterval(timer);
        sub.remove();
      };
    }, [load, phase]),
  );

  // The customer's saved TT for each leg's route (Transit times): the TT of a leg whose stops have
  // no planned times (TestFlight 16 Dec, TRP-0521: "TT was 3 hours .. it took 3.1 hour .. still not
  // showing delay").
  const customerId = trip?.customer?.id ?? null;
  const savedQ = useQuery({
    queryKey: ['transit', customerId, 'saved'],
    queryFn: () => operatorService.savedTransits(customerId!),
    enabled: !!customerId,
    staleTime: 10 * 60_000,
  });
  const tripWithTT = useMemo(() => {
    const saved = savedQ.data;
    if (!trip || !saved?.length) return trip;
    const size = trip.vehicle_type ?? trip.rateCard?.vehicle_type ?? null;
    const stops = [...(trip.stops ?? [])].filter((x) => !(x as { deletedAt?: string | null }).deletedAt).sort((a, b) => (a.stop_sequence ?? 0) - (b.stop_sequence ?? 0));
    const given: Partial<Record<0 | 1, number | null>> = {};
    for (const leg of [0, 1] as const) {
      const on = stops.filter((x) => (x.leg_index ?? 0) === leg);
      if (on.length < 2) continue;
      const from = stopName(on[0], 0);
      const to = stopName(on[on.length - 1], on.length - 1);
      given[leg] = savedTransitMinutes(saved, leg === 0 ? 'out' : 'return', from, to, size);
    }
    return given[0] == null && given[1] == null ? trip : { ...trip, given_tt_min: given };
  }, [trip, savedQ.data]);

  return {
    trip: tripWithTT,
    overview,
    updates,
    whatsappApi,
    tz,
    phase,
    remaining: posKey && destKey ? remaining : null,
    tracking: trackable ? tracking : null,
    /** The link status messages end with — only when the customer wants it added. */
    trackingUrl: trackable ? autoTrackingUrl(tracking) : null,
    /** Ask for the tracking link again (e.g. it failed when the screen opened). */
    refreshTracking: () => setTrackingTick((n) => n + 1),
    renewTracking,
    loading,
    refreshing,
    error,
    deleted,
    refresh: () => { setTrackingTick((n) => n + 1); return load('pull'); },
    // A check / save on the trip also refreshes Home's and Notifications' "to do" counts
    // (TestFlight 7 Nov: "saved time for 2, still showing 6").
    reload: () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard', 'actions'] });
      return load('silent');
    },
  };
}
