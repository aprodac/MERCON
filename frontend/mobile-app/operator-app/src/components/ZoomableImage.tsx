/**
 * A photo that pinches to zoom (up to 5×) and pans while zoomed — the native
 * scroll-view zoom on iPhone, so it also works inside a sideways-paging list. Android has
 * no such zoom: PinchZoom below does it (24 Dec: "check time stamp photo zooming").
 *
 * A picture that fails to load says so, with the reason the phone gave (e.g. "HTTP 404")
 * and the file name, plus Try again — instead of an empty grey box (Android 30 Nov:
 * "images do not load", and nothing on screen said why).
 *
 * Pictures are drawn with expo-image, which decodes them at the size they are shown.
 * React Native's own Image kept every downloaded photo at full camera resolution on
 * Android, and once ~192 MB of them were held the next one failed with "Pool hard cap
 * violation" (Android 30 Nov). iOS keeps full resolution here so 5× zoom stays sharp.
 */
import React, { useState } from 'react';
import { Platform, ScrollView, Text, TouchableOpacity, View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { PinchZoom } from './PinchZoom';
import { ImageOff, RotateCw } from 'lucide-react-native';

/** The phone's image error in a few words: the HTTP code when there is one, else its first line. */
export function imageErrorReason(raw: unknown): string {
  const text = typeof raw === 'string' ? raw : raw == null ? '' : String(raw);
  const code = /\bcode[=: ]+(\d{3})\b/i.exec(text) ?? /\bHTTP[^\d]{0,6}(\d{3})\b/i.exec(text) ?? /\bstatus[=: ]+(\d{3})\b/i.exec(text);
  if (code) return `HTTP ${code[1]}`;
  const first = text.split('\n')[0].trim();
  return first ? first.slice(0, 120) : 'no reason given';
}

/** The last part of a picture's address, so a report names the exact file. */
function fileName(uri: string): string {
  return uri.split('?')[0].split('/').pop() || uri;
}

export function ZoomableImage({ uri, style }: { uri: string | null | undefined; style?: StyleProp<ViewStyle> }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState<{ uri: string; reason: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const broken = failed && failed.uri === uri ? failed : null;
  return (
    <View style={[{ overflow: 'hidden' }, style]} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {size && uri && broken ? (
        <View style={s.failed} accessibilityRole="alert" accessibilityLabel={`Picture could not load: ${broken.reason}`}>
          <ImageOff size={26} color="#9F1239" />
          <Text style={s.failedTitle}>Couldn't load this picture</Text>
          <Text style={s.failedReason} numberOfLines={2} selectable>{`${broken.reason} · ${fileName(uri)}`}</Text>
          <TouchableOpacity style={s.retry} onPress={() => { setFailed(null); setAttempt((n) => n + 1); }} activeOpacity={0.8} accessibilityRole="button">
            <RotateCw size={14} color="#3E3C3D" />
            <Text style={s.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : size && uri && Platform.OS !== 'ios' ? (
        // As below: a new size or photo starts again at 1×.
        <PinchZoom
          key={`${uri}|${Math.round(size.w)}x${Math.round(size.h)}|${attempt}`}
          uri={uri}
          w={size.w}
          h={size.h}
          onError={(raw) => {
            console.warn('[image] could not load', uri, raw);
            setFailed({ uri, reason: imageErrorReason(raw) });
          }}
        />
      ) : size && uri ? (
        <ScrollView
          // A new size (the strip grows / shrinks, a time starts editing) or a new photo starts
          // fresh at 1× and centred. Without this the old zoom and scroll position stayed and the
          // photo sat off to one side, half out of its frame (TestFlight 1 Nov).
          key={`${uri}|${Math.round(size.w)}x${Math.round(size.h)}|${attempt}`}
          style={{ flex: 1 }}
          contentInsetAdjustmentBehavior="never"
          maximumZoomScale={5}
          minimumZoomScale={1}
          bouncesZoom
          centerContent
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
        >
          <Image
            source={{ uri }}
            style={{ width: size.w, height: size.h }}
            contentFit="contain"
            allowDownscaling={false}
            onError={(e) => {
              const reason = imageErrorReason(e.error);
              console.warn('[image] could not load', uri, e.error);
              setFailed({ uri, reason });
            }}
          />
        </ScrollView>
      ) : null}
    </View>
  );
}

/**
 * A small picture (list thumbnails). When it can't load it shows a crossed-out picture icon
 * instead of a plain grey box, so "not loaded" is visible at a glance.
 */
export function MediaThumb({ uri, style, position = 'center' }: { uri: string | null | undefined; style?: StyleProp<ViewStyle>; /** Which part stays in view: `top` for screenshots. */ position?: 'center' | 'top' }) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const broken = !uri || failedUri === uri;
  return (
    <View style={[{ overflow: 'hidden' }, style]}>
      {!broken ? (
        <Image
          source={{ uri: uri! }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          contentPosition={position}
          onError={(e) => {
            console.warn('[image] could not load', uri, e.error);
            setFailedUri(uri!);
          }}
        />
      ) : uri ? (
        <View style={s.thumbFailed} accessibilityLabel="Picture could not load">
          <ImageOff size={18} color="#9F1239" />
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  failed: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 16, backgroundColor: '#FFF1F2' },
  failedTitle: { fontSize: 15, fontWeight: '700', color: '#9F1239' },
  failedReason: { fontSize: 12, color: '#6B7280', textAlign: 'center' },
  retry: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: '#fff', borderWidth: StyleSheet.hairlineWidth, borderColor: '#E4E4E7' },
  retryText: { fontSize: 13, fontWeight: '600', color: '#3E3C3D' },
  thumbFailed: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF1F2' },
});
