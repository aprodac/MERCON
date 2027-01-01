/**
 * Route: /trip-details?id= — one trip for an operator.
 *
 * Map on top (MapLibre; a running trip opens full screen in the live view,
 * /trip-live, others in a plain full-screen map), then who / where / status,
 * then three tabs:
 *   Updates — WhatsApp first: quick sends and the driver's photos, each with Send.
 *   Stops   — every stop with times, lateness, delays and screenshots to check.
 *   Details — pre-trip checks or trip summary, truck & driver, financials, paperwork.
 * The next status step, WhatsApp and "more" stay pinned at the bottom.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView, RefreshControl, ActivityIndicator, Alert, Modal, Linking, StatusBar,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, CalendarClock, Check, ChevronRight, CircleCheckBig, LayoutList, Lock, Maximize2, MessageCircle, MoreHorizontal, Navigation, Phone, Route, Send, X, type LucideIcon } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { chooseMedia } from '@mercon/mobile-shared/lib/camera';
import { DelaySheet } from './components/DelaySheet';
import { PartnerCard } from './components/PartnerCard';
import {
  invalidateOperatorTrips, needsSending, operatorService, type DriverUpdate, type OperatorDriver, type OperatorTripDocument, type OperatorVehicle, type TripDocKind, type TruckChangeTrips,
} from '../../../lib/operator';
import { PickerSheet, niceName, type PickerOption } from '../create/components/ui';
import { fmtClash } from '../create/assignModel';
import { HelpDot } from '@/features/help/HelpDot';
import { useTourPart } from '@/features/help/tourParts';
import { useTripDetails } from './useTripDetails';
import { ago, canChangeAssignment, canTakeDriverOff, hasTruck, digits, distanceFromStop, makeFormatters, mapsLink, metersText, minutesText, finishedBar, nextActionFor, photoPinsForStop, sendStatus, shownStops, sortedStops, stopName, updateForLogEntry, liveArrivalOf, mapStatusOf, updateTitle, type PhotoPin, type QuickKind, type Stop } from './tripDetailsModel';
import { needsPin } from './components/StopsTab';
import { TripMap } from './components/TripMap';
import { TripHeader } from './components/TripHeader';
import { StopsTab } from './components/StopsTab';
import { DetailsTab } from './components/DetailsTab';
import { ShareSheet, type ShareTarget } from './components/ShareSheet';
import { MediaViewer, type ViewerItem } from './components/MediaViewer';
import { DocumentViewer, type ViewerDocument } from '@/features/documents/DocumentViewer';
import { assignState, isRunning } from './assignOption';
import { askRemoveStop } from './removeStop';
import { DriverLog, LogStopSheet, driverLogOf, type LogEntry } from './components/DriverLog';
import { DutyTimeline, dutyOf } from './components/DutyTimeline';
import { EndTimeSheet } from './components/EndTimeSheet';
import { TransitMeter } from './components/TransitMeter';
import { TripTimesSheet, pendingTimeCheck } from './components/TripTimesSheet';
import { tripLogEntryId, truckChangeChoices, updateHeadline, usesTripLog } from '@mercon/shared-types';
import { PinSheet } from './components/PinSheet';
import { ActivitySheet, ChargesSheet, MoreSheet, UploadSheet } from './components/Sheets';
import { StepBackSheet } from './components/StepBackSheet';
import { RentTruckSheet } from './components/RentTruckSheet';
import { ACTION, INK, MUTED, PAGE, WA, WA_INK, WA_LIGHT, tap } from './components/parts';
import { askDeleteTrip, canDeleteTrip } from '../edit/movePlan';
import { shareTextToWhatsApp } from '../../dashboard/components/ActiveTripsSection';
import { groupsOf, nextTripAfter } from '../../dashboard/timeChecks/timeChecksModel';

/** Under the More sheet's tracking row: has the customer looked at it? */
function trackingSub(opens: number, last: string | null): string {
  return opens > 0 && last ? `Customer opened it ${opens}× · ${ago(last)}` : 'Not opened yet · send, open or replace';
}

type Tab = 'stops' | 'details';
/** The picker's "No driver" row. */
const NO_DRIVER = 'none';
const RENT_TRUCK = 'rent-truck';
const MAP_H = 320;

