/**
 * "From drivers": the photo / video sets drivers sent (loading, arrival,
 * stop, proof of delivery, delay), newest first. Sets with something the
 * customer hasn't had yet come first under "To send"; Send opens the trip
 * with its share sheet on that set, so the WhatsApp message and the "sent"
 * record are the same as from the trip page. Sets already passed on sit
 * under "Sent". "Mark read" takes a set out of "To send" for everyone without
 * sending it (new photos in the set bring it back). Tapping a card or a photo
 * opens the photos themselves (each marked sent or not) with Send and Open trip.
 * Each set leads with the driver's photo and the customer's logo, the kind of
 * set as a coloured tag, and the trip's tags (no., date, round trip / one-way,
 * plate, route) — components/RowCard.
 */
import React, { useMemo } from 'react';
import { View, Text, ScrollView, RefreshControl, TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Check, CheckCheck, CircleCheckBig, ImageOff, MessageCircle, Play, TriangleAlert, Camera, type LucideIcon } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { needsSending, type DriverUpdate, type LiveMediaItem } from '../../../lib/operator';
import { stageTitle, durationText, photoSetWhere } from '../../dashboard/actions/actionModel';
import { niceName } from '../../trips/create/components/ui';
import { EmptyState, SectionLabel, SkeletonCard, INK, LINE, MUTED, p, tap } from './parts';
import { Faces, KindPill, People, RouteLine, TripTags, type PillTone } from './RowCard';
import { useCards } from '../hooks/useCards';
import type { TripCard } from '../api/notificationsApi';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

/** The kind of photo set at a glance: delay red, delivery green, loading blue. */
function stageLook(u: DriverUpdate): { icon: LucideIcon; tone: PillTone } {
  if (u.stage === 'delay') return { icon: TriangleAlert, tone: 'red' };
  const title = stageTitle(u);
  if (u.stage === 'delivered' || title === 'Proof of delivery') return { icon: CircleCheckBig, tone: 'green' };
  if (u.stage === 'loaded' || title === 'Loading photos') return { icon: Camera, tone: 'blue' };
  return { icon: Camera, tone: 'gray' };
}

const WA = '#16A34A';
const THUMBS = 4;
const RECIPIENT: Record<string, string> = { customer_group: 'customer group', customer_contact: 'customer', internal: 'our team', other: 'another number' };

const isVideo = (m: LiveMediaItem) => m.kind === 'video' || !!m.mime?.startsWith('video/');

function countLabel(list: LiveMediaItem[]): string {
  const videos = list.filter(isVideo).length;
  if (videos === list.length) return `${list.length} video${list.length === 1 ? '' : 's'}`;
  if (videos === 0) return `${list.length} photo${list.length === 1 ? '' : 's'}`;
  return `${list.length} items`;
}

