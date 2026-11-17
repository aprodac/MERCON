/**
 * Entry forms for fuel, costs and maintenance — the operator app's own modern look (the same
 * family as Create trip: white rounded sections with a coloured icon tile, filled inputs, pill
 * chips, bottom-sheet pickers, one coral call to action). The reports keep their paper-and-grid
 * look; entering data should feel like the app, not like a spreadsheet (owner, 17 Nov).
 */
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Image, ActivityIndicator, Modal, Pressable, Platform, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, CalendarDays, Check, ChevronDown, Clock, ImagePlus, X, type LucideIcon } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { DatePickerModal, TimePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import { choosePhoto, type CapturedPhoto } from '@mercon/mobile-shared/lib/camera';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { PickerSheet, tap, type PickerOption } from '../trips/create/components/ui';

export const C = {
  page: '#F4F4F6',
  card: '#FFFFFF',
  ink: '#1F1D1E',
  text: Colors.charcoal,
  sub: Colors.gray500,
  faint: Colors.gray400,
  field: Colors.gray100,
  line: Colors.gray200,
  brand: Colors.primary,
  brandSoft: Colors.primaryLight,
  brandDark: Colors.primaryDark,
  ok: Colors.success,
  okSoft: Colors.successLight,
  warn: Colors.warning,
  warnSoft: Colors.warningLight,
  bad: Colors.danger,
  badSoft: Colors.dangerLight,
};

/** Icon-tile colours (same set as Create trip): each section's colour says what it is about. */
export const TONES = {
  blue: { bg: '#E6F1FB', fg: '#185FA5' },
  green: { bg: '#EAF3DE', fg: '#3B6D11' },
  coral: { bg: '#FAECE7', fg: '#993C1D' },
  violet: { bg: '#EEEDFE', fg: '#534AB7' },
  amber: { bg: '#FAEEDA', fg: '#854F0B' },
  gray: { bg: '#F1EFE8', fg: '#5F5E5A' },
} as const;
export type Tone = keyof typeof TONES;

const MONO = { fontVariant: ['tabular-nums'] as ('tabular-nums')[] };
/** The field shows its own focus ring; the browser's outline (web build) would double it. */
export const NO_OUTLINE = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as object;

export function Section({ icon: Icon, tone, title, right, children }: { icon: LucideIcon; tone: Tone; title: string; right?: React.ReactNode; children: React.ReactNode }) {
  const t = TONES[tone];
  return (
    <View style={f.section}>
      <View style={f.sectionHead}>
        <View style={[f.iconTile, { backgroundColor: t.bg }]}><Icon size={16} color={t.fg} strokeWidth={2.3} /></View>
        <Text style={f.sectionTitle}>{title}</Text>
        {right ? <View style={{ marginLeft: 'auto' }}>{right}</View> : null}
      </View>
      <View style={{ gap: 14 }}>{children}</View>
    </View>
  );
}

export function Row({ children }: { children: React.ReactNode }) {
  return <View style={f.row}>{children}</View>;
}

export function Label({ children, tone }: { children: React.ReactNode; tone?: 'bad' }) {
  return <Text style={[f.label, tone === 'bad' && { color: C.bad }]}>{children}</Text>;
}

export function NumField({ label, value, onChange, unit, prefix, hint, warn, big, placeholder, decimals = true }: {
  label: string; value: string; onChange: (v: string) => void; unit?: string; prefix?: string; hint?: React.ReactNode; warn?: string | null;
  big?: boolean; placeholder?: string; decimals?: boolean;
}) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Label tone={warn ? 'bad' : undefined}>{label}</Label>
      <View style={[f.field, big && f.fieldBig, focus && f.fieldFocus, warn ? f.fieldWarn : null]}>
        {prefix ? <Text style={f.affix}>{prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={(t) => onChange(t.replace(decimals ? /[^0-9.]/g : /[^0-9]/g, '').replace(/(\..*)\./g, '$1'))}
          keyboardType={decimals ? 'decimal-pad' : 'number-pad'}
          placeholder={placeholder ?? '0'}
          placeholderTextColor={C.faint}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          style={[f.input, big && f.inputBig, MONO, NO_OUTLINE]}
          accessibilityLabel={label}
        />
        {unit ? <Text style={f.affix}>{unit}</Text> : null}
      </View>
      {warn ? <Text style={f.warn}>{warn}</Text> : hint ? <Text style={f.hint}>{hint}</Text> : null}
    </View>
  );
}

export function TextField({ label, value, onChange, placeholder, multiline, suggestions }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean; suggestions?: string[];
}) {
  const [focus, setFocus] = useState(false);
  const shown = (suggestions ?? []).filter((s) => s && s !== value).slice(0, 6);
  return (
    <View>
      <Label>{label}</Label>
      <View style={[f.field, focus && f.fieldFocus, multiline && { alignItems: 'flex-start', paddingVertical: 4 }]}>
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={C.faint}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          multiline={multiline}
          style={[f.input, { fontSize: 15, fontWeight: '600' }, multiline && { minHeight: 70, textAlignVertical: 'top' }, NO_OUTLINE]}
          accessibilityLabel={label}
        />
      </View>
      {shown.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[f.pills, { marginTop: 8 }]}>
          {shown.map((s) => <Pill key={s} text={s} on={false} onPress={() => onChange(s)} small />)}
        </ScrollView>
      ) : null}
    </View>
  );
}

