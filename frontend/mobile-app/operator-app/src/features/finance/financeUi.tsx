/**
 * Pieces shared by the expense and invoice screens, in the look of Costs / Create trip: the dark
 * summary card, status tags, category icons, a floating "+" button, a date-only field, a
 * detail row and an action sheet. Colours and form fields come from ../costs/formUi.
 */
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, Pressable, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Banknote, Building2, CalendarDays, ChevronDown, CircleDot, Fuel, Home, Landmark, MoreHorizontal, Package, ParkingSquare, Plus, ShieldCheck,
  Users, Wrench, Zap, type LucideIcon,
} from 'lucide-react-native';
import { DatePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import { tap } from '../trips/create/components/ui';
import { C, Label, TONES, f, type Tone } from '../costs/formUi';

export const MONO = { fontVariant: ['tabular-nums'] as ('tabular-nums')[] };
export const shadow = { shadowColor: '#1F1D1E', shadowOpacity: 0.05, shadowRadius: 12, shadowOffset: { width: 0, height: 3 }, elevation: 1 };

/** "SAR 1,250" — whole riyals for totals, two decimals when asked. */
export const money = (v: number | null | undefined, cur = 'SAR', digits = 0) =>
  `${cur} ${(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

/* ───────── Expense categories ───────── */

export interface CategoryMeta { icon: LucideIcon; tone: Tone; short: string }
const CATEGORY: Record<string, CategoryMeta> = {
  Salary: { icon: Users, tone: 'violet', short: 'Salary' },
  'Salary Advance': { icon: Users, tone: 'violet', short: 'Advance' },
  Fuel: { icon: Fuel, tone: 'green', short: 'Fuel' },
  'Toll & Parking': { icon: ParkingSquare, tone: 'blue', short: 'Tolls' },
  Rent: { icon: Home, tone: 'amber', short: 'Rent' },
  Utilities: { icon: Zap, tone: 'amber', short: 'Utilities' },
  'Office Supplies': { icon: Package, tone: 'gray', short: 'Office' },
  Insurance: { icon: ShieldCheck, tone: 'green', short: 'Insurance' },
  'Vehicle Maintenance': { icon: Wrench, tone: 'coral', short: 'Maintenance' },
  Tyres: { icon: CircleDot, tone: 'gray', short: 'Tyres' },
  'Government Fees': { icon: Landmark, tone: 'violet', short: 'Gov. fees' },
};
export const categoryMeta = (c: string): CategoryMeta => CATEGORY[c] ?? { icon: MoreHorizontal, tone: 'amber', short: c };

export const PAYMENT_METHOD_ICON: Record<string, LucideIcon> = { Cash: Banknote, 'Bank Transfer': Building2, Cheque: Landmark, Card: Banknote };

/* ───────── Status tags ───────── */

type TagTone = 'good' | 'warn' | 'bad' | 'muted' | 'info';
const TAG: Record<TagTone, { bg: string; fg: string }> = {
  good: { bg: '#EAF3DE', fg: '#27500A' },
  warn: { bg: '#FAEEDA', fg: '#854F0B' },
  bad: { bg: '#FCEBEB', fg: '#A32D2D' },
  muted: { bg: '#F1EFE8', fg: '#5F5E5A' },
  info: { bg: '#E6F1FB', fg: '#185FA5' },
};

export function Tag({ text, tone }: { text: string; tone: TagTone }) {
  const t = TAG[tone];
  return (
    <View style={[u.tag, { backgroundColor: t.bg }]}>
      <View style={[u.tagDot, { backgroundColor: t.fg }]} />
      <Text style={[u.tagText, { color: t.fg }]} numberOfLines={1}>{text}</Text>
    </View>
  );
}

export function invoiceTag(status: string, overdue: boolean): { text: string; tone: TagTone } {
  if (overdue) return { text: 'Overdue', tone: 'bad' };
  switch (status) {
    case 'Draft': return { text: 'Draft', tone: 'muted' };
    case 'Issued': return { text: 'Unpaid', tone: 'warn' };
    case 'PartiallyPaid': return { text: 'Part paid', tone: 'info' };
    case 'Paid': return { text: 'Paid', tone: 'good' };
    case 'Void': return { text: 'Void', tone: 'muted' };
    default: return { text: status, tone: 'muted' };
  }
}

/* ───────── Layout bits ───────── */

/** The dark summary card at the top of a list page. */
export function Hero({ children }: { children: React.ReactNode }) {
  return <View style={u.hero}>{children}</View>;
}

/** Segmented control on the dark card (periods, views). */
export function HeroSegments<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <View style={u.segs}>
      {options.map(([k, l]) => (
        <TouchableOpacity key={k} onPress={() => { tap(); onChange(k); }} style={[u.seg, value === k && u.segOn]} accessibilityRole="button" accessibilityState={{ selected: value === k }}>
          <Text style={[u.segText, value === k && u.segTextOn]} numberOfLines={1}>{l}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

/** A figure on the dark card: small label over a number. */
export function HeroStat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'warn' | 'bad' }) {
  const color = tone === 'good' ? '#A7D98B' : tone === 'warn' ? '#F5C57A' : tone === 'bad' ? '#F4A3A3' : '#fff';
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={u.heroStatLabel} numberOfLines={1}>{label}</Text>
      <Text style={[u.heroStatValue, MONO, { color }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

/** Light segmented control on the grey page (Paid / Pending, VAT rate). */
export function Segments<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; icon?: LucideIcon }[] }) {
  return (
    <View style={u.lsegs}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <TouchableOpacity key={o.value} onPress={() => { tap(); onChange(o.value); }} style={[u.lseg, on && u.lsegOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
            {o.icon ? <o.icon size={15} color={on ? C.brand : C.sub} strokeWidth={2.3} /> : null}
            <Text style={[u.lsegText, on && { color: C.ink }]} numberOfLines={1}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** Round coral "+" in the bottom-right corner, above the bottom nav. */
export function Fab({ label, onPress }: { label: string; onPress: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <TouchableOpacity style={[u.fab, { bottom: 96 + insets.bottom }]} onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={label}>
      <Plus size={20} color="#fff" strokeWidth={2.6} />
      <Text style={u.fabText}>{label}</Text>
    </TouchableOpacity>
  );
}

/** A white rounded card. */
export function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[u.card, style]}>{children}</View>;
}

/** Label on the left, value on the right — the detail screens' rows. */
export function InfoRow({ label, value, strong, last, onPress }: { label: string; value: React.ReactNode; strong?: boolean; last?: boolean; onPress?: () => void }) {
  const body = (
    <View style={[u.info, !last && u.infoLine]}>
      <Text style={u.infoLabel}>{label}</Text>
      {typeof value === 'string' ? <Text style={[u.infoValue, strong && { fontWeight: '800', fontSize: 15.5 }, onPress && { color: C.brand }]} numberOfLines={2}>{value}</Text> : value}
    </View>
  );
  return onPress ? <TouchableOpacity onPress={() => { tap(); onPress(); }} accessibilityRole="button">{body}</TouchableOpacity> : body;
}

/** A small section title over a card. */
export function Heading({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <View style={u.heading}>
      <Text style={u.headingText}>{title}</Text>
      {right}
    </View>
  );
}

/** Square icon tile in a category tone. */
export function IconTile({ icon: Icon, tone, size = 40 }: { icon: LucideIcon; tone: Tone; size?: number }) {
  const t = TONES[tone];
  return <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}><Icon size={size * 0.46} color={t.fg} strokeWidth={2.2} /></View>;
}

/* ───────── Dates ───────── */

const pad = (x: number) => String(x).padStart(2, '0');
/** Today as YYYY-MM-DD in Riyadh. */
export const todayYmd = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
export const addDaysYmd = (ymd: string, days: number) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
export const ymdText = (ymd: string | null | undefined, withYear = true) =>
  ymd ? new Date(`${ymd.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' }) : '—';
/** An instant as its Riyadh calendar day. */
export const riyadhYmd = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date(iso));

/** A day-only field (invoice date, due date, bill date). Value is YYYY-MM-DD; '' = none. */
export function DateField({ label, value, onChange, placeholder = 'Pick a day', hint, clearable }: {
  label: string; value: string; onChange: (ymd: string) => void; placeholder?: string; hint?: string | null; clearable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [y, m, d] = value ? value.split('-') : ['', '', ''];
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Label>{label}</Label>
      <TouchableOpacity activeOpacity={0.75} onPress={() => { tap(); setOpen(true); }} style={[f.field, f.pick]} accessibilityRole="button" accessibilityLabel={`${label}: ${value ? ymdText(value) : placeholder}`}>
        <CalendarDays size={17} color={C.sub} />
        <Text style={[f.pickText, { flex: 1 }, !value && { color: C.faint, fontWeight: '500' }]} numberOfLines={1}>{value ? ymdText(value, value.slice(0, 4) !== todayYmd().slice(0, 4)) : placeholder}</Text>
        {clearable && value ? (
          <TouchableOpacity hitSlop={10} onPress={() => { tap(); onChange(''); }} accessibilityLabel={`Clear ${label}`}><Text style={f.link}>Clear</Text></TouchableOpacity>
        ) : <ChevronDown size={16} color={C.faint} />}
      </TouchableOpacity>
      {hint ? <Text style={f.hint}>{hint}</Text> : null}
      <DatePickerModal
        visible={open}
        onClose={() => setOpen(false)}
        selectedDate={value ? `${d}/${m}/${y}` : (() => { const t = todayYmd().split('-'); return `${t[2]}/${t[1]}/${t[0]}`; })()}
        onSelectDate={(s) => { const [dd, mm, yy] = s.split('/').map(Number); onChange(`${yy}-${pad(mm)}-${pad(dd)}`); setOpen(false); }}
        title={label}
        showPresets
      />
    </View>
  );
}

/* ───────── Action sheet ───────── */

export interface SheetAction { icon: LucideIcon; label: string; sub?: string; tone?: Tone | 'bad'; onPress: () => void }

/** A bottom sheet of actions ("More" on a detail screen). */
export function ActionSheet({ visible, title, actions, onClose }: { visible: boolean; title: string; actions: SheetAction[]; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(20,20,20,0.35)' }} onPress={onClose} />
      <View style={[f.sheet, { paddingBottom: 16 + insets.bottom }]}>
        <View style={f.grab} />
        <Text style={f.sheetTitle}>{title}</Text>
        {actions.map((a) => {
          const bad = a.tone === 'bad';
          const t = bad ? { bg: '#FCEBEB', fg: '#A32D2D' } : TONES[(a.tone as Tone) ?? 'gray'];
          return (
            <TouchableOpacity key={a.label} style={u.sheetRow} onPress={() => { tap(); onClose(); a.onPress(); }} accessibilityRole="button">
              <View style={[u.sheetIcon, { backgroundColor: t.bg }]}><a.icon size={18} color={t.fg} strokeWidth={2.2} /></View>
              <View style={{ flex: 1 }}>
                <Text style={[u.sheetLabel, bad && { color: '#A32D2D' }]}>{a.label}</Text>
                {a.sub ? <Text style={f.hint}>{a.sub}</Text> : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </Modal>
  );
}

/** Full-width coral (or ghost) button used on detail screens. */
/** `color` overrides the main button's fill (e.g. violet for partner actions). */
export function BigButton({ label, onPress, icon: Icon, ghost, busy, disabled, color }: { label: string; onPress: () => void; icon?: LucideIcon; ghost?: boolean; busy?: boolean; disabled?: boolean; color?: string }) {
  return (
    <TouchableOpacity
      style={[f.btn, ghost ? f.btnGhost : f.btnMain, !ghost && color ? { backgroundColor: color } : null, { flex: 1, flexDirection: 'row', gap: 8 }, (disabled || busy) && (ghost ? { opacity: 0.45 } : f.btnOff)]}
      disabled={disabled || busy}
      onPress={() => { tap(); onPress(); }}
      accessibilityRole="button"
    >
      {busy ? <ActivityIndicator color={ghost ? C.brand : '#fff'} /> : (
        <>
          {Icon ? <Icon size={17} color={ghost ? C.ink : '#fff'} strokeWidth={2.4} /> : null}
          <Text style={ghost ? f.btnGhostText : f.btnMainText}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export const u = StyleSheet.create({
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' },
  tagDot: { width: 6, height: 6, borderRadius: 3 },
  tagText: { fontSize: 11.5, fontWeight: '800' },

  hero: { backgroundColor: C.ink, borderRadius: 24, padding: 18, gap: 8 },
  heroLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 13, fontWeight: '600' },
  heroAmount: { color: '#fff', fontSize: 32, fontWeight: '800', letterSpacing: -0.5 },
  heroFoot: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '600' },
  heroStats: { flexDirection: 'row', gap: 12, marginTop: 4, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)' },
  heroStatLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11.5, fontWeight: '700' },
  heroStatValue: { fontSize: 15.5, fontWeight: '800', marginTop: 2 },
  segs: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, padding: 3, marginBottom: 6 },
  seg: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 9 },
  segOn: { backgroundColor: '#fff' },
  segText: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, fontWeight: '700' },
  segTextOn: { color: C.ink },
  stack: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2, marginTop: 6 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '600' },

  lsegs: { flexDirection: 'row', backgroundColor: C.field, borderRadius: 12, padding: 3 },
  lseg: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingVertical: 9, borderRadius: 9 },
  lsegOn: { backgroundColor: '#fff', ...shadow, elevation: 2 },
  lsegText: { fontSize: 13.5, fontWeight: '700', color: C.sub },

  fab: { position: 'absolute', right: 16, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.brand, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 13, shadowColor: C.brand, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  fabText: { color: '#fff', fontSize: 15, fontWeight: '800' },

  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, ...shadow },
  info: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 11 },
  infoLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  infoLabel: { fontSize: 13.5, color: C.sub, fontWeight: '600' },
  infoValue: { fontSize: 14.5, color: C.ink, fontWeight: '700', textAlign: 'right', flexShrink: 1 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, marginBottom: -4 },
  headingText: { fontSize: 13, fontWeight: '800', color: C.sub, textTransform: 'uppercase', letterSpacing: 0.4 },

  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  sheetIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  sheetLabel: { fontSize: 15.5, fontWeight: '700', color: C.ink },

  empty: { alignItems: 'center', backgroundColor: '#fff', borderRadius: 20, padding: 24, gap: 8, ...shadow },
  emptyIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: C.brandSoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: C.ink },
  emptyText: { fontSize: 13.5, color: C.sub, textAlign: 'center' },
  emptyBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.brand, borderRadius: 14, paddingHorizontal: 18, paddingVertical: 11, marginTop: 6 },
  emptyBtnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  cue: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.warnSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  cueText: { flex: 1, fontSize: 13, fontWeight: '700', color: C.warn },
});
