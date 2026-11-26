/**
 * What fills one of their columns. A bottom sheet headed by their column (letter, heading and
 * the sample value in their file), then:
 *   Best match — the server's suggestion for that heading, and fields whose words match it
 *   Other choices — leave empty, keep their formula, the same text on every row
 *   Every field by group, each with an example of what lands in the cell, "Also in D" when
 *   another column already uses it, and a red "Not for the customer" on driver pay / margin.
 * Search knows the other words people use ("waybill", "plate no", "consignee").
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, ScrollView, TouchableOpacity, Modal, Pressable, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ban, Check, FunctionSquare, Search, Sparkles, Type, X, type LucideIcon } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import type { ReportSource, TemplateLayout } from '@mercon/shared-types';
import { tap } from '../../trips/create/components/ui';
import { FIELDS, colLetter, type ColumnSource, type FieldInfo } from './fieldCatalog';

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').split(' ').filter((w) => w.length > 1);

/** Fields whose label or search words share a word with their heading, best first. */
function guess(src: ReportSource, heading: string): FieldInfo[] {
  const h = new Set(words(heading));
  if (!h.size) return [];
  return FIELDS[src]
    .map((f) => ({ f, n: words(`${f.label} ${f.words}`).filter((w) => h.has(w)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .map((x) => x.f);
}

export function FieldPicker({ visible, source, column, sample, value, suggested, layout, onPick, onClose }: {
  visible: boolean;
  source: ReportSource;
  column: { colIndex: number; headerText: string } | null;
  sample?: string;
  value: ColumnSource | null;
  /** The first guess for this column after a fresh upload (their heading, or their formula). */
  suggested?: ColumnSource | null;
  layout: TemplateLayout;
  onPick: (s: ColumnSource) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [text, setText] = useState<string | null>(null);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setQ(''); setText(value?.kind === 'const' ? value.value : null); }
  }

  /** Where else each field is used. */
  const usedIn = useMemo(() => {
    const m = new Map<string, string[]>();
    layout.columns.forEach((c) => {
      if (c.source.kind !== 'field' || c.colIndex === column?.colIndex) return;
      m.set(c.source.key, [...(m.get(c.source.key) ?? []), colLetter(c.colIndex)]);
    });
    return m;
  }, [layout, column]);

  const best = useMemo(() => {
    if (!column) return [];
    const list: FieldInfo[] = [];
    const s = suggested?.kind === 'field' ? FIELDS[source].find((f) => f.key === suggested.key) : undefined;
    if (s) list.push(s);
    guess(source, column.headerText).forEach((f) => { if (!list.includes(f)) list.push(f); });
    return list.slice(0, 3);
  }, [column, suggested, source]);

  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => FIELDS[source].filter((f) => !needle || `${f.label} ${f.words} ${f.group}`.toLowerCase().includes(needle)), [source, needle]);
  const groups = useMemo(() => {
    const m = new Map<string, FieldInfo[]>();
    shown.forEach((f) => m.set(f.group, [...(m.get(f.group) ?? []), f]));
    return [...m.entries()];
  }, [shown]);

  const isOn = (s: ColumnSource) => !!value && value.kind === s.kind && (s.kind !== 'field' || (value.kind === 'field' && value.key === s.key));
  const choose = (s: ColumnSource) => { tap(); onPick(s); onClose(); };

  const fieldRow = (f: FieldInfo, why?: string) => {
    const on = isOn({ kind: 'field', key: f.key as any });
    const also = usedIn.get(f.key);
    return (
      <TouchableOpacity key={`${why ?? ''}${f.key}`} style={[s.opt, on && s.optOn]} activeOpacity={0.7} onPress={() => choose({ kind: 'field', key: f.key as any })} accessibilityRole="button" accessibilityState={{ selected: on }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.optLabel, on && { color: Colors.primaryDark }]} numberOfLines={1}>{f.label}</Text>
          <Text style={s.optSub} numberOfLines={1}>{why ? `${why} · ` : ''}{f.example ? `e.g. ${f.example}` : ''}</Text>
        </View>
        {f.internal ? <Badge text="Not for the customer" tone="bad" /> : null}
        {also ? <Badge text={`Already in ${also.join(', ')}`} tone="warn" /> : null}
        {on ? <Check size={17} color={Colors.primary} strokeWidth={2.6} /> : null}
      </TouchableOpacity>
    );
  };

  const special = (icon: LucideIcon, label: string, sub: string, src: ColumnSource, onPress?: () => void) => {
    const on = isOn(src);
    const Icon = icon;
    return (
      <TouchableOpacity key={src.kind} style={[s.opt, on && s.optOn]} activeOpacity={0.7} onPress={onPress ?? (() => choose(src))} accessibilityRole="button" accessibilityState={{ selected: on }}>
        <View style={s.specialIcon}><Icon size={15} color={Colors.gray600} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.optLabel, on && { color: Colors.primaryDark }]}>{label}</Text>
          <Text style={s.optSub} numberOfLines={2}>{sub}</Text>
        </View>
        {on ? <Check size={17} color={Colors.primary} strokeWidth={2.6} /> : null}
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[s.sheet, { paddingBottom: insets.bottom + 10 }]}>
          <View style={s.grab} />
          {column ? (
            <View style={s.head}>
              <View style={s.letter}><Text style={s.letterText}>{colLetter(column.colIndex)}</Text></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.title} numberOfLines={1}>{column.headerText || 'No heading'}</Text>
                <Text style={s.sub} numberOfLines={1}>{sample ? `In their file: ${sample}` : 'Their column — what should fill it?'}</Text>
              </View>
              <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close"><X size={20} color={Colors.gray500} /></TouchableOpacity>
            </View>
          ) : null}
          <View style={s.search}>
            <Search size={16} color={Colors.gray500} />
            <TextInput style={s.searchInput} value={q} onChangeText={setQ} placeholder="Search — e.g. plate, waybill, amount" placeholderTextColor={Colors.gray400} autoCorrect={false} />
            {q ? <TouchableOpacity onPress={() => setQ('')} hitSlop={8}><X size={15} color={Colors.gray500} /></TouchableOpacity> : null}
          </View>

          <ScrollView style={{ maxHeight: 470 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {!needle && (best.length || suggested?.kind === 'formula') ? (
              <>
                <View style={s.groupRow}><Sparkles size={13} color="#3B6D11" /><Text style={[s.group, { color: '#3B6D11' }]}>Best match for “{column?.headerText}”</Text></View>
                {suggested?.kind === 'formula' ? special(FunctionSquare, 'Keep their formula', 'Their file works this column out with a formula — it keeps working on every row', { kind: 'formula' }) : null}
                {best.map((f, i) => fieldRow(f, i === 0 && suggested?.kind === 'field' && f.key === suggested.key ? 'Matched by their heading' : 'Similar words'))}
              </>
            ) : null}

            {!needle ? (
              <>
                <Text style={s.group}>Other choices</Text>
                {special(Ban, 'Leave empty', 'Nothing is written in this column', { kind: 'blank' })}
                {suggested?.kind === 'formula' ? null : special(FunctionSquare, 'Keep their formula', 'Their own Excel formula stays, moved to each row (e.g. VAT = amount × 15%)', { kind: 'formula' })}
                {special(Type, 'Same text on every row', text != null ? 'Type it below' : 'e.g. “Riyadh branch” or “SAR”', { kind: 'const', value: text ?? '' }, () => { tap(); setText(text ?? ''); })}
                {text != null ? (
                  <View style={s.constRow}>
                    <TextInput style={s.constInput} value={text} onChangeText={setText} placeholder="Text for every row" placeholderTextColor={Colors.gray400} autoFocus />
                    <TouchableOpacity style={[s.constBtn, !text.trim() && { opacity: 0.4 }]} disabled={!text.trim()} onPress={() => choose({ kind: 'const', value: text.trim() })}>
                      <Text style={s.constBtnText}>Use</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </>
            ) : null}

            {groups.map(([g, list]) => (
              <View key={g}>
                <Text style={[s.group, g.startsWith('Ours') && { color: Colors.danger }]}>{g}</Text>
                {list.map((f) => fieldRow(f))}
              </View>
            ))}
            {needle && !shown.length ? <Text style={s.none}>Nothing called “{q.trim()}”. Try another word, or leave the column empty.</Text> : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Badge({ text, tone }: { text: string; tone: 'warn' | 'bad' }) {
  return (
    <View style={[s.badge, tone === 'bad' ? { backgroundColor: '#FCEBEB' } : { backgroundColor: '#FAEEDA' }]}>
      <Text style={[s.badgeText, { color: tone === 'bad' ? '#A32D2D' : '#854F0B' }]} numberOfLines={1}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(20,20,20,0.35)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  grab: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#DCDCE0' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  letter: { width: 34, height: 34, borderRadius: 10, backgroundColor: Colors.charcoal, alignItems: 'center', justifyContent: 'center' },
  letterText: { fontSize: 14, fontWeight: '800', color: '#fff' },
  title: { fontSize: 17, fontWeight: '800', color: Colors.charcoal },
  sub: { fontSize: 12.5, color: Colors.gray500, marginTop: 1 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, borderRadius: 12, backgroundColor: Colors.gray100, paddingHorizontal: 12 },
  searchInput: { flex: 1, fontSize: 14.5, color: Colors.charcoal },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  group: { fontSize: 11.5, fontWeight: '800', color: Colors.gray500, textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 10, marginBottom: 4 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 12 },
  optOn: { backgroundColor: Colors.primaryLight },
  optLabel: { fontSize: 15, fontWeight: '700', color: Colors.charcoal },
  optSub: { fontSize: 12, color: Colors.gray500, marginTop: 1 },
  specialIcon: { width: 30, height: 30, borderRadius: 9, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  badge: { borderRadius: 999, paddingHorizontal: 7, paddingVertical: 3, maxWidth: 130 },
  badgeText: { fontSize: 10.5, fontWeight: '800' },
  constRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 10, paddingBottom: 6 },
  constInput: { flex: 1, height: 42, borderRadius: 10, borderWidth: 1, borderColor: Colors.primary, paddingHorizontal: 10, fontSize: 14.5, color: Colors.charcoal },
  constBtn: { height: 42, paddingHorizontal: 16, borderRadius: 10, backgroundColor: Colors.charcoal, alignItems: 'center', justifyContent: 'center' },
  constBtnText: { fontSize: 14, fontWeight: '800', color: '#fff' },
  none: { fontSize: 13.5, color: Colors.gray500, paddingVertical: 18, textAlign: 'center' },
});
