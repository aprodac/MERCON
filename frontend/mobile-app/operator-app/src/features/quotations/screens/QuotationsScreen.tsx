/**
 * Operator Commercial Quotations — rate and lane lookup.
 *
 * Companies first (logo, Monthly / Extra split, truck sizes, price range,
 * expiring and missing-pay warnings). Searching there also finds routes across
 * every company. Tap a company for its quotations: as a list grouped by
 * starting city, or "By route" — one card per route with a price per truck
 * size. Status pills, a Filters sheet (operation, line type, truck, rate
 * basis, needs attention, created by, sort) and removable filter chips work
 * on both levels. A "Needs attention" strip on the companies page jumps to
 * expiring, unpriced-driver and unused rates. Pinned and recently opened
 * companies come first (long-press a company, or the pin in its header).
 * A company's shown rates go out as a PDF rate sheet. + adds one; the scale
 * icon opens the rate finder; ⋯ opens More — PDF / Excel export of one company
 * or every company, and Remove driver payouts under Manage.
 *
 * Select several (TestFlight: bulk select, filter and delete): "Select" beside the
 * count, or long-press a quotation. Tick rows one by one, a whole "From <city>"
 * group by its header box, or every quotation the search and filters leave with
 * "All". The bar above the tab bar then sets them active / not active, sends them
 * as one PDF, or deletes them — ones a trip uses are never deleted from the phone;
 * the bar offers to set those not active instead.
 */
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, RefreshControl, SectionList, Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, ChevronRight, CircleAlert, Clock, FileText, LayoutList, Moon, Pin, Power, Rows3, SlidersHorizontal, Tag, Trash2, X } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { formatQuotationRef, lineTypeLabel } from '@mercon/shared-types';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { EmptyState, ErrorState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { FilterChips } from '@/components/FilterChips';
import { ListSearch, listPage } from '@/components/ListSearch';
import { SELECTING_LIST_PADDING, SelectBox, SelectionBar, SelectToggle, useSelection } from '@/components/Selection';
import { niceName } from '@/features/trips/create/components/ui';
import {
  CompanyLogo, OPERATION_TONE, QuotationFilterSheet, QuotationRow, QuotationsHeader, QuotationsMoreSheet, RemovePayoutsSheet, RoutePriceCard, SORT_OPTIONS,
  groupByRoute, lineTypeIcon, truckOrder, type FilterOption,
} from '../components';
import { useCompanyShortcuts, useQuotations } from '../hooks';
import { quotationsApi } from '../api/quotationsApi';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { ATTENTION_LABEL, filterCount, matchesFilters, matchesStatus, needsAttention, routeText, sortQuotations } from '../services/quotationsService';
import { shareQuotationPdf } from '../services/quotationPdf';
import { EMPTY_QUOTATION_FILTERS, type QuotationFilters, type QuotationListItem, type QuotationSortOption, type QuotationStatusFilter } from '../types';

const INK = '#3E3C3D';
const MUTED = '#6B6B76';

type View_ = 'list' | 'route';

interface CompanySummary {
  id: string;
  name: string;
  logo: string | null;
  total: number;
  active: number;
  monthly: number;
  extra: number;
  trucks: string[];
  /** Per-trip price range (or per-month when the company has only monthly rates). */
  min: number;
  max: number;
  perMonth: boolean;
  expiring: number;
  noPay: number;
}

function summarise(list: QuotationListItem[]): CompanySummary[] {
  const map = new Map<string, CompanySummary & { trip: number[]; month: number[] }>();
  for (const q of list) {
    const c = map.get(q.customerId) ?? {
      id: q.customerId, name: q.customerName, logo: q.customerLogo, total: 0, active: 0, monthly: 0, extra: 0,
      trucks: [], min: 0, max: 0, perMonth: false, expiring: 0, noPay: 0, trip: [], month: [],
    };
    c.total += 1;
    if (q.validityStatus === 'Active') c.active += 1;
    if (q.operationKey === 'Monthly') c.monthly += 1; else c.extra += 1;
    if (!c.trucks.includes(q.vehicleClass)) c.trucks.push(q.vehicleClass);
    if (q.expiringSoon) c.expiring += 1;
    if (q.driverPayout === null && q.validityStatus === 'Active') c.noPay += 1;
    (q.isMonthly ? c.month : c.trip).push(q.rate);
    c.logo = c.logo ?? q.customerLogo;
    map.set(q.customerId, c);
  }
  return [...map.values()].map(({ trip, month, ...c }) => {
    const prices = trip.length ? trip : month;
    return { ...c, trucks: c.trucks.sort((a, b) => truckOrder(a) - truckOrder(b)), min: Math.min(...prices), max: Math.max(...prices), perMonth: !trip.length };
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

const money = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });

type CompanyListItem = { kind: 'company'; company: CompanySummary } | { kind: 'heading'; title: string } | { kind: 'quote'; q: QuotationListItem };

export default function QuotationsScreen() {
  const router = useRouter();
  const { quotations, loading, error, refresh, isRefreshing } = useQuotations();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<QuotationStatusFilter>('all');
  const [filters, setFilters] = useState<QuotationFilters>(EMPTY_QUOTATION_FILTERS);
  const [sort, setSort] = useState<QuotationSortOption>('route');
  const [view, setView] = useState<View_>('list');
  const [sheet, setSheet] = useState(false);
  const [payoutSheet, setPayoutSheet] = useState(false);
  const [moreSheet, setMoreSheet] = useState(false);
  /** The company whose quotations are open; null = the list of companies. */
  const [customerId, setCustomerId] = useState<string | null>(null);

  const needle = query.trim().toLowerCase();
  const first = loading && quotations.length === 0;
  const open = (id: string) => router.push({ pathname: '/quotation-details', params: { id } });
  const { pinned, recent, togglePin, markOpened } = useCompanyShortcuts();
  const [pdfBusy, setPdfBusy] = useState(false);
  const pick = (id: string | null) => {
    Haptics.selectionAsync().catch(() => {});
    if (id) markOpened(id);
    sel.stop();
    setCustomerId(id);
    setQuery('');
  };
  const pinToggle = (id: string) => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); togglePin(id); };
  /** A PDF rate sheet of exactly the rates on screen (search, pills and filters applied). */
  const sendPdf = async (cid: string, name: string, ids: string[]) => {
    if (pdfBusy || ids.length === 0) return;
    setPdfBusy(true);
    try {
      await shareQuotationPdf({ customerId: cid, ids }, `rates-${name}`);
    } catch (e) {
      Alert.alert('Could not send the PDF', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setPdfBusy(false);
    }
  };

  /** The open company's quotations, or every one. */
  const scope = useMemo(() => (customerId ? quotations.filter((q) => q.customerId === customerId) : quotations), [quotations, customerId]);
  const companyAll = useMemo(() => (customerId ? summarise(scope)[0] ?? null : null), [scope, customerId]);

  // Inside a company the search narrows its routes; on the companies page it is handled below.
  const searched = useMemo(
    () => (customerId && needle ? scope.filter((q) => routeText(q).includes(needle) || (formatQuotationRef(q.quotationNumber) ?? '').toLowerCase().includes(needle)) : scope),
    [scope, customerId, needle],
  );
  const filtered = useMemo(() => searched.filter((q) => matchesStatus(q, status) && matchesFilters(q, filters)), [searched, status, filters]);
  const sorted = useMemo(() => sortQuotations(filtered, sort), [filtered, sort]);

  /* ── Select several (one company's list) ── */
  const visibleIds = useMemo(() => (customerId ? sorted.map((q) => q.id) : []), [customerId, sorted]);
  const sel = useSelection(visibleIds);
  const [busy, setBusy] = useState(false);
  const pickedQs = useMemo(() => { const on = new Set(sel.ids); return sorted.filter((q) => on.has(q.id)); }, [sel.ids, sorted]);
  const startSelecting = (firstId?: string) => { setView('list'); sel.start(firstId); };
  const plural = (n: number) => `${n} ${n === 1 ? 'quotation' : 'quotations'}`;
  const finish = () => { sel.stop(); refresh(); };

  const setActivePicked = async (active: boolean, list = pickedQs) => {
    const ids = list.filter((q) => q.isActive !== active).map((q) => q.id);
    if (!ids.length) { finish(); return; }
    setBusy(true);
    try {
      const failed = await quotationsApi.setActive(ids, active);
      if (failed.length) Alert.alert(`Changed ${ids.length - failed.length} of ${ids.length}`, 'Some could not be changed. Pull down to refresh and try again.');
      finish();
    } finally {
      setBusy(false);
    }
  };
  const statusPicked = () => {
    const on = pickedQs.filter((q) => q.isActive).length;
    const off = pickedQs.length - on;
    Alert.alert(`Status of ${plural(pickedQs.length)}`, `${on} active · ${off} not active now`, [
      { text: `Set active${off ? ` (${off})` : ''}`, onPress: () => setActivePicked(true) },
      { text: `Set not active${on ? ` (${on})` : ''}`, onPress: () => setActivePicked(false) },
      { text: 'Back', style: 'cancel' },
    ]);
  };
  const pdfPicked = () => {
    if (!customerId) return;
    sendPdf(customerId, companyAll?.name ?? 'customer', pickedQs.map((q) => q.id));
  };
  const deletePicked = () => {
    // A quotation a trip used is refused by the API (409) — split them out first and say so.
    const used = pickedQs.filter((q) => q.tripCount > 0);
    const free = pickedQs.filter((q) => q.tripCount === 0);
    const remove = async () => {
      setBusy(true);
      try {
        // The trip counts can be a moment old: anything the API still finds in use is kept, the rest deleted.
        const r = free.length ? await quotationsApi.bulkDeleteUnused(free.map((q) => q.id)) : { deleted: 0, used: [] };
        finish();
        if (r.used.length) Alert.alert(`Kept ${r.used.length}`, `${r.used.length === 1 ? 'It was' : 'They were'} just used by a trip. Set ${r.used.length === 1 ? 'it' : 'them'} not active instead, or delete on the web.`);
      } catch (e) {
        Alert.alert('Not deleted', getApiErrorMessage(e));
      } finally {
        setBusy(false);
      }
    };
    if (!used.length) {
      Alert.alert(`Delete ${plural(free.length)}?`, 'This cannot be undone.', [
        { text: 'Keep', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: remove },
      ]);
      return;
    }
    const usedActive = used.filter((q) => q.isActive);
    const buttons: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [];
    if (free.length) buttons.push({ text: `Delete the other ${free.length}`, style: 'destructive', onPress: remove });
    if (usedActive.length) buttons.push({ text: `Set ${usedActive.length} not active`, onPress: () => setActivePicked(false, usedActive) });
    buttons.push({ text: 'Back', style: 'cancel' });
    Alert.alert(
      `${used.length} of ${pickedQs.length} used by trips`,
      `${used.length === 1 ? 'It keeps' : 'They keep'} the price on past trips, so ${used.length === 1 ? 'it is' : 'they are'} not deleted from the phone. Set ${used.length === 1 ? 'it' : 'them'} not active to stop offering ${used.length === 1 ? 'it' : 'them'}.`,
      buttons,
    );
  };

  // Status pills count within the search and the sheet's filters.
  const counts = useMemo(() => {
    const base = searched.filter((q) => matchesFilters(q, filters));
    return {
      all: base.length,
      active: base.filter((q) => matchesStatus(q, 'active')).length,
      expiring: base.filter((q) => q.expiringSoon).length,
      inactive: base.filter((q) => matchesStatus(q, 'inactive')).length,
    };
  }, [searched, filters]);

  // The sheet's choices, with how many quotations each has (within the status pill).
  const sheetOptions = useMemo(() => {
    const base = searched.filter((q) => matchesStatus(q, status));
    const tally = (key: (q: QuotationListItem) => string) => {
      const m = new Map<string, number>();
      base.forEach((q) => m.set(key(q), (m.get(key(q)) ?? 0) + 1));
      return m;
    };
    const op = tally((q) => q.operationKey);
    const lt = tally((q) => q.lineTypeKey);
    const tr = tally((q) => q.vehicleClass);
    const ba = tally((q) => (q.isMonthly ? 'PER_MONTH' : 'PER_TRIP'));
    const cr = tally((q) => q.createdByName ?? '');
    const at = new Map(['expiring', 'nopay', 'unused'].map((a) => [a, base.filter((q) => needsAttention(q, a)).length]));
    const keep = (picked: string[], m: Map<string, number>) => [...new Set([...m.keys(), ...picked])];
    return {
      operation: keep(filters.operation, op).sort().reverse().map((v) => ({ value: v, label: v, count: op.get(v) ?? 0 })),
      lineType: keep(filters.lineType, lt).sort().map((v) => ({ value: v, label: lineTypeLabel(v) || v, count: lt.get(v) ?? 0, Icon: lineTypeIcon(v) })),
      truck: keep(filters.truck, tr).sort((a, b) => truckOrder(a) - truckOrder(b) || a.localeCompare(b)).map((v) => ({ value: v, label: v, count: tr.get(v) ?? 0 })),
      basis: keep(filters.basis, ba).sort().reverse().map((v) => ({ value: v, label: v === 'PER_MONTH' ? 'Per month' : 'Per trip', count: ba.get(v) ?? 0 })),
      creator: keep(filters.creator, cr).sort((a, b) => (cr.get(b) ?? 0) - (cr.get(a) ?? 0)).map((v) => ({ value: v, label: v ? niceName(v) : 'Not recorded', count: cr.get(v) ?? 0 })),
      attention: [...at.entries()].filter(([a, n]) => n > 0 || filters.attention.includes(a)).map(([a, n]) => ({ value: a, label: ATTENTION_LABEL[a], count: n })),
    } satisfies Record<keyof QuotationFilters, FilterOption[]>;
  }, [searched, status, filters]);

  /** "Needs attention" counts over every quotation (pills and filters ignored). */
  const attention = useMemo(
    () => (['expiring', 'nopay', 'unused'] as const).map((a) => [a, quotations.filter((q) => needsAttention(q, a)).length] as const),
    [quotations],
  );

  /* ── Companies page ── */
  const companies = useMemo(() => summarise(filtered), [filtered]);
  const companyItems = useMemo<CompanyListItem[]>(() => {
    if (customerId) return [];
    const byName = companies.filter((c) => !needle || c.name.toLowerCase().includes(needle));
    const items: CompanyListItem[] = [];
    // Pinned first, then the last few opened, then everyone else (most quotations first).
    const pinnedCos = pinned.map((id) => byName.find((c) => c.id === id)).filter((c): c is CompanySummary => !!c);
    const recentCos = needle ? [] : recent.filter((id) => !pinned.includes(id)).map((id) => byName.find((c) => c.id === id)).filter((c): c is CompanySummary => !!c);
    const rest = byName.filter((c) => !pinnedCos.includes(c) && !recentCos.includes(c));
    const section = (title: string, list: CompanySummary[]) => {
      if (!list.length) return;
      if (pinnedCos.length + recentCos.length > 0 && !needle) items.push({ kind: 'heading', title });
      list.forEach((c) => items.push({ kind: 'company', company: c }));
    };
    section('Pinned', pinnedCos);
    section('Recently opened', recentCos);
    section('All companies', rest);
    if (needle) {
      // A route search: every company's quotations that go through the place typed.
      const routes = sortQuotations(filtered.filter((q) => routeText(q).includes(needle)), sort);
      if (routes.length) {
        items.push({ kind: 'heading', title: `${routes.length} ${routes.length === 1 ? 'route' : 'routes'} matching “${query.trim()}”` });
        routes.slice(0, 60).forEach((q) => items.push({ kind: 'quote', q }));
      }
    }
    return items;
  }, [customerId, companies, filtered, needle, query, sort, pinned, recent]);

  /* ── One company's page ── */
  const sections = useMemo(() => {
    if (!sorted.length) return [];
    if (sort !== 'route') return [{ title: '', data: sorted }];
    const map = new Map<string, QuotationListItem[]>();
    sorted.forEach((q) => {
      const city = niceName(q.firstStop);
      map.set(city, [...(map.get(city) ?? []), q]);
    });
    return [...map.entries()].map(([title, data]) => ({ title, data }));
  }, [sorted, sort]);
  const routeGroups = useMemo(() => groupByRoute(sorted), [sorted]);

  /* ── Header pieces ── */
  const nFilters = filterCount(filters);
  const chips = (
    <FilterChips<QuotationStatusFilter>
      value={status}
      onChange={setStatus}
      items={[
        { key: 'all', label: 'All', count: first ? '–' : counts.all },
        { key: 'active', label: 'Active', dot: '#1F9D55', count: first ? '–' : counts.active },
        ...(counts.expiring > 0 || status === 'expiring' ? [{ key: 'expiring' as const, label: 'Expiring soon', dot: '#F79009', count: counts.expiring }] : []),
        { key: 'inactive', label: 'Not active', dot: '#9898A4', count: first ? '–' : counts.inactive },
      ]}
    />
  );
  const removeFilter = (field: keyof QuotationFilters, value: string) => setFilters((f) => ({ ...f, [field]: f[field].filter((v) => v !== value) }));
  const labelOf = (field: keyof QuotationFilters, value: string) => sheetOptions[field].find((o) => o.value === value)?.label ?? value;
  const activeChips = (nFilters > 0 || sort !== 'route') ? (
    <View style={s.activeRow}>
      {(Object.keys(filters) as (keyof QuotationFilters)[]).flatMap((field) => filters[field].map((v) => (
        <TouchableOpacity key={`${field}:${v}`} style={s.activeChip} onPress={() => removeFilter(field, v)} accessibilityLabel={`Remove filter ${labelOf(field, v)}`}>
          <Text style={s.activeText}>{labelOf(field, v)}</Text>
          <X size={13} color={INK} strokeWidth={2.4} />
        </TouchableOpacity>
      )))}
      {sort !== 'route' ? (
        <TouchableOpacity style={[s.activeChip, s.sortChip]} onPress={() => setSort('route')} accessibilityLabel="Reset sort">
          <Text style={s.activeText}>{SORT_OPTIONS.find((o) => o.value === sort)?.label}</Text>
          <X size={13} color={INK} strokeWidth={2.4} />
        </TouchableOpacity>
      ) : null}
      {nFilters > 1 ? (
        <TouchableOpacity onPress={() => setFilters(EMPTY_QUOTATION_FILTERS)} hitSlop={6}>
          <Text style={s.clearAll}>Clear all</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  ) : null;
  const searchRow = (
    <View style={s.searchRow}>
      <View style={{ flex: 1 }}>
        <ListSearch value={query} onChangeText={setQuery} placeholder={customerId ? 'Search route, place or truck' : 'Search company or place'} />
      </View>
      <TouchableOpacity style={[s.filterBtn, nFilters > 0 && s.filterBtnOn]} onPress={() => setSheet(true)} accessibilityRole="button" accessibilityLabel={`Filters${nFilters ? `, ${nFilters} on` : ''}`}>
        <SlidersHorizontal size={18} color={nFilters > 0 ? Colors.white : INK} strokeWidth={2.3} />
        {nFilters > 0 ? <View style={s.filterBadge}><Text style={s.filterBadgeText}>{nFilters}</Text></View> : null}
      </TouchableOpacity>
    </View>
  );
  const sheetEl = (
    <QuotationFilterSheet
      visible={sheet}
      onClose={() => setSheet(false)}
      filters={filters}
      sort={sort}
      onApply={(f, so) => { setFilters(f); setSort(so); }}
      options={sheetOptions}
      countFor={(f) => searched.filter((q) => matchesStatus(q, status) && matchesFilters(q, f)).length}
    />
  );
  const payoutSheetEl = (
    <RemovePayoutsSheet visible={payoutSheet} onClose={() => setPayoutSheet(false)} quotations={quotations} customerId={customerId} onDone={() => refresh()} />
  );
  const moreSheetEl = (
    <QuotationsMoreSheet
      visible={moreSheet}
      onClose={() => setMoreSheet(false)}
      company={customerId ? { id: customerId, name: niceName(companyAll?.name ?? 'customer'), ids: sorted.map((q) => q.id), total: scope.length } : null}
      allCompanies={new Set(quotations.map((q) => q.customerId)).size}
      allQuotations={quotations.length}
      onRemovePayouts={() => setPayoutSheet(true)}
    />
  );
  const refreshControl = <RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor={Colors.primary} />;

  if (error && quotations.length === 0) {
    return (
      <SafeAreaView style={listPage.page} edges={['top']}>
        <QuotationsHeader onAddPress={() => router.push('/quotation-edit')} onFinderPress={() => router.push('/rate-finder')} />
        <ErrorState message={error} onRetry={() => refresh()} className="flex-1" />
      </SafeAreaView>
    );
  }

  /* ── One company ── */
  if (customerId) {
    const c = companyAll;
    const header = (
      <View style={listPage.header}>
        {chips}
        <View style={s.picked}>
          <TouchableOpacity style={s.backBtn} onPress={() => pick(null)} accessibilityLabel="All companies" hitSlop={8}>
            <ArrowLeft size={18} color={INK} strokeWidth={2.4} />
          </TouchableOpacity>
          <CompanyLogo name={c?.name ?? ''} uri={c?.logo ?? null} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.name} numberOfLines={1}>{niceName(c?.name ?? '')}</Text>
            <Text style={s.sub} numberOfLines={1}>{c ? `${c.total} ${c.total === 1 ? 'quotation' : 'quotations'}  ·  ${c.active} active` : ''}</Text>
          </View>
          <TouchableOpacity style={[s.backBtn, pinned.includes(customerId) && s.pinOn]} onPress={() => pinToggle(customerId)} accessibilityLabel={pinned.includes(customerId) ? 'Unpin company' : 'Pin company'} accessibilityState={{ selected: pinned.includes(customerId) }} hitSlop={6}>
            <Pin size={16} color={pinned.includes(customerId) ? Colors.white : INK} strokeWidth={2.4} />
          </TouchableOpacity>
          <TouchableOpacity style={s.backBtn} onPress={() => router.push({ pathname: '/customer-details', params: { id: customerId } })} accessibilityLabel="Open customer" hitSlop={8}>
            <ChevronRight size={18} color={INK} strokeWidth={2.4} />
          </TouchableOpacity>
        </View>
        {searchRow}
        {activeChips}
        {sorted.length > 0 && !sel.selecting ? (
          <TouchableOpacity style={s.pdfBtn} activeOpacity={0.8} disabled={pdfBusy} onPress={() => sendPdf(customerId, c?.name ?? 'customer', sorted.map((q) => q.id))} accessibilityRole="button">
            {pdfBusy ? <ActivityIndicator size="small" color={INK} /> : <FileText size={16} color={INK} strokeWidth={2.3} />}
            <Text style={s.pdfText}>Send {sorted.length === scope.length ? 'all' : 'these'} {sorted.length} {sorted.length === 1 ? 'rate' : 'rates'} as PDF</Text>
          </TouchableOpacity>
        ) : null}
        <View style={s.countRow}>
          <Text style={listPage.count}>
            {view === 'route' ? `${routeGroups.length} ${routeGroups.length === 1 ? 'route' : 'routes'}  ·  ` : ''}{sorted.length} {sorted.length === 1 ? 'quotation' : 'quotations'}
          </Text>
          <View style={{ flex: 1 }} />
          {sorted.length ? <SelectToggle selecting={sel.selecting} onPress={() => (sel.selecting ? sel.stop() : startSelecting())} /> : null}
          <View style={s.toggle}>
            {([['list', LayoutList, 'List'], ['route', Rows3, 'By route']] as const).map(([key, Icon, label]) => (
              <TouchableOpacity key={key} style={[s.toggleBtn, view === key && s.toggleOn]} onPress={() => { Haptics.selectionAsync().catch(() => {}); if (key === 'route') sel.stop(); setView(key); }} accessibilityRole="button" accessibilityState={{ selected: view === key }}>
                <Icon size={14} color={view === key ? INK : MUTED} strokeWidth={2.3} />
                <Text style={[s.toggleText, view === key && { color: INK }]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    );
    const empty = <EmptyState title="No quotations match" subtitle="Try another search or clear the filters." Icon={Tag} className="mt-8" />;

    return (
      <SafeAreaView style={listPage.page} edges={['top']}>
        <QuotationsHeader onAddPress={() => router.push({ pathname: '/quotation-edit', params: { customerId } })} onFinderPress={() => router.push('/rate-finder')} onMorePress={() => setMoreSheet(true)} />
        {view === 'route' ? (
          <FlatList
            key="routes"
            data={routeGroups}
            keyExtractor={(g) => g.key}
            contentContainerStyle={listPage.list}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
            refreshControl={refreshControl}
            ListHeaderComponent={header}
            renderItem={({ item }) => <RoutePriceCard group={item} onOpen={open} onAddTruck={(g) => router.push({ pathname: '/quotation-edit', params: { copyFrom: g.quotations[0].id, addTruck: [...new Set(g.quotations.map((q) => q.vehicleClass))].join(',') } })} />}
            ListEmptyComponent={empty}
          />
        ) : (
          <SectionList
            key="list"
            sections={sections}
            extraData={sel.ids}
            keyExtractor={(item) => item.id}
            contentContainerStyle={[listPage.list, sel.selecting && { paddingBottom: SELECTING_LIST_PADDING }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            stickySectionHeadersEnabled
            ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
            refreshControl={refreshControl}
            ListHeaderComponent={header}
            renderSectionHeader={({ section }) => {
              if (!section.title) return null;
              const ids = section.data.map((q) => q.id);
              const n = ids.filter((id) => sel.has(id)).length;
              const inner = (
                <>
                  {sel.selecting ? <SelectBox on={n === ids.length} partial={n > 0 && n < ids.length} size={20} /> : null}
                  <Text style={s.sectionTitle}>From {section.title}</Text>
                  <Text style={s.sectionCount}>{sel.selecting && n ? `${n}/${ids.length}` : section.data.length}</Text>
                </>
              );
              return sel.selecting ? (
                <TouchableOpacity style={s.section} activeOpacity={0.7} onPress={() => sel.toggleMany(ids)} accessibilityRole="checkbox" accessibilityState={{ checked: n === ids.length ? true : n ? 'mixed' : false }} accessibilityLabel={`Select all from ${section.title}`}>
                  {inner}
                </TouchableOpacity>
              ) : <View style={s.section}>{inner}</View>;
            }}
            renderItem={({ item }) => (
              <QuotationRow quotation={item} hideCustomer selected={sel.selecting ? sel.has(item.id) : undefined}
                onPress={() => (sel.selecting ? sel.toggle(item.id) : open(item.id))}
                onLongPress={() => (sel.selecting ? sel.toggle(item.id) : startSelecting(item.id))} />
            )}
            ListEmptyComponent={empty}
          />
        )}
        <SelectionBar
          selection={sel}
          total={sorted.length}
          noun={['quotation', 'quotations']}
          busy={busy || pdfBusy}
          actions={[
            { key: 'status', label: 'Status', Icon: Power, onPress: statusPicked },
            { key: 'pdf', label: 'PDF', Icon: FileText, onPress: pdfPicked },
            { key: 'delete', label: 'Delete', Icon: Trash2, onPress: deletePicked, danger: true },
          ]}
        />
        {sheetEl}
        {payoutSheetEl}
        {moreSheetEl}
      </SafeAreaView>
    );
  }

  /* ── The companies ── */
  const nCompanies = companyItems.filter((i) => i.kind === 'company').length;
  return (
    <SafeAreaView style={listPage.page} edges={['top']}>
      <QuotationsHeader onAddPress={() => router.push('/quotation-edit')} onFinderPress={() => router.push('/rate-finder')} onMorePress={() => setMoreSheet(true)} />
      <FlatList
        key="companies"
        data={first ? [] : companyItems}
        keyExtractor={(item) => (item.kind === 'company' ? `c:${item.company.id}` : item.kind === 'quote' ? `q:${item.q.id}` : `h:${item.title}`)}
        contentContainerStyle={listPage.list}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        refreshControl={refreshControl}
        ListHeaderComponent={
          <View style={listPage.header}>
            {chips}
            {searchRow}
            {activeChips}
            {!first && filters.attention.length === 0 && attention.some(([, n]) => n > 0) ? (
              <View style={s.attention}>
                <Text style={s.attentionTitle}>Needs attention</Text>
                <View style={s.attentionRow}>
                  {attention.filter(([, n]) => n > 0).map(([a, n]) => {
                    const Icon = a === 'expiring' ? Clock : a === 'nopay' ? CircleAlert : Moon;
                    const color = a === 'nopay' ? '#B42318' : a === 'expiring' ? '#B54708' : '#52525B';
                    return (
                      <TouchableOpacity key={a} style={s.attentionItem} activeOpacity={0.8} onPress={() => { Haptics.selectionAsync().catch(() => {}); setStatus('all'); setFilters((f) => ({ ...f, attention: [a] })); }} accessibilityRole="button" accessibilityLabel={`Show ${n} ${ATTENTION_LABEL[a]}`}>
                        <View style={s.attentionHead}>
                          <Icon size={14} color={color} strokeWidth={2.4} />
                          <Text style={[s.attentionNum, { color }]}>{n}</Text>
                        </View>
                        <Text style={s.attentionText} numberOfLines={1}>{ATTENTION_LABEL[a]}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ) : null}
            {!first ? <Text style={listPage.count}>{nCompanies} {nCompanies === 1 ? 'company' : 'companies'}  ·  {filtered.length} quotations</Text> : null}
          </View>
        }
        renderItem={({ item }) => {
          if (item.kind === 'heading') return <Text style={s.heading}>{item.title}</Text>;
          if (item.kind === 'quote') return <QuotationRow quotation={item.q} onPress={() => open(item.q.id)} />;
          return <CompanyCard c={item.company} pinned={pinned.includes(item.company.id)} onPress={() => pick(item.company.id)} onLongPress={() => pinToggle(item.company.id)} />;
        }}
        ListEmptyComponent={
          first ? (
            <View style={{ gap: 8 }}>
              {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} height={112} radius={16} />)}
            </View>
          ) : query || status !== 'all' || nFilters > 0 ? (
            <EmptyState title="Nothing matches" subtitle="Try another name or place, or clear the filters." Icon={Tag} className="mt-8" />
          ) : (
            <EmptyState title="No quotations yet" subtitle="Tap + to add the first rate." Icon={Tag} className="mt-8" />
          )
        }
      />
      {sheetEl}
      {payoutSheetEl}
      {moreSheetEl}
    </SafeAreaView>
  );
}

function CompanyCard({ c, pinned, onPress, onLongPress }: { c: CompanySummary; pinned: boolean; onPress: () => void; onLongPress: () => void }) {
  const trucks = c.trucks.slice(0, 4);
  const range = c.min === c.max ? `SAR ${money(c.min)}` : `SAR ${money(c.min)} – ${money(c.max)}`;
  return (
    <TouchableOpacity style={s.company} activeOpacity={0.8} onPress={onPress} onLongPress={onLongPress} delayLongPress={350} accessibilityRole="button" accessibilityLabel={`Open quotations for ${c.name}`} accessibilityHint={pinned ? 'Long-press to unpin' : 'Long-press to pin to the top'}>
      <View style={s.companyTop}>
        <CompanyLogo name={c.name} uri={c.logo} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={s.nameRow}>
            {pinned ? <Pin size={13} color={Colors.primary} strokeWidth={2.6} /> : null}
            <Text style={[s.name, { flexShrink: 1 }]} numberOfLines={1}>{niceName(c.name)}</Text>
          </View>
          <Text style={s.sub} numberOfLines={1}>
            {range} <Text style={{ color: '#9898A4' }}>{c.perMonth ? '/ month' : '/ trip'}</Text>
          </Text>
        </View>
        <View style={s.badge}><Text style={s.badgeText}>{c.total}</Text></View>
        <ChevronRight size={18} color="#A1A1AA" />
      </View>
      <View style={s.companyTags}>
        {c.monthly > 0 ? <Text style={[s.tag, { color: OPERATION_TONE.Monthly.fg, backgroundColor: OPERATION_TONE.Monthly.bg }]}>Monthly {c.monthly}</Text> : null}
        {c.extra > 0 ? <Text style={[s.tag, { color: OPERATION_TONE.Extra.fg, backgroundColor: OPERATION_TONE.Extra.bg }]}>Extra {c.extra}</Text> : null}
        {trucks.map((t) => <Text key={t} style={s.tag}>{t}</Text>)}
        {c.trucks.length > trucks.length ? <Text style={s.tag}>+{c.trucks.length - trucks.length}</Text> : null}
      </View>
      {c.expiring > 0 || c.noPay > 0 || c.total > c.active ? (
        <View style={s.companyFoot}>
          {c.expiring > 0 ? <Flag Icon={Clock} color="#B54708" text={`${c.expiring} expiring soon`} /> : null}
          {c.noPay > 0 ? <Flag Icon={CircleAlert} color="#B42318" text={`${c.noPay} without driver pay`} /> : null}
          {c.total > c.active ? <Text style={s.footMuted}>{c.total - c.active} not active</Text> : null}
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

function Flag({ Icon, color, text }: { Icon: typeof Clock; color: string; text: string }) {
  return (
    <View style={s.flag}>
      <Icon size={12} color={color} strokeWidth={2.4} />
      <Text style={[s.flagText, { color }]}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  company: { gap: 10, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E9E9EC', paddingVertical: 12, paddingHorizontal: 14 },
  companyTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  companyTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  companyFoot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: '#F1F1F3', paddingTop: 8 },
  tag: { fontSize: 12, fontWeight: '600', color: '#52525B', backgroundColor: '#F1F1F3', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, overflow: 'hidden' },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flagText: { fontSize: 12, fontWeight: '600' },
  footMuted: { fontSize: 12, color: '#9898A4' },
  name: { fontSize: 16, fontWeight: '700', color: INK },
  sub: { fontSize: 13, color: MUTED, fontVariant: ['tabular-nums'] },
  badge: { minWidth: 30, height: 26, borderRadius: 13, paddingHorizontal: 8, backgroundColor: INK, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  picked: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E9E9EC', padding: 10 },
  backBtn: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#F4F4F5', alignItems: 'center', justifyContent: 'center' },

  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  filterBtn: { width: 46, height: 46, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9E9EC', alignItems: 'center', justifyContent: 'center' },
  filterBtnOn: { backgroundColor: Colors.charcoal, borderColor: Colors.charcoal },
  filterBadge: { position: 'absolute', top: -5, right: -5, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  filterBadgeText: { fontSize: 11, fontWeight: '800', color: Colors.white },
  activeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: -4 },
  activeChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 5, paddingLeft: 10, paddingRight: 8, borderRadius: 999, backgroundColor: '#ECECEF' },
  sortChip: { backgroundColor: '#E8F0FB' },
  activeText: { fontSize: 12, fontWeight: '600', color: INK },
  clearAll: { fontSize: 12, fontWeight: '700', color: Colors.primary, paddingHorizontal: 4 },

  countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  toggle: { flexDirection: 'row', backgroundColor: '#EAEAED', borderRadius: 10, padding: 2 },
  toggleBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8 },
  toggleOn: { backgroundColor: Colors.white },
  toggleText: { fontSize: 12, fontWeight: '600', color: MUTED },

  section: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F6F6F7', paddingTop: 10, paddingBottom: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: INK, letterSpacing: 0.2 },
  sectionCount: { fontSize: 12, fontWeight: '700', color: MUTED, backgroundColor: '#ECECEF', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1, overflow: 'hidden' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  pinOn: { backgroundColor: Colors.primary },
  pdfBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 42, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9E9EC' },
  pdfText: { fontSize: 14, fontWeight: '700', color: INK },
  attention: { gap: 8, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E9E9EC', padding: 12 },
  attentionTitle: { fontSize: 12, fontWeight: '700', color: MUTED, letterSpacing: 0.6, textTransform: 'uppercase' },
  attentionRow: { flexDirection: 'row', gap: 8 },
  attentionItem: { flex: 1, minWidth: 0, gap: 2, borderRadius: 12, backgroundColor: '#F6F6F7', paddingHorizontal: 10, paddingVertical: 8 },
  attentionHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  attentionNum: { fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  attentionText: { fontSize: 11, fontWeight: '600', color: MUTED },
  heading: { fontSize: 13, fontWeight: '800', color: MUTED, letterSpacing: 0.2, marginTop: 8 },
});
