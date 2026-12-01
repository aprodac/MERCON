/**
 * Route: /workers — the workers register (module job-orders): our own crew and partners' people.
 * Filters: All · Our own · Partners · Iqama due · Iqama expired (with counts), search by name,
 * Iqama, phone, trade or partner. A card shows who they are, who supplies them and the Iqama's
 * state by colour (green valid, amber due in 30 days, red expired), and the job they're on today
 * (Today chip and filter). + adds; a card opens the form.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Handshake, HardHat, Plus, X } from 'lucide-react-native';
import { IQAMA_WARN_DAYS, iqamaLook, supplierLook, type WorkerRecord } from '@mercon/shared-types';
import { SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Card, EmptyState, tone } from '@/ui';
import { matchesSearch } from '@mercon/mobile-shared/lib/search';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppTopBar } from '@/components/AppTopBar';
import { FilterChips } from '@/components/FilterChips';
import { ListSearch } from '@/components/ListSearch';
import { tap } from '../trips/create/components/ui';
import { WORKERS_KEY, workersApi } from './workersApi';
import { CuePill, WorkerAvatar } from './workerBits';

type Tab = 'all' | 'own' | 'partner' | 'today' | 'due' | 'expired';

export default function WorkersScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // ?partner=<id> (a partner's Workers button): only that partner's people, until cleared.
  const params = useLocalSearchParams<{ partner?: string }>();
  const [partnerId, setPartnerId] = useState<string | null>(params.partner ?? null);
  const [tab, setTab] = useState<Tab>(params.partner ? 'partner' : 'all');
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: WORKERS_KEY, queryFn: () => workersApi.list() });
  const all = useMemo(() => q.data?.rows ?? [], [q.data]);
  const active = all.filter((w) => w.is_active);
  const counts: Record<Tab, number> = {
    all: active.length,
    own: active.filter((w) => !w.provider).length,
    partner: active.filter((w) => !!w.provider).length,
    today: active.filter((w) => !!w.today).length,
    due: active.filter((w) => w.iqama_status === 'due').length,
    expired: active.filter((w) => w.iqama_status === 'expired').length,
  };
  const shown = useMemo(() => (tab === 'all' ? all : active)
    .filter((w) => !partnerId || w.provider?.id === partnerId)
    .filter((w) => tab === 'all' || (tab === 'own' ? !w.provider : tab === 'partner' ? !!w.provider : tab === 'today' ? !!w.today : w.iqama_status === tab))
    .filter((w) => matchesSearch(search, [w.name, w.ref_id ?? '', w.trade ?? '', w.phone ?? '', w.iqama_number ?? '', w.provider?.name ?? ''])),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [all, tab, search, partnerId]);

  const add = () => router.push('/worker-edit' as any);
  const partnerName = partnerId ? all.find((w) => w.provider?.id === partnerId)?.provider?.name ?? 'This partner' : null;
  const tabs: { key: Tab; label: string; dot?: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'own', label: 'Our own' },
    { key: 'partner', label: 'Partners', dot: tone.violet.dot },
    { key: 'today', label: 'On a job today', dot: tone.sky.dot },
    { key: 'due', label: `Iqama due ${IQAMA_WARN_DAYS}d`, dot: tone.amber.dot },
    { key: 'expired', label: 'Iqama expired', dot: tone.red.dot },
  ];

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Workers" actions={[{ icon: Plus, label: 'Add worker', onPress: add }]} />
      <ScrollView
        contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
      >
        <FilterChips<Tab> value={tab} onChange={setTab} items={tabs.map((t) => ({ ...t, count: q.data ? counts[t.key] : '–' }))} />
        <ListSearch value={search} onChangeText={setSearch} placeholder="Search name, Iqama, phone, trade, partner" />
        {partnerName ? (
          <Pressable onPress={() => { tap(); setPartnerId(null); }} style={s.partnerChip} accessibilityRole="button" accessibilityLabel={`Showing ${partnerName} only, clear`}>
            <Handshake size={14} color="#6D28D9" /><Text style={s.partnerChipText} numberOfLines={1}>{partnerName}</Text><X size={14} color="#6D28D9" />
          </Pressable>
        ) : null}

        {q.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={76} radius={18} /><SkeletonBlock height={76} radius={18} /><SkeletonBlock height={76} radius={18} /></View>
        ) : q.isError ? (
          <EmptyState icon={HardHat} tone="red" title="Couldn’t load the workers" text={(q.error as Error)?.message ?? 'Pull to try again.'} action="Try again" onAction={() => q.refetch()} />
        ) : !shown.length ? (
          all.length
            ? <EmptyState icon={HardHat} title="No worker matches" text="Try another tab or search." action="Show everyone" onAction={() => { setTab('all'); setSearch(''); setPartnerId(null); }} />
            : <EmptyState icon={HardHat} title="No workers yet" text="Add your own crew and the people partners supply, then name them on job orders." action="Add worker" onAction={add} />
        ) : (
          shown.map((w) => <WorkerCard key={w.id} w={w} onPress={() => router.push({ pathname: '/worker-edit', params: { id: w.id } } as any)} />)
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function WorkerCard({ w, onPress }: { w: WorkerRecord; onPress: () => void }) {
  const iq = iqamaLook(w);
  // Expired / due Iqama: a coloured edge on the card, the same red / amber as the pill.
  const edge = !w.is_active ? null : w.iqama_status === 'expired' ? tone.red.dot : w.iqama_status === 'due' ? tone.amber.dot : null;
  return (
    <Card onPress={onPress} accessibilityLabel={`${w.name}, ${w.provider ? w.provider.name : 'our own'}, ${iq.label}`}
      style={[s.card, !w.is_active && { opacity: 0.55 }, edge ? { borderLeftWidth: 4, borderLeftColor: edge } : null]}>
      <WorkerAvatar name={w.name} partner={!!w.provider} iqama={w.is_active ? w.iqama_status : undefined} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.name} numberOfLines={1}>{w.name}{!w.is_active ? '  · inactive' : ''}</Text>
        <Text style={s.meta} numberOfLines={1}>{[w.trade, w.ref_id].filter(Boolean).join(' · ') || 'No trade yet'}</Text>
        <View style={s.chips}>
          <CuePill look={supplierLook(w.provider?.name)} icon={w.provider ? Handshake : HardHat} />
          <CuePill look={iq} />
          {w.today ? <CuePill look={{ cue: 'info', label: `Today: ${w.today.order_ref ?? 'order'} · ${w.today.what}`, short: 'Today' }} icon={CalendarClock} /> : null}
        </View>
      </View>
    </Card>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.coolGray },
  body: { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  name: { fontSize: 15.5, fontWeight: '800', color: Colors.charcoal },
  meta: { fontSize: 12.5, color: Colors.gray500 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  partnerChip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: '#EFEAFD' },
  partnerChipText: { fontSize: 13, fontWeight: '800', color: '#6D28D9', maxWidth: 220 },
});