export default function TripDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const backPart = useTourPart('trip-back');
  const morePart = useTourPart('trip-more');
  const nextPart = useTourPart('trip-next');
  // Links from the home's "Needs action" cards can open a tab, a message or a picker straight away;
  // a driver's update (push or Activity) opens on its stop (`stop`) or on the photos it sent (`photo`).
  const params = useLocalSearchParams<{ id: string; tab?: string; share?: string; update?: string; assign?: string; times?: string; stop?: string; photo?: string; from?: string }>();
  const { id } = params;
  /** Change truck → "Other": opens once the truck list has closed (iOS). */
  const [renting, setRenting] = useState(false);
  const { trip, overview, updates, whatsappApi, tz, phase, remaining, tracking, trackingUrl, refreshTracking, loading, refreshing, error, deleted, refresh, reload } = useTripDetails(id);
  const f = useMemo(() => makeFormatters(tz), [tz]);
  const queryClient = useQueryClient();
  // Opened from Check timestamp: once this trip is all checked, offer the next one (never opened by itself).
  const fromChecks = params.from === 'checks';
  // Opened from Photos to send: after a send, the next set (this trip's, then the next trip's) is one tap away.
  const fromPhotos = params.from === 'photos';
  const [photoSent, setPhotoSent] = useState<string | null>(null);
  const photosQ = useQuery({ queryKey: ['dashboard', 'actions', 'driver-updates'], queryFn: async () => (await operatorService.driverUpdates()).updates ?? [], enabled: fromPhotos, refetchInterval: 60_000 });
  const [lastSaved, setLastSaved] = useState<{ n: number; what: string; removed?: boolean } | null>(null);
  const checksQ = useQuery({ queryKey: ['dashboard', 'actions', 'reviews'], queryFn: () => operatorService.timesToCheck(), enabled: fromChecks, refetchInterval: 60_000 });

  const [tab, setTab] = useState<Tab>(params.tab === 'stops' || params.stop || params.photo ? 'stops' : 'details');
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<ShareTarget | null>(null);
  /**
   * "Send" on a just-checked screenshot: wait for the trip to reload so the message names
   * the stop it was put on ("Loaded at Riyadh"), then open the send sheet for it.
   */
  const [reviewAsk, setReviewAsk] = useState<{ stop: string | null; doc?: string | null; at: number } | null>(null);
  /**
   * Save & send, then the check carries on: once the WhatsApp sheet is closed, the trip's next
   * screenshot still to check opens (Lazin, 21 Nov #10092: "go on to the next one by itself").
   */
  const [resumeAfter, setResumeAfter] = useState<string | null>(null);
  const resumeCheck = () => {
    const after = resumeAfter;
    setResumeAfter(null);
    if (!after || !trip) return;
    const sends = driverLogOf(trip);
    const at = sends.findIndex((e) => e.id === after);
    const open = (e: LogEntry) => e.id !== after && (!e.stop_id || e.docs.some((d) => d.status !== 'Verified'));
    const next = sends.slice(at + 1).find(open) ?? sends.slice(0, Math.max(0, at)).find(open);
    if (next) setTimeout(() => setReviewAsk({ stop: null, doc: next.docs[0]?.id ?? null, at: Date.now() }), 550);
  };
  const [sendEntry, setSendEntry] = useState<{ entry: LogEntry; at: number } | null>(null);
  useEffect(() => {
    if (!sendEntry) return;
    const u = updateForLogEntry(updates, sendEntry.entry);
    // The checked one is on its stop now; a set that never got one opens after a short wait anyway.
    const ready = !!u && (!!u.stop || Date.now() - sendEntry.at > 4000);
    if (!ready && Date.now() - sendEntry.at <= 8000) return;
    // Out of the effect body: the sheet opens once the check sheet has closed.
    const t = setTimeout(() => {
      setSendEntry(null);
      if (u && ready) setShare({ type: 'update', update: u });
      else resumeCheck();
    }, Math.max(250, 550 - (Date.now() - sendEntry.at))); // iOS can't open a sheet while one is still closing
    return () => clearTimeout(t);
  }, [sendEntry, updates]);
  const sendLogEntry = (entry: LogEntry) => {
    setSendEntry({ entry, at: Date.now() });
    setResumeAfter(entry.id);
    reload();
  };

  const [viewer, setViewer] = useState<{ items: ViewerItem[]; index: number; title: string; update?: DriverUpdate } | null>(null);
  /** Trip paperwork (PDFs and photos) in the in-app document viewer. */
  const [paperView, setPaperView] = useState<{ docs: ViewerDocument[]; index: number } | null>(null);
  const [checkingTimes, setCheckingTimes] = useState(false);
  const [timesStop, setTimesStop] = useState<string | null>(null);
  /** Notify about a delay: the share sheet opens once the reason sheet closes. */
  const [delayThenNotify, setDelayThenNotify] = useState(false);
  /** The stop whose delay reason the office is writing. */
  const [delayStop, setDelayStop] = useState<Stop | null>(null);
  // One upload at a time: a second tap while the picker / upload is busy sent the same photo twice
  // (TestFlight 12 Nov: "I uploaded 1 picture from my gallery, it came as two").
  const uploadBusy = useRef(false);
  const [logEntry, setLogEntry] = useState<LogEntry | null>(null);
  // A 10 / 12 hours duty shows its timeline; its stop list (made from the screenshots) folds away.
  const [dutyReview, setDutyReview] = useState(false);
  // Customer-app trips check their screenshots in one flow (DutyTimeline) — "Check times" from a stop or photo opens it there.
  // Confirm delivery / change a finished trip's end: asks when it ended (TestFlight 4 Nov, TRP-0136).
  const [endSheet, setEndSheet] = useState<'confirm' | 'edit' | null>(null);
  /** A photo being moved to another stop (the stop picker is open). */
  const [moving, setMoving] = useState<{ docId: string; fromStopId: string | null } | null>(null);
  const [pinTarget, setPinTarget] = useState<{ stop: Stop; label: string; photoPins?: PhotoPin[]; preselect?: string | null } | null>(null);
  const [sheet, setSheet] = useState<'more' | 'upload' | 'activity' | 'charges' | 'stepback' | null>(null);
  const [fullMap, setFullMap] = useState(false);
  /** Another truck is picked: from which trip does it count? */
  const [truckFrom, setTruckFrom] = useState<{ truck: string; trips: TruckChangeTrips } | null>(null);
  const [picker, setPicker] = useState<{ kind: 'driver' | 'truck'; drivers?: OperatorDriver[]; vehicles?: OperatorVehicle[] } | null>(null);
  // Trucks / drivers already on another open trip over this trip's hours: shown "Booked on …"
  // and not pickable in the picker (the server refuses a double booking, as on Create).
  const [booked, setBooked] = useState<Map<string, { ref: string | null; start: string }>>(new Map());
  const loadBookings = useCallback(async () => {
    if (!trip?.planned_start || trip.is_third_party) { setBooked(new Map()); return; }
    const HOUR = 3_600_000;
    const start = Date.parse(trip.planned_start);
    const end = trip.planned_end ? Date.parse(trip.planned_end) : start + 4 * HOUR;
    try {
      const trips = await operatorService.openTripsBetween(new Date(start - 3 * 24 * HOUR).toISOString(), new Date(end).toISOString());
      const m = new Map<string, { ref: string | null; start: string }>();
      for (const t of trips) {
        if (t.id === trip.id || !t.planned_start || t.is_third_party) continue;
        const ts = Date.parse(t.planned_start);
        const te = t.planned_end ? Date.parse(t.planned_end) : ts + 4 * HOUR;
        if (!(ts < end && te > start)) continue;
        const hit = { ref: t.ref_id ?? null, start: t.planned_start };
        const ids = [t.vehicle?.id && `v:${t.vehicle.id}`, t.driver?.id && `d:${t.driver.id}`, (t as any).co_driver_id && `d:${(t as any).co_driver_id}`];
        for (const k of ids) if (k && !m.has(k)) m.set(k, hit);
      }
      setBooked(m);
    } catch {
      setBooked(new Map());
    }
  }, [trip]);
  const loadBookingsRef = useRef(loadBookings);
  useEffect(() => { loadBookingsRef.current = loadBookings; });
  const [uploading, setUploading] = useState(false);
  // Past the map, a solid top bar takes over so content doesn't slide under the clock and the Back button.
  const [pastMap, setPastMap] = useState(false);

  // Once the trip is here: open what the link asked for (only once).
  const [linkDone, setLinkDone] = useState(false);
  if (trip && !linkDone) {
    setLinkDone(true);
    // Notify about a delay: the reason first when none is logged yet, then the message with it filled in
    // (UI/UX plan phase 2 — it opened with "Reason: [reason]" to type by hand).
    const sorted = sortedStops(trip);
    // The reason goes on the last stop the truck reached: the API takes a delay reason only on a stop
    // with an arrival (NOT_ARRIVED otherwise). No stop reached yet: straight to the message.
    const lateStop = [...sorted].reverse().find((st) => !!st.actual_arrival) ?? null;
    if (params.share === 'delay' && lateStop && !sorted.some((st) => st.delay_reason || st.delay_note)) {
      setDelayThenNotify(true);
      setDelayStop(lateStop);
    } else if (params.share === 'delay' || params.share === 'status' || params.share === 'assignment') setShare({ type: 'quick', kind: params.share });
    // Customer-app trips (duty or not) check their screenshots one by one (DutyTimeline), owner 4 Nov.
    // From a set card's "No time: <stop>": the stop times, to fill the gap in.
    if (params.times === 'missing') setCheckingTimes(true);
    if (params.times === '1') {
      // A screenshot to check that isn't one of the driver's sends (an older build's step photos)
      // has no place in the one-by-one flow — it opened on nothing (TestFlight 8 Nov: "showing as
      // notifications but inside not able to check"). Those are checked stop by stop instead.
      const logTodo = driverLogOf(trip).some((e) => !e.stop_id || e.docs.some((d) => d.status !== 'Verified'));
      const looseTodo = (trip.documents ?? []).some((d) => pendingTimeCheck(d) && !tripLogEntryId(d));
      // Our own customers' trips (Shipa, Horizon…) run on the trip log too and check their photos the same
      // way — they opened on nothing before (Lazin #9630: "time of other company not saving").
      if ((dutyOf(trip) || trip.driver_workflow === 'EXTERNAL_APP' || usesTripLog(trip)) && (logTodo || !looseTodo)) setDutyReview(true);
      else if (looseTodo) setCheckingTimes(true);
      else if (!driverLogOf(trip).some((e) => !e.stop_id)) setCheckingTimes(true);
    }
  }
  // `share=update&update=<key>` (Notifications → From drivers → Send): open the share sheet on that
  // photo set once the trip's updates have arrived (they load after the trip itself).
  const [updateLinkDone, setUpdateLinkDone] = useState(false);
  if (params.share === 'update' && params.update && !updateLinkDone && trip) {
    const u = updates.find((x) => x.key === params.update);
    if (u) {
      setUpdateLinkDone(true);
      setShare({ type: 'update', update: u });
    }
  }
  // `stop=<id>`: scroll the Stops tab to that stop and tint it for a few seconds.
  const scrollRef = useRef<ScrollView>(null);
  const tabBodyY = useRef(0);
  /** Customer-app trips: where the stop list sits inside the tab (it is inside the one Stops card). */
  const stopsBaseY = useRef(0);
  const [focusStop, setFocusStop] = useState<string | null>(params.stop ?? null);
  // The stop to scroll to once it is laid out: the one in the link, or a pin tapped on the map.
  const pendingStop = useRef<string | null>(params.stop ?? null);
  const stopY = useRef<Record<string, number>>({});
  const scrollToStop = useCallback((y: number) => {
    // After this frame, so the tab body's own position is known too.
    setTimeout(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, tabBodyY.current + stopsBaseY.current + y - insets.top - 80), animated: true });
    }, 150);
  }, [insets.top]);
  const onStopLayout = useCallback((stopId: string, y: number) => {
    stopY.current[stopId] = y;
    if (stopId !== pendingStop.current) return;
    pendingStop.current = null;
    scrollToStop(y);
    setTimeout(() => setFocusStop((f) => (f === stopId ? null : f)), 4000);
  }, [scrollToStop]);
  /** A pin tapped on the map: that stop, open and highlighted, in the Stops tab. */
  const openStopFromMap = useCallback((stopId: string) => {
    setFullMap(false);
    setTab('stops');
    setFocusStop(stopId);
    const y = stopY.current[stopId];
    if (y != null) {
      scrollToStop(y);
      setTimeout(() => setFocusStop((f) => (f === stopId ? null : f)), 4000);
    } else pendingStop.current = stopId; // laid out once the tab opens
  }, [scrollToStop]);
  // `photo=<document id>`: open the viewer on the photo set holding it once the trip's
  // updates arrive. Photos older than the updates window stay on the stop instead.
  const [photoLinkDone, setPhotoLinkDone] = useState(false);
  const assignKind = params.assign === 'driver' || params.assign === 'truck' ? params.assign : null;
  const tripLoaded = !!trip;
  useEffect(() => {
    if (!tripLoaded || !assignKind) return;
    let live = true;
    (assignKind === 'driver' ? operatorService.driversToAssign() : operatorService.vehiclesToAssign())
      .then((list) => {
        if (!live) return;
        setPicker(assignKind === 'driver' ? { kind: 'driver', drivers: list as OperatorDriver[] } : { kind: 'truck', vehicles: list as OperatorVehicle[] });
        void loadBookingsRef.current();
      })
      .catch(() => {});
    return () => { live = false; };
  }, [tripLoaded, assignKind]);

  // Back from the link's page: it may have been replaced or turned off there.
  const linkManaged = useRef(false);
  const refreshTrackingRef = useRef(refreshTracking);
  useEffect(() => { refreshTrackingRef.current = refreshTracking; });
  useFocusEffect(useCallback(() => {
    if (linkManaged.current) {
      linkManaged.current = false;
      refreshTrackingRef.current();
    }
  }, []));

  if (loading && !trip) {
    return (
      <View style={[s.center, { backgroundColor: PAGE }]}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }
  if (!trip || !phase) {
    return (
      <View style={[s.center, { backgroundColor: PAGE, padding: 24 }]}>
        <Text style={s.errTitle}>{deleted ? 'This trip was deleted' : 'Couldn’t open this trip'}</Text>
        <Text style={s.errText}>{error ?? 'Trip not found'}</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
          <TouchableOpacity style={s.errBtn} onPress={() => router.back()}><Text style={s.errBtnText}>Go back</Text></TouchableOpacity>
          {deleted ? null : <TouchableOpacity style={[s.errBtn, { backgroundColor: ACTION }]} onPress={refresh}><Text style={[s.errBtnText, { color: Colors.white }]}>Retry</Text></TouchableOpacity>}
        </View>
      </View>
    );
  }

  const stops = sortedStops(trip);
  // A duty's map leaves out its booked Riyadh → Riyadh pins once real stops exist (shownStops).
  const mapStops = shownStops(trip);
  const next = nextActionFor(trip.status);
  const finished = finishedBar(trip, f);
  // Not started yet and planned for a later day: the status buttons wait for that day
  // (a trip booked for the 28th must not be marked loaded today by mistake).
  const startDay = trip.planned_start ? f.dayKey(trip.planned_start) : null;
  const notYet = !!next && (trip.status === 'Scheduled' || trip.status === 'Loading') && !!startDay && startDay > f.dayKey(new Date().toISOString());
  const position = overview?.unit?.position ? { lat: overview.unit.position.lat, lng: overview.unit.position.lng } : null;
  const mapStatus = mapStatusOf(trip, overview?.unit?.position ?? null, phase, remaining, f);
  const gps = overview?.unit?.position;
  const liveArrival = phase === 'active' ? liveArrivalOf(trip, gps, remaining) : null;
  const liveView = phase === 'active' && !!gps;
  // The driver has progress the office can take back (not before Start, not once invoiced / cancelled).
  const canStepBack = !!trip && (
    ['Loading', 'InTransit', 'Delayed', 'Completed'].includes(trip.status)
    || (trip.status === 'Scheduled' && !!trip.driver_workflow_state && trip.driver_workflow_state !== 'ASSIGNED')
  );

  // ── Actions ────────────────────────────────────────────────────────────────
  const advance = () => {
    if (!next) return;
    if (trip.status === 'InTransit' || trip.status === 'Delayed') {
      // Last chance to say which truck it was (TestFlight 31 Dec, TRP-0807: "ask final confirmation").
      if (!hasTruck(trip)) {
        Alert.alert('No truck on this trip', 'Add the truck it ran in before you confirm the delivery? You can also add it later.', [
          { text: 'Add truck', onPress: () => { void openChange('truck'); } },
          { text: 'Confirm without a truck', onPress: () => setEndSheet('confirm') },
          { text: 'Not yet', style: 'cancel' },
        ]);
      } else setEndSheet('confirm');
      return;
    }
    const run = async () => {
      setBusy(true);
      try {
        await next.run(trip.id);
        reload();
      } catch (e) {
        Alert.alert('Could not update the trip', getApiErrorMessage(e));
      } finally {
        setBusy(false);
      }
    };
    if (next.confirm) Alert.alert(next.confirm.title, next.confirm.message, [{ text: 'Not yet', style: 'cancel' }, { text: 'Confirm', onPress: run }]);
    else run();
  };

  // Delete: a trip made by mistake (a month plan's other not-started trips can go with it).
  const deleteTrip = () => askDeleteTrip(trip, {
    busy: setBusy,
    deleted: () => {
      invalidateOperatorTrips();
      queryClient.invalidateQueries({ queryKey: ['trips'] });
      router.back();
    },
  });

  const cancelTrip = () => {
    Alert.alert('Cancel this trip?', 'The driver and truck are freed. This cannot be undone.', [
      { text: 'Keep trip', style: 'cancel' },
      {
        text: 'Cancel trip',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await operatorService.updateTripStatus(trip.id, 'Cancelled');
            reload();
          } catch (e) {
            Alert.alert('Could not cancel', getApiErrorMessage(e));
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const openChange = async (kind: 'driver' | 'truck') => {
    try {
      if (kind === 'driver') setPicker({ kind, drivers: await operatorService.driversToAssign() });
      else setPicker({ kind, vehicles: await operatorService.vehiclesToAssign() });
      void loadBookings();
    } catch (e) {
      Alert.alert(kind === 'driver' ? 'Could not load drivers' : 'Could not load trucks', getApiErrorMessage(e));
    }
  };

  const applyChange = async (value: string, withDriver?: string) => {
    if (!picker) return;
    setBusy(true);
    try {
      // A trip booked with "Assign later" has no driver to replace: assign one
      // (replace-driver answered "This trip has no driver yet" — TestFlight feedback).
      if (picker.kind === 'driver') {
        if (value === NO_DRIVER) await operatorService.unassignDriver(trip.id);
        else if (trip.driver) await operatorService.replaceDriver(trip.id, value);
        else await operatorService.assignTrip(trip.id, { driver_id: value });
      } else if (withDriver) await operatorService.assignTrip(trip.id, { vehicle_id: value, driver_id: withDriver });
      else await operatorService.replaceVehicle(trip.id, value);
      reload();
    } catch (e) {
      Alert.alert(picker.kind === 'driver' ? 'Could not assign the driver' : 'Could not assign the truck', getApiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  /** The truck may have been swapped a trip or two ago and only be entered now: ask from which trip. */
  const pickTruck = async (value: string) => {
    if (trip.driver && trip.vehicle && value !== trip.vehicle.id) {
      setBusy(true);
      try {
        // The truck list needs a moment to close: iOS doesn't open a second sheet over a closing one.
        const [trips] = await Promise.all([operatorService.truckChangeTrips(trip.id), new Promise((done) => setTimeout(done, 400))]);
        if (trips.earlier.length) { setTruckFrom({ truck: value, trips }); return; }
      } catch (e) {
        Alert.alert('Could not check the earlier trips', getApiErrorMessage(e));
        return;
      } finally {
        setBusy(false);
      }
    }
    await applyChange(value);
  };
  const applyTruckFrom = async (fromTripId: string) => {
    if (!truckFrom) return;
    setBusy(true);
    try {
      if (fromTripId) await operatorService.changeTruckFrom(trip.id, truckFrom.truck, fromTripId);
      else await operatorService.replaceVehicle(trip.id, truckFrom.truck);
      invalidateOperatorTrips();
      reload();
    } catch (e) {
      Alert.alert('Could not change the truck', getApiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  /** A truck picked for a trip with no driver: offer the truck's own driver too. */
  const pickValue = (value: string) => {
    if (value === RENT_TRUCK) { setTimeout(() => setRenting(true), 400); return; }
    if (value === NO_DRIVER) {
      Alert.alert('No driver?', `${niceName(`${trip.driver?.first_name ?? ''} ${trip.driver?.last_name ?? ''}`)} is taken off this trip. You can assign a driver later.`, [
        { text: 'Keep', style: 'cancel' },
        { text: 'No driver', style: 'destructive', onPress: () => applyChange(value) },
      ]);
      return;
    }
    const truck = picker?.kind === 'truck' ? picker.vehicles?.find((v) => v.id === value) : null;
    const usual = truck?.assignedDriver;
    if (picker?.kind === 'truck' && !trip.driver && canChangeAssignment(trip) && usual?.id) {
      const name = niceName(`${usual.first_name} ${usual.last_name}`);
      Alert.alert('Add the driver too?', `${name} drives ${truck!.plate_number}. Assign them to this trip as well?`, [
        { text: 'Truck only', onPress: () => applyChange(value) },
        { text: `Add ${name}`, onPress: () => applyChange(value, usual.id) },
      ]);
      return;
    }
    if (picker?.kind === 'truck') void pickTruck(value);
    else void applyChange(value);
  };

  const upload = async (kind: TripDocKind) => {
    try {
      const media = await chooseMedia();
      if (!media) return;
      setUploading(true);
      await operatorService.uploadTripDocument(trip.id, { uri: media.uri, name: media.fileName ?? undefined, mimeType: media.mimeType }, kind);
      reload();
    } catch (e) {
      Alert.alert('Upload failed', getApiErrorMessage(e));
    } finally {
      setUploading(false);
    }
  };


  // A photo, screenshot or video the office adds at one stop (TestFlight 19 Oct: "option to add photo,
  // screenshot and video by the operator") — filed under that stop like the driver's own.
  const uploadAtStop = async (st: { id: string; stop_type: string; leg_index?: number | null }) => {
    if (uploadBusy.current) return;
    uploadBusy.current = true;
    try {
      const media = await chooseMedia();
      if (!media) return;
      setUploading(true);
      const drop = /drop|deliver/i.test(st.stop_type);
      const operation = drop ? 'delivery' : (st.leg_index ?? 0) === 1 ? 'return_loading' : /pick/i.test(st.stop_type) ? 'pickup' : 'intermediate';
      await operatorService.uploadTripDocument(trip!.id, { uri: media.uri, name: media.fileName ?? undefined, mimeType: media.mimeType }, drop ? 'POD' : 'Waybill', { stopId: st.id, operation });
      reload();
    } catch (e) {
      Alert.alert('Upload failed', getApiErrorMessage(e));
    } finally {
      setUploading(false);
      uploadBusy.current = false; // or the button does nothing after the first photo
    }
  };

  // Undo the "remove photos" of a step-back.
  const undoStepBack = () => {
    Alert.alert('Undo the take-back?', 'The trip goes back to where it was before, with the same times and photos. The driver gets a notification.', [
      { text: 'Not now', style: 'cancel' },
      {
        text: 'Undo', onPress: async () => {
          try {
            const r = await operatorService.undoStepBack(trip!.id);
            Alert.alert('Take-back undone', `Now at: ${r.to.label}.`);
            reload();
          } catch (e) {
            Alert.alert('Could not undo', getApiErrorMessage(e));
          }
        },
      },
    ]);
  };

  const restorePhotos = (removedAt: string) => {
    Alert.alert('Restore the photos?', 'They go back onto the stops they were on before.', [
      { text: 'Not now', style: 'cancel' },
      {
        text: 'Restore', onPress: async () => {
          try {
            const n = await operatorService.restoreStepBackPhotos(trip!.id, removedAt);
            Alert.alert('Photos restored', `${n} photo${n === 1 ? '' : 's'} back on the trip.`);
            reload();
          } catch (e) {
            Alert.alert('Could not restore', getApiErrorMessage(e));
          }
        },
      },
    ]);
  };

  // Set pin for a stop, offering the driver's geotagged photos there as the pin.
  const openPin = (st: Stop, preselect: string | null = null) =>
    setPinTarget({ stop: st, label: stopName(st, stops.indexOf(st)), photoPins: photoPinsForStop(updates, st.id), preselect });

  // TestFlight 24 Oct: a photo the driver sent by mistake (a trial) can be deleted — after asking.
  const deletePhoto = (docId: string) => {
    Alert.alert('Delete this photo?', 'It is taken off the trip and goes to Recently deleted, where it can be restored. Stop times already saved stay as they are.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: async () => {
          try {
            await operatorService.deleteTripPhoto(trip!.id, docId);
            setViewer(null);
            reload();
          } catch (e) {
            Alert.alert('Could not delete', getApiErrorMessage(e));
          }
        },
      },
    ]);
  };

  // TestFlight 25 Oct: a screenshot sent at the wrong stop ("Riyadh reached" sent as Al Bahah) can be moved.
  const movePhoto = async (stopId: string) => {
    const m = moving;
    setMoving(null);
    if (!m) return;
    try {
      await operatorService.moveTripPhoto(trip!.id, m.docId, stopId);
      const st = stops.find((x) => x.id === stopId);
      Alert.alert('Photo moved', `It is now on ${st ? stopName(st, stops.indexOf(st)) : 'that stop'}. If the driver's steps went too far, take them back with "Driver's steps", then check the times.`);
      reload();
    } catch (e) {
      Alert.alert('Could not move', getApiErrorMessage(e));
    }
  };
  const askMove = (docId: string, fromStopId: string | null) => { setViewer(null); setTimeout(() => setMoving({ docId, fromStopId }), 300); };

  // Every trip on the trip log checks its sends in one flow — customer-app screenshots (JD, iMile) and our
  // own customers' photos (Shipa, Horizon…) alike, with Save & send (Lazin #9344 / #9848, 17 Nov).
  const checkFlow = trip.driver_workflow === 'EXTERNAL_APP' || usesTripLog(trip);
  /** `docId`: the photo the time was asked from — its own send opens, not the stop's first (TestFlight 12 Nov). */
  /**
   * The one-by-one check only holds the driver's sends. A stop whose photos came another way (the
   * stop's own photos, a moved photo) has nothing there: it opened the trip's first screenshot instead,
   * so the stop could never be checked (TRP-0548, 21 Dec: "always shows the Khamis screenshot").
   * Such a stop gets the stop-times sheet.
   */
  const inCheck = (stopId: string | null, docId: string | null = null) => {
    const log = driverLogOf(trip);
    if (docId) return log.some((e) => e.docs.some((d) => d.id === docId));
    return !stopId || log.some((e) => e.stop_id === stopId);
  };
  const openTimes = (stopId: string | null, docId: string | null = null) => {
    setViewer(null);
    setTimeout(() => {
      if (checkFlow && inCheck(stopId, docId)) { setTab('stops'); setReviewAsk({ stop: stopId, doc: docId, at: Date.now() }); return; }
      setTimesStop(stopId);
      setCheckingTimes(true);
    }, 300);
  };
  const checkTimes = (stopId: string | null | undefined) => {
    // "Edit times" and "Check timestamp" open the same one-by-one check (voice note 23 Dec, TRP-0661: "both should
    // come the same way"). The stop-times sheet is only for a stop, or a trip, with no screenshot in the check.
    if (checkFlow && driverLogOf(trip).length > 0 && inCheck(stopId ?? null)) { setReviewAsk({ stop: stopId ?? null, at: Date.now() }); return; }
    setTimesStop(stopId ?? null);
    setCheckingTimes(true);
  };

  const openPhotos = (u: DriverUpdate, index: number) => {
    const st = stops.find((x) => x.id === u.stop?.id);
    const name = st ? stopName(st, stops.indexOf(st)) : null;
    const items = u.items.map((m) => {
      const away = st && m.gps ? distanceFromStop(st, m.gps) : null;
      const late = m.uploaded_at ? (new Date(m.uploaded_at).getTime() - new Date(m.captured_at).getTime()) / 60000 : 0;
      const facts = [
        `Taken ${f.smart(m.captured_at)}`,
        // Uploaded much later than taken: the phone was offline, or it's an old photo.
        m.uploaded_at && late > 5 ? `uploaded ${f.smart(m.uploaded_at)} (${minutesText(late)} later)` : null,
        !m.gps ? 'no GPS on this photo' : st && needsPin(st) ? `${name}'s pin is approximate` : away != null ? `${metersText(away)} from the ${name} pin` : null,
        m.moved_at ? `moved here by the office ${f.smart(m.moved_at)}` : null,
      ].filter(Boolean).join(' · ');
      // A geotagged photo can fix a guessed pin (or one that's clearly off).
      const canPin = !!st && !!m.gps && m.kind !== 'video' && phase !== 'cancelled' && (needsPin(st) || (away != null && away > 300));
      return {
        id: m.id,
        url: m.url,
        kind: m.kind,
        caption: `${updateTitle(u)} · ${f.smart(m.captured_at)}`,
        sent: u.sent_ids.includes(m.id),
        geo: m.gps ? { lat: m.gps.lat, lng: m.gps.lng, captured_at: m.captured_at, place: name, address: st?.location?.city ?? null, customer: trip.customer?.name ?? null } : null,
        info: facts,
        // Times are edited from the photo itself (TestFlight 25 Oct): a stop's own times,
        // or — on a customer-app trip — Check times for the whole trip.
        timeAction: st && (st.actual_arrival || checkFlow) ? {
          label: st.actual_arrival ? `Edit ${name}'s time` : `Set ${name}'s time`,
          short: st.actual_arrival ? 'Edit time' : 'Set time',
          onPress: () => openTimes(st.id, m.id),
        } : checkFlow ? { label: 'Check times', onPress: () => openTimes(null, m.id) } : null,
        deleteAction: { onPress: () => deletePhoto(m.id) },
        moveAction: stops.length > 1 ? { onPress: () => askMove(m.id, st?.id ?? null) } : null,
        pinAction: canPin ? {
          label: needsPin(st!) ? `Use as ${name}'s pin` : `Move ${name}'s pin here`,
          short: needsPin(st!) ? 'Set as pin' : 'Pin here',
          onPress: () => { setViewer(null); setTimeout(() => openPin(st!, m.id), 300); },
        } : null,
      };
    });
    if (items.length) setViewer({ title: st ? stopName(st, stops.indexOf(st)) : updateTitle(u), index, items, update: u });
  };

  const openDoc = (d: OperatorTripDocument, all: OperatorTripDocument[]) => {
    const list = all.filter((x) => !!x.file_url);
    const docs: ViewerDocument[] = list.map((x) => ({
      id: x.id,
      url: x.file_url,
      mime: x.mime_type,
      title: x.documentType?.name || x.title || x.doc_type || 'Document',
      subtitle: [trip?.ref_id, f.date(x.createdAt)].filter(Boolean).join(' · '),
    }));
    const index = list.findIndex((x) => x.id === d.id);
    if (index >= 0) setPaperView({ docs, index });
  };

  if (params.photo && !photoLinkDone) {
    const u = updates.find((x) => x.items.some((m) => m.id === params.photo));
    if (u) {
      setPhotoLinkDone(true);
      openPhotos(u, Math.max(0, u.items.findIndex((m) => m.id === params.photo)));
    }
  }

  const quick = (kind: QuickKind) => setShare({ type: 'quick', kind });

  // Check timestamp: this trip's sends still to check, and the trip to offer next once it's done.
  const sends = driverLogOf(trip);
  const openSends = sends.filter((e) => !e.stop_id || e.docs.some((d) => d.status !== 'Verified'));
  const looseLeft = (trip.documents ?? []).filter((d) => pendingTimeCheck(d) && !tripLogEntryId(d)).length;
  const leftHere = openSends.length + looseLeft;
  const nextCheck = fromChecks ? nextTripAfter(groupsOf(checksQ.data ?? []), trip.id, checksQ.dataUpdatedAt) : null;
  /** The next one to check on this trip, one tap away at the bottom — he taps it, it never opens by itself. */
  const checkNextHere = () => {
    tap();
    const e = openSends[0];
    if (e && checkFlow) { setTab('stops'); setReviewAsk({ stop: null, doc: e.docs[0]?.id ?? null, at: Date.now() }); return; }
    setTimesStop(null);
    setCheckingTimes(true);
  };
  const nextNo = openSends[0] ? sends.indexOf(openSends[0]) + 1 : null;
  const workingBar = fromChecks && leftHere > 0 ? (
    <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 12) + 4, flexDirection: 'column', gap: 10 }]}>
      <View style={s.waitRow}>
        {lastSaved ? <CircleCheckBig size={16} color="#15803D" strokeWidth={2.4} /> : null}
        <Text style={[s.waitText, lastSaved ? { color: '#15803D', fontWeight: '800' } : null]} numberOfLines={1}>
          {lastSaved ? (lastSaved.removed ? lastSaved.what : `#${lastSaved.n} saved · ${lastSaved.what}`) : `${sends.length - openSends.length} of ${sends.length || leftHere} checked on ${trip.ref_id ?? 'this trip'}`}
        </Text>
      </View>
      <TouchableOpacity style={[s.primary, { flexGrow: 0, flexShrink: 0, flexBasis: 'auto' }]} onPress={checkNextHere} activeOpacity={0.85} accessibilityRole="button"
        accessibilityLabel={nextNo ? `Check number ${nextNo}, ${leftHere} left on this trip` : `Check the times, ${leftHere} left`}>
        <Text style={s.primaryText} numberOfLines={1}>{nextNo ? `Check #${nextNo} · ${leftHere} left` : `Check times · ${leftHere} left`}</Text>
        <ChevronRight size={18} color={Colors.white} strokeWidth={2.6} />
      </TouchableOpacity>
    </View>
  ) : null;
  // Photos to send: the sets of this trip still to send, else the next trip with one.
  const unsentHere = fromPhotos ? updates.filter((u) => needsSending(u)) : [];
  const nextPhotos = fromPhotos && !unsentHere.length ? (photosQ.data ?? []).find((u) => u.trip.id !== trip.id && needsSending(u)) ?? null : null;
  const photosBar = fromPhotos && !share ? (
    <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 12) + 4, flexDirection: 'column', gap: 10 }]}>
      <View style={s.waitRow}>
        {photoSent ? <CircleCheckBig size={16} color="#15803D" strokeWidth={2.4} /> : null}
        <Text style={[s.waitText, photoSent ? { color: '#15803D', fontWeight: '800' } : null]} numberOfLines={1}>
          {photoSent ? `${photoSent} sent` : unsentHere.length ? `${unsentHere.length} photo set${unsentHere.length === 1 ? '' : 's'} to send on ${trip.ref_id ?? 'this trip'}` : `All photos sent on ${trip.ref_id ?? 'this trip'}`}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TouchableOpacity style={[s.primary, s.primaryQuiet, { flex: 0, minWidth: 76, paddingHorizontal: 18 }]} onPress={() => { tap(); router.back(); }} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Back to Photos to send">
          <Text style={[s.primaryText, { color: INK }]}>List</Text>
        </TouchableOpacity>
        {unsentHere.length ? (
          <TouchableOpacity style={[s.primary, { backgroundColor: WA }]} activeOpacity={0.85} accessibilityRole="button"
            onPress={() => { tap(); setShare({ type: 'update', update: unsentHere[0] }); }}>
            <MessageCircle size={18} color={Colors.white} strokeWidth={2.4} />
            <Text style={s.primaryText} numberOfLines={1}>{`Send · ${updateHeadline(unsentHere[0])}`}</Text>
          </TouchableOpacity>
        ) : nextPhotos ? (
          <TouchableOpacity style={s.primary} activeOpacity={0.85} accessibilityRole="button"
            onPress={() => { tap(); router.replace({ pathname: '/trip-details', params: { id: nextPhotos.trip.id, share: 'update', update: nextPhotos.key, from: 'photos' } }); }}>
            <Text style={s.primaryText} numberOfLines={1}>{`Next: ${[niceName(nextPhotos.customer?.name), nextPhotos.trip.ref_id].filter(Boolean).join(' ')}`}</Text>
            <ChevronRight size={18} color={Colors.white} strokeWidth={2.6} />
          </TouchableOpacity>
        ) : (
          <View style={[s.primary, { backgroundColor: '#E8F5EC' }]}><Text style={[s.primaryText, { color: '#15803D' }]}>Nothing else to send</Text></View>
        )}
      </View>
    </View>
  ) : null;
  const checksBar = fromPhotos ? photosBar : fromChecks && leftHere > 0 ? workingBar : fromChecks && leftHere === 0 ? (
    <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 12) + 4, flexDirection: 'column', gap: 10 }]}>
      <View style={s.waitRow}>
        <CircleCheckBig size={17} color="#15803D" strokeWidth={2.4} />
        <Text style={[s.waitText, { color: '#15803D', fontWeight: '800' }]} numberOfLines={1}>{`All checked on ${trip.ref_id ?? 'this trip'}`}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TouchableOpacity style={[s.primary, s.primaryQuiet, { flex: 0, minWidth: 76, paddingHorizontal: 18 }]} onPress={() => { tap(); router.back(); }} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Back to Check timestamp">
          <Text style={[s.primaryText, { color: INK }]}>List</Text>
        </TouchableOpacity>
        {nextCheck ? (
          <TouchableOpacity style={s.primary} activeOpacity={0.85} accessibilityRole="button"
            accessibilityLabel={`Next trip: ${nextCheck.trip.ref_id ?? ''}, ${nextCheck.count} to check`}
            onPress={() => { tap(); router.replace({ pathname: '/trip-details', params: { id: nextCheck.tripId, tab: 'stops', times: '1', from: 'checks' } }); }}>
            <Text style={s.primaryText} numberOfLines={1}>{`Next: ${[niceName(nextCheck.trip.customer), nextCheck.trip.ref_id].filter(Boolean).join(' ')} · ${nextCheck.count}`}</Text>
            <ChevronRight size={18} color={Colors.white} strokeWidth={2.6} />
          </TouchableOpacity>
        ) : (
          <View style={[s.primary, { backgroundColor: '#E8F5EC' }]}><Text style={[s.primaryText, { color: '#15803D' }]}>Nothing else to check</Text></View>
        )}
      </View>
    </View>
  ) : null;

  // The customer tracking link: send it, or manage it (open, expiry, what it shows, history, new link).
  const trackingActions = () => {
    const url = tracking?.url;
    if (!url) return;
    const head = [trip.ref_id, trip.vehicle?.plate_number ?? trip.third_party_vehicle_plate].filter(Boolean).join(' · ');
    // Three buttons at most — Android shows no more.
    Alert.alert('Customer tracking link', url, [
      { text: 'Send on WhatsApp', onPress: () => { shareTextToWhatsApp(`*${head}*\nTrack your truck live: ${url}`, 'Tracking link').catch(() => {}); } },
      {
        text: 'Manage link…',
        onPress: () => {
          linkManaged.current = true;
          router.push({ pathname: '/link-details', params: { kind: 'trip', trip: trip.id } });
        },
      },
      { text: 'Close', style: 'cancel' },
    ]);
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  const tabs: { id: Tab; label: string; icon: LucideIcon; badge?: number }[] = [
    { id: 'details', label: 'Details', icon: LayoutList },
    { id: 'stops', label: 'Stops', icon: Route, badge: undefined },
  ];

  // One-tap actions under the header: the things an operator does most on a call.
  const driverPhone = trip.is_third_party ? trip.third_party_driver_phone : trip.driver?.phone_primary;
  const nextIdx = stops.findIndex((st) => !st.actual_arrival);
  const target = phase === 'active' && nextIdx >= 0 ? stops[nextIdx] : stops[stops.length - 1];
  const hasTarget = !!target && Number.isFinite(target.location_lat) && !!(target.location_lat || target.location_lng);
  // Each has its own colour so they read at a glance; a missing phone / pin says why instead of just fading.
  const actions: { key: string; label: string; icon: LucideIcon; fg: string; bg: string; onPress?: () => void; off?: string }[] = [
    { key: 'call', label: 'Call driver', icon: Phone, fg: '#1D4ED8', bg: '#E8EFFD', onPress: driverPhone ? () => Linking.openURL(`tel:${driverPhone}`).catch(() => {}) : undefined, off: 'No phone' },
    { key: 'wa', label: 'WhatsApp', icon: MessageCircle, fg: WA_INK, bg: WA_LIGHT, onPress: driverPhone ? () => Linking.openURL(`https://wa.me/${digits(driverPhone)}`).catch(() => {}) : undefined, off: 'No phone' },
    { key: 'nav', label: phase === 'active' && nextIdx >= 0 ? 'To next stop' : 'Directions', icon: Navigation, fg: '#6D28D9', bg: '#F1EBFD', onPress: hasTarget ? () => Linking.openURL(mapsLink(target.location_lat, target.location_lng)).catch(() => {}) : undefined, off: 'No pin' },
    { key: 'status', label: 'Send status', icon: Send, fg: '#C2410C', bg: '#FFEFE6', onPress: () => quick('status') },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: PAGE }}>
      <StatusBar barStyle="dark-content" translucent backgroundColor="transparent" />
      <ScrollView
        ref={scrollRef}
        onScroll={(e) => { const v = e.nativeEvent.contentOffset.y > MAP_H - insets.top - 70; if (v !== pastMap) setPastMap(v); }}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: (next ? (notYet ? 150 : 110) : finished ? 100 : 32) + insets.bottom }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.primary} progressViewOffset={insets.top} />}
      >
        {/* 0 · map + header */}
        <View>
          <View style={s.mapClip}>
            <TripMap stops={mapStops} overview={overview} phase={phase} duty={!!dutyOf(trip)} onStopPress={openStopFromMap} height={MAP_H} padding={{ top: insets.top + 24, bottom: 60 }} />
          </View>
          <View style={s.mapBottom}>
            {mapStatus ? (
              // What the trip is doing right now, in one line (tripDetailsModel.mapStatusOf).
              <View style={[s.gpsChip, { flexShrink: 1, marginRight: 8 }]}>
                <View style={[s.gpsDot, { backgroundColor: mapStatus.tone === 'live' ? '#1F9D55' : mapStatus.tone === 'stale' ? '#D97706' : mapStatus.tone === 'planned' ? '#7651D6' : '#A1A1AA' }]} />
                <Text style={[s.gpsText, { flexShrink: 1 }]} numberOfLines={1}>{mapStatus.text}</Text>
              </View>
            ) : <View />}
            {liveView ? (
              // A running trip with a truck on GPS: the live map (2D / 3D / Drive / Route, ETA).
              <TouchableOpacity style={s.liveBtn} onPress={() => router.push({ pathname: '/trip-live', params: { id: trip.id } })} accessibilityLabel="Open the live map" activeOpacity={0.85}>
                <Navigation size={14} color={Colors.white} strokeWidth={2.4} />
                <Text style={s.liveBtnText}>Live view</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={s.mapBtn} onPress={() => setFullMap(true)} accessibilityLabel="Open full-screen map">
                <Maximize2 size={16} color={INK} strokeWidth={2.3} />
              </TouchableOpacity>
            )}
          </View>
          <View style={s.sheetTop}>
            <TripHeader trip={trip} phase={phase} f={f} onEditEnd={() => setEndSheet('edit')}>
              <View style={s.actions}>
                {actions.map((a) => (
                  <TouchableOpacity key={a.key} style={s.action} disabled={!a.onPress} onPress={() => { tap(); a.onPress?.(); }} activeOpacity={0.7}
                    accessibilityRole="button" accessibilityLabel={a.onPress ? a.label : `${a.label}, ${a.off}`} accessibilityState={{ disabled: !a.onPress }}>
                    <View style={[s.actionIcon, { backgroundColor: a.onPress ? a.bg : '#F4F4F5', borderColor: a.onPress ? a.fg + '33' : 'transparent' }]}>
                      <a.icon size={20} color={a.onPress ? a.fg : '#B4B4BC'} strokeWidth={2.3} />
                    </View>
                    <Text style={[s.actionText, { color: a.onPress ? a.fg : '#A1A1AA' }]} numberOfLines={1}>{a.onPress ? a.label : a.off}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </TripHeader>
          </View>
        </View>

        {/* 1 · tabs — scroll with the page; pinned they slid under the status bar and the Back button */}
        <View style={s.tabsWrap}>
          <View style={s.tabs}>
            {tabs.map((t) => {
              const on = t.id === tab;
              return (
                <TouchableOpacity key={t.id} style={[s.tab, on && s.tabOn]} onPress={() => { if (!on) tap(); setTab(t.id); }} activeOpacity={0.8} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                  <Text style={[s.tabText, on && s.tabTextOn]} numberOfLines={1}>{t.label}</Text>
                  {t.badge ? (
                    <View style={s.badge}><Text style={s.badgeText}>{t.badge}</Text></View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* 2 · tab body */}
        <View style={{ paddingHorizontal: 16 }} onLayout={(e) => { tabBodyY.current = e.nativeEvent.layout.y; }}>
          {tab === 'stops' && trip?.is_third_party ? <PartnerCard trip={trip} f={f} tz={tz} onSaved={reload} /> : null}
          {tab === 'stops' && trip && (dutyOf(trip) || checkFlow) ? (
            <>
            {/* One section (owner, 11 Nov): the screenshots to check and every stop with its
                screenshots, times, Send and Recheck — no separate "Stop details" list. */}
            {dutyOf(trip) ? null : <TransitMeter trip={trip} phase={phase} f={f} />}
            <DutyTimeline trip={trip} phase={phase} f={f} tz={tz} onDone={reload} openReview={dutyReview} onEditEnd={dutyOf(trip) ? () => setEndSheet('edit') : undefined}
              reviewAsk={reviewAsk} onStopTimes={() => { setTimesStop(null); setCheckingTimes(true); }} updates={updates} onSendEntry={sendLogEntry} onSaved={(info) => setLastSaved(info)} onTimelineLayout={(y) => { stopsBaseY.current = y; }}>
              <StopsTab
                embedded
                trip={trip}
                live={liveArrival}
                phase={phase}
                updates={updates}
                f={f}
                onOpenPhotos={openPhotos}
                onSendUpdate={(u) => setShare({ type: 'update', update: u })}
                onCheckTimes={checkTimes}
                onSetPin={(st) => openPin(st)}
                onEditStops={() => router.push({ pathname: '/trip-edit', params: { id: trip.id } })}
                focusStopId={focusStop}
                onStopLayout={onStopLayout}
                onStepBack={canStepBack ? () => setSheet('stepback') : undefined}
                onRestorePhotos={restorePhotos}
                onUndoStepBack={undoStepBack}
                onAddMedia={uploadAtStop}
                onSetStopTime={(id) => { setTimesStop(id); setCheckingTimes(true); }}
                onDelayReason={(st) => setDelayStop(st)}
                onRemoveStop={(st) => askRemoveStop(trip, st, reload)}
              />
            </DutyTimeline>
            </>
          ) : tab === 'stops' ? (
            <>
            <TransitMeter trip={trip} phase={phase} f={f} />
            <DriverLog
              trip={trip}
              f={f}
              onOpen={(e, index) => setViewer({
                title: `Driver's log · ${f.smart(e.at)}`,
                index,
                items: e.docs.map((d) => ({
                  id: d.id, url: d.file_url, kind: 'photo' as const, caption: [f.smart(e.at), e.place ? `near ${e.place}` : null].filter(Boolean).join(' · '),
                  deleteAction: { onPress: () => deletePhoto(d.id) },
                  // On a stop: its times. Not on one yet: put it on a stop, with its times.
                  timeAction: e.stop_id
                    ? { label: 'Edit times', onPress: () => openTimes(e.stop_id) }
                    : { label: 'Put on a stop · set times', short: 'Put on stop', onPress: () => { setViewer(null); setTimeout(() => setLogEntry(e), 300); } },
                })),
              })}
              onPick={setLogEntry}
              onCheckTimes={(stopId) => { setTimesStop(stopId); setCheckingTimes(true); }}
              onDone={reload}
            />
            <StopsTab
              trip={trip}
              live={liveArrival}
              phase={phase}
              updates={updates}
              f={f}
              onOpenPhotos={openPhotos}
              onSendUpdate={(u) => setShare({ type: 'update', update: u })}
              onCheckTimes={checkTimes}
              onSetPin={(st) => openPin(st)}
                onEditStops={() => router.push({ pathname: '/trip-edit', params: { id: trip.id } })}
              focusStopId={focusStop}
              onStopLayout={onStopLayout}
              onStepBack={canStepBack ? () => setSheet('stepback') : undefined}
              onRestorePhotos={restorePhotos}
              onUndoStepBack={undoStepBack}
              onAddMedia={uploadAtStop}
                onSetStopTime={(id) => { setTimesStop(id); setCheckingTimes(true); }}
                onDelayReason={(st) => setDelayStop(st)}
                onRemoveStop={(st) => askRemoveStop(trip, st, reload)}
            />
            </>
          ) : (
            <DetailsTab
              trip={trip}
              phase={phase}
              overview={overview}
              f={f}
              onChange={openChange}
              onCharges={() => setSheet('charges')}
              onUpload={() => setSheet('upload')}
              onActivity={() => setSheet('activity')}
              onOpenDoc={openDoc}
            />
          )}
        </View>
      </ScrollView>

      {/* Solid top bar once the map has scrolled away */}
      {pastMap ? (
        <View style={[s.topBar, { height: insets.top + 60, paddingTop: insets.top }]}>
          <Text style={s.topTitle} numberOfLines={1}>{trip.ref_id ?? 'Trip'}</Text>
          <Text style={s.topSub} numberOfLines={1}>{niceName(trip.customer?.name)}</Text>
        </View>
      ) : null}

      {/* Back, floating over the map and content */}
      <TouchableOpacity ref={backPart} style={[s.back, { top: insets.top + 8 }]} onPress={() => router.back()} accessibilityLabel="Back">
        <ArrowLeft size={20} color={INK} strokeWidth={2.4} />
      </TouchableOpacity>

      {/* More — top-right over the map, opposite Back */}
      <HelpDot size={21} style={[s.back, s.more, { right: 66, top: insets.top + 8 }]} />
      <TouchableOpacity ref={morePart} style={[s.back, s.more, { top: insets.top + 8 }]} onPress={() => setSheet('more')} accessibilityLabel="More actions">
        {uploading ? <ActivityIndicator color={INK} /> : <MoreHorizontal size={20} color={INK} strokeWidth={2.4} />}
      </TouchableOpacity>

      {/* Bottom bar — only when the trip has a next step */}
      {checksBar ? checksBar : next && notYet ? (
        <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 12) + 4, flexDirection: 'column', gap: 8 }]}>
          <View style={s.waitRow}>
            <Lock size={15} color={MUTED} strokeWidth={2.4} />
            <Text style={s.waitText} numberOfLines={2}>
              {`Planned for ${f.dayTime(trip.planned_start)}. “${next.label}” opens on that day.`}
            </Text>
          </View>
          <TouchableOpacity style={[s.primary, s.primaryQuiet]} onPress={() => router.push({ pathname: '/trip-edit', params: { id: trip.id } })} activeOpacity={0.85} accessibilityRole="button">
            <CalendarClock size={18} color={INK} strokeWidth={2.4} />
            <Text style={[s.primaryText, { color: INK }]} numberOfLines={1}>Running today? Change the date</Text>
          </TouchableOpacity>
        </View>
      ) : next ? (
        <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>
          <TouchableOpacity ref={nextPart} style={[s.primary, busy && { opacity: 0.7 }]} onPress={advance} disabled={busy} activeOpacity={0.85}>
            {busy ? <ActivityIndicator color={Colors.white} /> : (
              <>
                <Check size={18} color={Colors.white} strokeWidth={2.6} />
                <Text style={s.primaryText} numberOfLines={1}>{next.label}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      ) : finished ? (
        <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 12) + 4, alignItems: 'center' }]}>
          <View style={s.doneIcon}><Check size={18} color="#15803D" strokeWidth={2.8} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.doneTitle} numberOfLines={1}>{finished.title}</Text>
            <Text style={s.doneNote} numberOfLines={1}>{finished.note}</Text>
          </View>
          {finished.stopId ? (
            <TouchableOpacity style={s.doneBtn} onPress={() => { tap(); setTimesStop(finished.stopId!); setCheckingTimes(true); }} activeOpacity={0.85} accessibilityRole="button">
              <Text style={s.doneBtnText}>Add time</Text>
            </TouchableOpacity>
          ) : finished.noTruck ? (
            <TouchableOpacity style={s.doneBtn} onPress={() => { tap(); void openChange('truck'); }} activeOpacity={0.85} accessibilityRole="button">
              <Text style={s.doneBtnText}>Add truck</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {/* Sheets */}
      <ShareSheet target={share} onClose={() => { setShare(null); if (resumeAfter) resumeCheck(); }} trip={trip} phase={phase} f={f} position={position} remaining={remaining} trackingUrl={trackingUrl} onNeedTracking={refreshTracking} whatsappApi={whatsappApi}
        onShared={() => { if (share?.type === 'update') setPhotoSent(updateHeadline(share.update)); reload(); void queryClient.invalidateQueries({ queryKey: ['dashboard', 'actions', 'driver-updates'] }); }} />
      <DocumentViewer docs={paperView?.docs ?? null} startIndex={paperView?.index ?? 0} onClose={() => setPaperView(null)} />

      <MediaViewer
        items={viewer?.items ?? null}
        startIndex={viewer?.index ?? 0}
        title={viewer?.title ?? ''}
        context={[
          stops.length > 1 ? `${stopName(stops[0], 0)} → ${stopName(stops[stops.length - 1], stops.length - 1)}` : null,
          trip.driver ? `${trip.driver.first_name} ${trip.driver.last_name}`.trim() : trip.third_party_driver_name ?? null,
          trip.vehicle?.plate_number ?? trip.third_party_vehicle_plate ?? null,
        ].filter(Boolean).join(' · ')}
        onClose={() => setViewer(null)}
        status={viewer?.update ? sendStatus(viewer.update) : undefined}
        onSend={viewer?.update ? () => { const u = viewer.update!; setViewer(null); setTimeout(() => setShare({ type: 'update', update: u }), 250); } : undefined}
      />
      <PinSheet target={pinTarget} tripId={trip.id} timeOf={f.time} onClose={() => setPinTarget(null)} onSaved={reload} />
      <LogStopSheet trip={trip} entry={logEntry} f={f} tz={tz} onClose={() => setLogEntry(null)} onDone={reload} />
      <DelaySheet tripId={trip.id} stop={delayStop ? { id: delayStop.id, name: stopName(delayStop, stops.indexOf(delayStop)), delay_reason: delayStop.delay_reason, delay_note: delayStop.delay_note } : null}
        onClose={() => {
          setDelayStop(null);
          // Saved or not, Notify goes on to the message (it keeps "[reason]" when none was picked).
          if (delayThenNotify) { setDelayThenNotify(false); setTimeout(() => setShare({ type: 'quick', kind: 'delay' }), 600); }
        }}
        onSaved={reload} saveLabel={delayThenNotify ? 'Save and tell the customer' : undefined} onAddVideo={() => { const st = delayStop; if (st) void uploadAtStop(st); }} />
      <TripTimesSheet visible={checkingTimes} trip={trip} tz={tz} stopId={timesStop} onClose={() => setCheckingTimes(false)} onDone={reload} onStopRemoved={reload} />
      <MoreSheet
        visible={sheet === 'more'}
        trip={trip}
        onClose={() => setSheet(null)}
        onEdit={() => router.push({ pathname: '/trip-edit', params: { id: trip.id } })}
        onCancel={cancelTrip}
        onQuick={quick}
        active={phase === 'active'}
        assignment={phase === 'planned' || phase === 'active'}
        tracking={tracking?.enabled && tracking.url ? { sub: trackingSub(tracking.open_count, tracking.last_opened_at), onPress: trackingActions } : null}
        onStepBack={canStepBack ? () => setSheet('stepback') : undefined}
        onDelete={canDeleteTrip(trip) ? deleteTrip : undefined}
      />
      {endSheet ? (
        <EndTimeSheet visible trip={trip} tz={tz} f={f} mode={endSheet} dutyHours={dutyOf(trip)} onClose={() => setEndSheet(null)}
          onSubmit={async (endedAt, stopsAfterEnd) => {
            if (endSheet === 'confirm') await operatorService.updateTripStatus(trip.id, 'Completed', { ended_at: endedAt, ...(stopsAfterEnd ? { stops_after_end: stopsAfterEnd } : {}) });
            else await operatorService.updateTripEndTime(trip.id, endedAt, stopsAfterEnd);
            setEndSheet(null);
            invalidateOperatorTrips();
            reload();
          }} />
      ) : null}
      <StepBackSheet visible={sheet === 'stepback'} tripId={trip.id} f={f} onClose={() => setSheet(null)} onDone={reload} />
      <UploadSheet visible={sheet === 'upload'} onClose={() => setSheet(null)} onPick={upload} />
      <ActivitySheet visible={sheet === 'activity'} trip={trip} f={f} halts={overview?.halts ?? null} onClose={() => setSheet(null)} />
      <ChargesSheet visible={sheet === 'charges'} trip={trip} onClose={() => setSheet(null)} onSaved={reload} />
      <PickerSheet
        visible={!!picker}
        title={picker?.kind === 'driver' ? (trip.driver ? 'Change driver' : 'Assign driver') : (trip.vehicle || trip.third_party_vehicle_plate ? 'Change truck' : 'Assign truck')}
        options={
          picker?.kind === 'driver'
            // Everyone, free ones first: one who is busy says so instead of being missing (TestFlight 23 Dec).
            // "No driver" first, while the trip hasn't started (TestFlight 25 Dec: "Change driver > no driver").
            ? [...(canTakeDriverOff(trip) ? [{ value: NO_DRIVER, label: 'No driver', sub: 'Take the driver off this trip' }] : []), ...(picker.drivers ?? []).map((d) => withState(d.status, trip.status, d.id === trip.driver?.id, booked.get(`d:${d.id}`), tz,
                { value: d.id, label: niceName(`${d.first_name} ${d.last_name}`), sub: [d.ref_id, d.phone_primary].filter(Boolean).join(' · ') }))
                .sort(freeFirst)]
            : [{ value: RENT_TRUCK, label: 'Other · rented truck', sub: 'Rent one from a 3PL partner for this trip' }, ...(picker?.vehicles ?? []).map((v) => withState(v.status, trip.status, v.id === trip.vehicle?.id, booked.get(`v:${v.id}`), tz,
                { value: v.id, label: v.plate_number, sub: [v.capacity_kg ? `${Math.round(v.capacity_kg / 1000)} ton` : null, v.asset_type].filter(Boolean).join(' · ') }))
                // Free trucks first; booked ones stay listed (greyed) so the operator sees why.
                .sort(freeFirst)]
        }
        value={picker?.kind === 'driver' ? trip.driver?.id : trip.vehicle?.id}
        onSelect={pickValue}
        onClose={() => setPicker(null)}
        searchPlaceholder={picker?.kind === 'driver' ? 'Search drivers' : 'Search trucks'}
        emptyText={picker?.kind === 'driver' ? 'No drivers found' : 'No trucks found'}
      />

      {renting ? <RentTruckSheet visible trip={trip} onClose={() => setRenting(false)} onDone={() => { invalidateOperatorTrips(); reload(); }} /> : null}
      <PickerSheet
        visible={!!truckFrom}
        title="Change truck from which trip?"
        searchable={false}
        options={truckFrom ? truckChangeChoices(trip.ref_id ?? null, truckFrom.trips, (iso) => f.smart(iso).replace(/^(?=\d\d:\d\d$)/, 'today ')) : []}
        onSelect={(v) => { void applyTruckFrom(v); }}
        onClose={() => setTruckFrom(null)}
      />

      <PickerSheet
        visible={!!moving}
        title="Move the photo to"
        options={stops.filter((x) => x.id !== moving?.fromStopId).map((x) => ({
          value: x.id,
          label: `${stops.indexOf(x) + 1} · ${stopName(x, stops.indexOf(x))}`,
          sub: [x.stop_type === 'Pickup' ? 'Loading' : 'Offloading', x.actual_arrival ? `arrived ${f.smart(x.actual_arrival)}` : null].filter(Boolean).join(' · '),
        }))}
        onSelect={(v) => { void movePhoto(v); }}
        onClose={() => setMoving(null)}
        searchPlaceholder="Search stops"
      />

      {/* Full-screen map */}
      <Modal visible={fullMap} animationType="slide" onRequestClose={() => setFullMap(false)} statusBarTranslucent>
        <View style={{ flex: 1, backgroundColor: PAGE }}>
          <TripMap stops={mapStops} overview={overview} phase={phase} duty={!!dutyOf(trip)} onStopPress={openStopFromMap} interactive padding={{ top: insets.top + 70, bottom: 60 }} />
          <TouchableOpacity style={[s.back, { top: insets.top + 8 }]} onPress={() => setFullMap(false)} accessibilityLabel="Close map">
            <X size={20} color={INK} strokeWidth={2.4} />
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}

const shadow = { shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 };

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  errTitle: { fontSize: 17, fontWeight: '800', color: INK },
  errText: { fontSize: 13, color: MUTED, marginTop: 4, textAlign: 'center' },
  errBtn: { height: 44, borderRadius: 12, paddingHorizontal: 18, justifyContent: 'center', backgroundColor: Colors.white },
  errBtnText: { fontSize: 14, fontWeight: '800', color: INK },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: PAGE, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: '#E9E9EC', paddingHorizontal: 118 },
  topTitle: { fontSize: 16, fontWeight: '700', color: INK },
  topSub: { fontSize: 12, color: MUTED },
  back: { position: 'absolute', left: 14, width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.96)', alignItems: 'center', justifyContent: 'center', ...shadow },
  mapBottom: { position: 'absolute', left: 16, right: 16, top: MAP_H - 38 - 14, height: 38, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  gpsChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7, ...shadow },
  gpsDot: { width: 8, height: 8, borderRadius: 4 },
  gpsText: { fontSize: 12, fontWeight: '700', color: INK },
  liveBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, borderRadius: 19, paddingHorizontal: 14, backgroundColor: INK, ...shadow },
  liveBtnText: { fontSize: 13, fontWeight: '700', color: Colors.white },
  mapBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.96)', alignItems: 'center', justifyContent: 'center', ...shadow },
  // The map has a rounded bottom edge; the header card sits just below it.
  sheetTop: { marginTop: 14, paddingHorizontal: 16 },
  mapClip: { height: MAP_H, overflow: 'hidden', borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
  tabsWrap: { backgroundColor: PAGE, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 18 },
  tabs: { flexDirection: 'row', gap: 4, backgroundColor: '#EAEAED', borderRadius: 12, padding: 3 },
  tab: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, height: 38, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 4 },
  badge: { minWidth: 18, height: 18, borderRadius: 9, backgroundColor: WA, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { color: Colors.white, fontSize: 11, fontWeight: '800' },
  actions: { flexDirection: 'row', paddingTop: 14, borderTopWidth: 1, borderTopColor: '#F1F1F3' },
  action: { flex: 1, alignItems: 'center', gap: 6 },
  actionIcon: { width: 50, height: 50, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 12, fontWeight: '700' },
  tabOn: { backgroundColor: Colors.white, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  tabText: { fontSize: 14, fontWeight: '600', color: MUTED },
  tabTextOn: { color: INK, fontWeight: '700' },
  bar: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingTop: 10,
    backgroundColor: 'rgba(255,255,255,0.98)', borderTopWidth: 1, borderTopColor: '#E9E9EC',
    shadowColor: '#14141E', shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: -6 }, elevation: 12,
  },
  more: { left: 'auto', right: 14 },
  primary: { flex: 1, height: 52, borderRadius: 16, backgroundColor: ACTION, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, minWidth: 0 },
  primaryText: { color: Colors.white, fontSize: 16, fontWeight: '700', flexShrink: 1 },
  primaryQuiet: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', alignSelf: 'stretch', backgroundColor: '#F1F1F3' },
  doneIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#E3F4EA', alignItems: 'center', justifyContent: 'center' },
  doneTitle: { fontSize: 15, fontWeight: '700', color: INK },
  doneNote: { fontSize: 13, color: MUTED, marginTop: 1 },
  doneBtn: { height: 42, borderRadius: 13, backgroundColor: ACTION, paddingHorizontal: 16, justifyContent: 'center' },
  doneBtnText: { color: Colors.white, fontSize: 14.5, fontWeight: '700' },
  waitRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  waitText: { flex: 1, fontSize: 13, fontWeight: '600', color: MUTED },
});

