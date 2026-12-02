/**
 * Third-party trip: how the partner's driver reports (Lazin, 13 Nov #9380, #9381, #9504).
 *
 * - Send driver link: WhatsApp to the partner driver with the trip's one-trip page
 *   (Arrived / Left with a photo, position while open). Shows whether it was opened.
 * - Add their update: when the partner sends photos on WhatsApp instead, record the
 *   step at a stop at the time it happened, with the photo — the same as the link.
 * Both feed the stop times and Photos to send like a company driver's app.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { Camera, Clock3, Link2, MapPin, PenLine, PlusCircle, RefreshCw, Send, Truck, X } from 'lucide-react-native';
import { isoToWall } from '@mercon/shared-types';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { chooseMedia, type CapturedMedia } from '@mercon/mobile-shared/lib/camera';
import { operatorService, type OperatorTripDetail, type PartnerLink } from '../../../../lib/operator';
import { sortedStops, stopName, type Formatters } from '../tripDetailsModel';
import { Card, INK, MUTED, WA_LIGHT, WA_INK, tap } from './parts';
import { TimeWheel } from './TimeWheel';
import { brandText } from '@mercon/mobile-shared/lib/brand';
import { haptics } from '@mercon/mobile-shared/lib/haptics';

const CLOSED = ['Completed', 'Invoiced', 'Cancelled'];
const DAY = 24 * 3600_000;
const digits = (p?: string | null) => (p ?? '').replace(/[^0-9]/g, '');
/** 05XXXXXXXX → 9665XXXXXXXX for WhatsApp. */
const waNumber = (p?: string | null) => {
  const d = digits(p);
  if (d.startsWith('966')) return d;
  if (d.startsWith('0')) return `966${d.slice(1)}`;
  return d.length === 9 ? `966${d}` : d;
};
const secsOf = (c: string) => { const [h = 0, m = 0, s = 0] = c.split(':').map((x) => Number(x) || 0); return h * 3600 + m * 60 + s; };

function linkMessage(trip: OperatorTripDetail, url: string): string {
  const stops = sortedStops(trip);
  const route = stops.length ? `${stops[0].location_name ?? ''} → ${stops[stops.length - 1].location_name ?? ''}` : '';
  return [
    brandText(`MERCON · Trip ${trip.ref_id ?? ''}`).trim(),
    route,
    '',
    'Open this link and at every stop tap "Arrived", then "Leaving" when you go — with a photo each time:',
    url,
    '',
    'هذا الرابط لهذه الرحلة فقط: اضغط "وصلت" ثم "مغادرة" في كل محطة مع صورة.',
    'یہ لنک صرف اس ٹرپ کے لیے ہے: ہر اسٹاپ پر "پہنچ گیا" اور پھر "روانہ" دبائیں، تصویر کے ساتھ۔',
  ].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
}

