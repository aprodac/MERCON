/**
 * Route: /report-delays?period=…&view=…&late=1 — the daily delay report on the phone, laid out
 * like the report it is: a letterhead, filter cells (dropdowns), the summary with an on-time
 * bar, then the sheet itself (row numbers, gridlines, delay cells coloured by how late, data
 * bars) with workbook tabs for Trips / By driver / By truck / By route / By customer, and the
 * .xlsx to download. Same numbers as the web (GET /reports/delays/transit).
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Download, SlidersHorizontal, X } from 'lucide-react-native';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import type { TransitGroup, TransitGroupBy, TransitRow } from '@mercon/shared-types';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { tap } from '../trips/details/components/parts';
import { niceName } from '../trips/create/components/ui';
import { reportsApi } from './reportsApi';
import { shareReportGet } from './reportFiles';
import { ReportPreview } from './ReportPreview';
import { PERIODS, dayText, mins, periodRange, rangeText, type PeriodId } from './reportModel';
import { DataBar, Dropdown, Face, Ring, FilterGrid, MONO, OnTimeBar, R, Sheet, SheetTabs, T, Who, XlsxMark, type Col, type FaceKind } from './reportUi';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

type Tab = 'trips' | TransitGroupBy;

const REASON: Record<string, string> = {
  Traffic: 'Traffic', VehicleBreakdown: 'Breakdown', CustomerNotReady: 'Customer not ready', SlowLoadingUnloading: 'Slow loading',
  Weather: 'Weather', Documentation: 'Documents', RouteBlocked: 'Road blocked', Other: 'Other',
};

/** Conditional formatting for a delay, the same steps as the web. */
const delayFill = (r: TransitRow) =>
  r.status === 'late' ? (r.delay_min! >= 30 ? R.lateSoft : R.warnSoft) : r.status === 'on_time' ? R.okSoft : r.departed_at && r.status === 'no_times' ? R.roadSoft : undefined;
/** On time: green when most are, amber, red when few are. */
const okColor = (p: number | null) => (p == null ? R.faint : p >= 90 ? R.ok : p >= 70 ? R.warn : R.late);
const pctColor = (p: number | null) => (p == null ? R.faint : p <= 10 ? R.ok : p <= 30 ? R.warn : R.late);

