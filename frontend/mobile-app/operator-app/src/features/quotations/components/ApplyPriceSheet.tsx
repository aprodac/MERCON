/**
 * "Use this price on trips already made" (TestFlight 31 Dec, QT-0031: "quotation edit … ask to apply
 * it for all previous trips done or select a range of trips"). Opens after a quotation's price is
 * edited, and from the quotation's page. Every trip with another price or driver pay is listed; all,
 * a month, a range of days or single trips can be picked. Trips on an invoice are never listed.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Alert, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react-native';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { DatePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { niceName, tap } from '@/features/trips/create/components/ui';
import { INK, MUTED } from '@/features/trips/details/components/parts';
import { invalidateOperatorTrips, operatorService, type OtherPriceTrip, type OtherPriceTrips } from '@/lib/operator';
import { idsInRange, monthDays, type DayRange } from '../services/repriceRange';

const sar = (n: number | null) => (n === null ? 'none' : n.toLocaleString('en-US', { maximumFractionDigits: 2 }));
const trips = (n: number) => `${n} trip${n === 1 ? '' : 's'}`;
const dayText = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const toPicker = (day: string) => day.split('-').reverse().join('/');
const fromPicker = (v: string) => v.split('/').reverse().join('-');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function ApplyPriceSheet({ quotationId, list, onClose }: { quotationId: string; list: OtherPriceTrips; /** Closed, with or without a change. */ onClose: () => void }) {
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [range, setRange] = useState<DayRange>({ from: null, to: null });
  const [dateFor, setDateFor] = useState<'from' | 'to' | null>(null);
  const [saving, setSaving] = useState(false);

  const all = list.trips;
  const pickRange = (r: DayRange) => { tap(); setRange(r); setPicked(new Set(idsInRange(all, r))); };
  const thisMonth = monthDays(today(), 0);
  const lastMonth = monthDays(today(), 1);
  const isRange = (r: DayRange) => range.from === r.from && range.to === r.to;
  const quick = [
    { label: `All (${all.length})`, r: { from: null, to: null } },
    { label: 'This month', r: thisMonth },
    { label: 'Last month', r: lastMonth },
  ].filter((x) => idsInRange(all, x.r).length > 0);

  const toggle = (id: string) => {
    tap();
    setPicked((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const { changed, skipped } = await operatorService.applyQuotationToTrips(quotationId, [...picked]);
      invalidateOperatorTrips();
      await queryClient.invalidateQueries({ queryKey: ['quotations'] });
      onClose();
      if (skipped) Alert.alert(`${trips(changed)} changed`, `${trips(skipped)} could not be changed: invoiced or changed meanwhile.`);
    } catch (e) {
      Alert.alert('Could not change the trips', getApiErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const row = ({ item: t }: { item: OtherPriceTrip }) => {
    const on = picked.has(t.id);
    return (
      <TouchableOpacity style={s.row} onPress={() => toggle(t.id)} activeOpacity={0.7} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${t.ref_id ?? 'Trip'}, ${dayText(t.day)}`}>
        <View style={[s.box, on && s.boxOn]}>{on ? <Check size={14} color={Colors.white} strokeWidth={3} /> : null}</View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} numberOfLines={1}>{t.ref_id ?? 'Trip'}<Text style={s.sub}>{`  ${dayText(t.day)}`}</Text></Text>
          <Text style={s.sub} numberOfLines={1}>{[niceName(t.driver ?? '') || 'No driver', t.plate].filter(Boolean).join(' · ')}</Text>
          {t.payKept ? <Text style={s.sub}>{t.payKept === 'settled' ? 'Driver pay stays: already settled' : 'Driver pay stays: set for this trip'}</Text> : null}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          {t.price ? <Text style={s.change}>{`${sar(t.price.from)} → ${sar(t.price.to)}`}</Text> : null}
          {t.pay ? <Text style={s.sub}>{`Driver ${sar(t.pay.from)} → ${sar(t.pay.to)}`}</Text> : null}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <AppModal visible onClose={saving ? undefined : onClose} type="bottom-sheet" title="Change trips already made?">
      <Text style={s.note}>
        {`${trips(all.length)} on this quotation ${all.length === 1 ? 'has' : 'have'} another price or driver pay. Pick the ones to change to SAR ${sar(list.price)} a trip${list.driver_pay ? `, driver SAR ${sar(list.driver_pay)}` : ''}.`}
        {list.billed ? ` ${trips(list.billed)} already invoiced or paid ${list.billed === 1 ? 'stays' : 'stay'} as ${list.billed === 1 ? 'it is' : 'they are'}.` : ''}
      </Text>
      <View style={s.chips}>
        {quick.map((x) => {
          const on = isRange(x.r) && picked.size === idsInRange(all, x.r).length;
          return (
            <TouchableOpacity key={x.label} style={[s.chip, on && s.chipOn]} onPress={() => pickRange(x.r)} accessibilityRole="button" accessibilityState={{ selected: on }}>
              <Text style={[s.chipText, on && { color: Colors.white }]}>{x.label}</Text>
            </TouchableOpacity>
          );
        })}
        {(['from', 'to'] as const).map((k) => (
          <TouchableOpacity key={k} style={s.chip} onPress={() => setDateFor(k)} accessibilityRole="button">
            <Text style={s.chipText}>{`${k === 'from' ? 'From' : 'To'}: ${range[k] ? dayText(range[k]!) : 'any day'}`}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <FlatList data={all} keyExtractor={(t) => t.id} renderItem={row} extraData={picked} style={s.list} />
      <TouchableOpacity style={[s.save, (!picked.size || saving) && { opacity: 0.4 }]} disabled={!picked.size || saving} onPress={() => { tap(); void save(); }} accessibilityRole="button">
        {saving ? <ActivityIndicator color={Colors.white} /> : <Text style={s.saveText}>{picked.size ? `Change ${trips(picked.size)}` : 'Pick trips to change'}</Text>}
      </TouchableOpacity>
      <TouchableOpacity style={s.skip} disabled={saving} onPress={onClose} accessibilityRole="button">
        <Text style={s.skipText}>Only new trips</Text>
      </TouchableOpacity>
      <DatePickerModal
        visible={dateFor !== null}
        onClose={() => setDateFor(null)}
        title={dateFor === 'from' ? 'From day' : 'To day'}
        showPresets={false}
        selectedDate={toPicker((dateFor && range[dateFor]) || today())}
        onSelectDate={(v) => { if (dateFor) pickRange({ ...range, [dateFor]: fromPicker(v) }); setDateFor(null); }}
      />
    </AppModal>
  );
}

const s = StyleSheet.create({
  note: { fontSize: 13.5, lineHeight: 19, color: MUTED },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  chip: { minHeight: 38, paddingHorizontal: 13, borderRadius: 19, borderWidth: 1, borderColor: '#E1E3E9', backgroundColor: '#FFFFFF', justifyContent: 'center' },
  chipOn: { backgroundColor: INK, borderColor: INK },
  chipText: { fontSize: 13, fontWeight: '600', color: INK },
  list: { maxHeight: 320, marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F0F1F4' },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: '#C9CCD6', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: INK, borderColor: INK },
  title: { fontSize: 14.5, fontWeight: '700', color: INK },
  sub: { fontSize: 12.5, fontWeight: '400', color: MUTED },
  change: { fontSize: 13.5, fontWeight: '700', color: INK },
  save: { height: 50, borderRadius: 14, backgroundColor: INK, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  saveText: { fontSize: 15.5, fontWeight: '800', color: '#FFFFFF' },
  skip: { height: 44, alignItems: 'center', justifyContent: 'center' },
  skipText: { fontSize: 14.5, fontWeight: '700', color: MUTED },
});
