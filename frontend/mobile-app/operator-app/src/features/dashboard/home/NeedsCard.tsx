/**
 * Home's top card: what needs you, as one tile per kind that has something in
 * it (never a 0 tile), most important first: Not started, No GPS, Photos to
 * send, Check stop times… (Lazin, 15 Nov #9642–#9643: "the notifications on
 * top, then Monthly / Extra as the main thing; Done / On the road isn't needed
 * at the top"). The old ring of done / on the road / to start is gone — those
 * counts live in Monthly | Extra and Live trips — and so are the split bar and
 * the folded chip row, which said the same thing a third and fourth way.
 * Three tiles, "Show N more" up to six. A tile opens that kind's own page; "To
 * do" opens Notifications → To do. Nothing pending → one quiet "All clear" line.
 */
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, LayoutAnimation } from 'react-native';
import { ChevronDown, ChevronRight, CircleCheckBig } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import type { ActionKind, Urgency } from '../actions/actionModel';
import { KIND } from '../actions/NeedsAction';
import { INK, LINE, MUTED, tap } from '../../notifications/components/parts';
import { TILE_LABEL, type NeedTile } from './needsTiles';

const FIRST = 3;
const MOST = 6;
/** A tile's colour comes from its most urgent item: red now, amber today, quiet for later. */
const TILE: Record<Urgency, { bg: string; fg: string }> = {
  now: { bg: 'rgba(217,45,32,0.30)', fg: '#FECACA' },
  today: { bg: 'rgba(245,158,11,0.20)', fg: '#FDE68A' },
  watch: { bg: 'rgba(255,255,255,0.08)', fg: 'rgba(255,255,255,0.72)' },
};

export function NeedsCard({ needs, loading, onTodo, onKind }: {
  /** From needTiles(): only kinds with items, most important first. */
  needs: NeedTile[];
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

  if (loading && !needs.length) return <View style={[s.card, { height: 132, opacity: 0.9 }]} />;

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
    <View style={s.card}>
      <View style={s.head}>
        <Text style={s.title} numberOfLines={1} accessibilityRole="header">
          {total} {total === 1 ? 'thing needs' : 'things need'} you
        </Text>
        {urgent > 0 ? (
          <View style={s.urgent}>
            <View style={s.urgentDot} />
            <Text style={s.urgentText}>{urgent} urgent</Text>
          </View>
        ) : null}
        <View style={{ flex: 1 }} />
        <TouchableOpacity style={s.todoBtn} onPress={() => { tap(); onTodo(); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="Open To do">
          <Text style={s.todo}>To do</Text>
          <ChevronRight size={15} color="rgba(255,255,255,0.7)" />
        </TouchableOpacity>
      </View>

      <View style={s.tiles}>
        {shown.map((t) => {
          const tone = TILE[t.urgency];
          const Icon = KIND[t.kind].icon;
          return (
            <TouchableOpacity
              key={t.kind}
              style={[s.tile, { backgroundColor: tone.bg }]}
              onPress={() => { tap(); onKind(t.kind); }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`${t.count} ${TILE_LABEL[t.kind]}`}
            >
              <View style={s.tileTop}>
                <Text style={s.tileNum}>{t.count}</Text>
                <Icon size={15} color={tone.fg} strokeWidth={2.3} />
              </View>
              <Text style={[s.tileLabel, { color: tone.fg }]} numberOfLines={2}>{TILE_LABEL[t.kind]}</Text>
            </TouchableOpacity>
          );
        })}
        {/* Keep a part-filled last row's tiles the same width as the rest. */}
        {Array.from({ length: (3 - (shown.length % 3)) % 3 }, (_, i) => <View key={`pad${i}`} style={s.tilePad} />)}
      </View>

      {more > 0 ? (
        <TouchableOpacity style={s.more} onPress={toggle} activeOpacity={0.6} accessibilityRole="button" accessibilityState={{ expanded: open }}>
          <Text style={s.moreText}>{open ? 'Show less' : `Show ${more} more`}</Text>
          <View style={open ? { transform: [{ rotate: '180deg' }] } : undefined}>
            <ChevronDown size={15} color="rgba(255,255,255,0.7)" />
          </View>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: INK, borderRadius: 24, padding: 16, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28 },
  title: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: Colors.white },
  urgent: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  urgentDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#F04438' },
  urgentText: { fontSize: 13, fontWeight: '600', color: '#FECACA' },
  todoBtn: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  todo: { fontSize: 13, color: 'rgba(255,255,255,0.7)' },

  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { flexGrow: 1, flexBasis: '30%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, gap: 2 },
  tilePad: { flexGrow: 1, flexBasis: '30%' },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tileNum: { fontSize: 20, fontWeight: '800', color: Colors.white, fontVariant: ['tabular-nums'] },
  tileLabel: { fontSize: 12, fontWeight: '600', lineHeight: 16 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 26 },
  moreText: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.75)' },

  clear: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.white, borderRadius: 18, borderWidth: 1, borderColor: LINE, paddingHorizontal: 14, paddingVertical: 14 },
  clearText: { flex: 1, fontSize: 14, fontWeight: '600', color: INK },
});
