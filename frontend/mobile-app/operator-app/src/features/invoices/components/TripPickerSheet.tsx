/**
 * Full-screen trip picker for New invoice / Edit draft.
 *
 * The invoice form only shows a short Trips card; ticking trips happens here, so a customer with
 * 60 unbilled trips no longer turns the form into a long scroll. Search sits at the top, then
 * filter chips (All · Ticked · each month), then the trips in a virtualised list with a sticky
 * month header (tick the whole month). The bar at the bottom keeps the count and the sum in view
 * and applies the choice; closing without "Done" leaves the invoice as it was.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, SectionList, ScrollView, Modal, StyleSheet, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, Search, X } from 'lucide-react-native';
import { niceName, tap } from '../../trips/create/components/ui';
import { C, NO_OUTLINE, sar } from '../../costs/formUi';
import { MONO, ymdText } from '../../finance/financeUi';
import type { BillableTrip } from '../../finance/financeApi';

export const tripMonth = (t: BillableTrip) => (t.actual_end ?? t.planned_start ?? '').slice(0, 7);
/** "November 2026"; short: "Nov" (this year) or "Nov 2025" (another year). */
export const monthLabel = (ym: string, short = false) => (ym
  ? new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('en-GB', {
    month: short ? 'short' : 'long',
    year: short && ym.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric',
    timeZone: 'UTC',
  })
  : 'No date');
export const tripRoute = (t: BillableTrip) => [t.origin, t.destination].filter(Boolean).join(' → ');

type Filter = 'all' | 'ticked' | string;

export function TripPickerSheet({ visible, trips, picked, customerName, onClose, onDone }: {
  visible: boolean;
  /** The customer's billable trips, newest first. */
  trips: BillableTrip[];
  picked: Set<string>;
  customerName: string;
  onClose: () => void;
  onDone: (ids: Set<string>) => void;
}) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      {/* Mounted only while open, so each opening starts from the invoice's current ticks. */}
      {visible ? <Picker trips={trips} start={picked} customerName={customerName} onClose={onClose} onDone={onDone} /> : null}
    </Modal>
  );
}

