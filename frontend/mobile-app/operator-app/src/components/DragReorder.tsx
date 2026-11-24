/**
 * A short list whose rows are dragged up or down by a handle, like the stops in
 * Google Maps directions (TestFlight 31 Oct 17:22: "dragging … some stop").
 * Plain React Native (PanResponder + Animated), no extra library, so it runs on
 * iOS, Android and web alike.
 *
 * The row being dragged follows the finger; the rows it passes slide out of the
 * way; on release `onMove(from, to)` says where it landed. Meant for short lists
 * (a route's stops), not long scrolling ones. While a row is dragged
 * `onDragging(true)` lets the screen stop its own scrolling.
 */
import React, { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, View, type GestureResponderHandlers, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';

/**
 * A screen puts this around its ScrollView (scrollEnabled={!locked}); every drag list inside
 * then stops the page scrolling while a row is held, without passing a callback down.
 */
export const ScrollLock = createContext<((locked: boolean) => void) | null>(null);

export interface DragHandle {
  /** Spread on the grip the finger holds. */
  handlers: GestureResponderHandlers;
  /** True while this row is the one being dragged. */
  active: boolean;
}

export function DragReorder<T>({ items, keyOf, renderRow, onMove, onDragging, gap = 0, style }: {
  items: T[];
  keyOf: (item: T) => string;
  renderRow: (item: T, index: number, handle: DragHandle) => React.ReactNode;
  onMove: (from: number, to: number) => void;
  onDragging?: (on: boolean) => void;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  // Row heights for the slide-out-of-the-way distance (state: it is read while rendering).
  const [heights, setHeights] = useState<number[]>([]);
  const [dy] = useState(() => new Animated.Value(0));
  // Where each row sits (from onLayout), and the latest props for the gesture handlers.
  const box = useRef<{ y: number; h: number }[]>([]);
  const lock = useContext(ScrollLock);
  const live = useRef({ to: -1, onMove, onDragging, count: items.length });
  useLayoutEffect(() => {
    live.current.onMove = onMove;
    live.current.onDragging = (on: boolean) => { onDragging?.(on); lock?.(on); };
    live.current.count = items.length;
  });

  // One responder per row, made once per list length (never during a drag).
  const responders = useMemo(() => {
    /** The slot the dragged row's middle is over: how many other rows have their middle above it. */
    const slotFor = (from: number, moved: number) => {
      const me = box.current[from];
      if (!me) return from;
      const mid = me.y + me.h / 2 + moved;
      let to = 0;
      for (let k = 0; k < live.current.count; k++) {
        if (k === from) continue;
        const b = box.current[k];
        if (b && b.y + b.h / 2 < mid) to += 1;
      }
      return to;
    };
    const finish = (from: number, moved: number) => {
      const to = slotFor(from, moved);
      live.current.to = -1;
      setDrag(null);
      dy.setValue(0);
      live.current.onDragging?.(false);
      if (to !== from) live.current.onMove(from, to);
    };
    // The handlers below read the refs only when a finger moves, never while rendering.
    // eslint-disable-next-line react-hooks/refs
    return Array.from({ length: items.length }, (_, i) => PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // Keep the finger: the page must not take the gesture over to scroll.
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => {
        dy.setValue(0);
        live.current.to = i;
        setDrag({ from: i, to: i });
        live.current.onDragging?.(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      },
      onPanResponderMove: (_e, g) => {
        dy.setValue(g.dy);
        const to = slotFor(i, g.dy);
        if (to !== live.current.to) {
          live.current.to = to;
          Haptics.selectionAsync().catch(() => {});
          setDrag({ from: i, to });
        }
      },
      onPanResponderRelease: (_e, g) => finish(i, g.dy),
      onPanResponderTerminate: (_e, g) => finish(i, g.dy),
    }));
  }, [items.length, dy]);

  /** How far a row that isn't dragged slides to make room. */
  const shiftOf = (k: number) => {
    if (!drag || k === drag.from) return 0;
    const h = (heights[drag.from] ?? 0) + gap;
    if (drag.from < k && k <= drag.to) return -h;
    if (drag.to <= k && k < drag.from) return h;
    return 0;
  };

  return (
    <View style={[{ gap }, style]}>
      {items.map((item, i) => {
        const active = drag?.from === i;
        return (
          <Animated.View
            key={keyOf(item)}
            onLayout={(e) => {
              const { y, height } = e.nativeEvent.layout;
              box.current[i] = { y, h: height };
              setHeights((hs) => (hs[i] === height ? hs : Object.assign([...hs], { [i]: height })));
            }}
            style={[
              active
                ? { transform: [{ translateY: dy }, { scale: 1.02 }], zIndex: 10, elevation: 6, shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }
                : { transform: [{ translateY: shiftOf(i) }] },
            ]}
          >
            {renderRow(item, i, { handlers: responders[i]?.panHandlers ?? {}, active })}
          </Animated.View>
        );
      })}
    </View>
  );
}
