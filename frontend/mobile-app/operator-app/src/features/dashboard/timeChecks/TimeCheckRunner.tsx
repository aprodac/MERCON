/**
 * Checks one trip's stop times right where "Check" was tapped (owner, 19 Nov: "when check
 * timestamp is clicked it opens there itself, and the check screen gives the details of the
 * trip") — no trip page in between. It loads the trip and opens the same check the trip page
 * uses: customer-app screenshots one by one (DutyReview), other photos stop by stop
 * (TripTimesSheet), each under a header with the trip's faces, route and "Trip 2 of 9".
 * "Save & send" sends the screenshot to the customer on WhatsApp from here too, then the check
 * carries on. When the trip has nothing left to check, `onTripDone` moves on to the next trip.
 *
 * Only one sheet is ever on screen, and a sheet opens only once the last one has finished
 * closing (GAP). iOS can't present a sheet while another is still sliding away: the new one
 * never shows and an invisible layer is left over the screen, so nothing can be tapped (owner
 * video, 20 Nov: "Check all" and "Check" froze the screen). While the trip loads, a small card
 * sits over the list instead of a sheet.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { X } from 'lucide-react-native';
import { tripLogEntryId } from '@mercon/shared-types';
import { useTripDetails } from '../../trips/details/useTripDetails';
import { dutyOf, makeFormatters, sortedStops, updateForLogEntry } from '../../trips/details/tripDetailsModel';
import { DutyReview, rowsOf } from '../../trips/details/components/DutyTimeline';
import { driverLogOf, type LogEntry } from '../../trips/details/components/DriverLog';
import { TripTimesSheet, pendingTimeCheck } from '../../trips/details/components/TripTimesSheet';
import { ShareSheet, type ShareTarget } from '../../trips/details/components/ShareSheet';
import type { OperatorTripDetail } from '../../../lib/operator';

type Mode = 'review' | 'sheet' | null;
/** How long a sheet takes to slide away on iOS, with margin: the next one waits this long. */
const GAP = 550;

/** Which check the trip page would open for this trip (TripDetailsScreen, times=1). */
function modeOf(trip: OperatorTripDetail): Mode {
  const logTodo = driverLogOf(trip).some((e) => !e.stop_id || e.docs.some((d) => d.status !== 'Verified'));
  const looseTodo = (trip.documents ?? []).some((d) => pendingTimeCheck(d) && !tripLogEntryId(d));
  if ((dutyOf(trip) || trip.driver_workflow === 'EXTERNAL_APP') && (logTodo || !looseTodo)) return 'review';
  if (looseTodo) return 'sheet';
  if (!driverLogOf(trip).some((e) => !e.stop_id)) return 'sheet';
  return null;
}

