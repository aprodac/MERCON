/**
 * "Show me around": lights up the page's real buttons one by one. Drawn over the whole app from the
 * root layout, so nothing underneath can be tapped by accident. Parts not on screen are skipped.
 */
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { C } from '../costs/formUi';
import { guideFor, type GuidePart, type PageGuide } from './guides';
import { endTour, markSeen, openHelp, useHelp } from './helpStore';
import { findPart, type Rect } from './tourParts';

const PAD = 6;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Walkthrough() {
  const { tour } = useHelp();
  const path = usePathname();
  const guide = tour ? guideFor(tour) : undefined;
  if (!tour || !guide?.parts) return null;
  return <Tour key={tour} route={tour} guide={guide} here={path === tour} />;
}

function Tour({ route, guide, here }: { route: string; guide: PageGuide; here: boolean }) {
  const root = useRef<View>(null);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [parts, setParts] = useState<GuidePart[] | null>(null);
  const [at, setAt] = useState(0);
  const [spot, setSpot] = useState<Rect | null>(null);
  const arrived = useRef(false);

  // Leaving the page ends it; until the page has opened, wait for it.
  useEffect(() => {
    if (here) { arrived.current = true; return; }
    if (arrived.current) { endTour(); return; }
    const t = setTimeout(endTour, 6000);
    return () => clearTimeout(t);
  }, [here]);

  // Give the page a moment to slide in and load, then see which parts it has.
  useEffect(() => {
    if (!here) return;
    let live = true;
    void (async () => {
      let found: GuidePart[] = [];
      for (let i = 0; live && i < 6; i++) {
        await wait(500);
        const rects = await Promise.all(guide.parts!.map((p) => findPart(p.part, root.current)));
        const now = guide.parts!.filter((_, n) => rects[n]);
        // Same twice in a row: the page has settled.
        if (now.length && now.length === found.length) break;
        found = now;
      }
      if (live) setParts(found);
    })();
    return () => { live = false; };
  }, [here, guide]);

  const last = parts ? at >= parts.length : false;
  const part = parts?.[at];
  useEffect(() => {
    if (!part) return;
    let live = true;
    const look = async () => { const r = await findPart(part.part, root.current); if (live && r) setSpot(r); };
    void look();
    const t = setInterval(look, 500); // the page may still move while it loads
    return () => { live = false; clearInterval(t); };
  }, [part]);
  useEffect(() => { if (last) markSeen(route); }, [last, route]);

  const go = (n: number) => { setSpot(null); setAt(n); };
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { endTour(); return true; });
    return () => sub.remove();
  }, []);

  const hole = part && spot ? { x: spot.x - PAD, y: spot.y - PAD, w: spot.width + PAD * 2, h: spot.height + PAD * 2 } : null;
  // The card goes where there is more room; over a very tall part it sits at the bottom.
  const below = hole ? height - (hole.y + hole.h) : 0;
  const CARD = 210;
  const place = !hole ? { bottom: insets.bottom + 24 }
    : below > CARD + insets.bottom ? { top: hole.y + hole.h + 12 }
      : hole.y > CARD + insets.top ? { bottom: height - hole.y + 12 }
        : { bottom: insets.bottom + 24 };

  return (
    <View ref={root} collapsable={false} style={s.root} onStartShouldSetResponder={() => true} accessibilityViewIsModal>
      {hole ? (
        <>
          <View style={[s.dark, { top: 0, left: 0, right: 0, height: Math.max(0, hole.y) }]} />
          <View style={[s.dark, { top: hole.y + hole.h, left: 0, right: 0, bottom: 0 }]} />
          <View style={[s.dark, { top: hole.y, left: 0, width: Math.max(0, hole.x), height: hole.h }]} />
          <View style={[s.dark, { top: hole.y, left: hole.x + hole.w, right: 0, height: hole.h }]} />
          <View style={[s.ring, { top: hole.y, left: hole.x, width: hole.w, height: hole.h }]} pointerEvents="none" />
        </>
      ) : <View style={[s.dark, StyleSheet.absoluteFill]} />}
      {parts ? (
        <View style={[s.card, place]}>
          <View style={s.top}>
            <Text style={s.count}>{last ? guide.title : `${at + 1} of ${parts.length}`}</Text>
            <TouchableOpacity onPress={endTour} hitSlop={12} accessibilityRole="button" accessibilityLabel="Stop the walkthrough"><X size={19} color={C.sub} /></TouchableOpacity>
          </View>
          <Text style={s.title}>{last ? 'That’s this page' : part!.title}</Text>
          <Text style={s.text}>{last ? 'Tap the ? beside the title whenever you want to see it again.' : part!.text}</Text>
          <View style={s.btns}>
            {last
              ? guide.tasks ? <Btn label="See the steps" onPress={() => openHelp()} /> : null
              : at > 0 ? <Btn label="Back" onPress={() => go(at - 1)} /> : null}
            <Btn label={last ? 'Done' : 'Next'} main onPress={() => (last ? endTour() : go(at + 1))} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Btn({ label, main, onPress }: { label: string; main?: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.btn, main && { backgroundColor: C.brand }]} onPress={onPress} activeOpacity={0.85} accessibilityRole="button">
      <Text style={[s.btnText, main && { color: '#fff' }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, zIndex: 10000, elevation: 30 },
  dark: { position: 'absolute', backgroundColor: 'rgba(28,27,28,0.66)' },
  ring: { position: 'absolute', borderRadius: 14, borderWidth: 3, borderColor: C.brand },
  card: { position: 'absolute', left: 16, right: 16, backgroundColor: '#fff', borderRadius: 20, padding: 16, gap: 6 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { fontSize: 13, fontWeight: '700', color: C.sub },
  title: { fontSize: 18, fontWeight: '800', color: C.ink },
  text: { fontSize: 15, lineHeight: 22, color: C.ink },
  btns: { flexDirection: 'row', gap: 10, marginTop: 8 },
  btn: { flex: 1, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: C.field },
  btnText: { fontSize: 15, fontWeight: '800', color: C.ink },
});