export default function DelayReportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{ period?: string; view?: string; late?: string; customer_id?: string; driver_id?: string; vehicle_id?: string }>();
  const [period, setPeriod] = useState<PeriodId>((PERIODS.find(([k]) => k === p.period)?.[0] ?? 'yesterday') as PeriodId);
  const [tab, setTab] = useState<Tab>((['trips', 'driver', 'vehicle', 'route', 'customer'].includes(p.view ?? '') ? p.view : 'trips') as Tab);
  const [show, setShow] = useState(p.late === '1' ? 'late' : '');
  const [customer, setCustomer] = useState(p.customer_id ?? '');
  const [driver, setDriver] = useState(p.driver_id ?? '');
  const [truck, setTruck] = useState(p.vehicle_id ?? '');
  const [route, setRoute] = useState('');
  const [preview, setPreview] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const { start, end } = periodRange(period);
  const query = useMemo(() => ({
    startDate: start, endDate: end,
    ...(customer ? { customer_id: customer } : {}),
    ...(driver ? { driver_id: driver } : {}),
    ...(truck ? { vehicle_id: truck } : {}),
    ...(route ? { route } : {}),
    ...(show === 'late' ? { only_late: 'true' } : {}),
    ...(show === 'own' || show === 'hired' ? { third_party: show } : {}),
  }), [start, end, customer, driver, truck, route, show]);

  const q = useQuery({ queryKey: ['reports', 'transit', query], queryFn: () => reportsApi.transitDelays(query), placeholderData: (prev) => prev });
  const d = q.data;
  const sum = d?.summary;
  const rows = d?.rows ?? [];
  const road = rows.filter((r) => r.status === 'no_times' && r.departed_at).length;

  const opts = (list: { id: string; label: string; count: number; image?: string | null }[] | undefined, all: string, nice = false) =>
    [{ value: '', label: all }, ...(list ?? []).map((o) => ({ value: o.id, label: nice ? niceName(o.label) : o.label, hint: `${o.count}`, image: o.image ?? null }))];

  // Download opens the preview first; the file is made from there.
  const download = () => { tap(); setPreview(true); };
  const makeFile = () => shareReportGet('/reports/delays/transit/export', query as Record<string, string>, `delay-report-${start}${start === end ? '' : `-${end}`}`);

  const drill = (g: TransitGroup) => {
    if (/^(name|plate):/.test(g.key)) return;
    if (tab === 'driver') setDriver(g.key);
    else if (tab === 'vehicle') setTruck(g.key);
    else if (tab === 'route') setRoute(g.label);
    else if (tab === 'customer') setCustomer(g.key);
    setTab('trips');
  };

  /** The filters in use, as chips that clear themselves. */
  const pick = (list: { id: string; label: string; image?: string | null }[] | undefined, id: string) => list?.find((o) => o.id === id);
  const cust = pick(d?.options.customers, customer);
  const drv = pick(d?.options.drivers, driver);
  const trk = pick(d?.options.vehicles, truck);
  const active: { key: string; label: string; face?: FaceKind; image?: string | null; clear: () => void }[] = [
    ...(show ? [{ key: 'show', label: show === 'late' ? 'Only late' : show === 'own' ? 'Own trucks' : 'Hired trucks', clear: () => setShow('') }] : []),
    ...(customer ? [{ key: 'c', label: niceName(cust?.label) || 'Customer', face: 'customer' as FaceKind, image: cust?.image, clear: () => setCustomer('') }] : []),
    ...(driver ? [{ key: 'd', label: drv?.label ?? 'Driver', face: 'driver' as FaceKind, image: drv?.image, clear: () => setDriver('') }] : []),
    ...(truck ? [{ key: 't', label: trk?.label ?? 'Truck', face: 'truck' as FaceKind, image: trk?.image, clear: () => setTruck('') }] : []),
    ...(route ? [{ key: 'r', label: route, face: 'route' as FaceKind, clear: () => setRoute('') }] : []),
  ];
  // One driver, truck or customer picked: their own card on top — "all of Savab's trips this month:
  // how many days late, by how many minutes" (Lazin, 17 Nov #9842).
  const focus: Focus | null = driver ? { kind: 'driver', name: drv?.label ?? 'Driver', image: drv?.image ?? null }
    : truck ? { kind: 'truck', name: trk?.label ?? 'Truck', image: trk?.image ?? null }
      : customer ? { kind: 'customer', name: niceName(cust?.label) || 'Customer', image: cust?.image ?? null }
        : null;

  const maxDelay = Math.max(1, ...rows.map((r) => (r.status === 'late' ? r.delay_min! : 0)));
  const tripCols: Col<TransitRow>[] = [
    {
      key: 'route', title: 'Route', width: 150,
      render: (r) => {
        const [from, to] = r.route.split(' → ');
        return (
          <View>
            <T strong>{from}</T>
            <T small color={R.sub}>{to ? `→ ${to}` : ''}</T>
          </View>
        );
      },
    },
    {
      key: 'delay', title: 'Delay', width: 92, align: 'right', fill: delayFill,
      render: (r) => r.status === 'late'
        ? <DataBar share={r.delay_min! / maxDelay} color={r.delay_min! >= 30 ? R.late : R.warn}><T strong color={r.delay_min! >= 30 ? R.late : R.warn}>{`+${mins(r.delay_min)}`}</T></DataBar>
        : <T strong color={r.status === 'on_time' ? R.ok : r.departed_at ? R.road : R.faint}>{r.status === 'on_time' ? 'On time' : r.status === 'no_plan' ? 'No TT' : r.departed_at ? 'On road' : '—'}</T>,
    },
    { key: 'date', title: 'Date', width: 74, render: (r) => <T>{dayText(r.date)}</T> },
    { key: 'trip', title: 'Trip', width: 84, render: (r) => <T dim={!r.trip_ref}>{r.trip_ref ?? '—'}</T> },
    { key: 'truck', title: 'Truck', width: 118, render: (r) => <Who kind="truck" name={r.vehicle} image={r.vehicle_image} /> },
    { key: 'driver', title: 'Driver', width: 140, render: (r) => <Who kind="driver" name={r.driver} image={r.driver_avatar} /> },
    { key: 'cust', title: 'Customer', width: 110, render: (r) => <Who kind="customer" name={niceName(r.customer)} image={r.customer_logo} /> },
    { key: 'dep', title: 'Left', width: 52, align: 'right', render: (r) => <T dim={!r.departed_at}>{r.departed_at ? timeOf(r.departed_at) : '—'}</T> },
    { key: 'plan', title: 'Plan', width: 66, align: 'right', render: (r) => <T>{mins(r.plan_min)}</T> },
    { key: 'act', title: 'Actual', width: 66, align: 'right', render: (r) => <T dim={r.actual_min == null}>{mins(r.actual_min)}</T> },
    { key: 'why', title: 'Reason', width: 110, render: (r) => <T dim={!r.reason} color={!r.reason && r.status === 'late' ? R.warn : undefined}>{r.reason ? REASON[r.reason] ?? r.reason : r.status === 'late' ? 'Not recorded' : '—'}</T> },
  ];

  const groups = tab === 'trips' ? [] : d?.groups[tab] ?? [];
  const groupCols: Col<TransitGroup>[] = [
    {
      key: 'label', title: tab === 'driver' ? 'Driver' : tab === 'vehicle' ? 'Truck' : tab === 'route' ? 'Route' : 'Customer', width: 170,
      render: (g) => {
        if (tab === 'route') {
          const [from, to] = g.label.split(' → ');
          return <View style={s.whoRow}><Face kind="route" name={g.label} size={26} /><View style={{ flex: 1, minWidth: 0 }}><T strong>{from}</T><T small color={R.sub}>{to ? `→ ${to}` : ''}</T></View></View>;
        }
        const kind: FaceKind = tab === 'driver' ? 'driver' : tab === 'vehicle' ? 'truck' : 'customer';
        return <Who kind={kind} name={tab === 'customer' ? niceName(g.label) : g.label} image={g.image} strong size={26} />;
      },
    },
    { key: 'legs', title: 'Trips', width: 52, align: 'right', render: (g) => <T>{g.legs}</T> },
    { key: 'late', title: 'Late', width: 50, align: 'right', render: (g) => <T strong={g.late > 0} dim={!g.late}>{g.late}</T> },
    {
      key: 'ok', title: 'On time', width: 100,
      render: (g) => <DataBar share={(g.pct_on_time ?? 0) / 100} color={okColor(g.pct_on_time)}><T strong color={okColor(g.pct_on_time)}>{g.pct_on_time == null ? 'No times' : `${Math.round(g.pct_on_time)}%`}</T></DataBar>,
    },
    {
      key: 'pct', title: '% late', width: 96,
      render: (g) => <DataBar share={(g.pct_late ?? 0) / 100} color={pctColor(g.pct_late)}><T strong color={pctColor(g.pct_late)}>{g.pct_late == null ? 'No times' : `${Math.round(g.pct_late)}%`}</T></DataBar>,
    },
    { key: 'avg', title: 'Avg late', width: 70, align: 'right', render: (g) => <T dim={g.avg_late_min == null}>{mins(g.avg_late_min)}</T> },
    { key: 'worst', title: 'Worst', width: 70, align: 'right', fill: (g) => (g.worst_min != null && g.worst_min >= 60 ? R.lateSoft : undefined), render: (g) => <T dim={g.worst_min == null}>{mins(g.worst_min)}</T> },
    { key: 'pa', title: 'Plan → actual', width: 120, align: 'right', render: (g) => <T>{`${mins(g.avg_plan_min)} → ${mins(g.avg_actual_min)}`}</T> },
  ];

  const tripFooter = sum ? { route: `${sum.legs} trips`, date: '', trip: '', delay: `${sum.late} late`, act: sum.avg_late_min != null ? `avg +${mins(sum.avg_late_min)}` : '' } : undefined;

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Delay report" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 150 + insets.bottom }]} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={withRefreshHaptic(() => q.refetch())} />}>
        {/* Period in one tap, the rest behind one Filter button; what's applied stays visible as chips
            (UI/UX plan: the six dropdowns and the letterhead took half the screen before any number). */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.periods}>
          {PERIODS.map(([k, l]) => (
            <TouchableOpacity key={k} onPress={() => { tap(); setPeriod(k); }} style={[s.period, period === k && s.periodOn]}
              accessibilityRole="radio" accessibilityState={{ selected: period === k }}>
              <Text style={[s.periodText, period === k && s.periodTextOn]}>{l}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <View style={s.filterRow}>
          <TouchableOpacity onPress={() => { tap(); setFiltersOpen(true); }} style={[s.filterBtn, active.length > 0 && s.filterBtnOn]} accessibilityRole="button" accessibilityLabel="Filters">
            <SlidersHorizontal size={15} color={active.length ? '#fff' : R.ink} strokeWidth={2.4} />
            <Text style={[s.filterBtnText, active.length > 0 && { color: '#fff' }]}>{active.length ? `Filters · ${active.length}` : 'Filter'}</Text>
          </TouchableOpacity>
          {active.map((f) => (
            <TouchableOpacity key={f.key} onPress={() => { tap(); f.clear(); }} style={s.activeChip} accessibilityRole="button" accessibilityLabel={`Remove ${f.label}`}>
              {f.face ? <Face kind={f.face} name={f.label} image={f.image} size={18} /> : null}
              <Text style={s.activeText} numberOfLines={1}>{f.label}</Text>
              <X size={13} color={R.sub} strokeWidth={2.6} />
            </TouchableOpacity>
          ))}
          <Text style={s.rangeText} numberOfLines={1}>{rangeText(start, end)}</Text>
        </View>

        {focus && sum ? <FocusCard focus={focus} rows={rows} /> : null}

        {q.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={110} radius={4} /><SkeletonBlock height={260} radius={4} /></View>
        ) : q.isError ? (
          <View style={{ alignItems: 'center' }}>
            <EmptyState title="Couldn’t load the report" subtitle="Check the connection and try again." />
            <TouchableOpacity style={s.retry} onPress={() => { tap(); q.refetch(); }}><Text style={s.retryText}>Try again</Text></TouchableOpacity>
          </View>
        ) : sum ? (
          <>
            <View style={s.summary}>
              <View style={s.hero}>
                <Ring pct={sum.pct_on_time} color={okColor(sum.pct_on_time)} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.heroLabel}>On time</Text>
                  <Text style={s.heroText}>{sum.measured ? `${sum.on_time} of ${sum.measured} finished trips reached on time` : 'No finished trips yet'}</Text>
                  {road ? <Text style={s.heroSub}>{`${road} still on the road`}</Text> : null}
                </View>
              </View>
              {/* With one driver / truck / customer picked, their card above already says these. */}
              {focus ? null : <View style={s.figures}>
                <Figure label="Trips" value={String(sum.legs)} />
                <Figure label="Late" value={String(sum.late)} sub={sum.pct_late != null ? `${Math.round(sum.pct_late)}%` : undefined} color={sum.late ? R.late : R.ok} />
                <Figure label="Avg late" value={short(sum.avg_late_min)} />
                <Figure label="Worst" value={sum.worst ? short(sum.worst.delay_min) : '—'} sub={sum.worst?.trip_ref ?? undefined} color={sum.worst ? R.late : undefined} last />
              </View>}
              <OnTimeBar onTime={sum.on_time} late={sum.late} road={road} none={sum.legs - sum.measured - road} />
            </View>

            {/* How to look at it first, then the sheet (it used to sit under the table). */}
            <View style={{ gap: 8 }}>
              <SheetTabs<Tab>
                value={tab}
                onChange={setTab}
                tabs={[['trips', 'Trips', rows.length], ['driver', 'By driver', d?.groups.driver.length], ['vehicle', 'By truck', d?.groups.vehicle.length], ['route', 'By route', d?.groups.route.length], ['customer', 'By customer', d?.groups.customer.length]]}
              />
              {tab === 'trips' ? (
                <Sheet cols={tripCols} rows={rows} keyOf={(r) => `${r.trip_id}-${r.leg}`} onRow={(r) => router.push({ pathname: '/trip-details', params: { id: r.trip_id } })} footer={rows.length ? tripFooter : undefined} empty="No trips in this period. Change the period or a filter." />
              ) : (
                <Sheet cols={groupCols} rows={groups} keyOf={(g) => g.key} onRow={drill} empty="No trips in this period." />
              )}
            </View>
            <Text style={s.note}>{`Late = over ${sum.grace_min} min past the TT`}</Text>
          </>
        ) : null}
      </ScrollView>

      <View style={[s.bar, { paddingBottom: 10 + insets.bottom }]}>
        <XlsxMark size={30} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.file} numberOfLines={1}>{`delay-report_${start}${start === end ? '' : `_${end}`}.xlsx`}</Text>
          <Text style={s.fileSub} numberOfLines={1}>Trips + By driver, truck, route, customer · filters on</Text>
        </View>
        <TouchableOpacity style={[s.dl, !rows.length && { opacity: 0.45 }]} disabled={!rows.length} onPress={download} accessibilityRole="button" accessibilityLabel="Preview and download Excel">
          <Download size={16} color="#fff" strokeWidth={2.6} />
          <Text style={s.dlText}>Download</Text>
        </TouchableOpacity>
      </View>
      <ReportPreview visible={preview} title={'Delay report'} sub={rangeText(start, end)} queryKey={['export', '/reports/delays/transit/export', query as Record<string, string>]}
        load={() => reportsApi.exportPreview('/reports/delays/transit/export', query as Record<string, string> as Record<string, string | undefined>)} onDownload={makeFile} onClose={() => setPreview(false)} />
      <AppModal visible={filtersOpen} onClose={() => setFiltersOpen(false)} type="bottom-sheet" title="Filter">
        <FilterGrid>
          <Dropdown label="Show" value={show} onChange={setShow} options={[{ value: '', label: 'All trips' }, { value: 'late', label: 'Only late' }, { value: 'own', label: 'Own trucks' }, { value: 'hired', label: 'Hired trucks' }]} placeholder="All trips" />
          <Dropdown face="customer" label="Customer" value={customer} onChange={setCustomer} options={opts(d?.options.customers, 'All customers', true)} placeholder="All customers" />
          <Dropdown face="driver" label="Driver" value={driver} onChange={setDriver} options={opts(d?.options.drivers, 'All drivers')} placeholder="All drivers" />
          <Dropdown face="truck" label="Truck" value={truck} onChange={setTruck} options={opts(d?.options.vehicles, 'All trucks')} placeholder="All trucks" />
          <Dropdown label="Route" value={route} onChange={setRoute} options={opts(d?.options.routes, 'All routes')} placeholder="All routes" />
        </FilterGrid>
        <TouchableOpacity style={s.applyBtn} onPress={() => { tap(); setFiltersOpen(false); }} accessibilityRole="button">
          <Text style={s.applyText}>{sum ? `Show ${sum.legs} trip${sum.legs === 1 ? '' : 's'}` : 'Show'}</Text>
        </TouchableOpacity>
      </AppModal>
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

