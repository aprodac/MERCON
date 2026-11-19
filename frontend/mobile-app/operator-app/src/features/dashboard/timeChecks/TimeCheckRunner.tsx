/**
 * Checks one trip's stop times right where "Check" was tapped (owner, 19 Nov: "when check
 * timestamp is clicked it opens there itself, and the check screen gives the details of the
 * trip") — no trip page in between. It loads the trip and opens the same check the trip page
 * uses: customer-app screenshots one by one (DutyReview), other photos stop by stop
 * (TripTimesSheet), each under a header with the trip's faces, route and "Trip 2 of 9".
 * "Save & send" sends the screenshot to the customer on WhatsApp from here too, then the check
 * carries on. When the trip has nothing left to check, `onTripDone` moves on to the next trip.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { tripLogEntryId } from '@mercon/shared-types';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { useTripDetails } from '../../trips/details/useTripDetails';
import { dutyOf, makeFormatters, sortedStops, updateForLogEntry } from '../../trips/details/tripDetailsModel';
import { DutyReview, rowsOf } from '../../trips/details/components/DutyTimeline';
import { driverLogOf, type LogEntry } from '../../trips/details/components/DriverLog';
import { TripTimesSheet, pendingTimeCheck } from '../../trips/details/components/TripTimesSheet';
import { ShareSheet, type ShareTarget } from '../../trips/details/components/ShareSheet';
import type { OperatorTripDetail } from '../../../lib/operator';

type Mode = 'review' | 'sheet' | null;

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
  /** After a send: the rest of this trip, else the next trip. */
  const carryOn = () => {
    if (todo.length) setQueue(todo);
    else onTripDone();
  };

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
    const t = setTimeout(() => {
      setSendEntry(null);
      if (u && ready) setShare({ type: 'update', update: u });
      else carryOn();
    }, 250);
    return () => clearTimeout(t);
  }, [sendEntry, updates]);

  if (!trip || !phase) {
    return (
      <AppModal visible onClose={onStop} type="bottom-sheet" title="Opening the trip…">
        {header}
        <View style={{ paddingVertical: 28, alignItems: 'center', gap: 8 }}>
          <ActivityIndicator color="#FA634E" />
          <Text style={{ color: '#6B6B76', fontSize: 13 }}>{loading ? 'Loading its screenshots' : 'Couldn’t open this trip'}</Text>
        </View>
      </AppModal>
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
          onNext={(rest) => { if (rest.length) setQueue(rest); else { setQueue(null); onTripDone(); } }}
          onDone={() => { void reload(); }}
          onJump={(jid) => {
            const at = rows.findIndex((r) => r.e.id === jid);
            const open = (r: (typeof rows)[number]) => !r.checked && r.e.id !== jid;
            setQueue([jid, ...rows.slice(at + 1).filter(open).map((r) => r.e.id), ...rows.slice(0, at).filter(open).map((r) => r.e.id)]);
          }} />
      ) : null}
      {mode === 'sheet' ? (
        <TripTimesSheet visible trip={trip} tz={tz} header={header} onClose={onTripDone} onDone={() => { void reload(); }} />
      ) : null}
      <ShareSheet target={share} onClose={() => { setShare(null); carryOn(); }} trip={trip} phase={phase} f={f} position={position} remaining={remaining}
        trackingUrl={trackingUrl} onNeedTracking={refreshTracking} whatsappApi={whatsappApi} onShared={() => { void reload(); }} />
    </>
  );
}
