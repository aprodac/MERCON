/**
 * Route: /report-format?id=…[&fresh=new|saved] — one saved Excel format.
 *
 *   [✓ Saved — try it on real data below]                     (after saving)
 *   ┌ logo  iMile · Daily trip sheet         Trip sheet · All trips ┐
 *   │ daily_sheet.xlsx · v3 · changed 2 days ago                     │
 *   │ 11 of 14 columns filled ━━━━━━━━━━━━━━━━━━━━━░░░              │
 *   └─────────────────────────────────────────────────────────────────┘
 *   Make the file: [Yesterday] [Today] [7 days] [This month] [Last month] [Pick a day]
 *                  (customer, for a shared format) · 16 trips · SAR 24,300
 *                  [Preview & send]   → the real file, then WhatsApp / Files
 *   Their columns → what fills them (B DATE → Trip date …)          [Edit]
 *   Edit columns & name · Replace their file · Delete
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, ChevronRight, Eye, FileSpreadsheet, Pencil, RefreshCw, Table2, Trash2, Users } from 'lucide-react-native';
import { lineTypeLabel } from '@mercon/shared-types';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { DatePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import { operatorService } from '../../../lib/operator';
import { CompanyAvatar, niceName, tap, type PickerOption } from '../../trips/create/components/ui';
import { C, ConfirmSheet, FormHeader, PickField, Section, f } from '../../costs/formUi';
import { ReportPreview } from '../ReportPreview';
import { reportsApi } from '../reportsApi';
import { shareReportPost } from '../reportFiles';
import { addDays, periodRange, rangeText, todayIn } from '../reportModel';
import { colLetter, kindOf, layoutHealth, sourceLabel } from './fieldCatalog';
import { formatError, formatsApi } from './formatsApi';
import { brandText } from '@mercon/mobile-shared/lib/brand';

type Period = 'yesterday' | 'today' | 'week' | 'month' | 'last_month' | 'day';
const PERIODS: [Period, string][] = [['yesterday', 'Yesterday'], ['today', 'Today'], ['week', '7 days'], ['month', 'This month'], ['last_month', 'Last month'], ['day', 'Pick a day']];
const ALL = '';
const pad = (n: number) => String(n).padStart(2, '0');

function ago(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 30 ? `${days} days ago` : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function FormatScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const p = useLocalSearchParams<{ id: string; fresh?: string }>();
  const [period, setPeriod] = useState<Period>('yesterday');
  const [day, setDay] = useState(() => addDays(todayIn(), -1));
  const [dayOpen, setDayOpen] = useState(false);
  const [who, setWho] = useState(ALL);
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const q = useQuery({ queryKey: ['report-format', p.id], queryFn: () => formatsApi.get(p.id) });
  const customers = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup() });
  const t = q.data;
  const kind = t ? kindOf(t.source) : null;
  const shared = t ? !t.customerId : false;
  const runFor = shared ? who : t?.customerId ?? '';
  const range = useMemo(() => (period === 'day' ? { start: day, end: day } : periodRange(period)), [period, day]);
  const periodic = kind?.periodic ?? true;

  const summary = useQuery({
    queryKey: ['reports', 'sheet-summary', runFor, range.start, range.end],
    queryFn: () => reportsApi.sheetSummary(runFor || undefined, { startDate: range.start, endDate: range.end }),
    enabled: !!t && periodic && (!!runFor || t.source === 'trips'),
    retry: false,
  });
  const info = t ? summary.data?.[t.source] : undefined;

  const logoOf = (id: string | null) => (customers.data ?? []).find((c) => c.id === id)?.logo_url ?? null;
  const customerOpts: PickerOption[] = useMemo(() => [
    { value: ALL, label: 'All customers', sub: 'One sheet, every company', leading: <View style={s.allIcon}><Users size={16} color={Colors.gray600} /></View> },
    ...(customers.data ?? []).map((c) => ({ value: c.id, label: niceName(c.name), leading: <CompanyAvatar name={c.name} url={c.logo_url ?? null} size={30} /> })),
  ], [customers.data]);

  if (q.isLoading || !t || !kind) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <FormHeader title="Excel format" onBack={() => router.back()} />
        {q.isError ? <EmptyState title="This format is gone" subtitle="It may have been deleted on the web." /> : (
          <View style={{ padding: 12, gap: 10 }}><SkeletonBlock height={130} radius={16} /><SkeletonBlock height={180} radius={16} /><SkeletonBlock height={220} radius={16} /></View>
        )}
      </SafeAreaView>
    );
  }

  const health = layoutHealth(t.layout);
  const pct = health.total ? health.filled / health.total : 0;
  const customerName = t.customer ? niceName(t.customer.name) : 'Every company';
  const body = periodic ? { startDate: range.start, endDate: range.end, ...(shared && who ? { customerId: who } : {}) } : {};
  const runName = shared ? (who ? niceName(customerOpts.find((o) => o.value === who)?.label) : 'All customers') : customerName;
  const fileBase = `${niceName(runName)}-${t.name}-${periodic ? (range.start === range.end ? range.start : `${range.start}_${range.end}`) : todayIn()}`;
  const filled = t.layout.columns.filter((c) => c.source.kind !== 'blank');
  const cols = showAll ? t.layout.columns : filled.slice(0, 8);
  const dayLabel = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

  const remove = async () => {
    setConfirm(false);
    try {
      await formatsApi.remove(t.id);
      await Promise.all([qc.invalidateQueries({ queryKey: ['report-formats'] }), qc.invalidateQueries({ queryKey: ['reports', 'formats'] })]);
      router.back();
    } catch (e) {
      setError(formatError(e, 'Could not delete the format.'));
    }
  };

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title={t.name} sub={`${customerName} · ${kind.title}`} onBack={() => router.back()} />
      <ScrollView style={s.page} contentContainerStyle={s.body}>
        {p.fresh ? (
          <View style={s.fresh}>
            <CheckCircle2 size={18} color="#27500A" />
            <Text style={s.freshText}>{p.fresh === 'new' ? 'Format saved. Try it on real data below — you see the file before it is sent.' : 'Changes saved.'}</Text>
          </View>
        ) : null}

        <View style={s.hero}>
          <View style={s.heroHead}>
            {t.customer ? <CompanyAvatar name={t.customer.name} url={logoOf(t.customerId)} size={44} /> : <View style={[s.allIcon, { width: 44, height: 44, borderRadius: 22 }]}><Users size={20} color={Colors.gray600} /></View>}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.heroName} numberOfLines={1}>{t.name}</Text>
              <Text style={s.heroSub} numberOfLines={1}>{customerName}</Text>
            </View>
          </View>
          <View style={s.tags}>
            <Tag text={kind.title} tone={kind.tone === 'green' ? 'green' : kind.tone === 'violet' ? 'violet' : 'amber'} />
            {t.source !== 'statement' ? <Tag text={t.rate_category ? `${lineTypeLabel(t.rate_category)} only` : t.source === 'trips' ? 'All trips' : 'All rates'} /> : null}
            {shared ? <Tag text="Shared · every company" /> : null}
          </View>
          <View style={s.fileRow}>
            <FileSpreadsheet size={14} color="#1D6F42" />
            <Text style={s.fileText} numberOfLines={1}>{`${t.original_filename} · v${t.version} · changed ${ago(t.updatedAt)}`}</Text>
          </View>
          <View>
            <View style={s.healthHead}>
              <Text style={s.healthText}><Text style={{ fontWeight: '800', color: C.ink }}>{health.filled}</Text>{` of ${health.total} columns filled`}</Text>
              {health.internal ? <Text style={[s.healthText, { color: C.bad, fontWeight: '800' }]}>Has internal pay</Text> : health.empty ? <Text style={[s.healthText, { color: '#854F0B', fontWeight: '700' }]}>{`${health.empty} empty`}</Text> : null}
            </View>
            <View style={s.track}><View style={{ flex: pct, backgroundColor: health.internal ? C.bad : '#3B6D11', borderRadius: 3 }} /><View style={{ flex: 1 - pct }} /></View>
          </View>
        </View>

        <Section icon={Eye} tone="coral" title="Make the file">
          {periodic ? (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {PERIODS.map(([k, label]) => {
                  const on = period === k;
                  return (
                    <TouchableOpacity key={k} onPress={() => { tap(); setPeriod(k); if (k === 'day') setDayOpen(true); }} style={[s.period, on && s.periodOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                      {k === 'day' ? <CalendarDays size={13} color={on ? '#fff' : C.ink} /> : null}
                      <Text style={[s.periodText, on && { color: '#fff' }]}>{k === 'day' && on ? dayLabel : label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              {shared ? <PickField label="For" title="Customer" value={who} onChange={setWho} options={customerOpts} /> : null}
              <View style={s.figures}>
                <Figure wide label="Period" value={rangeText(range.start, range.end)} />
                <Figure label={t.source === 'statement' ? 'Entries' : 'Trips'} value={summary.isLoading ? '…' : String(info?.rows ?? 0)} />
                <Figure label={t.source === 'statement' ? 'Closing' : 'Total'} value={summary.isLoading ? '…' : (t.source === 'statement' ? info?.closingBalance : info?.amount) == null ? '—' : `SAR ${Math.round((t.source === 'statement' ? info!.closingBalance : info!.amount) ?? 0).toLocaleString('en-US')}`} />
              </View>
              {summary.data && info?.rows === 0 ? (
                <View style={s.nothing}>
                  <Text style={s.warnText}>Nothing in this period — the file would only have their headings.</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(['month', 'last_month'] as Period[]).filter((k) => k !== period).map((k) => (
                      <TouchableOpacity key={k} style={s.tryBtn} onPress={() => { tap(); setPeriod(k); }} accessibilityRole="button">
                        <Text style={s.tryText}>{`Try ${PERIODS.find(([x]) => x === k)?.[1].toLowerCase()}`}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ) : null}
            </>
          ) : (
            <Text style={f.hint}>Filled with {customerName}’s active quotations as of today.</Text>
          )}
          <TouchableOpacity style={s.run} activeOpacity={0.85} onPress={() => { tap(); setPreview(true); }} accessibilityRole="button">
            <Eye size={17} color="#fff" />
            <Text style={s.runText}>Preview & send</Text>
          </TouchableOpacity>
        </Section>

        <Section icon={Table2} tone="violet" title="Their columns" right={
          <TouchableOpacity onPress={() => { tap(); router.push({ pathname: '/report-format-edit', params: { id: t.id } }); }} hitSlop={8} accessibilityRole="button"><Text style={f.link}>Edit</Text></TouchableOpacity>
        }>
          <View style={s.cols}>
            {cols.map((c, i) => {
              const empty = c.source.kind === 'blank';
              return (
                <View key={c.colIndex} style={[s.colRow, i > 0 && s.colLine]}>
                  <Text style={s.colLetter}>{colLetter(c.colIndex)}</Text>
                  <Text style={s.colHead} numberOfLines={1}>{c.headerText || 'No heading'}</Text>
                  <ChevronRight size={12} color={C.faint} />
                  <Text style={[s.colField, empty && { color: '#854F0B' }]} numberOfLines={1}>{sourceLabel(t.source, c.source)}</Text>
                </View>
              );
            })}
          </View>
          {t.layout.columns.length > cols.length || showAll ? (
            <TouchableOpacity onPress={() => { tap(); setShowAll((v) => !v); }} hitSlop={6}>
              <Text style={f.link}>{showAll ? 'Show filled only' : `Show all ${t.layout.columns.length} columns`}</Text>
            </TouchableOpacity>
          ) : null}
        </Section>

        <View style={s.actions}>
          <Action icon={Pencil} text="Edit columns & name" onPress={() => router.push({ pathname: '/report-format-edit', params: { id: t.id } })} />
          <Action icon={RefreshCw} text="Replace their file" sub="They changed their sheet? Your choices carry over" onPress={() => router.push({ pathname: '/report-format-edit', params: { id: t.id } })} />
          <Action icon={Trash2} text="Delete format" danger onPress={() => setConfirm(true)} />
        </View>
        {error ? <Text style={s.error}>{error}</Text> : null}
      </ScrollView>

      <ReportPreview visible={preview} title={`${t.name} · ${runName}`} sub={periodic ? rangeText(range.start, range.end) : 'Active rates'}
        queryKey={['format', t.id, t.version, JSON.stringify(body)]}
        load={() => reportsApi.layoutPreview(t.id, body)}
        onDownload={() => shareReportPost(`/report-templates/${t.id}/generate`, body, fileBase)}
        onClose={() => setPreview(false)} />
      <DatePickerModal visible={dayOpen} onClose={() => setDayOpen(false)} title="Day" showPresets
        selectedDate={`${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`}
        onSelectDate={(v) => { const [dd, mm, yy] = v.split('/').map(Number); setDay(`${yy}-${pad(mm)}-${pad(dd)}`); setDayOpen(false); }} />
      <ConfirmSheet visible={confirm} title={`Delete “${t.name}”?`} text={brandText("Trip sheets for this customer go back to the Mercon sheet. Files already sent are not affected.")} yes="Delete" no="Keep it" onYes={remove} onNo={() => setConfirm(false)} />
    </SafeAreaView>
  );
}

function Tag({ text, tone }: { text: string; tone?: 'green' | 'violet' | 'amber' }) {
  const c = tone === 'green' ? ['#EAF3DE', '#27500A'] : tone === 'violet' ? ['#EEEDFE', '#534AB7'] : tone === 'amber' ? ['#FAEEDA', '#854F0B'] : [Colors.gray100, Colors.gray600];
  return <View style={[s.tag, { backgroundColor: c[0] }]}><Text style={[s.tagText, { color: c[1] }]}>{text}</Text></View>;
}

function Figure({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <View style={{ flex: wide ? 1.7 : 1, minWidth: 0 }}>
      <Text style={s.figLabel}>{label}</Text>
      <Text style={s.figValue} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function Action({ icon: Icon, text, sub, onPress, danger }: { icon: typeof Pencil; text: string; sub?: string; onPress: () => void; danger?: boolean }) {
  return (
    <TouchableOpacity style={s.action} activeOpacity={0.7} onPress={() => { tap(); onPress(); }} accessibilityRole="button">
      <View style={[s.actionIcon, danger && { backgroundColor: '#FCEBEB' }]}><Icon size={16} color={danger ? C.bad : C.ink} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.actionText, danger && { color: C.bad }]}>{text}</Text>
        {sub ? <Text style={s.actionSub}>{sub}</Text> : null}
      </View>
      <ChevronRight size={16} color={C.faint} />
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 10, paddingBottom: 60 },
  fresh: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 14, backgroundColor: '#EAF3DE' },
  freshText: { flex: 1, fontSize: 13.5, fontWeight: '700', color: '#27500A' },
  hero: { backgroundColor: '#fff', borderRadius: 16, padding: 14, gap: 10 },
  heroHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroName: { fontSize: 18, fontWeight: '800', color: C.ink },
  heroSub: { fontSize: 13, color: C.sub, marginTop: 1 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  tagText: { fontSize: 11.5, fontWeight: '800' },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fileText: { flex: 1, fontSize: 12, color: C.sub },
  healthHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 },
  healthText: { fontSize: 12.5, color: C.sub },
  track: { flexDirection: 'row', height: 6, borderRadius: 3, backgroundColor: Colors.gray100, overflow: 'hidden' },
  allIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  period: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 34, paddingHorizontal: 13, borderRadius: 17, backgroundColor: C.field },
  periodOn: { backgroundColor: C.ink },
  periodText: { fontSize: 13, fontWeight: '700', color: C.ink },
  figures: { flexDirection: 'row', gap: 10, borderRadius: 12, backgroundColor: C.field, padding: 10 },
  figLabel: { fontSize: 11, color: C.sub },
  figValue: { fontSize: 14, fontWeight: '800', color: C.ink, marginTop: 1, fontVariant: ['tabular-nums'] },
  nothing: { gap: 8, borderRadius: 12, backgroundColor: '#FAEEDA', padding: 10 },
  tryBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: '#fff' },
  tryText: { fontSize: 12.5, fontWeight: '800', color: '#854F0B' },
  warnText: { fontSize: 12.5, fontWeight: '700', color: '#854F0B' },
  run: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 14, backgroundColor: Colors.primary },
  runText: { fontSize: 15.5, fontWeight: '800', color: '#fff' },
  cols: { borderRadius: 12, backgroundColor: C.field, paddingHorizontal: 10 },
  colRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9 },
  colLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.gray200 },
  colLetter: { width: 20, fontSize: 12, fontWeight: '800', color: C.sub },
  colHead: { flex: 1, fontSize: 13.5, fontWeight: '700', color: C.ink },
  colField: { flex: 1, fontSize: 13, fontWeight: '700', color: '#27500A', textAlign: 'right' },
  actions: { backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 6 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 8 },
  actionIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 14.5, fontWeight: '700', color: C.ink },
  actionSub: { fontSize: 12, color: C.sub, marginTop: 1 },
  error: { fontSize: 13, fontWeight: '700', color: C.bad, textAlign: 'center' },
});