/** Free, then busy but pickable, then the ones that can't be picked. */
const pickRank = (o: PickerOption) => (o.disabled ? 2 : o.chips?.length ? 1 : 0);
const freeFirst = (a: PickerOption, b: PickerOption) => pickRank(a) - pickRank(b);

/** What the driver / truck is doing now ("On a trip now", "Off duty"), or the booking it clashes with. */
function withState(
  state: string | null | undefined, tripStatus: string | null | undefined, current: boolean,
  hit: { ref: string | null; start: string } | undefined, tz: string,
  option: { value: string; label: string; sub?: string },
): PickerOption {
  // A finished trip only gets the truck it ran in: what that truck does now doesn't matter.
  if (tripStatus === 'Completed') return option;
  const row = withBooking(hit, current, tz, option);
  const now = current || row.disabled ? null : assignState(state, isRunning(tripStatus));
  return now ? { ...row, disabled: now.disabled, chips: [{ label: now.label, tone: 'warning' }] } : row;
}

/** A picker row for a driver / truck booked on another open trip over this trip's hours: greyed with "Booked on …". */
function withBooking(
  hit: { ref: string | null; start: string } | undefined, current: boolean, tz: string,
  option: { value: string; label: string; sub?: string },
): PickerOption {
  if (!hit || current) return option;
  return { ...option, disabled: true, chips: [{ label: `Booked on ${hit.ref ?? 'another trip'} · ${fmtClash(hit.start, tz)}`, tone: 'warning' }] };
}
