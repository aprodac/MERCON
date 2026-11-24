/**
 * The operator app's shared building blocks (design system, phase 1 of
 * docs/OPERATOR_UI_UX_UPGRADE_PLAN.md). Each is the Trip details way of doing it, so every
 * screen that uses them looks and behaves the same.
 */
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { color, gutter, radius, tone as tones, type, type Tone } from './tokens';

export const tap = () => { Haptics.selectionAsync().catch(() => {}); };

/** A status in plain words with its tone: "On the road" blue, "Late 40 min" red. One look everywhere. */
export function StatusPill({ label, tone = 'gray', dot = true, solid, size = 'md' }: {
  label: string; tone?: Tone; dot?: boolean; solid?: boolean; size?: 'sm' | 'md';
}) {
  const t = tones[tone];
  const sm = size === 'sm';
  return (
    <View style={[st.pill, sm && st.pillSm, { backgroundColor: solid ? t.dot : t.bg }]} accessibilityLabel={label}>
      {dot && !solid ? <View style={[st.pillDot, { backgroundColor: t.dot }]} /> : null}
      <Text style={[st.pillText, sm && st.pillTextSm, { color: solid ? '#fff' : t.fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

/**
 * A small icon + word tag for what something *is* — trip no., time, Monthly / Extra, round trip,
 * size, plate (UI/UX plan rule 6: pictures, not sentences). `strong` = the dark trip-number tag.
 */
export function Tag({ icon: Icon, text, tone = 'gray', strong, mono }: { icon?: LucideIcon; text: string; tone?: Tone; strong?: boolean; mono?: boolean }) {
  const t = tones[tone];
  const fg = strong ? '#fff' : t.fg;
  return (
    <View style={[st.tag, { backgroundColor: strong ? color.ink : t.bg }]}>
      {Icon ? <Icon size={12} color={fg} strokeWidth={2.4} /> : null}
      <Text style={[st.tagText, { color: fg }, (strong || mono) && type.number, strong && { letterSpacing: 0.3 }]} numberOfLines={1}>{text}</Text>
    </View>
  );
}

/** A white card with the standard border and radius; `onPress` makes the whole card the button. */
export function Card({ children, style, onPress, padded = true, accessibilityLabel }: {
  children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; padded?: boolean; accessibilityLabel?: string;
}) {
  if (!onPress) return <View style={[st.card, padded && st.cardPad, style]}>{children}</View>;
  return (
    <Pressable onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [st.card, padded && st.cardPad, pressed && st.pressed, style]}>
      {children}
    </Pressable>
  );
}

/** Icon on a soft tone tile — the same thing is the same colour everywhere. */
export function IconTile({ icon: Icon, tone = 'gray', size = 40 }: { icon: LucideIcon; tone?: Tone; size?: number }) {
  const t = tones[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: radius.tile, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon size={Math.round(size * 0.45)} color={t.fg} strokeWidth={2.2} />
    </View>
  );
}

/**
 * One compact list row: leading (avatar / icon tile), title, a sub line, and a trailing pill or
 * value. Rows sit in a `Card padded={false}` separated by hairlines — about twice as many on a
 * screen as the old tall cards. Only the row is tappable; put no other button inside it.
 */
export function ListRow({ leading, title, sub, meta, trailing, onPress, first, chevron = !!onPress, accessibilityLabel }: {
  leading?: React.ReactNode; title: string; sub?: string | null; meta?: React.ReactNode; trailing?: React.ReactNode;
  onPress?: () => void; first?: boolean; chevron?: boolean; accessibilityLabel?: string;
}) {
  const body = (
    <>
      {leading}
      <View style={st.rowMain}>
        <Text style={st.rowTitle} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={st.rowSub} numberOfLines={1}>{sub}</Text> : null}
        {meta}
      </View>
      {trailing ? <View style={{ alignSelf: 'center' }}>{trailing}</View> : null}
      {chevron ? <ChevronRight size={18} color={color.faint} /> : null}
    </>
  );
  if (!onPress) return <View style={[st.row, !first && st.rowLine]}>{body}</View>;
  return (
    <Pressable onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? [title, sub].filter(Boolean).join(', ')}
      style={({ pressed }) => [st.row, !first && st.rowLine, pressed && { backgroundColor: color.page }]}>
      {body}
    </Pressable>
  );
}

/** A section's small uppercase label with its count and an optional link on the right. */
export function SectionLabel({ title, count, tone, action, onAction }: { title: string; count?: number; tone?: Tone; action?: string; onAction?: () => void }) {
  return (
    <View style={st.section}>
      <Text style={[type.section, tone && { color: tones[tone].dot }]}>{title}</Text>
      {count != null ? <Text style={st.sectionCount}>{count}</Text> : null}
      <View style={{ flex: 1 }} />
      {action && onAction ? <Text style={st.sectionLink} onPress={() => { tap(); onAction(); }} accessibilityRole="button">{action}</Text> : null}
    </View>
  );
}

/** Nothing to show: icon, one plain line of what it means, optionally what to do. */
export function EmptyState({ icon: Icon, tone = 'gray', title, text, action, onAction }: {
  icon: LucideIcon; tone?: Tone; title: string; text?: string; action?: string; onAction?: () => void;
}) {
  return (
    <View style={st.empty}>
      <IconTile icon={Icon} tone={tone} size={56} />
      <Text style={st.emptyTitle}>{title}</Text>
      {text ? <Text style={st.emptyText}>{text}</Text> : null}
      {action && onAction ? <Button label={action} kind="secondary" onPress={onAction} style={{ marginTop: 8, alignSelf: 'center' }} /> : null}
    </View>
  );
}

/** primary = dark ink (the app's one main button), brand = orange, wa = WhatsApp, secondary = quiet grey. */
export function Button({ label, onPress, kind = 'primary', icon: Icon, loading, disabled, style, accessibilityLabel }: {
  label: string; onPress: () => void; kind?: 'primary' | 'brand' | 'wa' | 'secondary'; icon?: LucideIcon;
  loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; accessibilityLabel?: string;
}) {
  const bg = kind === 'primary' ? color.ink : kind === 'brand' ? color.brand : kind === 'wa' ? color.wa : color.fill;
  const fg = kind === 'secondary' ? color.ink : '#fff';
  return (
    <Pressable onPress={() => { tap(); onPress(); }} disabled={disabled || loading} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!(disabled || loading) }}
      style={({ pressed }) => [st.btn, { backgroundColor: bg }, (disabled || loading) && { opacity: 0.5 }, pressed && st.pressed, style]}>
      {loading ? <ActivityIndicator color={fg} /> : Icon ? <Icon size={18} color={fg} strokeWidth={2.4} /> : null}
      <Text style={[st.btnText, { color: fg }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/**
 * The fixed action bar at the bottom of a screen, like Trip details: the one next step, always
 * in reach. An optional status line above the buttons ("✓ #3 saved · Load 23:08").
 */
export function BottomBar({ children, note, noteTone }: { children: React.ReactNode; note?: string | null; noteTone?: Tone }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[st.bar, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>
      {note ? <Text style={[st.barNote, noteTone && { color: tones[noteTone].fg }]} numberOfLines={1}>{note}</Text> : null}
      <View style={st.barRow}>{children}</View>
    </View>
  );
}

/** Small number tile for a summary: big number, label under it. */
export function Stat({ value, label, tone }: { value: string | number; label: string; tone?: Tone }) {
  return (
    <View style={st.stat}>
      <Text style={[st.statValue, tone && { color: tones[tone].dot }]}>{value}</Text>
      <Text style={st.statLabel} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: radius.chip, paddingHorizontal: 9, paddingVertical: 3, alignSelf: 'flex-start' },
  pillSm: { paddingHorizontal: 7, paddingVertical: 2, gap: 4 },
  pillDot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontSize: 12, fontWeight: '700' },
  pillTextSm: { fontSize: 11 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3.5, flexShrink: 0 },
  tagText: { fontSize: 12, fontWeight: '700' },
  card: { backgroundColor: color.surface, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, overflow: 'hidden' },
  cardPad: { padding: 16 },
  pressed: { opacity: 0.85 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 64 },
  rowLine: { borderTopWidth: 1, borderTopColor: color.hair },
  rowMain: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { ...type.strong, fontSize: 15 },
  rowSub: type.sub,
  section: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, marginBottom: 8, marginTop: 4 },
  sectionCount: { ...type.caption, color: color.faint, ...type.number },
  sectionLink: { fontSize: 13, fontWeight: '700', color: color.ink },
  empty: { alignItems: 'center', paddingTop: 48, paddingHorizontal: 32, gap: 6 },
  emptyTitle: { ...type.heading, marginTop: 8, textAlign: 'center' },
  emptyText: { ...type.sub, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  btn: { height: 52, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16 },
  btnText: { fontSize: 16, fontWeight: '700', flexShrink: 1 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: gutter - 2, paddingTop: 10, gap: 8, backgroundColor: 'rgba(255,255,255,0.98)', borderTopWidth: 1, borderTopColor: color.line },
  barNote: { ...type.caption, fontSize: 13, paddingHorizontal: 4 },
  barRow: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2 },
  statValue: { fontSize: 22, fontWeight: '800', color: color.ink, ...type.number },
  statLabel: type.caption,
});
