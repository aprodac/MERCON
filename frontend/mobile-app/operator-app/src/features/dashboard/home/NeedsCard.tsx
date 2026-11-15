/**
 * Home's top section: what needs you, one card per kind that has something in
 * it (never a 0 card), most important first: Not started, No GPS, Photos to
 * send, Check stop times… (Lazin, 15 Nov #9642–#9643: "the notifications on
 * top, then Monthly / Extra as the main thing; Done / On the road isn't needed
 * at the top"). Each kind is its own card (owner, 15 Nov: "split into separate
 * cards") in a two-column grid: icon, count, the kind, and which trip or truck
 * it is about ("TRP-0340 is delayed", "+2 more"). Red for urgent, amber for
 * today, quiet for later. Four cards, "Show N more" up to eight. A card opens
 * that kind's page; "To do" opens Notifications → To do. Nothing pending → one
 * quiet "All clear" line.
 */
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, LayoutAnimation } from 'react-native';
import { ChevronDown, ChevronRight, CircleCheckBig } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import type { ActionItem, ActionKind, Urgency } from '../actions/actionModel';
import { KIND } from '../actions/NeedsAction';
import { INK, LINE, MUTED, tap } from '../../notifications/components/parts';
import { TILE_LABEL, type NeedTile } from './needsTiles';
import { SectionHead } from './SectionHead';

const FIRST = 4;
const MOST = 8;
/** A card's colour comes from its most urgent item: red now, amber today, quiet for later. */
const TONE: Record<Urgency, { bg: string; border: string; icon: string; iconBg: string; label: string }> = {
  now: { bg: '#FEF3F2', border: '#FECDCA', icon: '#D92D20', iconBg: '#FEE4E2', label: '#B42318' },
  today: { bg: '#FFFAEB', border: '#FEDF89', icon: '#B54708', iconBg: '#FEF0C7', label: '#93370D' },
  watch: { bg: Colors.white, border: LINE, icon: '#52525B', iconBg: '#F1F1F4', label: INK },
};

/** "TRP-0340 is delayed", or "TRP-0340 is delayed +2 more". */
function aboutLine(t: NeedTile, items: ActionItem[]): string | null {
  const mine = items.filter((i) => i.kind === t.kind);
  const lead = mine.find((i) => i.urgency === t.urgency) ?? mine[0];
  if (!lead) return null;
  return t.count > 1 ? `${lead.title} +${t.count - 1} more` : lead.title;
}

export function NeedsCard({ needs, items, loading, onTodo, onKind }: {
  /** From needTiles(): only kinds with items, most important first. */
  needs: NeedTile[];
  /** The items behind the cards, for the "which trip" line. */
  items: ActionItem[];
  loading: boolean;
  onTodo: () => void;
  onKind: (kind: ActionKind) => void;
}) {
  const [open, setOpen] = useState(false);
  const total = needs.reduce((n, t) => n + t.count, 0);
  const urgent = needs.reduce((n, t) => n + t.urgent, 0);
  const shown = needs.slice(0, open ? MOST : FIRST);
  const more = Math.min(needs.length, MOST) - FIRST;
  const toggle = () => {
    tap();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen((o) => !o);
  };

  if (loading && !needs.length) {
    return (
      <View style={s.grid}>
        {[0, 1].map((i) => <View key={i} style={[s.card, s.skel]} />)}
      </View>
    );
  }

  if (!total) {
    return (
      <TouchableOpacity style={s.clear} onPress={() => { tap(); onTodo(); }} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Nothing needs you right now. Open To do">
        <CircleCheckBig size={18} color="#16A34A" strokeWidth={2.4} />
        <Text style={s.clearText}>All clear — nothing needs you right now</Text>
        <ChevronRight size={16} color={MUTED} />
      </TouchableOpacity>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <SectionHead title={urgent ? `Needs you · ${urgent} urgent` : 'Needs you'} count={total} link="To do" onLink={onTodo} />
      <View style={s.grid}>
        {shown.map((t) => {
          const tone = TONE[t.urgency];
          const Icon = KIND[t.kind].icon;
          const about = aboutLine(t, items);
          return (
            <TouchableOpacity
              key={t.kind}
              style={[s.card, { backgroundColor: tone.bg, borderColor: tone.border }, shown.length === 1 && s.cardFull]}
              onPress={() => { tap(); onKind(t.kind); }}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`${t.count} ${TILE_LABEL[t.kind]}${about ? `: ${about}` : ''}`}
            >
              <View style={s.top}>
                <View style={[s.icon, { backgroundColor: tone.iconBg }]}><Icon size={16} color={tone.icon} strokeWidth={2.3} /></View>
                <Text style={s.num}>{t.count}</Text>
              </View>
              <Text style={[s.label, { color: tone.label }]} numberOfLines={1}>{TILE_LABEL[t.kind]}</Text>
              {about ? <Text style={s.about} numberOfLines={2}>{about}</Text> : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {more > 0 ? (
        <TouchableOpacity style={s.more} onPress={toggle} activeOpacity={0.6} accessibilityRole="button" accessibilityState={{ expanded: open }}>
          <Text style={s.moreText}>{open ? 'Show less' : `Show ${more} more`}</Text>
          <View style={open ? { transform: [{ rotate: '180deg' }] } : undefined}>
            <ChevronDown size={15} color={MUTED} />
          </View>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { flexGrow: 1, flexBasis: '45%', minHeight: 112, borderRadius: 18, borderWidth: 1, padding: 12, gap: 4 },
  cardFull: { flexBasis: '100%' },
  skel: { backgroundColor: '#ECECEF', borderColor: '#ECECEF' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  icon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  num: { fontSize: 24, fontWeight: '800', color: INK, fontVariant: ['tabular-nums'], letterSpacing: -0.5 },
  label: { fontSize: 14, fontWeight: '800' },
  about: { fontSize: 12, fontWeight: '500', color: MUTED, lineHeight: 16 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 30 },
  moreText: { fontSize: 13, fontWeight: '700', color: MUTED },

  clear: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.white, borderRadius: 18, borderWidth: 1, borderColor: LINE, paddingHorizontal: 14, paddingVertical: 14 },
  clearText: { flex: 1, fontSize: 14, fontWeight: '600', color: INK },
});
