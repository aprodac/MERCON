/** Small pieces shared by the Orders screens: each service keeps one colour and icon. */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Construction, Truck, Users, type LucideIcon } from 'lucide-react-native';
import type { OrderService } from './ordersApi';

export const SERVICE_LOOK: Record<OrderService, { Icon: LucideIcon; bg: string; fg: string }> = {
  Transport: { Icon: Truck, bg: '#FAECE7', fg: '#993C1D' },
  Equipment: { Icon: Construction, bg: '#E6F1FB', fg: '#185FA5' },
  Manpower: { Icon: Users, bg: '#EAF3DE', fg: '#3B6D11' },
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
