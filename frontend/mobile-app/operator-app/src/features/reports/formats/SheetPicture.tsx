/**
 * The customer's sheet as it looks — a small spreadsheet: column letters, row numbers, their
 * title rows, their header in their own colour, and the sample rows that our data replaces
 * (tinted green, "Your data goes here"). Under the letters, one chip per column says what fills
 * it (green = matched, amber = left empty). Tap a column to change it. Scrolls sideways.
 */
import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import type { ReportSource, TemplateLayout } from '@mercon/shared-types';
import { tap } from '../../trips/create/components/ui';
import { colLetter, fieldOf, type ColumnSource } from './fieldCatalog';
import type { SheetGrid } from './formatsApi';

const W = 112;
const NUM = 30;
const H = 26;

/** Black or white text, whichever reads on that fill. */
function inkOn(hex: string | null) {
  if (!hex) return Colors.charcoal;
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? Colors.charcoal : '#fff';
}

function chipFor(src: ReportSource, s: ColumnSource | undefined): { text: string; tone: 'ok' | 'empty' | 'other' | 'internal' } {
  if (!s || s.kind === 'blank') return { text: 'Empty', tone: 'empty' };
  if (s.kind === 'field') {
    const f = fieldOf(src, s.key);
    return { text: f?.label ?? s.key, tone: f?.internal ? 'internal' : 'ok' };
  }
  if (s.kind === 'formula') return { text: 'Their formula', tone: 'other' };
  return { text: s.value ? `“${s.value}”` : 'Same text', tone: 'other' };
}

const CHIP = {
  ok: { bg: '#EAF3DE', fg: '#27500A' },
  empty: { bg: '#FAEEDA', fg: '#854F0B' },
  other: { bg: '#EEEDFE', fg: '#534AB7' },
  internal: { bg: '#FCEBEB', fg: '#A32D2D' },
};

export function SheetPicture({ grid, layout, source, selected, onPick }: {
  grid: SheetGrid;
  layout: TemplateLayout;
  source: ReportSource;
  selected?: number | null;
  onPick?: (colIndex: number) => void;
}) {
  const cols = Math.max(1, ...grid.rows.map((r) => r.length));
  const byCol = new Map(layout.columns.map((c) => [c.colIndex, c.source]));
  const mapped = (c: number) => byCol.has(c);
  const pick = (c: number) => { if (onPick && mapped(c)) { tap(); onPick(c); } };

  return (
    <View style={s.wrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingRight: 8 }}>
        <View>
          {/* Letters + what fills each column */}
          <View style={s.row}>
            <View style={[s.num, s.corner]} />
            {Array.from({ length: cols }, (_, i) => {
              const c = i + 1;
              const on = selected === c;
              return (
                <TouchableOpacity key={c} activeOpacity={0.7} disabled={!mapped(c)} onPress={() => pick(c)} style={[s.letter, on && s.letterOn]} accessibilityRole="button" accessibilityLabel={`Column ${colLetter(c)}`}>
                  <Text style={[s.letterText, on && { color: '#fff' }]}>{colLetter(c)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={[s.row, { height: H + 4 }]}>
            <View style={[s.num, s.corner]} />
            {Array.from({ length: cols }, (_, i) => {
              const c = i + 1;
              if (!mapped(c)) return <View key={c} style={s.chipCell} />;
              const chip = chipFor(source, byCol.get(c));
              return (
                <TouchableOpacity key={c} activeOpacity={0.7} onPress={() => pick(c)} style={s.chipCell}>
                  <View style={[s.chip, { backgroundColor: CHIP[chip.tone].bg }, selected === c && s.chipOn]}>
                    <Text style={[s.chipText, { color: CHIP[chip.tone].fg }]} numberOfLines={1}>{chip.text}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          {grid.rows.map((line, r) => {
            const rowNo = grid.firstRow + r;
            const header = rowNo === layout.headerRowIdx;
            const band = rowNo >= layout.dataStartRow && rowNo <= layout.dataEndRow;
            return (
              <View key={r} style={s.row}>
                <View style={[s.num, header && s.numHeader, band && s.numBand]}><Text style={[s.numText, (header || band) && { color: Colors.charcoal, fontWeight: '800' }]}>{rowNo}</Text></View>
                {Array.from({ length: cols }, (_, i) => {
                  const c = i + 1;
                  const fill = header ? grid.headerFill[i] ?? '#F1F1F3' : null;
                  const on = selected === c;
                  return (
                    <TouchableOpacity key={c} activeOpacity={0.8} disabled={!mapped(c)} onPress={() => pick(c)}
                      style={[s.cell, fill ? { backgroundColor: fill } : null, band && s.band, on && s.cellOn]}>
                      <Text style={[s.cellText, header && { fontWeight: '800', color: inkOn(fill) }, band && { color: '#3B6D11' }]} numberOfLines={1}>{line[i] ?? ''}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            );
          })}
        </View>
      </ScrollView>
      <View style={s.legend}>
        <Key color={grid.headerFill.find(Boolean) ?? '#F1F1F3'} text={`Row ${layout.headerRowIdx}: their headings`} />
        <Key color="#EAF6E1" text={`Rows ${layout.dataStartRow}–${layout.dataEndRow}: replaced by your data`} />
      </View>
    </View>
  );
}

function Key({ color, text }: { color: string; text: string }) {
  return (
    <View style={s.key}>
      <View style={[s.keyDot, { backgroundColor: color }]} />
      <Text style={s.keyText} numberOfLines={1}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderRadius: 12, borderWidth: 1, borderColor: Colors.gray200, backgroundColor: '#fff', overflow: 'hidden' },
  row: { flexDirection: 'row', height: H },
  corner: { backgroundColor: '#F7F7F8' },
  num: { width: NUM, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7F7F8', borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: Colors.gray200 },
  numHeader: { backgroundColor: '#ECECEF' },
  numBand: { backgroundColor: '#DDEFD0' },
  numText: { fontSize: 10.5, color: Colors.gray500, fontVariant: ['tabular-nums'] },
  letter: { width: W, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7F7F8', borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: Colors.gray200 },
  letterOn: { backgroundColor: Colors.charcoal },
  letterText: { fontSize: 11, fontWeight: '700', color: Colors.gray500 },
  chipCell: { width: W, paddingHorizontal: 4, justifyContent: 'center', borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: Colors.gray200, backgroundColor: '#FBFBFC' },
  chip: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3 },
  chipOn: { borderWidth: 1.5, borderColor: Colors.charcoal },
  chipText: { fontSize: 10.5, fontWeight: '800' },
  cell: { width: W, paddingHorizontal: 6, justifyContent: 'center', borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: Colors.gray200 },
  band: { backgroundColor: '#EAF6E1' },
  cellOn: { borderLeftWidth: 1.5, borderRightWidth: 1.5, borderColor: Colors.charcoal },
  cellText: { fontSize: 11.5, color: Colors.charcoal },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 10, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.gray200, backgroundColor: '#FBFBFC' },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  keyDot: { width: 12, height: 12, borderRadius: 3, borderWidth: StyleSheet.hairlineWidth, borderColor: Colors.gray300 },
  keyText: { fontSize: 11.5, color: Colors.gray500, fontWeight: '600' },
});
