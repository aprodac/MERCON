/**
 * Controls of New job order (CreateOrderScreen). No borders: every control shows its state by
 * colour and icon instead of text —
 *   empty    soft grey, grey placeholder, ▾
 *   filled   tinted in the service's colour, bold value, ✓
 *   open     lifted with a soft glow in the service's colour while its sheet or keyboard is up, ▴
 *   missing  soft red with a ! (only once Confirm was tried)
 * Choices (segmented) put the picked one on a white raised pill with a ✓.
 */
import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, type KeyboardTypeOptions } from 'react-native';
import { AlertCircle, Check, ChevronDown, ChevronUp, Lock, Plus, Trash2, type LucideIcon } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { CompanyAvatar, tap } from '../../trips/create/components/ui';
import { SERVICE_LOOK } from '../orderBits';
import type { OrderService } from '../ordersApi';

export interface Accent { bg: string; fg: string }
export const BRAND: Accent = { bg: Colors.primaryLight, fg: Colors.primary };
export const GOOD: Accent = { bg: '#EAF3DE', fg: '#27500A' };
export const WARN: Accent = { bg: '#FAEEDA', fg: '#854F0B' };
export const BAD: Accent = { bg: '#FDECEC', fg: '#B42318' };
export const accentOf = (s: OrderService): Accent => ({ bg: SERVICE_LOOK[s].bg, fg: SERVICE_LOOK[s].fg });

const glow = (c: string) => ({ shadowColor: c, shadowOpacity: 0.28, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 4 });

/* ───────── Progress strip ───────── */

export type StepState = 'done' | 'now' | 'todo';

export function StepStrip({ steps }: { steps: { label: string; state: StepState }[] }) {
  return (
    <View style={x.strip}>
      {steps.map((st, i) => (
        <React.Fragment key={st.label}>
          {i > 0 ? <View style={[x.stripLine, steps[i - 1].state === 'done' && x.stripLineDone]} /> : null}
          <View style={x.stripItem} accessibilityLabel={`${st.label}: ${st.state === 'done' ? 'done' : st.state === 'now' ? 'now' : 'later'}`}>
            <View style={[x.stripDot, st.state === 'done' && x.stripDotDone, st.state === 'now' && x.stripDotNow]}>
              {st.state === 'done' ? <Check size={11} color={Colors.white} strokeWidth={3.2} /> : <Text style={[x.stripNum, st.state === 'now' && { color: Colors.white }]}>{i + 1}</Text>}
            </View>
            <Text style={[x.stripLabel, st.state !== 'todo' && x.stripLabelOn]}>{st.label}</Text>
          </View>
        </React.Fragment>
      ))}
    </View>
  );
}

/* ───────── Pick (opens a sheet) ───────── */

export function Pick({ icon: Icon, caption, value, placeholder, open, error, accent = BRAND, leading, onPress, style }: {
  icon?: LucideIcon;
  caption?: string;
  value?: string | null;
  placeholder: string;
  /** Its sheet is showing. */
  open?: boolean;
  error?: boolean;
  accent?: Accent;
  leading?: React.ReactNode;
  onPress: () => void;
  style?: any;
}) {
  const filled = !!value;
  const tone = error ? BAD : accent;
  const bg = error ? BAD.bg : open ? Colors.white : filled ? accent.bg : Colors.gray100;
  return (
    <Pressable onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityState={{ expanded: !!open }} accessibilityLabel={caption ? `${caption}: ${value || placeholder}` : value || placeholder}
      style={({ pressed }) => [x.ctl, { backgroundColor: bg }, open && glow(accent.fg), pressed && x.pressed, style]}>
      {leading ?? (Icon ? <Icon size={17} color={error ? BAD.fg : filled || open ? tone.fg : Colors.gray400} strokeWidth={2.2} /> : null)}
      <View style={{ flex: 1, minWidth: 0 }}>
        {caption ? <Text style={[x.caption, (filled || open) && { color: tone.fg }, error && { color: BAD.fg }]} numberOfLines={1}>{caption}</Text> : null}
        <Text style={[x.value, !filled && x.placeholder, error && !filled && { color: BAD.fg }]} numberOfLines={1}>{value || placeholder}</Text>
      </View>
      {error ? <AlertCircle size={17} color={BAD.fg} />
        : open ? <ChevronUp size={18} color={accent.fg} />
        : filled ? <View style={[x.tick, { backgroundColor: accent.fg }]}><Check size={11} color={Colors.white} strokeWidth={3.2} /></View>
        : <ChevronDown size={18} color={Colors.gray400} />}
    </Pressable>
  );
}

