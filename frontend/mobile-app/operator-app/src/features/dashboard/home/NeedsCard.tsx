/**
 * Home's top section: four charcoal KPI cards in a 2 × 2 grid (owner, 18 Nov: "4 KPI cards,
 * remove the descriptions") above Monthly | Extra (Lazin, 15 Nov #9642–#9643):
 *   Check timestamp (photos / screenshots whose stop times need a check) · Photos to send (driver
 *   updates not yet sent to the customer) · Delayed · Expiring documents.
 * Each card is its icon, the count and its name — nothing else; the icon turns red when one is
 * urgent. 0 is an answer too, so all four always show; a card opens that kind's page. Every other
 * kind of to-do lives on Notifications → To do, linked from the heading.
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Clock, FileClock, ImageUp, Send, BellRing } from 'lucide-react-native';
import type { ActionItem, ActionKind } from '../actions/actionModel';
import { INK, tap } from '../../notifications/components/parts';
import { homeItems, type NeedTile } from './needsTiles';
import { SectionHead } from './SectionHead';

type Count = (items: ActionItem[]) => number;
const items0: Count = (items) => items.length;

// Lazin's daily work first, in his words (21 Nov #10076: "Photos to send" says what to do, "Trips to
// forward" could be read as something else; "Check timestamp" instead of "Images to verify").
const CARDS: { kind: ActionKind; label: string; icon: typeof Clock; count: Count }[] = [
  // One item per trip; the card counts the images waiting for a check.
  { kind: 'time-check', label: 'Check timestamp', icon: ImageUp, count: (items) => items.reduce((n, i) => n + (i.qty ?? 1), 0) },
  // One item per photo set; the card counts trips.
  { kind: 'photos', label: 'Photos to send', icon: Send, count: (items) => new Set(items.map((i) => i.tripId ?? i.key)).size },
  { kind: 'delayed', label: 'Delayed', icon: Clock, count: items0 },
  { kind: 'expiry', label: 'Expiring documents', icon: FileClock, count: items0 },
];

export function NeedsCard({ needs, items, loading, onTodo, onKind }: {
  /** From needTiles(): only kinds with items. */
  needs: NeedTile[];
  /** The items behind the cards, for the "which trip" line. */
  items: ActionItem[];
  loading: boolean;
  onTodo: () => void;
  onKind: (kind: ActionKind) => void;
}) {
  const total = needs.reduce((n, t) => n + t.count, 0);
  const shown = new Set(homeItems(items).map((i) => i.kind));

  return (
    <View style={{ gap: 10 }}>
      <SectionHead title="Needs you" icon={BellRing} tone="red" link={total ? `All ${total} to do` : 'To do'} onLink={onTodo} />
      <View style={s.grid}>
        {CARDS.map((c) => {
          const tile = needs.find((t) => t.kind === c.kind);
          const count = shown.has(c.kind) ? c.count(items.filter((i) => i.kind === c.kind)) : 0;
          const urgent = (tile?.urgent ?? 0) > 0;
          const Icon = c.icon;
          return (
            <TouchableOpacity
              key={c.kind}
              style={s.card}
              onPress={() => { tap(); onKind(c.kind); }}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`${count} ${c.label}${urgent ? ', urgent' : ''}`}
            >
              <View style={s.top}>
                <View style={[s.icon, count ? (urgent ? s.iconRed : s.iconAmber) : null]}>
                  <Icon size={18} color={count ? (urgent ? '#FECACA' : '#FDE68A') : 'rgba(255,255,255,0.8)'} strokeWidth={2.3} />
                </View>
                <Text style={s.num}>{loading && !tile ? '–' : count}</Text>
              </View>
              <Text style={s.label} numberOfLines={1}>{c.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { flexBasis: '47%', flexGrow: 1, backgroundColor: INK, borderRadius: 22, padding: 14, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)' },
  iconRed: { backgroundColor: 'rgba(217,45,32,0.35)' },
  iconAmber: { backgroundColor: 'rgba(245,158,11,0.25)' },
  num: { fontSize: 26, fontWeight: '800', color: '#FFFFFF', fontVariant: ['tabular-nums'], letterSpacing: -0.6, lineHeight: 28 },
  label: { fontSize: 14.5, fontWeight: '800', color: '#FFFFFF' },
});
