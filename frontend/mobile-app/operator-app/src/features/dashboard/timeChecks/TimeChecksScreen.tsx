/**
 * Home → Images to verify / Notifications → Check stop times: every trip with driver screenshots
 * or photos whose stop times still need a check (owner, 19 Nov).
 *
 * Each trip is a card like Notifications' rows: the driver's photo with the customer's logo on
 * its corner, trip tags (no. · date · round · plate), the route, the screenshots themselves as
 * thumbnails, and a pill with how many — coloured by how long the oldest has waited. "Check"
 * opens the check right here (TimeCheckRunner) with the trip on top, and when that trip is done
 * it goes straight on to the next one, so a whole batch is checked — and sent on WhatsApp —
 * without leaving the screen. "Check all" starts at the top.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Image, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, ChevronRight, CircleCheckBig, Clock3, ImageUp, Smartphone } from 'lucide-react-native';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService, type TimeToCheck } from '../../../lib/operator';
import { useCards } from '../../notifications/hooks/useCards';
import { Faces, PILL, RouteLine, TripTags, cardDate, type PillTone } from '../../notifications/components/RowCard';
import { BG, EmptyState, INK, MUTED, SkeletonCard, tap } from '../../notifications/components/parts';
import type { TripCard } from '../../notifications/api/notificationsApi';
import { initialsOf, niceName } from '../../trips/create/components/ui';
import { DriverAvatar } from '../../drivers/components/DriverAvatar';
import { useActionIntent } from '../actions/useActionIntent';
import { TimeCheckRunner } from './TimeCheckRunner';

interface Group {
  tripId: string;
  trip: TimeToCheck['trip'];
  count: number;
  screenshots: boolean;
  thumbs: string[];
  /** When the oldest one still to check came in. */
  oldest: number;
}

function groupsOf(rows: TimeToCheck[]): Group[] {
  const by = new Map<string, Group>();
  for (const r of rows) {
    const g = by.get(r.entity_id) ?? { tripId: r.entity_id, trip: r.trip, count: 0, screenshots: false, thumbs: [], oldest: Infinity };
    g.count += 1;
    g.screenshots ||= r.kind === 'screenshot';
    if (r.thumb && g.thumbs.length < 5) g.thumbs.push(r.thumb);
    g.oldest = Math.min(g.oldest, Date.parse(r.created_at));
    by.set(r.entity_id, g);
  }
  // Longest waiting first: those are the ones the customer is waiting on.
  return [...by.values()].sort((a, b) => a.oldest - b.oldest);
}

/** How long it has waited, and how worried to be: blue under 3 h, amber under 12 h, red after. */
function waitOf(oldest: number, now: number): { text: string; tone: PillTone } {
  const min = Math.max(0, (now - oldest) / 60000);
  const text = min < 60 ? `${Math.round(min)}m` : min < 48 * 60 ? `${Math.round(min / 60)}h` : `${Math.round(min / 1440)}d`;
  return { text, tone: min >= 12 * 60 ? 'red' : min >= 3 * 60 ? 'amber' : 'blue' };
}

/** A card from what the to-check list already knows, until the full one (faces) arrives. */
const cardFrom = (g: Group): TripCard => ({
  id: g.tripId, ref_id: g.trip.ref_id, status: '', planned_start: g.trip.planned_start, actual_start: null, actual_end: null,
  from: g.trip.from, to: g.trip.to, back: null, round: g.trip.round, duty_hours: null, stops: g.trip.round ? 3 : 2,
  third_party: false, carrier_name: null, plate: g.trip.plate,
  customer: g.trip.customer ? { id: '', name: g.trip.customer, logo_url: null } : null,
  driver: g.trip.driver ? { id: '', name: g.trip.driver, avatar_url: null, phone: null } : null,
});

