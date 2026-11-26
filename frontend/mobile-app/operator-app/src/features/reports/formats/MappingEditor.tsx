/**
 * Which of our fields fills each of their columns — the heart of teaching a format.
 *
 *   ┌ 11 of 14 columns filled ━━━━━━━━━━━━━━━━━━━━░░░ ┐
 *   │ ⚠ Driver pay is in column K — it would go to the customer          │
 *   │ ⚠ Trip date is in two columns (B, F)                               │
 *   └──────────────────────────────────────────────────────────────────── ┘
 *   [Sheet | List]      [All 14] [Needs a look 3] [Filled 11]    ↶ Undo · ✦ Match again · Clear
 *   Sheet: their sheet as it looks, a chip per column (SheetPicture)
 *   List:  B  DRIVER NAME  · Ahmed   →  [Driver name]
 *   Advanced: header row, rows our data replaces (steppers)
 *
 * Every column opens FieldPicker. Bulk changes can be undone.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { AlertTriangle, ChevronDown, ChevronRight, ChevronUp, Grid3x3, List, Minus, Plus, RotateCcw, Sparkles, Undo2 } from 'lucide-react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import type { ReportSource, TemplateLayout } from '@mercon/shared-types';
import { tap } from '../../trips/create/components/ui';
import { FieldPicker } from './FieldPicker';
import { SheetPicture } from './SheetPicture';
import { colLetter, fieldOf, layoutHealth, sourceLabel, type ColumnSource } from './fieldCatalog';
import type { SheetGrid } from './formatsApi';

type Filter = 'all' | 'empty' | 'filled';

export function MappingEditor({ layout, onChange, source, grid, samples, suggestions }: {
  layout: TemplateLayout;
  onChange: (l: TemplateLayout) => void;
  source: ReportSource;
  grid?: SheetGrid | null;
  /** Sample value per column (their file's first data row). */
  samples: Record<number, string>;
  /** The server's match per column — only after a fresh upload. */
  suggestions?: Record<number, ColumnSource> | null;
}) {
  const [view, setView] = useState<'sheet' | 'list'>(grid ? 'sheet' : 'list');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<number | null>(null);
  const [history, setHistory] = useState<TemplateLayout[]>([]);
  const [advanced, setAdvanced] = useState(false);

  const health = layoutHealth(layout);
  const pct = health.total ? health.filled / health.total : 0;
  const commit = (next: TemplateLayout, remember = true) => {
    if (remember) setHistory((h) => [...h.slice(-19), layout]);
    onChange(next);
  };
  const setColumn = (colIndex: number, src: ColumnSource) => commit({ ...layout, columns: layout.columns.map((c) => (c.colIndex === colIndex ? { ...c, source: src } : c)) });
  const undo = () => { tap(); const prev = history[history.length - 1]; if (prev) { setHistory((h) => h.slice(0, -1)); onChange(prev); } };
  const matchAgain = () => { tap(); if (suggestions) commit({ ...layout, columns: layout.columns.map((c) => ({ ...c, source: suggestions[c.colIndex] ?? { kind: 'blank' as const } })) }); };
  const clearAll = () => { tap(); commit({ ...layout, columns: layout.columns.map((c) => ({ ...c, source: { kind: 'blank' as const } })) }); };

  const rows = useMemo(() => layout.columns.filter((c) => filter === 'all' || (filter === 'empty' ? c.source.kind === 'blank' : c.source.kind !== 'blank')), [layout, filter]);
  const where = (key: string) => layout.columns.filter((c) => c.source.kind === 'field' && c.source.key === key).map((c) => colLetter(c.colIndex));
  const internalCols = layout.columns.filter((c) => c.source.kind === 'field' && fieldOf(source, c.source.key)?.internal);
  const opened = layout.columns.find((c) => c.colIndex === open) ?? null;

  const warnings: { text: string; tone: 'bad' | 'warn' }[] = [
    ...internalCols.map((c) => ({ text: `${sourceLabel(source, c.source)} is in column ${colLetter(c.colIndex)} — the customer would see it`, tone: 'bad' as const })),
    ...health.twice.map((k) => ({ text: `${fieldOf(source, k)?.label ?? k} is in ${where(k).length} columns (${where(k).join(', ')})`, tone: 'warn' as const })),
  ];

  return (
    <View style={{ gap: 10 }}>
      {/* Progress + what to look at */}
      <View style={s.summary}>
        <View style={s.sumHead}>
          <Text style={s.sumBig}>{health.filled}<Text style={s.sumOf}> of {health.total} columns filled</Text></Text>
          {health.empty ? <Text style={s.sumEmpty}>{health.empty} empty</Text> : <Text style={s.sumDone}>All set</Text>}
        </View>
        <View style={s.track}><View style={[s.fill, { flex: pct, backgroundColor: pct === 1 ? Colors.success : '#3B6D11' }]} /><View style={{ flex: 1 - pct }} /></View>
        {warnings.map((w, i) => (
          <View key={i} style={[s.warn, w.tone === 'bad' ? s.warnBad : null]}>
            <AlertTriangle size={14} color={w.tone === 'bad' ? '#A32D2D' : '#854F0B'} />
            <Text style={[s.warnText, { color: w.tone === 'bad' ? '#A32D2D' : '#854F0B' }]}>{w.text}</Text>
          </View>
        ))}
        {health.empty ? <Text style={s.hint}>Empty columns stay blank in the file — fine for columns you don’t fill (e.g. “Remarks”).</Text> : null}
      </View>

      {/* Tools */}
      <View style={s.tools}>
        {grid ? (
          <View style={s.seg}>
            {([['sheet', Grid3x3, 'Sheet'], ['list', List, 'List']] as const).map(([k, Icon, label]) => (
              <TouchableOpacity key={k} onPress={() => { tap(); setView(k); }} style={[s.segBtn, view === k && s.segOn]} accessibilityRole="button" accessibilityState={{ selected: view === k }}>
                <Icon size={14} color={view === k ? Colors.charcoal : Colors.gray500} />
                <Text style={[s.segText, view === k && { color: Colors.charcoal }]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 6, marginLeft: 'auto' }}>
          {history.length ? <Tool icon={Undo2} text="Undo" onPress={undo} /> : null}
          {suggestions ? <Tool icon={Sparkles} text="Match again" onPress={matchAgain} /> : null}
          <Tool icon={RotateCcw} text="Clear" onPress={clearAll} />
        </View>
      </View>

      {view === 'sheet' && grid ? (
        <>
          <SheetPicture grid={grid} layout={layout} source={source} selected={open} onPick={setOpen} />
          <Text style={s.hint}>Tap a column to choose what fills it. Swipe sideways to see every column.</Text>
        </>
      ) : (
        <>
          <View style={s.filters}>
            {([['all', `All ${health.total}`], ['empty', `Needs a look ${health.empty}`], ['filled', `Filled ${health.filled}`]] as const).map(([k, label]) => (
              <TouchableOpacity key={k} onPress={() => { tap(); setFilter(k); }} style={[s.filter, filter === k && s.filterOn]} accessibilityRole="button" accessibilityState={{ selected: filter === k }}>
                <Text style={[s.filterText, filter === k && { color: '#fff' }]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={s.list}>
            {rows.map((c, i) => {
              const empty = c.source.kind === 'blank';
              const internal = c.source.kind === 'field' && fieldOf(source, c.source.key)?.internal;
              return (
                <TouchableOpacity key={c.colIndex} style={[s.colRow, i > 0 && s.colLine]} activeOpacity={0.7} onPress={() => { tap(); setOpen(c.colIndex); }} accessibilityRole="button" accessibilityLabel={`Column ${colLetter(c.colIndex)} ${c.headerText}: ${sourceLabel(source, c.source)}`}>
                  <View style={s.letter}><Text style={s.letterText}>{colLetter(c.colIndex)}</Text></View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.heading} numberOfLines={1}>{c.headerText || 'No heading'}</Text>
                    {samples[c.colIndex] ? <Text style={s.sample} numberOfLines={1}>{samples[c.colIndex]}</Text> : null}
                  </View>
                  <View style={[s.chip, empty ? s.chipEmpty : internal ? s.chipBad : c.source.kind === 'field' ? s.chipOk : s.chipOther]}>
                    <Text style={[s.chipText, { color: empty ? '#854F0B' : internal ? '#A32D2D' : c.source.kind === 'field' ? '#27500A' : '#534AB7' }]} numberOfLines={1}>{empty ? 'Choose…' : sourceLabel(source, c.source)}</Text>
                  </View>
                  <ChevronRight size={15} color={Colors.gray400} />
                </TouchableOpacity>
              );
            })}
            {!rows.length ? <Text style={s.none}>{filter === 'empty' ? 'Every column is filled.' : 'No columns filled yet.'}</Text> : null}
          </View>
        </>
      )}

      {/* Advanced: where their data rows are */}
      <TouchableOpacity style={s.advHead} onPress={() => { tap(); setAdvanced((v) => !v); }} accessibilityRole="button" accessibilityState={{ expanded: advanced }}>
        <Text style={s.advTitle}>Rows in their sheet</Text>
        <Text style={s.advSub}>{`Headings row ${layout.headerRowIdx} · data from row ${layout.dataStartRow}`}</Text>
        {advanced ? <ChevronUp size={16} color={Colors.gray500} /> : <ChevronDown size={16} color={Colors.gray500} />}
      </TouchableOpacity>
      {advanced ? (
        <View style={s.adv}>
          <Stepper label="First data row" hint="Our first trip goes here, in this row’s style" value={layout.dataStartRow} min={layout.headerRowIdx + 1}
            onChange={(v) => commit({ ...layout, dataStartRow: v, dataEndRow: Math.max(v, layout.dataEndRow) })} />
          <Stepper label="Last sample row" hint="Their example rows down to here are removed; totals below are kept and move down" value={layout.dataEndRow} min={layout.dataStartRow}
            onChange={(v) => commit({ ...layout, dataEndRow: v })} />
          <Stepper label="Row pattern" hint={layout.bandSize === 1 ? 'Every row looks the same' : `Their style repeats every ${layout.bandSize} rows (striped)`} value={layout.bandSize} min={1} max={8}
            onChange={(v) => commit({ ...layout, bandSize: v })} />
        </View>
      ) : null}

      <FieldPicker visible={open != null} source={source} column={opened} sample={opened ? samples[opened.colIndex] : undefined}
        value={opened?.source ?? null} suggested={opened && suggestions ? suggestions[opened.colIndex] ?? null : null} layout={layout}
        onPick={(src) => { if (opened) setColumn(opened.colIndex, src); }} onClose={() => setOpen(null)} />
    </View>
  );
}

function Tool({ icon: Icon, text, onPress }: { icon: typeof Undo2; text: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={s.tool} onPress={onPress} accessibilityRole="button" accessibilityLabel={text}>
      <Icon size={13} color={Colors.charcoal} />
      <Text style={s.toolText}>{text}</Text>
    </TouchableOpacity>
  );
}

function Stepper({ label, hint, value, min, max = 9999, onChange }: { label: string; hint: string; value: number; min: number; max?: number; onChange: (v: number) => void }) {
  const set = (v: number) => { tap(); onChange(Math.min(max, Math.max(min, v))); };
  return (
    <View style={s.step}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.stepLabel}>{label}</Text>
        <Text style={s.stepHint}>{hint}</Text>
      </View>
      <TouchableOpacity style={[s.stepBtn, value <= min && { opacity: 0.35 }]} disabled={value <= min} onPress={() => set(value - 1)} accessibilityLabel={`${label} down`}><Minus size={15} color={Colors.charcoal} /></TouchableOpacity>
      <Text style={s.stepValue}>{value}</Text>
      <TouchableOpacity style={[s.stepBtn, value >= max && { opacity: 0.35 }]} disabled={value >= max} onPress={() => set(value + 1)} accessibilityLabel={`${label} up`}><Plus size={15} color={Colors.charcoal} /></TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  summary: { borderRadius: 14, backgroundColor: Colors.gray100, padding: 12, gap: 8 },
  sumHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  sumBig: { fontSize: 22, fontWeight: '800', color: Colors.charcoal, fontVariant: ['tabular-nums'] },
  sumOf: { fontSize: 14, fontWeight: '600', color: Colors.gray500 },
  sumEmpty: { fontSize: 13, fontWeight: '800', color: '#854F0B' },
  sumDone: { fontSize: 13, fontWeight: '800', color: Colors.success },
  track: { flexDirection: 'row', height: 7, borderRadius: 4, backgroundColor: '#E2E2E6', overflow: 'hidden' },
  fill: { borderRadius: 4 },
  warn: { flexDirection: 'row', gap: 7, alignItems: 'flex-start', borderRadius: 10, backgroundColor: '#FAEEDA', padding: 8 },
  warnBad: { backgroundColor: '#FCEBEB' },
  warnText: { flex: 1, fontSize: 12.5, fontWeight: '700', lineHeight: 17 },
  hint: { fontSize: 12, color: Colors.gray500, lineHeight: 16 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  seg: { flexDirection: 'row', borderRadius: 10, backgroundColor: Colors.gray100, padding: 3 },
  segBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 8 },
  segOn: { backgroundColor: '#fff' },
  segText: { fontSize: 13, fontWeight: '700', color: Colors.gray500 },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 9, borderWidth: 1, borderColor: Colors.gray200 },
  toolText: { fontSize: 12.5, fontWeight: '700', color: Colors.charcoal },
  filters: { flexDirection: 'row', gap: 6 },
  filter: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: Colors.gray100 },
  filterOn: { backgroundColor: Colors.charcoal },
  filterText: { fontSize: 12.5, fontWeight: '700', color: Colors.charcoal },
  list: { borderRadius: 14, borderWidth: 1, borderColor: Colors.gray200, overflow: 'hidden' },
  colRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 10, backgroundColor: '#fff' },
  colLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.gray200 },
  letter: { width: 28, height: 28, borderRadius: 8, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  letterText: { fontSize: 12, fontWeight: '800', color: Colors.gray600 },
  heading: { fontSize: 14, fontWeight: '700', color: Colors.charcoal },
  sample: { fontSize: 12, color: Colors.gray500, marginTop: 1 },
  chip: { maxWidth: '46%', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 },
  chipOk: { backgroundColor: '#EAF3DE' },
  chipEmpty: { backgroundColor: '#FAEEDA' },
  chipBad: { backgroundColor: '#FCEBEB' },
  chipOther: { backgroundColor: '#EEEDFE' },
  chipText: { fontSize: 12.5, fontWeight: '800' },
  none: { fontSize: 13, color: Colors.gray500, padding: 16, textAlign: 'center', backgroundColor: '#fff' },
  advHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  advTitle: { fontSize: 13.5, fontWeight: '800', color: Colors.charcoal },
  advSub: { flex: 1, fontSize: 12, color: Colors.gray500 },
  adv: { gap: 8 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, backgroundColor: Colors.gray100, padding: 10 },
  stepLabel: { fontSize: 13.5, fontWeight: '700', color: Colors.charcoal },
  stepHint: { fontSize: 11.5, color: Colors.gray500, marginTop: 1 },
  stepBtn: { width: 32, height: 32, borderRadius: 9, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 26, textAlign: 'center', fontSize: 16, fontWeight: '800', color: Colors.charcoal, fontVariant: ['tabular-nums'] },
});
