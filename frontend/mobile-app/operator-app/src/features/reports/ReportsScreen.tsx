/**
 * Route: /reports — every report the operator app can show and download. View and download
 * only (#9849, #9857): the full table is the Excel file, shared to WhatsApp, Files or email.
 */
import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, ChevronRight, FileSpreadsheet, ListChecks, ReceiptText, TimerReset, Users, type LucideIcon } from 'lucide-react-native';
import { AppTopBar } from '@/components/AppTopBar';
import { Card, INK, MUTED, PAGE, tap } from '../trips/details/components/parts';
import { reportsApi } from './reportsApi';
import { periodRange } from './reportModel';

interface Row { Icon: LucideIcon; title: string; sub: string; tone: string; bg: string; badge?: { text: string; fg: string; bg: string } | null; go: () => void }

export default function ReportsScreen() {
  const router = useRouter();
  const y = periodRange('yesterday');
  const w = periodRange('week');
  const qy = useQuery({ queryKey: ['reports', 'transit', y], queryFn: () => reportsApi.transitDelays({ startDate: y.start, endDate: y.end }), staleTime: 5 * 60_000 });
  const qw = useQuery({ queryKey: ['reports', 'transit', w], queryFn: () => reportsApi.transitDelays({ startDate: w.start, endDate: w.end }), staleTime: 5 * 60_000 });

  const late = qy.data?.summary.late;
  const pct = qw.data?.summary.pct_late;
  const needReason = qw.data?.rows.filter((r) => r.status === 'late' && !r.reason).length ?? 0;

  const delays: Row[] = [
    {
      Icon: TimerReset, title: 'Daily delay report', sub: 'Which truck was late, by how much, for which customer', tone: '#C2372B', bg: '#FDECEA',
      badge: late == null ? null : late ? { text: `${late} late yesterday`, fg: '#C2372B', bg: '#FDECEA' } : { text: 'None late yesterday', fg: '#13804B', bg: '#E7F6EE' },
      go: () => router.push({ pathname: '/report-delays', params: { period: 'yesterday' } }),
    },
    {
      Icon: Users, title: 'Drivers who are often late', sub: 'This month, per driver, the most late first', tone: '#B26A00', bg: '#FFF4E0',
      badge: pct == null ? null : { text: `${Math.round(100 - pct)}% on time · 7 d`, fg: pct <= 10 ? '#13804B' : '#B26A00', bg: pct <= 10 ? '#E7F6EE' : '#FFF4E0' },
      go: () => router.push({ pathname: '/report-delays', params: { period: 'month', view: 'driver' } }),
    },
    {
      Icon: ListChecks, title: 'Late trips with no reason', sub: 'Last 7 days, only late trips', tone: '#1F4FD1', bg: '#EEF1FB',
      badge: needReason ? { text: `${needReason} need a reason`, fg: '#B26A00', bg: '#FFF4E0' } : null,
      go: () => router.push({ pathname: '/report-delays', params: { period: 'week', late: '1' } }),
    },
  ];
  const sheets: Row[] = [
    { Icon: CalendarClock, title: 'Daily trip sheet', sub: "One customer, one day, in their own Excel layout", tone: '#1F4FD1', bg: '#EEF1FB', go: () => router.push({ pathname: '/report-sheets', params: { period: 'day' } }) },
    { Icon: FileSpreadsheet, title: 'Monthly trip sheet', sub: 'The month you send the customer', tone: '#1F4FD1', bg: '#EEF1FB', go: () => router.push({ pathname: '/report-sheets', params: { period: 'last_month' } }) },
    { Icon: ReceiptText, title: 'Statement of account', sub: 'Invoices, payments and balance', tone: '#1F4FD1', bg: '#EEF1FB', go: () => router.push({ pathname: '/report-sheets', params: { period: 'month', kind: 'statement' } }) },
  ];

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Reports" />
      <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={qy.isRefetching} onRefresh={() => { qy.refetch(); qw.refetch(); }} />}>
        <Text style={s.hint}>Open a report to see it, then Download Excel to send it.</Text>
        <Group title="Delays" rows={delays} />
        <Group title="Customer sheets" rows={sheets} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Group({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.group}>{title}</Text>
      {rows.map((r) => (
        <TouchableOpacity key={r.title} activeOpacity={0.85} onPress={() => { tap(); r.go(); }} accessibilityRole="button" accessibilityLabel={r.title}>
          <Card style={s.row}>
            <View style={[s.icon, { backgroundColor: r.bg }]}><r.Icon size={18} color={r.tone} strokeWidth={2.3} /></View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={s.title}>{r.title}</Text>
              <Text style={s.sub} numberOfLines={2}>{r.sub}</Text>
              {r.badge ? <View style={[s.badge, { backgroundColor: r.badge.bg }]}><Text style={[s.badgeText, { color: r.badge.fg }]}>{r.badge.text}</Text></View> : null}
            </View>
            <ChevronRight size={18} color={MUTED} />
          </Card>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: PAGE },
  body: { paddingHorizontal: 16, paddingBottom: 40, gap: 16 },
  hint: { fontSize: 12.5, color: MUTED },
  group: { fontSize: 11, fontWeight: '800', color: MUTED, textTransform: 'uppercase', letterSpacing: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '800', color: INK },
  sub: { fontSize: 12.5, color: MUTED, fontWeight: '600' },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, marginTop: 4 },
  badgeText: { fontSize: 11.5, fontWeight: '800' },
});
