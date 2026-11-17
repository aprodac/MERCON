/**
 * Route: /report-sheets?period=day|month|last_month&kind=trips|statement — a customer's trip
 * sheet for one day or a month, or their statement, in their own Excel layout (or Mercon's
 * standard one), downloaded and shared. The daily sheet is the monthly sheet's layout run for
 * one day (#9843). Laid out as a report: letterhead, filter cells (dropdowns), and the files
 * it will make. Download only.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react-native';
import { SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { operatorService } from '../../lib/operator';
import { tap } from '../trips/details/components/parts';
import { niceName } from '../trips/create/components/ui';
import { reportsApi, type SheetFormat } from './reportsApi';
import { shareReportPost } from './reportFiles';
import { addDays, periodRange, rangeText, todayIn } from './reportModel';
import { Dropdown, FilterGrid, MONO, R, ReportHeader, XlsxMark } from './reportUi';

type Period = 'day' | 'month' | 'last_month';
type Kind = 'trips' | 'statement';
const PERIODS = [{ value: 'day', label: 'One day' }, { value: 'month', label: 'This month' }, { value: 'last_month', label: 'Last month' }];
const KINDS = [{ value: 'trips', label: 'Trip sheet' }, { value: 'statement', label: 'Statement of account' }];

export default function CustomerSheetScreen() {
  const router = useRouter();
  const p = useLocalSearchParams<{ period?: string; kind?: string }>();
  const [period, setPeriod] = useState<Period>((PERIODS.find((o) => o.value === p.period)?.value ?? 'last_month') as Period);
  const [kind, setKind] = useState<Kind>(p.kind === 'statement' ? 'statement' : 'trips');
  const [day, setDay] = useState(() => addDays(todayIn(), -1));
  const [customerId, setCustomerId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const range = useMemo(() => (period === 'day' ? { start: day, end: day } : periodRange(period)), [period, day]);
  const run = { startDate: range.start, endDate: range.end };

  const customers = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup() });
  const customer = (customers.data ?? []).find((c: any) => c.id === customerId) as { id: string; name: string } | undefined;
  const formats = useQuery({ queryKey: ['reports', 'formats', customerId], queryFn: () => reportsApi.sheetFormats(customerId), enabled: !!customerId });
  const summary = useQuery({ queryKey: ['reports', 'sheet-summary', customerId, run], queryFn: () => reportsApi.sheetSummary(customerId, run), enabled: !!customerId });

  const mine = (formats.data ?? []).filter((f: SheetFormat) => f.source === kind);
  const info = summary.data?.[kind];
  const stamp = range.start === range.end ? range.start : `${range.start}_${range.end}`;
  const file = (what: string) => `${niceName(customer?.name ?? 'customer')}-${what}-${stamp}`;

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

  const money = (v?: number) => (v == null ? '' : `SAR ${v.toLocaleString('en-US', { maximumFractionDigits: 0 })}`);
  const contents = !customerId ? null : summary.isLoading ? 'Counting…'
    : kind === 'trips' ? `${info?.rows ?? 0} trip${info?.rows === 1 ? '' : 's'}${info?.amount ? ` · ${money(info.amount)}` : ''}`
    : `${info?.rows ?? 0} entr${info?.rows === 1 ? 'y' : 'ies'} · closing ${money(info?.closingBalance ?? 0)}`;

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Customer sheets" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={s.body}>
        <ReportHeader kicker="Customer sheet" title={kind === 'trips' ? (period === 'day' ? 'Daily trip sheet' : 'Monthly trip sheet') : 'Statement of account'} period={rangeText(range.start, range.end)} note={customer ? niceName(customer.name) : 'Pick a customer below.'} />

        <FilterGrid>
          <Dropdown wide face="customer" label="Customer" value={customerId} onChange={setCustomerId} placeholder={customers.isLoading ? 'Loading…' : 'Pick a customer'}
            options={(customers.data ?? []).map((c: any) => ({ value: c.id, label: niceName(c.name), image: c.logo_url ?? null }))} />
          <Dropdown label="Sheet" value={kind} onChange={(v) => setKind(v as Kind)} options={KINDS} />
          <Dropdown label="Period" value={period} onChange={(v) => setPeriod(v as Period)} options={PERIODS} />
        </FilterGrid>

        {period === 'day' ? (
          <View style={s.stepper}>
            <TouchableOpacity onPress={() => { tap(); setDay(addDays(day, -1)); }} style={s.step} accessibilityLabel="Day before"><ChevronLeft size={18} color={R.ink} /></TouchableOpacity>
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={s.stepLabel}>DAY</Text>
              <Text style={s.stepText}>{new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</Text>
            </View>
            <TouchableOpacity onPress={() => { tap(); if (day < todayIn()) setDay(addDays(day, 1)); }} style={[s.step, day >= todayIn() && { opacity: 0.3 }]} accessibilityLabel="Next day"><ChevronRight size={18} color={R.ink} /></TouchableOpacity>
          </View>
        ) : null}

        {!customerId ? (
          <View style={s.blank}>
            <View style={s.blankGrid}>{Array.from({ length: 12 }).map((_, i) => <View key={i} style={s.blankCell} />)}</View>
            <Text style={s.blankTitle}>Pick a customer to see their sheets</Text>
            <Text style={s.blankText}>Their uploaded Excel layouts show here, ready to download for the day or the month.</Text>
          </View>
        ) : formats.isLoading ? (
          <SkeletonBlock height={140} radius={4} />
        ) : (
          <View style={{ gap: 8 }}>
            <View style={s.shelfHead}><Text style={s.shelfTitle}>Files</Text><View style={s.rule} /><Text style={s.contents}>{contents}</Text></View>
            <View style={s.shelf}>
              {mine.map((f) => (
                <FileRow key={f.id} name={`${file(kind)}.xlsx`} layout={f.name} tag="Their layout" tagColor={R.xl} busy={busy === f.id}
                  onPress={() => download(f.id, `/report-templates/${f.id}/generate`, run, file(kind))} />
              ))}
              <FileRow last name={`${file(kind)}_mercon.xlsx`} layout="Mercon standard layout" tag={mine.length ? 'Ours' : 'No layout uploaded'} tagColor={R.sub} busy={busy === 'standard'}
                onPress={() => download('standard', `/report-templates/standard/${kind}`, { customerId, ...run }, `${file(kind)}_mercon`)} />
            </View>
            <Text style={s.note}>Their layouts are uploaded on the web, under Customer › Excel exports. The phone only downloads.</Text>
          </View>
        )}
      </ScrollView>
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function FileRow({ name, layout, tag, tagColor, busy, onPress, last }: { name: string; layout: string; tag: string; tagColor: string; busy: boolean; onPress: () => void; last?: boolean }) {
  return (
    <View style={[s.file, last && { borderBottomWidth: 0 }]}>
      <XlsxMark size={32} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={s.fileName} numberOfLines={1}>{name}</Text>
        <Text style={s.fileLayout} numberOfLines={1}>{layout}</Text>
        <Text style={[s.fileTag, { color: tagColor }]}>{tag}</Text>
      </View>
      <TouchableOpacity style={s.dl} onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={`Download ${name}`}>
        {busy ? <ActivityIndicator color="#fff" size="small" /> : <Download size={15} color="#fff" strokeWidth={2.6} />}
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 40, gap: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: R.paper, borderRadius: 4, borderWidth: 1, borderColor: R.gridStrong, padding: 6 },
  step: { padding: 10, borderRadius: 4, backgroundColor: R.head },
  stepLabel: { fontSize: 9.5, fontWeight: '800', color: R.faint, letterSpacing: 1 },
  stepText: { fontSize: 15, fontWeight: '900', color: R.ink, ...MONO },
  blank: { backgroundColor: R.paper, borderRadius: 4, borderWidth: 1, borderColor: R.gridStrong, borderStyle: 'dashed', padding: 20, alignItems: 'center', gap: 6 },
  blankGrid: { flexDirection: 'row', flexWrap: 'wrap', width: 120, borderTopWidth: 1, borderLeftWidth: 1, borderColor: R.gridStrong, marginBottom: 8 },
  blankCell: { width: 30, height: 14, borderRightWidth: 1, borderBottomWidth: 1, borderColor: R.gridStrong },
  blankTitle: { fontSize: 15, fontWeight: '900', color: R.ink },
  blankText: { fontSize: 12.5, color: R.sub, textAlign: 'center' },
  shelfHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  shelfTitle: { fontSize: 11, fontWeight: '900', color: R.ink, letterSpacing: 1.1, textTransform: 'uppercase' },
  rule: { flex: 1, height: 1, backgroundColor: R.gridStrong },
  contents: { fontSize: 12, fontWeight: '800', color: R.sub, ...MONO },
  shelf: { backgroundColor: R.paper, borderRadius: 4, borderWidth: 1, borderColor: R.gridStrong },
  file: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderBottomWidth: 1, borderBottomColor: R.grid },
  fileName: { fontSize: 13, fontWeight: '800', color: R.ink, ...MONO },
  fileLayout: { fontSize: 12.5, fontWeight: '600', color: R.sub },
  fileTag: { fontSize: 11, fontWeight: '800' },
  dl: { width: 42, height: 42, borderRadius: 8, backgroundColor: R.xl, alignItems: 'center', justifyContent: 'center' },
  note: { fontSize: 12, color: R.sub },
});
