/**
 * Operator Home ("today at a glance"), under the MERCON top bar. Order from
 * Lazin (15 Nov #9642–#9643): the alerts on top, then Monthly | Extra as the
 * main block, then the rest; "Done / On the road" no longer repeats at the top.
 *   (no greeting line since 22 Nov — a slim note only when the live data is old)
 *   EmergencyStrip    only while a driver emergency is open
 *   NeedsCard         what needs you, a separate card per kind (Not started, No GPS,
 *                     Photos to send, Check stop times…) naming its trip, most important first
 *   OrdersStrip       orders-first companies only (business pack, lib/experience.ts): open,
 *                     need attention, drafts, open value — each opens Orders on its tab
 *   WorkToday         orders-first only: machines and crews on site now and starting today /
 *                     tomorrow; there the trip sections are titled "Trucks on the road" and
 *                     "Trips starting soon" (packExperience().words)
 * Which sections show, and in what order, comes from the company's business pack
 * (shared-types packExperience().home): Contract as above; Multi-service and Equipment put
 * Orders second; Long-haul, Equipment and Start small have no Monthly | Extra block.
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
import { StartingSoon } from '../home/StartingSoon';
import { OrdersStrip } from '../home/OrdersStrip';
import { WorkToday } from '../home/WorkToday';
import { usePackExperience } from '@/lib/experience';
import type { HomeSection } from '@mercon/shared-types';
import { needTiles } from '../home/needsTiles';
import { Colors } from '@mercon/mobile-shared/theme/tokens';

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
  const pack = usePackExperience();
  const { data: me } = useCurrentUser();
  const { onIntent, openTrip, toast, setToast } = useActionIntent();

  const emergencies = useMemo(() => inbox.items.filter((i) => i.kind === 'emergency'), [inbox.items]);
  const needs = useMemo(() => needTiles(inbox.items), [inbox.items]);

  const trips = (view: string) => router.push({ pathname: '/trips', params: { view } });

  /** Every Home section; the pack picks which show and in what order. */
  const sections: Record<HomeSection, React.ReactNode> = {
    needs: (
      <NeedsCard
        needs={needs}
        items={inbox.items}
        loading={inbox.loading}
        onTodo={() => router.push({ pathname: '/notifications', params: { tab: 'todo' } })}
        onKind={(kind) => router.push({ pathname: '/needs-action', params: { kind } })}
      />
    ),
    orders: <OrdersStrip onOpen={(tab) => router.push({ pathname: '/orders', params: tab ? { tab } : {} } as any)} />,
    work: <WorkToday tz={inbox.tz} title={pack.words.workTitle} onOpenOrder={(id) => router.push({ pathname: '/order-details', params: { id } } as any)} onAll={() => router.push('/planning' as any)} />,
    monthly: <BillingSplitCard tz={inbox.tz} now={now} onOpen={(p) => router.push({ pathname: '/monthly-sets', params: p } as any)} onOpenTrip={(id) => openTrip(id)} />,
    live: (
      <View style={{ gap: 24 }}>
        {inbox.liveError ? <ErrorState message={`Couldn't load ${pack.words.liveTitle.toLowerCase()}.`} onRetry={inbox.retry} /> : null}
        <LiveTrips
          units={inbox.units}
          loading={inbox.loading}
          tz={inbox.tz}
          now={now}
          onOpenTrip={(id) => openTrip(id)}
          title={pack.words.liveTitle}
          allLabel={pack.words.liveAll}
          onTrack={(trip) => router.push({ pathname: '/fleet-map', params: { trip } })}
          onAll={() => trips('now')}
          onMap={() => router.push('/fleet-map')}
        />
      </View>
    ),
    soon: <StartingSoon units={inbox.units} tz={inbox.tz} now={now} title={pack.words.soonTitle} onOpenTrip={(id) => openTrip(id)} onAll={() => trips('schedule')} />,
    fleet: (
      <FleetUtilisation units={inbox.units} onAll={() => router.push('/vehicles')}
        onOpenTruck={(id) => router.push({ pathname: '/vehicle-details', params: { id } })} onOpenTrip={(id) => openTrip(id)} />
    ),
    yesterday: (
      <YesterdayLine
        onOpen={() => router.push({ pathname: '/report-delays', params: { period: 'yesterday' } })}
        onWeek={() => router.push({ pathname: '/report-delays', params: { period: 'week' } })}
        onReports={() => router.push('/reports')}
      />
    ),
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#F6F6F7' }} edges={['top']}>
      <AppTopBar urgent={inbox.counts.now} actions={[{ icon: Search, label: pack.words.searchLabel, onPress: () => router.push(pack.words.searchRoute as any) }]} />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 120, gap: 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.primary} />}
      >
        {/* No greeting / date / "Live · updated" line (owner, 22 Nov: it took a lot of space). Only when the
            live data is old does a slim note say so. */}
        {inbox.updatedAt && now - inbox.updatedAt > 5 * 60_000 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: '#FFF6E5', marginBottom: -12 }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: '#F59E0B' }} />
            <Text style={{ fontSize: 12, fontWeight: '600', color: '#8A5200' }}>{updatedLabel(inbox.updatedAt, now)}</Text>
          </View>
        ) : null}

        <EmergencyStrip
          items={emergencies}
          now={now}
          onIntent={onIntent}
          onOpenTrip={(id) => openTrip(id)}
          onAll={() => router.push({ pathname: '/notifications', params: { tab: 'todo' } })}
        />

        {/* Sections in the business pack's order (shared-types packExperience().home; Contract keeps
            Lazin's order of 15 Nov: alerts, then Monthly | Extra as the main block). */}
        {pack.home.map((id) => <React.Fragment key={id}>{sections[id]}</React.Fragment>)}
      </ScrollView>
      {/* Finished trips waiting for an answer on extra charges */}
      <ChargeAssistant userName={me?.name || me?.username || undefined} />
      <Toast visible={!!toast} message={toast?.message ?? ''} type={toast?.type ?? 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

