/**
 * "Columns" for the Mercon sheet (owner, 20 Nov: "make sure we can choose the columns we need").
 * A field that says what is in ("9 of 18 · Trip no., Date, Driver…"), opening a checklist with
 * quick sets. The choice is kept on the phone (useSheetColumns), so the next daily sheet comes
 * out the same way, from here and from the Reports hub's quick button.
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Check, ChevronDown, Columns3 } from 'lucide-react-native';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { tap } from '../trips/create/components/ui';
import { C, Label, f } from '../costs/formUi';
import { sheetFields, useSheetColumns, type SheetKind } from './tripSheets';

/** A short everyday set: who, what, where, how much. */
const BASIC: Record<SheetKind, string[]> = {
  trips: ['serial', 'ref_id', 'date', 'driver_name', 'vehicle_plate', 'customer_name', 'origin', 'destination', 'total_amount'],
  statement: ['serial', 'date', 'doc_type', 'doc_no', 'debit', 'credit', 'balance'],
};

export function ColumnsField({ kind }: { kind: SheetKind }) {
  const fields = sheetFields(kind);
  const { columns, setColumns } = useSheetColumns(kind);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const on = columns ?? fields.map((x) => x.key);
  const names = fields.filter((x) => on.includes(x.key)).map((x) => x.label);

  const show = () => { tap(); setDraft(new Set(on)); setOpen(true); };
  const toggle = (k: string) => { tap(); setDraft((d) => { const n = new Set(d); if (n.has(k)) n.delete(k); else n.add(k); return n; }); };
  const save = () => {
    tap();
    const picked = fields.map((x) => x.key).filter((k) => draft.has(k));
    setColumns(picked.length === fields.length ? null : picked);
    setOpen(false);
  };
  const preset = (keys: string[]) => { tap(); setDraft(new Set(keys)); };

  return (
    <View>
      <Label>Columns</Label>
      <TouchableOpacity activeOpacity={0.75} onPress={show} style={[f.field, f.pick]} accessibilityRole="button" accessibilityLabel={`Columns: ${on.length} of ${fields.length}`}>
        <Columns3 size={17} color={C.sub} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={f.pickText} numberOfLines={1}>{columns ? `${on.length} of ${fields.length} columns` : `All ${fields.length} columns`}</Text>
          <Text style={f.hint} numberOfLines={1}>{names.join(', ')}</Text>
        </View>
        <ChevronDown size={18} color={C.faint} />
      </TouchableOpacity>

      <AppModal visible={open} onClose={() => setOpen(false)} type="bottom-sheet" title="Columns in the sheet" maxHeight="88%">
        <View style={s.presets}>
          {[
            { label: 'All', keys: fields.map((x) => x.key) },
            { label: 'Basic', keys: BASIC[kind] },
            { label: 'None', keys: [] as string[] },
          ].map((p) => {
            const same = p.keys.length === draft.size && p.keys.every((k) => draft.has(k));
            return (
              <TouchableOpacity key={p.label} onPress={() => preset(p.keys)} style={[s.preset, same && s.presetOn]} accessibilityRole="button" accessibilityState={{ selected: same }}>
                <Text style={[s.presetText, same && { color: '#fff' }]}>{p.label}</Text>
              </TouchableOpacity>
            );
          })}
          <Text style={s.count}>{`${draft.size} of ${fields.length}`}</Text>
        </View>
        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingBottom: 6 }}>
          {fields.map((x) => {
            const ticked = draft.has(x.key);
            return (
              <TouchableOpacity key={x.key} onPress={() => toggle(x.key)} style={s.row} accessibilityRole="checkbox" accessibilityState={{ checked: ticked }}>
                <View style={[s.box, ticked && s.boxOn]}>{ticked ? <Check size={14} color="#fff" strokeWidth={3} /> : null}</View>
                <Text style={[s.rowText, !ticked && { color: C.sub }]} numberOfLines={1}>{x.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <TouchableOpacity onPress={save} disabled={draft.size === 0} style={[s.done, draft.size === 0 && { opacity: 0.4 }]} accessibilityRole="button">
          <Text style={s.doneText}>{draft.size === 0 ? 'Pick at least one' : `Use ${draft.size} column${draft.size === 1 ? '' : 's'}`}</Text>
        </TouchableOpacity>
      </AppModal>
    </View>
  );
}

const s = StyleSheet.create({
  presets: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  preset: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: C.field },
  presetOn: { backgroundColor: C.ink },
  presetText: { fontSize: 13, fontWeight: '700', color: C.ink },
  count: { marginLeft: 'auto', fontSize: 13, fontWeight: '700', color: C.sub },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: '#E8450F', borderColor: '#E8450F' },
  rowText: { flex: 1, fontSize: 15, fontWeight: '600', color: C.ink },
  done: { marginTop: 12, backgroundColor: C.ink, borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  doneText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
