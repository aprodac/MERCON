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
import { IQAMA_WARN_DAYS, type WorkerRecord } from '@mercon/shared-types';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { matchesSearch } from '@mercon/mobile-shared/lib/search';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppTopBar } from '@/components/AppTopBar';
import { FilterChips } from '@/components/FilterChips';
import { ListSearch } from '@/components/ListSearch';
import { tap } from '../trips/create/components/ui';
import { WORKERS_KEY, workersApi } from './workersApi';

type Tab = 'all' | 'own' | 'partner' | 'today' | 'due' | 'expired';

export const IQAMA_LOOK = {
  valid: { bg: '#EAF3DE', fg: '#27500A' },
  due: { bg: '#FAEEDA', fg: '#854F0B' },
  expired: { bg: '#FDECEC', fg: '#B42318' },
  none: { bg: '#F1F1F3', fg: '#6B6B76' },
} as const;

export function iqamaWords(w: WorkerRecord): string {
  if (w.iqama_status === 'none') return 'No Iqama date';
  const d = new Date(w.iqama_expiry!).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  if (w.iqama_status === 'expired') return `Iqama expired ${d}`;
  if (w.iqama_status === 'due') return w.iqama_days === 0 ? 'Iqama expires today' : `Iqama: ${w.iqama_days} days left`;
  return `Iqama to ${d}`;
}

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
    { key: 'partner', label: 'Partners', dot: '#6D28D9' },
    { key: 'today', label: 'On a job today', dot: '#0369A1' },
    { key: 'due', label: `Iqama due ${IQAMA_WARN_DAYS}d`, dot: IQAMA_LOOK.due.fg },
    { key: 'expired', label: 'Iqama expired', dot: IQAMA_LOOK.expired.fg },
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
          <EmptyState title="Couldn’t load the workers" subtitle={(q.error as Error)?.message ?? 'Pull to try again.'} />
        ) : !shown.length ? (
          <View style={s.empty}>
            <View style={s.emptyIcon}><HardHat size={26} color={Colors.gray500} /></View>
            <Text style={s.emptyTitle}>{all.length ? 'No worker matches' : 'No workers yet'}</Text>
            {!all.length ? (
              <Pressable onPress={() => { tap(); add(); }} style={({ pressed }) => [s.emptyBtn, pressed && { opacity: 0.8 }]} accessibilityRole="button">
                <Plus size={16} color={Colors.white} strokeWidth={2.6} /><Text style={s.emptyBtnText}>Add worker</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          shown.map((w) => <WorkerCard key={w.id} w={w} onPress={() => router.push({ pathname: '/worker-edit', params: { id: w.id } } as any)} />)
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function WorkerCard({ w, onPress }: { w: WorkerRecord; onPress: () => void }) {
  const look = IQAMA_LOOK[w.iqama_status];
  const initials = w.name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
  return (
    <Pressable onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`${w.name}, ${w.provider ? w.provider.name : 'our own'}, ${iqamaWords(w)}`}
      style={({ pressed }) => [s.card, !w.is_active && { opacity: 0.55 }, pressed && { opacity: 0.8, transform: [{ scale: 0.99 }] }]}>
      <View style={[s.avatar, w.provider && { backgroundColor: '#EFEAFD' }]}>
        <Text style={[s.initials, w.provider && { color: '#6D28D9' }]}>{initials || '?'}</Text>
        {w.iqama_status === 'expired' || w.iqama_status === 'due' ? <View style={[s.badge, { backgroundColor: look.fg }]}><Text style={s.badgeText}>!</Text></View> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.name} numberOfLines={1}>{w.name}{!w.is_active ? '  · inactive' : ''}</Text>
        <Text style={s.meta} numberOfLines={1}>{[w.trade, w.ref_id].filter(Boolean).join(' · ') || 'No trade yet'}</Text>
        <View style={s.chips}>
          <View style={[s.chip, { backgroundColor: w.provider ? '#EFEAFD' : '#F1F1F3' }]}>
            {w.provider ? <Handshake size={12} color="#6D28D9" /> : <HardHat size={12} color="#52525B" />}
            <Text style={[s.chipText, { color: w.provider ? '#6D28D9' : '#52525B' }]} numberOfLines={1}>{w.provider ? w.provider.name : 'Our own'}</Text>
          </View>
          <View style={[s.chip, { backgroundColor: look.bg }]}><Text style={[s.chipText, { color: look.fg }]} numberOfLines={1}>{iqamaWords(w)}</Text></View>
          {w.today ? (
            <View style={[s.chip, { backgroundColor: '#E0F2FE' }]}>
              <CalendarClock size={12} color="#0369A1" />
              <Text style={[s.chipText, { color: '#0369A1' }]} numberOfLines={1}>{`Today: ${w.today.order_ref ?? 'order'} · ${w.today.what}`}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.coolGray },
  body: { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: Colors.white },
  avatar: { width: 46, height: 46, borderRadius: 15, backgroundColor: '#F1F1F3', alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 15, fontWeight: '800', color: '#3E3C3D' },
  badge: { position: 'absolute', right: -3, top: -3, width: 17, height: 17, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: Colors.white, fontSize: 11, fontWeight: '900', marginTop: -1 },
  name: { fontSize: 15.5, fontWeight: '800', color: Colors.charcoal },
  meta: { fontSize: 12.5, color: Colors.gray500 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, maxWidth: '100%' },
  chipText: { fontSize: 11.5, fontWeight: '700' },
  partnerChip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: '#EFEAFD' },
  partnerChipText: { fontSize: 13, fontWeight: '800', color: '#6D28D9', maxWidth: 220 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 40 },
  emptyIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: Colors.white, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: Colors.charcoal },
  emptyBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, paddingHorizontal: 18, borderRadius: 14, backgroundColor: Colors.primary },
  emptyBtnText: { color: Colors.white, fontSize: 15, fontWeight: '800' },
});
