/**
 * Notifications → To do / Needs you → Not recorded: trips from past days a driver never started
 * in the app — usually done on the road without opening it (owner, 9 Dec: "the driver doesn't use
 * the app for 3 trips, then uses it for the 4th"). The driver app no longer offers them (it shows
 * today's trip), so the office settles them here, and the driver has nothing extra to do.
 *
 * Trips are grouped by driver and ticked to start with (the driver the row was opened for, else
 * everyone). "Mark completed" records them at their planned times through the usual completion,
 * so invoicing and driver pay go on as for any trip. A trip that didn't happen: open it to cancel
 * or reassign it.
 *
 * It is also a lock (owner, 9 Dec): while any trip waits here, useNotRecordedGate keeps the
 * operator on this screen (a trip's own page aside), with no way back — only Sign out.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronRight, CircleCheckBig, ClipboardX, Phone } from 'lucide-react-native';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { inCompanyZone } from '@mercon/mobile-shared/lib/dates';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService, type NotRecordedTrip } from '../../../lib/operator';
import { BG, EmptyState, INK, MUTED, SkeletonCard, tap } from '../../notifications/components/parts';
import { initialsOf, niceName } from '../../trips/create/components/ui';
import { DriverAvatar } from '../../drivers/components/DriverAvatar';
import { useActionIntent } from '../actions/useActionIntent';
import { daySpan } from '../actions/actionModel';
import { NOT_RECORDED_KEY } from './useNotRecordedGate';

type DriverGroup = { key: string; driver: NotRecordedTrip['driver']; trips: NotRecordedTrip[] };

/** By driver, the driver with the oldest trip first; each driver's trips oldest first. */
export function groupByDriver(trips: NotRecordedTrip[]): DriverGroup[] {
  const map = new Map<string, DriverGroup>();
  for (const t of trips) {
    const key = t.driver?.id ?? 'none';
    const g = map.get(key) ?? { key, driver: t.driver, trips: [] };
    g.trips.push(t);
    map.set(key, g);
  }
  const at = (t: NotRecordedTrip) => (t.planned_start ? new Date(t.planned_start).getTime() : Infinity);
  const groups = [...map.values()];
  for (const g of groups) g.trips.sort((a, b) => at(a) - at(b));
  return groups.sort((a, b) => at(a.trips[0]) - at(b.trips[0]));
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-GB', inCompanyZone({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })) : 'No date';

export default function NotRecordedScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ driver?: string }>();
  const queryClient = useQueryClient();
  const { openTrip, toast, setToast } = useActionIntent();

  const { signOut } = useAuth();
  // Same cache as To do's row and the gate, so all agree.
  const query = useQuery({
    queryKey: NOT_RECORDED_KEY,
    queryFn: () => operatorService.notRecordedTrips(),
  });
  const trips = useMemo(() => query.data ?? [], [query.data]);
  const groups = useMemo(() => groupByDriver(trips), [trips]);

  // Ticked to start with: the driver this was opened for, else every trip — until the operator changes it.
  const ticked = useMemo(
    () => new Set((params.driver ? trips.filter((t) => t.driver?.id === params.driver) : trips).map((t) => t.id)),
    [trips, params.driver],
  );
  const [choice, setChoice] = useState<Set<string> | null>(null);
  const picked = choice ?? ticked;
  const setPicked = (fn: (prev: Set<string>) => Set<string>) => setChoice((prev) => fn(prev ?? ticked));

  const [busy, setBusy] = useState(false);
  const pickedIds = trips.filter((t) => picked.has(t.id)).map((t) => t.id);

  const toggle = (id: string) => {
    tap();
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const toggleGroup = (g: DriverGroup) => {
    tap();
    const all = g.trips.every((t) => picked.has(t.id));
    setPicked((prev) => {
      const next = new Set(prev);
      for (const t of g.trips) if (all) next.delete(t.id); else next.add(t.id);
      return next;
    });
  };

  const complete = () => {
    const n = pickedIds.length;
    if (!n || busy) return;
    Alert.alert(
      `Mark ${n} trip${n === 1 ? '' : 's'} completed?`,
      'Recorded at their planned start and end times, as if the driver had used the app. They go on to invoicing and driver pay as usual. You can correct the times on each trip.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark completed',
          onPress: async () => {
            setBusy(true);
            try {
              const r = await operatorService.completeNotRecorded(pickedIds);
              setToast({
                message: r.skipped
                  ? `${r.completed.length} completed · ${r.skipped} skipped (the driver started it meanwhile)`
                  : `${r.completed.length} trip${r.completed.length === 1 ? '' : 's'} completed`,
                type: 'success',
              });
              setChoice(new Set());
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
                queryClient.invalidateQueries({ queryKey: ['trips'] }),
              ]);
            } catch {
              setToast({ message: "Couldn't complete the trips. Try again.", type: 'error' });
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  // Locked while trips wait: no way back. Once the last one is settled, on to Home.
  const locked = trips.length > 0;
  const hadTrips = useRef(false);
  useEffect(() => {
    if (locked) hadTrips.current = true;
    else if (hadTrips.current && query.isSuccess) {
      hadTrips.current = false;
      router.replace('/');
    }
  }, [locked, query.isSuccess, router]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: BG }} edges={['top']}>
      <AppTopBar title="Not recorded" onBack={locked ? undefined : back} hideBell={locked} />
      <ScrollView
        contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]}
        refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => query.refetch()} tintColor={Colors.primary} />}
      >
        {query.isLoading ? (
          <SkeletonCard rows={4} />
        ) : trips.length === 0 ? (
          <EmptyState icon={CircleCheckBig} color="#16A34A" title="All clear" text="Every trip from past days was recorded. New ones show up the day after." />
        ) : (
          <>
            <View style={s.hero}>
              <View style={s.heroRow}>
                <View style={s.heroIcon}><ClipboardX size={22} color="#FBBF24" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.heroBig}>
                    {trips.length} <Text style={s.heroUnit}>{trips.length === 1 ? 'trip' : 'trips'} not recorded</Text>
                  </Text>
                  <Text style={s.heroSub}>{`${groups.length} driver${groups.length === 1 ? '' : 's'} · ${daySpan(trips.map((t) => t.planned_start))}`}</Text>
                </View>
              </View>
              <Text style={s.heroNote}>
                The driver never started these in the app. Drivers no longer see them — their app shows today{'\u2019'}s trip. Mark the ones that happened as completed; open a trip to cancel or reassign it.
              </Text>
              <View style={s.lock}>
                <Text style={s.lockText}>Settle these first — the rest of the app opens once every trip here is completed or cancelled.</Text>
              </View>
            </View>

            {groups.map((g) => {
              const all = g.trips.every((t) => picked.has(t.id));
              return (
                <View key={g.key} style={s.group}>
                  <View style={s.driverRow}>
                    <DriverAvatar initials={initialsOf(g.driver?.name ?? '?')} avatarUrl={g.driver?.avatar_url ?? null} size={40} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.driverName} numberOfLines={1}>{niceName(g.driver?.name ?? 'No driver')}</Text>
                      <Text style={s.driverSub}>{`${g.trips.length} trip${g.trips.length === 1 ? '' : 's'} · ${daySpan(g.trips.map((t) => t.planned_start))}`}</Text>
                    </View>
                    {g.driver?.phone ? (
                      <TouchableOpacity style={s.callBtn} onPress={() => Linking.openURL(`tel:${g.driver!.phone}`)} accessibilityLabel={`Call ${g.driver.name}`}>
                        <Phone size={17} color={INK} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <TouchableOpacity onPress={() => toggleGroup(g)} style={s.selectAll} accessibilityRole="button">
                    <Text style={s.selectAllText}>{all ? 'Untick all' : 'Tick all'}</Text>
                  </TouchableOpacity>

                  {g.trips.map((t) => {
                    const on = picked.has(t.id);
                    return (
                      <TouchableOpacity key={t.id} style={[s.trip, on && s.tripOn]} onPress={() => toggle(t.id)} activeOpacity={0.85} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                        <View style={[s.box, on && s.boxOn]}>{on ? <Check size={15} color="#fff" strokeWidth={3} /> : null}</View>
                        <View style={{ flex: 1, gap: 3 }}>
                          <View style={s.tripTop}>
                            <Text style={s.ref}>{t.ref_id ?? 'Trip'}</Text>
                            <Text style={s.day}>{when(t.planned_start)}</Text>
                          </View>
                          {t.from || t.to ? <Text style={s.route} numberOfLines={1}>{`${t.from ?? '?'} → ${t.to ?? '?'}`}</Text> : null}
                          <Text style={s.meta} numberOfLines={1}>{[t.customer, t.plate].filter(Boolean).join(' · ') || ' '}</Text>
                        </View>
                        <TouchableOpacity onPress={() => openTrip(t.id)} hitSlop={10} style={s.open} accessibilityLabel={`Open ${t.ref_id ?? 'trip'}`}>
                          <Text style={s.openText}>Open</Text>
                          <ChevronRight size={15} color={MUTED} />
                        </TouchableOpacity>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              );
            })}
            <TouchableOpacity onPress={() => { void signOut(); }} style={s.signOut} accessibilityRole="button">
              <Text style={s.signOutText}>Sign out</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

      {trips.length > 0 ? (
        <View style={[s.bar, { bottom: 14 + insets.bottom }]}>
          <Text style={s.barText}>{pickedIds.length ? `${pickedIds.length} selected` : 'Tick the trips that happened'}</Text>
          <TouchableOpacity style={[s.barBtn, (!pickedIds.length || busy) && { opacity: 0.45 }]} disabled={!pickedIds.length || busy} onPress={complete} accessibilityRole="button">
            <CircleCheckBig size={16} color="#fff" />
            <Text style={s.barBtnText}>{busy ? 'Saving…' : 'Mark completed'}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <Toast visible={!!toast} message={toast?.message ?? ''} type={toast?.type ?? 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  body: { paddingHorizontal: 14, paddingTop: 10, gap: 14 },
  hero: { backgroundColor: INK, borderRadius: 22, padding: 14, gap: 10 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(245,158,11,0.25)', alignItems: 'center', justifyContent: 'center' },
  heroBig: { fontSize: 28, fontWeight: '800', color: '#fff', fontVariant: ['tabular-nums'] },
  heroUnit: { fontSize: 15, fontWeight: '700', color: 'rgba(255,255,255,0.75)' },
  heroSub: { fontSize: 13, color: 'rgba(255,255,255,0.65)', fontWeight: '600', marginTop: 1 },
  heroNote: { fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.8)', fontWeight: '500' },
  group: { backgroundColor: '#fff', borderRadius: 20, padding: 12, gap: 8, borderWidth: 1, borderColor: '#EDEDF0' },
  driverRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  driverName: { fontSize: 16, fontWeight: '800', color: INK },
  driverSub: { fontSize: 13, fontWeight: '600', color: MUTED, marginTop: 1 },
  callBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#F1F1F3', alignItems: 'center', justifyContent: 'center' },
  selectAll: { alignSelf: 'flex-start', paddingHorizontal: 2, paddingVertical: 2 },
  selectAllText: { fontSize: 13.5, fontWeight: '800', color: Colors.primary },
  trip: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, borderWidth: 1, borderColor: '#EDEDF0', padding: 12 },
  tripOn: { borderColor: Colors.primary, backgroundColor: '#FFF6F4' },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: '#C9C9D1', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  tripTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ref: { fontSize: 15, fontWeight: '800', color: INK },
  day: { fontSize: 12.5, fontWeight: '700', color: '#8A5200', backgroundColor: '#FFF6E5', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  route: { fontSize: 13.5, fontWeight: '600', color: INK },
  meta: { fontSize: 12.5, fontWeight: '600', color: MUTED },
  open: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  openText: { fontSize: 13.5, fontWeight: '700', color: MUTED },
  lock: { backgroundColor: 'rgba(250,99,78,0.18)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  lockText: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: '#FFD3CF' },
  signOut: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 16 },
  signOutText: { fontSize: 14, fontWeight: '700', color: MUTED },
  bar: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: INK, borderRadius: 18, paddingVertical: 10, paddingLeft: 16, paddingRight: 10 },
  barText: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '700' },
  barBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14 },
  barBtnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
});