export function DriversTab({ updates, loading, now, refreshing, onRefresh, onSend, onView, onMarkRead }: {
  updates: DriverUpdate[];
  loading: boolean;
  now: number;
  refreshing: boolean;
  onRefresh: () => void;
  /** Opens the trip with the share sheet on this set. */
  onSend: (u: DriverUpdate) => void;
  /** Opens the set's photos full screen, at `index`. */
  onView: (u: DriverUpdate, index: number) => void;
  /** Takes these sets out of "To send" without sending them. */
  onMarkRead: (us: DriverUpdate[]) => void;
}) {
  const { toSend, sent } = useMemo(() => {
    const newest = [...updates].sort((a, b) => new Date(b.latest_at).getTime() - new Date(a.latest_at).getTime());
    // One photo sent is enough — a set with any photo sent moves to Sent (the rest show as not sent on the trip).
    return { toSend: newest.filter(needsSending), sent: newest.filter((u) => !needsSending(u)) };
  }, [updates]);

  const tripIds = useMemo(() => updates.map((u) => u.trip.id), [updates]);
  const cards = useCards(tripIds);

  const ago = (iso: string) => {
    const min = (now - new Date(iso).getTime()) / 60000;
    return min < 1 ? 'just now' : `${durationText(min)} ago`;
  };

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: 12, paddingBottom: 120, paddingHorizontal: 16, gap: 20 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={withRefreshHaptic(onRefresh)} tintColor={Colors.primary} />}
    >
      {loading && updates.length === 0 ? (
        <SkeletonCard rows={3} />
      ) : updates.length === 0 ? (
        <EmptyState icon={Camera} title="No driver updates yet" text="Photos and videos drivers take at loading, stops and delivery show up here." />
      ) : (
        <>
          {toSend.length === 0 ? (
            <View style={[p.card, s.done]}>
              <CheckCheck size={18} color={WA} strokeWidth={2.4} />
              <Text style={s.doneText}>Everything drivers sent has been passed on</Text>
            </View>
          ) : (
            <View>
              <SectionLabel
                title="To send"
                count={toSend.length}
                right={toSend.length > 1 ? (
                  <TouchableOpacity onPress={() => { tap(); onMarkRead(toSend); }} hitSlop={8} accessibilityRole="button">
                    <Text style={s.markAll}>Mark all read</Text>
                  </TouchableOpacity>
                ) : null}
              />
              <View style={{ gap: 10 }}>
                {toSend.map((u) => <UpdateCard key={`${u.trip.id}:${u.key}`} u={u} card={cards.trip(u.trip.id)} now={now} when={ago(u.latest_at)} onSend={onSend} onView={onView} onMarkRead={onMarkRead} />)}
              </View>
            </View>
          )}

          {sent.length ? (
            <View>
              <SectionLabel title="Sent or read" count={sent.length} />
              <View style={p.card}>
                {sent.map((u, i) => <SentRow key={`${u.trip.id}:${u.key}`} u={u} card={cards.trip(u.trip.id)} first={i === 0} when={ago(u.latest_at)} onView={onView} />)}
              </View>
            </View>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

function Thumb({ m, size, more }: { m: LiveMediaItem; size: number; more?: number }) {
  const uri = isVideo(m) ? null : resolveMediaUrl(m.url);
  return (
    <View style={[s.thumb, { width: size, height: size }]}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} /> : (
        <View style={[StyleSheet.absoluteFill, s.thumbEmpty, isVideo(m) && { backgroundColor: INK }]}>
          {isVideo(m) ? <Play size={16} color={Colors.white} fill={Colors.white} /> : <ImageOff size={16} color="#A1A1AA" />}
        </View>
      )}
      {more ? <View style={s.more}><Text style={s.moreText}>+{more}</Text></View> : null}
    </View>
  );
}

function UpdateCard({ u, card, now, when, onSend, onView, onMarkRead }: {
  u: DriverUpdate; card?: TripCard; now: number; when: string; onSend: (u: DriverUpdate) => void; onView: (u: DriverUpdate, index: number) => void; onMarkRead: (us: DriverUpdate[]) => void;
}) {
  const unsent = u.items.filter((m) => !u.sent_ids.includes(m.id));
  const shown = unsent.slice(0, THUMBS);
  const extra = unsent.length - shown.length;
  const title = stageTitle(u);
  const where = photoSetWhere(u, niceName);
  const crew = [u.vehicle_plate, u.driver ? niceName(u.driver.name) : null].filter(Boolean).join(' · ');
  const to = u.customer?.group_name || niceName(u.customer?.name) || 'customer';
  const partSent = u.sent_ids.length > 0;
  const look = stageLook(u);

  return (
    <TouchableOpacity style={[p.card, s.card]} onPress={() => { tap(); onView(u, Math.max(0, u.items.indexOf(unsent[0]))); }} activeOpacity={0.85}
      accessibilityRole="button" accessibilityLabel={`${title}, ${u.trip.ref_id ?? ''}, ${countLabel(unsent)} to send`}>
      {card ? (
        <View style={s.head}>
          <Faces driver={card.driver} customer={card.customer} icon={look.icon} tone={look.tone} size={46} />
          <View style={{ flex: 1, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}><KindPill icon={look.icon} label={title} tone={look.tone} /></View>
              <Text style={s.when}>{when}</Text>
            </View>
            {where ? <Text style={s.where} numberOfLines={1}>{where}</Text> : null}
            <TripTags card={card} now={now} />
            <RouteLine card={card} />
          </View>
        </View>
      ) : (
        <View style={s.head}>
          <View style={[s.stage, u.stage === 'delay' && { backgroundColor: '#FEF3F2' }]}>
            {u.stage === 'delay' ? <TriangleAlert size={16} color="#D92D20" strokeWidth={2.3} /> : <Camera size={16} color={INK} strokeWidth={2.2} />}
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={s.title} numberOfLines={1}>{title}</Text>
            {where ? <Text style={s.where} numberOfLines={1}>{where}</Text> : null}
            <Text style={s.meta} numberOfLines={1}>{[u.trip.ref_id, niceName(u.customer?.name)].filter(Boolean).join(' · ')}</Text>
            {u.trip.route ? <Text style={s.route} numberOfLines={1}>{u.trip.route}</Text> : null}
          </View>
          <Text style={s.when}>{when}</Text>
        </View>
      )}

      <View style={s.thumbs}>
        {shown.map((m, i) => (
          <TouchableOpacity key={m.id} activeOpacity={0.85} onPress={() => { tap(); onView(u, u.items.indexOf(m)); }} accessibilityLabel={`Photo ${i + 1}`}>
            <Thumb m={m} size={64} more={i === shown.length - 1 && extra > 0 ? extra : undefined} />
          </TouchableOpacity>
        ))}
      </View>

      {u.delay_note ? <Text style={s.note} numberOfLines={2}>“{u.delay_note}”</Text> : null}

      <View style={s.foot}>
        <View style={{ flex: 1 }}>
          <Text style={s.count} numberOfLines={1}>{countLabel(unsent)} new{partSent ? ` · ${u.sent_ids.length} sent before` : ''}</Text>
          {/* The faces on top already say who: no squeezed name line beside the buttons (TestFlight 21 Nov alignment). */}
          {!card && crew ? <Text style={s.meta} numberOfLines={1}>{crew}</Text> : null}
        </View>
        <TouchableOpacity style={s.read} onPress={() => { tap(); onMarkRead([u]); }} hitSlop={6} accessibilityLabel="Mark as read without sending">
          <Check size={15} color={INK} strokeWidth={2.4} />
          <Text style={s.readText}>Mark read</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.send} onPress={() => { tap(); onSend(u); }} hitSlop={6} accessibilityLabel={`Send to ${to}`}>
          <MessageCircle size={15} color={Colors.white} strokeWidth={2.4} />
          <Text style={s.sendText}>Send</Text>
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
}

function SentRow({ u, card, first, when, onView }: { u: DriverUpdate; card?: TripCard; first: boolean; when: string; onView: (u: DriverUpdate, index: number) => void }) {
  const last = [...u.shares].sort((a, b) => new Date(b.shared_at).getTime() - new Date(a.shared_at).getTime())[0];
  const cover = u.items[0];
  // Marked read without sending: say so, never "sent to the customer".
  const readOnly = !last && !!u.marked_read;
  return (
    <TouchableOpacity style={[s.row, !first && p.rowBorder]} onPress={() => { tap(); onView(u, 0); }} activeOpacity={0.6}
      accessibilityRole="button" accessibilityLabel={`${stageTitle(u)}, ${u.trip.ref_id ?? ''}, sent`}>
      {cover ? <Thumb m={cover} size={40} /> : null}
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={s.rowTitle} numberOfLines={1}>{stageTitle(u)} · {u.trip.ref_id ?? ''}</Text>
        <Text style={s.meta} numberOfLines={1}>
          {countLabel(u.items)}
          {last ? ` · to ${RECIPIENT[last.recipient] ?? 'customer'}${last.shared_by ? ` by ${niceName(last.shared_by)}` : ''}` : ''}
          {readOnly ? ` · read, not sent${u.marked_read?.by ? ` · ${niceName(u.marked_read.by)}` : ''}` : ''}
        </Text>
        {card ? <People card={card} /> : null}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        {readOnly ? <Check size={16} color={MUTED} strokeWidth={2.4} /> : <CheckCheck size={16} color={WA} strokeWidth={2.4} />}
        <Text style={s.when}>{when}</Text>
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  done: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  doneText: { flex: 1, fontSize: 14, fontWeight: '600', color: '#15803D' },

  card: { padding: 14, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  stage: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#F4F4F5', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '700', color: INK },
  where: { fontSize: 12, fontWeight: '700', color: '#C4432F' },
  meta: { fontSize: 12, color: MUTED },
  route: { fontSize: 12, fontWeight: '600', color: INK },
  when: { fontSize: 12, color: MUTED, fontVariant: ['tabular-nums'] },
  thumbs: { flexDirection: 'row', gap: 6 },
  thumb: { borderRadius: 10, overflow: 'hidden', backgroundColor: '#E4E7EE' },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#E4E7EE' },
  more: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(62,60,61,0.6)', alignItems: 'center', justifyContent: 'center' },
  moreText: { fontSize: 15, fontWeight: '700', color: Colors.white },
  note: { fontSize: 13, color: '#B42318', lineHeight: 18 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderTopColor: '#F1F1F3', paddingTop: 10 },
  count: { fontSize: 13, fontWeight: '600', color: INK },
  send: { height: 36, paddingHorizontal: 16, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: WA },
  sendText: { fontSize: 14, fontWeight: '700', color: Colors.white },
  read: { height: 36, paddingHorizontal: 12, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#F4F4F5' },
  readText: { fontSize: 13, fontWeight: '700', color: INK },
  markAll: { fontSize: 13, fontWeight: '700', color: Colors.primary },

  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderColor: LINE },
  rowTitle: { fontSize: 14, fontWeight: '600', color: INK },
});
