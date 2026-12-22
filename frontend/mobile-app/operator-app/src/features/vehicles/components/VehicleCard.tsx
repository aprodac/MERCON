import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { Gauge, History, MapPin, Truck, UserRound, Weight, Wrench } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { INK, MUTED } from '../../trips/details/components/parts';
import { StatusPill, Tag } from '@/ui';
import { TONE, type Tone } from '../../trips/details/tripDetailsModel';
import { formatCapacityKg, formatOdometer } from '../services/vehiclesService';
import type { AssetStatus, VehicleListItem } from '../types';
import { placeText } from '../services/place';
import { TripStepBar } from '@/components/TripStepBar';

interface VehicleCardProps {
  vehicle: VehicleListItem;
  onView?: (vehicle: VehicleListItem) => void;
  onTrackTrip?: (tripId: string) => void;
}

const STATUS: Record<AssetStatus, { label: string; tone: Tone }> = {
  Available: { label: 'Available', tone: 'green' },
  OnTrip: { label: 'On trip', tone: 'blue' },
  Maintenance: { label: 'Maintenance', tone: 'amber' },
  Inactive: { label: 'Inactive', tone: 'gray' },
};

/** "MUHAMMAD YASIN KHAIR DIN" -> "Muhammad Yasin Khair Din" (driver names arrive upper-cased). */
function titleCase(name: string): string {
  return name.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** "3 h", "8 d" — for a tag. */
function agoShort(iso: string): string {
  const min = Math.max(0, (Date.now() - Date.parse(iso)) / 60_000);
  if (min < 60) return `${Math.round(min)} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} d`;
}

/**
 * One truck, read at a glance (UI/UX plan rule 6): the truck's photo with its driver's face on the
 * corner, the plate and a status pill, then tags — capacity, km, driver; where it is and its last
 * trip only when known (no "No location yet" boxes). On a trip: the route with one segment per
 * step, its own button below the card's (not inside it).
 */
export function VehicleCard({ vehicle, onView, onTrackTrip }: VehicleCardProps) {
  const status = STATUS[vehicle.status] ?? STATUS.Inactive;
  const onTrip = vehicle.status === 'OnTrip' && !!vehicle.activeTrip;
  const maintenance = vehicle.activeMaintenance;
  const driver = vehicle.assignedDriver;
  const photo = resolveMediaUrl(vehicle.imageUrl);
  const avatar = resolveMediaUrl(driver?.avatarUrl);
  const driverShort = driver ? titleCase(driver.name).split(' ').slice(0, 2).join(' ') : null;

  return (
    <View style={s.card}>
      <TouchableOpacity style={s.main} activeOpacity={onView ? 0.8 : 1} onPress={onView ? () => onView(vehicle) : undefined}
        accessibilityRole="button" accessibilityLabel={[vehicle.plateNumber, status.label, driverShort ?? 'no driver'].join(', ')}>
        <View>
          {photo ? (
            <Image source={{ uri: photo }} style={s.photo} contentFit="cover" />
          ) : (
            <View style={[s.photo, s.photoEmpty]}><Truck size={24} color={MUTED} strokeWidth={1.9} /></View>
          )}
          {driver ? (
            <View style={s.faceBadge}>
              {avatar ? <Image source={{ uri: avatar }} style={s.face} contentFit="cover" /> : (
                <View style={[s.face, s.faceEmpty]}><Text style={s.faceText}>{initials(driver.name)}</Text></View>
              )}
            </View>
          ) : null}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          <View style={s.titleRow}>
            <Text style={s.plate} numberOfLines={1}>{vehicle.plateNumber}</Text>
            <StatusPill label={status.label} tone={status.tone} size="sm" />
          </View>
          <View style={s.tags}>
            {vehicle.capacityKg ? <Tag icon={Weight} text={formatCapacityKg(vehicle.capacityKg)} /> : null}
            {vehicle.model ? <Tag icon={Truck} text={vehicle.model} /> : null}
            {vehicle.currentOdometer ? <Tag icon={Gauge} text={formatOdometer(vehicle.currentOdometer)} mono /> : null}
            <Tag icon={UserRound} text={driverShort ?? 'No driver'} />
            {vehicle.trailerNumber ? <Tag text={`Trailer ${vehicle.trailerNumber}`} /> : null}
            {maintenance ? <Tag icon={Wrench} text={maintenance.maintenanceType} tone="amber" /> : null}
            {!onTrip && !maintenance && vehicle.location ? <Tag icon={MapPin} text={`${placeText(vehicle.location.lat, vehicle.location.lng)}${vehicle.location.ago ? ` · ${vehicle.location.ago}` : ''}`} tone="sky" /> : null}
            {!onTrip && !maintenance && vehicle.lastTrip?.endedAt ? <Tag icon={History} text={`Last trip ${agoShort(vehicle.lastTrip.endedAt)}`} /> : null}
          </View>
        </View>
      </TouchableOpacity>

      {onTrip && vehicle.activeTrip ? (
        <TouchableOpacity style={s.tripBox} activeOpacity={onTrackTrip ? 0.7 : 1}
          onPress={onTrackTrip ? () => onTrackTrip(vehicle.activeTrip!.id) : undefined} accessibilityRole="button" accessibilityLabel="Open the trip">
          <Text style={s.tripWho} numberOfLines={1}>
            {[vehicle.activeTrip.refId, vehicle.activeTrip.customerName ? titleCase(vehicle.activeTrip.customerName) : null].filter(Boolean).join(' · ') || 'On an active trip'}
          </Text>
          <TripStepBar stops={vehicle.activeTrip.stops} late={vehicle.activeTrip.status === 'Delayed'} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: Colors.white, borderRadius: 16, borderWidth: 1, borderColor: '#E9E9EC', paddingHorizontal: 12, paddingVertical: 12, gap: 10 },
  main: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  photo: { width: 56, height: 56, borderRadius: 14, backgroundColor: '#F4F4F5', borderWidth: 1, borderColor: '#E9E9EC' },
  photoEmpty: { alignItems: 'center', justifyContent: 'center' },
  faceBadge: { position: 'absolute', right: -5, bottom: -5, borderRadius: 13, borderWidth: 2, borderColor: '#FFFFFF' },
  face: { width: 24, height: 24, borderRadius: 12 },
  faceEmpty: { backgroundColor: '#F4F4F5', alignItems: 'center', justifyContent: 'center' },
  faceText: { fontSize: 9.5, fontWeight: '800', color: MUTED },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  plate: { flex: 1, fontSize: 17, fontWeight: '800', color: INK, letterSpacing: 0.4 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  tripBox: { backgroundColor: '#F6F8FD', borderRadius: 12, padding: 10, gap: 6 },
  tripWho: { fontSize: 12, fontWeight: '700', color: TONE.blue.fg },
});
