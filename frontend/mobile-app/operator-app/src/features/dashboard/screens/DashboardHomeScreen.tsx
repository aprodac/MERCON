/**
 * Operator Home ("today at a glance"), under the MERCON top bar. Order from
 * Lazin (15 Nov #9642–#9643): the alerts on top, then Monthly | Extra as the
 * main block, then the rest; "Done / On the road" no longer repeats at the top.
 *   greeting          "Good afternoon, <name>" with today's date at the end of the line
 *   EmergencyStrip    only while a driver emergency is open
 *   NeedsCard         what needs you, a separate card per kind (Not started, No GPS,
 *                     Photos to send, Check stop times…) naming its trip, most important first
 *   BillingSplitCard  Monthly | Extra: each customer's set with its logo, progress
 *                     and drivers' faces; today's extra trips one row each
 *   LiveTrips         a card per trip on the road (map, truck photo, customer
 *                     logo, next stop, driver photo + call), late first; "Map" opens the Fleet map
 *   FleetUtilisation  folded to one line by default; opens to the share of
 *                     trucks that ran a trip today / week / month, by body type
 * Everything to act on in full lives on Notifications → To do.
 * Composes hooks + components only — no direct API calls here.
 *
 * The bottom tab bar isn't rendered by this screen: it's mounted once, above
 * the route stack, in src/app/_layout.tsx (`<OperatorBottomNav />`), so every
 * operator screen shares one persistent nav instead of remounting it.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Search } from 'lucide-react-native';
import { ErrorState } from '@mercon/mobile-shared/ui';
import { AppTopBar } from '@/components/AppTopBar';
import { ChargeAssistant } from '@/features/charges/ChargeAssistant';
import { useDashboardRefresh } from '../hooks';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useActionInbox } from '../actions/useActionInbox';
import { useActionIntent } from '../actions/useActionIntent';
import { EmergencyStrip } from '../home/EmergencyStrip';
import { NeedsCard } from '../home/NeedsCard';
import { LiveTrips } from '../home/LiveTrips';
import { FleetUtilisation } from '../home/FleetUtilisation';
import { BillingSplitCard } from '../home/BillingSplitCard';
import { YesterdayLine } from '../home/YesterdayLine';
import { TodayStrip } from '../home/TodayStrip';
import { isLateToStart } from '../../../lib/operator';
import { dateLabel, greeting } from '../home/today';
import { needTiles } from '../home/needsTiles';

/** "Updated just now" / "Updated 3 min ago" / "Updated 2 h ago". */
function updatedLabel(at: number, now: number): string {
  const min = Math.floor(Math.max(0, now - at) / 60_000);
  if (min < 1) return 'Live · updated just now';
  if (min < 60) return `Live · updated ${min} min ago`;
  return `Updated ${Math.floor(min / 60)} h ago — pull down to refresh`;
}

export default function DashboardHomeScreen() {
  const router = useRouter();
  // Ticks each minute so "in 20 min" / "2h late" stay current.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const { refreshing, refresh } = useDashboardRefresh();

  const inbox = useActionInbox();
  const { data: me } = useCurrentUser();
  const { onIntent, openTrip, toast, setToast } = useActionIntent();

  const emergencies = useMemo(() => inbox.items.filter((i) => i.kind === 'emergency'), [inbox.items]);
  const needs = useMemo(() => needTiles(inbox.items), [inbox.items]);
  // Right now, for the coloured chips under the greeting (same rules as the Fleet ring).
  const today = useMemo(() => {
    const trucks = inbox.units.filter((u) => u.vehicle && u.vehicle.status !== 'Inactive');
    const late = inbox.units.filter((u) => u.trip?.phase === 'delayed' || isLateToStart(u)).length;
    const free = trucks.filter((u) => u.driver && u.vehicle!.status !== 'Maintenance' && !(u.trip && u.trip.phase !== 'upcoming')).length;
    return { late, free };
  }, [inbox.units]);

  const first = (me?.name || me?.username || '').trim().split(/\s+/)[0];
  const hello = `${greeting(inbox.tz, now)}${first ? `, ${first[0].toUpperCase()}${first.slice(1)}` : ''}`;
  const trips = (view: string) => router.push({ pathname: '/trips', params: { view } });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#F6F6F7' }} edges={['top']}>
      <AppTopBar urgent={inbox.counts.now} actions={[{ icon: Search, label: 'Search trips', onPress: () => router.push('/trips') }]} />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 120, gap: 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#FA634E" />}
      >
        {/* The date sits at the end of the greeting's line instead of a row of its own (owner, 23 Oct). */}
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingHorizontal: 2 }}>
          <Text style={{ flex: 1, fontSize: 24, fontWeight: '700', color: '#3E3C3D', letterSpacing: -0.4 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} accessibilityRole="header">{hello}</Text>
          <Text style={{ fontSize: 13, fontWeight: '500', color: '#6B6B76' }}>{dateLabel(inbox.tz, now)}</Text>
        </View>
        {/* How fresh the live data is, so nobody has to pull to refresh just to be sure. */}
        {inbox.updatedAt ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -18, paddingHorizontal: 2 }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: now - inbox.updatedAt > 5 * 60_000 ? '#F59E0B' : '#22C55E' }} />
            <Text style={{ fontSize: 12, fontWeight: '500', color: '#6B6B76' }}>{updatedLabel(inbox.updatedAt, now)}</Text>
          </View>
        ) : null}

        {inbox.units.length ? (
          <TodayStrip onRoad={inbox.counts.running} late={today.late} free={today.free}
            onRoadPress={() => trips('now')} latePress={() => trips('delayed')} freePress={() => router.push('/vehicles')} />
        ) : null}

        <EmergencyStrip
          items={emergencies}
          now={now}
          onIntent={onIntent}
          onOpenTrip={(id) => openTrip(id)}
          onAll={() => router.push({ pathname: '/notifications', params: { tab: 'todo' } })}
        />

        {/* Alerts first, then Monthly | Extra as the main block (Lazin, 15 Nov #9642–#9643). */}
        <NeedsCard
          needs={needs}
          items={inbox.items}
          loading={inbox.loading}
          onTodo={() => router.push({ pathname: '/notifications', params: { tab: 'todo' } })}
          onKind={(kind) => router.push({ pathname: '/needs-action', params: { kind } })}
        />

        <YesterdayLine onOpen={() => router.push({ pathname: '/report-delays', params: { period: 'yesterday' } })} />

        <BillingSplitCard tz={inbox.tz} now={now} onOpen={(p) => router.push({ pathname: '/monthly-sets', params: p } as any)} onOpenTrip={(id) => openTrip(id)} />

        {inbox.liveError ? <ErrorState message="Couldn't load live trips." onRetry={inbox.retry} /> : null}

        <LiveTrips
          units={inbox.units}
          loading={inbox.loading}
          tz={inbox.tz}
          now={now}
          onOpenTrip={(id) => openTrip(id)}
          onTrack={(trip) => router.push({ pathname: '/fleet-map', params: { trip } })}
          onAll={() => trips('now')}
          onMap={() => router.push('/fleet-map')}
        />

        <FleetUtilisation units={inbox.units} onAll={() => router.push('/vehicles')}
          onOpenTruck={(id) => router.push({ pathname: '/vehicle-details', params: { id } })} onOpenTrip={(id) => openTrip(id)} />

      </ScrollView>
      {/* Finished trips waiting for an answer on extra charges */}
      <ChargeAssistant userName={me?.name || me?.username || undefined} />
      <Toast visible={!!toast} message={toast?.message ?? ''} type={toast?.type ?? 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