interface Focus { kind: FaceKind; name: string; image: string | null }

/**
 * One driver / truck / customer for the period, read at a glance: their face, how many days and
 * trips were late, by how much on average and at worst, and the reason given most.
 */
function FocusCard({ focus, rows }: { focus: Focus; rows: TransitRow[] }) {
  const late = rows.filter((r) => r.status === 'late');
  const days = new Set(late.map((r) => r.date)).size;
  const allDays = new Set(rows.map((r) => r.date)).size;
  const avg = late.length ? Math.round(late.reduce((n, r) => n + (r.delay_min ?? 0), 0) / late.length) : null;
  const worst = late.reduce<TransitRow | null>((w, r) => (!w || (r.delay_min ?? 0) > (w.delay_min ?? 0) ? r : w), null);
  const reasons = new Map<string, number>();
  for (const r of late) { const k = r.reason ?? 'none'; reasons.set(k, (reasons.get(k) ?? 0) + 1); }
  const top = [...reasons.entries()].sort((a, b) => b[1] - a[1])[0];
  const topText = top ? (top[0] === 'none' ? `${top[1]} with no reason` : `${REASON[top[0]] ?? top[0]} · ${top[1]}`) : null;
  return (
    <View style={s.focus} accessibilityLabel={`${focus.name}: late on ${days} of ${allDays} days, ${late.length} late trips`}>
      <View style={s.focusTop}>
        <Face kind={focus.kind} name={focus.name} image={focus.image} size={44} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.focusName} numberOfLines={1}>{focus.name}</Text>
          <Text style={s.focusSub} numberOfLines={1}>{`${rows.length} trip${rows.length === 1 ? '' : 's'} · ${allDays} day${allDays === 1 ? '' : 's'}`}</Text>
        </View>
      </View>
      <View style={s.focusStats}>
        <FocusStat value={`${days}`} label={`day${days === 1 ? '' : 's'} late`} color={days ? R.late : R.ok} />
        <FocusStat value={`${late.length}`} label={`late trip${late.length === 1 ? '' : 's'}`} color={late.length ? R.late : R.ok} />
        <FocusStat value={avg != null ? `+${short(avg)}` : '—'} label="avg late" />
        <FocusStat value={worst ? `+${short(worst.delay_min)}` : '—'} label="worst" color={worst ? R.late : undefined} />
      </View>
      {topText ? <Text style={s.focusReason} numberOfLines={1}>{`Main reason: ${topText}`}</Text> : null}
    </View>
  );
}