export function PartnerCard({ trip, f, tz, onSaved }: { trip: OperatorTripDetail; f: Formatters; tz: string; onSaved: () => void }) {
  const [link, setLink] = useState<PartnerLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const closed = CLOSED.includes(trip.status);
  const phone = trip.third_party_driver_phone;

  useEffect(() => {
    let live = true;
    operatorService.partnerLink(trip.id).then((l) => live && setLink(l)).catch(() => undefined);
    return () => { live = false; };
  }, [trip.id]);

  const send = async (renew = false) => {
    tap();
    setBusy(true);
    try {
      const l = await operatorService.makePartnerLink(trip.id, renew);
      setLink(l);
      const text = encodeURIComponent(linkMessage(trip, l.url));
      const to = waNumber(phone);
      await Linking.openURL(to ? `https://wa.me/${to}?text=${text}` : `https://wa.me/?text=${text}`);
    } catch (e) {
      haptics.error(); Alert.alert('Could not send the link', getApiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const more = () => {
    Alert.alert('Driver link', 'A new link turns off the one already sent.', [
      { text: 'Send a new link', onPress: () => void send(true) },
      {
        text: 'Turn off link',
        style: 'destructive',
        onPress: () => operatorService.revokePartnerLink(trip.id).then(() => setLink(null)).catch((e) => Alert.alert('Could not turn it off', getApiErrorMessage(e))),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const opened = link
    ? link.open_count
      ? `Opened ${link.open_count} time${link.open_count === 1 ? '' : 's'} · last ${f.smart(link.last_opened_at)}`
      : 'Sent · not opened yet'
    : closed ? 'Trip finished' : 'No link sent yet';

  return (
    <Card style={s.card}>
      <View style={s.head}>
        <View style={s.headIcon}><Truck size={18} color={INK} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title}>Third-party driver</Text>
          <Text style={s.sub} numberOfLines={1}>{[trip.third_party_driver_name, trip.third_party_vehicle_plate, phone].filter(Boolean).join(' · ') || 'No driver details'}</Text>
        </View>
      </View>

      <View style={s.linkRow}>
        <Link2 size={14} color={link?.open_count ? '#15803D' : MUTED} />
        <Text style={[s.linkText, !!link?.open_count && { color: '#15803D' }]} numberOfLines={1}>{opened}</Text>
        {link && !closed ? (
          <TouchableOpacity onPress={more} hitSlop={8}><RefreshCw size={15} color={MUTED} /></TouchableOpacity>
        ) : null}
      </View>

      <View style={s.btns}>
        {!closed ? (
          <TouchableOpacity style={[s.btn, { backgroundColor: WA_LIGHT }, busy && { opacity: 0.6 }]} disabled={busy} onPress={() => void send(false)} activeOpacity={0.8}>
            <Send size={16} color={WA_INK} />
            <Text style={[s.btnText, { color: WA_INK }]}>{link ? 'Send link again' : 'Send driver link'}</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={[s.btn, { backgroundColor: '#F1F3F7' }]} onPress={() => { tap(); setAdding(true); }} activeOpacity={0.8}>
          <PlusCircle size={16} color={INK} />
          <Text style={s.btnText}>Add their update</Text>
        </TouchableOpacity>
      </View>
      <Text style={s.note}>{phone ? 'The link opens WhatsApp to the driver. ' : 'No driver phone — pick the chat in WhatsApp. '}Their steps show on the stops like your own driver’s.</Text>

      {adding ? <AddUpdateSheet trip={trip} f={f} tz={tz} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); onSaved(); }} /> : null}
    </Card>
  );
}

type When = 'now' | 'other';

function AddUpdateSheet({ trip, f, tz, onClose, onSaved }: { trip: OperatorTripDetail; f: Formatters; tz: string; onClose: () => void; onSaved: () => void }) {
  const stops = useMemo(() => sortedStops(trip), [trip]);
  const firstOpen = stops.findIndex((st) => !st.actual_departure);
  const [stopId, setStopId] = useState(stops[Math.max(0, firstOpen)]?.id ?? '');
  const stop = stops.find((st) => st.id === stopId);
  const [step, setStep] = useState<'arrived' | 'left'>(stop?.actual_arrival ? 'left' : 'arrived');
  const [media, setMedia] = useState<CapturedMedia | null>(null);
  const [now] = useState(() => new Date().toISOString());
  const [when, setWhen] = useState<When>('other');
  const [day, setDay] = useState(now);
  const [clock, setClock] = useState(() => `${isoToWall(now, tz).clock.slice(0, 5)}:00`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const other = useMemo(() => new Date(Date.parse(day) + (secsOf(clock) - secsOf(isoToWall(day, tz).clock)) * 1000).toISOString(), [day, clock, tz]);
  const at = when === 'now' ? now : other;
  const future = Date.parse(at) > Date.parse(now) + 2 * 60_000;
  const days = useMemo(() => {
    const out: string[] = [];
    for (let i = 3; i >= 0; i--) out.push(new Date(Date.parse(now) - i * DAY).toISOString());
    return out;
  }, [now]);

  const kindOf = (t: string) => (/pick/i.test(t) ? 'Loading' : /drop/i.test(t) ? 'Offloading' : 'Stop');
  const leftLabel = stop && /pick/i.test(stop.stop_type) ? 'Loaded & left' : stop && /drop/i.test(stop.stop_type) ? 'Offloaded & left' : 'Left';

  const pickPhoto = async () => {
    try {
      const m = await chooseMedia();
      if (m) setMedia(m);
    } catch (e) {
      haptics.error(); Alert.alert('Could not open the photo', getApiErrorMessage(e));
    }
  };

  const save = async () => {
    if (!stop || future) return;
    setBusy(true);
    setError(null);
    try {
      const r = await operatorService.addPartnerStep(trip.id, { stop_id: stop.id, step, at }, media ? { uri: media.uri, name: media.fileName ?? undefined, mimeType: media.mimeType } : null);
      if (r.all_done) Alert.alert('Last stop done', 'Every stop is done — finish the trip when you are ready.');
      onSaved();
    } catch (e) {
      setError(getApiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppModal visible onClose={onClose} type="bottom-sheet" title="Add their update" maxHeight="94%">
      <ScrollView keyboardShouldPersistTaps="handled">
        <Text style={s.lead}>Which stop?</Text>
        {stops.map((st, i) => {
          const on = st.id === stopId;
          const done = st.actual_departure ? `left ${f.smart(st.actual_departure)}` : st.actual_arrival ? `arrived ${f.smart(st.actual_arrival)}` : null;
          return (
            <TouchableOpacity key={st.id} style={[s.opt, on && s.optOn]} onPress={() => { tap(); setStopId(st.id); setStep(st.actual_arrival ? 'left' : 'arrived'); }} activeOpacity={0.85}>
              <View style={[s.num, on && { backgroundColor: INK }]}><Text style={[s.numText, on && { color: '#fff' }]}>{i + 1}</Text></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.optTitle} numberOfLines={1}>{stopName(st, i)}</Text>
                <Text style={s.optSub} numberOfLines={1}>{[kindOf(st.stop_type), done].filter(Boolean).join(' · ')}</Text>
              </View>
            </TouchableOpacity>
          );
        })}

        <Text style={[s.lead, { marginTop: 8 }]}>What happened?</Text>
        <View style={s.seg}>
          {(['arrived', 'left'] as const).map((k) => (
            <TouchableOpacity key={k} style={[s.segBtn, step === k && s.segOn]} onPress={() => { tap(); setStep(k); }}>
              {k === 'arrived' ? <MapPin size={15} color={step === k ? '#fff' : INK} /> : <Truck size={15} color={step === k ? '#fff' : INK} />}
              <Text style={[s.segText, step === k && { color: '#fff' }]}>{k === 'arrived' ? 'Arrived' : leftLabel}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={[s.lead, { marginTop: 12 }]}>When?</Text>
        <View style={s.seg}>
          <TouchableOpacity style={[s.segBtn, when === 'other' && s.segOn]} onPress={() => { tap(); setWhen('other'); }}>
            <PenLine size={15} color={when === 'other' ? '#fff' : INK} />
            <Text style={[s.segText, when === 'other' && { color: '#fff' }]}>{when === 'other' ? f.dayTime(other) : 'Time on their message'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.segBtn, when === 'now' && s.segOn, { flex: 0.5 }]} onPress={() => { tap(); setWhen('now'); }}>
            <Clock3 size={15} color={when === 'now' ? '#fff' : INK} />
            <Text style={[s.segText, when === 'now' && { color: '#fff' }]}>Now</Text>
          </TouchableOpacity>
        </View>
        {when === 'other' ? (
          <View style={s.picker}>
            <View style={s.days}>
              {days.map((d) => {
                const on = isoToWall(d, tz).date === isoToWall(day, tz).date;
                return (
                  <TouchableOpacity key={d} style={[s.dayChip, on && s.dayChipOn]} onPress={() => { tap(); setDay(d); }}>
                    <Text style={[s.dayText, on && { color: '#fff' }]}>{f.dayKey(d) === f.dayKey(now) ? 'Today' : f.dayMonth(d)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TimeWheel compact value={clock} onChange={setClock} />
          </View>
        ) : null}

        <Text style={[s.lead, { marginTop: 12 }]}>Photo they sent</Text>
        {media ? (
          <View style={s.photoRow}>
            {media.type === 'image' ? <Image source={{ uri: media.uri }} style={s.thumb} /> : <View style={[s.thumb, s.thumbVideo]}><Camera size={18} color={MUTED} /></View>}
            <Text style={[s.optSub, { flex: 1 }]} numberOfLines={1}>{media.fileName ?? (media.type === 'image' ? 'Photo' : 'Video')}</Text>
            <TouchableOpacity onPress={() => setMedia(null)} hitSlop={8}><X size={18} color={MUTED} /></TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={s.photoPick} onPress={() => void pickPhoto()} activeOpacity={0.8}>
            <Camera size={17} color={INK} />
            <Text style={s.btnText}>Choose the photo (saved from WhatsApp)</Text>
          </TouchableOpacity>
        )}

        {future ? <Text style={s.error}>The time can’t be in the future.</Text> : null}
        {error ? <Text style={s.error}>{error}</Text> : null}
        <TouchableOpacity style={[s.primary, (busy || future || !stop) && { opacity: 0.5 }]} disabled={busy || future || !stop} onPress={() => { tap(); void save(); }}>
          <Text style={s.primaryText}>{busy ? 'Saving…' : `Save · ${step === 'arrived' ? 'arrived' : 'left'} ${f.time(at)}`}</Text>
        </TouchableOpacity>
        <Text style={s.note}>Sets the stop’s time and files the photo under it — then send it to the customer from Photos to send.</Text>
      </ScrollView>
    </AppModal>
  );
}

const s = StyleSheet.create({
  card: { padding: 14, marginBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#F1F3F7', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '800', color: INK },
  sub: { fontSize: 13, color: MUTED, marginTop: 1 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  linkText: { flex: 1, fontSize: 13, fontWeight: '600', color: MUTED },
  btns: { flexDirection: 'row', gap: 8, marginTop: 10 },
  btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 12, paddingVertical: 12 },
  btnText: { fontSize: 14, fontWeight: '800', color: INK },
  note: { fontSize: 12, color: MUTED, marginTop: 8, lineHeight: 16 },
  lead: { fontSize: 15, fontWeight: '700', color: INK, marginBottom: 8 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderColor: '#E4E4E7', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 6 },
  optOn: { borderColor: INK, backgroundColor: '#FAFAFA' },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#F1F3F7', alignItems: 'center', justifyContent: 'center' },
  numText: { fontSize: 13, fontWeight: '800', color: INK },
  optTitle: { fontSize: 15, fontWeight: '800', color: INK },
  optSub: { fontSize: 13, color: MUTED, marginTop: 1 },
  seg: { flexDirection: 'row', gap: 8 },
  segBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 12, paddingVertical: 12, borderWidth: 1.5, borderColor: '#E4E4E7' },
  segOn: { backgroundColor: INK, borderColor: INK },
  segText: { fontSize: 14, fontWeight: '800', color: INK },
  picker: { borderWidth: 1, borderColor: '#E4E4E7', borderRadius: 14, padding: 10, marginTop: 8 },
  days: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  dayChip: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: '#E4E4E7' },
  dayChipOn: { backgroundColor: INK, borderColor: INK },
  dayText: { fontSize: 13, fontWeight: '800', color: INK },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#E4E4E7', borderRadius: 14, padding: 8 },
  thumb: { width: 48, height: 48, borderRadius: 10, backgroundColor: '#F1F3F7' },
  thumbVideo: { alignItems: 'center', justifyContent: 'center' },
  photoPick: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#C9CCD6', borderRadius: 14, paddingVertical: 14 },
  error: { fontSize: 13, fontWeight: '700', color: '#B42318', textAlign: 'center', marginTop: 10 },
  primary: { backgroundColor: INK, borderRadius: 14, paddingVertical: 15, alignItems: 'center', marginTop: 14 },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});

