/**
 * Customer › Places: the customer's saved places (Riyadh sorting centre, Jeddah hub…), each with
 * its pin. Add one from the location link the customer sent, change a pin, rename, or take an old
 * one off the list; Create trip then offers these places for the route (Lazin 15 Nov #9741: "remove
 * everything there now, I'll add each one with its link … once a point is done it stays saved").
 */
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking, Alert, TextInput } from 'react-native';
import { CheckCircle2, ChevronRight, MapPin, Plus } from 'lucide-react-native';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { EmptyHint, Tile } from '@/components/pageCues';
import { operatorService, type OperatorLocation } from '../../../lib/operator';
import { PinPickerSheet, type PickedPin } from '../../trips/details/components/PinSheet';
import { Card, INK, MUTED, tap } from '../../trips/details/components/parts';
import { niceName } from '../../trips/create/components/ui';
import { haptics } from '@mercon/mobile-shared/lib/haptics';

type PinState = 'exact' | 'approx' | 'none';
const pinState = (p: OperatorLocation): PinState =>
  p.lat == null || p.lng == null || (p.lat === 0 && p.lng === 0) ? 'none' : p.coordinate_precision === 'EXACT' ? 'exact' : 'approx';

/** What the pin sheet is open for: a new place (name typed), or changing one place's pin. */
type PinFor = { kind: 'new'; name: string } | { kind: 'place'; place: OperatorLocation };

