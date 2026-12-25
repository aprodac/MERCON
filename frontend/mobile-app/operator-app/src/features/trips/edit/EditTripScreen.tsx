/**
 * Route: /trip-edit?id= — change a trip after it was created: its times, its
 * places and its price. Same rules and endpoints as the web's Edit Trip page:
 *
 *   times + route  PUT   /trips/:id/stops       Draft and Scheduled fully; a running trip only the stops not reached yet
 *   price          PATCH /trips/:id/financials  until the trip is invoiced
 *   Monthly/Extra  PATCH /trips/:id/billing     with the quotation and price that go with it
 *   wrong place    PATCH /trips/:id/stops/:stopId/place  a stop already reached, or a delivered trip
 *
 * Driver, truck, extra charges and the status are changed from the trip page
 * itself, so they are not repeated here. Only what was changed is sent.
 */
import { useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, KeyboardAvoidingView, Platform, StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarCheck, CalendarClock, Clock, GripVertical, Lock, MapPin, Plus, ReceiptText, Route, Truck, Wallet, X } from 'lucide-react-native';
import { DragReorder } from '@/components/DragReorder';
import { TRUCK_CLASSES, dateInZone, extraStopNote, findExtraStopRule, isStopReached, dutyHours, isTripRouteEditable, stopsEditMode, transitLegs, tripDutyCategory, zonedWallTimeToUtcIso } from '@mercon/shared-types';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import {
  operatorService, invalidateOperatorTrips,
  type OperatorLocation, type OperatorQuotation, type OperatorTrip, type OperatorTripDetail, type UpdateTripRouteInput,
} from '../../../lib/operator';
import { Field, FormHeader, SaveBar, Section, formStyles } from '@/features/users/components/FormKit';
import { PickerSheet, ValueTile, fmtDay, niceName, tap } from '../create/components/ui';
import { WhenSheet, type WhenValue } from '../create/components/WhenSheet';
import { TransitSheet, transitText } from '../create/components/TransitSheet';
import { askOneWayForAll, askPriceForAll, deltaText, makeTripsOneWay, moveTrips, tripsMadeWith, tripsMadeWithForPrice } from './movePlan';
import { ExtraStopSheet, type ExtraStopSheetValue } from './ExtraStopSheet';
import { MovePlanSheet } from './MovePlanSheet';
import { priceOfQuotation, quotationForRoute, routeKeyOf, type BillType } from './routePrice';
import { isMonthly, sortedStops, stopName, transitTripOf } from '../details/tripDetailsModel';
import { askRemoveStop, stopRemovable } from '../details/removeStop';
import { TripTimesSheet } from '../details/components/TripTimesSheet';
import { SetDayPicker } from '../sets/SetDayPicker';

interface StopDraft {
  key: string;
  stop_type: string;
  leg_index: number;
  /** What is sent back for an untouched stop (keeps the round-trip marker in the stored name). */
  rawName: string;
  /** What the operator sees. */
  name: string;
  locationId: string | null;
  lat: number | null;
  lng: number | null;
  planned_arrival: string | null;
  changed: boolean;
  /** Only its place is corrected: the stop keeps its real times and photos. */
  placeFix?: boolean;
  /** The driver has already been here — locked. */
  reached: boolean;
  /** The arrival time was set by hand on this page (so it doesn't move with the pickup). */
  timeSet?: boolean;
}

type Errors = Partial<Record<'schedule' | 'route' | 'billing' | 'payout', string>>;

const money = (v: string) => v.replace(/[^0-9.]/g, '');
const numText = (v: unknown) => (v == null || Number.isNaN(Number(v)) ? '' : String(Number(v)));

/** An instant as the wall-clock date and time of the deployment's timezone. */
function wallOf(iso: string | null | undefined, tz: string): WhenValue {
  if (!iso) return { date: '', time: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: '', time: '' };
  let time = '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
    time = `${parts.find((p) => p.type === 'hour')?.value ?? '00'}:${parts.find((p) => p.type === 'minute')?.value ?? '00'}`;
  } catch {
    time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return { date: dateInZone(d.getTime(), tz), time };
}

const whenText = (w: WhenValue) => (w.date && w.time ? `${fmtDay(w.date)} · ${w.time}` : '');

export default function EditTripScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [trip, setTrip] = useState<OperatorTripDetail | null>(null);
  const [tz, setTz] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let live = true;
    Promise.all([operatorService.tripById(id), operatorService.deploymentTimezone()])
      .then(([t, zone]) => { if (live) { setTrip(t); setTz(zone); } })
      .catch((e) => { if (live) setLoadError(getApiErrorMessage(e)); });
    return () => { live = false; };
  }, [id]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: Colors.gray100 }} edges={['top']}>
      <StatusBar barStyle="dark-content" backgroundColor={Colors.white} />
      <FormHeader
        title="Edit trip"
        subtitle={trip ? [trip.ref_id, niceName(trip.customer?.name)].filter(Boolean).join(' · ') : undefined}
        onBack={() => router.back()}
      />
      {loadError ? <Text style={formStyles.errorText}>{loadError}</Text>
        : !trip || !tz ? <ActivityIndicator color={Colors.primary} style={{ marginTop: 48 }} />
        : <TripForm key={trip.id} trip={trip} tz={tz} onDone={() => router.back()} onTrip={setTrip} />}
    </SafeAreaView>
  );
}

const isoMs = (w: WhenValue, tz: string) => (w.date && w.time ? Date.parse(zonedWallTimeToUtcIso(w.date, w.time, tz)) : null);
const shiftIso = (iso: string | null, deltaMs: number) => (iso && deltaMs ? new Date(Date.parse(iso) + deltaMs).toISOString() : iso);

const draftsOf = (trip: OperatorTripDetail): StopDraft[] => sortedStops(trip).map((st, i) => ({
  key: st.id,
  stop_type: st.stop_type,
  leg_index: st.leg_index ?? 0,
  rawName: st.location_name ?? st.location?.name ?? '',
  name: stopName(st, i),
  locationId: ((st as unknown as { locationId?: string | null }).locationId) ?? null,
  lat: Number.isFinite(st.location_lat) ? st.location_lat : null,
  lng: Number.isFinite(st.location_lng) ? st.location_lng : null,
  planned_arrival: st.planned_arrival,
  changed: false,
  reached: isStopReached(st),
}));

