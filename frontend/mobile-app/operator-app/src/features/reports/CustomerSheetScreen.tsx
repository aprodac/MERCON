/**
 * Route: /report-sheets?period=…&day=YYYY-MM-DD&kind=trips|statement&customer=<id> — the trip sheet (one day or
 * a month) or a customer's statement, as Excel.
 *
 * Laid out like Create trip, with dropdowns (owner, 18 Nov): customer (All customers by default),
 * sheet, period and the day; then the layout. One layout serves every company — the shared format
 * fills for the picked customer, or every customer at once. The Mercon sheet (orange header, the
 * columns you pick) comes first for trip sheets (owner, 20 Nov). Preview first, then download (owner, 18 Nov).
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronDown, ChevronRight, FileSpreadsheet, Layers, Table2, Users } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { DatePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import { operatorService } from '../../lib/operator';
import { CompanyAvatar, niceName, tap, type PickerOption } from '../trips/create/components/ui';
import { C, FormHeader, Label, PickField, Row, SaveBar, Section, f, iconOptions } from '../costs/formUi';
import { reportsApi } from './reportsApi';
import { addDays, periodRange, rangeText, todayIn } from './reportModel';
import { ReportPreview } from './ReportPreview';
import { useSheetChoices, type SheetKind } from './tripSheets';
import { ColumnsField } from './ColumnsField';
import { brandText } from '@mercon/mobile-shared/lib/brand';

/** 'YYYY-MM' is that whole month. */
type Period = 'today' | 'yesterday' | 'day' | 'week' | 'month' | 'last_month' | `${number}-${number}`;
const PERIODS = iconOptions([
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'day', label: 'Pick a day…', icon: CalendarDays },
  { value: 'week', label: 'Last 7 days' },
  { value: 'month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
]);
const isMonth = (p: Period): p is `${number}-${number}` => /^\d{4}-\d{2}$/.test(p);
const monthRange = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return { start: `${m}-01`, end: `${m}-${pad(new Date(Date.UTC(y, mo, 0)).getUTCDate())}` };
};
/** The ten months before last month, by name. */
const olderMonths = () => {
  const [y, m] = todayIn().split('-').map(Number);
  return iconOptions(Array.from({ length: 10 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 3 - i, 1));
    return { value: d.toISOString().slice(0, 7), label: d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
  }));
};
const KINDS = iconOptions([
  { value: 'trips', label: 'Trip sheet' },
  { value: 'statement', label: 'Statement' },
]);
const ALL = '';
const pad = (n: number) => String(n).padStart(2, '0');

