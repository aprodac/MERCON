/**
 * Entry forms for fuel, costs and maintenance — the same paper-and-grid look as the reports
 * (features/reports/reportUi). Fields are big and numeric where the number matters, with the unit
 * on the right and a hint underneath (last reading, company price), so copying a Petro app fill
 * is quick and a typo shows before it is saved.
 */
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Image, ActivityIndicator, Modal, Pressable, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, CalendarDays, Clock, X } from 'lucide-react-native';
import { DatePickerModal, TimePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import { choosePhoto, type CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { tap } from '../trips/details/components/parts';
import { MONO, R } from '../reports/reportUi';

export function FormCard({ title, right, children }: { title?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <View style={f.card}>
      {title ? <View style={f.cardHead}><Text style={f.cardTitle}>{title}</Text>{right}</View> : null}
      {children}
    </View>
  );
}

export function Row({ children }: { children: React.ReactNode }) {
  return <View style={f.row}>{children}</View>;
}

export function NumField({ label, value, onChange, unit, hint, warn, big, placeholder, decimals = true }: {
  label: string; value: string; onChange: (v: string) => void; unit?: string; hint?: React.ReactNode; warn?: string | null;
  big?: boolean; placeholder?: string; decimals?: boolean;
}) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
      <Text style={[f.label, warn ? { color: R.late } : null]}>{label}</Text>
      <View style={[f.box, focus && f.boxFocus, warn ? f.boxWarn : null]}>
        <TextInput
          value={value}
          onChangeText={(t) => onChange(t.replace(decimals ? /[^0-9.]/g : /[^0-9]/g, '').replace(/(\..*)\./g, '$1'))}
          keyboardType={decimals ? 'decimal-pad' : 'number-pad'}
          placeholder={placeholder ?? '0'}
          placeholderTextColor="#B9B8B4"
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          style={[f.input, big && f.inputBig, MONO]}
          accessibilityLabel={label}
        />
        {unit ? <Text style={f.unit}>{unit}</Text> : null}
      </View>
      {warn ? <Text style={f.warn}>{warn}</Text> : hint ? <Text style={f.hint}>{hint}</Text> : null}
    </View>
  );
}

