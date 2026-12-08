/**
 * Home → Check timestamp / Notifications → To do: every trip with driver screenshots or photos
 * whose stop times still need a check (owner, 19 Nov), as cards like Notifications' rows: the
 * driver's photo with the customer's logo, trip tags, route, the screenshots as thumbnails, and a
 * pill with how long the oldest has waited.
 *
 * "Check" opens the trip page straight into its first unchecked screenshot — the check Lazin
 * knows (DutyReview: stop boxes, Load / Offload, Arrived / Left wheels, Save & send). After a save
 * he is back on that trip's list with ✓ on what's done and NEXT on what's left, and picks each one
 * himself; when the trip is done a bar offers the next trip. Nothing opens by itself (Lazin, 21 Nov
 * #10054–#10057: the trip-after-trip runner and its auto-opening were confusing, and it froze).
 *
 * Trips are split by how fresh their screenshots are: the last 3 days first (what the customer is
 * waiting on), older ones folded away below so a month-old trip never comes first.
 *
 * Admin only: "Select" turns the cards into a pick list — tap trips (or Select all) and mark
 * them all checked in one go (owner, TestFlight 6 Dec: "bulk mark as checked, only for admin").
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MediaThumb } from '../../../components/ZoomableImage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Check, ChevronDown, ChevronRight, ChevronUp, CircleCheckBig, Clock3, ImageUp, Smartphone } from 'lucide-react-native';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { useAuth } from '@mercon/mobile-shared/lib/auth-context';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService } from '../../../lib/operator';
import { useCards } from '../../notifications/hooks/useCards';
import { Faces, PILL, RouteLine, TripTags } from '../../notifications/components/RowCard';
import { BG, EmptyState, INK, MUTED, SkeletonCard, tap } from '../../notifications/components/parts';
import type { TripCard } from '../../notifications/api/notificationsApi';
import { initialsOf, niceName } from '../../trips/create/components/ui';
import { DriverAvatar } from '../../drivers/components/DriverAvatar';
import { useActionIntent } from '../actions/useActionIntent';
import { groupsOf, isFresh, waitOf, type Group } from './timeChecksModel';
import { Colors } from '@mercon/mobile-shared/theme/tokens';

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
  const { role } = useAuth();
  const { onIntent, openTrip, toast, setToast } = useActionIntent();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  // Same cache as Home's and To do's counts, so all three agree.
  const q = useQuery({ queryKey: ['dashboard', 'actions', 'reviews'], queryFn: () => operatorService.timesToCheck(), refetchInterval: 60_000 });
  // Back from a trip: what was just checked leaves the list straight away.
  useFocusEffect(useCallback(() => { void q.refetch(); }, [])); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => groupsOf(q.data ?? []), [q.data]);
  const fresh = useMemo(() => groups.filter((g) => isFresh(g, now)), [groups, now]);
  const older = useMemo(() => groups.filter((g) => !isFresh(g, now)), [groups, now]);
  const [showOlder, setShowOlder] = useState(false);
  const cards = useCards(groups.map((g) => g.tripId));
  const total = groups.reduce((n, g) => n + g.count, 0);
  const freshTotal = fresh.reduce((n, g) => n + g.count, 0);

  // Admin bulk "Mark checked": pick trips, then clear them all at once.
  const isAdmin = role === 'Admin';
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  // Trips that left the list (checked elsewhere) drop out of the pick.
  const live = useMemo(() => new Set(groups.map((g) => g.tripId)), [groups]);
  const pickedIds = useMemo(() => [...picked].filter((id) => live.has(id)), [picked, live]);
  const pickedCount = groups.filter((g) => picked.has(g.tripId)).reduce((n, g) => n + g.count, 0);
  const allPicked = groups.length > 0 && pickedIds.length === groups.length;
  const toggle = (tripId: string) => {
    tap();
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(tripId)) next.delete(tripId); else next.add(tripId);
      return next;
    });
  };
  const stopSelecting = () => { setSelecting(false); setPicked(new Set()); };
  const markPicked = () => {
    if (!pickedIds.length || busy) return;
    tap();
    const trips = pickedIds.length;
    Alert.alert(
      `Mark ${trips} trip${trips === 1 ? '' : 's'} checked?`,
      `${pickedCount} screenshot${pickedCount === 1 ? '' : 's'} leave Check timestamp without any time saved. Use it only for screenshots that don't need a check.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark checked',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            operatorService.dismissScreenshotsBulk(pickedIds)
              .then((n) => {
                setToast({ message: `${n} screenshot${n === 1 ? '' : 's'} on ${trips} trip${trips === 1 ? '' : 's'} marked checked`, type: 'success' });
                stopSelecting();
                void queryClient.invalidateQueries({ queryKey: ['dashboard', 'actions', 'reviews'] });
              })
              .catch(() => setToast({ message: "Couldn't mark them checked", type: 'error' }))
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };

  /** Open the trip on its first screenshot still to check (the trip page's own check). */
  const check = (tripId: string) => {
    tap();
    openTrip(tripId, { tab: 'stops', times: '1', from: 'checks' });
  };

  // Opened from a "Check" elsewhere (an older link): go straight to that trip.
  const params = useLocalSearchParams<{ trip?: string }>();
  const [autoDone, setAutoDone] = useState(false);
  if (!autoDone && params.trip) {
    setAutoDone(true);
    openTrip(params.trip, { tab: 'stops', times: '1', from: 'checks' });
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const first = fresh[0] ?? older[0];
  const oldest = fresh.length ? waitOf(fresh[0].oldest, now) : null;

  const renderCard = (g: Group) => {
    const card = cards.trip(g.tripId) ?? cardFrom(g);
    const wait = waitOf(g.oldest, now);
    const c = PILL[wait.tone];
    const Kind = g.screenshots ? Smartphone : Camera;
    const noun = g.screenshots ? 'screenshot' : 'photo';
    const on = picked.has(g.tripId);
    if (selecting) {
      return (
        <TouchableOpacity key={g.tripId} activeOpacity={0.85} onPress={() => toggle(g.tripId)} style={[s.card, s.cardTop, on && s.cardOn]}
          accessibilityRole="checkbox" accessibilityState={{ checked: on }}
          accessibilityLabel={`${g.trip.ref_id ?? 'Trip'}, ${g.count} ${noun}${g.count === 1 ? '' : 's'} to check`}>
          <View style={[s.box, on && s.boxOn]}>{on ? <Check size={15} color="#fff" strokeWidth={3} /> : null}</View>
          <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
            <View style={s.titleRow}>
              <Text style={s.title} numberOfLines={1}>{niceName(card.customer?.name) || g.trip.ref_id || 'Trip'}</Text>
              <View style={[s.pill, { backgroundColor: c.bg }]}>
                <Clock3 size={12} color={c.fg} strokeWidth={2.6} />
                <Text style={[s.pillText, { color: c.fg }]}>{wait.text}</Text>
              </View>
            </View>
            <DriverLine card={card} />
            <Text style={s.pickMeta} numberOfLines={1}>{`${g.trip.ref_id ?? 'Trip'} · ${g.count} ${noun}${g.count === 1 ? '' : 's'}`}</Text>
          </View>
        </TouchableOpacity>
      );
    }
    return (
      <View key={g.tripId} style={s.card}>
        <TouchableOpacity activeOpacity={0.85} onPress={() => check(g.tripId)} style={s.cardTop}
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
          <TouchableOpacity activeOpacity={0.85} onPress={() => check(g.tripId)} style={s.thumbs} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {g.thumbs.slice(0, 4).map((t, i) => (
              <MediaThumb key={`${t}-${i}`} uri={resolveMediaUrl(t)} style={s.thumb} />
            ))}
            {g.count > 4 ? <View style={[s.thumb, s.thumbMore]}><Text style={s.thumbMoreText}>{`+${g.count - 4}`}</Text></View> : null}
          </TouchableOpacity>
        ) : null}

        <View style={s.actions}>
          <TouchableOpacity style={s.check} onPress={() => check(g.tripId)} accessibilityRole="button"
            accessibilityLabel={`Check the ${g.count} ${noun}${g.count === 1 ? '' : 's'} on ${g.trip.ref_id ?? 'this trip'}`}>
            <Kind size={16} color="#fff" />
            {/* The icon says screenshot or photo; the words stay short (UI/UX plan rule 6). */}
            <Text style={s.checkText}>{`Check · ${g.count}`}</Text>
            <ChevronRight size={16} color="#fff" />
          </TouchableOpacity>
          {isAdmin ? (
            <TouchableOpacity onPress={() => { tap(); onIntent({ type: 'dismissScreens', tripId: g.tripId, ref: g.trip.ref_id }); }} hitSlop={8} accessibilityRole="button">
              <Text style={s.dismiss}>Mark checked</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: BG }} edges={['top']}>
      <AppTopBar title="Check timestamp" onBack={back} />
      <ScrollView
        contentContainerStyle={[s.body, selecting && { paddingBottom: 120 }]}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); }} tintColor={Colors.primary} />}
      >
        {q.isLoading ? (
          <SkeletonCard rows={4} />
        ) : groups.length === 0 ? (
          <EmptyState icon={CircleCheckBig} color="#16A34A" title="All checked" text="Every timestamp is checked. New screenshots show up here as drivers send them." />
        ) : (
          <>
            {/* The pile at a glance, and the trip waiting longest one tap away. */}
            <View style={s.hero}>
              <View style={s.heroRow}>
                <View style={s.heroIcon}><ImageUp size={20} color="#FDE68A" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.heroBig}>{freshTotal || total}<Text style={s.heroUnit}>{` to check`}</Text></Text>
                  <Text style={s.heroSub}>{`${(fresh.length || older.length)} trip${(fresh.length || older.length) === 1 ? '' : 's'}${oldest ? ` · oldest waiting ${oldest.text}` : fresh.length ? '' : ' · all older than 3 days'}`}</Text>
                </View>
              </View>
              {first ? (
                <TouchableOpacity style={s.heroBtn} onPress={() => check(first.tripId)} accessibilityRole="button"
                  accessibilityLabel={`Start with ${first.trip.ref_id ?? 'the trip'} waiting longest`}>
                  {/* Short, so it fits: the trip no. says which (the long company name overflowed — TestFlight 21 Nov). */}
                  <Text style={s.heroBtnText} numberOfLines={1}>{`Start with ${first.trip.ref_id ?? 'the oldest'}`}</Text>
                  <ChevronRight size={18} color="#fff" />
                </TouchableOpacity>
              ) : null}
            </View>

            {isAdmin ? (
              <View style={s.selectRow}>
                {selecting ? (
                  <>
                    <TouchableOpacity onPress={() => { tap(); setPicked(allPicked ? new Set() : new Set(groups.map((g) => g.tripId))); }} hitSlop={8} accessibilityRole="button">
                      <Text style={s.selectLink}>{allPicked ? 'Clear all' : `Select all ${groups.length}`}</Text>
                    </TouchableOpacity>
                    <View style={{ flex: 1 }} />
                    <TouchableOpacity onPress={() => { tap(); stopSelecting(); }} hitSlop={8} accessibilityRole="button">
                      <Text style={s.selectCancel}>Cancel</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    <View style={{ flex: 1 }} />
                    <TouchableOpacity onPress={() => { tap(); setSelecting(true); setShowOlder(true); }} hitSlop={8} accessibilityRole="button"
                      accessibilityLabel="Select trips to mark checked">
                      <Text style={s.selectLink}>Select to mark checked</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            ) : null}

            {fresh.length ? <Text style={s.section}>{`Last 3 days · ${fresh.length} trip${fresh.length === 1 ? '' : 's'}`}</Text> : null}
            {fresh.map(renderCard)}

            {older.length ? (
              <TouchableOpacity style={s.olderHead} onPress={() => { tap(); setShowOlder((v) => !v); }} accessibilityRole="button" accessibilityState={{ expanded: showOlder }}>
                <View style={{ flex: 1 }}>
                  <Text style={s.olderTitle}>{`Older · ${older.length} trip${older.length === 1 ? '' : 's'}, ${older.reduce((n, g) => n + g.count, 0)} to check`}</Text>
                  <Text style={s.olderSub}>Screenshots sent more than 3 days ago</Text>
                </View>
                {showOlder ? <ChevronUp size={18} color={MUTED} /> : <ChevronDown size={18} color={MUTED} />}
              </TouchableOpacity>
            ) : null}
            {showOlder || !fresh.length ? older.map(renderCard) : null}
          </>
        )}
      </ScrollView>

      {selecting ? (
        <View style={[s.bulkBar, { bottom: insets.bottom + 12 }]}>
          <Text style={s.bulkText} numberOfLines={1}>
            {pickedIds.length ? `${pickedIds.length} trip${pickedIds.length === 1 ? '' : 's'} · ${pickedCount} to check` : 'Tap trips to pick them'}
          </Text>
          <TouchableOpacity style={[s.bulkBtn, (!pickedIds.length || busy) && { opacity: 0.45 }]} disabled={!pickedIds.length || busy} onPress={markPicked} accessibilityRole="button">
            <CircleCheckBig size={16} color="#fff" />
            <Text style={s.bulkBtnText}>{busy ? 'Marking…' : 'Mark checked'}</Text>
          </TouchableOpacity>
        </View>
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

const s = StyleSheet.create({
  body: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 48, gap: 12 },
  hero: { backgroundColor: INK, borderRadius: 22, padding: 14, gap: 12 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(245,158,11,0.25)', alignItems: 'center', justifyContent: 'center' },
  heroBig: { fontSize: 28, fontWeight: '800', color: '#fff', fontVariant: ['tabular-nums'] },
  heroUnit: { fontSize: 15, fontWeight: '700', color: 'rgba(255,255,255,0.75)' },
  heroSub: { fontSize: 13, color: 'rgba(255,255,255,0.65)', fontWeight: '600', marginTop: 1 },
  heroBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: Colors.primary, borderRadius: 14, paddingVertical: 13, paddingHorizontal: 16 },
  heroBtnText: { flexShrink: 1, color: '#fff', fontSize: 15.5, fontWeight: '800' },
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
  check: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: INK, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 11 },
  checkText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  dismiss: { flexShrink: 0, fontSize: 14, fontWeight: '700', color: MUTED },
  section: { fontSize: 13, fontWeight: '800', color: MUTED, letterSpacing: 0.3, marginTop: 4, marginLeft: 4 },
  olderHead: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#EDEDF0', paddingHorizontal: 14, paddingVertical: 12, marginTop: 4 },
  olderTitle: { fontSize: 14.5, fontWeight: '800', color: INK },
  olderSub: { fontSize: 12.5, fontWeight: '600', color: MUTED, marginTop: 1 },
  driverLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardOn: { borderColor: Colors.primary, backgroundColor: '#FFF6F4' },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: '#C9C9D1', alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  boxOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  pickMeta: { fontSize: 12.5, fontWeight: '700', color: MUTED },
  selectRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  selectLink: { fontSize: 14, fontWeight: '800', color: Colors.primary },
  selectCancel: { fontSize: 14, fontWeight: '700', color: MUTED },
  bulkBar: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: INK, borderRadius: 18, paddingVertical: 10, paddingLeft: 16, paddingRight: 10 },
  bulkText: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '700' },
  bulkBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14 },
  bulkBtnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  driverName: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: MUTED },
});