function TripForm({ trip, tz, onDone, onTrip }: { trip: OperatorTripDetail; tz: string; onDone: () => void; onTrip: (t: OperatorTripDetail) => void }) {
  const queryClient = useQueryClient();
  const status = trip.status as string;
  // Late but never started counts as not started: times and stops stay open.
  const routeOpen = isTripRouteEditable(trip as never);
  // A running trip still takes stops the driver has not reached yet; finished trips take none.
  const stopsOpen = stopsEditMode(status) !== 'locked';
  // The planned times stay open on a running trip too (TestFlight 23 Oct: a Saturday trip the
  // driver started on Friday couldn't be moved to Friday). The driver's real times aren't touched.
  const timesOpen = routeOpen || stopsOpen;
  // Delivered / invoiced: only the TT can still be corrected, leg by leg, so on time / late and the
  // reports are judged by the right TT (TestFlight 20 Dec, TRP-0608: "Delivered trip should be able to edit TT").
  const ttFix = !timesOpen && status !== 'Cancelled';
  const ttLegs = useMemo(() => (ttFix ? transitLegs(transitTripOf(trip)) : []), [ttFix, trip]);
  const [ttLeg, setTtLeg] = useState<0 | 1 | null>(null);
  const [ttSaving, setTtSaving] = useState(false);
  // Until it is invoiced, a wrong place, the billing and the price can be put right, also on a delivered
  // trip (TestFlight 25 Dec, TRP-0698).
  const fixOpen = !['Invoiced', 'Cancelled'].includes(status);
  const initialType: BillType = isMonthly(trip) ? 'MONTHLY' : 'EXTRA';
  const [billType, setBillType] = useState<BillType>(initialType);
  const typeChanged = fixOpen && billType !== initialType;
  const monthly = billType === 'MONTHLY';
  const hasCoDriver = Number(trip.co_driver_payout) > 0;
  const billingOpen = fixOpen;
  const payoutOpen = !['Invoiced', 'Cancelled'].includes(status) && !trip.is_third_party && !hasCoDriver;

  const initialStops = useMemo<StopDraft[]>(() => draftsOf(trip), [trip]);
  const initialStart = useMemo(() => wallOf(trip.planned_start, tz), [trip, tz]);
  const initialEnd = useMemo(() => wallOf(trip.planned_end, tz), [trip, tz]);
  const initialBilling = numText(trip.billing_amount);
  const initialPayout = numText(trip.driver_payout ?? trip.driver_charge ?? trip.trip_charges);

  const [stops, setStops] = useState<StopDraft[]>(initialStops);
  const [start, setStart] = useState<WhenValue>(initialStart);
  const [end, setEnd] = useState<WhenValue>(initialEnd);
  // Until the delivery is set by hand, it moves with the pickup so the trip keeps its length.
  const [endTouched, setEndTouched] = useState(false);
  const [endFollowed, setEndFollowed] = useState(false);
  const moveStart = (v: WhenValue) => {
    setStart(v);
    const was = isoMs(start, tz);
    const now = isoMs(v, tz);
    const endAt = isoMs(end, tz);
    if (!endTouched && was != null && now != null && endAt != null && now !== was) {
      setEnd(wallOf(new Date(endAt + (now - was)).toISOString(), tz));
      setEndFollowed(true);
    }
  };
  // The truck class (TestFlight 17 Dec: "trip created at 10 ton later changed to 5 ton").
  const tx = trip as typeof trip & { vehicle_type?: string | null; financials?: { quotation_vehicle_class?: string | null } | null };
  const quotedClass = (tx.quotation as { vehicle_class?: string | null } | null | undefined)?.vehicle_class?.trim() || tx.financials?.quotation_vehicle_class?.trim() || '';
  const initialClass = tx.vehicle_type?.trim() || quotedClass;
  const [truckClass, setTruckClass] = useState(initialClass);
  const [classPicker, setClassPicker] = useState(false);
  const classOpen = !['Invoiced', 'Cancelled'].includes(status);
  const classChanged = classOpen && !!truckClass && truckClass !== initialClass;
  // Monthly set (voice note 19 Dec): automatic, or a day the office picks.
  const initialSetDay = ((trip as { set_day?: string | null }).set_day ?? null)?.slice(0, 10) ?? null;
  const [setDay, setSetDay] = useState<string | null>(initialSetDay);
  const setDayChanged = monthly && setDay !== initialSetDay;
  // Null until the price is typed: until then it follows the route's quotation.
  const [typedBilling, setBilling] = useState<string | null>(null);
  const [payout, setPayout] = useState(initialPayout);

  const [locations, setLocations] = useState<OperatorLocation[]>([]);
  const [quotations, setQuotations] = useState<OperatorQuotation[]>([]);
  const [when, setWhen] = useState<'start' | 'end' | null>(null);
  // Transit time = delivery − pickup; picking one moves the delivery (TestFlight feedback).
  const [transitPicker, setTransitPicker] = useState(false);
  const startMs = isoMs(start, tz);
  const endMs = isoMs(end, tz);
  const transitMin = startMs != null && endMs != null && endMs > startMs ? Math.round((endMs - startMs) / 60000) : null;
  const [stopWhen, setStopWhen] = useState<string | null>(null);
  const [stopPicker, setStopPicker] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [extra, setExtra] = useState<null | { added: number; rate: number | null; ruleId: string | null; unit: string | null; chargeType: string }>(null);
  const [extraSaving, setExtraSaving] = useState(false);
  // "Move the other trips too?" — resolves with the ids picked ([] = only this trip).
  const [movePick, setMovePick] = useState<null | { others: OperatorTrip[]; delta: number; resolve: (ids: string[]) => void }>(null);
  const pickToMove = (others: OperatorTrip[], delta: number) => new Promise<string[]>((resolve) => setMovePick({ others, delta, resolve }));

  const customerId = trip.customer?.id;
  useEffect(() => {
    if (!customerId || !fixOpen) return;
    let live = true;
    operatorService.locations(customerId).then((l) => { if (live) setLocations(l); }).catch(() => {});
    operatorService.getQuotationsForCustomer(customerId).then((q) => { if (live) setQuotations(q); }).catch(() => {});
    return () => { live = false; };
  }, [customerId, fixOpen]);

  // The price follows the route: the customer's quotation for the places, billing and class chosen here.
  const lineType = trip.rate_category ?? trip.quotation_line_type ?? null;
  const routeKey = routeKeyOf(stops);
  const routeMoved = routeKey !== routeKeyOf(initialStops);
  const oneWayNow = stops.every((st) => st.leg_index === 0);
  const priceKind = tripDutyCategory(lineType, null) ? lineType : oneWayNow ? 'SINGLE_TRIP' : 'ROUND_TRIP';
  const quoteWant = { stops, lineType: priceKind, type: billType, truckClass, currentId: trip.quotationId };
  const listed = quotationForRoute(quotations, quoteWant);
  // Customers with many quotations: the list holds the newest 50, so ask the server about this route.
  const [found, setFound] = useState<{ key: string; q: OperatorQuotation | null } | null>(null);
  const lookupKey = [routeKey, billType, truckClass, priceKind].join('#');
  const legOut = stops.filter((st) => st.leg_index === 0);
  const fromId = legOut[0]?.locationId, toId = legOut[legOut.length - 1]?.locationId;
  const needLookup = fixOpen && quotations.length >= 50 && !listed && !!customerId && !!fromId && !!toId;
  useEffect(() => {
    if (!needLookup) return;
    let live = true;
    operatorService.lookupRouteQuotation({
      customer_id: customerId!, origin_location_id: fromId!, destination_location_id: toId!, vehicle_type: truckClass || undefined, line_type: priceKind ?? undefined, billing_type: billType,
      stops: stops.map((st, i) => ({ sequence: i + 1, leg_index: st.leg_index, stop_type: st.stop_type, location_id: st.locationId, location_name: st.name })),
    }).then((q) => { if (live) setFound({ key: lookupKey, q }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needLookup, lookupKey]);
  const quote = listed ?? (found?.key === lookupKey && found.q ? quotationForRoute([found.q], quoteWant) : null);
  const quotePrice = quote ? priceOfQuotation(quote, billType) : null;
  const priceFollows = billingOpen && (routeMoved || typeChanged);
  // A new billing type without a quotation has no price yet; a changed route keeps the old one, with a note.
  const billing = typedBilling ?? (priceFollows ? (quotePrice != null ? numText(quotePrice) : typeChanged ? '' : initialBilling) : initialBilling);

  const [today] = useState(() => dateInZone(Date.now(), tz));
  const oneWay = stops.every((st) => st.leg_index === 0);
  const legs = Array.from(new Set(stops.map((st) => st.leg_index)));
  // First and last stop of a leg (pickup / drop-off) are fixed; stops in between can be added or removed, on either leg.
  const legEdge = (i: number) => i === 0 || i === stops.length - 1 || stops[i - 1].leg_index !== stops[i].leg_index || stops[i + 1].leg_index !== stops[i].leg_index;
  // On a running trip only unreached middle stops can change; reached ones stay locked.
  const editable = (i: number) => routeOpen || (stopsOpen && !stops[i].reached && !legEdge(i));
  // No stop can be slotted in before one the driver is already past.
  const legClosed = (leg: number) => !routeOpen && (
    stops.some((st) => st.leg_index > leg && st.reached) ||
    stops.filter((st) => st.leg_index === leg).slice(-1)[0]?.reached === true
  );
  const added = stops.filter((st) => st.key.startsWith('new')).length;

  const scheduleChanged = start.date !== initialStart.date || start.time !== initialStart.time || end.date !== initialEnd.date || end.time !== initialEnd.time;
  const routeChanged = stops.length !== initialStops.length || stops.some((st, i) => st.changed || st.timeSet || st.key !== initialStops[i]?.key);
  const placeFixes = stops.filter((st) => st.placeFix);
  const billingChanged = billingOpen && billing !== initialBilling;
  const isQuotePrice = quotePrice != null && Math.abs(quotePrice - (parseFloat(billing) || 0)) <= 0.01;
  const relink = !!quote && quote.id !== (trip.quotationId ?? null) && isQuotePrice && (priceFollows || typedBilling != null);
  // Monthly trips are billed by their linked quotation, so their price goes with the billing, not alone.
  const billingSave = billingOpen && (typeChanged || relink || (monthly && billingChanged));
  const payoutChanged = payoutOpen && payout !== initialPayout;
  // A duty whose route already goes between two places (edited before this build): offer to make it a trip.
  const dutyCat = tripDutyCategory(trip.rate_category, (trip as { quotation_line_type?: string | null }).quotation_line_type);
  const placeOf = (st?: StopDraft) => niceName(st?.name ?? '').trim().toLowerCase();
  const wayOutNow = stops.filter((st) => st.leg_index === 0);
  const dutyBetweenPlaces = !!dutyCat && wayOutNow.length >= 2 && placeOf(wayOutNow[0]) !== placeOf(wayOutNow[wayOutNow.length - 1]);
  const [kindTo, setKindTo] = useState<UpdateTripRouteInput['rate_category']>(undefined);
  const routeSave = routeOpen ? scheduleChanged || routeChanged || !!kindTo : stopsOpen && (scheduleChanged || routeChanged || !!kindTo);
  const dirty = routeSave || placeFixes.length > 0 || billingSave || billingChanged || payoutChanged || classChanged || setDayChanged;

  // A stop the driver reached: its place, its times and the stop itself can be changed here
  // (TestFlight 22 Dec: "make this editable, change the lock"). Saved at once, so this form's own
  // unsaved changes stay as typed.
  const [timesStop, setTimesStop] = useState<string | null>(null);
  const refresh = async () => {
    try {
      const fresh = await operatorService.tripById(trip.id);
      const saved = draftsOf(fresh);
      const byId = new Map(saved.map((st) => [st.key, st]));
      setStops((list) => (routeChanged || placeFixes.length
        ? list.filter((st) => st.key.startsWith('new') || byId.has(st.key)).map((st) => ({ ...st, reached: byId.get(st.key)?.reached ?? st.reached }))
        : saved));
      onTrip(fresh);
      invalidateOperatorTrips();
    } catch (e) {
      Alert.alert('Could not reload the trip', getApiErrorMessage(e));
    }
  };
  const reachedActions = (key: string, label: string) => {
    const st = sortedStops(trip).find((x) => x.id === key);
    if (!st) return;
    tap();
    const removable = stopRemovable(trip, key);
    // TestFlight 25 Dec: "pressing Edit only edits the time". Android shows three buttons at most, and closes on Back.
    Alert.alert(label, 'The driver has reached this stop.', [
      { text: 'Change place', onPress: () => setStopPicker(key) },
      { text: 'Change times', onPress: () => setTimesStop(key) },
      ...(removable ? [{ text: 'Remove stop', style: 'destructive' as const, onPress: () => askRemoveStop(trip, st, () => { void refresh(); }) }] : []),
      ...(removable && Platform.OS === 'android' ? [] : [{ text: 'Cancel', style: 'cancel' as const }]),
    ], { cancelable: true });
  };

  /** The place picked for a stop: a normal route edit, or only its place put right where the route itself is closed. */
  const placeStop = (key: string, place: Pick<StopDraft, 'locationId' | 'name' | 'lat' | 'lng'>) => {
    const i = stops.findIndex((x) => x.key === key);
    if (i < 0) return;
    if (editable(i)) { setStop(key, place); return; }
    setStops((list) => list.map((st) => (st.key === key ? { ...st, ...place, rawName: place.name.trim(), placeFix: true } : st)));
    clear('route');
  };

  const clear = (k: keyof Errors) => errors[k] && setErrors((prev) => ({ ...prev, [k]: undefined }));

  const setStop = (key: string, patch: Partial<StopDraft>) => {
    setStops((list) => list.map((st) => (st.key === key ? { ...st, ...patch, changed: true } : st)));
    clear('route');
  };
  const addStop = (leg: number) => setStops((list) => {
    let at = list.length - 1;
    list.forEach((st, i) => { if (st.leg_index === leg) at = i; });
    return [
      ...list.slice(0, at),
      { key: `new${Date.now()}`, stop_type: 'Dropoff', leg_index: leg, rawName: '', name: '', locationId: null, lat: null, lng: null, planned_arrival: null, changed: true, reached: false },
      ...list.slice(at),
    ];
  });
  const removeStop = (key: string) => setStops((list) => list.filter((st) => st.key !== key));
  /** Drop the way back: the trip ends at the way out's last stop. */
  const dropReturn = () => {
    tap();
    Alert.alert('No return load?', 'The way back is taken off this trip, so it ends at the way-out drop-off. Change the trip charge below if it is less now.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Make it one way', style: 'destructive', onPress: () => setStops((list) => list.filter((st) => st.leg_index === 0)) },
    ]);
  };
  /** A stop in between that the driver hasn't reached: its place can be dragged among the others like it. */
  const draggable = (i: number) => editable(i) && !legEdge(i) && !stops[i].reached;
  /**
   * Drag a stop's place to another slot between the same leg's ends. The places move; each slot keeps
   * its time and leg. A drop past a reached stop or into the other leg snaps back.
   */
  const moveStop = (from: number, to: number) => {
    const lo = Math.min(from, to), hi = Math.max(from, to);
    for (let k = lo; k <= hi; k++) if (!draggable(k) || stops[k].leg_index !== stops[from].leg_index) return;
    setStops((list) => {
      const place = (st: StopDraft) => ({ stop_type: st.stop_type, rawName: st.rawName, name: st.name, locationId: st.locationId, lat: st.lat, lng: st.lng });
      const places = list.map(place);
      const [moved] = places.splice(from, 1);
      places.splice(to, 0, moved);
      return list.map((st, k) => (k < lo || k > hi ? st : { ...st, ...places[k], changed: true }));
    });
    clear('route');
  };
  const [dragging, setDragging] = useState(false);

  const stopLabel = (i: number) => {
    const st = stops[i];
    const back = st.leg_index > 0 ? ' (return)' : '';
    if (i === 0) return 'Pickup';
    if (legEdge(i) && st.leg_index > 0 && stops[i - 1].leg_index !== st.leg_index) return 'Return pickup';
    if (legEdge(i)) return `Drop-off${back}`;
    return `Stop ${i}${back}`;
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (routeSave) {
      if (stops.some((st) => !st.name.trim())) e.route = 'Choose a place for every stop';
      if (timesOpen && start.date && start.time && end.date && end.time) {
        const a = zonedWallTimeToUtcIso(start.date, start.time, tz);
        const b = zonedWallTimeToUtcIso(end.date, end.time, tz);
        if (new Date(b).getTime() <= new Date(a).getTime()) e.schedule = 'Delivery must be after pickup';
      }
    }
    if ((billingChanged || billingSave) && !(parseFloat(billing) > 0)) e.billing = 'Enter the amount';
    if (payoutChanged && !(parseFloat(payout) >= 0)) e.payout = 'Enter the amount';
    return e;
  };

  // The Trips page and every trip screen read through React Query — refresh them all, not just the old cache.
  const refreshLists = () => {
    invalidateOperatorTrips();
    queryClient.invalidateQueries({ queryKey: ['trips'] });
    queryClient.invalidateQueries({ queryKey: ['trip'] });
  };

  /**
   * A 10 / 12 hours duty (local, booked Riyadh → Riyadh) edited to go between two places: ask to make it
   * a trip, so the driver's app shows load / offload instead of the duty screen (voice note 20 Dec:
   * "edited it to Riyadh to Makkah but the driver's app still shows the Riyadh local method").
   * Resolves with the new kind, or undefined to keep it as it is.
   */
  const askKind = (): Promise<UpdateTripRouteInput['rate_category']> => {
    const duty = dutyCat;
    if (!duty) return Promise.resolve(undefined);
    const place = placeOf;
    const wayOut = stops.filter((st) => st.leg_index === 0);
    const from = wayOut[0], to = wayOut[wayOut.length - 1];
    const before = initialStops.filter((st) => st.leg_index === 0);
    const wasLocal = place(before[0]) === place(before[before.length - 1]);
    if (!from || !to || place(from) === place(to) || !wasLocal) return Promise.resolve(undefined);
    const kind = oneWay ? 'SINGLE_TRIP' : 'ROUND_TRIP';
    return new Promise((resolve) => Alert.alert(
      'Make it a trip?',
      `This is a ${dutyHours(duty) ?? 10} hours duty (local). ${niceName(from.name)} → ${niceName(to.name)} goes between two places: as a ${oneWay ? 'one-way' : 'round'} trip, the driver's app shows load / offload instead of the duty screen. Check the price too.`,
      [
        { text: 'Keep as duty', style: 'cancel', onPress: () => resolve(undefined) },
        { text: 'Make it a trip', onPress: () => resolve(kind) },
      ],
      { cancelable: false },
    ));
  };

  const handleSave = async () => {
    if (saving || !dirty) return;
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    let routeSaved = false;
    try {
      for (const st of placeFixes) {
        await operatorService.correctStopPlace(trip.id, st.key, { location_id: st.locationId, location_name: st.rawName });
        routeSaved = true;
        setStops((list) => list.map((x) => (x.key === st.key ? { ...x, placeFix: false } : x)));
      }
      if (routeSave) {
        // Planned times only; on a running trip the stops the driver reached keep their real times.
        const startIso = timesOpen && scheduleChanged && start.date && start.time ? zonedWallTimeToUtcIso(start.date, start.time, tz) : undefined;
        const endIso = timesOpen && scheduleChanged && end.date && end.time ? zonedWallTimeToUtcIso(end.date, end.time, tz) : undefined;
        // Stops in between keep their place in the plan: the way out moves with the pickup, the way back with the delivery.
        const startDelta = startIso && trip.planned_start ? Date.parse(startIso) - Date.parse(trip.planned_start) : 0;
        const endDelta = endIso && trip.planned_end ? Date.parse(endIso) - Date.parse(trip.planned_end) : startDelta;
        const kind = kindTo ?? (routeChanged ? await askKind() : undefined);
        const payload: UpdateTripRouteInput = {
          ...(kind ? { rate_category: kind } : {}),
          planned_start: startIso,
          // Made one way here: it ends when the way out does.
          planned_end: endIso ?? (oneWay && initialStops.some((st) => st.leg_index > 0) ? stops[stops.length - 1]?.planned_arrival ?? undefined : undefined),
          isRound: !oneWay,
          stops: stops.map((st, i) => ({
            stop_type: st.stop_type,
            leg_index: st.leg_index,
            location_id: st.locationId,
            location_name: st.changed ? st.name.trim() : st.rawName,
            lat: st.lat,
            lng: st.lng,
            // First and last follow the trip's times; a middle stop moves with its leg's end of the trip.
            planned_arrival: !timesOpen ? st.planned_arrival : i === 0 ? startIso ?? st.planned_arrival : i === stops.length - 1 ? endIso ?? st.planned_arrival : st.timeSet ? st.planned_arrival : shiftIso(st.planned_arrival, st.leg_index > 0 ? endDelta : startDelta),
          })),
        };
        // A month plan / bulk booking: offer to move the trips made with this one by the same amount.
        const madeWith = startDelta ? await tripsMadeWith(trip).catch(() => []) : [];
        // Pick which of them move too — all, from this trip on, or some (not all-or-nothing).
        const pickedIds = madeWith.length > 0 ? await pickToMove(madeWith, startDelta) : [];
        const others = madeWith.filter((t) => pickedIds.includes(t.id));
        if (others.length) {
          const r = await moveTrips(others, startDelta, { trip, payload });
          if (!r.editedSaved) {
            if (r.moved) refreshLists();
            throw r.editedError ?? new Error('Could not move this trip');
          }
          routeSaved = true;
          if (r.failed.length) {
            Alert.alert(`Moved ${r.moved + 1} of ${others.length + 1} trips`, r.failed.map((x) => `${x.ref}: ${x.reason}`).join('\n'));
          }
        } else {
          await operatorService.updateTripRoute(trip.id, payload);
          routeSaved = true;
        }
      }
      // Made one way here: offer the same on the trips created with it (TestFlight 19 Dec, a 5-day Ruh > Mak plan).
      if (routeSaved && oneWay && initialStops.some((st) => st.leg_index > 0)) {
        const madeWith = await tripsMadeWith(trip).catch(() => []);
        const ids = await askOneWayForAll(madeWith);
        if (ids.length) {
          const r = await makeTripsOneWay(madeWith.filter((t) => ids.includes(t.id)));
          if (r.failed.length) Alert.alert(`Made ${r.moved + 1} trips one way`, r.failed.map((x) => `${x.ref}: ${x.reason}`).join('\n'));
        }
      }
      if (classChanged) await operatorService.updateTripVehicleClass(trip.id, truckClass);
      if (billingSave) await operatorService.setTripBilling(trip.id, { billing_type: billType, quotation_id: quote?.id ?? null, billing_amount: parseFloat(billing) });
      if (setDayChanged) await operatorService.setTripSetDay(trip.id, setDay);
      const plainBilling = billingChanged && !billingSave;
      if (plainBilling || payoutChanged) {
        const price = {
          ...(plainBilling ? { billing_amount: parseFloat(billing) } : {}),
          ...(payoutChanged ? { driver_payout: parseFloat(payout) } : {}),
        };
        // Trips created together (a week / month plan): the same price on all of them, in one go.
        const madeWith = await tripsMadeWithForPrice(trip).catch(() => []);
        const what = plainBilling && payoutChanged ? 'the price and driver pay' : plainBilling ? 'the trip charge' : 'the driver pay';
        const alsoIds = await askPriceForAll(madeWith, what);
        await operatorService.updateTripPrice(trip.id, price);
        const failed: string[] = [];
        for (const id of alsoIds) {
          try { await operatorService.updateTripPrice(id, price); } catch (e) {
            failed.push(`${madeWith.find((t) => t.id === id)?.ref_id ?? 'A trip'}: ${getApiErrorMessage(e)}`);
          }
        }
        if (failed.length) Alert.alert(`Changed ${alsoIds.length - failed.length + 1} of ${alsoIds.length + 1} trips`, failed.join('\n'));
      }
      refreshLists();
      if (routeSaved && added > 0 && status !== 'Draft') {
        // Optional extra-stop charge, pre-filled from the customer's "additional stop" rule.
        let rule = null;
        try {
          if (customerId) rule = findExtraStopRule(await operatorService.surchargeRules({ customerId }));
        } catch { /* no rule to pre-fill — a rate can still be typed */ }
        setExtra({ added, rate: rule?.rate ?? null, ruleId: rule?.id ?? null, unit: rule?.unit ?? 'per stop', chargeType: rule?.charge_type || 'Additional Stop' });
        return;
      }
      onDone();
    } catch (err) {
      if (routeSaved) refreshLists();
      const code = (err as { response?: { data?: { error?: { code?: string } } } })?.response?.data?.error?.code;
      Alert.alert(
        code === 'SCHEDULE_CLASH' ? 'That would double-book the trip' : routeSaved ? 'Route saved, the rest is not' : 'Could not save the trip',
        getApiErrorMessage(err),
      );
    } finally {
      setSaving(false);
    }
  };

  const saveTT = async (leg: 0 | 1, minutes: number) => {
    setTtSaving(true);
    try {
      await operatorService.setTripTransitTime(trip.id, minutes, leg);
      refreshLists();
      onDone();
    } catch (err) {
      Alert.alert('Transit time not saved', getApiErrorMessage(err));
    } finally {
      setTtSaving(false);
    }
  };

  const saveExtra = async (v: ExtraStopSheetValue) => {
    if (!extra) return;
    setExtraSaving(true);
    try {
      await operatorService.addExtraStop(trip.id, {
        ...(v.addCharge ? { charge: { surchargeRuleId: extra.ruleId, charge_type: extra.chargeType, unit: extra.unit, rate: v.rate, quantity: extra.added } } : {}),
        ...(v.payoutIncrease > 0 ? { driver_payout_increase: v.payoutIncrease } : {}),
      });
      refreshLists();
      setExtra(null);
      onDone();
    } catch (err) {
      Alert.alert('Stop saved, charge not saved', getApiErrorMessage(err));
    } finally {
      setExtraSaving(false);
    }
  };

  const picked = stopPicker ? stops.find((st) => st.key === stopPicker) : undefined;
  const lockedNote = stopsOpen
    ? `This trip is ${statusWord(status)}. You can still change its planned pickup, delivery and transit time, and add or remove stops not reached yet; the stops the driver has reached keep their real times.`
    : fixOpen
      ? `This trip is ${statusWord(status)}. Until it is invoiced you can still correct its places, the real times, the transit time and the price.`
    : ttFix
      ? `This trip is ${statusWord(status)}, so its times and places can no longer be changed. Its transit time can still be corrected: tap it below.`
      : `This trip is ${statusWord(status)}, so its times and places can no longer be changed.`;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={formStyles.scroll} keyboardShouldPersistTaps="handled" scrollEnabled={!dragging}>
        {!routeOpen ? <LockNote text={lockedNote} /> : null}
        {extraStopNote(trip) ? <Text style={s.hint}>{extraStopNote(trip)}</Text> : null}

        <Section title="Schedule" Icon={CalendarClock}>
          <View style={{ gap: 8 }}>
            <ValueTile
              style={!timesOpen && s.off}
              caption="Pickup"
              value={whenText(start)}
              placeholder="Not set"
              error={!!errors.schedule}
              onPress={() => timesOpen && setWhen('start')}
            />
            <ValueTile
              style={!timesOpen && s.off}
              caption="Delivery"
              value={whenText(end)}
              placeholder="Not set"
              error={!!errors.schedule}
              onPress={() => timesOpen && setWhen('end')}
            />
            {ttFix && ttLegs.length ? ttLegs.map((L) => (
              <ValueTile
                key={L.leg}
                caption={ttLegs.length > 1 ? `Transit time · ${L.leg ? 'way back' : 'way out'}` : 'Transit time'}
                value={L.ttMin != null ? transitText(L.ttMin) : undefined}
                placeholder="Not set"
                onPress={() => !ttSaving && setTtLeg(L.leg)}
              />
            )) : (
              <ValueTile
                style={(!timesOpen || startMs == null) && s.off}
                caption="Transit time"
                value={transitMin != null ? transitText(transitMin) : undefined}
                placeholder={startMs == null ? 'Set the pickup first' : 'Not set'}
                onPress={() => timesOpen && startMs != null && setTransitPicker(true)}
              />
            )}
          </View>
          {errors.schedule ? <Text style={s.error}>{errors.schedule}</Text> : null}
          {endFollowed && !endTouched ? <Text style={s.hint}>Delivery moved with the pickup, so the trip keeps its length. Tap Delivery to change it.</Text> : null}
        </Section>

        <Section title="Route" Icon={Route} note={routeOpen ? 'Tap a stop to change its place, or its time to change when it happens.' : fixOpen ? 'Tap Edit on a stop the driver has reached to change its place or its times.' : undefined}>
          {dutyBetweenPlaces && stopsOpen ? (
            <View style={s.kindRow}>
              <Text style={s.kindText}>
                {kindTo
                  ? `Will be saved as a ${kindTo === 'ROUND_TRIP' ? 'round' : 'one-way'} trip: the driver's app shows load / offload.`
                  : `Still a ${dutyHours(dutyCat) ?? 10} hours duty (local), so the driver's app shows the duty screen.`}
              </Text>
              <TouchableOpacity
                style={s.kindBtn}
                onPress={() => { tap(); setKindTo(kindTo ? undefined : oneWay ? 'SINGLE_TRIP' : 'ROUND_TRIP'); }}
                accessibilityRole="button"
              >
                <Text style={s.kindBtnText}>{kindTo ? 'Keep as duty' : 'Make it a trip'}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          <DragReorder
            items={stops}
            keyOf={(st) => st.key}
            gap={8}
            onMove={moveStop}
            onDragging={setDragging}
            renderRow={(st, i, handle) => {
              const edge = i === 0 || i === stops.length - 1;
              return (
                <View style={s.stopRow}>
                  <View style={s.rail}>
                    <View style={[s.pin, i === stops.length - 1 && s.pinEnd, !edge && s.pinMid]} />
                    {i < stops.length - 1 ? <View style={s.railLine} /> : null}
                  </View>
                  <TouchableOpacity
                    style={[s.stopBox, !editable(i) && !fixOpen && s.off, errors.route && !st.name.trim() ? { borderColor: Colors.error } : null]}
                    activeOpacity={fixOpen ? 0.7 : 1}
                    onPress={() => { if (st.reached && fixOpen && !editable(i)) reachedActions(st.key, niceName(st.name) || stopLabel(i)); else if (fixOpen) setStopPicker(st.key); }}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.stopCap}>{stopLabel(i)}</Text>
                      <Text style={[s.stopName, !st.name && { color: Colors.gray400, fontWeight: '400' }]} numberOfLines={1}>
                        {st.name ? niceName(st.name) : 'Choose a place'}
                      </Text>
                      {!edge ? (
                        <TouchableOpacity
                          style={[s.stopTime, !st.planned_arrival && s.stopTimeMissing]}
                          // A stop not reached yet takes a time on a running trip too — the way back's loading time is
                          // often known only later (TestFlight 14 Nov, TRP-0260: "now I want to set the time of leg 2").
                          onPress={() => timesOpen && !st.reached && setStopWhen(st.key)}
                          activeOpacity={timesOpen && !st.reached ? 0.7 : 1}
                          accessibilityLabel={`Time at ${stopLabel(i)}`}
                        >
                          <Clock size={13} color={st.planned_arrival ? Colors.gray500 : '#B54708'} />
                          <Text style={[s.stopTimeText, !st.planned_arrival && { color: '#B54708' }]} numberOfLines={1}>
                            {st.planned_arrival ? `${st.stop_type === 'Pickup' ? 'Pickup' : 'Arrive'} ${whenText(wallOf(st.planned_arrival, tz))}` : timesOpen && !st.reached ? 'Set the time' : 'No time set'}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      {/* A stop in between is a Load or an Offload — the office says which, reached or not
                          (TestFlight 20 Dec, TRP-0548: "option to make offload and load for the following stops"). */}
                      {!legEdge(i) && stopsOpen ? (
                        <View style={s.lofRow} accessibilityRole="radiogroup">
                          {(['Pickup', 'Dropoff'] as const).map((k) => {
                            const on = (st.stop_type === 'Pickup' ? 'Pickup' : 'Dropoff') === k;
                            return (
                              <TouchableOpacity key={k} style={[s.lofBtn, on && (k === 'Pickup' ? s.lofLoad : s.lofOff)]} activeOpacity={0.75}
                                onPress={() => { if (!on) { tap(); setStop(st.key, { stop_type: k }); } }}
                                accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${stopLabel(i)}: ${k === 'Pickup' ? 'Load' : 'Offload'}`}>
                                <Text style={[s.lofText, on && { color: k === 'Pickup' ? '#1D4ED8' : '#7A2E0E' }]}>{k === 'Pickup' ? 'Load' : 'Offload'}</Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                    {st.reached && fixOpen ? (
                      <TouchableOpacity style={s.editBtn} onPress={() => reachedActions(st.key, niceName(st.name) || stopLabel(i))} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Edit ${stopLabel(i)}: its place, its times, or remove it`}>
                        <Text style={s.editBtnText}>Edit</Text>
                      </TouchableOpacity>
                    ) : st.reached ? <Lock size={15} color={Colors.gray400} /> : !fixOpen ? null : legEdge(i) || !editable(i) ? <MapPin size={16} color={Colors.gray400} /> : (
                      <TouchableOpacity onPress={() => removeStop(st.key)} hitSlop={10} accessibilityLabel={`Remove ${stopLabel(i)}`}>
                        <X size={17} color={Colors.gray500} />
                      </TouchableOpacity>
                    )}
                  </TouchableOpacity>
                  {/* Hold and drag a stop in between to move it (not reached yet, same leg). */}
                  {draggable(i) && stops.filter((x, k) => draggable(k) && x.leg_index === st.leg_index).length > 1 ? (
                    <View {...handle.handlers} style={s.grip} accessibilityLabel={`Hold and drag to move ${stopLabel(i)}`}>
                      <GripVertical size={20} color={handle.active ? Colors.charcoal : Colors.gray400} />
                    </View>
                  ) : null}
                </View>
              );
            }}
          />
          {errors.route ? <Text style={s.error}>{errors.route}</Text> : null}
          {/* A round trip with no load for the way back (TestFlight 10 / 12 Nov: "add option — no return load
              in this trip, editable, and edit the price"): the way back goes, the price stays editable below. */}
          {stopsOpen && !oneWay && !stops.some((st) => st.leg_index > 0 && st.reached) ? (
            <TouchableOpacity style={s.addStop} activeOpacity={0.75} onPress={dropReturn} accessibilityRole="button">
              <X size={15} color={Colors.charcoal} strokeWidth={2.4} />
              <Text style={s.addStopText}>No return load · make it one way</Text>
            </TouchableOpacity>
          ) : null}
          {stopsOpen ? legs.filter((leg) => !legClosed(leg)).map((leg) => (
            <TouchableOpacity key={leg} style={s.addStop} activeOpacity={0.75} onPress={() => { tap(); addStop(leg); }}>
              <Plus size={15} color={Colors.charcoal} strokeWidth={2.4} />
              <Text style={s.addStopText}>{oneWay ? 'Add a stop on the way' : leg === 0 ? 'Add a stop on the way out' : 'Add a stop on the way back'}</Text>
            </TouchableOpacity>
          )) : null}
        </Section>

        {/* A trip made Monthly by mistake (or the other way round), TestFlight 25 Dec: "monthly trip created, to extra". */}
        <Section title="Billing" Icon={ReceiptText}>
          <View style={s.typeRow} accessibilityRole="radiogroup">
            {([['MONTHLY', 'Monthly', 'Part of the contract'], ['EXTRA', 'Extra', 'Billed per trip']] as const).map(([k, label, sub]) => {
              const on = billType === k;
              return (
                <TouchableOpacity key={k} style={[s.typeBtn, on && s.typeOn, !fixOpen && s.off]} activeOpacity={fixOpen ? 0.75 : 1}
                  onPress={() => { if (fixOpen && !on) { tap(); setBillType(k); setBilling(null); clear('billing'); } }}
                  accessibilityRole="radio" accessibilityState={{ selected: on, disabled: !fixOpen }} accessibilityLabel={`${label}: ${sub}`}>
                  <Text style={[s.typeText, on && { color: '#5B34B0' }]}>{label}</Text>
                  <Text style={s.typeSub}>{sub}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {typeChanged ? <Text style={s.hint}>{monthly ? 'It joins the customer’s monthly set. Check the price below.' : 'It leaves the monthly set. Check the price below.'}</Text> : null}
        </Section>

        {monthly ? (
          <Section title="Monthly set" Icon={CalendarCheck}>
            <SetDayPicker
              loadIso={start.date && start.time ? zonedWallTimeToUtcIso(start.date, start.time, tz) : trip.planned_start ?? null}
              tz={tz} value={setDay} onChange={(v) => { tap(); setSetDay(v); }} />
          </Section>
        ) : null}

        <Section title="Truck class" Icon={Truck}>
          <ValueTile caption="Vehicle class" value={truckClass} placeholder="Pick a class" onPress={() => { if (classOpen) { tap(); setClassPicker(true); } }} />
          {!classOpen ? (
            <View style={s.noteRow}>
              <Lock size={13} color={Colors.gray500} />
              <Text style={s.noteText}>{`The class is locked because this trip is ${statusWord(status)}.`}</Text>
            </View>
          ) : (
            <Text style={s.hint}>
              {quotedClass && truckClass && truckClass !== quotedClass
                ? `Quoted as ${quotedClass}. The price below does not change by itself — change it if this class has another rate.`
                : 'Changing the class keeps the price; change it below if needed.'}
            </Text>
          )}
        </Section>

        <Section title="Price" Icon={Wallet}>
          <View style={formStyles.row}>
            <View style={{ flex: 1 }}>
              <Field
                label="Customer pays"
                prefix="SAR"
                value={billing}
                onChangeText={(v) => { setBilling(money(v)); clear('billing'); }}
                keyboardType="decimal-pad"
                placeholder="0"
                editable={billingOpen}
                error={errors.billing}
              />
            </View>
            {!trip.is_third_party ? (
              <View style={{ flex: 1 }}>
                <Field
                  label="Driver payout"
                  prefix="SAR"
                  value={payout}
                  onChangeText={(v) => { setPayout(money(v)); clear('payout'); }}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  editable={payoutOpen}
                  error={errors.payout}
                />
              </View>
            ) : null}
          </View>
          {priceFollows && typedBilling == null && quote ? (
            <Text style={[s.hint, { color: '#15803D' }]}>
              {`From the ${monthly ? 'monthly' : 'extra'} quotation for this route.${Number(quote.driver_payout) > 0 && !trip.is_third_party ? ` Its driver payout is SAR ${numText(quote.driver_payout)}.` : ''}`}
            </Text>
          ) : priceFollows && !quote ? (
            <Text style={[s.hint, { color: '#B45309' }]}>{`No ${monthly ? 'monthly' : 'extra'} quotation for this route. ${typeChanged ? 'Type the price.' : 'Check the price.'}`}</Text>
          ) : null}
          {billingOpen && !priceFollows && quote && quote.id !== trip.quotationId && !isQuotePrice ? (
            <View style={s.kindRow}>
              <Text style={s.kindText}>{`The quotation for this route is SAR ${numText(quotePrice)} per trip.`}</Text>
              <TouchableOpacity style={s.kindBtn} onPress={() => { tap(); setBilling(numText(quotePrice)); clear('billing'); }} accessibilityRole="button">
                <Text style={s.kindBtnText}>Use it</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {monthly && billingOpen ? <Text style={s.hint}>A price typed here counts for this trip only; the monthly quotation stays as it is.</Text> : null}
          {priceNotes({ status, payoutOpen, thirdParty: !!trip.is_third_party, hasCoDriver }).map((n) => (
            <View key={n} style={s.noteRow}>
              <Lock size={13} color={Colors.gray500} />
              <Text style={s.noteText}>{n}</Text>
            </View>
          ))}
          <Text style={s.hint}>Waiting, labour and other extras are added from the trip page under “Additional charges”.</Text>
        </Section>
      </ScrollView>

      <SaveBar label="Save changes" onPress={handleSave} saving={saving} disabled={!dirty} />

      <PickerSheet
        visible={classPicker}
        title="Vehicle class"
        options={Array.from(new Set([...(TRUCK_CLASSES as readonly string[]), ...(initialClass ? [initialClass] : [])])).map((c) => ({ value: c, label: c }))}
        value={truckClass}
        onSelect={(v) => setTruckClass(v)}
        onClose={() => setClassPicker(false)}
      />

      <TripTimesSheet visible={!!timesStop} trip={trip} tz={tz} stopId={timesStop} onClose={() => setTimesStop(null)}
        onDone={() => { setTimesStop(null); void refresh(); }} onStopRemoved={() => { setTimesStop(null); void refresh(); }} />
      <MovePlanSheet
        visible={!!movePick}
        others={movePick?.others ?? []}
        editedStart={trip.planned_start ?? null}
        shiftText={movePick ? deltaText(movePick.delta) : ''}
        tz={tz}
        onMove={(ids) => { movePick?.resolve(ids); setMovePick(null); }}
        onOnlyThis={() => { movePick?.resolve([]); setMovePick(null); }}
      />
      <ExtraStopSheet
        visible={!!extra}
        added={extra?.added ?? 0}
        defaultRate={extra?.rate ?? null}
        chargeType={extra?.chargeType ?? 'Additional Stop'}
        hasDriver={!!trip.driver && !trip.is_third_party}
        saving={extraSaving}
        onSkip={() => { setExtra(null); onDone(); }}
        onSave={saveExtra}
      />
      <WhenSheet
        visible={!!stopWhen}
        title={stopWhen ? `Time at ${stopLabel(stops.findIndex((x) => x.key === stopWhen))}` : ''}
        mode="datetime"
        value={(() => {
          const st = stops.find((x) => x.key === stopWhen);
          const w = st?.planned_arrival ? wallOf(st.planned_arrival, tz) : null;
          return { date: w?.date || start.date || today, time: w?.time || '' };
        })()}
        from={start.date && start.time ? start : undefined}
        today={today}
        tz={tz}
        onDone={(v) => {
          const key = stopWhen;
          setStopWhen(null);
          if (!key || !v.date || !v.time) return;
          const iso = zonedWallTimeToUtcIso(v.date, v.time, tz);
          setStops((list) => list.map((x) => (x.key === key ? { ...x, planned_arrival: iso, timeSet: true } : x)));
        }}
        onClose={() => setStopWhen(null)}
      />
      <WhenSheet
        visible={when === 'start'}
        title="Pickup"
        mode="datetime"
        value={{ date: start.date || today, time: start.time }}
        today={today}
        tz={tz}
        onDone={(v) => { moveStart(v); clear('schedule'); setWhen(null); }}
        onClose={() => setWhen(null)}
      />
      <WhenSheet
        visible={when === 'end'}
        title="Delivery"
        mode="datetime"
        value={{ date: end.date || start.date || today, time: end.time }}
        from={start.date && start.time ? start : undefined}
        today={today}
        tz={tz}
        onDone={(v) => { setEnd(v); setEndTouched(true); clear('schedule'); setWhen(null); }}
        onClose={() => setWhen(null)}
      />
      <TransitSheet
        visible={transitPicker}
        value={transitMin}
        arrivalText={(m) => (startMs != null ? `Delivery ${whenText(wallOf(new Date(startMs + m * 60000).toISOString(), tz))}` : '')}
        onDone={(m) => {
          if (startMs != null) {
            setEnd(wallOf(new Date(startMs + m * 60000).toISOString(), tz));
            setEndTouched(true);
            clear('schedule');
          }
          setTransitPicker(false);
        }}
        onClose={() => setTransitPicker(false)}
      />
      <TransitSheet
        visible={ttLeg != null}
        title={ttLegs.length > 1 ? `Transit time · ${ttLeg ? 'way back' : 'way out'}` : 'Transit time'}
        value={ttLegs.find((L) => L.leg === ttLeg)?.ttMin ?? null}
        arrivalText={() => 'The driver’s real times stay as they are; on time / late is judged again.'}
        onDone={(m) => { const leg = ttLeg; setTtLeg(null); if (leg != null) void saveTT(leg, m); }}
        onClose={() => setTtLeg(null)}
      />
      <PickerSheet
        visible={!!stopPicker}
        title={picked ? stopLabel(stops.indexOf(picked)) : 'Place'}
        options={locations.map((l) => ({ value: l.id, label: niceName(l.name), sub: [l.city, l.address].filter(Boolean).join(' · ') || undefined }))}
        value={picked?.locationId}
        onSelect={(value) => {
          const loc = locations.find((l) => l.id === value);
          if (stopPicker && loc) placeStop(stopPicker, { locationId: loc.id, name: loc.name, lat: loc.lat ?? null, lng: loc.lng ?? null });
        }}
        onCreate={(text) => { if (stopPicker) placeStop(stopPicker, { locationId: null, name: text, lat: null, lng: null }); }}
        createLabel="Use"
        onClose={() => setStopPicker(null)}
        searchPlaceholder="Search or type a new place"
        emptyText="No saved places for this customer — type a name to add one"
      />
    </KeyboardAvoidingView>
  );
}

function statusWord(status: string): string {
  switch (status) {
    case 'Loading': return 'loading';
    case 'InTransit': return 'on the road';
    case 'Delayed': return 'on the road (delayed)';
    case 'Completed': return 'delivered';
    case 'Invoiced': return 'invoiced';
    case 'Cancelled': return 'cancelled';
    default: return status.toLowerCase();
  }
}

/** Why a price field can't be typed in, in the operator's words. */
function priceNotes(o: { status: string; payoutOpen: boolean; thirdParty: boolean; hasCoDriver: boolean }): string[] {
  const out: string[] = [];
  if (['Invoiced', 'Cancelled'].includes(o.status)) return [`The price is locked because this trip is ${statusWord(o.status)}.`];
  if (o.thirdParty) out.push('3rd party trip: the carrier’s cost is set when the trip is created.');
  else if (o.hasCoDriver) out.push('This trip has a co-driver, so the payout split is changed on the web dashboard.');
  return out;
}

function LockNote({ text }: { text: string }) {
  return (
    <View style={s.lock}>
      <Lock size={15} color="#854F0B" />
      <Text style={s.lockText}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  off: { opacity: 0.6 },
  error: { fontSize: 12, color: Colors.error, marginTop: -4 },
  stopTime: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, backgroundColor: Colors.gray100 },
  stopTimeMissing: { backgroundColor: '#FEF0C7' },
  stopTimeText: { fontSize: 12, fontWeight: '600', color: Colors.gray600 },
  editBtn: { height: 30, borderRadius: 9, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 1, borderColor: Colors.gray200, backgroundColor: Colors.white },
  editBtnText: { fontSize: 12.5, fontWeight: '700', color: Colors.charcoal },
  lofRow: { flexDirection: 'row', gap: 6, marginTop: 6 },
  lofBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: Colors.gray200, backgroundColor: '#fff' },
  lofLoad: { borderColor: '#1D4ED8', backgroundColor: '#EFF4FF' },
  lofOff: { borderColor: '#7A2E0E', backgroundColor: '#FEF0E7' },
  lofText: { fontSize: 12.5, fontWeight: '700', color: Colors.gray500 },
  hint: { fontSize: 12, color: Colors.gray500 },
  typeRow: { flexDirection: 'row', gap: 10 },
  typeBtn: { flex: 1, borderRadius: 12, borderWidth: 1, borderColor: Colors.gray200, backgroundColor: Colors.white, paddingHorizontal: 12, paddingVertical: 9 },
  typeOn: { borderWidth: 1.5, borderColor: '#7C5CD6', backgroundColor: '#F5F2FD' },
  typeText: { fontSize: 14.5, fontWeight: '700', color: Colors.charcoal },
  typeSub: { fontSize: 12, color: Colors.gray500, marginTop: 1 },
  kindRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#EFF6FF', borderRadius: 12, padding: 10, marginBottom: 10 },
  kindText: { flex: 1, fontSize: 12.5, color: '#1E3A8A' },
  kindBtn: { backgroundColor: '#2563EB', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  kindBtnText: { color: '#fff', fontWeight: '700', fontSize: 12.5 },
  lock: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFFBF2', borderWidth: 1, borderColor: '#FAC775', borderRadius: 14, padding: 12 },
  lockText: { flex: 1, fontSize: 13, color: '#854F0B', fontWeight: '500' },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  noteText: { flex: 1, fontSize: 12, color: Colors.gray500 },
  stopRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  rail: { width: 14, alignItems: 'center', paddingTop: 20 },
  pin: { width: 12, height: 12, borderRadius: 6, borderWidth: 2.5, borderColor: Colors.charcoal, backgroundColor: Colors.white },
  pinEnd: { backgroundColor: Colors.charcoal },
  pinMid: { width: 8, height: 8, borderRadius: 4, borderWidth: 0, backgroundColor: Colors.gray400, marginTop: 2 },
  railLine: { flex: 1, width: 1.5, backgroundColor: Colors.gray300, marginTop: 4, marginBottom: -24 },
  stopBox: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, borderRadius: 12, borderWidth: 1,
    borderColor: Colors.gray200, backgroundColor: Colors.white, paddingHorizontal: 12, paddingVertical: 8,
  },
  stopCap: { fontSize: 11, fontWeight: '600', color: Colors.gray500 },
  stopName: { fontSize: 15, fontWeight: '600', color: Colors.charcoal, marginTop: 1 },
  grip: { width: 30, alignItems: 'center', justifyContent: 'center' },
  addStop: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 42, borderRadius: 12,
    borderWidth: 1, borderColor: Colors.gray200, borderStyle: 'dashed', backgroundColor: Colors.gray50,
  },
  addStopText: { fontSize: 13, fontWeight: '600', color: Colors.charcoal },
});
