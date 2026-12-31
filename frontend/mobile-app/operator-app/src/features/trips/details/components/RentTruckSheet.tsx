/**
 * Change truck → "Other": this trip runs in a truck rented from a 3PL partner, with its own driver
 * (TestFlight 23 Dec, TRP-0639: "Other (add option-3dp rent)"). Partner, plate and the rent; the
 * partner's trucks used before are one tap away.
 */
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Alert } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { niceName } from '@/features/trips/create/components/ui';
import { operatorService, type OperatorTripDetail } from '../../../../lib/operator';
import { INK, MUTED, tap } from './parts';

export function RentTruckSheet({ visible, trip, onClose, onDone }: { visible: boolean; trip: OperatorTripDetail; onClose: () => void; onDone: () => void }) {
  const [partner, setPartner] = useState<string | null>(null);
  const [plate, setPlate] = useState('');
  const [cost, setCost] = useState('');
  const [saving, setSaving] = useState(false);
  const partners = useQuery({ queryKey: ['third-party-providers', 'rent'], queryFn: () => operatorService.thirdPartyProviders(), enabled: visible, staleTime: 60_000 });
  const before = useQuery({ queryKey: ['third-party-providers', partner, 'trucks'], queryFn: () => operatorService.thirdPartyPreviousDrivers(partner!), enabled: visible && !!partner, staleTime: 60_000 });
  const plates = [...new Set((before.data ?? []).map((d) => d.vehiclePlate?.trim().toUpperCase()).filter((p): p is string => !!p))].slice(0, 8);
  const ready = plate.trim().length >= 2 && !saving;

  const save = async () => {
    if (!ready) return;
    setSaving(true);
    try {
      await operatorService.rentTruck(trip.id, { provider_id: partner, plate: plate.trim(), cost: cost ? Number(cost) || 0 : null });
      onClose();
      onDone();
    } catch (e) {
      Alert.alert('Could not set the rented truck', getApiErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const chip = (key: string, label: string, on: boolean, onPress: () => void) => (
    <TouchableOpacity key={key} style={[s.chip, on && s.chipOn]} onPress={() => { tap(); onPress(); }} accessibilityRole="radio" accessibilityState={{ selected: on }}>
      <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <AppModal visible={visible} onClose={onClose} type="bottom-sheet" title="Rented truck">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingBottom: 12 }}>
        <Text style={s.note}>
          {trip.driver ? `${niceName(`${trip.driver.first_name} ${trip.driver.last_name}`)} stays on the trip. ` : ''}
          {trip.vehicle ? `${trip.vehicle.plate_number} is taken off it.` : ''}
        </Text>
        <Text style={s.label}>Rented from</Text>
        <View style={s.chips}>
          {(partners.data ?? []).map((p) => chip(p.id, niceName(p.name) || p.name, partner === p.id, () => setPartner(partner === p.id ? null : p.id)))}
          {partners.isLoading ? <Text style={s.note}>Loading partners…</Text> : partners.isError ? <Text style={s.note}>Could not load the partners</Text> : null}
        </View>
        <Text style={s.label}>Truck plate</Text>
        <TextInput style={s.input} value={plate} onChangeText={(v) => setPlate(v.toUpperCase())} placeholder="ABC-1234" placeholderTextColor={MUTED} autoCapitalize="characters" autoCorrect={false} accessibilityLabel="Truck plate" />
        {plates.length ? <View style={s.chips}>{plates.map((p) => chip(p, p, plate === p, () => setPlate(p)))}</View> : null}
        <Text style={s.label}>Rent for this trip, SAR (optional)</Text>
        <TextInput style={s.input} value={cost} onChangeText={(v) => setCost(v.replace(/[^0-9.]/g, ''))} placeholder="0" placeholderTextColor={MUTED} keyboardType="decimal-pad" accessibilityLabel="Rent for this trip in SAR" />
        <TouchableOpacity style={[s.save, !ready && { opacity: 0.4 }]} disabled={!ready} onPress={() => { tap(); void save(); }} accessibilityRole="button">
          <Text style={s.saveText}>{saving ? 'Saving…' : 'Use this truck'}</Text>
        </TouchableOpacity>
      </ScrollView>
    </AppModal>
  );
}

const s = StyleSheet.create({
  note: { fontSize: 13, color: MUTED },
  label: { fontSize: 13, fontWeight: '700', color: INK, marginTop: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 13, borderRadius: 20, borderWidth: 1, borderColor: '#E1E3E9', backgroundColor: '#FFFFFF', justifyContent: 'center' },
  chipOn: { backgroundColor: INK, borderColor: INK },
  chipText: { fontSize: 13.5, fontWeight: '600', color: INK },
  chipTextOn: { color: '#FFFFFF' },
  input: { height: 48, borderRadius: 12, borderWidth: 1, borderColor: '#E1E3E9', backgroundColor: '#FFFFFF', paddingHorizontal: 13, fontSize: 16, color: INK },
  save: { height: 50, borderRadius: 14, backgroundColor: INK, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  saveText: { fontSize: 15.5, fontWeight: '800', color: '#FFFFFF' },
});