function FocusStat({ value, label, color }: { value: string; label: string; color?: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={[s.focusValue, color ? { color } : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Text>
      <Text style={s.focusLabel}>{label}</Text>
    </View>
  );
}

function Figure({ label, value, sub, color, last }: { label: string; value: string; sub?: string; color?: string; last?: boolean }) {
  return (
    <View style={[s.fig, last && { borderRightWidth: 0 }]}>
      <Text style={s.figLabel}>{label}</Text>
      <Text style={[s.figValue, color ? { color } : null]} numberOfLines={1}>{value}</Text>
      {sub ? <Text style={s.figSub} numberOfLines={1}>{sub}</Text> : null}
    </View>
  );
}

/** 78 → "1h 18m", for the summary figures. */
const short = (m: number | null | undefined) => (m == null ? '—' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`);

const timeOf = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

const s = StyleSheet.create({
  periods: { gap: 6, paddingVertical: 2 },
  period: { height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E9E9EC', justifyContent: 'center' },
  periodOn: { backgroundColor: R.ink, borderColor: R.ink },
  periodText: { fontSize: 13.5, fontWeight: '700', color: R.ink },
  periodTextOn: { color: '#fff' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  filterBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E9E9EC' },
  filterBtnOn: { backgroundColor: R.ink, borderColor: R.ink },
  filterBtnText: { fontSize: 13, fontWeight: '800', color: R.ink },
  activeChip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingLeft: 6, paddingRight: 10, borderRadius: 10, backgroundColor: '#EEF1F6', maxWidth: 200 },
  activeText: { flexShrink: 1, fontSize: 13, fontWeight: '700', color: R.ink },
  rangeText: { marginLeft: 'auto', fontSize: 12.5, fontWeight: '600', color: R.sub },
  applyBtn: { marginTop: 14, marginBottom: 8, height: 50, borderRadius: 14, backgroundColor: R.ink, alignItems: 'center', justifyContent: 'center' },
  applyText: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
  focus: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#E9E9EC', padding: 14, gap: 12 },
  focusTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  focusName: { fontSize: 17, fontWeight: '800', color: R.ink },
  focusSub: { fontSize: 13, fontWeight: '600', color: R.sub, marginTop: 1 },
  focusStats: { flexDirection: 'row', backgroundColor: '#F6F6F7', borderRadius: 12, paddingVertical: 10 },
  focusValue: { fontSize: 19, fontWeight: '800', color: R.ink, ...MONO },
  focusLabel: { fontSize: 11.5, fontWeight: '700', color: R.sub, marginTop: 1 },
  focusReason: { fontSize: 13, fontWeight: '700', color: R.warn },
  page: { flex: 1, backgroundColor: R.page },
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 12 },
  summary: { backgroundColor: R.paper, borderWidth: 0, borderRadius: 16, padding: 12, gap: 12 },
  figures: { flexDirection: 'row', paddingTop: 10, borderTopWidth: 1, borderTopColor: R.grid },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroLabel: { fontSize: 10.5, fontWeight: '900', color: R.faint },
  heroText: { fontSize: 14, fontWeight: '700', color: R.ink, lineHeight: 19 },
  heroSub: { fontSize: 12, fontWeight: '700', color: R.road },
  whoRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  fig: { flex: 1, paddingHorizontal: 6, borderRightWidth: 1, borderRightColor: R.grid, gap: 1 },
  figLabel: { fontSize: 9.5, fontWeight: '800', color: R.faint },
  figValue: { fontSize: 17, fontWeight: '900', color: R.ink, ...MONO },
  figSub: { fontSize: 11, fontWeight: '700', color: R.sub, ...MONO },
  retry: { backgroundColor: R.ink, borderRadius: 8, paddingHorizontal: 18, paddingVertical: 10 },
  retryText: { color: '#fff', fontWeight: '800' },
  note: { fontSize: 11.5, color: R.sub },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 10, backgroundColor: R.paper, borderTopWidth: 1, borderTopColor: R.gridStrong },
  file: { fontSize: 13, fontWeight: '800', color: R.ink, ...MONO },
  fileSub: { fontSize: 11, color: R.sub, fontWeight: '600' },
  dl: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: R.xl, borderRadius: 8, paddingHorizontal: 16, paddingVertical: 11 },
  dlText: { color: '#fff', fontSize: 14, fontWeight: '900' },
});
