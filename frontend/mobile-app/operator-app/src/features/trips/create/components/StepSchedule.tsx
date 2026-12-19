/** Step 2 — when: one trip's pickup and drop-off, or a monthly contract's days. */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, CalendarCheck, CalendarDays, Check, ChevronLeft, ChevronRight, Clock, Flag, RotateCcw } from 'lucide-react-native';
import { Colors, Spacing, Radius } from '@mercon/mobile-shared/theme/tokens';
import { addDaysToDateStr, dropoffDayOffset, returnLegDayOffsets } from '@mercon/shared-types';
import type { CreateTripForm } from '../useCreateTrip';
import { Chip, ErrorText, Section, Segmented, ValueTile, fmtDay, niceName, tap } from './ui';
import { WhenSheet, type WhenValue } from './WhenSheet';
import { TransitSheet, transitText } from './TransitSheet';
import { RouteTiming } from './RouteTiming';
import { operatorService } from '../../../../lib/operator';
import { ANY_SIZE, placeKey } from '../../../transit/transitModel';
import { runLength } from './StepAssign';

type PickerTarget = 'pickup' | 'dropoff' | 'returnPickup' | 'returnDropoff' | null;

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function StepSchedule({ form, showErrors }: { form: CreateTripForm; showErrors: boolean }) {
  const [picker, setPicker] = useState<PickerTarget>(null);
  const router = useRouter();
  const queryClient = useQueryClient();
  /** "Saved as Given TT …" under the transit tile, per leg, after a save from the sheet. */
  const [savedNote, setSavedNote] = useState<{ out?: { text: string; key: string }; return?: { text: string; key: string } }>({});
  const { slot } = form;
  const issues = form.stepIssues(2);
  const err = (field: string) => (showErrors ? issues.find((i) => i.field === field || i.field === `${field}-${slot.id}`)?.message : undefined);
  const tomorrow = addDaysToDateStr(form.today, 1);

  const suggestedBadge = !form.dropoffTouched && slot.dropoffTime ? <Chip label="Suggested" /> : null;
  const pickupSet = Boolean(slot.pickupTime && (form.daysMode || slot.date));

  // Round trip: the way back runs on its own times, often the next day — a
  // monthly contract says which day of each run ("Day 2"), a single trip a date.
  const round = form.isRoundTrip;
  const dropDay = dropoffDayOffset(slot);
  const retDays = returnLegDayOffsets(slot);
  // Monthly: "Day 2 · Fri 9 Oct" from the first operating day picked; Day 1 is each operating day.
  const firstDay = [...form.selectedDates].sort()[0];
  const dayLabel = (day: number) => `Day ${day + 1}${firstDay ? ` · ${fmtDay(addDaysToDateStr(firstDay, day))}` : ''}`;
  const outboundArrival: WhenValue = { date: slot.dropoffDate || slot.date || form.today, time: slot.dropoffTime, day: dropDay };
  const returnLoad: WhenValue | null = slot.returnPickupTime
    ? { date: slot.returnPickupDate || outboundArrival.date, time: slot.returnPickupTime, day: retDays.pickup ?? dropDay }
    : null;
  const returnHome: WhenValue | null = slot.returnDropoffTime && returnLoad
    ? { date: slot.returnDropoffDate || returnLoad.date, time: slot.returnDropoffTime, day: retDays.arrival ?? returnLoad.day }
    : null;
  const show = (v: WhenValue | null) => (!v ? '' : form.daysMode ? `${dayLabel(v.day ?? 0)} · ${v.time}` : `${fmtDay(v.date)} · ${v.time}`);
  /** Minutes from pickup to the return loading, so the route timing starts the way back there. */
  const returnLoadAt = round && returnLoad && slot.pickupTime ? (returnLoad.day ?? 0) * 1440 + toMin(returnLoad.time) - toMin(slot.pickupTime) : null;
  const returnTo = (slot.returnDestination || '').trim() || slot.origin;
  /** One run, pickup to back home (or to the drop-off without a way back): minutes. */
  const lastEvent = returnHome ?? (slot.dropoffTime ? outboundArrival : null);
  const runMinutes = slot.pickupTime && lastEvent ? (lastEvent.day ?? 0) * 1440 + toMin(lastEvent.time) - toMin(slot.pickupTime) : null;
  const returnFrom = (slot.returnOrigin || '').trim() || slot.destination;
  /** Saves a transit time as the route's Given TT for this customer, every truck size (TestFlight 29 Oct). */
  const saveGivenTT = (leg: 'out' | 'return', from: string, to: string, min: number) => {
    if (!form.customerId || !placeKey(from) || !placeKey(to)) return;
    const key = `${leg}|${placeKey(from)}|${placeKey(to)}|${ANY_SIZE}`;
    operatorService
      .setPlannedTransit(form.customerId, key, min)
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['transit', form.customerId] });
        setSavedNote((n) => ({ ...n, [leg]: { key, text: `✓ Saved ${transitText(min)} as ${company}'s Given TT for ${niceName(from)} → ${niceName(to)}` } }));
      })
      .catch(() => Alert.alert('Couldn’t save the transit time', 'It is still set on this trip. Try again from the transit time.'));
  };
  /**
   * Unticked after saving it here: take the saved Given TT off again, and the "Saved" line with it
   * (TestFlight 31 Oct 11:07: "first I tapped save as JDL … then made it off but still showing saved").
   */
  const unsaveGivenTT = (leg: 'out' | 'return') => {
    const note = savedNote[leg];
    if (!note || !form.customerId) return;
    operatorService
      .clearPlannedTransit(form.customerId, note.key)
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['transit', form.customerId] });
        setSavedNote((n) => ({ ...n, [leg]: undefined }));
      })
      .catch(() => Alert.alert('Couldn’t remove the saved transit time', 'Try again from the transit time.'));
  };
  // Saved TTs belong to one customer (TestFlight 30 Oct: "TT added for iMile should only reflect to them").
  const company = niceName(form.selectedCustomer?.name) || 'this customer';
  const saveLabelFor = (from: string, to: string) =>
    form.customerId && from.trim() && to.trim() ? `Save as ${company}'s Given TT for ${niceName(from)} → ${niceName(to)}` : undefined;
  const saveSub = `Only ${company}'s new trips on this route start with it (every truck size). Other companies keep their own times.`;
  /** Minutes after pickup of a planned time, for the route timing. */
  const afterPickup = (v: WhenValue | null) => (slot.pickupTime && v?.time ? (v.day ?? 0) * 1440 + toMin(v.time) - toMin(slot.pickupTime) : null);
  // Transit time (TestFlight: "transit time option"): pickup + chosen length → planned drop-off.
  const transitMin = afterPickup(slot.dropoffTime ? outboundArrival : null);
  const [transitOpen, setTransitOpen] = useState<'out' | 'back' | null>(null);
  /** Clock time and whole days later, `min` minutes after `from` ("HH:MM"). */
  const later = (from: string, min: number) => {
    const total = toMin(from) + min;
    const time = `${String(Math.floor((total % 1440) / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    return { time, days: Math.floor(total / 1440) };
  };
  const transitAt = (min: number) => later(slot.pickupTime, min);
  const plusDays = (days: number) => (days ? ` (+${days} day${days > 1 ? 's' : ''})` : '');
  // The way back's own transit time (TestFlight 20 Oct: "the way back can't take a transit time"):
  // return loading + length → arrival home.
  const returnTransitMin = returnLoad && returnHome && returnLoadAt != null ? (afterPickup(returnHome) ?? 0) - returnLoadAt : null;
  const setReturnTransit = (min: number, load: WhenValue | null = returnLoad) => {
    if (!load) return;
    const { time, days } = later(load.time, min);
    form.setReturnDropoff(form.daysMode
      ? { returnDropoffTime: time, returnDropoffDay: (load.day ?? 0) + days }
      : { returnDropoffDate: addDaysToDateStr(load.date, days), returnDropoffTime: time });
  };
  // TestFlight 24 Oct: "option where we can tick and same TT comes back way" — the way back
  // takes leg 1's transit time, and keeps it when the return loading or leg 1's transit changes.
  // TestFlight 29 Oct: "TT back always same as leg 1 default" — ticked from the start (kept in the form across steps).
  const sameBack = form.sameBackTransit;
  const setSameBack = form.setSameBackTransit;
  const outTransit = transitMin != null && transitMin > 0 ? transitMin : null;
  const sameBackOn = sameBack && outTransit != null;
  // However leg 1's transit or the return loading was set (tile, drop-off picker, saved time), the way back follows.
  useEffect(() => {
    if (sameBackOn && outTransit != null && returnLoad && returnTransitMin !== outTransit) setReturnTransit(outTransit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sameBackOn, outTransit, returnLoad?.date, returnLoad?.time, returnLoad?.day, returnTransitMin]);
  const toggleSameBack = () => {
    tap();
    const on = !sameBack;
    setSameBack(on);
    if (on && outTransit != null) setReturnTransit(outTransit);
  };
  const setTransit = (min: number) => {
    const { time, days } = transitAt(min);
    form.setDropoff(form.daysMode
      ? { dropoffTime: time, dropoffDay: round ? days : undefined }
      : { dropoffDate: addDaysToDateStr(slot.date || form.today, days), dropoffTime: time });
    if (sameBackOn) setReturnTransit(min);
  };
  const transitTile = (
    <ValueTile
      caption="Transit time"
      value={transitMin != null && transitMin > 0 ? transitText(transitMin) : ''}
      placeholder={pickupSet ? 'Choose' : 'Set pickup first'}
      onPress={() => pickupSet && setTransitOpen('out')}
      style={{ flex: 1 }}
    />
  );
  // Planned vs real transit times of this customer, opened on this truck size; says so when the drop-off
  // still follows a saved time (not once the user set the drop-off by hand).
  const savedLine = (leg: 'out' | 'return') => (savedNote[leg] ? <Text style={styles.savedNote}>{savedNote[leg]!.text}</Text> : null);
  const transitLink = form.customerId ? (
    <TouchableOpacity
      onPress={() => { tap(); router.push({ pathname: '/transit-times', params: { customerId: form.customerId, customerName: form.selectedCustomer?.name ?? '', size: form.vehicleType ?? '' } }); }}
      accessibilityRole="link"
      hitSlop={8}
    >
      <Text style={styles.transitLink}>
        {form.savedOutbound != null && !form.dropoffTouched
          ? `Given TT ${transitText(form.savedOutbound)} for this route · `
          : form.historyTT.out && !form.dropoffTouched
            ? `Suggested ${transitText(form.historyTT.out.minutes)} · from your last ${form.historyTT.out.trips} trips · `
            : ''}See transit times
      </Text>
    </TouchableOpacity>
  ) : null;
  const routeTiming = (
    <RouteTiming
      eta={form.eta}
      pending={form.etaPending}
      startTime={pickupSet ? slot.pickupTime : undefined}
      dutyMinutes={form.dutyMinutes}
      returnLoadAt={returnLoadAt}
      onEditPickup={() => setPicker('pickup')}
      plannedDropoff={{ at: slot.dropoffTime ? afterPickup(outboundArrival) : null, auto: !form.dropoffTouched, onEdit: () => setPicker('dropoff') }}
      plannedReturnLoad={round ? { at: returnLoadAt, onEdit: () => setPicker('returnPickup') } : undefined}
      plannedHome={round ? { at: afterPickup(returnHome), auto: !form.returnDropoffTouched, onEdit: () => (returnLoad ? setPicker('returnDropoff') : setPicker('returnPickup')) } : undefined}
    />
  );

  function wayBack() {
    const homeBadge = !form.returnDropoffTouched && slot.returnDropoffTime ? <Chip label="Suggested" /> : null;
    return (
      <Section icon={RotateCcw} tone="amber" title="Way back" badge={homeBadge}>
        <Text style={styles.legLine} numberOfLines={1}>
          {returnFrom || 'Drop-off'} → {returnTo || 'pickup'}
        </Text>
        <View style={styles.row}>
          <ValueTile caption="Return loading" value={show(returnLoad)} placeholder="Set" onPress={() => setPicker('returnPickup')} error={Boolean(err('returnPickup'))} style={{ flex: 1 }} />
          <ValueTile
            caption="Arrival home"
            value={show(returnHome)}
            placeholder={returnLoad ? 'Set' : '—'}
            onPress={() => returnLoad && setPicker('returnDropoff')}
            error={Boolean(err('returnDropoff'))}
            style={{ flex: 1 }}
          />
        </View>
        {/* TestFlight 30 Oct: the tick sits on the "Transit time back" box itself — ticked (the default) the box
            shows leg 1's time and can't be edited; untick to set the way back's own time. */}
        <View style={[styles.backBox, sameBack && styles.backBoxOn]}>
          <View style={styles.backHead}>
            <Text style={styles.backCaption}>Transit time back</Text>
            <TouchableOpacity style={styles.backSame} onPress={toggleSameBack} activeOpacity={0.7} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: sameBack }}>
              <View style={[styles.box, sameBack && styles.boxOn]}>{sameBack ? <Check size={13} color={Colors.white} strokeWidth={3} /> : null}</View>
              <Text style={styles.sameText}>Same as leg 1</Text>
            </TouchableOpacity>
          </View>
          {sameBack ? (
            <>
              <Text style={[styles.backValue, outTransit == null && styles.backPlaceholder]}>
                {outTransit != null ? transitText(outTransit) : 'Set leg 1’s transit time first'}
              </Text>
              <Text style={styles.backHint}>
                {outTransit == null ? 'The way back takes the same time.' : returnLoad ? 'Arrival home follows it. Untick to set a different time.' : 'Set the return loading — arrival home follows it.'}
              </Text>
            </>
          ) : (
            <TouchableOpacity
              onPress={() => returnLoad && setTransitOpen('back')}
              activeOpacity={0.7}
              disabled={!returnLoad}
              accessibilityRole="button"
              accessibilityLabel="Choose the transit time back"
            >
              <Text style={[styles.backValue, !(returnTransitMin != null && returnTransitMin > 0) && styles.backPlaceholder]}>
                {returnTransitMin != null && returnTransitMin > 0 ? transitText(returnTransitMin) : returnLoad ? 'Choose' : 'Set return loading first'}
              </Text>
              {returnLoad ? <Text style={styles.backHint}>Tap to change.</Text> : null}
            </TouchableOpacity>
          )}
        </View>
        {savedLine('return')}
        <ErrorText>{err('returnPickup') || err('returnDropoff')}</ErrorText>
        {runMinutes && runMinutes > 0 ? (
          <Text style={[styles.hint, runMinutes >= 1440 && form.daysMode && { color: Colors.danger, fontWeight: '600' }]}>
            {`Whole run ${runLength(runMinutes)}.`}
            {runMinutes >= 1440 && form.daysMode ? ' Longer than a day: on back-to-back days one driver and truck are still on the road when the next run starts. Rotate crews on step 3, or leave days between runs.' : ''}
          </Text>
        ) : null}
        {!returnLoad ? (
          <Text style={styles.hint}>When does the truck load for the way back? It can be the next day — set the day and time.</Text>
        ) : (
          <View style={styles.wayBackFoot}>
            <Text style={[styles.hint, { flex: 1, marginTop: 0 }]}>
              {!form.returnDropoffTouched ? 'Arrival home is filled in from the drive back, no rest included. Tap to plan it.' : 'Arrival home set by you.'}
            </Text>
            <TouchableOpacity
              onPress={() => {
                tap();
                form.setReturnPickup({ returnPickupTime: '' });
              }}
              hitSlop={8}
            >
              <Text style={styles.clear}>Clear</Text>
            </TouchableOpacity>
          </View>
        )}
      </Section>
    );
  }

  return (
    <View style={{ gap: Spacing.sm }}>
      {/* An extra trip on one day, or the same trip on several days (TestFlight 8–9 Nov: "extra trips
          also being able to schedule") — one trip per day, each priced per trip. */}
      {!form.isMonthly ? (
        <Segmented
          options={[{ value: 'one', label: 'One day' }, { value: 'days', label: 'Several days' }]}
          value={form.extraDays ? 'days' : 'one'}
          onChange={(v) => form.setExtraDays(v === 'days')}
          style={{ backgroundColor: Colors.gray100 }}
        />
      ) : null}
      {form.daysMode ? (
        <>
          <MonthlyDays form={form} error={err('selectedDates')} />
          <Section icon={Clock} tone="green" title="Daily timing">
            <View style={styles.row}>
              <ValueTile caption="Pickup" value={slot.pickupTime} placeholder="--:--" onPress={() => setPicker('pickup')} error={Boolean(err('pickup'))} style={{ flex: 1 }} />
              <ValueTile
                caption="Planned drop-off"
                value={round && slot.dropoffTime ? show(outboundArrival) : slot.dropoffTime}
                placeholder="--:--"
                onPress={() => setPicker('dropoff')}
                error={Boolean(err('dropoff'))}
                style={{ flex: 1 }}
              />
            </View>
            <View style={[styles.row, styles.rowGap]}>{transitTile}</View>
            {savedLine('out')}
            {transitLink}
            <ErrorText>{err('pickup') || err('dropoff')}</ErrorText>
            <Text style={styles.hint}>
              {form.dutyMinutes && !form.dropoffTouched ? `Drop-off set ${form.dutyMinutes / 60} hours after pickup. ` : ''}
              {round ? 'Day 1 is each operating day; Day 2 is the next day.' : 'A drop-off earlier than pickup means the next morning.'}
            </Text>
          </Section>
          {round ? wayBack() : null}
          {form.isMonthly ? <MonthlySetChoice form={form} /> : null}
          {routeTiming}
        </>
      ) : (
        <>
          <Section icon={ArrowUpRight} tone="green" title="Pickup">
            <View style={styles.row}>
              <ValueTile caption="Date" value={fmtDay(slot.date)} placeholder="Choose" onPress={() => setPicker('pickup')} error={Boolean(err('date'))} style={{ flex: 1 }} />
              <ValueTile caption="Time" value={slot.pickupTime} placeholder="--:--" onPress={() => setPicker('pickup')} error={Boolean(err('pickup'))} style={{ width: 104 }} />
            </View>
            <View style={styles.quickRow}>
              {[
                { label: 'Today', date: form.today },
                { label: 'Tomorrow', date: tomorrow },
              ].map((q) => {
                const on = slot.date === q.date;
                return (
                  <TouchableOpacity
                    key={q.label}
                    onPress={() => {
                      tap();
                      form.updateSlot({ date: q.date });
                    }}
                    style={[styles.quick, on && styles.quickOn]}
                  >
                    <Text style={[styles.quickText, on && styles.quickTextOn]}>{q.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <ErrorText>{err('date') || err('pickup')}</ErrorText>
          </Section>

          {routeTiming}

          <Section icon={Flag} tone="coral" title="Planned drop-off" badge={suggestedBadge}>
            <View style={styles.row}>
              <ValueTile caption="Date" value={slot.dropoffTime ? fmtDay(slot.dropoffDate || slot.date) : ''} placeholder="—" onPress={() => setPicker('dropoff')} error={Boolean(err('dropoff'))} style={{ flex: 1 }} />
              <ValueTile caption="Time" value={slot.dropoffTime} placeholder="--:--" onPress={() => setPicker('dropoff')} error={Boolean(err('dropoff'))} style={{ width: 104 }} />
            </View>
            <View style={[styles.row, styles.rowGap]}>{transitTile}</View>
            {savedLine('out')}
            {transitLink}
            <ErrorText>{err('dropoff')}</ErrorText>
            {!pickupSet ? (
              <Text style={styles.hint}>Set the pickup first — the drop-off is then suggested from the {form.dutyMinutes ? 'duty length' : 'drive time'}.</Text>
            ) : !form.dropoffTouched ? (
              <Text style={styles.hint}>
                {form.dutyMinutes ? 'Filled in from the duty length' : form.savedOutbound != null ? 'Filled in from the Given TT for this route' : form.historyTT.out ? `Filled in from how long your last ${form.historyTT.out.trips} trips took` : 'Filled in from the drive-only time — no rest included'}. Tap to plan the real arrival.
              </Text>
            ) : null}
          </Section>
          {round ? wayBack() : null}
        </>
      )}

      <TransitSheet
        visible={transitOpen === 'out'}
        value={transitMin}
        arrivalText={(m) => { const { time, days } = transitAt(m); return `Drop-off ${time}${plusDays(days)}`; }}
        saveLabel={saveLabelFor(slot.origin, slot.destination)}
        saveSub={saveSub}
        saved={!!savedNote.out}
        onDone={(m, save) => { setTransit(m); setTransitOpen(null); if (save) saveGivenTT('out', slot.origin, slot.destination, m); else unsaveGivenTT('out'); }}
        onClose={() => setTransitOpen(null)}
      />
      <TransitSheet
        visible={transitOpen === 'back'}
        title="Transit time back"
        value={returnTransitMin}
        arrivalText={(m) => { const { time, days } = later(returnLoad?.time ?? '00:00', m); return `Arrival home ${time}${plusDays(days)}`; }}
        saveLabel={saveLabelFor(returnFrom, returnTo)}
        saveSub={saveSub}
        saved={!!savedNote.return}
        onDone={(m, save) => { setReturnTransit(m); setTransitOpen(null); if (save) saveGivenTT('return', returnFrom, returnTo, m); else unsaveGivenTT('return'); }}
        onClose={() => setTransitOpen(null)}
      />
      <WhenSheet
        visible={picker === 'pickup'}
        title="Pickup"
        mode={form.daysMode ? 'time' : 'datetime'}
        value={{ date: slot.date || form.today, time: slot.pickupTime }}
        today={form.today}
        tz={form.tz}
        onDone={(v) => {
          form.updateSlot({ date: v.date, pickupTime: v.time });
          setPicker(null);
        }}
        onClose={() => setPicker(null)}
      />
      <WhenSheet
        visible={picker === 'dropoff'}
        title="Drop-off"
        mode={form.daysMode ? 'time' : 'datetime'}
        value={outboundArrival}
        from={pickupSet ? { date: slot.date || form.today, time: slot.pickupTime, day: 0 } : undefined}
        days={form.daysMode && round}
        today={form.today}
        tz={form.tz}
        onDone={(v) => {
          form.setDropoff(form.daysMode ? { dropoffTime: v.time, dropoffDay: round ? v.day : undefined } : { dropoffDate: v.date, dropoffTime: v.time });
          setPicker(null);
        }}
        onClose={() => setPicker(null)}
      />
      {round ? (
        <>
          <WhenSheet
            visible={picker === 'returnPickup'}
            title="Return loading"
            mode={form.daysMode ? 'time' : 'datetime'}
            days={form.daysMode}
            value={returnLoad ?? outboundArrival}
            from={slot.dropoffTime ? outboundArrival : undefined}
            fromLabel={`arriving at ${returnFrom || 'the drop-off'}`}
            today={form.today}
            tz={form.tz}
            onDone={(v) => {
              form.setReturnPickup(form.daysMode ? { returnPickupTime: v.time, returnPickupDay: v.day ?? 0 } : { returnPickupDate: v.date, returnPickupTime: v.time });
              if (sameBackOn && outTransit != null) setReturnTransit(outTransit, { date: v.date, time: v.time, day: v.day ?? 0 });
              setPicker(null);
            }}
            onClose={() => setPicker(null)}
          />
          <WhenSheet
            visible={picker === 'returnDropoff'}
            title="Arrival home"
            mode={form.daysMode ? 'time' : 'datetime'}
            days={form.daysMode}
            value={returnHome ?? returnLoad ?? outboundArrival}
            from={returnLoad ?? undefined}
            fromLabel="loading"
            today={form.today}
            tz={form.tz}
            onDone={(v) => {
              setSameBack(false);
              form.setReturnDropoff(form.daysMode ? { returnDropoffTime: v.time, returnDropoffDay: v.day ?? 0 } : { returnDropoffDate: v.date, returnDropoffTime: v.time });
              setPicker(null);
            }}
            onClose={() => setPicker(null)}
          />
        </>
      ) : null}
    </View>
  );
}

/**
 * Which day's monthly set the trips go in (voice note 19 Dec: a trip made for after midnight
 * landed in the next day's set and had to be deleted and re-timed). One choice for every
 * trip made here, counted from each trip's own pickup day.
 */
function MonthlySetChoice({ form }: { form: CreateTripForm }) {
  const time = form.slot.pickupTime;
  const early = !!time && toMin(time) < 6 * 60;
  const value = form.setDayOffset === null ? 'auto' : String(form.setDayOffset);
  return (
    <Section icon={CalendarCheck} tone="violet" title="Monthly set">
      <Segmented
        options={[
          { value: 'auto', label: 'Automatic' },
          { value: '-1', label: 'Day before' },
          { value: '0', label: 'Pickup day' },
        ]}
        value={value}
        onChange={(v) => form.setSetDayOffset(v === 'auto' ? null : Number(v))}
      />
      <Text style={styles.hint}>
        {form.setDayOffset === null
          ? `Automatic: a pickup before 06:00 goes in the day before's set${time ? ` — at ${time} that is ${early ? 'the day before' : 'the pickup day'}` : ''}.`
          : form.setDayOffset === -1
            ? 'Every trip goes in the set of the day before its pickup (for after-midnight trucks).'
            : 'Every trip goes in the set of its own pickup day.'}
        {' '}Can be changed later from Monthly sets or Edit trip.
      </Text>
    </Section>
  );
}

