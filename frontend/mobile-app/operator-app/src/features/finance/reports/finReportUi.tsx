/**
 * Shared pieces of the financial report screens (P&L, Balance sheet, Cash flow, Trial balance,
 * ageing, VAT, trip profit): the page shell with back + pull to refresh + loading / error,
 * period and "as of" chips, the dark summary card, and account lines grouped under their parent
 * account (as the web's statements read), each group folding open.
 */
import React, { useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ChevronDown, ChevronRight, Lock } from 'lucide-react-native';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { AppTopBar } from '@/components/AppTopBar';
import { C } from '../../costs/formUi';
import { tap } from '../../trips/create/components/ui';
import { addDays, todayIn } from '../../reports/reportModel';
import { MONO, shadow } from '../financeUi';
import type { LineItem } from './finReportsApi';

/* ───────── Numbers ───────── */

/** 12500.5 → "12,500.50"; negatives keep their sign. */
export const amt = (n: number | null | undefined, digits = 2) =>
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

export function ReportShell({ title, subtitle, query, children, top }: {
  title: string;
  subtitle?: string | null;
  query: { isLoading: boolean; isRefetching: boolean; error: unknown; refetch: () => unknown; data?: unknown };
  /** Chips above the report, shown while loading too. */
  top?: React.ReactNode;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const err = query.error as any;
  const locked = err?.response?.status === 403;
  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title={title} subtitle={subtitle} onBack={() => (router.canGoBack() ? router.back() : router.replace('/finance-reports'))} />
      <ScrollView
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

/** The dark summary card: kicker, a big figure, a line under it, then small figures. */
export function Summary({ kicker, big, bigTone, note, stats, children }: {
  kicker: string;
  big: string;
  bigTone?: 'good' | 'bad';
  note?: string | null;
  stats?: { label: string; value: string; tone?: 'good' | 'warn' | 'bad' }[];
  children?: React.ReactNode;
}) {
  const color = (t?: 'good' | 'warn' | 'bad') => (t === 'good' ? '#A7D98B' : t === 'warn' ? '#F5C57A' : t === 'bad' ? '#F4A3A3' : '#fff');
  return (
    <View style={s.hero}>
      <Text style={s.kicker}>{kicker}</Text>
      <Text style={[s.big, MONO, { color: color(bigTone) }]} numberOfLines={1} adjustsFontSizeToFit>{big}</Text>
      {note ? <Text style={s.note}>{note}</Text> : null}
      {children}
      {stats?.length ? (
        <View style={s.stats}>
          {stats.map((x) => (
            <View key={x.label} style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.statLabel} numberOfLines={1}>{x.label}</Text>
              <Text style={[s.statValue, MONO, { color: color(x.tone) }]} numberOfLines={1} adjustsFontSizeToFit>{x.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** A two-part bar on the dark card, e.g. revenue vs costs. */
export function SplitBar({ parts }: { parts: { value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0) || 1;
  return (
    <View style={s.bar}>
      {parts.filter((p) => p.value > 0).map((p, i) => <View key={i} style={{ flex: p.value / total, backgroundColor: p.color }} />)}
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
export function GroupedLines({ items, emptyText = 'Nothing in this period.' }: { items: LineItem[]; emptyText?: string }) {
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
      {list.map((g, i) => <Group key={g.name} name={g.name} rows={g.rows} total={g.total} share={Math.abs(g.total) / max} last={i === list.length - 1} />)}
    </View>
  );
}

function Group({ name, rows, total, share, last }: { name: string; rows: LineItem[]; total: number; share: number; last: boolean }) {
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
          <View style={s.meter}><View style={[s.meterFill, { width: `${Math.max(3, share * 100)}%`, backgroundColor: total < 0 ? C.bad : C.ink }]} /></View>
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
  chip: { paddingHorizontal: 13, height: 34, borderRadius: 17, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: C.line, justifyContent: 'center' },
  chipOn: { backgroundColor: C.ink, borderColor: C.ink },
  chipText: { fontSize: 13, fontWeight: '600', color: C.sub },
  chipTextOn: { color: '#FFFFFF' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 6, ...shadow },
  hero: { backgroundColor: C.ink, borderRadius: 22, padding: 16, gap: 4 },
  kicker: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.65)' },
  big: { fontSize: 32, fontWeight: '900', letterSpacing: -0.5, marginTop: 2 },
  note: { fontSize: 13, color: 'rgba(255,255,255,0.7)', marginTop: 2 },
  stats: { flexDirection: 'row', gap: 10, marginTop: 12 },
  statLabel: { fontSize: 11.5, fontWeight: '600', color: 'rgba(255,255,255,0.55)' },
  statValue: { fontSize: 15, fontWeight: '800', marginTop: 2 },
  bar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.12)', gap: 2, marginTop: 12 },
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
  meter: { height: 4, borderRadius: 2, backgroundColor: '#F1F1F3', overflow: 'hidden' },
  meterFill: { height: 4, borderRadius: 2 },
  empty: { fontSize: 13.5, color: C.sub, paddingVertical: 14, textAlign: 'center' },
});
