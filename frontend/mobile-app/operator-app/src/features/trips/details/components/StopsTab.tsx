/** Every stop in order: planned vs actual time, lateness, delay reason, photos, and screenshots to check. */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { Image } from 'expo-image';
import { Camera, Check, CheckCheck, Clock3, Image as ImageIcon, ImageOff, MapPin, MessageCircle, Navigation, Play, TriangleAlert, Undo2, Crosshair, ArrowRightLeft, CircleCheck, Trash2 } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import type { DriverUpdate, LiveMediaItem, OperatorTripDetail, TripPhase } from '../../../../lib/operator';
import { ON_TIME_GRACE_MIN, TONE, delayText, mapsLink, minutesText, photoPinsForStop, sendStatus, shownStops, sortedStops, stopDueIso, stopName, projectionLine, stopProjection, stopTiming, tripStopProgress, tripLegsOf, updateTitle, type Formatters, type Stop } from '../tripDetailsModel';
import type { LiveArrival } from '../stopProjection';
import { extraStopNote, isDutyCategory } from '@mercon/shared-types';
import { liveLegOf } from '../../tripLegs';
import { Card, Chip, INK, MUTED, WA, WA_INK, WA_LIGHT, tap } from './parts';
import { isAppScreenshot, isDropoff, pendingTimeCheck } from './TripTimesSheet';
import { driverLogOf } from './DriverLog';
import { arrivedTooEarly, checkedByText, uploadedByText } from '../assignOption';
import { stopHasPhotos, stopRemovable } from '../removeStop';

interface Props {
  trip: OperatorTripDetail;
  phase: TripPhase;
  updates: DriverUpdate[];
  f: Formatters;
  /** When the truck gets to the end of its leg, by its GPS now. */
  live?: LiveArrival | null;
  /** Open the viewer on one photo set, at `index`. */
  onOpenPhotos: (u: DriverUpdate, index: number) => void;
  /** Open the share sheet on one photo set. */
  onSendUpdate: (u: DriverUpdate) => void;
  /** Open "Check times" — every stop's real time, copied off the customer-app screenshots. */
  /** Open "Check times"; from one stop's link, with only that stop's screenshots. */
  onCheckTimes: (stopId?: string) => void;
  /** Open "Set pin" for a stop still on a guessed location. */
  onSetPin: (stop: Stop) => void;
  /** Add, move or remove the stops not reached yet (Edit trip); a running trip too. */
  onEditStops?: () => void;
  /** A stop to highlight — the one a tapped notification is about. */
  focusStopId?: string | null;
  /** Where each stop's row sits inside the tab, so the page can scroll to it. */
  onStopLayout?: (stopId: string, y: number) => void;
  /** "Undo driver's step" — shown while the driver has progress the office can take back. */
  onStepBack?: () => void;
  /** Bring back the photos a step-back removed. */
  onRestorePhotos?: (removedAt: string) => void;
  /** Undo the latest take-back (TestFlight 21 Oct: "add undo option done by the operator"). */
  onUndoStepBack?: () => void;
  /** Add a photo / screenshot / video at this stop from the office. */
  onAddMedia?: (st: Stop) => void;
  /** Type a stop's times by hand: a stop passed with no time (TestFlight 14 Nov: "8 stops, the driver sent 3 — add a time after Confirm delivery"). */
  onSetStopTime?: (stopId: string) => void;
  /** The office logs why a reached stop was late (TestFlight 14 Nov). */
  onDelayReason?: (st: Stop) => void;
  /** Take a stop with no photo off the trip, reached or not (one the driver added twice). */
  onRemoveStop?: (st: Stop) => void;
  /** Inside another card (the customer-app trip's one section): no card of its own. */
  embedded?: boolean;
}

/**
 * Colour roles on this tab: red only where the office has to act (stop times to
 * check); grey for information (pin hints, "not sent yet"); green when done.
 * Everything amber made nothing stand out (owner: "clean UI").
 */
const ACT = '#B42318';
const ACT_BG = '#FEF3F2';
const ACT_LINE = '#FECDCA';

/** "45m", "2.8h", "5h" — short enough to sit on the line between two stops. */
const shortDuration = (min: number) => (min < 60 ? `${Math.round(min)}m` : `${(min / 60).toFixed(1).replace(/\.0$/, '')}h`);

/** Only an EXACT pin can be trusted for ETA, navigation and arrival — anything else needs one. */
export const needsPin = (st: Stop) =>
  st.location_coordinate_precision !== 'EXACT' || !Number.isFinite(st.location_lat) || !(st.location_lat || st.location_lng);