export default function CustomerSheetScreen() {
  const router = useRouter();
  const p = useLocalSearchParams<{ period?: string; day?: string; kind?: string; customer?: string }>();
  const initial = (PERIODS.find((o) => o.value === p.period)?.value ?? 'yesterday') as Period;
  const [period, setPeriod] = useState<Period>(initial);
  const [kind, setKind] = useState<SheetKind>(p.kind === 'statement' ? 'statement' : 'trips');
  const [day, setDay] = useState(() => (/^\d{4}-\d{2}-\d{2}$/.test(p.day ?? '') ? p.day! : addDays(todayIn(), -1)));
  const periodOpts = useMemo(() => [...PERIODS, ...olderMonths()], []);
  const [dayOpen, setDayOpen] = useState(false);
  const [customerId, setCustomerId] = useState(p.customer ?? ALL);
  const [layoutKey, setLayoutKey] = useState('');
  const [preview, setPreview] = useState(false);

  const all = customerId === ALL;
  const sheetKind: SheetKind = all ? 'trips' : kind;
  const range = useMemo(() => (period === 'day' ? { start: day, end: day } : isMonth(period) ? monthRange(period) : periodRange(period)), [period, day]);

  const customers = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup() });
  const customer = (customers.data ?? []).find((c: any) => c.id === customerId) as { id: string; name: string } | undefined;
  const customerOpts: PickerOption[] = useMemo(() => [
    { value: ALL, label: 'All customers', sub: 'One sheet, every company', leading: <View style={s.allIcon}><Users size={16} color={Colors.gray600} /></View> },
    ...(customers.data ?? []).map((c: any) => ({ value: c.id, label: niceName(c.name), leading: <CompanyAvatar name={c.name} url={c.logo_url ?? null} size={30} /> })),
  ], [customers.data]);

  const { choices, loading } = useSheetChoices({ customerId, customerName: customer?.name, kind: sheetKind, start: range.start, end: range.end });
  const chosen = choices.find((c) => c.key === layoutKey) ?? choices[0];
  const layoutOpts = choices.map((c) => ({ value: c.key, label: c.layout, sub: c.tag }));

  const summary = useQuery({
    queryKey: ['reports', 'sheet-summary', customerId, range.start, range.end],
    queryFn: () => reportsApi.sheetSummary(all ? undefined : customerId, { startDate: range.start, endDate: range.end }),
    retry: false,
  });
  // The overall sheet keeps a monthly set together past midnight, so its count can differ from the calendar day's.
  const overall = useQuery({
    queryKey: ['report-preview', 'sheet', 'overall', customerId, sheetKind, range.start, range.end],
    queryFn: () => reportsApi.overallPreview({ startDate: range.start, endDate: range.end }),
    enabled: chosen?.key === 'overall',
    retry: false,
    staleTime: 60_000,
  });
  const onOverall = chosen?.key === 'overall';
  const waiting = onOverall ? overall.isLoading : summary.isLoading;
  const info: { rows?: number; amount?: number; closingBalance?: number } | undefined = onOverall ? overall.data : summary.data?.[sheetKind];
  const money = (v?: number) => (v == null ? '—' : `SAR ${Math.round(v).toLocaleString('en-US')}`);
  const figures = sheetKind === 'trips'
    ? [{ label: 'Trips', value: waiting ? '…' : String(info?.rows ?? 0) }, { label: 'Total', value: waiting ? '…' : money(info?.amount) }]
    : [{ label: 'Entries', value: waiting ? '…' : String(info?.rows ?? 0) }, { label: 'Closing', value: waiting ? '…' : money(info?.closingBalance) }];
  const who = all ? 'All customers' : niceName(customer?.name ?? 'Customer');
  const dayText = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title="Trip sheets" sub={`${who} · ${rangeText(range.start, range.end)}`} onBack={() => router.back()} />
      <ScrollView style={s.page} contentContainerStyle={s.body}>
        <Section icon={FileSpreadsheet} tone="green" title="What to send">
          <PickField label="Customer" title="Customer" value={customerId} onChange={(v) => { setCustomerId(v); setLayoutKey(''); }} options={customerOpts} />
          <Row>
            {all ? null : <PickField style={{ flex: 1, minWidth: 0 }} label="Sheet" value={kind} onChange={(v) => { setKind(v as SheetKind); setLayoutKey(''); }} options={KINDS} />}
            <PickField style={{ flex: 1, minWidth: 0 }} label="Period" value={period} onChange={(v) => { setPeriod(v as Period); if (v === 'day') setDayOpen(true); }} options={periodOpts} />
          </Row>
          {period === 'day' ? (
            <View>
              <Label>Day</Label>
              <TouchableOpacity activeOpacity={0.75} onPress={() => { tap(); setDayOpen(true); }} style={[f.field, f.pick]} accessibilityRole="button" accessibilityLabel={`Day: ${dayText}`}>
                <CalendarDays size={17} color={C.sub} />
                <Text style={[f.pickText, { flex: 1 }]}>{dayText}</Text>
                <ChevronDown size={16} color={C.faint} />
              </TouchableOpacity>
            </View>
          ) : null}
          {all && kind === 'statement' ? <Text style={f.hint}>A statement is one customer’s account — pick a customer for it.</Text> : null}
        </Section>

        <Section icon={Layers} tone="violet" title="Layout">
          {loading ? <Text style={f.hint}>Loading layouts…</Text> : (
            <PickField label="" title="Layout" value={chosen?.key ?? ''} onChange={setLayoutKey} options={layoutOpts} />
          )}
          {chosen?.key === 'standard' ? <ColumnsField kind={sheetKind} /> : null}
          <TouchableOpacity style={s.teach} activeOpacity={0.75} onPress={() => { tap(); router.push(all ? '/report-formats' : { pathname: '/report-format-edit', params: { customer: customerId, kind: sheetKind } }); }} accessibilityRole="button">
            <Table2 size={16} color={Colors.primary} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.teachTitle}>{all ? 'Customer Excel formats' : `Use ${niceName(customer?.name ?? 'their')}’s own Excel`}</Text>
              <Text style={f.hint}>{all ? 'See, run and edit every saved layout' : 'Upload their sheet once — every download comes out in their layout'}</Text>
            </View>
            <ChevronRight size={16} color={C.faint} />
          </TouchableOpacity>
          {info?.rows === 0 ? <Text style={[f.hint, { color: Colors.warning, fontWeight: '700' }]}>No trips in this period — the file will only have the headings.</Text> : null}
        </Section>
        <Text style={[f.hint, { textAlign: 'center' }]}>You see the sheet before it downloads.</Text>
      </ScrollView>

      <SaveBar primary="Preview & download" onPrimary={() => setPreview(true)} disabled={!chosen} figures={figures} pill={chosen ? { text: chosen.key === 'overall' ? 'Every company' : chosen.key === 'standard' ? brandText('Mercon sheet') : chosen.tag.startsWith('Shared') ? 'Shared layout' : 'Their layout', tone: 'none' } : null} />

      {chosen ? (
        <ReportPreview visible={preview} title={sheetKind === 'trips' ? `Trip sheet · ${who}` : `Statement · ${who}`} sub={rangeText(range.start, range.end)}
          queryKey={['sheet', chosen.cache, customerId, sheetKind, range.start, range.end]} load={chosen.preview} onDownload={chosen.download} onClose={() => setPreview(false)} />
      ) : null}
      <DatePickerModal visible={dayOpen} onClose={() => setDayOpen(false)} title="Day" showPresets
        selectedDate={`${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`}
        onSelectDate={(v) => { const [dd, mm, yy] = v.split('/').map(Number); setDay(`${yy}-${pad(mm)}-${pad(dd)}`); setDayOpen(false); }} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 10, paddingBottom: 200 },
  teach: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: Colors.primaryLight },
  teachTitle: { fontSize: 14, fontWeight: '700', color: C.ink },
  allIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
});
