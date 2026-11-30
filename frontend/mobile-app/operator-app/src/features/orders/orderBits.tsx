/** Small pieces shared by the Orders screens: each service keeps one colour and icon. */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Construction, Truck, Users, type LucideIcon } from 'lucide-react-native';
import type { OrderService } from './ordersApi';

/**
 * Service colours never use red, amber or green: those mean "problem", "needs something" and
 * "ready / done" across the app (status chips, the ✓ / ! badges on New job order).
 */
export const SERVICE_LOOK: Record<OrderService, { Icon: LucideIcon; bg: string; fg: string }> = {
  Transport: { Icon: Truck, bg: '#E7EFFC', fg: '#1D4ED8' },
  Equipment: { Icon: Construction, bg: '#EFEAFD', fg: '#6D28D9' },
  Manpower: { Icon: Users, bg: '#E2F3F6', fg: '#0E7490' },
};

/** A round icon in the service's colour, for chips and rows. */
export function ServiceDot({ service, size = 20 }: { service: OrderService; size?: number }) {
  const L = SERVICE_LOOK[service];
  return (
    <View style={[s.dot, { width: size, height: size, borderRadius: size / 2, backgroundColor: L.bg }]} accessibilityLabel={service}>
      <L.Icon size={size * 0.6} color={L.fg} strokeWidth={2.4} />
    </View>
  );
}

/** Icon + name, for a line's heading. */
export function ServiceLabel({ service }: { service: OrderService }) {
  const L = SERVICE_LOOK[service];
  return (
    <View style={[s.label, { backgroundColor: L.bg }]}>
      <L.Icon size={13} color={L.fg} strokeWidth={2.4} />
      <Text style={[s.labelText, { color: L.fg }]}>{service}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  dot: { alignItems: 'center', justifyContent: 'center' },
  label: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3, alignSelf: 'flex-start' },
  labelText: { fontSize: 11.5, fontWeight: '800' },
});