/* ───────── Field (typed) ───────── */

export function Field({ caption, value, onChangeText, placeholder, keyboardType, prefix, error, accent = BRAND, style }: {
  caption: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  prefix?: string;
  error?: boolean;
  accent?: Accent;
  style?: any;
}) {
  const [focused, setFocused] = useState(false);
  const filled = value.trim() !== '';
  const bg = error && !focused ? BAD.bg : focused ? Colors.white : filled ? accent.bg : Colors.gray100;
  const captionColor = error && !focused ? BAD.fg : focused || filled ? accent.fg : Colors.gray500;
  return (
    <View style={[x.ctl, x.field, { backgroundColor: bg }, focused && glow(accent.fg), style]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[x.caption, { color: captionColor }]} numberOfLines={1}>{caption}</Text>
        <View style={x.inputRow}>
          {prefix ? <Text style={[x.prefix, (focused || filled) && { color: accent.fg }]}>{prefix}</Text> : null}
          <TextInput
            style={x.input}
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder ?? '—'}
            placeholderTextColor={Colors.gray400}
            keyboardType={keyboardType}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            accessibilityLabel={caption}
          />
        </View>
      </View>
      {error && !focused ? <AlertCircle size={16} color={BAD.fg} /> : null}
    </View>
  );
}

/* ───────── Choice (segmented) ───────── */

