/**
 * Hour / minute / second scroll wheels (iOS-style), pure JS so it ships without
 * a native build. Value in and out is "HH:MM:SS"; each wheel snaps to one row,
 * and tapping a row jumps to it. The wheels go round: 00 follows 59 (and 23),
 * so a time just past midnight rolls back to 23:59 (TestFlight: "editing time
 * to back is not possible").
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { INK, MUTED } from './parts';

const ROW = 36;
const WIDTH = 64;
const VISIBLE = 5; // odd, so one row sits in the middle
const padFor = (visible: number) => ROW * ((visible - 1) / 2);
/** The rows repeat this many times; the wheel sits in the middle copy and hops back to it after each turn. */
const COPIES = 5;
const MID = Math.floor(COPIES / 2);

const p2 = (n: number) => String(n).padStart(2, '0');

function Wheel({ count, value, onChange, label, visible }: { count: number; value: number; onChange: (v: number) => void; label: string; visible: number }) {
  const ref = useRef<ScrollView>(null);
  const last = useRef(value);
  const home = (v: number) => (MID * count + v) * ROW;
  // A layout change (the screenshot above zoomed or enlarged) re-centres the wheel on its value —
  // but never while it is being turned: that pulled it back mid-turn (TestFlight 1 Nov: "time
  // moves back and forth on its own after zooming"). It re-centres on the value it shows now.
  const turning = useRef(false);
  const [start] = useState(() => ({ x: 0, y: home(value) }));

  // Follow a value set from outside (e.g. "Undo" back to the tapped time).
  useEffect(() => {
    if (value === last.current) return;
    last.current = value;
    ref.current?.scrollTo({ y: home(value), animated: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const settle = (y: number) => {
    const row = Math.max(0, Math.min(count * COPIES - 1, Math.round(y / ROW)));
    const i = row % count;
    // Off the middle copy: hop back to the same number there, so it can keep turning.
    if (Math.floor(row / count) !== MID) ref.current?.scrollTo({ y: home(i), animated: false });
    turning.current = false;
    pick(i);
  };
  const pick = (i: number) => {
    if (i === last.current) return;
    last.current = i;
    Haptics.selectionAsync().catch(() => {});
    onChange(i);
  };
  const onDragEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    // A flick carries on into momentum, which settles it; a slow release stops here.
    const v = e.nativeEvent.velocity?.y ?? 0;
    if (Math.abs(v) < 0.05) settle(e.nativeEvent.contentOffset.y);
  };

  return (
    <View style={{ width: WIDTH, height: ROW * visible, overflow: 'hidden' }}>
      <ScrollView
        ref={ref}
        nestedScrollEnabled
        // Up and down only: iOS let the seconds wheel slide sideways and cut its numbers in half
        // (TestFlight 1 Nov). The content is pinned to the wheel's width and side-scrolling is off.
        horizontal={false}
        directionalLockEnabled
        alwaysBounceHorizontal={false}
        showsHorizontalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW}
        decelerationRate="fast"
        contentOffset={start}
        onLayout={() => {
          if (!turning.current) ref.current?.scrollTo({ y: home(last.current), animated: false });
        }}
        onScrollBeginDrag={() => { turning.current = true; }}
        onMomentumScrollBegin={() => { turning.current = true; }}
        onScrollEndDrag={onDragEnd}
        onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.y)}
        contentContainerStyle={{ width: WIDTH, paddingVertical: padFor(visible) }}
        accessibilityLabel={label}
      >
        {Array.from({ length: count * COPIES }, (_, row) => {
          const i = row % count;
          const raw = Math.abs(i - value);
          const d = Math.min(raw, count - raw);
          return (
            <TouchableOpacity
              key={row}
              activeOpacity={0.6}
              style={[s.item, { width: WIDTH }]}
              onPress={() => { ref.current?.scrollTo({ y: row * ROW, animated: true }); pick(i); }}
            >
              <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={[s.itemText, d === 0 ? s.itemOn : d === 1 ? s.itemNear : s.itemFar]}>{p2(i)}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** `compact` shows 3 rows instead of 5, for screens that also need room for a list above. */
export function TimeWheel({ value, onChange, compact = false }: { value: string; onChange: (clock: string) => void; compact?: boolean }) {
  const visible = compact ? 3 : VISIBLE;
  const [h = 0, m = 0, sec = 0] = value.split(':').map((x) => Number(x) || 0);
  const emit = (nh: number, nm: number, ns: number) => onChange(`${p2(nh)}:${p2(nm)}:${p2(ns)}`);
  return (
    <View style={[s.wrap, { height: ROW * visible }]}>
      <View style={[s.band, { top: padFor(visible) }]} pointerEvents="none" />
      <Wheel visible={visible} label="Hour" count={24} value={h} onChange={(v) => emit(v, m, sec)} />
      <Text style={s.colon}>:</Text>
      <Wheel visible={visible} label="Minute" count={60} value={m} onChange={(v) => emit(h, v, sec)} />
      <Text style={s.colon}>:</Text>
      <Wheel visible={visible} label="Second" count={60} value={sec} onChange={(v) => emit(h, m, v)} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  band: { position: 'absolute', left: 0, right: 0, height: ROW, borderRadius: 10, backgroundColor: '#F1F1F3' },
  item: { height: ROW, alignItems: 'center', justifyContent: 'center' },
  itemText: { fontSize: 20, fontVariant: ['tabular-nums'] },
  itemOn: { color: INK, fontWeight: '700', fontSize: 22 },
  itemNear: { color: MUTED },
  itemFar: { color: '#C4C4CC' },
  colon: { fontSize: 22, fontWeight: '700', color: INK, marginHorizontal: 2 },
});
