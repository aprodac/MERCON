/**
 * Full-screen photo / video viewer: swipe through a step's uploads, send them, or open a video.
 * Each photo says whether the customer has it yet, and the footer says who sent the set and when.
 *
 * Layout, top to bottom: header (where / which trip / n of m) → the photo, as big as possible →
 * one strip of facts (sent mark, GPS, notes) → a toolbar of equal icon buttons → Send.
 * The full geotag stamp folds into the GPS line and opens over the photo's bottom edge, so the
 * photo keeps the same size whether it is open or not.
 */
import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, FlatList, Linking, useWindowDimensions, StatusBar } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRightLeft, CheckCheck, ChevronDown, ChevronUp, Clock3, Crosshair, ExternalLink, Info, MapPin, MessageCircle, Play, Route, Trash2, X, type LucideIcon } from 'lucide-react-native';
import { GoogleMapsGeotagPreview } from '@mercon/mobile-shared/components/GoogleMapsGeotagPreview';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import type { SendState } from '../tripDetailsModel';
import { WA } from './parts';
import { ZoomableImage } from '../../../../components/ZoomableImage';

export interface ViewerItem {
  id: string;
  url: string;
  kind: 'photo' | 'video';
  caption: string;
  /** Set for driver photos: has this one reached the customer? */
  sent?: boolean;
  /** The photo's geotag — shown with the same panel the driver app stamps on its photos. */
  geo?: { lat: number; lng: number; captured_at: string; place?: string | null; address?: string | null; customer?: string | null } | null;
  /** One line of facts, e.g. "Taken 08:23 · uploaded 08:25 · 40 m from the Jeddah pin". */
  info?: string | null;
  /** E.g. "Use as Jeddah's pin" when the stop's pin is a guess and this photo has GPS. */
  pinAction?: { label: string; short?: string; onPress: () => void } | null;
  /** "Edit Najran's time": opens Check times on this photo's stop (TestFlight: edit a POD's time from the photo). */
  timeAction?: { label: string; short?: string; onPress: () => void } | null;
  /** Remove a photo the driver sent by mistake (the caller asks "are you sure?" first). */
  deleteAction?: { onPress: () => void } | null;
  /** Sent at the wrong stop: move it to another one. */
  moveAction?: { onPress: () => void } | null;
}

interface Props {
  items: ViewerItem[] | null;
  startIndex: number;
  title: string;
  /** Which trip the photos belong to, e.g. "Riyadh → Jeddah · Nouman · KSA-6102". */
  context?: string | null;
  onClose: () => void;
  /** Shown when the items came from one driver update. */
  onSend?: () => void;
  /** Whether that update reached the customer, e.g. "Sent to customer group by Ilan · 9 h ago". */
  status?: { state: SendState; text: string };
  /** A second button beside Send, e.g. from Notifications. */
  onOpenTrip?: () => void;
}

