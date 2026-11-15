/**
 * Home's top section: two charcoal KPI cards, Delayed and Expiring documents
 * (owner, 15 Nov: "keep only 2 KPI cards… charcoal"), above Monthly | Extra
 * (Lazin, 15 Nov #9642–#9643: alerts on top, Monthly / Extra as the main thing).
 * Each card: its line icon, the count, the name and which trip / document it
 * is about ("TRP-0340 is delayed +2 more"); an "Urgent" tag when any of them is.
 * Both always show (0 is an answer too); a card opens that kind's page. Every
 * other kind of to-do lives on Notifications → To do, linked from the heading.
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Clock, FileClock } from 'lucide-react-native';
import type { ActionItem, ActionKind } from '../actions/actionModel';
import { INK, tap } from '../../notifications/components/parts';
import type { NeedTile } from './needsTiles';
import { SectionHead } from './SectionHead';

const CARDS: { kind: ActionKind; label: string; icon: typeof Clock; none: string }[] = [
  { kind: 'delayed', label: 'Delayed', icon: Clock, none: 'Every trip on time' },
  { kind: 'expiry', label: 'Expiring documents', icon: FileClock, none: 'Nothing expiring this week' },
];

/** "TRP-0340 is delayed", or "TRP-0340 is delayed +2 more". */
function aboutLine(kind: ActionKind, items: ActionItem[]): string | null {
  const mine = items.filter((i) => i.kind === kind);
  const lead = mine.find((i) => i.urgency === 'now') ?? mine[0];
  if (!lead) return null;
  return mine.length > 1 ? `${lead.title} +${mine.length - 1} more` : lead.title;
}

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

  return (
    <View style={{ gap: 10 }}>
      <SectionHead title="Needs you" link={total ? `All ${total} to do` : 'To do'} onLink={onTodo} />
      <View style={s.row}>
        {CARDS.map((c) => {
          const tile = needs.find((t) => t.kind === c.kind);
          const count = tile?.count ?? 0;
          const urgent = (tile?.urgent ?? 0) > 0;
          const about = count ? aboutLine(c.kind, items) : c.none;
          const Icon = c.icon;
          return (
            <TouchableOpacity
              key={c.kind}
              style={s.card}
              onPress={() => { tap(); onKind(c.kind); }}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`${count} ${c.label}${urgent ? ', urgent' : ''}${about ? `: ${about}` : ''}`}
            >
              <View style={s.top}>
                <View style={[s.icon, count ? (urgent ? s.iconRed : s.iconAmber) : null]}>
                  <Icon size={18} color={count ? (urgent ? '#FECACA' : '#FDE68A') : 'rgba(255,255,255,0.8)'} strokeWidth={2.3} />
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={s.num}>{loading && !tile ? '–' : count}</Text>
                  {urgent ? <View style={s.tag}><Text style={s.tagText}>Urgent</Text></View> : null}
                </View>
              </View>
              <Text style={s.label} numberOfLines={1}>{c.label}</Text>
              {about ? <Text style={s.about} numberOfLines={2}>{about}</Text> : null}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  card: { flex: 1, minHeight: 132, backgroundColor: INK, borderRadius: 22, padding: 14, gap: 2 },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 10 },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)' },
  iconRed: { backgroundColor: 'rgba(217,45,32,0.35)' },
  iconAmber: { backgroundColor: 'rgba(245,158,11,0.25)' },
  num: { fontSize: 26, fontWeight: '800', color: '#FFFFFF', fontVariant: ['tabular-nums'], letterSpacing: -0.6, lineHeight: 28 },
  tag: { borderRadius: 7, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: 'rgba(217,45,32,0.45)' },
  tagText: { fontSize: 10.5, fontWeight: '800', color: '#FECACA', letterSpacing: 0.2 },
  label: { fontSize: 14.5, fontWeight: '800', color: '#FFFFFF' },
  about: { fontSize: 12, fontWeight: '500', color: 'rgba(255,255,255,0.65)', lineHeight: 16 },
});