export function Choice<T extends string>({ options, value, onChange, accent = BRAND, error }: {
  /** `disabled`: shown greyed with a lock, can't be picked (e.g. a catalogue type only partners supply). */
  options: { value: T; label: string; icon?: LucideIcon; disabled?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  accent?: Accent;
  /** Nothing picked yet and an answer is needed (after Confirm was tried). */
  error?: boolean;
}) {
  return (
    <View style={[x.choice, error && { backgroundColor: BAD.bg }]} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        const Icon = on ? Check : o.disabled ? Lock : o.icon;
        return (
          <Pressable key={o.value} disabled={o.disabled} onPress={() => { if (!on) { tap(); onChange(o.value); } }} accessibilityRole="radio" accessibilityState={{ selected: on, disabled: !!o.disabled }}
            style={({ pressed }) => [x.choiceItem, on && x.choiceOn, o.disabled && { opacity: 0.45 }, pressed && !on && x.pressed]}>
            {Icon ? <Icon size={14} color={on ? accent.fg : Colors.gray400} strokeWidth={on ? 3 : 2.2} /> : null}
            <Text style={[x.choiceText, on && { color: accent.fg, fontWeight: '800' }]} numberOfLines={1}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ───────── Customer ───────── */

export function CustomerCard({ name, logo, open, error, onPress }: { name?: string | null; logo?: string | null; open?: boolean; error?: boolean; onPress: () => void }) {
  const filled = !!name;
  return (
    <Pressable onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={filled ? `Customer ${name}, change` : 'Pick the customer'}
      style={({ pressed }) => [x.cust, error && !filled && { backgroundColor: BAD.bg }, open && glow(Colors.primary), pressed && x.pressed]}>
      {filled ? (
        <View>
          <CompanyAvatar name={name!} url={logo} size={44} />
          <View style={x.custTick}><Check size={10} color={Colors.white} strokeWidth={3.4} /></View>
        </View>
      ) : (
        <View style={[x.custIcon, error && { backgroundColor: Colors.white }]}><Plus size={22} color={error ? BAD.fg : Colors.primary} strokeWidth={2.6} /></View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[x.caption, { color: filled ? GOOD.fg : error ? BAD.fg : Colors.gray500 }]}>Customer</Text>
        <Text style={[x.custName, !filled && { color: error ? BAD.fg : Colors.gray400 }]} numberOfLines={1}>{name || 'Pick customer'}</Text>
      </View>
      {open ? <ChevronUp size={20} color={Colors.primary} /> : <ChevronDown size={20} color={Colors.gray400} />}
    </Pressable>
  );
}

/* ───────── Adding services: a three-across grid (big when empty, compact after) ───────── */

export function ServiceAdder({ compact, error, onAdd }: { compact?: boolean; error?: boolean; onAdd: (s: OrderService) => void }) {
  return (
    <View style={x.adder}>
      {(['Transport', 'Equipment', 'Manpower'] as OrderService[]).map((sv) => {
        const L = SERVICE_LOOK[sv];
        return (
          <Pressable key={sv} onPress={() => onAdd(sv)} accessibilityRole="button" accessibilityLabel={`Add ${sv}`}
            style={({ pressed }) => [compact ? x.addSmall : x.addBig, error && !compact && { backgroundColor: BAD.bg }, pressed && x.pressed]}>
            <View style={[compact ? x.addIconSmall : x.addIconBig, { backgroundColor: L.bg }]}>
              <L.Icon size={compact ? 15 : 22} color={L.fg} strokeWidth={2.2} />
              <View style={[x.addPlus, compact && x.addPlusSmall, { backgroundColor: L.fg }]}><Plus size={compact ? 8 : 10} color={Colors.white} strokeWidth={3.6} /></View>
            </View>
            <Text style={[compact ? x.addTextSmall : x.addTextBig, { color: compact ? L.fg : Colors.charcoal }]} numberOfLines={1}>{sv}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ───────── Service card ───────── */

export function ServiceCard({ service, index, problem, open, summary, money, onToggle, onRemove, children }: {
  service: OrderService;
  index: number;
  /** What's still missing (live); null = ready. */
  problem: string | null;
  open: boolean;
  summary: string[];
  money: string | null;
  onToggle: () => void;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  const L = SERVICE_LOOK[service];
  const ready = !problem;
  return (
    <View style={[x.card, open && x.cardOpen]}>
      <View style={[x.cardHeadRow, open && { backgroundColor: L.bg }]}>
      <Pressable onPress={() => { tap(); onToggle(); }} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${service} ${index}, ${ready ? 'ready' : problem}`}
        style={({ pressed }) => [x.cardHead, pressed && { opacity: 0.85 }]}>
        <View style={[x.cardIcon, { backgroundColor: open ? Colors.white : L.bg }]}>
          <L.Icon size={18} color={L.fg} strokeWidth={2.2} />
          <View style={[x.cardBadge, { backgroundColor: ready ? GOOD.fg : WARN.fg }]}>
            {ready ? <Check size={9} color={Colors.white} strokeWidth={3.6} /> : <Text style={x.cardBadgeText}>!</Text>}
          </View>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[x.cardTitle, open && { color: L.fg }]} numberOfLines={1}>{service} <Text style={x.cardNo}>{index}</Text></Text>
          {open || !ready
            ? <Text style={[x.cardState, { color: ready ? GOOD.fg : WARN.fg }]} numberOfLines={1}>{ready ? 'Ready' : problem}</Text>
            : <Text style={x.cardSum} numberOfLines={1}>{summary[0]}</Text>}
        </View>
        {money ? <Text style={[x.cardMoney, open && { color: L.fg }]}>{money}</Text> : null}
        {!open ? <ChevronDown size={18} color={Colors.gray400} /> : null}
      </Pressable>
      {open ? (
        <Pressable onPress={onRemove} hitSlop={10} style={({ pressed }) => [x.trash, pressed && x.pressed]} accessibilityRole="button" accessibilityLabel={`Remove ${service} ${index}`}>
          <Trash2 size={16} color={L.fg} />
        </Pressable>
      ) : null}
      </View>
      {open ? <View style={x.cardBody}>{children}</View> : summary[1] ? <Text style={x.cardSum2} numberOfLines={1}>{summary[1]}</Text> : null}
    </View>
  );
}

/** A thin warning line ("in the past"). */
export function Note({ text, tone = 'warn' }: { text: string; tone?: 'warn' | 'bad' }) {
  const c = tone === 'bad' ? BAD.fg : WARN.fg;
  return (
    <View style={x.note}>
      <AlertCircle size={13} color={c} />
      <Text style={[x.noteText, { color: c }]}>{text}</Text>
    </View>
  );
}

export const x = StyleSheet.create({
  pressed: { opacity: 0.75, transform: [{ scale: 0.985 }] },

  strip: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  stripItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stripLine: { flex: 1, height: 2, borderRadius: 1, backgroundColor: Colors.gray200, marginHorizontal: 8 },
  stripLineDone: { backgroundColor: '#3B6D11' },
  stripDot: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gray200 },
  stripDotDone: { backgroundColor: '#3B6D11' },
  stripDotNow: { backgroundColor: Colors.primary },
  stripNum: { fontSize: 11, fontWeight: '800', color: Colors.gray500 },
  stripLabel: { fontSize: 12.5, fontWeight: '600', color: Colors.gray400 },
  stripLabelOn: { color: Colors.charcoal, fontWeight: '700' },

  ctl: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 },
  caption: { fontSize: 11, fontWeight: '700', color: Colors.gray500, letterSpacing: 0.2 },
  value: { fontSize: 15, fontWeight: '700', color: Colors.charcoal, marginTop: 1 },
  placeholder: { color: Colors.gray400, fontWeight: '500' },
  tick: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  field: { paddingVertical: 7 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  prefix: { fontSize: 13, fontWeight: '700', color: Colors.gray400 },
  // No focus outline on web: the lifted white box with the glow is the cue.
  input: { flex: 1, fontSize: 15, fontWeight: '700', color: Colors.charcoal, paddingVertical: 2, minWidth: 0, ...({ outlineStyle: 'none' } as object) },

  choice: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 14, backgroundColor: Colors.gray100 },
  choiceItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 10, borderRadius: 11 },
  choiceOn: { backgroundColor: Colors.white, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  choiceText: { fontSize: 13, fontWeight: '600', color: Colors.gray500 },

  cust: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: Colors.white },
  custIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  custTick: { position: 'absolute', right: -2, bottom: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: '#3B6D11', alignItems: 'center', justifyContent: 'center' },
  custName: { fontSize: 17, fontWeight: '800', color: Colors.charcoal, marginTop: 1 },

  adder: { flexDirection: 'row', gap: 10 },
  addBig: { flex: 1, alignItems: 'center', gap: 10, paddingVertical: 18, borderRadius: 18, backgroundColor: Colors.white },
  addSmall: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 46, borderRadius: 14, backgroundColor: Colors.white },
  addIconBig: { width: 50, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  addIconSmall: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  addPlus: { position: 'absolute', right: -4, bottom: -4, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  addPlusSmall: { right: -3, bottom: -3, width: 13, height: 13, borderRadius: 7 },
  addTextBig: { fontSize: 13.5, fontWeight: '800' },
  addTextSmall: { fontSize: 13, fontWeight: '800', flexShrink: 1 },

  card: { backgroundColor: Colors.white, borderRadius: 18, overflow: 'hidden' },
  cardOpen: { shadowColor: '#1F1D1E', shadowOpacity: 0.08, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  cardHeadRow: { flexDirection: 'row', alignItems: 'center', paddingRight: 14 },
  cardHead: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, paddingRight: 10 },
  cardIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  cardBadge: { position: 'absolute', right: -3, top: -3, width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  cardBadgeText: { color: Colors.white, fontSize: 10, fontWeight: '900', marginTop: -1 },
  cardTitle: { fontSize: 15.5, fontWeight: '800', color: Colors.charcoal },
  cardNo: { fontSize: 13, fontWeight: '800', color: Colors.gray400 },
  cardState: { fontSize: 12.5, fontWeight: '700', marginTop: 2 },
  cardSum: { fontSize: 13, fontWeight: '600', color: Colors.charcoal, marginTop: 2 },
  cardSum2: { fontSize: 12.5, color: Colors.gray500, paddingLeft: 66, paddingRight: 14, marginTop: -8, paddingBottom: 14 },
  cardMoney: { fontSize: 14, fontWeight: '800', color: Colors.charcoal, fontVariant: ['tabular-nums'] },
  trash: { width: 32, height: 32, borderRadius: 10, backgroundColor: Colors.white, alignItems: 'center', justifyContent: 'center' },
  cardBody: { padding: 14, gap: 10 },

  note: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  noteText: { fontSize: 12.5, fontWeight: '600', flexShrink: 1 },
});