function Picker({ trips, start, customerName, onClose, onDone }: {
  trips: BillableTrip[]; start: Set<string>; customerName: string; onClose: () => void; onDone: (ids: Set<string>) => void;
}) {
  const insets = useSafeAreaInsets();
  const [sel, setSel] = useState<Set<string>>(() => new Set(start));
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const priced = useMemo(() => trips.filter((t) => t.billing_amount > 0), [trips]);
  const months = useMemo(() => [...new Set(trips.map(tripMonth))], [trips]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trips.filter((t) => (filter === 'all' || (filter === 'ticked' ? sel.has(t.id) : tripMonth(t) === filter))
      && (!q || [t.ref_id, t.plate, t.origin, t.destination, t.driver].filter(Boolean).join(' ').toLowerCase().includes(q)));
  }, [trips, filter, search, sel]);
  const sections = useMemo(() => {
    const g = new Map<string, BillableTrip[]>();
    for (const t of shown) g.set(tripMonth(t), [...(g.get(tripMonth(t)) ?? []), t]);
    return [...g.entries()].map(([key, data]) => ({ key, data }));
  }, [shown]);

  const chosen = priced.filter((t) => sel.has(t.id));
  const chosenSum = chosen.reduce((a, t) => a + t.billing_amount, 0);
  const shownPriced = shown.filter((t) => t.billing_amount > 0);
  const allShownOn = shownPriced.length > 0 && shownPriced.every((t) => sel.has(t.id));

  const flip = (t: BillableTrip) => {
    if (t.billing_amount <= 0) return;
    tap();
    setSel((p) => { const n = new Set(p); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; });
  };
  const flipMany = (list: BillableTrip[]) => {
    const ps = list.filter((t) => t.billing_amount > 0);
    const on = ps.length > 0 && ps.every((t) => sel.has(t.id));
    tap();
    setSel((p) => { const n = new Set(p); for (const t of ps) { if (on) n.delete(t.id); else n.add(t.id); } return n; });
  };

  const chips: { key: Filter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: trips.length },
    { key: 'ticked', label: 'Ticked', count: chosen.length },
    ...(months.length > 1 ? months.map((m) => ({ key: m, label: monthLabel(m, true), count: trips.filter((t) => tripMonth(t) === m).length })) : []),
  ];

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <View style={s.head}>
        <TouchableOpacity onPress={onClose} hitSlop={10} style={s.headBtn} accessibilityRole="button" accessibilityLabel="Close without changes"><X size={22} color={C.ink} /></TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title}>Choose trips</Text>
          <Text style={s.sub} numberOfLines={1}>{`${niceName(customerName) || 'Customer'} · ${priced.length} ready · SAR ${sar(priced.reduce((a, t) => a + t.billing_amount, 0), 0)}`}</Text>
        </View>
        {sel.size ? (
          <TouchableOpacity onPress={() => { tap(); setSel(new Set()); }} hitSlop={10} accessibilityRole="button"><Text style={s.clear}>Clear</Text></TouchableOpacity>
        ) : null}
      </View>

      <View style={s.tools}>
        <View style={s.search}>
          <Search size={17} color={C.faint} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Trip no., plate, place, driver" placeholderTextColor={C.faint} style={[s.searchInput, NO_OUTLINE]} returnKeyType="search" />
          {search ? <TouchableOpacity onPress={() => setSearch('')} hitSlop={8}><X size={16} color={C.sub} /></TouchableOpacity> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 14 }} style={{ marginHorizontal: -14, flexGrow: 0 }}>
          {chips.map((c) => {
            const on = filter === c.key;
            return (
              <TouchableOpacity key={c.key} style={[s.chip, on && s.chipOn]} onPress={() => { tap(); setFilter(c.key); }} accessibilityRole="button" accessibilityState={{ selected: on }}>
                <Text style={[s.chipText, on && s.chipTextOn]}>{c.label}</Text>
                <Text style={[s.chipCount, on && s.chipTextOn]}>{c.count}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <View style={s.bulk}>
          <Text style={s.bulkText}>{`${shown.length} shown`}</Text>
          {shownPriced.length ? (
            <TouchableOpacity onPress={() => flipMany(shown)} hitSlop={8} accessibilityRole="button">
              <Text style={s.link}>{allShownOn ? 'Untick shown' : `Tick all ${shownPriced.length} shown`}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(t) => t.id}
        stickySectionHeadersEnabled
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={14}
        contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 110 + insets.bottom }}
        ListEmptyComponent={<Text style={s.empty}>{filter === 'ticked' ? 'Nothing ticked yet.' : 'No trip matches.'}</Text>}
        renderSectionHeader={({ section }) => {
          const ps = section.data.filter((t) => t.billing_amount > 0);
          const on = ps.filter((t) => sel.has(t.id));
          const full = ps.length > 0 && on.length === ps.length;
          return (
            <TouchableOpacity style={s.month} onPress={() => flipMany(section.data)} accessibilityRole="checkbox" accessibilityState={{ checked: full ? true : on.length ? 'mixed' : false }} accessibilityLabel={`All trips in ${monthLabel(section.key)}`}>
              <View style={[s.check, full && s.checkOn, on.length > 0 && !full && s.checkSome]}>
                {full ? <Check size={13} color="#fff" strokeWidth={3} /> : on.length ? <View style={s.dash} /> : null}
              </View>
              <Text style={s.monthName}>{monthLabel(section.key)}</Text>
              <Text style={[s.monthSum, MONO]}>{`${on.length}/${ps.length} · ${sar(on.reduce((a, t) => a + t.billing_amount, 0), 0)}`}</Text>
            </TouchableOpacity>
          );
        }}
        renderItem={({ item: t, index, section }) => {
          const on = sel.has(t.id);
          const noPrice = t.billing_amount <= 0;
          const first = index === 0;
          const last = index === section.data.length - 1;
          return (
            <TouchableOpacity
              style={[s.row, first && s.rowFirst, last && s.rowLast, !first && s.rowLine, on && s.rowOn, noPrice && { opacity: 0.55 }]}
              onPress={() => flip(t)}
              disabled={noPrice}
              activeOpacity={0.7}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: noPrice }}
            >
              <View style={[s.check, on && s.checkOn]}>{on ? <Check size={13} color="#fff" strokeWidth={3} /> : null}</View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={s.ref} numberOfLines={1}>{`${t.ref_id ?? 'Trip'}${t.plate ? `  ·  ${t.plate}` : ''}`}</Text>
                <Text style={s.route} numberOfLines={1}>{tripRoute(t) || '—'}</Text>
                <Text style={s.meta} numberOfLines={1}>{[ymdText(t.actual_end ?? t.planned_start, false), t.driver ? niceName(t.driver) : null, t.vehicle_type].filter(Boolean).join(' · ')}</Text>
              </View>
              <Text style={[s.amt, MONO, noPrice && s.noPrice]}>{noPrice ? 'No price' : sar(t.billing_amount, 0)}</Text>
            </TouchableOpacity>
          );
        }}
      />

      <View style={[s.bar, { paddingBottom: 12 + insets.bottom }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.barCount}>{chosen.length ? `${chosen.length} trip${chosen.length === 1 ? '' : 's'} ticked` : 'No trips ticked'}</Text>
          <Text style={[s.barSum, MONO]}>{`SAR ${sar(chosenSum)}`}</Text>
        </View>
        <TouchableOpacity style={s.done} onPress={() => { tap(); onDone(sel); }} accessibilityRole="button">
          <Check size={18} color="#fff" strokeWidth={2.6} />
          <Text style={s.doneText}>Done</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const shadow = Platform.select({ web: { boxShadow: '0 -4px 16px rgba(0,0,0,0.06)' }, default: { shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 12, shadowOffset: { width: 0, height: -3 }, elevation: 10 } }) as object;

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 10, backgroundColor: '#fff' },
  headBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '800', color: C.ink },
  sub: { fontSize: 12.5, fontWeight: '600', color: C.sub, marginTop: 1 },
  clear: { fontSize: 14, fontWeight: '700', color: C.bad },
  tools: { backgroundColor: '#fff', paddingHorizontal: 14, paddingBottom: 10, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.field, borderRadius: 12, paddingHorizontal: 12, height: 44 },
  searchInput: { flex: 1, fontSize: 15, color: C.ink },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: '#fff', borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.ink, borderColor: C.ink },
  chipText: { fontSize: 13, fontWeight: '700', color: C.sub },
  chipCount: { fontSize: 12, fontWeight: '800', color: C.faint },
  chipTextOn: { color: '#fff' },
  bulk: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bulkText: { fontSize: 12.5, fontWeight: '700', color: C.sub },
  link: { fontSize: 13.5, fontWeight: '800', color: C.brand },
  empty: { textAlign: 'center', color: C.sub, fontSize: 14, fontWeight: '600', marginTop: 40 },
  month: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4, paddingTop: 14, paddingBottom: 8, backgroundColor: C.page },
  monthName: { flex: 1, fontSize: 14, fontWeight: '800', color: C.ink },
  monthSum: { fontSize: 12.5, fontWeight: '700', color: C.sub },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 12, backgroundColor: '#fff' },
  rowFirst: { borderTopLeftRadius: 14, borderTopRightRadius: 14 },
  rowLast: { borderBottomLeftRadius: 14, borderBottomRightRadius: 14 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  rowOn: { backgroundColor: '#FFF4F1' },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: C.faint, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  checkOn: { backgroundColor: C.brand, borderColor: C.brand },
  checkSome: { borderColor: C.brand },
  dash: { width: 10, height: 2.5, borderRadius: 2, backgroundColor: C.brand },
  ref: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  route: { fontSize: 13, fontWeight: '600', color: C.ink },
  meta: { fontSize: 12, fontWeight: '600', color: C.sub },
  amt: { fontSize: 15, fontWeight: '800', color: C.ink },
  noPrice: { color: C.warn, fontSize: 12 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, backgroundColor: '#fff', ...shadow },
  barCount: { fontSize: 12.5, fontWeight: '700', color: C.sub },
  barSum: { fontSize: 19, fontWeight: '900', color: C.ink, marginTop: 1 },
  done: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.brand, borderRadius: 14, paddingHorizontal: 26, height: 50 },
  doneText: { fontSize: 16, fontWeight: '800', color: '#fff' },
});
