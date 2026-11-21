/**
 * The truck dropdown on the fuel / cost / maintenance forms (owner, 18 Nov: "selecting vehicle
 * should be a dropdown, with their profile pic, and the driver also, subtly"). Closed, it shows
 * the truck's photo and plate, with its driver's photo and first name quietly on the right.
 * Open, it is Create trip's searchable sheet: the trucks the office uses most first.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { operatorService, type OperatorVehicleOption } from '../../lib/operator';
import { PickerSheet, niceName, tap, type PickerOption } from '../trips/create/components/ui';
import { Face } from '../reports/reportUi';
import { C, Label } from './formUi';

type Truck = OperatorVehicleOption & {
  image_url?: string | null;
  assignedDriver?: { id: string; first_name?: string | null; last_name?: string | null; avatar_url?: string | null } | null;
};

const driverName = (t?: Truck | null) => (t?.assignedDriver ? niceName(`${t.assignedDriver.first_name ?? ''} ${t.assignedDriver.last_name ?? ''}`.trim()) : '');

/** Every truck with its photo and driver (photo links, not the pictures inline). */
export function useTrucks() {
  return useQuery({ queryKey: ['vehicles', 'lookup', 'faces'], queryFn: async () => (await operatorService.vehiclesLookup({ images: true })) as Truck[], staleTime: 10 * 60_000 });
}

export function TruckField({ value, onChange, used, label = 'Truck', error, optional }: {
  value: string;
  onChange: (id: string) => void;
  /** How often each truck was picked lately — those come first. */
  used?: Map<string, number>;
  label?: string;
  error?: boolean;
  /** Adds a "No truck" row (a company cost not tied to a truck). */
  optional?: string;
}) {
  const [open, setOpen] = useState(false);
  const trucks = useTrucks();
  const list = useMemo(() => {
    const u = used ?? new Map<string, number>();
    return [...(trucks.data ?? [])].sort((a, b) => (u.get(b.id) ?? 0) - (u.get(a.id) ?? 0) || a.plate_number.localeCompare(b.plate_number));
  }, [trucks.data, used]);
  const truck = list.find((t) => t.id === value) ?? null;
  const driver = driverName(truck);

  const options: PickerOption[] = useMemo(() => {
    const often = used && used.size ? new Set([...used.keys()]) : null;
    const rows: PickerOption[] = list.map((t) => {
      const d = driverName(t);
      return {
        value: t.id,
        label: t.plate_number,
        sub: [niceName(t.asset_type ?? ''), d || 'No driver'].filter(Boolean).join(' · '),
        group: often ? (often.has(t.id) ? 'Used lately' : 'All trucks') : undefined,
        leading: <Face kind="truck" name={t.plate_number} image={t.image_url ?? null} size={32} />,
        trailing: d ? <Face kind="driver" name={d} image={t.assignedDriver?.avatar_url ?? null} size={26} /> : null,
      };
    });
    return optional ? [{ value: '', label: optional, sub: 'Not tied to one truck' }, ...rows] : rows;
  }, [list, used, optional]);

  return (
    <View>
      {label ? <Label tone={error ? 'bad' : undefined}>{label}</Label> : null}
      <TouchableOpacity activeOpacity={0.75} onPress={() => { tap(); setOpen(true); }} style={[s.field, error && s.error]} accessibilityRole="button" accessibilityLabel={`${label}: ${truck?.plate_number ?? (value === '' && optional ? optional : 'choose')}`}>
        {truck ? <Face kind="truck" name={truck.plate_number} image={truck.image_url ?? null} size={34} /> : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.plate, !truck && !(optional && value === '') && s.placeholder]} numberOfLines={1}>
            {truck ? truck.plate_number : trucks.isLoading ? 'Loading trucks…' : optional && value === '' ? optional : 'Choose a truck'}
          </Text>
          {truck ? <Text style={s.sub} numberOfLines={1}>{niceName(truck.asset_type ?? '') || 'Truck'}</Text> : null}
        </View>
        {truck && driver ? (
          <View style={s.driver}>
            <Face kind="driver" name={driver} image={truck.assignedDriver?.avatar_url ?? null} size={22} />
            <Text style={s.driverName} numberOfLines={1}>{driver.split(' ')[0]}</Text>
          </View>
        ) : null}
        <ChevronDown size={16} color={Colors.gray400} />
      </TouchableOpacity>
      <PickerSheet visible={open} title="Truck" searchPlaceholder="Search plate or driver" options={options} value={value}
        onSelect={(v) => { onChange(v); setOpen(false); }} onClose={() => setOpen(false)} emptyText="No truck matches" />
    </View>
  );
}

/** The picked truck's driver, for a form that wants to show or use it. */
export function truckDriver(trucks: Truck[] | undefined, id: string) {
  const t = trucks?.find((x) => x.id === id);
  return t?.assignedDriver ? { id: t.assignedDriver.id, name: driverName(t), avatar: t.assignedDriver.avatar_url ?? null } : null;
}

const s = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, paddingHorizontal: 10, borderRadius: 12, backgroundColor: C.field, borderWidth: 1, borderColor: 'transparent' },
  error: { borderColor: Colors.danger },
  plate: { fontSize: 15.5, fontWeight: '700', color: C.ink, fontVariant: ['tabular-nums'] },
  placeholder: { color: Colors.gray400, fontWeight: '400', fontSize: 14 },
  sub: { fontSize: 12, color: Colors.gray500, marginTop: 1 },
  driver: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: 110, paddingLeft: 4, paddingRight: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: '#fff' },
  driverName: { fontSize: 12, color: Colors.gray600, fontWeight: '600', flexShrink: 1 },
});
