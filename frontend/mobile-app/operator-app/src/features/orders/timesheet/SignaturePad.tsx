/**
 * Sign with a finger: strokes drawn as SVG paths, handed back as an SVG image data URL (small, and
 * shown the same on the web and the phone). SignatureImage shows a stored signature — SVG (phone)
 * or PNG (web).
 */
import React, { useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Image, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Path, SvgXml } from 'react-native-svg';
import { Eraser } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';

const INK = '#111827';
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 of an ASCII string (an SVG of paths is plain ASCII). */
function toBase64(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i += 3) {
    const a = str.charCodeAt(i); const b = str.charCodeAt(i + 1); const c = str.charCodeAt(i + 2);
    const n = (a << 16) | ((b || 0) << 8) | (c || 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (Number.isNaN(b) ? '=' : B64[(n >> 6) & 63]) + (Number.isNaN(c) ? '=' : B64[n & 63]);
  }
  return out;
}

function fromBase64(b64: string): string {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  let out = '';
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) | ((B64.indexOf(clean[i + 2]) & 63) << 6) | (B64.indexOf(clean[i + 3]) & 63);
    out += String.fromCharCode((n >> 16) & 255);
    if (clean[i + 2] !== undefined) out += String.fromCharCode((n >> 8) & 255);
    if (clean[i + 3] !== undefined) out += String.fromCharCode(n & 255);
  }
  return out;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function SignaturePad({ onChange, height = 200 }: { onChange: (dataUrl: string | null) => void; height?: number }) {
  const [paths, setPaths] = useState<string[]>([]);
  const current = useRef<string>('');
  const [live, setLive] = useState('');
  const size = useRef({ w: 320, h: height });

  const at = (e: GestureResponderEvent) => `${r1(e.nativeEvent.locationX)} ${r1(e.nativeEvent.locationY)}`;
  const finish = () => {
    if (!current.current) return;
    const next = [...paths, current.current];
    current.current = '';
    setLive('');
    setPaths(next);
    const { w, h } = size.current;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(w)} ${Math.round(h)}" width="${Math.round(w)}" height="${Math.round(h)}">`
      + next.map((d) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`).join('')
      + '</svg>';
    onChange(`data:image/svg+xml;base64,${toBase64(svg)}`);
  };
  const clear = () => { setPaths([]); current.current = ''; setLive(''); onChange(null); };

  return (
    <View style={[s.box, { height }]} onLayout={(e: LayoutChangeEvent) => { size.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height }; }}
      onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => { current.current = `M${at(e)} L${at(e)}`; setLive(current.current); }}
      onResponderMove={(e) => { current.current += ` L${at(e)}`; setLive(current.current); }}
      onResponderRelease={finish} onResponderTerminate={finish}
      accessibilityLabel="Signature box" accessibilityHint="Sign with your finger">
      <Svg width="100%" height="100%" pointerEvents="none">
        {paths.map((d, i) => <Path key={i} d={d} fill="none" stroke={INK} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />)}
        {live ? <Path d={live} fill="none" stroke={INK} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" /> : null}
      </Svg>
      <View style={s.line} pointerEvents="none" />
      {!paths.length && !live ? <Text style={s.hint} pointerEvents="none">Client signs here</Text> : null}
      {paths.length ? (
        <Pressable onPress={clear} style={s.clear} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear signature">
          <Eraser size={14} color={Colors.gray600} /><Text style={s.clearText}>Clear</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A stored signature: SVG from the phone, PNG from the web. */
export function SignatureImage({ uri, height = 70 }: { uri: string; height?: number }) {
  if (uri.startsWith('data:image/svg+xml;base64,')) {
    return <View style={[s.img, { height }]}><SvgXml xml={fromBase64(uri.slice('data:image/svg+xml;base64,'.length))} width="100%" height="100%" /></View>;
  }
  return <Image source={{ uri }} style={[s.img, { height }]} resizeMode="contain" accessibilityLabel="Signature" />;
}

const s = StyleSheet.create({
  box: { backgroundColor: Colors.white, borderRadius: 16, overflow: 'hidden' },
  line: { position: 'absolute', left: 20, right: 20, bottom: 36, borderBottomWidth: 1, borderStyle: 'dashed', borderColor: Colors.gray300 },
  hint: { position: 'absolute', alignSelf: 'center', top: '42%', fontSize: 14, fontWeight: '600', color: Colors.gray400 },
  clear: { position: 'absolute', top: 8, right: 8, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 30, borderRadius: 15, backgroundColor: Colors.gray100 },
  clearText: { fontSize: 12.5, fontWeight: '700', color: Colors.gray600 },
  img: { width: 180, backgroundColor: Colors.white, borderRadius: 10 },
});