export default function TimeChecksScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { role } = useAuth();
  const { onIntent, toast, setToast } = useActionIntent();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  // Same cache as Home's and To do's counts, so all three agree.
  const q = useQuery({ queryKey: ['dashboard', 'actions', 'reviews'], queryFn: () => operatorService.timesToCheck(), refetchInterval: 60_000 });
  const groups = useMemo(() => groupsOf(q.data ?? []), [q.data]);
  const cards = useCards(groups.map((g) => g.tripId));
  const total = groups.reduce((n, g) => n + g.count, 0);

  /** The batch being checked: these trips, in this order, one after another. */
  const [run, setRun] = useState<{ ids: string[]; i: number } | null>(null);
  const runGroups = useMemo(() => new Map(groups.map((g) => [g.tripId, g])), [groups]);
  const [runSnap, setRunSnap] = useState<Map<string, Group>>(new Map());
  const start = (fromTrip?: string) => {
    tap();
    const ids = groups.map((g) => g.tripId);
    const at = fromTrip ? ids.indexOf(fromTrip) : 0;
    // The tapped trip first, then the rest of the list below it, then the ones above.
    const order = at > 0 ? [...ids.slice(at), ...ids.slice(0, at)] : ids;
    setRunSnap(new Map(runGroups));
    setRun({ ids: order, i: 0 });
  };
  const next = () => {
    void qc.invalidateQueries({ queryKey: ['dashboard', 'actions'] });
    setRun((r) => {
      if (!r) return null;
      if (r.i + 1 < r.ids.length) return { ...r, i: r.i + 1 };
      setToast({ message: 'All trips checked', type: 'success' });
      return null;
    });
  };
  const stop = () => {
    void qc.invalidateQueries({ queryKey: ['dashboard', 'actions'] });
    setRun(null);
  };

  // Opened from a "Check" elsewhere (To do, a notification): start on that trip straight away.
  const params = useLocalSearchParams<{ trip?: string }>();
  const [autoDone, setAutoDone] = useState(false);
  if (!autoDone && params.trip && groups.length && !run) {
    setAutoDone(true);
    if (groups.some((g) => g.tripId === params.trip)) start(params.trip);
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const oldest = groups.length ? waitOf(groups[0].oldest, now) : null;

  const runId = run ? run.ids[run.i] : null;
  const runGroup = runId ? runSnap.get(runId) ?? runGroups.get(runId) : undefined;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: BG }} edges={['top']}>
      <AppTopBar title="Check stop times" onBack={back} />
      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); }} tintColor="#FA634E" />}
      >
        {q.isLoading ? (
          <SkeletonCard rows={4} />
        ) : groups.length === 0 ? (
          <EmptyState icon={CircleCheckBig} color="#16A34A" title="All checked" text="Every stop time is checked. New screenshots show up here as drivers send them." />
        ) : (
          <>
            {/* The pile at a glance, and one button for all of it. */}
            <View style={s.hero}>
              <View style={s.heroRow}>
                <View style={s.heroIcon}><ImageUp size={20} color="#FDE68A" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.heroBig}>{total}<Text style={s.heroUnit}>{` to verify`}</Text></Text>
                  <Text style={s.heroSub}>{`${groups.length} trip${groups.length === 1 ? '' : 's'}${oldest ? ` · oldest waiting ${oldest.text}` : ''}`}</Text>
                </View>
              </View>
              <TouchableOpacity style={s.heroBtn} onPress={() => start()} accessibilityRole="button" accessibilityLabel={`Check all ${groups.length} trips, one after another`}>
                <Text style={s.heroBtnText}>{groups.length > 1 ? `Check all ${groups.length} trips` : 'Check it'}</Text>
                <ChevronRight size={18} color="#fff" />
              </TouchableOpacity>
            </View>

            {groups.map((g) => {
              const card = cards.trip(g.tripId) ?? cardFrom(g);
              const wait = waitOf(g.oldest, now);
              const c = PILL[wait.tone];
              const Kind = g.screenshots ? Smartphone : Camera;
              return (
                <View key={g.tripId} style={s.card}>
                  <TouchableOpacity activeOpacity={0.85} onPress={() => start(g.tripId)} style={s.cardTop}
                    accessibilityRole="button" accessibilityLabel={`${g.count} to check on ${g.trip.ref_id ?? 'trip'}, waiting ${wait.text}. Check`}>
                    <Faces driver={card.driver} customer={card.customer} size={46} icon={Kind} />
                    <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                      <View style={s.titleRow}>
                        <Text style={s.title} numberOfLines={1}>{niceName(card.customer?.name) || g.trip.ref_id || 'Trip'}</Text>
                        <View style={[s.pill, { backgroundColor: c.bg }]}>
                          <Clock3 size={12} color={c.fg} strokeWidth={2.6} />
                          <Text style={[s.pillText, { color: c.fg }]}>{wait.text}</Text>
                        </View>
                      </View>
                      <DriverLine card={card} />
                      <TripTags card={card} now={now} />
                      <RouteLine card={card} />
                    </View>
                  </TouchableOpacity>

                  {g.thumbs.length ? (
                    <View style={s.thumbs}>
                      {g.thumbs.slice(0, 4).map((t, i) => (
                        <Image key={`${t}-${i}`} source={{ uri: resolveMediaUrl(t) ?? undefined }} style={s.thumb} />
                      ))}
                      {g.count > 4 ? <View style={[s.thumb, s.thumbMore]}><Text style={s.thumbMoreText}>{`+${g.count - 4}`}</Text></View> : null}
                    </View>
                  ) : null}

                  <View style={s.actions}>
                    <TouchableOpacity style={s.check} onPress={() => start(g.tripId)} accessibilityRole="button">
                      <Kind size={16} color="#fff" />
                      <Text style={s.checkText}>{`Check ${g.count} ${g.screenshots ? 'screenshot' : 'photo'}${g.count === 1 ? '' : 's'}`}</Text>
                    </TouchableOpacity>
                    {role === 'Admin' ? (
                      <TouchableOpacity onPress={() => { tap(); onIntent({ type: 'dismissScreens', tripId: g.tripId, ref: g.trip.ref_id }); }} hitSlop={8} accessibilityRole="button">
                        <Text style={s.dismiss}>Mark checked</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </>
        )}
      </ScrollView>

      {run && runId ? (
        <TimeCheckRunner key={runId} tripId={runId}
          header={<CheckHeader card={cards.trip(runId) ?? (runGroup ? cardFrom(runGroup) : null)} group={runGroup} index={run.i} of={run.ids.length} now={now} />}
          lastLabel={run.i + 1 < run.ids.length ? 'Correct · next trip' : 'Correct · done'}
          onTripDone={next} onStop={stop} />
      ) : null}
      <Toast visible={!!toast} message={toast?.message ?? ''} type={toast?.type ?? 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

/** The driver, small, under the customer's name (the logo is already on the photo). */
function DriverLine({ card }: { card: TripCard }) {
  if (!card.driver) return null;
  return (
    <View style={s.driverLine}>
      <DriverAvatar initials={initialsOf(card.driver.name)} avatarUrl={card.driver.avatar_url} size={18} />
      <Text style={s.driverName} numberOfLines={1}>{niceName(card.driver.name)}</Text>
    </View>
  );
}

/** The trip being checked, on top of the check — compact, so the times stay in view. */
function CheckHeader({ card, group, index, of, now }: { card: TripCard | null; group?: Group; index: number; of: number; now: number }) {
  if (!card) return null;
  const when = cardDate(card.planned_start ?? card.actual_start, now);
  const route = [niceName(card.from), niceName(card.to)].filter(Boolean).join(' → ');
  return (
    <View style={s.head}>
      <Faces driver={card.driver} customer={card.customer} size={40} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <View style={s.titleRow}>
          <Text style={s.headTitle} numberOfLines={1}>{niceName(card.customer?.name) || card.ref_id || 'Trip'}</Text>
          {of > 1 ? <View style={s.step}><Text style={s.stepText}>{`Trip ${index + 1} of ${of}`}</Text></View> : null}
        </View>
        <Text style={s.headLine} numberOfLines={1}>
          {[card.driver ? niceName(card.driver.name) : null, card.plate].filter(Boolean).join('  ·  ')}
        </Text>
        <Text style={s.headLine} numberOfLines={1}>
          <Text style={s.headRef}>{card.ref_id ?? ''}</Text>
          {[when, route].filter(Boolean).map((x) => `  ·  ${x}`).join('')}
        </Text>
        {group ? <Text style={s.headSub}>{`${group.count} ${group.screenshots ? 'screenshot' : 'photo'}${group.count === 1 ? '' : 's'} to check on this trip`}</Text> : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  body: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 48, gap: 12 },
  hero: { backgroundColor: INK, borderRadius: 22, padding: 14, gap: 12 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(245,158,11,0.25)', alignItems: 'center', justifyContent: 'center' },
  heroBig: { fontSize: 28, fontWeight: '800', color: '#fff', fontVariant: ['tabular-nums'] },
  heroUnit: { fontSize: 15, fontWeight: '700', color: 'rgba(255,255,255,0.75)' },
  heroSub: { fontSize: 13, color: 'rgba(255,255,255,0.65)', fontWeight: '600', marginTop: 1 },
  heroBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#FA634E', borderRadius: 14, paddingVertical: 13 },
  heroBtnText: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
  card: { backgroundColor: '#fff', borderRadius: 20, padding: 14, gap: 12, borderWidth: 1, borderColor: '#EDEDF0' },
  cardTop: { flexDirection: 'row', gap: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 16, fontWeight: '800', color: INK },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 12, fontWeight: '800' },
  thumbs: { flexDirection: 'row', gap: 6 },
  thumb: { width: 56, height: 56, borderRadius: 10, backgroundColor: '#F1F1F3' },
  thumbMore: { alignItems: 'center', justifyContent: 'center' },
  thumbMoreText: { fontSize: 14, fontWeight: '800', color: MUTED },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: INK, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 11 },
  checkText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  dismiss: { fontSize: 14, fontWeight: '700', color: MUTED },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#F6F6F7', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10 },
  headTitle: { flex: 1, fontSize: 15.5, fontWeight: '800', color: INK },
  headLine: { fontSize: 12.5, color: MUTED, fontWeight: '600' },
  headRef: { fontWeight: '800', color: INK },
  driverLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  driverName: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: MUTED },
  headSub: { fontSize: 12, fontWeight: '700', color: '#B54708' },
  step: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: INK },
  stepText: { fontSize: 11.5, fontWeight: '800', color: '#fff' },
});
