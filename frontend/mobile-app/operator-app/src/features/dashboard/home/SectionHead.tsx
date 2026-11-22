/**
 * The one heading every Home section uses: title, an optional count, an
 * optional small button (Live trips' "Map") and an optional link on the right
 * ("All on the road ›").
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { INK, MUTED, tap } from '../../notifications/components/parts';
import { tone as TONES, type Tone } from '@/ui/tokens';

export function SectionHead({ title, count, link, onLink, action, icon: Icon, tone }: {
  title: string;
  /** A small tinted tile before the title — the section's colour cue (Home, 22 Nov). */
  icon?: LucideIcon;
  tone?: Tone;
  count?: number | null;
  link?: string;
  onLink?: () => void;
  action?: { label: string; icon: LucideIcon; onPress: () => void };
}) {
  return (
    <View style={s.head}>
      {Icon ? <View style={[s.tile, { backgroundColor: TONES[tone ?? 'gray'].bg }]}><Icon size={15} color={TONES[tone ?? 'gray'].dot} strokeWidth={2.4} /></View> : null}
      <Text style={s.h2} numberOfLines={1} accessibilityRole="header">{title}</Text>
      {count != null && count > 0 ? <View style={[s.count, tone && { backgroundColor: TONES[tone].bg }]}><Text style={[s.countText, tone && { color: TONES[tone].fg }]}>{count}</Text></View> : null}
      <View style={{ flex: 1 }} />
      {action ? (
        <TouchableOpacity onPress={() => { tap(); action.onPress(); }} hitSlop={6} style={s.action} accessibilityRole="button" accessibilityLabel={action.label}>
          <action.icon size={14} color={INK} strokeWidth={2.3} />
          <Text style={s.actionText}>{action.label}</Text>
        </TouchableOpacity>
      ) : null}
      {link && onLink ? (
        <TouchableOpacity onPress={() => { tap(); onLink(); }} hitSlop={8} style={s.link} accessibilityRole="button">
          <Text style={s.linkText}>{link}</Text>
          <ChevronRight size={15} color={MUTED} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 2, minHeight: 28 },
  tile: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  h2: { flexShrink: 1, fontSize: 18, fontWeight: '700', color: INK, letterSpacing: -0.3 },
  count: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E9E9EC' },
  countText: { fontSize: 12, fontWeight: '700', color: INK, fontVariant: ['tabular-nums'] },
  action: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: '#ECECEF' },
  actionText: { fontSize: 13, fontWeight: '700', color: INK },
  link: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  linkText: { fontSize: 14, fontWeight: '500', color: MUTED },
});