export function PlacesTab({ customerId, places, loading, onChanged }: {
  customerId: string;
  places: OperatorLocation[];
  loading: boolean;
  onChanged: () => Promise<unknown> | void;
}) {
  const [naming, setNaming] = useState<{ place: OperatorLocation | null; name: string } | null>(null);
  const [pinFor, setPinFor] = useState<PinFor | null>(null);
  const sorted = [...places].sort((a, b) => niceName(a.name).localeCompare(niceName(b.name)));

  const savePin = async (pin: PickedPin) => {
    if (!pinFor) return;
    if (pinFor.kind === 'new') {
      await operatorService.createLocation({
        name: pinFor.name, customer_id: customerId, lat: pin.lat, lng: pin.lng,
        address: pin.address ?? undefined, coordinate_precision: pin.exact ? 'EXACT' : 'APPROXIMATE',
      });
    } else {
      // An exact pin also moves the open trips' stops still on the old one (POST /locations/:id/pin).
      await operatorService.pinLocation(pinFor.place.id, pin);
    }
    setPinFor(null);
    await onChanged();
  };

  const saveWithoutPin = async () => {
    if (pinFor?.kind !== 'new') return;
    try {
      await operatorService.createLocation({ name: pinFor.name, customer_id: customerId });
      setPinFor(null);
      await onChanged();
    } catch (e) {
      haptics.error(); Alert.alert('Could not save', getApiErrorMessage(e));
    }
  };

  const saveName = async () => {
    if (!naming) return;
    const name = naming.name.trim();
    if (!name) return;
    if (!naming.place) {
      // New place: name first, then its pin (iOS shows one sheet at a time).
      setNaming(null);
      setTimeout(() => setPinFor({ kind: 'new', name }), 300);
      return;
    }
    try {
      await operatorService.renameLocation(naming.place.id, name);
      setNaming(null);
      await onChanged();
    } catch (e) {
      haptics.error(); Alert.alert('Could not rename', getApiErrorMessage(e));
    }
  };

  const remove = (p: OperatorLocation) => {
    haptics.warning();
    Alert.alert(`Remove ${niceName(p.name)}?`, 'It goes off this list and out of Create trip. Trips that already used it keep their stop.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive', onPress: async () => {
          try {
            await operatorService.removeLocation(p.id);
            await onChanged();
          } catch (e) {
            haptics.error(); Alert.alert('Could not remove', getApiErrorMessage(e));
          }
        },
      },
    ]);
  };

  const open = (p: OperatorLocation) => {
    tap();
    const state = pinState(p);
    Alert.alert(niceName(p.name), [p.city, p.address].filter(Boolean).join(' · ') || undefined, [
      ...(state !== 'none' ? [{ text: 'Open in Maps', onPress: () => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`).catch(() => {}) }] : []),
      { text: state === 'none' ? 'Set pin' : 'Change pin', onPress: () => setTimeout(() => setPinFor({ kind: 'place', place: p }), 300) },
      { text: 'Rename', onPress: () => setNaming({ place: p, name: niceName(p.name) }) },
      { text: 'Remove', style: 'destructive' as const, onPress: () => remove(p) },
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  return (
    <>
      <Card style={s.card}>
        <View style={s.head}>
          <Text style={s.headText}>{loading ? 'Places' : `${places.length} saved place${places.length === 1 ? '' : 's'}`}</Text>
          <TouchableOpacity style={s.add} onPress={() => { tap(); setNaming({ place: null, name: '' }); }} accessibilityRole="button" accessibilityLabel="Add a place">
            <Plus size={15} color={Colors.white} strokeWidth={2.6} />
            <Text style={s.addText}>Add place</Text>
          </TouchableOpacity>
        </View>
        {loading ? <EmptyHint>Loading…</EmptyHint>
          : sorted.length === 0 ? <EmptyHint>No saved places. Add each place with the location link the customer sent.</EmptyHint>
          : sorted.map((p) => {
            const state = pinState(p);
            return (
              <TouchableOpacity key={p.id} style={[s.line, s.lineBorder]} activeOpacity={0.6} onPress={() => open(p)}
                accessibilityRole="button" accessibilityLabel={`${niceName(p.name)}, ${state === 'exact' ? 'exact pin' : state === 'approx' ? 'approximate pin' : 'no pin'}`}>
                <Tile icon={MapPin} />
                <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                  <Text style={s.title} numberOfLines={1}>{niceName(p.name)}</Text>
                  {p.city || p.address ? <Text style={s.sub} numberOfLines={1}>{[p.city, p.address].filter(Boolean).join('  ·  ')}</Text> : null}
                </View>
                <View style={[s.pin, state === 'exact' ? s.pinExact : s.pinWarn]}>
                  {state === 'exact' ? <CheckCircle2 size={11} color="#15803D" /> : <MapPin size={11} color="#B54708" />}
                  <Text style={[s.pinText, { color: state === 'exact' ? '#15803D' : '#B54708' }]}>{state === 'exact' ? 'Exact' : state === 'approx' ? 'Approx.' : 'No pin'}</Text>
                </View>
                <ChevronRight size={16} color="#C4C4CC" />
              </TouchableOpacity>
            );
          })}
      </Card>

      <AppModal visible={!!naming} onClose={() => setNaming(null)} type="bottom-sheet" title={naming?.place ? 'Rename place' : 'New place'}>
        <View style={{ gap: 12, paddingBottom: 8 }}>
          <TextInput
            value={naming?.name ?? ''}
            onChangeText={(name) => setNaming((n) => (n ? { ...n, name } : n))}
            placeholder="e.g. Riyadh sorting centre"
            placeholderTextColor="#A0A0AA"
            autoFocus
            style={s.input}
            returnKeyType="next"
            onSubmitEditing={saveName}
          />
          {!naming?.place ? <Text style={s.sub}>Next: paste the location link the customer sent, or move the map to the gate.</Text> : null}
          <TouchableOpacity style={[s.save, !naming?.name.trim() && { opacity: 0.45 }]} disabled={!naming?.name.trim()} onPress={saveName} accessibilityRole="button">
            <Text style={s.saveText}>{naming?.place ? 'Save name' : 'Next: set the pin'}</Text>
          </TouchableOpacity>
        </View>
      </AppModal>

      <PinPickerSheet
        visible={!!pinFor}
        title={pinFor?.kind === 'place' ? `Pin · ${niceName(pinFor.place.name)}` : `New place · ${niceName(pinFor?.name)}`}
        start={pinFor?.kind === 'place' && pinState(pinFor.place) !== 'none' ? { lat: pinFor.place.lat as number, lng: pinFor.place.lng as number } : null}
        initialQuery={pinFor?.kind === 'new' ? pinFor.name : ''}
        saveLabel={pinFor?.kind === 'new' ? 'Save place' : 'Save pin'}
        onSave={savePin}
        onClose={() => setPinFor(null)}
        footer={pinFor?.kind === 'new' ? (
          <TouchableOpacity onPress={saveWithoutPin} style={{ alignSelf: 'center', paddingVertical: 4 }}>
            <Text style={s.link}>Save without a pin</Text>
          </TouchableOpacity>
        ) : null}
      />
    </>
  );
}

const s = StyleSheet.create({
  card: { padding: 0, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 12 },
  headText: { fontSize: 14, fontWeight: '800', color: INK },
  add: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: Colors.primary, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  addText: { fontSize: 13, fontWeight: '800', color: Colors.white },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  lineBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ECECEF' },
  title: { fontSize: 15, fontWeight: '700', color: INK },
  sub: { fontSize: 12.5, color: MUTED },
  pin: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 3 },
  pinExact: { backgroundColor: '#E8F7EE' },
  pinWarn: { backgroundColor: '#FEF3E2' },
  pinText: { fontSize: 11, fontWeight: '800' },
  input: { borderWidth: 1, borderColor: '#D4D4D8', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, color: INK },
  save: { backgroundColor: Colors.primary, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  saveText: { color: Colors.white, fontSize: 15, fontWeight: '800' },
  link: { color: Colors.primary, fontSize: 14, fontWeight: '700' },
});
