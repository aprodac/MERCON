/**
 * Select several rows and act on them at once — one look on every list.
 *
 *   useSelection(visibleIds)   which rows are ticked. Only rows still on screen count, so a
 *                              search or filter that hides a ticked row also leaves it out of
 *                              the action (no deleting what you can't see).
 *   <SelectToggle>             the "Select" / "Done" pill next to a list's count.
 *   <SelectBox>                the tick box (on, partly on for a group, or off-limits).
 *   <SelectionBar>             floats above the tab bar while selecting:
 *                                ✕   3 selected  of 24          [Select all 24]
 *                                [ Status ]  [ PDF ]  [ 🗑 Delete ]
 *
 * Long-press a row to start selecting; tap rows to tick them; ✕ or Done stops.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Check, CheckCheck, Minus, X, type LucideIcon } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';

const INK = '#3E3C3D';
const MUTED = '#6B6B76';
const RED = '#D92D20';
const tick = () => Haptics.selectionAsync().catch(() => {});

export interface Selection {
  /** True while the list is in select mode. */
  selecting: boolean;
  start: (firstId?: string) => void;
  stop: () => void;
  has: (id: string) => boolean;
  toggle: (id: string) => void;
  /** Tick every id given (or untick them all when every one is already ticked). */
  toggleMany: (ids: string[]) => void;
  /** The ticked ids that are still on screen, in screen order. */
  ids: string[];
  count: number;
  /** Every visible row ticked. */
  allOn: boolean;
  toggleAll: () => void;
}

