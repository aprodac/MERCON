/**
 * "Repeat trips": tick trips of one day (Schedule, History) or one monthly set, pick the days, and
 * the server copies them — customer, quotation, route, truck, driver, payout and extras — as
 * Scheduled trips, notifying the drivers. Trips that clash come back to be confirmed.
 *
 * TestFlight 27 Dec: several days at once ("another week or the days we wanted"), the day the trips
 * come from can be changed, and another driver on the few trips where he differs.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Check, ChevronLeft, ChevronRight, Pencil, UserRound } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { addDaysToDateStr } from '@mercon/shared-types';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { operatorService } from '../../../lib/operator';
import { niceName } from '../create/components/ui';
import { INK, MUTED, tap } from '../details/components/parts';
import { driverChange, nextWeek, passedOn, repeatDays, repeatLine, resultKey, type DayResult, type DriverChange, type RepeatItem } from './repeatModel';

const SHIFT_STEP = 15;
const DAYS_SHOWN = 14;

const shiftText = (m: number) => (m === 0 ? 'the same times' : `${m > 0 ? '+' : '−'}${Math.abs(m)} min`);

export function RepeatTripsSheet({ visible, items, loading, sourceDay, sourceLabel, onSourceDay, bySet, todayKey, startDays, startPicked, dayText, onClose, onCreated }: {
  visible: boolean;
  /** The source day's trips (cancelled ones left out). */
  items: RepeatItem[];
  loading?: boolean;
  sourceDay: string;
  /** "Yesterday’s set", "Mon 28 Dec". */
  sourceLabel: string;
  /** Lets the operator take another day's trips. */
  onSourceDay?: (day: string) => void;
  /** The trips are one monthly set: a truck loading after midnight stays after midnight on the new day. */
  bySet?: boolean;
  todayKey: string;
  /** Days ticked when it opens (default: the day after the source, never before tomorrow). */
  startDays?: string[];
  /** Trips ticked when it opens (default: all). */
  startPicked?: string[];
  dayText: (day: string) => string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const router = useRouter();
  // The list gives way on a short phone, so the days and the button stay on screen.
  const listMax = Math.min(290, Math.max(150, useWindowDimensions().height * 0.92 - 470));
  // TestFlight 29 Oct: "edit option in the selected trip" — start a new trip from this one in Create
  // trip (customer, quotation / route, truck and driver copied) and change what differs before creating.
  const editCopy = (t: RepeatItem) => {
    tap();
    onClose();
    router.push({ pathname: '/create-trip', params: { copyTripId: t.id } } as any);
  };
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [days, setDays] = useState<Set<string>>(new Set());
  const [daysShown, setDaysShown] = useState(DAYS_SHOWN);
  const [shift, setShift] = useState(0);
  const [changes, setChanges] = useState<Map<string, DriverChange>>(new Map());
  /** The trip whose driver is being chosen (its own step in the same sheet). */
  const [driverFor, setDriverFor] = useState<RepeatItem | null>(null);
  const [search, setSearch] = useState('');
  /** The day being created, while saving. */
  const [busyDay, setBusyDay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Map<string, DayResult> | null>(null);
  const [anyway, setAnyway] = useState<Set<string>>(new Set());
  const busy = busyDay !== null;

  const [itemsFor, setItemsFor] = useState('');
  // Each time the sheet opens: the days asked for, nothing changed.
  const [shownFor, setShownFor] = useState(false);
  if (visible !== shownFor) {
    setShownFor(visible);
    if (visible) {
      setDays(new Set(startDays ?? [addDaysToDateStr(sourceDay >= todayKey ? sourceDay : todayKey, 1)]));
      setDaysShown(DAYS_SHOWN);
      setShift(0);
      setResults(null);
      setAnyway(new Set());
      setError(null);
      setDriverFor(null);
      setItemsFor('');
    }
  }
  // Another source day (or its trips arrived): everything ticked again, no driver changed.
  const itemsKey = visible ? `${sourceDay}|${items.map((t) => t.id).join()}` : '';
  if (itemsKey !== itemsFor && !results) {
    setItemsFor(itemsKey);
    const only = startPicked?.filter((id) => items.some((t) => t.id === id));
    setPicked(new Set(only?.length ? only : items.map((t) => t.id)));
    setChanges(new Map());
    if (days.has(sourceDay)) setDays(new Set([...days].filter((d) => d !== sourceDay)));
  }

  const drivers = useQuery({ queryKey: ['drivers', 'to-assign'], queryFn: () => operatorService.driversToAssign(), enabled: visible && !!driverFor, staleTime: 60_000 });
  const found = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (drivers.data ?? []).filter((d) => d.status !== 'Inactive' && (!q || `${d.first_name} ${d.last_name} ${d.ref_id ?? ''} ${d.phone_primary ?? ''} ${d.assignedVehicle?.plate_number ?? ''}`.toLowerCase().includes(q)));
  }, [drivers.data, search]);

  const byId = useMemo(() => new Map(items.map((t) => [t.id, t])), [items]);
  const title = (t: RepeatItem | undefined) => (t ? `${t.ref ?? 'Trip'} · ${t.time}` : 'Trip');
  const who = (t: RepeatItem) => changes.get(t.id)?.name ?? t.driverName;
  const truck = (t: RepeatItem) => changes.get(t.id)?.plate ?? t.plate;
  const toggle = (set: Set<string>, id: string) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); return n; };

  /** One request per day, in order; a day that fails stops the rest and says which. */
  const run = async (plan: { day: string; ids: string[] }[], anyway_: boolean) => {
    setError(null);
    let made = 0;
    const next = new Map(results ?? []);
    let failed: string | null = null;
    for (const [i, p] of plan.entries()) {
      setBusyDay(p.day);
      try {
        const out = await operatorService.repeatTrips({
          tripIds: p.ids, targetDate: p.day, shiftMinutes: shift, createAnywayIds: anyway_ ? p.ids : [],
          ...(bySet ? { sourceDay } : {}),
          driverChanges: p.ids.flatMap((id) => { const c = changes.get(id); return c ? [{ trip_id: id, driver_id: c.driverId, vehicle_id: c.vehicleId }] : []; }),
        });
        out.results.forEach((r) => next.set(resultKey({ ...r, day: p.day }), { ...r, day: p.day }));
        made += out.summary.created;
      } catch (e) {
        const rest = plan.slice(i).map((x) => dayText(x.day)).join(', ');
        failed = `${getApiErrorMessage(e)}${plan.length > 1 ? ` Not finished: ${rest}. Check those days before trying again.` : ''}`;
        break;
      }
    }
    setBusyDay(null);
    if (next.size) { setResults(next); setAnyway(new Set()); }
    if (failed) setError(failed);
    if (made) onCreated();
  };

  const all = results ? [...results.values()] : [];
  const clashes = all.filter((r): r is Extract<DayResult, { status: 'clash' }> => r.status === 'clash');
  const skipped = all.filter((r): r is Extract<DayResult, { status: 'skipped' }> => r.status === 'skipped');
  const createdDays = [...new Set(all.filter((r) => r.status === 'created').map((r) => r.day))].sort();
  const chosen = [...days].sort();
  const pickedItems = items.filter((t) => picked.has(t.id));
  const passed = chosen.flatMap((d) => passedOn(pickedItems, sourceDay, d, shift, Date.now()));
  const total = picked.size * days.size;
  const ready = picked.size > 0 && days.size > 0 && !busy;

  return (
    <AppModal visible={visible} onClose={busy ? undefined : driverFor ? () => setDriverFor(null) : onClose} type="bottom-sheet" title={driverFor ? 'Change driver' : 'Repeat trips'} maxHeight="92%">
      {results ? (
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
          <Text style={s.result} accessibilityRole="alert">{repeatLine(all)}</Text>
          {createdDays.length ? <Text style={s.sub}>Scheduled for {createdDays.map(dayText).join(', ')}. The drivers have been notified.</Text> : null}
          {error ? <Text style={s.error}>{error}</Text> : null}
          {skipped.map((r) => (
            <View key={resultKey(r)} style={s.row}>
              <View style={{ flex: 1 }}><Text style={s.title}>{dayText(r.day)} · {title(byId.get(r.trip_id))}</Text><Text style={s.sub}>{r.reason}</Text></View>
            </View>
          ))}
          {clashes.length ? (
            <>
              <Text style={s.head}>These clash with something already booked</Text>
              {clashes.map((r) => {
                const t = byId.get(r.trip_id);
                const key = resultKey(r);
                const on = anyway.has(key);
                return (
                  <TouchableOpacity key={key} style={s.row} onPress={() => { tap(); setAnyway((a) => toggle(a, key)); }} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                    <Box on={on} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={s.title}>{dayText(r.day)} · {title(t)}</Text>
                      {t ? <Text style={s.sub}>{[t.route, who(t) ? niceName(who(t)) : null].filter(Boolean).join(' · ')}</Text> : null}
                      {r.clashes.map((c, i) => <Text key={i} style={s.clash}>{c.message}</Text>)}
                    </View>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                style={[s.primary, (!anyway.size || busy) && s.disabled]}
                disabled={!anyway.size || busy}
                onPress={() => {
                  const chosenOnes = clashes.filter((r) => anyway.has(resultKey(r)));
                  void run([...new Set(chosenOnes.map((r) => r.day))].sort().map((day) => ({ day, ids: chosenOnes.filter((r) => r.day === day).map((r) => r.trip_id) })), true);
                }}
                accessibilityRole="button"
              >
                {busy ? <ActivityIndicator color={Colors.white} /> : <Text style={s.primaryText}>{`Create anyway${anyway.size ? ` (${anyway.size})` : ''}`}</Text>}
              </TouchableOpacity>
            </>
          ) : null}
          <TouchableOpacity style={s.secondary} onPress={onClose} disabled={busy} accessibilityRole="button"><Text style={s.secondaryText}>Done</Text></TouchableOpacity>
        </ScrollView>
      ) : driverFor ? (
        <View style={{ gap: 10 }}>
          <Text style={s.sub}>{title(driverFor)} · {driverFor.route}</Text>
          <TextInput style={s.search} value={search} onChangeText={setSearch} placeholder="Search driver or truck" placeholderTextColor="#9898A4" autoCorrect={false} />
          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 8, paddingBottom: 12 }} keyboardShouldPersistTaps="handled">
            {drivers.isLoading ? <ActivityIndicator color={Colors.primary} /> : drivers.isError ? <Text style={s.error}>Couldn’t load the drivers. Close and try again.</Text> : found.length === 0 ? <Text style={s.sub}>No driver found.</Text> : null}
            {found.map((d) => {
              const on = (changes.get(driverFor.id)?.driverId ?? driverFor.driverId) === d.id;
              return (
                <TouchableOpacity key={d.id} style={s.row} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => {
                  tap();
                  const c = driverChange(driverFor, d);
                  setChanges((m) => { const n = new Map(m); if (c) n.set(driverFor.id, c); else n.delete(driverFor.id); return n; });
                  setPicked((p) => new Set(p).add(driverFor.id));
                  setDriverFor(null);
                }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.title}>{niceName(`${d.first_name} ${d.last_name}`)}{d.id === driverFor.driverId ? ' · on this trip' : ''}</Text>
                    <Text style={s.sub}>{d.assignedVehicle?.plate_number ? `Truck ${d.assignedVehicle.plate_number}` : `No truck assigned · stays on ${driverFor.plate ?? 'the trip’s truck'}`}</Text>
                  </View>
                  {on ? <Check size={18} color={INK} strokeWidth={3} /> : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      ) : (
        <View style={{ gap: 12, flexShrink: 1 }}>
          <View style={s.stepRow}>
            <Text style={s.stepLabel}>From</Text>
            {onSourceDay
              ? <Stepper text={sourceLabel} onMinus={() => onSourceDay(addDaysToDateStr(sourceDay, -1))} onPlus={() => onSourceDay(addDaysToDateStr(sourceDay, 1))} />
              : <Text style={s.stepText}>{sourceLabel}</Text>}
          </View>
          <View style={s.bulk}>
            <Text style={s.sub}>{picked.size} of {items.length} selected</Text>
            <View style={{ flex: 1 }} />
            <TouchableOpacity onPress={() => { tap(); setPicked(new Set(items.map((t) => t.id))); }} hitSlop={8}><Text style={s.link}>All</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => { tap(); setPicked(new Set()); }} hitSlop={8}><Text style={s.link}>None</Text></TouchableOpacity>
          </View>
          <ScrollView style={{ maxHeight: listMax }} contentContainerStyle={{ gap: 8 }}>
            {loading ? <ActivityIndicator color={Colors.primary} /> : items.length === 0 ? <Text style={s.sub}>No trips on this day to repeat.</Text> : items.map((t) => {
              const on = picked.has(t.id);
              const changed = changes.has(t.id);
              return (
                <TouchableOpacity key={t.id} style={s.row} onPress={() => { tap(); setPicked((p) => toggle(p, t.id)); }} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                  <Box on={on} />
                  <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                    <View style={{ gap: 2 }}>
                      <Text style={s.title}>{title(t)}</Text>
                      <Text style={s.sub} numberOfLines={2}>{t.route}</Text>
                    </View>
                    <View style={s.tools}>
                      <TouchableOpacity style={[s.editBtn, { flexShrink: 1 }, changed && s.changed]} disabled={t.hired} onPress={() => { tap(); setSearch(''); setDriverFor(t); }} hitSlop={6}
                        accessibilityRole="button" accessibilityLabel={`Driver ${who(t) ?? 'none'}. Change`}>
                        <UserRound size={13} color={changed ? '#5B39BF' : INK} />
                        <Text style={[s.editText, { flexShrink: 1 }, changed && { color: '#5B39BF' }]} numberOfLines={1}>{[who(t) ? niceName(who(t)) : 'No driver', truck(t)].filter(Boolean).join(' · ')}</Text>
                        {t.hired ? null : <Text style={[s.changeText, changed && { color: '#5B39BF' }]}>{changed ? 'Changed' : 'Change'}</Text>}
                      </TouchableOpacity>
                      <TouchableOpacity style={s.editBtn} onPress={() => editCopy(t)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Edit and create a copy of ${t.ref ?? 'this trip'}`}>
                        <Pencil size={13} color={INK} />
                        <Text style={s.editText}>Edit</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={s.bulk}>
            <Text style={s.stepLabel}>Create for</Text>
            <View style={{ flex: 1 }} />
            <TouchableOpacity onPress={() => { tap(); setDays(new Set(nextWeek(todayKey, sourceDay))); }} hitSlop={8} accessibilityRole="button"><Text style={s.link}>Next 7 days</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => { tap(); setDaysShown((n) => n + DAYS_SHOWN); }} hitSlop={8} accessibilityRole="button"><Text style={s.link}>More days</Text></TouchableOpacity>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {[...new Set([...repeatDays(todayKey, daysShown, sourceDay), ...chosen])].sort().map((d) => {
              const on = days.has(d);
              return (
                <TouchableOpacity key={d} style={[s.day, on && s.dayOn]} onPress={() => { tap(); setDays((x) => toggle(x, d)); }} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                  <Text style={[s.dayText, on && { color: Colors.white }]}>{dayText(d)}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <View style={s.stepRow}>
            <Text style={s.stepLabel}>At</Text>
            <Stepper onMinus={() => setShift((m) => m - SHIFT_STEP)} onPlus={() => setShift((m) => m + SHIFT_STEP)} text={shiftText(shift)} />
          </View>
          {passed.length ? <Text style={s.warn}>{`${passed.length} already past ${passed.length === 1 ? 'its' : 'their'} loading time: ${passed.map((t) => t.ref ?? t.time).join(', ')}. ${passed.length === 1 ? 'It is' : 'They are'} skipped.`}</Text> : null}
          {error ? <Text style={s.error}>{error}</Text> : null}
          <TouchableOpacity
            style={[s.primary, !ready && s.disabled]}
            disabled={!ready}
            onPress={() => void run(chosen.map((day) => ({ day, ids: items.filter((t) => picked.has(t.id)).map((t) => t.id) })), false)}
            accessibilityRole="button"
          >
            {busy ? (
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><ActivityIndicator color={Colors.white} /><Text style={s.primaryText}>{`Creating ${dayText(busyDay!)}…`}</Text></View>
            ) : (
              <Text style={s.primaryText}>
                {!picked.size ? 'Pick the trips' : !days.size ? 'Pick the days' : `Create ${total} trip${total === 1 ? '' : 's'} · ${days.size === 1 ? dayText(chosen[0]) : `${days.size} days`}${shift ? `, ${shiftText(shift)}` : ''}`}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}
    </AppModal>
  );
}

function Box({ on }: { on: boolean }) {
  return <View style={[s.box, on && s.boxOn]}>{on ? <Check size={14} color={Colors.white} strokeWidth={3} /> : null}</View>;
}

function Stepper({ text, onMinus, onPlus }: { text: string; onMinus?: () => void; onPlus: () => void }) {
  return (
    <View style={s.stepper}>
      <TouchableOpacity onPress={() => { tap(); onMinus?.(); }} disabled={!onMinus} style={[s.stepBtn, !onMinus && { opacity: 0.35 }]} accessibilityLabel="Earlier"><ChevronLeft size={18} color={INK} /></TouchableOpacity>
      <Text style={s.stepText}>{text}</Text>
      <TouchableOpacity onPress={() => { tap(); onPlus(); }} style={s.stepBtn} accessibilityLabel="Later"><ChevronRight size={18} color={INK} /></TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: '#F1F2F5' },
  editText: { fontSize: 12, fontWeight: '700', color: INK },
  changed: { backgroundColor: '#F3EEFD' },
  changeText: { fontSize: 12, fontWeight: '700', color: '#2449A8' },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: { borderWidth: 1, borderColor: '#E3E5EA', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15, color: INK },
  day: { paddingHorizontal: 13, paddingVertical: 10, borderRadius: 12, backgroundColor: '#F1F1F3' },
  dayOn: { backgroundColor: INK },
  dayText: { fontSize: 13.5, fontWeight: '800', color: INK },
  warn: { fontSize: 13, color: '#B54708', fontWeight: '600' },
  bulk: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12, borderRadius: 14, backgroundColor: '#F6F6F7' },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, borderColor: '#C9CAD1', alignItems: 'center', justifyContent: 'center', marginTop: 1, backgroundColor: Colors.white },
  boxOn: { backgroundColor: INK, borderColor: INK },
  title: { fontSize: 14, fontWeight: '800', color: INK },
  sub: { fontSize: 13, color: MUTED, fontWeight: '600' },
  head: { fontSize: 14, fontWeight: '800', color: INK, marginTop: 4 },
  clash: { fontSize: 12.5, color: '#B42318', fontWeight: '600' },
  link: { fontSize: 14, fontWeight: '800', color: '#2449A8' },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepLabel: { fontSize: 14, fontWeight: '700', color: INK },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#F1F1F3', borderRadius: 12, padding: 4 },
  stepBtn: { width: 34, height: 34, borderRadius: 9, backgroundColor: Colors.white, alignItems: 'center', justifyContent: 'center' },
  stepText: { minWidth: 120, textAlign: 'center', fontSize: 14, fontWeight: '800', color: INK },
  primary: { backgroundColor: INK, borderRadius: 14, paddingVertical: 15, alignItems: 'center', paddingHorizontal: 12 },
  primaryText: { color: Colors.white, fontWeight: '800', fontSize: 15, textAlign: 'center' },
  disabled: { opacity: 0.4 },
  secondary: { backgroundColor: '#F1F1F3', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  secondaryText: { color: INK, fontWeight: '800' },
  result: { fontSize: 18, fontWeight: '800', color: INK },
  error: { fontSize: 13, color: '#B42318', fontWeight: '600' },
});
