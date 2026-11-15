/**
 * Home's top section: what needs you, one card per kind that has something in
 * it (never a 0 card), most important first: Not started, No GPS, Photos to
 * send, Check stop times… (Lazin, 15 Nov #9642–#9643: "the notifications on
 * top, then Monthly / Extra as the main thing; Done / On the road isn't needed
 * at the top"). Each kind is its own card (owner: "split into separate cards")
 * with a 3D emoji (owner: "3D emoji or assets"; Fluent Emoji, emoji3d.ts) on a
 * soft tile, the count, the kind and which trip it is about ("TRP-0340 is
 * delayed +2 more"). The tile and count are red for urgent, amber for today,
 * calm for later; urgent cards also say "Urgent". Four cards, "Show N more" up
 * to eight. A card opens that kind's page; "To do" opens Notifications → To do.
 * Nothing pending → one "All clear" card.
 */
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, LayoutAnimation } from 'react-native';
import { Image } from 'expo-image';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import type { ActionItem, ActionKind, Urgency } from '../actions/actionModel';
import { MUTED, INK, tap } from '../../notifications/components/parts';
import { TILE_LABEL, type NeedTile } from './needsTiles';
import { SectionHead } from './SectionHead';
import { ALL_CLEAR_EMOJI, KIND_EMOJI } from './emoji3d';

const FIRST = 4;
const MOST = 8;
/** The emoji's tile and the count take the most urgent item's colour. */
const TONE: Record<Urgency, { tile: string; num: string; tag: string | null; tagBg: string }> = {
  now: { tile: '#FFE9E6', num: '#D92D20', tag: 'Urgent', tagBg: '#FEE4E2' },
  today: { tile: '#FFF4DB', num: '#B54708', tag: 'Today', tagBg: '#FEF0C7' },
  watch: { tile: '#F2F2F5', num: INK, tag: null, tagBg: 'transparent' },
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
      <TouchableOpacity style={s.clear} onPress={() => { tap(); onTodo(); }} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="All clear, nothing needs you right now. Open To do">
        <Image source={ALL_CLEAR_EMOJI} style={{ width: 36, height: 36 }} contentFit="contain" />
        <View style={{ flex: 1 }}>
          <Text style={s.clearTitle}>All clear</Text>
          <Text style={s.clearSub}>Nothing needs you right now</Text>
        </View>
        <ChevronRight size={16} color={MUTED} />
      </TouchableOpacity>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <SectionHead title="Needs you" count={total} link="To do" onLink={onTodo} />
      <View style={s.grid}>
        {shown.map((t) => {
          const tone = TONE[t.urgency];
          const about = aboutLine(t, items);
          return (
            <TouchableOpacity
              key={t.kind}
              style={[s.card, shown.length === 1 && s.cardFull]}
              onPress={() => { tap(); onKind(t.kind); }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`${t.count} ${TILE_LABEL[t.kind]}${tone.tag ? `, ${tone.tag.toLowerCase()}` : ''}${about ? `: ${about}` : ''}`}
            >
              <View style={s.top}>
                <View style={[s.tile, { backgroundColor: tone.tile }]}>
                  <Image source={KIND_EMOJI[t.kind]} style={s.emoji} contentFit="contain" />
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={[s.num, { color: tone.num }]}>{t.count}</Text>
                  {tone.tag ? (
                    <View style={[s.tag, { backgroundColor: tone.tagBg }]}><Text style={[s.tagText, { color: tone.num }]}>{tone.tag}</Text></View>
                  ) : null}
                </View>
              </View>
              <Text style={s.label} numberOfLines={1}>{TILE_LABEL[t.kind]}</Text>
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

const SHADOW = { shadowColor: '#1F1F2E', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 } as const;

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { flexGrow: 1, flexBasis: '45%', minHeight: 132, backgroundColor: Colors.white, borderRadius: 22, padding: 14, gap: 2, ...SHADOW },
  cardFull: { flexBasis: '100%' },
  skel: { backgroundColor: '#ECECEF', shadowOpacity: 0, elevation: 0 },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 8 },
  tile: { width: 50, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  emoji: { width: 36, height: 36 },
  num: { fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -0.6, lineHeight: 28 },
  tag: { borderRadius: 7, paddingHorizontal: 6, paddingVertical: 2 },
  tagText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.2 },
  label: { fontSize: 14.5, fontWeight: '800', color: INK, letterSpacing: -0.1 },
  about: { fontSize: 12, fontWeight: '500', color: MUTED, lineHeight: 16 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 30 },
  moreText: { fontSize: 13, fontWeight: '700', color: MUTED },

  clear: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: Colors.white, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 12, ...SHADOW },
  clearTitle: { fontSize: 15, fontWeight: '800', color: INK },
  clearSub: { fontSize: 12.5, color: MUTED, marginTop: 1 },
});