export function useSelection(visibleIds: string[]): Selection {
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const ids = useMemo(() => (picked ? visibleIds.filter((id) => picked.has(id)) : []), [picked, visibleIds]);
  const allOn = visibleIds.length > 0 && ids.length === visibleIds.length;

  const start = useCallback((firstId?: string) => {
    tick();
    setPicked(new Set(firstId ? [firstId] : []));
  }, []);
  const stop = useCallback(() => setPicked(null), []);
  const toggle = useCallback((id: string) => {
    tick();
    setPicked((cur) => {
      const next = new Set(cur ?? []);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);
  const toggleMany = useCallback((group: string[]) => {
    tick();
    setPicked((cur) => {
      const next = new Set(cur ?? []);
      const every = group.every((id) => next.has(id));
      group.forEach((id) => (every ? next.delete(id) : next.add(id)));
      return next;
    });
  }, []);
  const toggleAll = useCallback(() => {
    tick();
    setPicked(allOn ? new Set() : new Set(visibleIds));
  }, [allOn, visibleIds]);

  return {
    selecting: picked !== null,
    start, stop, toggle, toggleMany, toggleAll, allOn, ids,
    count: ids.length,
    has: (id: string) => !!picked?.has(id),
  };
}

/** The tick box. `partial` = some of a group ticked; `disabled` = this row can't be picked. */
export function SelectBox({ on, partial, disabled, size = 22 }: { on: boolean; partial?: boolean; disabled?: boolean; size?: number }) {
  return (
    <View style={[s.box, { width: size, height: size, borderRadius: size * 0.3 }, (on || partial) && s.boxOn, disabled && s.boxOff]}>
      {on ? <Check size={size * 0.6} color="#fff" strokeWidth={3.2} /> : partial ? <Minus size={size * 0.6} color="#fff" strokeWidth={3.2} /> : null}
    </View>
  );
}

/** "Select" / "Done" — sits beside a list's count. */
/** `tall` matches a 46-high search box beside it. */
export function SelectToggle({ selecting, onPress, tall }: { selecting: boolean; onPress: () => void; tall?: boolean }) {
  return (
    <TouchableOpacity
      style={[s.toggle, tall && s.toggleTall, selecting && s.toggleOn]}
      onPress={() => { tick(); onPress(); }}
      activeOpacity={0.75}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={selecting ? 'Stop selecting' : 'Select several'}
    >
      {selecting ? null : <CheckCheck size={15} color={INK} strokeWidth={2.4} />}
      <Text style={[s.toggleText, selecting && { color: '#fff' }]}>{selecting ? 'Done' : 'Select'}</Text>
    </TouchableOpacity>
  );
}

export interface SelectionAction {
  key: string;
  label: string;
  Icon: LucideIcon;
  onPress: () => void;
  /** Red, filled: a delete. */
  danger?: boolean;
  /** Turned off even when rows are ticked (e.g. nothing ticked can take this action). */
  disabled?: boolean;
}

/**
 * The floating action bar. `bottom` clears the tab bar on tab screens (the default) —
 * pass a smaller one on screens without it.
 */
export function SelectionBar({
  selection, total, noun, actions, busy, bottom = 110,
}: {
  selection: Selection;
  /** How many rows are on screen (for "of 24" and "Select all 24"). */
  total: number;
  /** Singular and plural, e.g. ['quotation', 'quotations']. */
  noun: [string, string];
  actions: SelectionAction[];
  busy?: boolean;
  bottom?: number;
}) {
  if (!selection.selecting) return null;
  const n = selection.count;
  const none = n === 0;
  return (
    <View style={[s.bar, { bottom }]} accessibilityRole="toolbar">
      <View style={s.barTop}>
        <TouchableOpacity style={s.close} onPress={selection.stop} hitSlop={6} accessibilityRole="button" accessibilityLabel="Stop selecting">
          <X size={18} color={INK} strokeWidth={2.4} />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.count} numberOfLines={1} accessibilityLiveRegion="polite">
            {none ? `Select ${noun[1]}` : `${n} selected`}
          </Text>
          <Text style={s.sub} numberOfLines={1}>{none ? 'Tap rows to tick them' : `of ${total} ${total === 1 ? noun[0] : noun[1]} shown`}</Text>
        </View>
        {total > 0 ? (
          <TouchableOpacity style={s.all} onPress={selection.toggleAll} hitSlop={6} accessibilityRole="button">
            <SelectBox on={selection.allOn} partial={!selection.allOn && n > 0} size={18} />
            <Text style={s.allText}>{selection.allOn ? 'Clear' : `All ${total}`}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <View style={s.actions}>
        {busy ? (
          <View style={s.busy}><ActivityIndicator color={Colors.primary} /><Text style={s.sub}>Working…</Text></View>
        ) : actions.map(({ key, label, Icon, onPress, danger, disabled }) => {
          const off = none || disabled;
          return (
            <TouchableOpacity
              key={key}
              style={[s.action, danger && s.actionDanger, off && { opacity: 0.4 }]}
              disabled={off}
              onPress={onPress}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ disabled: off }}
              accessibilityLabel={n ? `${label} ${n} selected` : label}
            >
              <Icon size={16} color={danger ? '#fff' : INK} strokeWidth={2.4} />
              <Text style={[s.actionText, danger && { color: '#fff' }]} numberOfLines={1}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

/** Extra space under a list while the bar is up, so its last rows can scroll clear of it. */
export const SELECTING_LIST_PADDING = 260;

const s = StyleSheet.create({
  box: { borderWidth: 2, borderColor: '#B8BCC8', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  boxOff: { backgroundColor: '#F1F1F3', borderColor: '#E4E4E7' },

  toggle: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E4E4E7' },
  toggleTall: { height: 46, borderRadius: 14, paddingHorizontal: 14, borderColor: '#E9E9EC' },
  toggleOn: { backgroundColor: INK, borderColor: INK },
  toggleText: { fontSize: 13, fontWeight: '800', color: INK },

  bar: {
    position: 'absolute', left: 12, right: 12, gap: 10, backgroundColor: '#fff', borderRadius: 20, padding: 10,
    borderWidth: 1, borderColor: '#ECECEF',
    shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 10,
  },
  barTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  close: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#F1F3F7', alignItems: 'center', justifyContent: 'center' },
  count: { fontSize: 16, fontWeight: '800', color: INK },
  sub: { fontSize: 12, color: MUTED },
  all: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 10, borderRadius: 12, backgroundColor: '#F6F6F7' },
  allText: { fontSize: 13, fontWeight: '800', color: INK },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderRadius: 13, backgroundColor: '#F1F3F7', paddingHorizontal: 8 },
  actionDanger: { backgroundColor: RED },
  actionText: { fontSize: 14, fontWeight: '800', color: INK },
  busy: { flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
