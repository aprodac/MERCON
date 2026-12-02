/**
 * Why a stop ran late, logged by the office (TestFlight 14 Nov: "delay reasons and video — an
 * option for the operator to log them"). The driver app's delay report already exists; this is
 * the office's own: a reason and a note on the stop (PATCH /trips/:id/stops/:stopId/delay), and
 * a video or photo of it added to the stop like any office upload.
 */
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, TextInput, ActivityIndicator, Alert } from 'react-native';
import { Video } from 'lucide-react-native';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { operatorService, type DelayReasonCode } from '../../../../lib/operator';
import { INK, MUTED, tap } from './parts';
import { haptics } from '@mercon/mobile-shared/lib/haptics';

const REASONS: { code: DelayReasonCode; label: string }[] = [
  { code: 'Traffic', label: 'Traffic' },
  { code: 'CustomerNotReady', label: 'Customer not ready' },
  { code: 'SlowLoadingUnloading', label: 'Slow loading / offloading' },
  { code: 'VehicleBreakdown', label: 'Truck breakdown' },
  { code: 'RouteBlocked', label: 'Road blocked' },
  { code: 'Documentation', label: 'Paperwork' },
  { code: 'Weather', label: 'Weather' },
  { code: 'Other', label: 'Other' },
];

export function DelaySheet({ tripId, stop, onClose, onSaved, onAddVideo, saveLabel }: {
  /** The save button's words when something follows it ("Save and tell the customer"). */
  saveLabel?: string;
  tripId: string;
  stop: { id: string; name: string; delay_reason?: string | null; delay_note?: string | null } | null;
  onClose: () => void;
  onSaved: () => void;
  /** Add a video / photo at this stop (the normal office upload). */
  onAddVideo: () => void;
}) {
  const [reason, setReason] = useState<DelayReasonCode | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [shownFor, setShownFor] = useState<string | null>(null);
  if (stop && stop.id !== shownFor) {
    setShownFor(stop.id);
    setReason((REASONS.find((r) => r.code === stop.delay_reason)?.code ?? null));
    setNote(stop.delay_note ?? '');
  }

  const save = async () => {
    if (!stop || !reason) return;
    setSaving(true);
    try {
      await operatorService.logStopDelay(tripId, stop.id, reason, note);
      onSaved();
      onClose();
    } catch (e) {
      haptics.error(); Alert.alert('Could not save', getApiErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppModal visible={!!stop} onClose={onClose} type="bottom-sheet" title={stop ? `Delay at ${stop.name}` : 'Delay'}>
      <Text style={s.cap}>Why was it late?</Text>
      <View style={s.chips}>
        {REASONS.map((r) => {
          const on = reason === r.code;
          return (
            <TouchableOpacity key={r.code} style={[s.chip, on && s.chipOn]} onPress={() => { tap(); setReason(r.code); }} accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <Text style={[s.chipText, on && s.chipTextOn]}>{r.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={s.cap}>Note (optional)</Text>
      <TextInput style={s.note} value={note} onChangeText={setNote} placeholder="What happened" placeholderTextColor={MUTED} multiline maxLength={500} />
      <TouchableOpacity style={s.video} onPress={() => { tap(); onClose(); setTimeout(onAddVideo, 300); }} accessibilityRole="button">
        <Video size={16} color="#2449A8" />
        <Text style={s.videoText}>Add a video or photo of it</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[s.save, (!reason || saving) && { opacity: 0.5 }]} disabled={!reason || saving} onPress={() => { tap(); void save(); }} accessibilityRole="button">
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>{saveLabel ?? 'Save the reason'}</Text>}
      </TouchableOpacity>
    </AppModal>
  );
}

const s = StyleSheet.create({
  cap: { fontSize: 12, fontWeight: '800', color: MUTED, letterSpacing: 0.4, marginTop: 6, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  chip: { borderWidth: 1, borderColor: '#D6D9E0', borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#fff' },
  chipOn: { borderColor: '#B42318', backgroundColor: '#FDE8E6' },
  chipText: { fontSize: 13.5, fontWeight: '600', color: INK },
  chipTextOn: { color: '#B42318' },
  note: { borderWidth: 1, borderColor: '#D6D9E0', borderRadius: 12, padding: 12, minHeight: 70, fontSize: 14.5, color: INK, textAlignVertical: 'top' },
  video: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  videoText: { fontSize: 14, fontWeight: '700', color: '#2449A8' },
  save: { marginTop: 16, backgroundColor: INK, borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  saveText: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
});
