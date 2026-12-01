/**
 * The questions a catalogue type asks on an order line (Orders → Service catalogue on the web),
 * in New job order's borderless controls: text and numbers as fields (the unit in the caption),
 * yes / no and short dropdowns (≤ 3 choices) as choices, longer dropdowns and dates as picks.
 * A required question carries a • in its caption; one still missing shows red once Confirm was
 * tried. The hint becomes the placeholder — no extra lines of text.
 */
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { CalendarDays, ListChecks } from 'lucide-react-native';
import { DatePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import { PickerSheet, fmtDay } from '../../trips/create/components/ui';
import type { CatalogueField } from '../ordersApi';
import { BAD, Choice, Field, Pick, type Accent } from './orderFormUi';

export type SpecValues = Record<string, string | boolean>;

const empty = (v: string | boolean | undefined) => v === undefined || (typeof v === 'string' && v.trim() === '');

/** The first question still to answer, or a number that isn't one — in the words the card shows. */
export function specProblem(fields: CatalogueField[], values: SpecValues): { text: string; key: string } | null {
  for (const f of fields) {
    const v = values[f.key];
    if (f.required && f.type !== 'yesno' && empty(v)) return { text: `${f.label}?`, key: f.key };
    if (f.type === 'number' && !empty(v) && !Number.isFinite(Number(String(v).replace(/,/g, '')))) return { text: `${f.label}: a number`, key: f.key };
  }
  return null;
}

/** "Weight 1,200 kg · Fragile" — answered questions, for the folded card. */
export function specSummary(fields: CatalogueField[], values: SpecValues): string {
  return fields
    .map((f) => {
      const v = values[f.key];
      if (empty(v) || v === false) return null;
      if (v === true) return f.label;
      return `${f.label} ${f.type === 'date' ? fmtDay(String(v)) : String(v)}${f.unit ? ` ${f.unit}` : ''}`;
    })
    .filter(Boolean)
    .join(' · ');
}

export function SpecFields({ fields, values, onChange, accent, missing }: {
  fields: CatalogueField[];
  values: SpecValues;
  onChange: (key: string, value: string | boolean) => void;
  accent: Accent;
  /** Keys to show as missing (after Confirm was tried). */
  missing: Set<string>;
}) {
  const [sheet, setSheet] = useState<string | null>(null);
  const [dateKey, setDateKey] = useState<string | null>(null);
  const sheetField = fields.find((f) => f.key === sheet);
  const dateField = fields.find((f) => f.key === dateKey);
  const caption = (f: CatalogueField) => `${f.label}${f.type === 'number' && f.unit ? ` (${f.unit})` : ''}${f.required && f.type !== 'yesno' ? ' •' : ''}`;

  // Two short fields side by side; everything else full width.
  const short = (f: CatalogueField) => f.type === 'number' || f.type === 'date';
  const rows: CatalogueField[][] = [];
  for (const f of fields) {
    const last = rows[rows.length - 1];
    if (short(f) && last && last.length === 1 && short(last[0])) last.push(f);
    else rows.push([f]);
  }

  const control = (f: CatalogueField, style?: any) => {
    const v = values[f.key];
    const bad = missing.has(f.key);
    switch (f.type) {
      case 'yesno':
        return (
          <View key={f.key} style={style}>
            <Choice accent={accent} value={v === true ? 'yes' : 'no'} onChange={(x) => onChange(f.key, x === 'yes')}
              options={[{ value: 'no', label: `${f.label}: No` }, { value: 'yes', label: 'Yes' }]} />
          </View>
        );
      case 'select':
        if ((f.options?.length ?? 0) <= 3) {
          const answered = typeof v === 'string' && v !== '';
          return (
            <View key={f.key} style={[{ gap: 5 }, style]}>
              {/* The question's name, coloured like a field's caption: grey → service colour once answered, red when missing. */}
              <Text style={{ fontSize: 11, fontWeight: '700', paddingLeft: 4, color: bad ? BAD.fg : answered ? accent.fg : Colors.gray500 }}>{caption(f)}</Text>
              <Choice accent={accent} error={bad} value={typeof v === 'string' ? v : ''} onChange={(x) => onChange(f.key, x)}
                options={(f.options ?? []).map((o) => ({ value: o, label: o }))} />
            </View>
          );
        }
        return (
          <Pick key={f.key} style={style} accent={accent} icon={ListChecks} caption={caption(f)} error={bad} open={sheet === f.key}
            value={typeof v === 'string' && v ? v : null} placeholder={f.hint || 'Pick'} onPress={() => setSheet(f.key)} />
        );
      case 'date':
        return (
          <Pick key={f.key} style={style} accent={accent} icon={CalendarDays} caption={caption(f)} error={bad} open={dateKey === f.key}
            value={typeof v === 'string' && v ? fmtDay(v) : null} placeholder={f.hint || 'Pick'} onPress={() => setDateKey(f.key)} />
        );
      default:
        return (
          <Field key={f.key} style={style} accent={accent} caption={caption(f)} error={bad}
            value={typeof v === 'string' ? v : ''} onChangeText={(x) => onChange(f.key, x)} placeholder={f.hint || '—'}
            keyboardType={f.type === 'number' ? 'decimal-pad' : undefined} />
        );
    }
  };

  return (
    <View style={{ gap: 8 }}>
      {rows.map((r) => (r.length === 2
        ? <View key={r[0].key} style={{ flexDirection: 'row', gap: 8 }}>{r.map((f) => control(f, { flex: 1, minWidth: 0 }))}</View>
        : control(r[0])))}

      {sheetField ? (
        <PickerSheet visible title={sheetField.label} value={typeof values[sheetField.key] === 'string' ? (values[sheetField.key] as string) : null}
          options={(sheetField.options ?? []).map((o) => ({ value: o, label: o }))}
          onSelect={(x) => { onChange(sheetField.key, x); setSheet(null); }} onClose={() => setSheet(null)} />
      ) : null}
      <DatePickerModal
        visible={!!dateField}
        title={dateField?.label}
        showPresets
        selectedDate={(() => {
          const v = dateField ? values[dateField.key] : undefined;
          const ymd = typeof v === 'string' && v ? v : new Date().toISOString().slice(0, 10);
          const [y, m, d] = ymd.split('-');
          return `${d}/${m}/${y}`;
        })()}
        onSelectDate={(s) => {
          const [dd, mm, yy] = s.split('/');
          if (dateField) onChange(dateField.key, `${yy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`);
          setDateKey(null);
        }}
        onClose={() => setDateKey(null)}
      />
    </View>
  );
}
