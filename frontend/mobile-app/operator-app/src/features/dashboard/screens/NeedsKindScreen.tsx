/**
 * One kind of "needs you" item on its own page (Home → a Today card tile):
 * every item of that kind, by urgency, worst first, each with its buttons and
 * swipe shortcuts. Same live items as Notifications → To do.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CircleCheckBig } from 'lucide-react-native';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { EmptyState, SectionLabel, SkeletonCard, BG, p } from '../../notifications/components/parts';
import { useDashboardRefresh } from '../hooks';
import { useCards } from '../../notifications/hooks/useCards';
import { useActionInbox } from '../actions/useActionInbox';
import { useActionIntent } from '../actions/useActionIntent';
import { ActionRow, worstFirst } from '../actions/NeedsAction';
import type { ActionKind, Urgency } from '../actions/actionModel';
import { TILE_LABEL } from '../home/needsTiles';
import TimeChecksScreen from '../timeChecks/TimeChecksScreen';
import NotRecordedScreen from '../notRecorded/NotRecordedScreen';
import { Colors } from '@mercon/mobile-shared/theme/tokens';

const SECTIONS: { urgency: Urgency; title: string }[] = [
  { urgency: 'now', title: 'Urgent' },
  // Not "Today": the items aren't from today, they need doing soon (TestFlight 7 Nov).
  { urgency: 'today', title: 'To do' },
  { urgency: 'watch', title: 'Can wait' },
];

export default function NeedsKindScreen() {
  const params = useLocalSearchParams<{ kind?: string }>();
  // Stop times to check have their own screen: trip cards, and the check opens right there.
  if (params.kind === 'time-check') return <TimeChecksScreen />;
  // Trips a driver never recorded in the app: their own screen, to complete them in one go.
  if (params.kind === 'not-recorded') return <NotRecordedScreen />;
  return <KindList kind={params.kind} />;
}

function KindList({ kind: param }: { kind?: string }) {
  const router = useRouter();
  const kind = (Object.keys(TILE_LABEL) as ActionKind[]).find((k) => k === param) ?? null;

  // Ticks each minute so "12m late" stays current.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const inbox = useActionInbox();
  const { onIntent, openTrip, toast, setToast } = useActionIntent();
  const { refreshing, refresh } = useDashboardRefresh();
  const items = useMemo(() => inbox.items.filter((i) => i.kind === kind), [inbox.items, kind]);
  // Faces, trip tags and route on each row — the same cards Notifications → To do uses (22 Nov).
  const tripIds = useMemo(() => items.map((i) => i.tripId), [items]);
  const driverIds = useMemo(() => items.map((i) => i.driverId), [items]);
  const cards = useCards(tripIds, driverIds);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: BG }} edges={['top']}>
      <AppTopBar title={kind ? TILE_LABEL[kind] : 'Needs you'} onBack={back} />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 48, gap: 20 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.primary} />}
      >
        {inbox.loading && items.length === 0 ? (
          <SkeletonCard rows={4} />
        ) : items.length === 0 ? (
          <EmptyState icon={CircleCheckBig} color="#16A34A" title="All clear" text="Nothing left here. New ones show up as they happen." />
        ) : (
          SECTIONS.map((sec) => {
            const list = items.filter((i) => i.urgency === sec.urgency).sort(worstFirst);
            if (list.length === 0) return null;
            return (
              <View key={sec.urgency}>
                <SectionLabel title={sec.title} count={list.length} tone={sec.urgency === 'now' ? 'red' : undefined} />
                <View style={p.card}>
                  {list.map((item, i) => (
                    <ActionRow key={item.key} item={item} first={i === 0} now={now} cards={cards} onIntent={onIntent} onOpenTrip={(id) => openTrip(id)} />
                  ))}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
      <Toast visible={!!toast} message={toast?.message ?? ''} type={toast?.type ?? 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}
