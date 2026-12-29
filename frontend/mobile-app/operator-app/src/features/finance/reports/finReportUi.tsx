/**
 * Shared pieces of the financial report screens (P&L, Balance sheet, Cash flow, Trial balance,
 * ageing, VAT, trip profit): the page shell with back + pull to refresh + loading / error,
 * period and "as of" chips, the dark summary card, and account lines grouped under their parent
 * account (as the web's statements read), each group folding open.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ChevronDown, ChevronRight, Lock } from 'lucide-react-native';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { AppTopBar, type TopBarAction } from '@/components/AppTopBar';
import { C } from '../../costs/formUi';
import { tap } from '../../trips/create/components/ui';
import { addDays, todayIn } from '../../reports/reportModel';
import { MONO, shadow } from '../financeUi';
import type { LineItem } from './finReportsApi';

/* ───────── Numbers ───────── */

/** 12500.4 → "12,500" (whole riyals; pass digits for halalas). Negatives keep their sign. */
export const amt = (n: number | null | undefined, digits = 0) =>
  (n ?? 0).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** 12500 → "SAR 12,500" (headline figures, whole riyals). */
export const sarWhole = (n: number | null | undefined) => `SAR ${Math.round(n ?? 0).toLocaleString('en-US')}`;
/** 12500 → "12.5k" for small chips. */
export const short = (n: number) => (Math.abs(n) >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : Math.abs(n) >= 10_000 ? `${Math.round(n / 1000)}k` : Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));
export const ymdNice = (ymd: string) => new Date(`${ymd.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/* ───────── Periods ───────── */

export type RangeId = 'month' | 'last_month' | 'quarter' | 'year' | 'last_year';
export const RANGES: [RangeId, string][] = [['month', 'This month'], ['last_month', 'Last month'], ['quarter', 'This quarter'], ['year', 'This year'], ['last_year', 'Last year']];

export function rangeOf(id: RangeId): { from: string; to: string; label: string } {
  const today = todayIn();
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const label = RANGES.find(([k]) => k === id)![1];
  if (id === 'month') return { from: `${today.slice(0, 8)}01`, to: today, label };
  if (id === 'last_month') { const end = addDays(`${today.slice(0, 8)}01`, -1); return { from: `${end.slice(0, 8)}01`, to: end, label }; }
  if (id === 'quarter') { const qm = Math.floor((m - 1) / 3) * 3 + 1; return { from: `${y}-${String(qm).padStart(2, '0')}-01`, to: today, label }; }
  if (id === 'year') return { from: `${y}-01-01`, to: today, label };
  return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label };
}

export type AsOfId = 'today' | 'last_month_end' | 'last_year_end';
export const AS_OFS: [AsOfId, string][] = [['today', 'Today'], ['last_month_end', 'End of last month'], ['last_year_end', 'End of last year']];
export function asOfOf(id: AsOfId): string {
  const today = todayIn();
  if (id === 'today') return today;
  if (id === 'last_month_end') return addDays(`${today.slice(0, 8)}01`, -1);
  return `${Number(today.slice(0, 4)) - 1}-12-31`;
}

export function Chips<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
      {options.map(([k, l]) => {
        const on = k === value;
        return (
          <TouchableOpacity key={k} style={[s.chip, on && s.chipOn]} onPress={() => { tap(); onChange(k); }} accessibilityRole="button" accessibilityState={{ selected: on }}>
            <Text style={[s.chipText, on && s.chipTextOn]}>{l}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

/* ───────── Page shell ───────── */

export function ReportShell({ title, subtitle, query, children, top, hub, actions, scrollKey }: {
  title: string;
  subtitle?: string | null;
  query: { isLoading: boolean; isRefetching: boolean; error: unknown; refetch: () => unknown; data?: unknown };
  /** Chips above the report, shown while loading too. */
  top?: React.ReactNode;
  children: React.ReactNode;
  /** The hub, opened from the side menu: ☰ instead of ←. */
  hub?: boolean;
  /** Icon buttons in the top bar. */
  actions?: TopBarAction[];
  /** When this changes (another tab), the page starts from the top again. */
  scrollKey?: string;
}) {
  const scroll = useRef<ScrollView>(null);
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [scrollKey]);
  const router = useRouter();
  const err = query.error as any;
  const locked = err?.response?.status === 403;
  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title={title} subtitle={subtitle} actions={actions} onBack={hub ? undefined : () => (router.canGoBack() ? router.back() : router.replace('/finance-reports'))} />
      <ScrollView
        ref={scroll}
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => query.refetch()} />}
      >
        {top}
        {query.isLoading ? (
          <View style={s.center}><ActivityIndicator color={C.brand} size="large" /></View>
        ) : query.error && !query.data ? (
          <View style={[s.card, s.center, { gap: 10 }]}>
            <Lock size={26} color={C.faint} />
            <Text style={s.errTitle}>{locked ? 'Finance is switched off or not allowed' : 'Couldn’t load the report'}</Text>
            <Text style={s.errText}>{locked ? 'An admin can switch the Finance module on in Settings → Module governance on the web.' : getApiErrorMessage(err)}</Text>
            {!locked ? (
              <TouchableOpacity style={s.retry} onPress={() => query.refetch()}><Text style={s.retryText}>Try again</Text></TouchableOpacity>
            ) : null}
          </View>
        ) : children}
      </ScrollView>
    </SafeAreaView>
  );
}

/* ───────── Cards ───────── */

export function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[s.card, style]}>{children}</View>;
}

/**
 * The headline card every report opens with: what it answers (kicker), one big number in
 * proportional figures, a line saying what it means, small figures, then the chart.
 * Light, so the chart under it reads in its own colours.
 */
export function Summary({ kicker, big, bigTone, note, stats, children }: {
  kicker: string;
  big: string;
  bigTone?: 'good' | 'bad';
  note?: string | null;
  stats?: { label: string; value: string; tone?: 'good' | 'warn' | 'bad' }[];
  children?: React.ReactNode;
}) {
  const color = (t?: 'good' | 'warn' | 'bad') => (t === 'good' ? '#146C3C' : t === 'warn' ? '#A15C07' : t === 'bad' ? '#B42318' : C.ink);
  return (
    <View style={s.hero}>
      <Text style={s.kicker}>{kicker}</Text>
      <Text style={[s.big, { color: color(bigTone) }]} numberOfLines={1} adjustsFontSizeToFit>{big}</Text>
      {note ? <Text style={s.note}>{note}</Text> : null}
      {stats?.length ? (
        <View style={s.stats}>
          {stats.map((x, i) => (
            <View key={x.label} style={[s.stat, i > 0 && s.statLine]}>
              <Text style={s.statLabel} numberOfLines={1}>{x.label}</Text>
              <Text style={[s.statValue, MONO, { color: color(x.tone) }]} numberOfLines={1} adjustsFontSizeToFit>{x.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {children ? <View style={s.chart}>{children}</View> : null}
    </View>
  );
}

/** A section heading with its total on the right. */
export function Heading({ title, total, tone }: { title: string; total?: number; tone?: 'good' | 'bad' }) {
  return (
    <View style={s.heading}>
      <Text style={s.headingText}>{title}</Text>
      {total != null ? <Text style={[s.headingTotal, MONO, tone === 'bad' && { color: C.bad }, tone === 'good' && { color: C.ok }]}>{amt(total)}</Text> : null}
    </View>
  );
}

/** One figure row: name (and code), amount on the right. */
export function Line({ name, code, value, strong, last, onPress, sub, tone }: {
  name: string; code?: string | null; value: number | string; strong?: boolean; last?: boolean; onPress?: () => void; sub?: string | null; tone?: 'good' | 'bad';
}) {
  const body = (
    <View style={[s.line, !last && s.lineBorder]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.lineName, strong && s.strong]} numberOfLines={2}>
          {code ? <Text style={s.code}>{code}  </Text> : null}{name}
        </Text>
        {sub ? <Text style={s.lineSub} numberOfLines={1}>{sub}</Text> : null}
      </View>
      <Text style={[s.lineValue, MONO, strong && s.strong, tone === 'bad' && { color: C.bad }, tone === 'good' && { color: C.ok }]}>{typeof value === 'number' ? amt(value) : value}</Text>
      {onPress ? <ChevronRight size={15} color={C.faint} /> : null}
    </View>
  );
  return onPress ? <TouchableOpacity activeOpacity={0.7} onPress={() => { tap(); onPress(); }}>{body}</TouchableOpacity> : body;
}

/**
 * Accounts grouped under their parent ("Operating expenses" → Fuel, Salaries…), largest group
 * first. A group with one account shows as a plain line; bigger groups fold open.
 */
export function GroupedLines({ items, emptyText = 'Nothing in this period.', color = '#2a78d6' }: { items: LineItem[]; emptyText?: string; color?: string }) {
  const groups = new Map<string, LineItem[]>();
  for (const it of items) {
    if (!it.amount) continue;
    const key = it.parent_name || it.name;
    groups.set(key, [...(groups.get(key) ?? []), it]);
  }
  const list = [...groups.entries()].map(([name, rows]) => ({ name, rows, total: rows.reduce((a, r) => a + r.amount, 0) }))
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  if (!list.length) return <Text style={s.empty}>{emptyText}</Text>;
  const max = Math.max(1, ...list.map((g) => Math.abs(g.total)));
  return (
    <View>
      {list.map((g, i) => <Group key={g.name} name={g.name} rows={g.rows} total={g.total} share={Math.abs(g.total) / max} last={i === list.length - 1} barColor={color} />)}
    </View>
  );
}

function Group({ name, rows, total, share, last, barColor }: { name: string; rows: LineItem[]; total: number; share: number; last: boolean; barColor: string }) {
  const [open, setOpen] = useState(false);
  const many = rows.length > 1 || (rows[0] && rows[0].name !== name);
  return (
    <View style={!last && s.lineBorder}>
      <TouchableOpacity activeOpacity={many ? 0.7 : 1} disabled={!many} onPress={() => { tap(); setOpen((o) => !o); }} style={s.group}
        accessibilityRole={many ? 'button' : undefined} accessibilityState={many ? { expanded: open } : undefined}>
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {many ? (open ? <ChevronDown size={15} color={C.sub} /> : <ChevronRight size={15} color={C.sub} />) : null}
            <Text style={s.groupName} numberOfLines={1}>{name}</Text>
            {many ? <Text style={s.groupCount}>{rows.length}</Text> : null}
          </View>
          <View style={s.meter}><View style={[s.meterFill, { width: `${Math.max(2, share * 100)}%`, backgroundColor: total < 0 ? '#e34948' : barColor }]} /></View>
        </View>
        <Text style={[s.groupTotal, MONO, total < 0 && { color: C.bad }]}>{amt(total)}</Text>
      </TouchableOpacity>
      {open ? (
        <View style={s.groupBody}>
          {rows.map((r, i) => <Line key={r.account_id ?? r.name} name={r.name} code={r.account_code} value={r.amount} last={i === rows.length - 1} />)}
        </View>
      ) : null}
    </View>
  );
}

export const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 120, gap: 12 },
  center: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40 },
  errTitle: { fontSize: 16, fontWeight: '700', color: C.ink, textAlign: 'center' },
  errText: { fontSize: 13.5, color: C.sub, textAlign: 'center', lineHeight: 19, paddingHorizontal: 12 },
  retry: { backgroundColor: C.ink, borderRadius: 12, paddingHorizontal: 18, height: 42, justifyContent: 'center' },
  retryText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  chips: { gap: 6, paddingVertical: 2 },
  chip: { paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: C.line, justifyContent: 'center' },
  chipOn: { backgroundColor: C.ink, borderColor: C.ink },
  chipText: { fontSize: 13, fontWeight: '600', color: C.sub },
  chipTextOn: { color: '#FFFFFF' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 6, ...shadow },
  hero: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 16, gap: 2, ...shadow },
  kicker: { fontSize: 13, fontWeight: '600', color: C.sub },
  big: { fontSize: 40, fontWeight: '800', letterSpacing: -1, marginTop: 2 },
  note: { fontSize: 13.5, color: C.sub, marginTop: 1 },
  stats: { flexDirection: 'row', marginTop: 14, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  stat: { flex: 1, minWidth: 0, paddingHorizontal: 8 },
  statLine: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: C.line },
  chart: { marginTop: 14 },
  statLabel: { fontSize: 12, fontWeight: '600', color: C.sub },
  statValue: { fontSize: 16, fontWeight: '700', marginTop: 2 },
  heading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 6, marginTop: 4 },
  headingText: { fontSize: 13, fontWeight: '700', color: C.sub, letterSpacing: 0.3, textTransform: 'uppercase' },
  headingTotal: { fontSize: 14, fontWeight: '800', color: C.ink },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  lineBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  lineName: { fontSize: 14, color: C.ink },
  lineSub: { fontSize: 12, color: C.sub, marginTop: 2 },
  lineValue: { fontSize: 14, fontWeight: '600', color: C.ink },
  code: { fontSize: 12, color: C.faint, fontWeight: '600' },
  strong: { fontWeight: '800', fontSize: 15 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  groupName: { fontSize: 14.5, fontWeight: '700', color: C.ink, flexShrink: 1 },
  groupCount: { fontSize: 11.5, fontWeight: '700', color: C.sub, backgroundColor: '#F1F1F3', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  groupTotal: { fontSize: 14.5, fontWeight: '700', color: C.ink },
  groupBody: { marginLeft: 21, marginBottom: 6, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: '#EDEDF0' },
  meter: { height: 6, borderRadius: 3, backgroundColor: '#F1F0EC', overflow: 'hidden' },
  meterFill: { height: 6, borderRadius: 3 },
  empty: { fontSize: 13.5, color: C.sub, paddingVertical: 14, textAlign: 'center' },
});
