/**
 * Route: /report-sheets?period=…&kind=trips|statement&customer=<id> — the trip sheet (one day or
 * a month) or a customer's statement, as Excel, shared from the phone.
 *
 * One layout serves every company: the shared format (uploaded once on the web) fills for the
 * picked customer, or for every customer at once ("All customers" — the default). A customer
 * with their own layout gets that one first. Mercon's standard sheet is always there as a
 * fallback, so a download never depends on a layout being uploaded. Download only.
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
import { reportError, shareReportPost } from './reportFiles';
import { addDays, periodRange, rangeText, todayIn } from './reportModel';
import { Dropdown, FilterGrid, MONO, R, ReportHeader, XlsxMark } from './reportUi';

type Period = 'today' | 'yesterday' | 'day' | 'month' | 'last_month';
type Kind = 'trips' | 'statement';
const PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'day', label: 'Pick a day' },
  { value: 'month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
];
const KINDS = [{ value: 'trips', label: 'Trip sheet' }, { value: 'statement', label: 'Statement of account' }];
const ALL = '';

/** A file the screen can make: a saved layout (shared or the customer's own) or Mercon's standard sheet. */
interface FileChoice { key: string; layout: string; tag: string; path: string; body: object; suffix: string }

export default function CustomerSheetScreen() {
  const router = useRouter();
  const p = useLocalSearchParams<{ period?: string; kind?: string; customer?: string }>();
  // Old links used period=day for "yesterday's sheet".
  const initial = (p.period === 'day' ? 'yesterday' : PERIODS.find((o) => o.value === p.period)?.value ?? 'yesterday') as Period;
  const [period, setPeriod] = useState<Period>(initial);
  const [kind, setKind] = useState<Kind>(p.kind === 'statement' ? 'statement' : 'trips');
  const [day, setDay] = useState(() => addDays(todayIn(), -1));
  const [customerId, setCustomerId] = useState(p.customer ?? ALL);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const all = customerId === ALL;
  // A statement is one customer's account — there is no company-wide one.
  const sheetKind: Kind = all ? 'trips' : kind;

  const range = useMemo(() => {
    if (period === 'day') return { start: day, end: day };
    return periodRange(period);
  }, [period, day]);
  const run = { startDate: range.start, endDate: range.end };
  const forWho = all ? {} : { customerId };

  const customers = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup() });
  const customer = (customers.data ?? []).find((c: any) => c.id === customerId) as { id: string; name: string } | undefined;
  const formats = useQuery({ queryKey: ['reports', 'formats', customerId], queryFn: () => reportsApi.sheetFormats(all ? undefined : customerId), retry: false });
  const summary = useQuery({ queryKey: ['reports', 'sheet-summary', customerId, run], queryFn: () => reportsApi.sheetSummary(all ? undefined : customerId, run), retry: false });

  const who = all ? 'All customers' : niceName(customer?.name ?? 'Customer');
  const stamp = range.start === range.end ? range.start : `${range.start}_${range.end}`;
  const baseName = `${all ? 'all-customers' : niceName(customer?.name ?? 'customer')}-${sheetKind === 'trips' ? 'trip-sheet' : 'statement'}-${stamp}`;

  // Their own layout first, then the shared one(s), then Mercon's standard sheet.
  const choices: FileChoice[] = useMemo(() => {
    const list = (formats.data ?? []).filter((f: SheetFormat) => f.source === sheetKind && (all ? !f.customerId : true));
    list.sort((a, b) => Number(!a.customerId) - Number(!b.customerId));
    return [
      ...list.map((f) => ({
        key: f.id,
        layout: f.name,
        tag: f.customerId ? 'Their own layout' : 'Shared layout · every company',
        path: `/report-templates/${f.id}/generate`,
        body: f.customerId ? run : { ...run, ...forWho },
        suffix: '',
      })),
      { key: 'standard', layout: 'Mercon standard sheet', tag: 'Plain columns · always works', path: `/report-templates/standard/${sheetKind}`, body: { ...run, ...forWho }, suffix: '_standard' },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formats.data, sheetKind, all, customerId, range.start, range.end]);
  const [main, ...others] = choices;

  const download = async (c: FileChoice) => {
    if (busy) return;
    tap();
    setBusy(c.key);
    try {
      await shareReportPost(c.path, c.body, `${baseName}${c.suffix}`);
    } catch (e) {
      setToast({ text: reportError(e), error: true });
    } finally {
      setBusy(null);
    }
  };

  const info = summary.data?.[sheetKind];
  const money = (v?: number) => (v == null ? '' : `SAR ${v.toLocaleString('en-US', { maximumFractionDigits: 0 })}`);
  const count = summary.isLoading ? 'Counting…'
    : !info ? ''
    : sheetKind === 'trips' ? `${info.rows} trip${info.rows === 1 ? '' : 's'}${info.amount ? ` · ${money(info.amount)}` : ''}`
    : `${info.rows} entr${info.rows === 1 ? 'y' : 'ies'} · closing ${money(info.closingBalance ?? 0)}`;
  const empty = sheetKind === 'trips' && info?.rows === 0;

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Trip sheets" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={s.body}>
        <ReportHeader kicker={sheetKind === 'trips' ? 'Trip sheet' : 'Statement'} title={who} period={rangeText(range.start, range.end)} />

        <FilterGrid>
          <Dropdown wide face="customer" label="Customer" value={customerId} onChange={setCustomerId} placeholder="All customers"
            options={[{ value: ALL, label: 'All customers' }, ...(customers.data ?? []).map((c: any) => ({ value: c.id, label: niceName(c.name), image: c.logo_url ?? null }))]} />
          <Dropdown label="Period" value={period} onChange={(v) => setPeriod(v as Period)} options={PERIODS} form />
          {all ? null : <Dropdown label="Sheet" value={kind} onChange={(v) => setKind(v as Kind)} options={KINDS} form />}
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

        {formats.isLoading ? (
          <SkeletonBlock height={160} radius={4} />
        ) : (
          <>
            <View style={s.hero}>
              <View style={s.heroTop}>
                <XlsxMark size={40} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.heroCount}>{count || ' '}</Text>
                  <Text style={s.heroLayout} numberOfLines={1}>{main.layout}</Text>
                  <Text style={s.heroTag}>{main.tag}</Text>
                </View>
              </View>
              {empty ? <Text style={s.emptyNote}>No trips in this period — the file will only have the headings.</Text> : null}
              <TouchableOpacity style={[s.heroBtn, busy === main.key && { opacity: 0.7 }]} onPress={() => download(main)} disabled={!!busy} accessibilityRole="button" accessibilityLabel={`Download ${baseName}`}>
                {busy === main.key ? <ActivityIndicator color="#fff" /> : <Download size={18} color="#fff" strokeWidth={2.6} />}
                <Text style={s.heroBtnText}>{busy === main.key ? 'Making the file…' : 'Download Excel'}</Text>
              </TouchableOpacity>
            </View>

            {others.length ? (
              <View style={{ gap: 8 }}>
                <View style={s.shelfHead}><Text style={s.shelfTitle}>Other layouts</Text><View style={s.rule} /></View>
                <View style={s.shelf}>
                  {others.map((c, i) => (
                    <FileRow key={c.key} last={i === others.length - 1} layout={c.layout} tag={c.tag} busy={busy === c.key} disabled={!!busy} onPress={() => download(c)} />
                  ))}
                </View>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function FileRow({ layout, tag, busy, disabled, onPress, last }: { layout: string; tag: string; busy: boolean; disabled: boolean; onPress: () => void; last?: boolean }) {
  return (
    <TouchableOpacity style={[s.file, last && { borderBottomWidth: 0 }]} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Download ${layout}`}>
      <XlsxMark size={30} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={s.fileLayout} numberOfLines={1}>{layout}</Text>
        <Text style={s.fileTag}>{tag}</Text>
      </View>
      <View style={s.dl}>{busy ? <ActivityIndicator color={R.xl} size="small" /> : <Download size={16} color={R.xl} strokeWidth={2.6} />}</View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 40, gap: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: R.paper, borderRadius: 4, borderWidth: 1, borderColor: R.gridStrong, padding: 6 },
  step: { padding: 10, borderRadius: 4, backgroundColor: R.head },
  stepLabel: { fontSize: 9.5, fontWeight: '800', color: R.faint, letterSpacing: 1 },
  stepText: { fontSize: 15, fontWeight: '900', color: R.ink, ...MONO },
  hero: { backgroundColor: R.paper, borderRadius: 4, borderWidth: 1, borderColor: R.gridStrong, borderTopWidth: 4, borderTopColor: R.xl, padding: 14, gap: 12 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroCount: { fontSize: 18, fontWeight: '900', color: R.ink, ...MONO },
  heroLayout: { fontSize: 13, fontWeight: '700', color: R.sub },
  heroTag: { fontSize: 11, fontWeight: '800', color: R.xl },
  emptyNote: { fontSize: 12.5, color: R.warn, fontWeight: '700' },
  heroBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 8, backgroundColor: R.xl },
  heroBtnText: { color: '#fff', fontSize: 15.5, fontWeight: '900' },
  shelfHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  shelfTitle: { fontSize: 11, fontWeight: '900', color: R.ink, letterSpacing: 1.1, textTransform: 'uppercase' },
  rule: { flex: 1, height: 1, backgroundColor: R.gridStrong },
  shelf: { backgroundColor: R.paper, borderRadius: 4, borderWidth: 1, borderColor: R.gridStrong },
  file: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderBottomWidth: 1, borderBottomColor: R.grid },
  fileLayout: { fontSize: 14, fontWeight: '800', color: R.ink },
  fileTag: { fontSize: 11.5, fontWeight: '700', color: R.sub },
  dl: { width: 38, height: 38, borderRadius: 8, backgroundColor: R.xlSoft, alignItems: 'center', justifyContent: 'center' },
});
