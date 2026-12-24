/**
 * Pinch to zoom for Android, where React Native's scroll view can't (ZoomableImage): two fingers
 * zoom up to 5× around where they are, one finger moves a zoomed photo, a double tap zooms in / out.
 * At 1× one finger is left alone, so swiping to the next screenshot and scrolling the sheet still work.
 * Needs a GestureHandlerRootView around the whole modal (AppModal has one).
 */
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { DOUBLE_TAP_ZOOM, clampOffset, clampScale, zoomAround } from './pinchZoomMath';

export function PinchZoom({ uri, w, h, onError }: { uri: string; w: number; h: number; onError: (raw: unknown) => void }) {
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  /** Scale, offset and finger centre when the gesture began. */
  const from = useSharedValue({ scale: 1, x: 0, y: 0, fx: 0, fy: 0 });
  const [zoomed, setZoomed] = useState(false);

  const pinch = Gesture.Pinch()
    .onStart((e) => {
      from.set({ scale: scale.get(), x: x.get(), y: y.get(), fx: e.focalX - w / 2, fy: e.focalY - h / 2 });
    })
    .onUpdate((e) => {
      const s0 = from.get();
      const s = clampScale(s0.scale * e.scale);
      scale.set(s);
      x.set(clampOffset(zoomAround(s0.x, s0.fx, e.focalX - w / 2, s / s0.scale), w, s));
      y.set(clampOffset(zoomAround(s0.y, s0.fy, e.focalY - h / 2, s / s0.scale), h, s));
    })
    .onEnd(() => {
      const on = scale.get() > 1.02;
      if (!on) { scale.set(withTiming(1)); x.set(withTiming(0)); y.set(withTiming(0)); }
      runOnJS(setZoomed)(on);
    });

  const pan = Gesture.Pan()
    .enabled(zoomed)
    .maxPointers(1)
    .minDistance(4)
    .onStart(() => { from.set({ scale: scale.get(), x: x.get(), y: y.get(), fx: 0, fy: 0 }); })
    .onUpdate((e) => {
      const s0 = from.get();
      x.set(clampOffset(s0.x + e.translationX, w, scale.get()));
      y.set(clampOffset(s0.y + e.translationY, h, scale.get()));
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e, ok) => {
      if (!ok) return;
      const s = scale.get() > 1.02 ? 1 : DOUBLE_TAP_ZOOM;
      const fx = e.x - w / 2, fy = e.y - h / 2;
      scale.set(withTiming(s));
      x.set(withTiming(clampOffset(zoomAround(0, fx, fx, s), w, s)));
      y.set(withTiming(clampOffset(zoomAround(0, fy, fy, s), h, s)));
      runOnJS(setZoomed)(s > 1);
    });

  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }] }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
      <View style={s.box} collapsable={false}>
        <Animated.View style={[{ width: w, height: h }, moved]}>
          {/* Read at the size shown: every photo at full camera size ran Android out of memory (30 Nov). */}
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" onError={(e) => onError(e.error)} />
          {/* Only the zoomed one is read in full, so its small times stay sharp. */}
          {zoomed ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" allowDownscaling={false} /> : null}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({ box: { flex: 1, overflow: 'hidden' } });
