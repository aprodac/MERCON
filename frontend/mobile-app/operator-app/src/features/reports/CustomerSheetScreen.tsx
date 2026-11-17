/**
 * Route: /report-sheets?period=day|month|last_month&kind=trips|statement — a customer's trip
 * sheet for one day or a month, or their statement, in their own Excel layout (or Mercon's
 * standard one), downloaded and shared. The daily sheet is the monthly sheet's layout run for
 * one day (#9843). Download only.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, FileSpreadsheet } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService } from '../../lib/operator';
import { Card, INK, MUTED, PAGE, tap } from '../trips/details/components/parts';
import { niceName } from '../trips/create/components/ui';
import { reportsApi, type SheetFormat } from './reportsApi';
import { shareReportPost } from './reportFiles';
import { addDays, periodRange, rangeText, todayIn } from './reportModel';

type Period = 'day' | 'month' | 'last_month';
type Kind = 'trips' | 'statement';
const PERIODS: [Period, string][] = [['day', 'One day'], ['month', 'This month'], ['last_month', 'Last month']];

export default function CustomerSheetScreen() {
  const p = useLocalSearchParams<{ period?: string; kind?: string }>();
  const [period, setPeriod] = useState<Period>((PERIODS.find(([k]) => k === p.period)?.[0] ?? 'last_month') as Period);
  const [kind, setKind] = useState<Kind>(p.kind === 'statement' ? 'statement' : 'trips');
  const [day, setDay] = useState(() => addDays(todayIn(), -1));
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const range = useMemo(() => (period === 'day' ? { start: day, end: day } : periodRange(period)), [period, day]);
  const run = { startDate: range.start, endDate: range.end };

  const customers = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup() });
  const formats = useQuery({ queryKey: ['reports', 'formats', customer?.id], queryFn: () => reportsApi.sheetFormats(customer!.id), enabled: !!customer });
  const summary = useQuery({ queryKey: ['reports', 'sheet-summary', customer?.id, run], queryFn: () => reportsApi.sheetSummary(customer!.id, run), enabled: !!customer });

  const mine = (formats.data ?? []).filter((f: SheetFormat) => f.source === kind);
  const count = summary.data?.[kind]?.rows;

  const download = async (key: string, path: string, body: object, name: string) => {
    if (busy) return;
    tap();
    setBusy(key);
    try {
      await shareReportPost(path, body, name);
    } catch (e: any) {
      setToast({ text: e?.response?.status ? 'Couldn’t make the file. Check the layout on the web.' : e?.message || 'Couldn’t make the file', error: true });
    } finally {
      setBusy(null);
    }
  };
  const fileName = (what: string) => `${niceName(customer?.name ?? 'customer')}-${what}-${range.start}${range.start === range.end ? '' : `-${range.end}`}`;

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Customer sheets" />
      <ScrollView contentContainerStyle={s.body}>
        <Text style={s.label}>Customer</Text>
        {customers.isLoading ? <SkeletonBlock height={36} radius={999} /> : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
            {(customers.data ?? []).map((c: any) => (
              <Pill key={c.id} label={niceName(c.name)} on={customer?.id === c.id} onPress={() => setCustomer({ id: c.id, name: c.name })} />
            ))}
          </ScrollView>
        )}

        <Text style={s.label}>Sheet</Text>
        <View style={s.chips}>
          <Pill label="Trip sheet" on={kind === 'trips'} onPress={() => setKind('trips')} soft />
          <Pill label="Statement" on={kind === 'statement'} onPress={() => setKind('statement')} soft />
        </View>

        <Text style={s.label}>Period</Text>
        <View style={s.chips}>{PERIODS.map(([k, l]) => <Pill key={k} label={l} on={period === k} onPress={() => setPeriod(k)} soft />)}</View>
        {period === 'day' ? (
          <View style={s.stepper}>
            <TouchableOpacity onPress={() => { tap(); setDay(addDays(day, -1)); }} style={s.step} accessibilityLabel="Day before"><ChevronLeft size={18} color={INK} /></TouchableOpacity>
            <Text style={s.stepText}>{rangeText(day, day)}</Text>
            <TouchableOpacity onPress={() => { tap(); if (day < todayIn()) setDay(addDays(day, 1)); }} style={[s.step, day >= todayIn() && { opacity: 0.3 }]} accessibilityLabel="Next day"><ChevronRight size={18} color={INK} /></TouchableOpacity>
          </View>
        ) : <Text style={s.range}>{rangeText(range.start, range.end)}</Text>}

        {!customer ? (
          <EmptyState title="Pick a customer" subtitle="Their Excel layouts show here, ready to download for the day or month." />
        ) : formats.isLoading ? (
          <SkeletonBlock height={64} radius={14} />
        ) : (
          <View style={{ gap: 8 }}>
            <Text style={s.count}>{count == null ? 'Counting…' : `${count} ${kind === 'trips' ? `trip${count === 1 ? '' : 's'}` : `entr${count === 1 ? 'y' : 'ies'}`} in this period`}</Text>
            {mine.map((f) => (
              <Card key={f.id} style={s.card}>
                <FileSpreadsheet size={20} color="#13804B" />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.cardTitle} numberOfLines={1}>{f.name}</Text>
                  <Text style={s.cardSub}>Their layout</Text>
                </View>
                <DownloadBtn busy={busy === f.id} onPress={() => download(f.id, `/report-templates/${f.id}/generate`, run, fileName(kind))} />
              </Card>
            ))}
            <Card style={s.card}>
              <FileSpreadsheet size={20} color={MUTED} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.cardTitle}>Mercon standard</Text>
                <Text style={s.cardSub}>{mine.length ? 'Our own layout' : 'No layout uploaded for this customer'}</Text>
              </View>
              <DownloadBtn busy={busy === 'standard'} onPress={() => download('standard', `/report-templates/standard/${kind}`, { customerId: customer.id, ...run }, fileName(kind))} />
            </Card>
            <Text style={s.note}>Customer layouts are uploaded on the web, on the customer page under Excel exports.</Text>
          </View>
        )}
      </ScrollView>
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function DownloadBtn({ busy, onPress }: { busy: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={s.dl} onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel="Download Excel">
      {busy ? <ActivityIndicator color={Colors.white} size="small" /> : <Download size={15} color={Colors.white} strokeWidth={2.5} />}
      <Text style={s.dlText}>Excel</Text>
    </TouchableOpacity>
  );
}

function Pill({ label, on, onPress, soft }: { label: string; on: boolean; onPress: () => void; soft?: boolean }) {
  return (
    <TouchableOpacity onPress={() => { tap(); onPress(); }} style={[s.chip, on && (soft ? s.chipSoftOn : s.chipOn)]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.chipText, on && (soft ? s.chipSoftTextOn : s.chipTextOn)]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: PAGE },
  body: { paddingHorizontal: 16, paddingBottom: 40, gap: 10 },
  label: { fontSize: 11, fontWeight: '800', color: MUTED, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 4 },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999, backgroundColor: Colors.white, borderWidth: 1, borderColor: '#E4E4E8', maxWidth: 220 },
  chipOn: { backgroundColor: INK, borderColor: INK },
  chipSoftOn: { backgroundColor: '#EEF1FB', borderColor: '#C9D4F5' },
  chipText: { fontSize: 13, fontWeight: '700', color: INK },
  chipTextOn: { color: Colors.white },
  chipSoftTextOn: { color: '#1F4FD1', fontWeight: '800' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start', backgroundColor: Colors.white, borderRadius: 12, borderWidth: 1, borderColor: '#E4E4E8', padding: 4 },
  step: { padding: 6 },
  stepText: { fontSize: 14, fontWeight: '800', color: INK, minWidth: 110, textAlign: 'center' },
  range: { fontSize: 12.5, fontWeight: '700', color: MUTED },
  count: { fontSize: 12.5, fontWeight: '700', color: MUTED, marginTop: 6 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: INK },
  cardSub: { fontSize: 12, fontWeight: '600', color: MUTED },
  dl: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FA634E', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  dlText: { color: Colors.white, fontWeight: '800', fontSize: 13 },
  note: { fontSize: 12, color: MUTED },
});
