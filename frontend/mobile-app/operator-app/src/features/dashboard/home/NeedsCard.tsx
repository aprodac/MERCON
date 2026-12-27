/**
 * Home's top section: four charcoal KPI cards in a 2 × 2 grid (owner, 18 Nov: "4 KPI cards,
 * remove the descriptions") above Monthly | Extra (Lazin, 15 Nov #9642–#9643):
 *   Check timestamp (photos / screenshots whose stop times need a check) · Photos to send (driver
 *   updates not yet sent to the customer) · Delayed · Expiring documents.
 * Each card is its icon, the count and its name. Each has its own colour (Check timestamp sky,
 * Photos green, Delayed red, Expiring amber): a solid icon and a soft glow while it has work, dimmed
 * at 0; "2 now" when some are urgent (22 Nov). 0 is an answer too, so all four always show. Every other
 * kind of to-do lives on Notifications → To do, linked from the heading.
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Clock, FileClock, ImageUp, Send, BellRing } from 'lucide-react-native';
import type { ActionItem, ActionKind } from '../actions/actionModel';
import { INK, tap } from '../../notifications/components/parts';
import { tone as TONES, type Tone } from '@/ui/tokens';
import { homeItems, type NeedTile } from './needsTiles';
import { SectionHead } from './SectionHead';

type Count = (items: ActionItem[]) => number;
const items0: Count = (items) => items.length;

// Lazin's daily work first, in his words (21 Nov #10076: "Photos to send" says what to do, "Trips to
// forward" could be read as something else; "Check timestamp" instead of "Images to verify").
// Each card has its own colour (owner, 22 Nov: "KPI cards — a bit of design improvement", "the page lacks life").
const CARDS: { kind: ActionKind; label: string; icon: typeof Clock; tone: Tone; count: Count }[] = [
  // One item per trip; the card counts the images waiting for a check.
  { kind: 'time-check', label: 'Check timestamp', icon: ImageUp, tone: 'sky', count: (items) => items.reduce((n, i) => n + (i.qty ?? 1), 0) },
  // One item per photo set, as the list it opens: every send lowers the number (a trip has several sets).
  { kind: 'photos', label: 'Photos to send', icon: Send, tone: 'green', count: items0 },
  { kind: 'delayed', label: 'Delayed', icon: Clock, tone: 'red', count: items0 },
  { kind: 'expiry', label: 'Expiring documents', icon: FileClock, tone: 'amber', count: items0 },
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
          const t = TONES[c.tone];
          const busy = count > 0;
          return (
            <TouchableOpacity
              key={c.kind}
              style={s.card}
              onPress={() => { tap(); onKind(c.kind); }}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`${count} ${c.label}${urgent ? ', urgent' : ''}`}
            >
              {/* A soft glow of the card's colour in its corner — only while it has work. */}
              {busy ? <View style={[s.glow, { backgroundColor: t.dot }]} /> : null}
              <View style={s.top}>
                <View style={[s.icon, busy && { backgroundColor: t.dot }]}>
                  <Icon size={18} color={busy ? '#fff' : 'rgba(255,255,255,0.55)'} strokeWidth={2.4} />
                </View>
                <Text style={[s.num, !busy && s.numZero]}>{loading && !tile ? '–' : count}</Text>
              </View>
              <View style={s.bottom}>
                <Text style={[s.label, !busy && s.labelZero]} numberOfLines={1}>{c.label}</Text>
                {urgent && tile ? <View style={s.urgent}><View style={s.urgentDot} /><Text style={s.urgentText}>{`${tile.urgent} now`}</Text></View> : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { flexBasis: '47%', flexGrow: 1, backgroundColor: INK, borderRadius: 22, padding: 14, gap: 12, overflow: 'hidden' },
  glow: { position: 'absolute', right: -34, top: -34, width: 110, height: 110, borderRadius: 55, opacity: 0.22 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  num: { fontSize: 28, fontWeight: '800', color: '#FFFFFF', fontVariant: ['tabular-nums'], letterSpacing: -0.6, lineHeight: 30 },
  numZero: { color: 'rgba(255,255,255,0.4)' },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { flexShrink: 1, fontSize: 14.5, fontWeight: '800', color: '#FFFFFF' },
  labelZero: { color: 'rgba(255,255,255,0.6)' },
  urgent: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto', paddingHorizontal: 7, height: 20, borderRadius: 10, backgroundColor: 'rgba(217,45,32,0.3)' },
  urgentDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FF8A80' },
  urgentText: { fontSize: 11, fontWeight: '800', color: '#FFD3CF' },
});
