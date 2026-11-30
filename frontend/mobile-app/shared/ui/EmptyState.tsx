import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { Inbox } from 'lucide-react-native';
import { Colors } from '../theme/tokens';

interface EmptyStateProps {
  title: string;
  subtitle?: string;
  Icon?: LucideIcon;
  /** Extra NativeWind classes (e.g. "mt-8"); the look itself is plain styles so it renders the same everywhere. */
  className?: string;
}

/** Nothing to show: the icon in a soft brand tile, a title, one short line. Centred. */
export function EmptyState({ title, subtitle, Icon = Inbox, className }: EmptyStateProps) {
  return (
    <View className={className} style={s.wrap}>
      <View style={s.tile}>
        <Icon size={24} color={Colors.primary} strokeWidth={2} />
      </View>
      <Text style={s.title}>{title}</Text>
      {subtitle ? <Text style={s.sub}>{subtitle}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 8, paddingVertical: 32, paddingHorizontal: 24 },
  tile: { width: 52, height: 52, borderRadius: 16, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  title: { textAlign: 'center', fontSize: 16, fontWeight: '800', color: Colors.charcoal },
  sub: { textAlign: 'center', fontSize: 13.5, lineHeight: 19, color: Colors.gray500, maxWidth: 300 },
});
