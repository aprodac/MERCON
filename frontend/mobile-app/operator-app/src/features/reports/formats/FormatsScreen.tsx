/**
 * Route: /report-formats[?customer=<id>] — every customer Excel format, in one place.
 *
 * How it works (three steps, shown until there are a few formats): upload their Excel → check
 * the columns → send it filled. Then search, kind chips (Trip sheets · Statements · Rate cards,
 * with counts) and the formats grouped by customer, shared ones first. Each card: what it holds,
 * the line-type filter, how many columns are filled (a small bar), warnings (internal pay in a
 * customer file, empty columns), when it changed. Tap → the format (run it, edit it). + on a
 * customer's group adds one for them; + on top starts from scratch.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, SectionList, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, ChevronRight, FileSpreadsheet, Plus, Table2, Upload, Users } from 'lucide-react-native';
import { lineTypeLabel, type ReportSource } from '@mercon/shared-types';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { EmptyState, ErrorState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { AppTopBar } from '@/components/AppTopBar';
import { ListSearch } from '@/components/ListSearch';
import { operatorService } from '../../../lib/operator';
import { C, TONES } from '../../costs/formUi';
import { CompanyAvatar, niceName, tap } from '../../trips/create/components/ui';
import { KINDS, kindOf, layoutHealth } from './fieldCatalog';
import { formatsApi, type SavedFormat } from './formatsApi';
import { brandText } from '@mercon/mobile-shared/lib/brand';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

type KindFilter = 'all' | ReportSource;

export default function FormatsScreen() {
  const router = useRouter();
  const p = useLocalSearchParams<{ customer?: string }>();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');

  const q = useQuery({ queryKey: ['report-formats'], queryFn: () => formatsApi.list() });
  const customers = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup() });
  const logo = (id: string | null) => (customers.data ?? []).find((c) => c.id === id)?.logo_url ?? null;

  const list = useMemo(() => (q.data ?? []).filter((t) => !p.customer || t.customerId === p.customer || !t.customerId), [q.data, p.customer]);
  const needle = query.trim().toLowerCase();
  const searched = useMemo(() => list.filter((t) => !needle || `${t.name} ${t.customer?.name ?? 'shared every company'} ${t.original_filename}`.toLowerCase().includes(needle)), [list, needle]);
  const counts = useMemo(() => Object.fromEntries(KINDS.map((k) => [k.value, searched.filter((t) => t.source === k.value).length])) as Record<ReportSource, number>, [searched]);
  const shown = useMemo(() => searched.filter((t) => kind === 'all' || t.source === kind), [searched, kind]);

  const sections = useMemo(() => {
    const m = new Map<string, { key: string; customerId: string | null; title: string; data: SavedFormat[] }>();
    for (const t of shown) {
      const key = t.customerId ?? 'shared';
      const sec = m.get(key) ?? { key, customerId: t.customerId, title: t.customer ? niceName(t.customer.name) : 'Shared · every company', data: [] };
      sec.data.push(t);
      m.set(key, sec);
    }
    return [...m.values()].sort((a, b) => Number(!!a.customerId) - Number(!!b.customerId) || a.title.localeCompare(b.title));
  }, [shown]);

  const add = (customerId?: string | null) => { tap(); router.push({ pathname: '/report-format-edit', params: customerId ? { customer: customerId } : p.customer ? { customer: p.customer } : {} }); };
  const forName = p.customer ? niceName((customers.data ?? []).find((c) => c.id === p.customer)?.name) : '';

  const intro = (
    <View style={s.intro}>
      <Text style={s.introTitle}>Send every customer their own Excel</Text>
      <Text style={s.introSub}>Teach the app a customer’s sheet once. Every download after that comes out in their layout — their logo, headings and formulas — filled with your trips.</Text>
      <View style={s.how}>
        <How n={1} icon={Upload} text="Upload their Excel" />
        <ArrowRight size={14} color="rgba(255,255,255,0.5)" />
        <How n={2} icon={Table2} text="Check the columns" />
        <ArrowRight size={14} color="rgba(255,255,255,0.5)" />
        <How n={3} icon={FileSpreadsheet} text="Send it filled" />
      </View>
      <TouchableOpacity style={s.introBtn} activeOpacity={0.85} onPress={() => add()} accessibilityRole="button">
        <Plus size={16} color={Colors.charcoal} />
        <Text style={s.introBtnText}>{forName ? `Teach a format for ${forName}` : 'Teach a new format'}</Text>
      </TouchableOpacity>
    </View>
  );

  const header = (
    <View style={{ gap: 10, paddingBottom: 4 }}>
      {list.length < 4 ? intro : null}
      {list.length ? <ListSearch value={query} onChangeText={setQuery} placeholder="Search format, customer or file" /> : null}
      {list.length ? (
        <View style={s.chips}>
          {([['all', 'All', searched.length], ...KINDS.map((k) => [k.value, k.short, counts[k.value]])] as [KindFilter, string, number][]).map(([k, label, n]) => (
            <TouchableOpacity key={k} onPress={() => { tap(); setKind(k); }} style={[s.chip, kind === k && s.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: kind === k }}>
              <Text style={[s.chipText, kind === k && { color: '#fff' }]}>{label}</Text>
              <Text style={[s.chipCount, kind === k && { color: 'rgba(255,255,255,0.7)' }]}>{n}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <AppTopBar title={forName ? `${forName} · Excel` : 'Excel formats'} onBack={() => router.back()} actions={[{ icon: Plus, label: 'Teach a new format', onPress: () => add() }]} />
      {q.isLoading ? (
        <View style={{ padding: 12, gap: 10 }}><SkeletonBlock height={170} radius={18} /><SkeletonBlock height={88} radius={16} /><SkeletonBlock height={88} radius={16} /></View>
      ) : q.isError ? (
        <ErrorState message="Could not load the formats" onRetry={() => q.refetch()} className="flex-1" />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(t) => t.id}
          contentContainerStyle={s.list}
          stickySectionHeadersEnabled={false}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={withRefreshHaptic(() => q.refetch())} tintColor={Colors.primary} />}
          ListHeaderComponent={header}
          renderSectionHeader={({ section }) => (
            <View style={s.secHead}>
              {section.customerId ? <CompanyAvatar name={section.title} url={logo(section.customerId)} size={26} /> : <View style={s.allIcon}><Users size={14} color={Colors.gray600} /></View>}
              <Text style={s.secTitle} numberOfLines={1}>{section.title}</Text>
              <Text style={s.secCount}>{section.data.length}</Text>
              {section.customerId ? (
                <TouchableOpacity style={s.secAdd} onPress={() => add(section.customerId)} hitSlop={8} accessibilityLabel={`Teach a format for ${section.title}`}>
                  <Plus size={14} color={Colors.primary} />
                </TouchableOpacity>
              ) : null}
            </View>
          )}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          renderItem={({ item }) => <FormatCard t={item} onPress={() => { tap(); router.push({ pathname: '/report-format', params: { id: item.id } }); }} />}
          ListEmptyComponent={list.length ? <EmptyState title="No format matches" subtitle="Try another word or kind." /> : null}
          ListFooterComponent={list.length ? <Text style={s.foot}>{brandText('Customers without their own format get the Mercon sheet (orange header).')}</Text> : null}
        />
      )}
    </SafeAreaView>
  );
}

function How({ n, icon: Icon, text }: { n: number; icon: typeof Upload; text: string }) {
  return (
    <View style={s.howItem}>
      <View style={s.howIcon}><Icon size={16} color="#fff" /><View style={s.howN}><Text style={s.howNText}>{n}</Text></View></View>
      <Text style={s.howText} numberOfLines={2}>{text}</Text>
    </View>
  );
}

function changedText(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? 'Changed today' : days === 1 ? 'Changed yesterday' : days < 30 ? `Changed ${days} days ago` : `Changed ${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}

function FormatCard({ t, onPress }: { t: SavedFormat; onPress: () => void }) {
  const k = kindOf(t.source);
  const tone = TONES[k.tone];
  const h = layoutHealth(t.layout);
  const pct = h.total ? h.filled / h.total : 0;
  const when = changedText(t.updatedAt);
  return (
    <TouchableOpacity style={s.card} activeOpacity={0.8} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${t.name}, ${k.title}`}>
      <View style={[s.kindIcon, { backgroundColor: tone.bg }]}><k.icon size={18} color={tone.fg} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <Text style={s.cardTitle} numberOfLines={1}>{t.name}</Text>
        <View style={s.cardTags}>
          <Text style={[s.cardTag, { color: tone.fg }]}>{k.title}</Text>
          {t.source !== 'statement' ? <Text style={s.cardMeta}>{t.rate_category ? `· ${lineTypeLabel(t.rate_category)} only` : '· All'}</Text> : null}
          <Text style={s.cardMeta}>{`· ${when}`}</Text>
        </View>
        <View style={s.health}>
          <View style={s.track}><View style={{ flex: pct, backgroundColor: h.internal ? C.bad : '#3B6D11', borderRadius: 2 }} /><View style={{ flex: 1 - pct }} /></View>
          <Text style={s.healthText}>{`${h.filled}/${h.total} columns`}</Text>
          {h.internal ? <View style={s.warn}><AlertTriangle size={11} color="#A32D2D" /><Text style={s.warnText}>Internal pay</Text></View> : null}
        </View>
      </View>
      <ChevronRight size={17} color={C.faint} />
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.page },
  list: { padding: 12, paddingBottom: 120 },
  intro: { borderRadius: 18, backgroundColor: Colors.charcoal, padding: 16, gap: 10 },
  introTitle: { fontSize: 18, fontWeight: '800', color: '#fff' },
  introSub: { fontSize: 13, color: 'rgba(255,255,255,0.72)', lineHeight: 18 },
  how: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  howItem: { alignItems: 'center', gap: 6, width: 88 },
  howIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  howN: { position: 'absolute', top: -5, right: -5, width: 17, height: 17, borderRadius: 9, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  howNText: { fontSize: 10, fontWeight: '800', color: '#fff' },
  howText: { fontSize: 11.5, fontWeight: '700', color: '#fff', textAlign: 'center' },
  introBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderRadius: 12, backgroundColor: '#fff' },
  introBtnText: { fontSize: 14.5, fontWeight: '800', color: Colors.charcoal },
  chips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: '#fff' },
  chipOn: { backgroundColor: Colors.charcoal },
  chipText: { fontSize: 13, fontWeight: '700', color: Colors.charcoal },
  chipCount: { fontSize: 12.5, fontWeight: '700', color: Colors.gray500 },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 16, paddingBottom: 8 },
  allIcon: { width: 26, height: 26, borderRadius: 13, backgroundColor: Colors.gray200, alignItems: 'center', justifyContent: 'center' },
  secTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: Colors.charcoal },
  secCount: { fontSize: 12.5, fontWeight: '700', color: Colors.gray500 },
  secAdd: { width: 28, height: 28, borderRadius: 9, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 16, padding: 12 },
  kindIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 15.5, fontWeight: '800', color: Colors.charcoal },
  cardTags: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  cardTag: { fontSize: 12, fontWeight: '800' },
  cardMeta: { fontSize: 12, color: Colors.gray500 },
  health: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { flex: 1, maxWidth: 120, flexDirection: 'row', height: 4, borderRadius: 2, backgroundColor: Colors.gray100, overflow: 'hidden' },
  healthText: { fontSize: 11.5, fontWeight: '700', color: Colors.gray500, fontVariant: ['tabular-nums'] },
  warn: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, backgroundColor: '#FCEBEB', paddingHorizontal: 6, paddingVertical: 2 },
  warnText: { fontSize: 10.5, fontWeight: '800', color: '#A32D2D' },
  foot: { fontSize: 12, color: Colors.gray500, textAlign: 'center', marginTop: 18 },
});