export function TimeCheckRunner({ tripId, header, lastLabel, onTripDone, onStop }: {
  tripId: string;
  /** The trip's details, shown above the screenshot. */
  header: React.ReactNode;
  /** The last save button's words ("Correct · next trip"). */
  lastLabel?: string;
  /** Nothing left to check on this trip: go on to the next. */
  onTripDone: () => void;
  /** Closed by hand: stop checking. */
  onStop: () => void;
}) {
  const { trip, updates, whatsappApi, tz, phase, remaining, trackingUrl, refreshTracking, reload, overview, loading } = useTripDetails(tripId);
  const f = useMemo(() => makeFormatters(tz), [tz]);
  const stops = useMemo(() => (trip ? sortedStops(trip) : []), [trip]);
  const rows = useMemo(() => (trip ? rowsOf(trip, stops) : []), [trip, stops]);
  const todo = rows.filter((r) => !r.checked).map((r) => r.e.id);

  const [mode, setMode] = useState<Mode>(null);
  const [queue, setQueue] = useState<string[] | null>(null);
  const [started, setStarted] = useState(false);
  const [share, setShare] = useState<ShareTarget | null>(null);
  const [sendEntry, setSendEntry] = useState<{ entry: LogEntry; at: number } | null>(null);
  /** False until GAP after mount, so the previous trip's sheet has fully closed. */
  const [armed, setArmed] = useState(false);
  const [closing, setClosing] = useState(false);
  const saved = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void) => { timers.current.push(setTimeout(fn, GAP)); };
  useEffect(() => {
    later(() => setArmed(true));
    const list = timers.current;
    return () => list.forEach(clearTimeout);
  }, []);
  /** After a send (once its sheet has closed): the rest of this trip, else the next trip. */
  const carryOn = () => later(() => {
    if (todo.length) setQueue(todo);
    else onTripDone();
  });

  // Once the trip is here: open its check.
  if (trip && !started) {
    setStarted(true);
    const m = modeOf(trip);
    setMode(m);
    if (m === 'review') setQueue(todo.length ? todo : null);
  }
  // Nothing to check here after all (checked meanwhile): next trip.
  useEffect(() => {
    if (started && (mode === null || (mode === 'review' && !queue && !share && !sendEntry && todo.length === 0))) onTripDone();
  }, [started, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Save & send": wait for the reload so the message names the stop, then open the send sheet
  // (same as the trip page).
  useEffect(() => {
    if (!sendEntry) return;
    const u = updateForLogEntry(updates, sendEntry.entry);
    const ready = !!u && (!!u.stop || Date.now() - sendEntry.at > 4000);
    if (!ready && Date.now() - sendEntry.at <= 8000) return;
    // The check sheet has to be fully closed before the send sheet opens.
    const t = setTimeout(() => {
      setSendEntry(null);
      if (u && ready) setShare({ type: 'update', update: u });
      else carryOn();
    }, Math.max(250, GAP - (Date.now() - sendEntry.at)));
    return () => clearTimeout(t);
  }, [sendEntry, updates]);

  if (!trip || !phase || !armed) {
    // Not a sheet: a sheet here would still be closing when the check opens (see top).
    return (
      <View style={st.wrap} pointerEvents="box-none">
        <View style={st.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {trip || loading ? <ActivityIndicator color="#FA634E" /> : null}
            <Text style={st.title}>{trip || loading ? 'Opening the trip…' : 'Couldn’t open this trip'}</Text>
            <TouchableOpacity onPress={onStop} hitSlop={10} style={st.close} accessibilityRole="button" accessibilityLabel="Stop checking">
              <X size={16} color="#6B6B76" />
            </TouchableOpacity>
          </View>
          {header}
        </View>
      </View>
    );
  }

  const position = overview?.unit?.position ? { lat: overview.unit.position.lat, lng: overview.unit.position.lng } : null;

  return (
    <>
      {mode === 'review' && queue ? (
        <DutyReview trip={trip} rows={rows} stops={stops} queue={queue} f={f} tz={tz} duty={!!dutyOf(trip)} updates={updates}
          header={header} lastLabel={lastLabel}
          onSend={(e) => { setQueue(null); setSendEntry({ entry: e, at: Date.now() }); void reload(); }}
          onClose={onStop}
          onNext={(rest) => { if (rest.length) setQueue(rest); else { setQueue(null); later(onTripDone); } }}
          onDone={() => { void reload(); }}
          onJump={(jid) => {
            const at = rows.findIndex((r) => r.e.id === jid);
            const open = (r: (typeof rows)[number]) => !r.checked && r.e.id !== jid;
            setQueue([jid, ...rows.slice(at + 1).filter(open).map((r) => r.e.id), ...rows.slice(0, at).filter(open).map((r) => r.e.id)]);
          }} />
      ) : null}
      {mode === 'sheet' && !closing ? (
        <TripTimesSheet visible trip={trip} tz={tz} header={header}
          // The sheet calls onDone then onClose after a save, and only onClose when shut by hand:
          // a save goes on to the next trip, a close stops (owner, 20 Nov: closing it reopened).
          onDone={() => { saved.current = true; void reload(); }}
          onClose={() => { setClosing(true); if (saved.current) later(onTripDone); else onStop(); }} />
      ) : null}
      <ShareSheet target={share} onClose={() => { setShare(null); carryOn(); }} trip={trip} phase={phase} f={f} position={position} remaining={remaining}
        trackingUrl={trackingUrl} onNeedTracking={refreshTracking} whatsappApi={whatsappApi} onShared={() => { void reload(); }} />
    </>
  );
}

const st = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end', padding: 12, paddingBottom: 28 },
  card: { backgroundColor: '#fff', borderRadius: 20, padding: 14, gap: 10, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 12 },
  title: { flex: 1, fontSize: 15, fontWeight: '700', color: '#1C1C24' },
  close: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#F1F1F4', alignItems: 'center', justifyContent: 'center' },
});
