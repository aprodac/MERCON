/**
 * Route: /quotes (module job-orders) — service quotes (Multi-service round 2, phase 3), the same as
 * the web's Quotes: a summary (waiting for an answer, won this month, win rate), tabs by state, one
 * row per quote (number, customer, services, total, state). + makes a new quote; a row opens it.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { FileText, Plus } from 'lucide-react-native';
import { quoteLook, type ServiceQuoteState } from '@mercon/shared-types';
import { matchesSearch } from '@mercon/mobile-shared/lib/search';
import { AppTopBar } from '@/components/AppTopBar';
import { FilterChips } from '@/components/FilterChips';
import { ListSearch } from '@/components/ListSearch';
import { Card, EmptyState, Stat, color, tone } from '@/ui';
import { SkeletonRows, fmtSar, tap } from '../../trips/create/components/ui';
import { CuePill } from '../../workers/workerBits';
import { ServiceDot } from '../orderBits';
import { QUOTES_KEY, quotesApi } from './quotesApi';

type Tab = 'Open' | ServiceQuoteState | 'All';
const TABS: { key: Tab; label: string; dot?: string }[] = [
  { key: 'Open', label: 'Open' }, { key: 'Sent', label: 'Sent', dot: tone.sky.dot }, { key: 'Accepted', label: 'Accepted', dot: tone.green.dot },
  { key: 'Expired', label: 'Expired', dot: tone.amber.dot }, { key: 'Draft', label: 'Drafts' }, { key: 'Rejected', label: 'Rejected', dot: tone.red.dot }, { key: 'All', label: 'All' },
];

export default function QuotesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(() => TABS.find((t) => t.key === params.tab)?.key ?? 'Open');
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: QUOTES_KEY, queryFn: () => quotesApi.list() });
  const all = useMemo(() => q.data?.data ?? [], [q.data]);
  const s = q.data?.summary;
  const inTab = (st: ServiceQuoteState, t: Tab) => t === 'All' || (t === 'Open' ? st === 'Draft' || st === 'Sent' : st === t);
  const rows = all.filter((x) => inTab(x.state, tab)).filter((x) => matchesSearch(search, [x.ref_id, x.customer.name, x.subject ?? '', ...x.lines.map((l) => l.description)]));
  const add = () => router.push('/quote-edit' as any);

  return (
    <SafeAreaView style={st.page} edges={['top']}>
      <AppTopBar title="Quotes" actions={[{ icon: Plus, label: 'New quote', onPress: add }]} />
      <ScrollView contentContainerStyle={[st.body, { paddingBottom: 120 + insets.bottom }]} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
        <Card style={st.stats}>
          <Stat value={s ? fmtSar(s.waiting_value) : '–'} label="Waiting · SAR" tone="sky" />
          <Stat value={s ? fmtSar(s.won_this_month.value) : '–'} label="Won this month" tone="green" />
          <Stat value={s?.win_rate != null ? `${s.win_rate}%` : '–'} label="Win rate" tone="violet" />
        </Card>
        {s?.to_order ? (
          <Pressable onPress={() => { tap(); setTab('Accepted'); }} style={st.hint} accessibilityRole="button">
            <Text style={st.hintText}>{`${s.to_order} accepted, not an order yet`}</Text>
          </Pressable>
        ) : null}
        <FilterChips<Tab> value={tab} onChange={setTab} items={TABS.map((t) => ({ ...t, count: all.filter((x) => inTab(x.state, t.key)).length }))} />
        <ListSearch value={search} onChangeText={setSearch} placeholder="Search quote no., customer or service" />

        {q.isLoading ? <SkeletonRows rows={4} height={72} />
          : q.isError ? <EmptyState icon={FileText} tone="red" title="Couldn’t load the quotes" text={(q.error as Error).message} action="Try again" onAction={() => q.refetch()} />
            : !rows.length ? (
              <EmptyState icon={FileText} title={all.length ? 'No quote here' : 'No quotes yet'}
                text={all.length ? 'Try another tab.' : 'Quote a job with transport, cranes and crews in one PDF; accepted, it becomes the order.'}
                action={all.length ? undefined : 'New quote'} onAction={add} />
            ) : (
              <Card padded={false}>
                {rows.map((x, i) => (
                  <Pressable key={x.id} onPress={() => { tap(); router.push({ pathname: '/quote-details', params: { id: x.id } } as any); }}
                    style={({ pressed }) => [st.row, i > 0 && st.sep, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={`${x.ref_id}, ${x.customer.name}`}>
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <View style={st.top}>
                        <Text style={st.ref}>{x.ref_id}</Text>
                        <View style={st.dots}>{x.services.map((sv) => <ServiceDot key={sv} service={sv} size={18} />)}</View>
                      </View>
                      <Text style={st.cust} numberOfLines={1}>{x.customer.name}</Text>
                      {x.subject ? <Text style={st.sub} numberOfLines={1}>{x.subject}</Text> : null}
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 5 }}>
                      <Text style={st.total}>{`SAR ${fmtSar(x.total_amount)}`}</Text>
                      <CuePill look={quoteLook(x.state, !!x.order)} />
                    </View>
                  </Pressable>
                ))}
              </Card>
            )}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.page },
  body: { paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  stats: { flexDirection: 'row', gap: 8, paddingVertical: 12 },
  hint: { alignSelf: 'flex-start', backgroundColor: tone.amber.bg, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  hintText: { fontSize: 13, fontWeight: '700', color: tone.amber.fg },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ref: { fontSize: 15, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  dots: { flexDirection: 'row', gap: 3 },
  cust: { fontSize: 14, fontWeight: '600', color: color.ink },
  sub: { fontSize: 12.5, color: color.muted },
  total: { fontSize: 14.5, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
});
