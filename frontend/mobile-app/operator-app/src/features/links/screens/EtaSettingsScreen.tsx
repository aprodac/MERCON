/**
 * Arrival time (ETA) on customer pages — one switch for all companies, then a
 * choice per company: same as all, always show or never show. A single link can
 * still override it on its own page. Off means the trip page, the all-trucks
 * page and its preview show no arrival time and no on time / late; the status,
 * stops and planned times stay.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, FlatList, RefreshControl, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Clock, Search, X } from 'lucide-react-native';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { AppTopBar } from '@/components/AppTopBar';
import { BG, Chips, EmptyState, INK, LINE, MUTED, SectionLabel, SkeletonCard, p, tap } from '@/features/notifications/components/parts';
import { TONE } from '@/features/trips/details/tripDetailsModel';
import { linksApi, type EtaCompany, type EtaSettings } from '../linksApi';

type Show = 'all' | 'off' | 'custom';
const SHOWS: { value: Show; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'off', label: 'ETA off' },
  { value: 'custom', label: 'Own setting' },
];

export const ETA_KEY = ['tracking-eta'] as const;

export default function EtaSettingsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [error, setError] = useState<string | null>(null);

  const eta = useQuery({ queryKey: ETA_KEY, queryFn: linksApi.getEta });
  const done = (data: EtaSettings) => {
    setError(null);
    qc.setQueryData(ETA_KEY, data);
    // Link pages show the effective setting; let them reload.
    void qc.invalidateQueries({ queryKey: ['tracking-link'] });
  };
  const fail = (e: unknown) => setError(getApiErrorMessage(e));
  const all = useMutation({ mutationFn: linksApi.setAllEta, onSuccess: done, onError: fail });
  const one = useMutation({
    mutationFn: ({ id, value }: { id: string; value: boolean | null }) => linksApi.setCompanyEta(id, value),
    onSuccess: done,
    onError: fail,
  });
  const busy = all.isPending || one.isPending;

  const d = eta.data;
  const offCount = d ? d.companies.filter((c) => !c.effective).length : 0;
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (d?.companies ?? []).filter((c) =>
      (!q || c.name.toLowerCase().includes(q))
      && (show === 'all' || (show === 'off' ? !c.effective : c.show_eta !== null)));
  }, [d, search, show]);

  const header = (
    <View style={{ gap: 14, paddingTop: 12, paddingBottom: 12 }}>
      <View style={s.pad}>
        <View style={[p.card, { padding: 14, gap: 12 }]}>
          <TouchableOpacity
            style={s.allRow}
            onPress={() => { if (d && !busy) { tap(); all.mutate(!d.all_companies); } }}
            disabled={!d || busy}
            activeOpacity={0.7}
            accessibilityRole="switch"
            accessibilityState={{ checked: !!d?.all_companies, disabled: !d || busy }}
          >
            <View style={[s.icon, { backgroundColor: d?.all_companies === false ? TONE.amber.bg : TONE.sky.bg }]}>
              <Clock size={18} color={d?.all_companies === false ? TONE.amber.fg : TONE.sky.fg} strokeWidth={2.2} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={s.allTitle}>Arrival time for all companies</Text>
              <Text style={s.allText}>{d?.all_companies === false ? 'Off — customers see no arrival time, unless a company below is set to show it.' : 'On — customers see “Arrives around …” and on time / late.'}</Text>
            </View>
            <Switch
              value={!!d?.all_companies}
              onValueChange={(v) => { tap(); all.mutate(v); }}
              disabled={!d || busy}
              trackColor={{ true: Colors.primary, false: '#D4D4D8' }}
              ios_backgroundColor="#D4D4D8"
              accessibilityLabel="Arrival time for all companies"
            />
          </TouchableOpacity>
          <View style={s.note}>
            <Text style={s.noteText}>
              Off hides the arrival time and on time / late on the trip page and the all-trucks page. The status, stops and planned times stay. A single link can still be changed on its own page.
            </Text>
          </View>
        </View>
      </View>
      {error ? <View style={s.pad}><Text style={s.errorText}>{error}</Text></View> : null}
      <View style={s.pad}>
        <SectionLabel title="Each company" right={d ? <Text style={s.offCount}>{offCount ? `${offCount} with ETA off` : 'ETA on for all'}</Text> : null} />
        <View style={s.search}>
          <Search size={17} color={MUTED} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Company name"
            placeholderTextColor="#A1A1AA"
            style={s.searchInput}
            autoCorrect={false}
            returnKeyType="search"
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch('')} hitSlop={10} accessibilityLabel="Clear search">
              <X size={16} color={MUTED} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
      <Chips options={SHOWS} value={show} onChange={setShow} />
    </View>
  );

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <AppTopBar title="Arrival time (ETA)" onBack={() => router.back()} />
      <FlatList
        data={rows}
        keyExtractor={(c) => c.id}
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={eta.isRefetching} onRefresh={() => eta.refetch()} tintColor={Colors.primary} />}
        renderItem={({ item, index }) => (
          <View style={s.pad}>
            <CompanyRow
              company={item}
              allOn={!!d?.all_companies}
              first={index === 0}
              last={index === rows.length - 1}
              disabled={busy}
              onChange={(value) => one.mutate({ id: item.id, value })}
            />
          </View>
        )}
        ListEmptyComponent={
          eta.isLoading ? (
            <View style={s.pad}><SkeletonCard rows={4} /></View>
          ) : eta.isError ? (
            <View style={s.pad}>
              <View style={[p.card, { padding: 14 }]}>
                <Text style={s.errorText}>{`Couldn't load: ${getApiErrorMessage(eta.error)}`}</Text>
              </View>
            </View>
          ) : (
            <EmptyState icon={Building2} title="Nothing matches" text={search ? 'Try another company name.' : show === 'off' ? 'Every company shows the arrival time.' : 'No company has its own setting — all follow the switch above.'} />
          )
        }
      />
    </SafeAreaView>
  );
}

function CompanyRow({ company: c, allOn, first, last, disabled, onChange }: {
  company: EtaCompany;
  allOn: boolean;
  first: boolean;
  last: boolean;
  disabled: boolean;
  onChange: (v: boolean | null) => void;
}) {
  const choices: { v: boolean | null; label: string }[] = [
    { v: null, label: `Same as all · ${allOn ? 'on' : 'off'}` },
    { v: true, label: 'Show' },
    { v: false, label: 'Hide' },
  ];
  return (
    <View style={[s.row, first && s.rowFirst, last && s.rowLast, !first && p.rowBorder, disabled && { opacity: 0.6 }]}>
      <View style={s.rowTop}>
        <Text style={s.name} numberOfLines={1}>{c.name}</Text>
        <View style={[s.state, { backgroundColor: c.effective ? TONE.green.bg : TONE.amber.bg }]}>
          <Text style={[s.stateText, { color: c.effective ? TONE.green.fg : TONE.amber.fg }]}>{c.effective ? 'ETA shown' : 'ETA hidden'}</Text>
        </View>
      </View>
      {!c.tracking_enabled ? <Text style={s.sub}>Customer links are turned off for this company.</Text> : null}
      <View style={s.segment}>
        {choices.map(({ v, label }) => {
          const on = c.show_eta === v;
          return (
            <TouchableOpacity
              key={String(v)}
              style={[s.segBtn, v === null && { flex: 1.9 }, on && s.segOn]}
              onPress={() => { if (!on) { tap(); onChange(v); } }}
              disabled={disabled}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${c.name}: ${label}`}
            >
              <Text style={[s.segText, on && s.segTextOn]} numberOfLines={1}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  pad: { paddingHorizontal: 16 },
  allRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  allTitle: { fontSize: 16, fontWeight: '700', color: INK },
  allText: { fontSize: 13, color: MUTED, lineHeight: 18 },
  note: { backgroundColor: BG, borderRadius: 10, padding: 10 },
  noteText: { fontSize: 12, color: MUTED, lineHeight: 17 },
  offCount: { fontSize: 12, fontWeight: '600', color: MUTED },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, borderRadius: 12, backgroundColor: Colors.white, borderWidth: 1, borderColor: LINE, paddingHorizontal: 12 },
  searchInput: { flex: 1, fontSize: 15, color: INK, paddingVertical: 0 },
  row: { gap: 8, padding: 14, backgroundColor: Colors.white, borderLeftWidth: 1, borderRightWidth: 1, borderColor: LINE },
  rowFirst: { borderTopWidth: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  rowLast: { borderBottomWidth: 1, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 15, fontWeight: '600', color: INK },
  sub: { fontSize: 12, color: MUTED },
  state: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  stateText: { fontSize: 12, fontWeight: '700' },
  segment: { flexDirection: 'row', backgroundColor: '#F1F1F3', borderRadius: 10, padding: 3, gap: 3 },
  segBtn: { flex: 1, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  segOn: { backgroundColor: Colors.white, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontSize: 13, fontWeight: '600', color: MUTED },
  segTextOn: { color: INK },
  errorText: { fontSize: 14, color: '#D92D20' },
});