export function Pill({ text, on, onPress, icon: Icon, small }: { text: string; on: boolean; onPress: () => void; icon?: LucideIcon; small?: boolean }) {
  return (
    <TouchableOpacity onPress={() => { tap(); onPress(); }} style={[f.pill, small && f.pillSmall, on && f.pillOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      {Icon ? <Icon size={14} color={on ? '#fff' : C.text} strokeWidth={2.3} /> : null}
      <Text style={[f.pillText, small && { fontSize: 12.5 }, on && f.pillTextOn]} numberOfLines={1}>{text}</Text>
    </TouchableOpacity>
  );
}

export function Pills<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; icon?: LucideIcon }[] }) {
  return (
    <View style={[f.pills, { flexWrap: 'wrap' }]}>
      {options.map((o) => <Pill key={o.value} text={o.label} icon={o.icon} on={o.value === value} onPress={() => onChange(o.value)} />)}
    </View>
  );
}

/** A grid of big icon tiles, one picked — for "what kind of cost / job" choices. */
export function TileChoice<T extends string>({ value, onChange, options, columns = 3 }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string; icon: LucideIcon; tone: Tone }[]; columns?: number;
}) {
  return (
    <View style={f.tiles}>
      {options.map((o) => {
        const on = o.value === value;
        const t = TONES[o.tone];
        return (
          <TouchableOpacity key={o.value} onPress={() => { tap(); onChange(o.value); }} style={[f.tile, { width: `${(100 - (columns - 1) * 2.6) / columns}%` }, on && f.tileOn]} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={o.label}>
            <View style={[f.tileIcon, { backgroundColor: on ? C.brand : t.bg }]}><o.icon size={20} color={on ? '#fff' : t.fg} strokeWidth={2.2} /></View>
            <Text style={[f.tileText, on && { color: C.brandDark }]} numberOfLines={2}>{o.label}</Text>
            {on ? <View style={f.tileCheck}><Check size={11} color="#fff" strokeWidth={3} /></View> : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** A tappable field that opens a searchable bottom sheet (with pictures when given). */
export function PickField({ label, value, options, onChange, placeholder, leading, title }: {
  label: string; value: string; options: PickerOption[]; onChange: (v: string) => void; placeholder: string; leading?: React.ReactNode; title?: string;
}) {
  const [open, setOpen] = useState(false);
  const picked = options.find((o) => o.value === value);
  return (
    <View>
      <Label>{label}</Label>
      <TouchableOpacity activeOpacity={0.75} onPress={() => { tap(); setOpen(true); }} style={[f.field, f.pick]} accessibilityRole="button" accessibilityLabel={`${label}: ${picked?.label ?? placeholder}`}>
        {picked ? leading ?? picked.leading : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[f.pickText, !picked && { color: C.faint, fontWeight: '500' }]} numberOfLines={1}>{picked?.label ?? placeholder}</Text>
          {picked?.sub ? <Text style={f.hint} numberOfLines={1}>{picked.sub}</Text> : null}
        </View>
        <ChevronDown size={18} color={C.faint} />
      </TouchableOpacity>
      <PickerSheet visible={open} title={title ?? label} options={options} value={value} onSelect={(v) => { onChange(v); setOpen(false); }} onClose={() => setOpen(false)} />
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

/** Today / Yesterday / pick a day, and the time — in Riyadh time. */
export function WhenField({ value, onChange, label = 'When' }: { value: Date; onChange: (d: Date) => void; label?: string }) {
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const p = riyadhParts(value);
  const today = riyadhParts(new Date());
  const y = riyadhParts(new Date(Date.now() - 86_400_000));
  const isToday = p.y === today.y && p.m === today.m && p.d === today.d;
  const isYesterday = p.y === y.y && p.m === y.m && p.d === y.d;
  const dayText = value.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Riyadh' });
  const setDay = (yy: number, mm: number, dd: number) => onChange(fromRiyadh(yy, mm, dd, p.h, p.min));
  return (
    <View>
      <Label>{label}</Label>
      <View style={f.pills}>
        <Pill text="Today" on={isToday} onPress={() => setDay(today.y, today.m, today.d)} />
        <Pill text="Yesterday" on={isYesterday} onPress={() => setDay(y.y, y.m, y.d)} />
        <Pill text={!isToday && !isYesterday ? dayText : 'Other day'} icon={CalendarDays} on={!isToday && !isYesterday} onPress={() => setDateOpen(true)} />
      </View>
      <TouchableOpacity style={[f.field, f.timeRow]} onPress={() => { tap(); setTimeOpen(true); }} accessibilityRole="button" accessibilityLabel={`Time ${pad(p.h)}:${pad(p.min)}`}>
        <Clock size={17} color={C.sub} />
        <Text style={f.timeDay}>{dayText}</Text>
        <Text style={[f.timeValue, MONO]}>{`${pad(p.h)}:${pad(p.min)}`}</Text>
        <Text style={f.timeEdit}>Change time</Text>
      </TouchableOpacity>
      <DatePickerModal visible={dateOpen} onClose={() => setDateOpen(false)} selectedDate={`${pad(p.d)}/${pad(p.m)}/${p.y}`}
        onSelectDate={(s) => { const [dd, mm, yy] = s.split('/').map(Number); setDay(yy, mm, dd); setDateOpen(false); }} title={label} showPresets />
      <TimePickerModal visible={timeOpen} onClose={() => setTimeOpen(false)} selectedTime={`${pad(p.h)}:${pad(p.min)}`}
        onSelectTime={(t) => { const [hh, mi] = t.split(':').map(Number); onChange(fromRiyadh(p.y, p.m, p.d, hh, mi)); setTimeOpen(false); }} />
    </View>
  );
}

/** Receipt: a photo, or a screenshot of the Petro app transaction. */
export function ReceiptField({ photo, onPick, onClear, uploading, label = 'Receipt' }: {
  photo: CapturedPhoto | null; onPick: (p: CapturedPhoto) => void; onClear: () => void; uploading?: boolean; label?: string;
}) {
  const uri = photo?.uri ? (photo.uri.startsWith('/') && !photo.uri.startsWith('//') ? resolveMediaUrl(photo.uri) : photo.uri) : null;
  const pick = async () => { tap(); const p = await choosePhoto().catch(() => null); if (p) onPick(p); };
  return (
    <View>
      <Label>{label}</Label>
      {uri ? (
        <View style={f.receipt}>
          <Image source={{ uri }} style={f.receiptImg} resizeMode="cover" accessibilityLabel="Receipt" />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={f.receiptTitle}>{uploading ? 'Uploading…' : 'Receipt added'}</Text>
            <TouchableOpacity onPress={pick} accessibilityRole="button"><Text style={f.link}>Change photo</Text></TouchableOpacity>
          </View>
          {uploading ? <ActivityIndicator color={C.brand} /> : (
            <TouchableOpacity onPress={() => { tap(); onClear(); }} hitSlop={10} style={f.receiptX} accessibilityLabel="Remove receipt"><X size={16} color={C.sub} /></TouchableOpacity>
          )}
        </View>
      ) : (
        <TouchableOpacity style={f.addReceipt} onPress={pick} accessibilityRole="button" accessibilityLabel="Add receipt">
          <View style={f.addIcon}><Camera size={20} color={C.brand} /></View>
          <View style={{ flex: 1 }}>
            <Text style={f.addTitle}>Add a photo</Text>
            <Text style={f.hint}>Receipt, or a screenshot of the Petro app</Text>
          </View>
          <ImagePlus size={18} color={C.faint} />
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
    <View style={[f.bar, { paddingBottom: 12 + insets.bottom }]}>
      {note ? <Text style={f.barNote} numberOfLines={2}>{note}</Text> : null}
      <View style={f.row}>
        {secondary && onSecondary ? (
          <TouchableOpacity style={[f.btn, f.btnGhost, (disabled || busy) && { opacity: 0.45 }]} disabled={disabled || busy} onPress={() => { tap(); onSecondary(); }} accessibilityRole="button">
            <Text style={f.btnGhostText}>{secondary}</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={[f.btn, f.btnMain, (disabled || busy) && f.btnOff]} disabled={disabled || busy} onPress={() => { tap(); onPrimary(); }} accessibilityRole="button">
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
      <View style={[f.sheet, { paddingBottom: 16 + insets.bottom }]}>
        <View style={f.grab} />
        <Text style={f.sheetTitle}>{title}</Text>
        <Text style={f.sheetText}>{text}</Text>
        <View style={f.row}>
          <TouchableOpacity style={[f.btn, f.btnGhost]} onPress={() => { tap(); onNo(); }} accessibilityRole="button"><Text style={f.btnGhostText}>{no}</Text></TouchableOpacity>
          <TouchableOpacity style={[f.btn, f.btnMain]} onPress={() => { tap(); onYes(); }} accessibilityRole="button"><Text style={f.btnMainText}>{yes}</Text></TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

export const sar = (n: number | null | undefined, digits = 2) =>
  n == null ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const shadow = { shadowColor: '#1F1D1E', shadowOpacity: 0.05, shadowRadius: 12, shadowOffset: { width: 0, height: 3 }, elevation: 1 };

export const f = StyleSheet.create({
  section: { backgroundColor: C.card, borderRadius: 20, padding: 16, gap: 14, ...shadow },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconTile: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: C.ink },
  row: { flexDirection: 'row', gap: 10 },
  label: { fontSize: 12.5, fontWeight: '600', color: C.sub, marginBottom: 7 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingHorizontal: 14, borderRadius: 14, backgroundColor: C.field, borderWidth: 1.5, borderColor: 'transparent' },
  fieldBig: { minHeight: 62 },
  fieldFocus: { borderColor: C.brand, backgroundColor: '#fff' },
  fieldWarn: { borderColor: C.bad, backgroundColor: C.badSoft },
  input: { flex: 1, minWidth: 0, fontSize: 17, fontWeight: '700', color: C.ink, paddingVertical: 12 },
  inputBig: { fontSize: 26, fontWeight: '800' },
  affix: { fontSize: 14, fontWeight: '700', color: C.sub },
  hint: { fontSize: 12.5, color: C.sub, fontWeight: '500', marginTop: 6 },
  warn: { fontSize: 12.5, color: C.bad, fontWeight: '700', marginTop: 6 },
  pills: { flexDirection: 'row', gap: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 15, paddingVertical: 9, borderRadius: 999, backgroundColor: C.field },
  pillSmall: { paddingHorizontal: 12, paddingVertical: 7 },
  pillOn: { backgroundColor: C.ink },
  pillText: { fontSize: 14, fontWeight: '700', color: C.text },
  pillTextOn: { color: '#fff' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { alignItems: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 6, borderRadius: 16, backgroundColor: C.field, borderWidth: 1.5, borderColor: 'transparent' },
  tileOn: { backgroundColor: C.brandSoft, borderColor: C.brand },
  tileIcon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  tileText: { fontSize: 12.5, fontWeight: '700', color: C.text, textAlign: 'center' },
  tileCheck: { position: 'absolute', top: 8, right: 8, width: 18, height: 18, borderRadius: 9, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  pick: { minHeight: 58, gap: 12 },
  pickText: { fontSize: 16, fontWeight: '700', color: C.ink },
  timeRow: { marginTop: 10, gap: 10 },
  timeDay: { fontSize: 15, fontWeight: '600', color: C.text },
  timeValue: { fontSize: 18, fontWeight: '800', color: C.ink },
  timeEdit: { marginLeft: 'auto', fontSize: 13, fontWeight: '700', color: C.brand },
  receipt: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, backgroundColor: C.field, padding: 10 },
  receiptImg: { width: 56, height: 56, borderRadius: 12, backgroundColor: C.line },
  receiptTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  receiptX: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  link: { fontSize: 13, fontWeight: '700', color: C.brand },
  addReceipt: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#F5B5A8', backgroundColor: '#FFF8F6', padding: 12 },
  addIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: C.brandSoft, alignItems: 'center', justifyContent: 'center' },
  addTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, backgroundColor: 'rgba(255,255,255,0.97)', borderTopLeftRadius: 22, borderTopRightRadius: 22, gap: 8, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, elevation: 8 },
  barNote: { fontSize: 12.5, color: C.sub, fontWeight: '600', textAlign: 'center' },
  btn: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 16, paddingVertical: 16 },
  btnMain: { backgroundColor: C.brand },
  btnOff: { backgroundColor: '#F6B7AC' },
  btnMainText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  btnGhost: { backgroundColor: C.field },
  btnGhostText: { color: C.ink, fontSize: 15, fontWeight: '700' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: 4 },
  sheetTitle: { fontSize: 19, fontWeight: '800', color: C.ink },
  sheetText: { fontSize: 14.5, color: C.sub, lineHeight: 21 },
});