export function TextField({ label, value, onChange, placeholder, multiline, suggestions }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean; suggestions?: string[];
}) {
  const [focus, setFocus] = useState(false);
  const shown = (suggestions ?? []).filter((s) => s && s !== value).slice(0, 4);
  return (
    <View style={{ gap: 4 }}>
      <Text style={f.label}>{label}</Text>
      <View style={[f.box, focus && f.boxFocus, multiline && { alignItems: 'flex-start' }]}>
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor="#B9B8B4"
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          multiline={multiline}
          style={[f.input, { fontSize: 15, fontWeight: '600' }, multiline && { minHeight: 64, textAlignVertical: 'top' }]}
          accessibilityLabel={label}
        />
      </View>
      {shown.length ? (
        <View style={f.sugs}>
          {shown.map((s) => (
            <TouchableOpacity key={s} onPress={() => { tap(); onChange(s); }} style={f.sug} accessibilityRole="button" accessibilityLabel={`Use ${s}`}>
              <Text style={f.sugText} numberOfLines={1}>{s}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Riyadh wall time parts of an instant. */
export function riyadhParts(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute };
}
/** A Riyadh wall time (UTC+3, no DST) as an instant. */
export const fromRiyadh = (y: number, m: number, d: number, h: number, min: number) => new Date(Date.UTC(y, m - 1, d, h - 3, min));

/** Date + time of a fill or cost, in Riyadh time, with Today / Yesterday shortcuts. */
export function WhenField({ value, onChange, label = 'When' }: { value: Date; onChange: (d: Date) => void; label?: string }) {
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const p = riyadhParts(value);
  const today = riyadhParts(new Date());
  const isToday = p.y === today.y && p.m === today.m && p.d === today.d;
  const y = riyadhParts(new Date(Date.now() - 86_400_000));
  const isYesterday = p.y === y.y && p.m === y.m && p.d === y.d;
  const dayText = value.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Riyadh' });
  const setDay = (yy: number, mm: number, dd: number) => onChange(fromRiyadh(yy, mm, dd, p.h, p.min));
  return (
    <View style={{ gap: 6 }}>
      <Text style={f.label}>{label}</Text>
      <View style={f.whenRow}>
        <TouchableOpacity style={[f.box, { flex: 1.4 }]} onPress={() => { tap(); setDateOpen(true); }} accessibilityRole="button" accessibilityLabel={`Date ${dayText}`}>
          <CalendarDays size={16} color={R.sub} />
          <Text style={f.whenText}>{dayText}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[f.box, { flex: 1 }]} onPress={() => { tap(); setTimeOpen(true); }} accessibilityRole="button" accessibilityLabel={`Time ${pad(p.h)}:${pad(p.min)}`}>
          <Clock size={16} color={R.sub} />
          <Text style={[f.whenText, MONO]}>{`${pad(p.h)}:${pad(p.min)}`}</Text>
        </TouchableOpacity>
      </View>
      <View style={f.sugs}>
        <Chip text="Today" on={isToday} onPress={() => setDay(today.y, today.m, today.d)} />
        <Chip text="Yesterday" on={isYesterday} onPress={() => setDay(y.y, y.m, y.d)} />
        <Chip text="Now" on={false} onPress={() => onChange(new Date())} />
      </View>
      <DatePickerModal
        visible={dateOpen}
        onClose={() => setDateOpen(false)}
        selectedDate={`${pad(p.d)}/${pad(p.m)}/${p.y}`}
        onSelectDate={(s) => { const [dd, mm, yy] = s.split('/').map(Number); setDay(yy, mm, dd); setDateOpen(false); }}
        title={label}
        showPresets
      />
      <TimePickerModal
        visible={timeOpen}
        onClose={() => setTimeOpen(false)}
        selectedTime={`${pad(p.h)}:${pad(p.min)}`}
        onSelectTime={(t) => { const [hh, mi] = t.split(':').map(Number); onChange(fromRiyadh(p.y, p.m, p.d, hh, mi)); setTimeOpen(false); }}
      />
    </View>
  );
}

export function Chip({ text, on, onPress }: { text: string; on: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={() => { tap(); onPress(); }} style={[f.chip, on && f.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[f.chipText, on && { color: R.xl }]}>{text}</Text>
    </TouchableOpacity>
  );
}

/** Receipt: a photo, or a screenshot of the Petro app transaction. */
export function ReceiptField({ photo, savedUrl, onPick, onClear, uploading }: {
  photo: CapturedPhoto | null; savedUrl?: string | null; onPick: (p: CapturedPhoto) => void; onClear: () => void; uploading?: boolean;
}) {
  const uri = photo?.uri ?? (savedUrl ? resolveMediaUrl(savedUrl) : null);
  const pick = async () => { tap(); const p = await choosePhoto().catch(() => null); if (p) onPick(p); };
  return (
    <View style={{ gap: 6 }}>
      <Text style={f.label}>Receipt</Text>
      {uri ? (
        <View style={f.receipt}>
          <Image source={{ uri }} style={f.receiptImg} resizeMode="cover" accessibilityLabel="Receipt" />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={f.receiptTitle}>{uploading ? 'Uploading…' : 'Receipt attached'}</Text>
            <TouchableOpacity onPress={pick} accessibilityRole="button"><Text style={f.link}>Change</Text></TouchableOpacity>
          </View>
          {uploading ? <ActivityIndicator color={R.xl} /> : (
            <TouchableOpacity onPress={() => { tap(); onClear(); }} hitSlop={10} accessibilityLabel="Remove receipt"><X size={18} color={R.sub} /></TouchableOpacity>
          )}
        </View>
      ) : (
        <TouchableOpacity style={f.addReceipt} onPress={pick} accessibilityRole="button" accessibilityLabel="Add receipt">
          <Camera size={18} color={R.xl} />
          <View style={{ flex: 1 }}>
            <Text style={f.addReceiptTitle}>Add receipt</Text>
            <Text style={f.hint}>A photo, or a screenshot of the Petro app transaction</Text>
          </View>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function SaveBar({ primary, onPrimary, secondary, onSecondary, busy, disabled, note }: {
  primary: string; onPrimary: () => void; secondary?: string; onSecondary?: () => void; busy?: boolean; disabled?: boolean; note?: string | null;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[f.bar, { paddingBottom: 10 + insets.bottom }]}>
      {note ? <Text style={f.barNote} numberOfLines={2}>{note}</Text> : null}
      <View style={f.barRow}>
        {secondary && onSecondary ? (
          <TouchableOpacity style={[f.btn, f.btnGhost, (disabled || busy) && { opacity: 0.45 }]} disabled={disabled || busy} onPress={() => { tap(); onSecondary(); }} accessibilityRole="button">
            <Text style={f.btnGhostText}>{secondary}</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={[f.btn, f.btnMain, (disabled || busy) && { opacity: 0.45 }]} disabled={disabled || busy} onPress={() => { tap(); onPrimary(); }} accessibilityRole="button">
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={f.btnMainText}>{primary}</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** A yes / no question in a sheet (no Alert, so it reads the same on every phone). */
export function ConfirmSheet({ visible, title, text, yes, no = 'Go back', onYes, onNo }: {
  visible: boolean; title: string; text: string; yes: string; no?: string; onYes: () => void; onNo: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onNo}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(20,20,20,0.35)' }} onPress={onNo} />
      <View style={[f.sheet, { paddingBottom: 14 + insets.bottom }]}>
        <Text style={f.sheetTitle}>{title}</Text>
        <Text style={f.sheetText}>{text}</Text>
        <View style={f.barRow}>
          <TouchableOpacity style={[f.btn, f.btnGhost]} onPress={() => { tap(); onNo(); }} accessibilityRole="button"><Text style={f.btnGhostText}>{no}</Text></TouchableOpacity>
          <TouchableOpacity style={[f.btn, f.btnMain]} onPress={() => { tap(); onYes(); }} accessibilityRole="button"><Text style={f.btnMainText}>{yes}</Text></TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

/** The field shows its own focus border; the browser's outline (web build) would double it. */
export const NO_OUTLINE = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as object;

export const sar = (n: number | null | undefined, digits = 2) =>
  n == null ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const f = StyleSheet.create({
  card: { backgroundColor: R.paper, borderRadius: 4, borderWidth: 1, borderColor: R.gridStrong, padding: 14, gap: 14 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: -2 },
  cardTitle: { fontSize: 11, fontWeight: '900', color: R.ink, letterSpacing: 1.1, textTransform: 'uppercase' },
  row: { flexDirection: 'row', gap: 10 },
  label: { fontSize: 10.5, fontWeight: '800', color: R.faint, letterSpacing: 0.9, textTransform: 'uppercase' },
  box: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: R.gridStrong, borderRadius: 6, paddingHorizontal: 12, minHeight: 48, backgroundColor: R.paper },
  boxFocus: { borderColor: R.xl, borderWidth: 2, paddingHorizontal: 11 },
  boxWarn: { borderColor: R.late, backgroundColor: R.lateSoft },
  input: { flex: 1, minWidth: 0, fontSize: 18, fontWeight: '800', color: R.ink, paddingVertical: 10, ...NO_OUTLINE },
  inputBig: { fontSize: 24 },
  unit: { fontSize: 13, fontWeight: '800', color: R.sub },
  hint: { fontSize: 12, color: R.sub, fontWeight: '600' },
  warn: { fontSize: 12, color: R.late, fontWeight: '700' },
  sugs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sug: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 4, backgroundColor: R.head, borderWidth: 1, borderColor: R.grid, maxWidth: 220 },
  sugText: { fontSize: 12.5, fontWeight: '700', color: R.ink },
  whenRow: { flexDirection: 'row', gap: 8 },
  whenText: { fontSize: 15, fontWeight: '800', color: R.ink },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 4, borderWidth: 1, borderColor: R.grid, backgroundColor: R.head },
  chipOn: { backgroundColor: R.xlSoft, borderColor: R.xl },
  chipText: { fontSize: 12.5, fontWeight: '800', color: R.sub },
  receipt: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: R.gridStrong, borderRadius: 6, padding: 8 },
  receiptImg: { width: 54, height: 54, borderRadius: 4, backgroundColor: R.none },
  receiptTitle: { fontSize: 14, fontWeight: '800', color: R.ink },
  link: { fontSize: 13, fontWeight: '800', color: R.xl },
  addReceipt: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: R.xl, borderRadius: 6, padding: 12, backgroundColor: R.xlSoft },
  addReceiptTitle: { fontSize: 14, fontWeight: '800', color: R.xl },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingTop: 10, backgroundColor: R.paper, borderTopWidth: 1, borderTopColor: R.gridStrong, gap: 6 },
  barNote: { fontSize: 12, color: R.sub, fontWeight: '600', textAlign: 'center' },
  barRow: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 8, paddingVertical: 14 },
  btnMain: { backgroundColor: R.xl },
  btnMainText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  btnGhost: { backgroundColor: R.head, borderWidth: 1, borderColor: R.gridStrong },
  btnGhostText: { color: R.ink, fontSize: 15, fontWeight: '800' },
  sheet: { backgroundColor: R.paper, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 18, gap: 12 },
  sheetTitle: { fontSize: 18, fontWeight: '900', color: R.ink },
  sheetText: { fontSize: 14.5, color: R.sub, lineHeight: 20 },
});