export function StopsTab({ trip, phase, updates, f, live = null, onOpenPhotos, onSendUpdate, onCheckTimes, onSetPin, onEditStops, focusStopId, onStopLayout, onStepBack, onRestorePhotos, onUndoStepBack, onAddMedia, onSetStopTime, onDelayReason, onRemoveStop, embedded }: Props) {
  const Wrap = embedded ? View : Card;
  const allStops = sortedStops(trip);
  // A 10 / 12 h duty: the stops booked at Create ("riyadh" Load) are replaced by the driver's sends
  // ("Riyadh load 1", "load 2"). One left with no time and nothing sent on it is just the plan — it
  // read "riyadh · Load · passed · no time yet" between load 1 and load 2 (TestFlight 14 Nov, TRP-0252: "?").
  const dutyTrip = isDutyCategory(trip.rate_category);
  // Once the driver's sends have times, the plan is only noise, ahead too: the booked "Riyadh · Offload"
  // still showed under offload 3 (Lazin 16 Nov, #9778–#9779: "avoid those extra showing stops").
  // Before the first send the plan is all there is, so it stays. Same rule as the customer link,
  // live map, trip map and Monthly sets count (shared-types dutyStopsShown).
  const stops = shownStops(trip);
  const oneFlow = trip.driver_workflow === 'EXTERNAL_APP';
  // A duty has no route to edit; a finished or cancelled trip's route is locked.
  const editStops = onEditStops && !dutyTrip && (phase === 'planned' || phase === 'active') ? onEditStops : undefined;
  // Round trip: a heading over each leg — "Leg 1 · Riyadh → Jeddah", "Leg 2 · Jeddah → Riyadh".
  const legs = tripLegsOf(trip);
  const legTitle = (part: Stop[], n: 1 | 2) =>
    part.length ? `Leg ${n} · ${n === 1 ? 'going' : 'returning'} · ${stopName(part[0], stops.indexOf(part[0]))} → ${stopName(part[part.length - 1], stops.indexOf(part[part.length - 1]))}` : null;
  const progress = tripStopProgress(trip);
  // The stop after the furthest one passed — not the first stop without a time.
  const nextIdx = phase === 'active' ? progress.next : -1;
  // The leg of the next stop — so "Now" moves to leg 2 with the stops, not only with recorded times.
  // The shared rule (trip list, map, driver app): at the turn-around it is still leg 1 until the truck leaves.
  const liveLeg = phase === 'active' ? liveLegOf(legs, trip.status) : null;
  const legStart = legs.round
    ? new Map<string, { title: string | null; current: boolean }>([
        [legs.outbound[0]?.id, { title: legTitle(legs.outbound, 1), current: liveLeg === 1 }],
        [legs.ret[0]?.id, { title: legTitle(legs.ret, 2), current: liveLeg === 2 }],
      ])
    : null;
  const docs = trip.documents ?? [];
  const tripDelayed = trip.status === 'Delayed';

  if (stops.length === 0) {
    return <Card><Text style={s.muted}>This trip has no stops.</Text></Card>;
  }

  const purged = trip.media_purged;
  const shots = docs.filter(isAppScreenshot);
  const pendingShots = shots.filter(pendingTimeCheck).length;
  // A send's screenshots by document id: still to check, or checked (the compact card says which).
  const pendingShotIds = new Set(shots.filter(pendingTimeCheck).map((d) => d.id));
  const shotIds = new Set(shots.map((d) => d.id));
  const setTimeState = (u: DriverUpdate): TimeState =>
    u.items.some((m) => pendingShotIds.has(m.id)) ? 'pending' : u.items.some((m) => shotIds.has(m.id)) ? 'confirmed' : null;

  return (
    <Wrap style={{ paddingVertical: 8 }}>
      {extraStopNote(trip) ? (
        <Text style={{ fontSize: 12, fontWeight: '600', color: '#B54708', paddingHorizontal: 12, paddingVertical: 6 }}>{extraStopNote(trip)}</Text>
      ) : null}
      {(trip.step_backs ?? []).slice(0, 3).map((b, k) => (
        <View key={`${b.at}-${k}`} style={s.backNote}>
          <Undo2 size={14} color="#5B34B0" />
          <View style={{ flex: 1 }}>
            <Text style={s.backNoteTitle}>
              Taken back by {b.by ?? 'the office'} · {f.smart(b.at)}{b.undone ? ' · undone' : ''}
            </Text>
            <Text style={s.backNoteText}>
              {b.from ? `${b.from} → ` : ''}{b.to ?? 'an earlier step'}
              {b.photos && b.photos.count > 0
                ? ` · ${b.photos.count} photo${b.photos.count === 1 ? '' : 's'} ${b.photos.choice === 'move' ? `moved to ${b.photos.moved_to ?? 'the redone step'}` : b.photos.choice === 'remove' ? 'removed' : 'left as they were'}`
                : ''}
            </Text>
            {b.can_undo && onUndoStepBack ? (
              <TouchableOpacity style={s.restore} onPress={onUndoStepBack} hitSlop={6} accessibilityRole="button">
                <Text style={s.restoreText}>Undo</Text>
              </TouchableOpacity>
            ) : null}
            {b.photos?.removed_at && (b.photos.restorable ?? 0) > 0 && onRestorePhotos && !b.can_undo ? (
              <TouchableOpacity style={s.restore} onPress={() => onRestorePhotos(b.photos!.removed_at!)} hitSlop={6} accessibilityRole="button">
                <Text style={s.restoreText}>Restore {b.photos.restorable} photo{b.photos.restorable === 1 ? '' : 's'}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ))}
      {purged ? (
        <View style={s.purged}>
          <ImageIcon size={13} color={MUTED} />
          <Text style={s.purgedText}>
            {purged.count} {purged.count === 1 ? 'photo/video' : 'photos/videos'} from this trip were deleted on {f.date(purged.purged_at)}, {purged.retention_days} days after the trip ended.
          </Text>
        </View>
      ) : null}
      {/* One row of tools instead of stacked bars: fix the driver's steps, or the stop times. */}
      {/* Stops are added and changed by the office: the driver's "Not at …? Add a stop" is the exception
          (owner 17 Nov; Lazin 15 Nov #9749: "Riyadh Taif Mecca … can we edit it in between?"). */}
      {editStops || onStepBack || stops.some((st) => st.actual_arrival) || shots.length > 0 ? (
        <View style={s.tools}>
          {onStepBack ? (
            <TouchableOpacity style={s.tool} activeOpacity={0.75} onPress={onStepBack} accessibilityRole="button" accessibilityLabel="Undo the driver's step, or start: take the trip back to an earlier step">
              <Undo2 size={15} color={INK} />
              {/* Says what it does (TestFlight 9 Nov: "driver started by mistake, how to undo"). */}
              <Text style={s.toolText} numberOfLines={1}>{"Undo driver's step"}</Text>
            </TouchableOpacity>
          ) : null}
          {stops.some((st) => st.actual_arrival) || shots.length > 0 ? (
            <TouchableOpacity style={s.tool} activeOpacity={0.75} onPress={() => onCheckTimes()} accessibilityRole="button" accessibilityLabel="Edit stop times">
              <Clock3 size={15} color={INK} />
              <Text style={s.toolText} numberOfLines={1}>Edit times</Text>
            </TouchableOpacity>
          ) : null}
          {editStops ? (
            <TouchableOpacity style={s.tool} activeOpacity={0.75} onPress={editStops} accessibilityRole="button" accessibilityLabel="Add, move or remove stops not reached yet">
              <MapPin size={15} color={INK} />
              <Text style={s.toolText} numberOfLines={1}>Edit stops</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
      {/* A driver's-log trip does its time checks in the Driver's screenshots list above — one place, not two (client 2 Nov). */}
      {pendingShots > 0 && driverLogOf(trip).length === 0 ? (
        <TouchableOpacity style={s.timesBar} activeOpacity={0.8} onPress={() => onCheckTimes()}>
          <Clock3 size={14} color={ACT} />
          <Text style={s.timesText}>{pendingShots} screenshot{pendingShots === 1 ? '' : 's'} · check the stop times</Text>
          <Text style={s.timesCta}>Check</Text>
        </TouchableOpacity>
      ) : null}
      {stops.map((st, i) => {
        // progress counts every stop; i is this (maybe shorter) list's.
        const at = allStops.indexOf(st);
        const done = phase === 'done' || !!st.actual_arrival || (phase === 'active' && at <= progress.last);
        const logged = progress.fromLog.get(st.id);
        const isNext = at === nextIdx;
        const last = i === stops.length - 1;
        const timing = stopTiming(trip, st);
        // The loading time is only roughly set by the office, so being after it is said quietly, never
        // as a red "late" (TestFlight 25 Dec, TRP-0703: "don't highlight this much").
        const load = timing.role === 'load';
        const late = load ? null : timing.late;
        const afterPlan = load && timing.late != null && timing.late > ON_TIME_GRACE_MIN ? timing.late : null;
        const behind = timing.behind;
        const pr = phase === 'done' ? null : stopProjection(trip, st, live);
        const projection = pr ? projectionLine(pr, f) : null;
        const delay = delayText(st);
        const sets = updates.filter((u) => u.stop?.id === st.id);
        const check = docs.find((d) => pendingTimeCheck(d) && d.ai_extracted_json?.stop_id === st.id);
        // Is this stop's time read off the customer's screenshot yet? (TestFlight: "show whether the time is confirmed or needs to confirm")
        const stopShots = shots.filter((d) => d.ai_extracted_json?.stop_id === st.id);
        // Customer-app trips check screenshots in the Driver's screenshots card above — not again per stop (owner 4 Nov: simpler).
        const timeState: TimeState = oneFlow ? null : check ? 'pending' : stopShots.length ? 'confirmed' : null;
        // Time on the road to the next stop, like the customer's app shows it (TestFlight: "show taken transit time").
        const nextSt = stops[i + 1];
        const leftAt = isDropoff(st) ? st.actual_departure ?? st.actual_arrival : st.actual_departure;
        // Offloading then loading at the same place isn't a drive.
        const samePlace = !!nextSt && stopName(nextSt, i + 1) === stopName(st, i);
        const transit = nextSt?.actual_arrival && leftAt && !samePlace ? (Date.parse(nextSt.actual_arrival) - Date.parse(leftAt)) / 60_000 : null;
        // Reached before the truck left the stop before it: no time on the road can be shown, so say which time to fix.
        const sameAsPrev = i > 0 && stopName(stops[i - 1], i - 1) === stopName(st, i);
        const tooEarly = i > 0 && !dutyTrip ? arrivedTooEarly(stops[i - 1], st, sameAsPrev) : null;
        const pinNeeded = (phase === 'planned' || phase === 'active') && !st.actual_arrival && needsPin(st);
        // Driver photos at this stop that carry a GPS fix — a better pin than a guessed one.
        const gpsPhotos = photoPinsForStop(updates, st.id).length;
        const bubbleBg = phase === 'cancelled' ? '#D6D3D1' : done ? TONE.green.dot : isNext ? TONE.blue.dot : phase === 'planned' ? '#F5F2FD' : Colors.white;
        const bubbleBorder = done || isNext || phase === 'cancelled' ? 'transparent' : phase === 'planned' ? '#B7A6EC' : '#B8BCC8';
        const leg = legs.round && legs.ret.includes(st) ? ' · return' : '';
        const heading = legStart?.get(st.id);
        const times = st.actual_arrival
          ? `arrived ${f.smart(st.actual_arrival)}${st.actual_departure ? ` · left ${f.time(st.actual_departure)}` : ''}`
          : logged ? `screenshot sent here ${f.smart(logged.at)}`
          : done ? 'passed · no time yet'
          // A stop in between is expected on pace from the TT; only the leg's last stop has a deadline.
          : timing.due ? `${timing.role === 'pace' ? 'expected about' : 'due'} ${f.smart(timing.due)}` : st.planned_arrival ? `planned ${f.smart(st.planned_arrival)}` : 'no time planned';

        return (
          <React.Fragment key={st.id}>
          {heading?.title ? (
            <View style={[s.legHead, i > 0 && s.legHeadGap]}>
              <Text style={[s.legHeadText, heading.current && { color: TONE.blue.fg }]}>{heading.title}</Text>
              {heading.current ? <Chip label="Now" tone="blue" /> : null}
            </View>
          ) : null}
          <View
            style={[s.row, isNext && s.rowNext, st.id === focusStopId && s.rowFocus]}
            onLayout={onStopLayout ? (e) => onStopLayout(st.id, e.nativeEvent.layout.y) : undefined}
          >
            <View style={s.rail}>
              <View style={[s.bubble, { backgroundColor: bubbleBg, borderColor: bubbleBorder }, isNext && s.bubbleNext]}>
                {done ? <Check size={13} color={Colors.white} strokeWidth={3.2} /> : (
                  <Text style={[s.bubbleText, isNext && { color: Colors.white }, phase === 'planned' && { color: '#5B34B0' }]}>{i + 1}</Text>
                )}
              </View>
              {!last ? (
                <View style={[s.line, { backgroundColor: done && phase !== 'cancelled' ? TONE.green.dot : '#DDE0E8' }]}>
                  {/* Actual time on the road (left this stop → reached the next), in the middle of the line — as the customer's app (iMile) shows it. */}
                  {transit != null && transit >= 0 ? (
                    <View style={s.transitWrap} pointerEvents="none" accessibilityLabel={`${minutesText(transit)} on the road to ${stopName(nextSt, i + 1)}`}>
                      <Text style={s.transitPill}>{shortDuration(transit)}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>

            <View style={[s.body, !last && { paddingBottom: 16 }]}>
              <View style={s.titleRow}>
                <Text style={[s.name, isNext && { fontWeight: '800' }]} numberOfLines={2}>{stopName(st, i)}</Text>
                {/* Never green beside a delay (TestFlight 1 Nov 15:40: "it's delayed but showing in green"):
                    a delay the driver reported here, or the trip flagged Delayed on its way to this stop. */}
                {isNext ? <Chip label={tripDelayed ? 'Next · delayed' : 'Next'} tone={tripDelayed ? 'red' : 'blue'} solid /> : late != null ? (
                  // A few minutes over the TT is shown, in amber; late (red) only past the margin (TestFlight 16 Dec, TRP-0521).
                  <Chip
                    label={late > ON_TIME_GRACE_MIN ? `${minutesText(late)} late` : delay ? 'Delayed' : late > 0 && timing.role === 'deadline' ? `${minutesText(late)} over TT` : 'On time'}
                    tone={late > ON_TIME_GRACE_MIN || delay ? 'red' : late > 0 && timing.role === 'deadline' ? 'amber' : 'green'}
                  />
                ) : behind != null ? (
                  // A stop in between is never "late": behind pace is a warning (owner, 15 Nov).
                  <Chip label={behind > ON_TIME_GRACE_MIN ? `${minutesText(behind)} behind pace` : delay ? 'Delayed' : 'On pace'} tone={behind > ON_TIME_GRACE_MIN ? 'amber' : delay ? 'red' : 'green'} />
                ) : delay ? <Chip label="Delayed" tone="red" /> : load && timing.late != null && afterPlan == null ? <Chip label="On time" tone="green" /> : null}
              </View>
              {/* What happens here, at a glance (Lazin 21 Oct: "can't tell what happened where"). */}
              <Text style={s.muted}>
                <Text style={[s.kind, isDropoff(st) ? s.kindOff : s.kindLoad]}>{isDropoff(st) ? 'Offload' : st.stop_type === 'Pickup' ? 'Load' : st.stop_type}</Text>
                {leg}{st.actual_arrival ? '' : ` · ${times}`}
              </Text>
              {/* The leg's last stop, going on as it is (owner, 15 Nov): the warning while there is time to act. */}
              {projection ? (
                <Text style={[s.timeNote, { color: projection.tone === 'bad' ? '#B42318' : projection.tone === 'warn' ? '#B45309' : '#15803D', fontWeight: '700' }]}>
                  {projection.text}
                </Text>
              ) : null}
              {st.actual_arrival ? (() => {
                const { behind: behindMin, role, due, dwell, movedDue, ttFrom } = timing;
                const lateMin = afterPlan != null ? null : timing.late;
                const byTT = ttFrom === 'saved' ? "by the customer's saved TT" : ttFrom === 'way_out' ? "by the way out's TT" : 'by transit time';
                const pace = role === 'pace';
                return (
                  <>
                    {/* Planned vs real, side by side. A stop in between shows when it was expected on pace. */}
                    <View style={s.timeGrid}>
                      {/* The leg's last stop is due by the TT from leaving the loading, not at its booked time
                          (TestFlight 20 Dec, TRP-0608: "planned time should be calculated as TT .. 4:26"). */}
                      <TimeCell label={pace && due ? 'EXPECTED' : role === 'deadline' && due ? 'DUE' : 'PLANNED'} f={f} iso={pace || role === 'deadline' ? due ?? st.planned_arrival : st.planned_arrival} />
                      <TimeCell label="ARRIVED" f={f} iso={st.actual_arrival} tone={(lateMin != null && lateMin > ON_TIME_GRACE_MIN) || delay ? 'red' : behindMin != null && behindMin > ON_TIME_GRACE_MIN ? undefined : lateMin != null || behindMin != null ? 'green' : undefined} />
                      {isDropoff(st) ? null : <TimeCell label="LEFT" f={f} iso={st.actual_departure} empty={phase === 'active' ? 'Still there' : '—'} />}
                    </View>
                    <Text style={s.timeNote}>
                      {pace
                        ? behindMin == null ? 'No transit time to pace by' : behindMin > ON_TIME_GRACE_MIN ? `${minutesText(behindMin)} behind pace` : delay ? 'Delay reported' : behindMin < -ON_TIME_GRACE_MIN ? `${minutesText(behindMin)} ahead of pace` : 'On pace'
                        : afterPlan != null ? `${minutesText(afterPlan)} after the planned time${delay ? ' · delay reported' : ''}`
                        : lateMin == null ? 'No planned time' : lateMin > ON_TIME_GRACE_MIN ? `${minutesText(lateMin)} late` : delay ? 'Delay reported'
                        : lateMin > 0 && role === 'deadline' ? `${minutesText(lateMin)} over TT · within the ${ON_TIME_GRACE_MIN} min margin`
                        : lateMin < -ON_TIME_GRACE_MIN ? `${minutesText(lateMin)} early` : 'On time'}
                      {dwell != null && !isDropoff(st) ? ` · ${minutesText(dwell)} at the stop` : ''}
                      {!pace && movedDue ? (role === 'deadline' ? ` · due ${byTT}${st.planned_arrival ? `, booked ${f.time(st.planned_arrival)}` : ''}` : ` · due ${f.time(movedDue)} ${byTT}`) : ''}
                    </Text>
                  </>
                );
              })() : null}

              {tooEarly ? (
                <TouchableOpacity style={s.early} activeOpacity={0.8} onPress={() => (onSetStopTime ?? onCheckTimes)(st.id)} accessibilityRole="button" accessibilityLabel={`Check the time at ${stopName(st, i)}`}>
                  <Clock3 size={13} color="#B54708" />
                  <Text style={s.earlyText}>{sameAsPrev ? `Earlier than the stop before, at the same place (${f.time(tooEarly)}). Check the time.` : `Arrived before leaving ${stopName(stops[i - 1], i - 1)} (${f.time(tooEarly)}). Check the time to see the time taken.`}</Text>
                </TouchableOpacity>
              ) : null}

              {delay ? (
                <View style={s.delay}>
                  <TriangleAlert size={13} color="#912018" />
                  <Text style={s.delayText}>{delay}</Text>
                </View>
              ) : null}

              {/* Small chips on one line instead of stacked banners. */}
              {/* A customer-app trip's done stop doesn't need a pin any more: no chip (owner, 11 Nov: clutter). */}
              {pinNeeded || (needsPin(st) && gpsPhotos > 0 && !(oneFlow && st.actual_arrival)) || (check && sets.length === 0) ? (
                <View style={s.hints}>
                  {pinNeeded || (needsPin(st) && gpsPhotos > 0 && !(oneFlow && st.actual_arrival)) ? (
                    <TouchableOpacity style={s.hint} activeOpacity={0.8} onPress={() => onSetPin(st)} accessibilityRole="button">
                      {gpsPhotos > 0 ? <Crosshair size={12} color={MUTED} /> : <MapPin size={12} color={MUTED} />}
                      <Text style={s.hintText}>
                        {gpsPhotos > 0 ? (pinNeeded ? 'Set pin from GPS' : 'Pin: use GPS') : 'Set pin'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  {check && sets.length === 0 && !oneFlow ? (
                    <TouchableOpacity style={[s.hint, s.hintAct]} activeOpacity={0.8} onPress={() => onCheckTimes(st.id)} accessibilityRole="button">
                      <Clock3 size={12} color={ACT} />
                      <Text style={[s.hintText, { color: ACT }]}>Check time</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}

              {sets.map((u, k) => (
                <PhotoSet key={u.key} u={u} f={f} onOpen={(i) => onOpenPhotos(u, i)} onSend={() => onSendUpdate(u)}
                  timeState={oneFlow ? setTimeState(u) : k === 0 ? timeState : null} onCheckTime={() => onCheckTimes(st.id)} compact={oneFlow} />
              ))}

              <View style={s.links}>
                {Number.isFinite(st.location_lat) && (st.location_lat || st.location_lng) ? (
                  <TouchableOpacity style={s.link} onPress={() => Linking.openURL(mapsLink(st.location_lat, st.location_lng)).catch(() => {})} hitSlop={6}>
                    <Navigation size={13} color="#2449A8" />
                    <Text style={s.linkText}>Directions</Text>
                  </TouchableOpacity>
                ) : null}
                {/* An exact pin can still be wrong (another gate, another warehouse): change it before
                    the truck gets there (TestFlight 15 Nov, TRP-0344: "Add pin option" on Riyadh). */}
                {(phase === 'planned' || phase === 'active') && !st.actual_arrival && !needsPin(st) ? (
                  <TouchableOpacity style={s.link} onPress={() => onSetPin(st)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Change the pin of ${stopName(st, i)}`}>
                    <MapPin size={13} color="#2449A8" />
                    <Text style={s.linkText}>Change pin</Text>
                  </TouchableOpacity>
                ) : null}
                {onDelayReason && st.actual_arrival && phase !== 'cancelled' && ((late != null && late > ON_TIME_GRACE_MIN) || (behind != null && behind > ON_TIME_GRACE_MIN) || delay || (tripDelayed && !load)) ? (
                  <TouchableOpacity style={s.link} onPress={() => onDelayReason(st)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Why ${stopName(st, i)} was late`}>
                    <TriangleAlert size={13} color="#B42318" />
                    <Text style={[s.linkText, { color: '#B42318' }]}>{delay ? 'Delay reason' : 'Add delay reason'}</Text>
                  </TouchableOpacity>
                ) : null}
                {onSetStopTime && !st.actual_arrival && done && phase !== 'cancelled' ? (
                  <TouchableOpacity style={s.link} onPress={() => onSetStopTime(st.id)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Add the time at ${stopName(st, i)}`}>
                    <Clock3 size={13} color="#2449A8" />
                    <Text style={s.linkText}>Add time</Text>
                  </TouchableOpacity>
                ) : null}
                {/* Every trip but a cancelled one: a started trip can still read "planned" (TestFlight 20 Dec, TRP-0618: "Add photo option"). */}
                {onAddMedia && phase !== 'cancelled' ? (
                  <TouchableOpacity style={s.link} onPress={() => onAddMedia(st)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Add a photo, screenshot or video at ${stopName(st, i)}`}>
                    <Camera size={13} color="#2449A8" />
                    <Text style={s.linkText}>Add photo</Text>
                  </TouchableOpacity>
                ) : null}
                {onRemoveStop && phase === 'active' && sets.length === 0 && stopRemovable(trip, st.id) && !stopHasPhotos(trip, st.id) ? (
                  <TouchableOpacity style={s.link} onPress={() => onRemoveStop(st)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Remove the stop ${stopName(st, i)}`}>
                    <Trash2 size={13} color="#B42318" />
                    <Text style={[s.linkText, { color: '#B42318' }]}>Remove stop</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          </View>
          </React.Fragment>
        );
      })}
    </Wrap>
  );
}

/** One time box: the time on its own line (it must never be cut off), the day under it when it isn't today. */
function TimeCell({ label, f, iso, tone, empty = '—' }: { label: string; f: Formatters; iso?: string | null; tone?: 'red' | 'green'; empty?: string }) {
  const time = f.time(iso);
  // Every time says its day, today's too (TestFlight 15 Nov, TRP-0345: "show date similarly in other stops too").
  const day = time ? f.dayMonth(iso) : '';
  return (
    <View style={s.timeCell}>
      <Text style={s.timeLabel}>{label}</Text>
      <Text style={[s.timeValue, tone === 'red' && { color: '#B42318' }, tone === 'green' && { color: '#15803D' }]} numberOfLines={1}>{time || empty}</Text>
      {day ? <Text style={s.timeDay} numberOfLines={1}>{day}</Text> : null}
    </View>
  );
}

const THUMBS = 4;
const isVideo = (m: LiveMediaItem) => m.kind === 'video' || !!m.mime?.startsWith('video/');

type TimeState = 'confirmed' | 'pending' | null;

/** One photo set at a stop: the pictures themselves, each marked sent or not, and whether the customer has them. */
function PhotoSet({ u, f, onOpen, onSend, timeState, onCheckTime, compact }: {
  u: DriverUpdate; f: Formatters; onOpen: (index: number) => void; onSend: () => void;
  /** Whether the stop's time has been checked against the customer-app screenshot. */
  timeState?: TimeState; onCheckTime?: () => void;
  /**
   * Customer-app trip (one section with the screenshots to check): one short line, the
   * pictures, then Send and Recheck side by side — no "Customer-app screenshots" title,
   * no upload / geotag line unless something is off (owner, 11 Nov: "very confusing").
   */
  compact?: boolean;
}) {
  if (compact) return <CompactSet u={u} f={f} onOpen={onOpen} onSend={onSend} onRecheck={onCheckTime} timeState={timeState} />;
  const status = sendStatus(u);
  // One photo sent is enough: the set is done, the unsent photos keep their "not sent" mark.
  const sent = status.state !== 'unsent';
  const shown = u.items.slice(0, THUMBS);
  const extra = u.items.length - shown.length;
  return (
    <View style={[s.set, sent ? s.setSent : s.setUnsent]}>
      <Text style={s.setTitle}>{updateTitle(u)} · {u.items.length}{u.stage === 'log' ? '' : ` ${u.items.length === 1 ? 'photo' : 'photos'}`}</Text>
      {(() => {
        // When they were taken and when they reached us — a big gap means the phone was offline.
        const taken = u.items.map((m) => m.captured_at).sort();
        const uploaded = u.items.map((m) => m.uploaded_at).filter((x): x is string => !!x).sort();
        const gps = u.items.filter((m) => m.gps).length;
        const moved = u.items.filter((m) => m.moved_at).length;
        return (
          <>
            <Text style={s.setMeta} numberOfLines={2}>
              Taken {f.smart(taken[0])}{taken.length > 1 && f.time(taken[taken.length - 1]) !== f.time(taken[0]) ? `–${f.time(taken[taken.length - 1])}` : ''}
              {uploaded.length ? ` · uploaded ${f.smart(uploaded[uploaded.length - 1])}` : ''}
              {` · ${gps === u.items.length ? 'all geotagged' : gps > 0 ? `${gps} geotagged` : 'no GPS'}`}
            </Text>
            {uploadedByText(u.items) ? <Text style={s.setMeta} numberOfLines={2}>{uploadedByText(u.items)}</Text> : null}
            {moved > 0 ? (
              <View style={s.movedTag}>
                <ArrowRightLeft size={11} color="#5B34B0" />
                <Text style={s.movedTagText}>{moved === u.items.length ? 'Moved here by the office' : `${moved} moved here by the office`}</Text>
              </View>
            ) : null}
          </>
        );
      })()}
      <View style={s.thumbs}>
        {shown.map((m, i) => {
          const uri = isVideo(m) ? null : resolveMediaUrl(m.url);
          const mSent = u.sent_ids.includes(m.id);
          return (
            <TouchableOpacity key={m.id} style={s.thumb} activeOpacity={0.85} onPress={() => { tap(); onOpen(i); }}
              accessibilityRole="imagebutton" accessibilityLabel={`${updateTitle(u)} photo ${i + 1}, ${mSent ? 'sent' : 'not sent'}`}>
              {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} /> : (
                <View style={[StyleSheet.absoluteFill, s.thumbEmpty, isVideo(m) && { backgroundColor: INK }]}>
                  {isVideo(m) ? <Play size={16} color={Colors.white} fill={Colors.white} /> : <ImageOff size={16} color="#A1A1AA" />}
                </View>
              )}
              <View style={[s.tick, { backgroundColor: mSent ? WA : '#A1A1AA' }]}>
                {mSent ? <CheckCheck size={10} color={Colors.white} strokeWidth={3} /> : <Clock3 size={10} color={Colors.white} strokeWidth={3} />}
              </View>
              {i === shown.length - 1 && extra > 0 ? <View style={s.more}><Text style={s.moreText}>+{extra}</Text></View> : null}
            </TouchableOpacity>
          );
        })}
        {timeState ? (
          <TouchableOpacity style={[s.timeState, timeState === 'confirmed' ? s.timeOk : s.timeTodo]} onPress={() => { tap(); onCheckTime?.(); }} activeOpacity={0.8}
            accessibilityRole="button" accessibilityLabel={timeState === 'confirmed' ? 'Time confirmed. Open Check times' : 'Time needs confirming. Check it'}>
            {timeState === 'confirmed' ? <CircleCheck size={15} color="#15803D" /> : <Clock3 size={15} color={ACT} />}
            <View style={{ flexShrink: 1 }}>
              <Text style={[s.timeStateTitle, { color: timeState === 'confirmed' ? '#15803D' : ACT }]}>
                {timeState === 'confirmed' ? 'Time confirmed' : 'Time to confirm'}
              </Text>
              <Text style={s.timeStateSub}>{timeState === 'confirmed' ? (checkedByText(u.items) ? `by ${checkedByText(u.items)}` : 'Checked on the screenshot') : 'Tap to check it'}</Text>
            </View>
          </TouchableOpacity>
        ) : null}
      </View>
      <View style={s.setFoot}>
        {sent ? <CheckCheck size={14} color={WA} strokeWidth={2.5} /> : <Clock3 size={14} color={MUTED} strokeWidth={2.4} />}
        <Text style={[s.setStatus, { color: sent ? WA_INK : MUTED }]} numberOfLines={2}>{status.text}</Text>
        <TouchableOpacity style={[s.setSend, sent && s.setSendAgain]} onPress={() => { tap(); onSend(); }} hitSlop={6}
          accessibilityLabel={status.state === 'partial' ? 'Send more on WhatsApp' : sent ? 'Send again on WhatsApp' : 'Send on WhatsApp'}>
          <MessageCircle size={13} color={sent ? WA_INK : Colors.white} strokeWidth={2.4} />
          <Text style={[s.setSendText, sent && { color: WA_INK }]}>{status.state === 'partial' ? 'More' : sent ? 'Again' : 'Send'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function CompactSet({ u, f, onOpen, onSend, onRecheck, timeState }: {
  u: DriverUpdate; f: Formatters; onOpen: (index: number) => void; onSend: () => void; onRecheck?: () => void;
  /** Checked or still to check — the button says which (TestFlight 16 Nov, TRP-0347: both read "Recheck time"). */
  timeState?: TimeState;
}) {
  const toCheck = timeState === 'pending';
  const status = sendStatus(u);
  const sent = status.state !== 'unsent';
  const shown = u.items.slice(0, THUMBS);
  const extra = u.items.length - shown.length;
  const taken = u.items.map((m) => m.captured_at).sort();
  const uploaded = u.items.map((m) => m.uploaded_at).filter((x): x is string => !!x).sort();
  // Only what needs attention: a late upload (phone offline) or no GPS.
  const lateUpload = uploaded.length && taken.length && Date.parse(uploaded[uploaded.length - 1]) - Date.parse(taken[0]) > 15 * 60_000;
  const noGps = u.items.every((m) => !m.gps);
  const n = u.items.length;
  const kind = u.stage === 'log' && u.screenshots !== false ? 'screenshot' : 'photo';
  return (
    <View style={s.cset}>
      <Text style={s.csetMeta} numberOfLines={1}>
        {n} {kind}{n === 1 ? '' : 's'} · {f.time(taken[0])}
        {lateUpload ? <Text style={{ color: '#B54708' }}>{` · uploaded ${f.time(uploaded[uploaded.length - 1])}`}</Text> : null}
        {noGps ? <Text style={{ color: '#B54708' }}> · no GPS</Text> : null}
      </Text>
      {uploadedByText(u.items) ? <Text style={s.csetMeta} numberOfLines={2}>{uploadedByText(u.items)}</Text> : null}
      <View style={s.thumbs}>
        {shown.map((m, i) => {
          const uri = isVideo(m) ? null : resolveMediaUrl(m.url);
          const mSent = u.sent_ids.includes(m.id);
          return (
            <TouchableOpacity key={m.id} style={s.thumb} activeOpacity={0.85} onPress={() => { tap(); onOpen(i); }}
              accessibilityRole="imagebutton" accessibilityLabel={`${kind} ${i + 1}, ${mSent ? 'sent' : 'not sent'}`}>
              {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} /> : (
                <View style={[StyleSheet.absoluteFill, s.thumbEmpty, isVideo(m) && { backgroundColor: INK }]}>
                  {isVideo(m) ? <Play size={16} color={Colors.white} fill={Colors.white} /> : <ImageOff size={16} color="#A1A1AA" />}
                </View>
              )}
              {mSent ? <View style={[s.tick, { backgroundColor: WA }]}><CheckCheck size={10} color={Colors.white} strokeWidth={3} /></View> : null}
              {i === shown.length - 1 && extra > 0 ? <View style={s.more}><Text style={s.moreText}>+{extra}</Text></View> : null}
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={s.csetFoot}>
        <TouchableOpacity style={[s.csetSend, sent && s.csetSendDone]} onPress={() => { tap(); onSend(); }} activeOpacity={0.85}
          accessibilityRole="button" accessibilityLabel={sent ? 'Sent to the customer. Send again on WhatsApp' : 'Send to the customer on WhatsApp'}>
          {sent ? <CheckCheck size={15} color={WA_INK} strokeWidth={2.6} /> : <MessageCircle size={15} color={Colors.white} strokeWidth={2.4} />}
          <Text style={[s.csetSendText, sent && { color: WA_INK }]} numberOfLines={1}>{sent ? 'Sent' : 'Send update'}</Text>
        </TouchableOpacity>
        {onRecheck ? (
          <TouchableOpacity style={[s.csetRecheck, toCheck && s.csetCheck]} onPress={() => { tap(); onRecheck(); }} activeOpacity={0.85} accessibilityRole="button"
            accessibilityLabel={toCheck ? 'Time not confirmed yet. Check the time on this screenshot' : 'Time confirmed. Recheck the time on this screenshot'}>
            <Clock3 size={15} color={toCheck ? ACT : INK} />
            <Text style={[s.csetRecheckText, toCheck && { color: ACT }]}>{toCheck ? 'Check time' : 'Recheck time'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {timeState ? (
        <View style={s.csetTime}>
          {toCheck ? <Clock3 size={13} color={ACT} /> : <CircleCheck size={13} color="#15803D" />}
          <Text style={[s.csetTimeText, { color: toCheck ? ACT : '#15803D' }]}>{toCheck ? 'Time not confirmed yet' : checkedByText(u.items) ? `Time confirmed by ${checkedByText(u.items)}` : 'Time confirmed'}</Text>
        </View>
      ) : null}
      {sent ? <Text style={s.csetStatus} numberOfLines={1}>{status.text}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  cset: { marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ECECEF' },
  csetMeta: { fontSize: 12.5, fontWeight: '600', color: MUTED, marginBottom: 8 },
  csetFoot: { flexDirection: 'row', gap: 8, marginTop: 10 },
  csetSend: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 40, borderRadius: 12, backgroundColor: WA },
  csetSendDone: { backgroundColor: WA_LIGHT },
  csetSendText: { flexShrink: 1, fontSize: 14, fontWeight: '800', color: Colors.white },
  csetRecheck: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1.5, borderColor: '#D4D4D8', backgroundColor: Colors.white },
  csetRecheckText: { fontSize: 14, fontWeight: '800', color: INK },
  csetCheck: { borderColor: ACT_LINE, backgroundColor: ACT_BG },
  csetTime: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  csetTimeText: { fontSize: 12, fontWeight: '700' },
  csetStatus: { fontSize: 11.5, color: WA_INK, marginTop: 6 },
  kind: { fontWeight: '800' },
  kindLoad: { color: '#1D4ED8' },
  kindOff: { color: '#B54708' },
  backNote: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginHorizontal: 8, marginTop: 4, marginBottom: 6, padding: 10, borderRadius: 12, backgroundColor: '#F5F2FD' },
  backNoteTitle: { fontSize: 12, fontWeight: '800', color: '#4A2A93' },
  backNoteText: { fontSize: 13, color: INK, marginTop: 1, lineHeight: 18 },
  restore: { alignSelf: 'flex-start', marginTop: 6, backgroundColor: '#FFFFFF', borderRadius: 999, borderWidth: 1, borderColor: '#D9CFF5', paddingHorizontal: 10, paddingVertical: 4 },
  restoreText: { fontSize: 12, fontWeight: '800', color: '#4A2A93' },
  timeGrid: { flexDirection: 'row', gap: 6, marginTop: 8 },
  timeCell: { flex: 1, backgroundColor: '#F6F7F9', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 6 },
  timeLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5, color: '#8A8A96' },
  timeValue: { fontSize: 14, fontWeight: '700', color: INK, marginTop: 1, fontVariant: ['tabular-nums'] },
  timeDay: { fontSize: 11, fontWeight: '600', color: '#8A8A96', marginTop: 1 },
  timeNote: { fontSize: 13, color: MUTED, marginTop: 6 },
  setMeta: { fontSize: 12, color: MUTED, marginTop: -2, marginBottom: 6 },
  movedTag: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: '#F5F2FD', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, marginBottom: 6 },
  movedTagText: { fontSize: 11, fontWeight: '700', color: '#5B34B0' },
  muted: { fontSize: 12, color: MUTED, marginTop: 2 },
  legHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 2 },
  legHeadGap: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#ECECEF' },
  legHeadText: { flex: 1, fontSize: 12, fontWeight: '800', color: MUTED, letterSpacing: 0.2 },
  row: { flexDirection: 'row', gap: 12, paddingTop: 8, marginHorizontal: -6, paddingHorizontal: 6, borderRadius: 14 },
  rowNext: { backgroundColor: '#F3F6FD' },
  rowFocus: { backgroundColor: '#FFF4E5' },
  rail: { alignItems: 'center', width: 26 },
  bubble: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  bubbleNext: { shadowColor: '#2F5FD0', shadowOpacity: 0.35, shadowRadius: 6, shadowOffset: { width: 0, height: 0 }, elevation: 3 },
  bubbleText: { fontSize: 12, fontWeight: '800', color: MUTED },
  line: { flex: 1, width: 2, marginTop: 4, borderRadius: 1 },
  body: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, fontSize: 14, fontWeight: '700', color: INK },
  delay: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 7, backgroundColor: '#FDEDEB', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6 },
  early: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 7, backgroundColor: '#FFFAEB', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6 },
  earlyText: { flex: 1, fontSize: 12, fontWeight: '600', color: '#B54708' },
  delayText: { flex: 1, fontSize: 12, fontWeight: '600', color: '#912018' },
  hints: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#F4F4F5', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: '#E4E4E7' },
  hintAct: { backgroundColor: ACT_BG, borderColor: ACT_LINE },
  hintText: { fontSize: 12, fontWeight: '700', color: '#52525B' },
  links: { flexDirection: 'row', gap: 16, marginTop: 7 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  linkText: { fontSize: 12, fontWeight: '700', color: '#2449A8' },
  // Wraps: with Edit stops there are three, and "Undo driver's step" was cut off.
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4, marginBottom: 8 },
  tool: { flexGrow: 1, flexBasis: 140, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 12, backgroundColor: Colors.white, borderWidth: 1.5, borderColor: '#D4D4D8' },
  toolText: { fontSize: 13.5, fontWeight: '700', color: INK },
  timesBar: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 4, marginBottom: 6, backgroundColor: ACT_BG, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 10, borderWidth: 1, borderColor: ACT_LINE },
  timesText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: ACT },
  timesCta: { fontSize: 13, fontWeight: '800', color: ACT },
  purged: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 4, marginBottom: 4, backgroundColor: '#F2F3F6', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 7 },
  purgedText: { flex: 1, fontSize: 12, fontWeight: '600', color: MUTED },
  set: { marginTop: 8, borderRadius: 12, padding: 9, gap: 8, borderWidth: 1 },
  setSent: { backgroundColor: '#F4FBF6', borderColor: WA_LIGHT },
  setUnsent: { backgroundColor: Colors.white, borderColor: '#E4E4E7' },
  setTitle: { fontSize: 12, fontWeight: '700', color: INK },
  // Wraps: next to one or two photos the time chip fills the space beside them; with more it drops to its own line.
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  timeState: { flexGrow: 1, flexBasis: 150, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 7, borderWidth: 1 },
  timeOk: { backgroundColor: '#ECFDF3', borderColor: '#ABEFC6' },
  timeTodo: { backgroundColor: ACT_BG, borderColor: ACT_LINE },
  timeStateTitle: { fontSize: 12.5, fontWeight: '800' },
  timeStateSub: { fontSize: 11, color: MUTED, marginTop: 1 },
  transitWrap: { position: 'absolute', top: '50%', left: -24, width: 50, alignItems: 'center', marginTop: -11 },
  // Plain grey text breaking the line, like iMile's "2.8h".
  transitPill: { fontSize: 12, fontWeight: '600', color: '#8A8A96', backgroundColor: Colors.white, paddingHorizontal: 2, paddingVertical: 3, fontVariant: ['tabular-nums'] },
  thumb: { width: 60, height: 60, borderRadius: 10, overflow: 'hidden', backgroundColor: '#E4E7EE' },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#E4E7EE' },
  tick: { position: 'absolute', right: 4, bottom: 4, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: Colors.white },
  more: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(62,60,61,0.6)', alignItems: 'center', justifyContent: 'center' },
  moreText: { fontSize: 15, fontWeight: '700', color: Colors.white },
  setFoot: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  setStatus: { flex: 1, fontSize: 12, fontWeight: '600' },
  setSend: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 10, borderRadius: 8, backgroundColor: WA },
  setSendAgain: { backgroundColor: WA_LIGHT },
  setSendText: { fontSize: 12, fontWeight: '800', color: Colors.white },
});