export function MediaViewer({ items, startIndex, title, context, onClose, onSend, status, onOpenTrip }: Props) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(startIndex);
  // The geotag stamp is evidence, not the main thing: folded by default, remembered while swiping.
  const [stampOpen, setStampOpen] = useState(false);
  const list = useRef<FlatList<ViewerItem>>(null);

  const [shownFor, setShownFor] = useState(items);
  if (items !== shownFor) {
    setShownFor(items);
    setIndex(startIndex);
    setStampOpen(false);
  }

  const current = items?.[index];
  const many = !!items && items.length > 1;
  const geo = current?.kind === 'photo' ? current.geo : null;

  const tools: { key: string; label: string; a11y: string; icon: LucideIcon; tint: string; onPress: () => void }[] = [];
  if (current?.timeAction) tools.push({ key: 'time', label: current.timeAction.short ?? current.timeAction.label, a11y: current.timeAction.label, icon: Clock3, tint: '#FDBA74', onPress: current.timeAction.onPress });
  if (current?.pinAction) tools.push({ key: 'pin', label: current.pinAction.short ?? current.pinAction.label, a11y: current.pinAction.label, icon: Crosshair, tint: '#93C5FD', onPress: current.pinAction.onPress });
  if (current?.moveAction) tools.push({ key: 'move', label: 'Move', a11y: 'Move this photo to another stop', icon: ArrowRightLeft, tint: '#C4B5FD', onPress: current.moveAction.onPress });
  if (current?.deleteAction) tools.push({ key: 'del', label: 'Delete', a11y: 'Delete this photo', icon: Trash2, tint: '#FCA5A5', onPress: current.deleteAction.onPress });

  const unsent = status?.state === 'unsent';

  return (
    <Modal visible={!!items} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <GestureHandlerRootView style={[s.root, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 10 }]}>
        {/* Header */}
        <View style={s.top}>
          <View style={{ flex: 1 }}>
            <Text style={s.title} numberOfLines={1}>{title}</Text>
            {context ? <Text style={s.sub} numberOfLines={1}>{context}</Text> : null}
            {current?.caption ? <Text style={s.caption} numberOfLines={1}>{current.caption}</Text> : null}
          </View>
          <TouchableOpacity style={s.close} onPress={onClose} accessibilityLabel="Close" hitSlop={8}>
            <X size={20} color={Colors.white} />
          </TouchableOpacity>
        </View>

        {/* Photo pager */}
        {items ? (
          <View style={{ flex: 1 }}>
            <FlatList
              key={`${items[0]?.id}-${startIndex}`}
              ref={list}
              data={items}
              horizontal
              pagingEnabled
              initialScrollIndex={Math.min(startIndex, items.length - 1)}
              getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
              keyExtractor={(m) => m.id}
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
              renderItem={({ item }) => {
                const uri = resolveMediaUrl(item.url);
                return (
                  <View style={{ width, flex: 1, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10 }}>
                    {item.kind === 'video' ? (
                      <TouchableOpacity style={s.video} activeOpacity={0.85} onPress={() => uri && Linking.openURL(uri).catch(() => {})}>
                        <View style={s.play}><Play size={30} color={Colors.white} fill={Colors.white} /></View>
                        <View style={s.openRow}>
                          <ExternalLink size={14} color={Colors.white} />
                          <Text style={s.openText}>Open video</Text>
                        </View>
                      </TouchableOpacity>
                    ) : uri ? (
                      <ZoomableImage uri={uri} style={{ width: '100%', flex: 1 }} />
                    ) : null}
                  </View>
                );
              }}
            />
            {many ? (
              <View style={s.counter} pointerEvents="none">
                <Text style={s.counterText}>{index + 1} / {items.length}</Text>
              </View>
            ) : null}
            {/* The stamp opens over the bottom of the photo, so the photo never shrinks for it. */}
            {stampOpen && geo ? (
              <TouchableOpacity style={s.stampScrim} activeOpacity={1} onPress={() => setStampOpen(false)} accessibilityLabel="Hide GPS stamp">
                <View style={s.stamp}>
                  <GoogleMapsGeotagPreview
                    latitude={geo.lat}
                    longitude={geo.lng}
                    timestamp={geo.captured_at}
                    locationName={geo.place ?? null}
                    fullAddress={geo.address ?? null}
                    companyName={geo.customer ?? null}
                    bottomPadding={10}
                  />
                </View>
              </TouchableOpacity>
            ) : null}
            {many && items.length <= 12 ? (
              <View style={s.dots} pointerEvents="none">
                {items.map((m, i) => <View key={m.id} style={[s.dot, i === index && s.dotOn]} />)}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Facts about this photo */}
        {current && (current.sent != null || geo || current.info) ? (
          <View style={s.card}>
            {current.sent != null || current.info ? (
              <View style={s.factRow}>
                {current.sent != null ? (
                  <View style={[s.mark, { backgroundColor: current.sent ? 'rgba(26,158,85,0.22)' : 'rgba(245,158,11,0.18)' }]}>
                    {current.sent
                      ? <CheckCheck size={12} color="#4ADE80" strokeWidth={2.6} />
                      : <Clock3 size={12} color="#FBBF24" strokeWidth={2.6} />}
                    <Text style={[s.markText, { color: current.sent ? '#86EFAC' : '#FCD34D' }]}>{current.sent ? 'Sent' : 'Not sent'}</Text>
                  </View>
                ) : null}
                {current.info ? (
                  <View style={s.infoWrap}>
                    {current.sent == null ? <Info size={13} color="#A1A1AA" /> : null}
                    <Text style={s.factText} numberOfLines={2}>{current.info}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            {geo ? (
              <>
                {current.sent != null || current.info ? <View style={s.divider} /> : null}
                <TouchableOpacity
                  style={s.geoRow}
                  activeOpacity={0.7}
                  onPress={() => setStampOpen((v) => !v)}
                  accessibilityRole="button"
                  accessibilityLabel={stampOpen ? 'Hide GPS stamp' : 'Show GPS stamp'}
                >
                  <MapPin size={14} color={Colors.primary} />
                  <Text style={s.geoText} numberOfLines={1}>
                    {geo.place ? `${geo.place} · ` : ''}{geo.lat.toFixed(4)}, {geo.lng.toFixed(4)}
                  </Text>
                  <Text style={s.geoToggle}>{stampOpen ? 'Hide' : 'GPS stamp'}</Text>
                  {stampOpen ? <ChevronUp size={14} color="#A1A1AA" /> : <ChevronDown size={14} color="#A1A1AA" />}
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.mapsLink}
                  activeOpacity={0.7}
                  hitSlop={6}
                  accessibilityRole="link"
                  accessibilityLabel="Open where this photo was taken in Maps"
                  onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${geo.lat},${geo.lng}`).catch(() => {})}
                >
                  <ExternalLink size={12} color="#93C5FD" />
                  <Text style={s.mapsText}>Open in Maps</Text>
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        ) : null}

        {/* Photo tools: equal icon buttons, so labels never truncate */}
        {tools.length ? (
          <View style={s.tools}>
            {tools.map((t) => (
              <TouchableOpacity key={t.key} style={s.tool} activeOpacity={0.75} onPress={t.onPress} accessibilityRole="button" accessibilityLabel={t.a11y}>
                <t.icon size={19} color={t.tint} strokeWidth={2.2} />
                <Text style={[s.toolText, t.key === 'del' && { color: '#FCA5A5' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        {/* Send */}
        {status && !unsent ? (
          <View style={s.status}>
            <CheckCheck size={14} color="#4ADE80" strokeWidth={2.6} />
            <Text style={s.statusText} numberOfLines={2}>{status.text}</Text>
          </View>
        ) : null}

        {onSend || onOpenTrip ? (
          <View style={s.buttons}>
            {onOpenTrip ? (
              <TouchableOpacity style={[s.btn, s.ghost, !onSend && { flex: 1 }]} activeOpacity={0.85} onPress={onOpenTrip}>
                <Route size={17} color={Colors.white} strokeWidth={2.3} />
                <Text style={s.sendText}>Open trip</Text>
              </TouchableOpacity>
            ) : null}
            {onSend ? (
              <TouchableOpacity
                style={[s.btn, { flex: 1 }, status && !unsent ? s.ghost : { backgroundColor: WA }]}
                activeOpacity={0.85}
                onPress={onSend}
              >
                <MessageCircle size={18} color={Colors.white} strokeWidth={2.3} />
                <View style={{ alignItems: 'center' }}>
                  <Text style={s.sendText}>{status?.state === 'sent' ? 'Send again' : status?.state === 'partial' ? 'Send more' : 'Send on WhatsApp'}</Text>
                  {unsent ? <Text style={s.sendSub}>Not sent to the customer yet</Text> : null}
                </View>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : status && unsent ? (
          <View style={s.status}>
            <Clock3 size={14} color="#FBBF24" strokeWidth={2.4} />
            <Text style={[s.statusText, { color: '#FDE68A' }]} numberOfLines={2}>{status.text}</Text>
          </View>
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#121214' },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 16, paddingBottom: 4 },
  title: { color: Colors.white, fontSize: 17, fontWeight: '800' },
  sub: { color: '#A1A1AA', fontSize: 12, marginTop: 2 },
  caption: { color: '#D4D4D8', fontSize: 12, fontWeight: '600', marginTop: 2 },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },

  video: { height: 260, borderRadius: 20, backgroundColor: '#27272A', alignItems: 'center', justifyContent: 'center', gap: 14 },
  play: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#E0503B', alignItems: 'center', justifyContent: 'center', paddingLeft: 4 },
  openRow: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  openText: { color: Colors.white, fontSize: 13, fontWeight: '700' },
  counter: { position: 'absolute', top: 14, right: 20, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  counterText: { color: Colors.white, fontSize: 12, fontWeight: '700' },
  dots: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)' },
  dotOn: { backgroundColor: Colors.white, width: 16 },

  card: { marginHorizontal: 16, marginTop: 10, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.07)', paddingHorizontal: 12, paddingVertical: 10 },
  factRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  markText: { fontSize: 12, fontWeight: '800' },
  infoWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  factText: { flex: 1, color: '#D4D4D8', fontSize: 13 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.14)', marginVertical: 9 },
  geoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 24 },
  geoText: { flex: 1, color: '#D4D4D8', fontSize: 13, fontVariant: ['tabular-nums'] },
  geoToggle: { color: '#A1A1AA', fontSize: 12, fontWeight: '700' },
  mapsLink: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', marginTop: 6, marginLeft: 22 },
  mapsText: { color: '#93C5FD', fontSize: 12, fontWeight: '700' },
  stampScrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', paddingHorizontal: 12, paddingBottom: 14, backgroundColor: 'rgba(0,0,0,0.35)' },
  stamp: { borderRadius: 14, overflow: 'hidden' },

  tools: { flexDirection: 'row', gap: 8, marginHorizontal: 16, marginTop: 10 },
  tool: { flex: 1, minHeight: 58, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 4, paddingVertical: 8 },
  toolText: { color: '#E4E4E7', fontSize: 12, fontWeight: '700', textAlign: 'center' },

  status: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginHorizontal: 16, marginTop: 12 },
  statusText: { flexShrink: 1, color: '#BBF7D0', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: 10, marginHorizontal: 16, marginTop: 12 },
  btn: { minHeight: 54, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 8 },
  ghost: { backgroundColor: 'rgba(255,255,255,0.14)' },
  sendText: { color: Colors.white, fontSize: 16, fontWeight: '800' },
  sendSub: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '600', marginTop: 1 },
});
