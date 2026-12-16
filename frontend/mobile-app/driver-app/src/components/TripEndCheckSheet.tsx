/**
 * Asked when the driver taps something after hours of silence (TRP-0509, JDL,
 * 16 Dec): offload 3 was done on 15 Dec 17:14, the driver forgot to close the
 * trip and tapped the last stop + Finish the next afternoon — the duty read
 * 20 h and the office could not take the time back.
 *
 * - On "Arrived" / a send: "Still on this trip?" — yes carries on as tapped;
 *   no finishes the trip at the last update.
 * - On Finish: "When did the trip end?" — at the last update, or now.
 *
 * Only these two times are offered — never a free time — so a driver can't
 * shorten a trip below what they recorded; the server checks it too.
 */
import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Check, Clock3, Flag, Hourglass } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { formatDayTime, formatTime } from '@mercon/mobile-shared/lib/dates';
import { useLanguage } from '@mercon/mobile-shared/lib/language-context';

export interface LastUpdate {
  at: string;
  /** "offload 3 Riyadh" / "screenshot" — what the driver did then. */
  what: string | null;
}

interface Props {
  visible: boolean;
  /** finish: the Finish button. arrive / send: the first tap on a stop after the silence. */
  kind: 'finish' | 'arrive' | 'send';
  last: LastUpdate | null;
  gapMs: number;
  /** The stop being tapped (arrive / send). */
  stopName?: string | null;
  duty?: boolean;
  busy?: boolean;
  /** Carry on: arrive / send now, or finish now. */
  onNow: () => void;
  /** The trip ended at the last update: finish it then. */
  onEndedThen: () => void;
  onClose: () => void;
}

const AMBER = '#B54708';
/**
 * Keeps a place name in its own direction: an Arabic stop name inside an English (or
 * Urdu) line otherwise reorders the words around it ("22 — الرياض h 04 min").
 */
const isolate = (s: string) => `\u2068${s}\u2069`;

export function TripEndCheckSheet({ visible, kind, last, gapMs, stopName, duty, busy, onNow, onEndedThen, onClose }: Props) {
  const { t } = useLanguage();
  if (!last) return null;
  const h = Math.floor(gapMs / 3600_000);
  const m = Math.round((gapMs % 3600_000) / 60_000);
  const ago = h ? `${h} ${t('time_h', 'h')} ${String(m).padStart(2, '0')} ${t('time_min', 'min')}` : `${m} ${t('time_min', 'min')}`;
  const finishing = kind === 'finish';
  const now = new Date().toISOString();

  const title = finishing
    ? duty ? t('end_check_title_duty', 'When did the duty end?') : t('end_check_title_finish', 'When did the trip end?')
    : t('end_check_title_still', 'Still on this trip?');
  const thenTitle = finishing
    ? `${t('end_check_at_last', 'At my last update')}`
    : duty ? t('end_check_no_duty', 'No — the duty ended then') : t('end_check_no', 'No — the trip ended then');
  const thenSub = `${formatDayTime(last.at)}${last.what ? ` · ${isolate(last.what)}` : ''}`;
  const nowTitle = finishing
    ? t('end_check_now', 'Just now')
    : t('end_check_yes', 'Yes, I am still on this trip');
  const nowSub = finishing
    ? formatDayTime(now)
    : kind === 'arrive'
      ? `${t('end_check_arrived_now', 'Arrived now')}${stopName ? ` · ${isolate(stopName)}` : ''} · ${formatTime(now)}`
      : `${t('end_check_send_now', 'Send now')}${stopName ? ` · ${isolate(stopName)}` : ''}`;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.overlay}>
        <View style={s.sheet}>
          <View style={s.iconWrap}><Hourglass size={26} color={AMBER} strokeWidth={2.2} /></View>
          <Text style={s.title}>{title}</Text>
          {/* Two lines, so the time ago never mixes with a place name in another script. */}
          <Text style={s.body}>{t('end_check_last', 'Your last update was')} <Text style={s.bold}>{ago}</Text> {t('end_check_ago', 'ago')}:</Text>
          <View style={s.lastBox}>
            <Text style={s.lastWhat} numberOfLines={1}>{last.what ? isolate(last.what) : t('ext_screenshot', 'screenshot')}</Text>
            <Text style={s.lastAt}>{formatDayTime(last.at)}</Text>
          </View>

          <TouchableOpacity style={[s.opt, s.optMain]} activeOpacity={0.85} disabled={busy} onPress={onEndedThen} accessibilityRole="button">
            <View style={[s.optIcon, { backgroundColor: '#FEF0C7' }]}><Flag size={20} color={AMBER} /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.optTitle}>{thenTitle}</Text>
              <Text style={s.optSub} numberOfLines={2}>{finishing ? thenSub : `${t('end_check_finish_at', 'Finish it at')} ${formatDayTime(last.at)}`}</Text>
            </View>
            {busy ? <ActivityIndicator color={AMBER} /> : null}
          </TouchableOpacity>

          <TouchableOpacity style={s.opt} activeOpacity={0.85} disabled={busy} onPress={onNow} accessibilityRole="button">
            <View style={[s.optIcon, { backgroundColor: Colors.gray100 }]}>{finishing ? <Clock3 size={20} color={Colors.gray700} /> : <Check size={20} color={Colors.gray700} />}</View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.optTitle}>{nowTitle}</Text>
              <Text style={s.optSub} numberOfLines={2}>{nowSub}</Text>
            </View>
          </TouchableOpacity>

          <Text style={s.note}>{t('end_check_note', 'The office sees the time you choose. Pick the true one — your duty hours are counted from it.')}</Text>
          <TouchableOpacity onPress={onClose} disabled={busy} hitSlop={10} style={s.cancel} accessibilityRole="button">
            <Text style={s.cancelText}>{t('action_cancel', 'Cancel')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 30, gap: 10 },
  iconWrap: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#FFFAEB', alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  title: { fontSize: 21, fontWeight: '800', color: Colors.gray900, textAlign: 'center' },
  body: { fontSize: 15, color: Colors.gray600, textAlign: 'center', lineHeight: 21 },
  bold: { fontWeight: '800', color: Colors.gray900 },
  lastBox: { alignSelf: 'center', alignItems: 'center', backgroundColor: Colors.gray50, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 8, marginTop: -4, marginBottom: 6 },
  lastWhat: { fontSize: 16, fontWeight: '800', color: Colors.gray900 },
  lastAt: { fontSize: 14, color: Colors.gray600, marginTop: 1, fontVariant: ['tabular-nums'] },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderColor: Colors.gray200, borderRadius: 16, padding: 14 },
  optMain: { borderColor: '#FDB022', backgroundColor: '#FFFCF5' },
  optIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  optTitle: { fontSize: 16.5, fontWeight: '800', color: Colors.gray900 },
  optSub: { fontSize: 13.5, color: Colors.gray500, marginTop: 2 },
  note: { fontSize: 12.5, color: Colors.gray500, textAlign: 'center', marginTop: 4, lineHeight: 17 },
  cancel: { alignSelf: 'center', paddingVertical: 6 },
  cancelText: { fontSize: 15, fontWeight: '700', color: Colors.gray500 },
});