function MonthlyDays({ form, error }: { form: CreateTripForm; error?: string }) {
  const [month, setMonth] = useState(() => {
    const [y, m] = form.today.split('-').map(Number);
    return new Date(y, m - 1, 1);
  });
  const year = month.getFullYear();
  const mon = month.getMonth();
  const days = new Date(year, mon + 1, 0).getDate();
  const prefix = `${year}-${String(mon + 1).padStart(2, '0')}`;
  const key = (d: number) => `${prefix}-${String(d).padStart(2, '0')}`;

  const cells = useMemo(() => {
    const lead = new Date(year, mon, 1).getDay();
    return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)] as (number | null)[];
  }, [year, mon, days]);

  const selected = new Set(form.selectedDates);
  const inMonth = form.selectedDates.filter((d) => d.startsWith(prefix));

  const setMonthDays = (pick: (weekday: number) => boolean) => {
    tap();
    const others = form.selectedDates.filter((d) => !d.startsWith(prefix));
    const mine = Array.from({ length: days }, (_, i) => i + 1)
      .filter((d) => pick(new Date(year, mon, d).getDay()))
      .map(key);
    form.setSelectedDates([...others, ...mine].sort());
  };

  const toggle = (d: number) => {
    tap();
    const k = key(d);
    form.setSelectedDates(selected.has(k) ? form.selectedDates.filter((x) => x !== k) : [...form.selectedDates, k].sort());
  };

  return (
    <Section icon={CalendarDays} tone="blue" title={form.isMonthly ? "Operating days" : "Trip days"} badge={form.selectedDates.length ? <Chip label={`${form.selectedDates.length} days`} tone="accent" /> : null}>
      <View style={styles.monthHead}>
        <TouchableOpacity onPress={() => setMonth(new Date(year, mon - 1, 1))} hitSlop={10} style={styles.monthNav}>
          <ChevronLeft size={18} color={Colors.gray700} />
        </TouchableOpacity>
        <Text style={styles.monthTitle}>{month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</Text>
        <TouchableOpacity onPress={() => setMonth(new Date(year, mon + 1, 1))} hitSlop={10} style={styles.monthNav}>
          <ChevronRight size={18} color={Colors.gray700} />
        </TouchableOpacity>
      </View>
      <View style={styles.grid}>
        {WEEKDAYS.map((w) => (
          <Text key={w} style={[styles.weekday, (w === 'Fri' || w === 'Sat') && { color: Colors.gray400 }]}>
            {w}
          </Text>
        ))}
        {cells.map((d, i) =>
          d == null ? (
            <View key={`e${i}`} style={styles.cell} />
          ) : (
            <TouchableOpacity key={d} style={styles.cell} onPress={() => toggle(d)} activeOpacity={0.7}>
              <View style={[styles.day, selected.has(key(d)) && styles.dayOn, key(d) === form.today && !selected.has(key(d)) && styles.dayToday]}>
                <Text style={[styles.dayText, selected.has(key(d)) && styles.dayTextOn]}>{d}</Text>
              </View>
            </TouchableOpacity>
          ),
        )}
      </View>
      <View style={styles.monthActions}>
        <TouchableOpacity style={styles.quick} onPress={() => setMonthDays((wd) => wd <= 4)}>
          <Text style={styles.quickText}>Sun–Thu</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.quick} onPress={() => setMonthDays(() => true)}>
          <Text style={styles.quickText}>Whole month</Text>
        </TouchableOpacity>
        {inMonth.length > 0 ? (
          <TouchableOpacity style={styles.quick} onPress={() => setMonthDays(() => false)}>
            <Text style={[styles.quickText, { color: Colors.danger }]}>Clear</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  // Transit time sits under the time tiles, spaced like the way back's (TestFlight 20 Oct: "UI alignment").
  rowGap: { marginTop: 8 },
  quickRow: { flexDirection: 'row', gap: 6, marginTop: 10 },
  quick: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.full, backgroundColor: Colors.gray100 },
  quickOn: { backgroundColor: Colors.primaryLight },
  quickText: { fontSize: 12, fontWeight: '600', color: Colors.gray700 },
  quickTextOn: { color: Colors.primaryDark },
  savedNote: { fontSize: 12, fontWeight: '700', color: '#15803D', marginTop: 6 },
  transitLink: { fontSize: 12, fontWeight: '700', color: '#2449A8', marginTop: 8 },
  hint: { fontSize: 12, color: Colors.gray500, marginTop: 8, lineHeight: 17 },
  legLine: { fontSize: 13, fontWeight: '600', color: Colors.gray700, marginBottom: 8 },
  wayBackFoot: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  clear: { fontSize: 12, fontWeight: '700', color: Colors.danger },
  backBox: { marginTop: 8, padding: 12, borderRadius: 12, backgroundColor: Colors.gray50, borderWidth: 1, borderColor: Colors.gray200, gap: 2 },
  backBoxOn: { backgroundColor: '#FFF4F1', borderColor: '#F8C9BC' },
  backHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  backCaption: { fontSize: 12, fontWeight: '600', color: Colors.gray500 },
  backSame: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  backValue: { fontSize: 17, fontWeight: '700', color: Colors.gray900, marginTop: 2 },
  backPlaceholder: { color: Colors.gray400, fontWeight: '600', fontSize: 15 },
  backHint: { fontSize: 12, color: Colors.gray500 },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: Colors.gray300, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  sameText: { fontSize: 13, fontWeight: '600', color: Colors.gray700, flex: 1 },
  monthHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 6 },
  monthNav: { width: 32, height: 32, borderRadius: 16, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  monthTitle: { fontSize: 14, fontWeight: '700', color: Colors.charcoal },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 11, fontWeight: '600', color: Colors.gray500, paddingVertical: 4 },
  cell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 3 },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dayOn: { backgroundColor: Colors.primary },
  dayToday: { borderWidth: 1.5, borderColor: Colors.primary },
  dayText: { fontSize: 13, color: Colors.charcoal },
  dayTextOn: { color: Colors.white, fontWeight: '700' },
  monthActions: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap' },
});
