/**
 * The reports' look: a printed report with a spreadsheet inside. A letterhead (MERCON · report
 * name · period · when it was made), filters as Excel filter cells that open a dropdown sheet,
 * the data as a grid with row numbers and gridlines, conditional-format cells and data bars for
 * "how late", sheet tabs along the bottom like a workbook, and the .xlsx it downloads as.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, Pressable, ScrollView, TextInput, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronDown, Route as RouteIcon, Search, Truck, X } from 'lucide-react-native';
import Svg, { Circle } from 'react-native-svg';
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';
import { DriverAvatar } from '../drivers/components/DriverAvatar';
import { CompanyLogo } from '../quotations/components/CompanyLogo';
import { initialsOf } from '../trips/create/components/ui';
import { tap } from '../trips/details/components/parts';

/** Report palette: Mercon ink and coral, Excel's green for the workbook parts, grid greys. */
export const R = {
  ink: '#2E2C2D',
  sub: '#6B6B76',
  faint: '#9A9AA4',
  page: '#F3F2EF',
  paper: '#FFFFFF',
  grid: '#E3E2DE',
  gridStrong: '#CFCDC8',
  head: '#F6F5F2',
  rowNo: '#F0EFEB',
  xl: '#1D6F42',
  xlSoft: '#E6F2EA',
  coral: '#FA634E',
  late: '#C2372B',
  lateSoft: '#FBE4E1',
  warn: '#B26A00',
  warnSoft: '#FFF1DC',
  ok: '#13804B',
  okSoft: '#E3F4EA',
  road: '#1F4FD1',
  roadSoft: '#E9EEFB',
  none: '#EEEDEA',
};

export const MONO = { fontVariant: ['tabular-nums'] as ('tabular-nums')[] };

/* ── Letterhead ─────────────────────────────────────────────────────────── */

export function ReportHeader({ kicker, title, period, note }: { kicker: string; title: string; period: string; note?: string }) {
  const made = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  return (
    <View style={u.head}>
      <View style={u.headTop}>
        <View style={u.brandMark}><Text style={u.brandMarkText}>M</Text></View>
        <Text style={u.kicker}>{`MERCON  ·  ${kicker.toUpperCase()}`}</Text>
      </View>
      <Text style={u.title}>{title}</Text>
      <View style={u.headRule} />
      <View style={u.headMeta}>
        <View style={{ flex: 1 }}>
          <Text style={u.metaLabel}>PERIOD</Text>
          <Text style={u.metaValue}>{period}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={u.metaLabel}>MADE</Text>
          <Text style={u.metaValue}>{`${made} · Riyadh`}</Text>
        </View>
      </View>
      {note ? <Text style={u.headNote}>{note}</Text> : null}
    </View>
  );
}

/* ── Faces: who and what a row is about ────────────────────────────────── */

export type FaceKind = 'customer' | 'driver' | 'truck' | 'route';

/** A customer's logo, a driver's photo, a truck's picture — initials or an icon when there is none. */
export function Face({ kind, name, image, size = 26 }: { kind: FaceKind; name: string; image?: string | null; size?: number }) {
  const uri = image ? resolveMediaUrl(image) : null;
  if (kind === 'customer') return <CompanyLogo name={name} uri={uri} size={size} />;
  if (kind === 'driver') return <DriverAvatar initials={initialsOf(name)} avatarUrl={image ?? null} size={size} />;
  if (kind === 'truck') {
    return uri ? (
      <Image source={{ uri }} style={{ width: size * 1.25, height: size, borderRadius: 5, backgroundColor: R.none }} resizeMode="cover" accessibilityLabel={`${name} picture`} />
    ) : (
      <View style={[u.truck, { width: size * 1.25, height: size }]}><Truck size={size * 0.55} color={R.sub} strokeWidth={2.2} /></View>
    );
  }
  return <View style={[u.truck, { width: size, height: size, borderRadius: size / 2 }]}><RouteIcon size={size * 0.52} color={R.sub} strokeWidth={2.2} /></View>;
}

/** Face + name in one line, for a sheet cell or a dropdown row. */
export function Who({ kind, name, image, strong, size = 22 }: { kind: FaceKind; name: string; image?: string | null; strong?: boolean; size?: number }) {
  return (
    <View style={u.who}>
      <Face kind={kind} name={name} image={image} size={size} />
      <Text numberOfLines={1} style={[u.cellText, { flex: 1 }, strong && { fontWeight: '800' }]}>{name}</Text>
    </View>
  );
}

/* ── Dropdown filter cell ───────────────────────────────────────────────── */

export interface Opt { value: string; label: string; hint?: string; image?: string | null }

/** An Excel-style filter cell: label on top, the choice, ▾. Opens a sheet of options (with search when long). */
export function Dropdown({ label, value, options, onChange, placeholder = 'All', wide, face, form }: {
  label: string; value: string; options: Opt[]; onChange: (v: string) => void; placeholder?: string; wide?: boolean;
  /** Show each option's logo / photo / picture. */
  face?: FaceKind;
  /** In an entry form: a chosen value is just a value, not a filter applied (no green). */
  form?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const insets = useSafeAreaInsets();
  const picked = options.find((o) => o.value === value);
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? options.filter((o) => o.label.toLowerCase().includes(t)) : options;
  }, [q, options]);
  const chosen = !!picked && value !== '';
  const set = chosen && !form;

  return (
    <>
      <TouchableOpacity
        style={[u.cell, wide && { flexBasis: '100%' }, set && u.cellSet]}
        onPress={() => { tap(); setQ(''); setOpen(true); }}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${picked?.label ?? placeholder}`}
      >
        <Text style={[u.cellLabel, set && { color: R.xl }]}>{label}</Text>
        <View style={u.cellRow}>
          {face && chosen && picked ? <Face kind={face} name={picked.label} image={picked.image} size={20} /> : null}
          <Text style={[u.cellValue, !chosen && { color: R.sub }]} numberOfLines={1}>{picked?.label ?? placeholder}</Text>
          <View style={[u.caret, set && { backgroundColor: R.xl }]}><ChevronDown size={12} color={set ? '#fff' : R.sub} strokeWidth={2.8} /></View>
        </View>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={u.scrim} onPress={() => setOpen(false)} />
        <View style={[u.sheet, { paddingBottom: 12 + insets.bottom }]}>
          <View style={u.grab} />
          <View style={u.sheetHead}>
            <Text style={u.sheetTitle}>{label}</Text>
            <TouchableOpacity onPress={() => setOpen(false)} hitSlop={10} accessibilityLabel="Close"><X size={20} color={R.sub} /></TouchableOpacity>
          </View>
          {options.length > 8 ? (
            <View style={u.search}>
              <Search size={15} color={R.faint} />
              <TextInput value={q} onChangeText={setQ} placeholder={`Search ${label.toLowerCase()}`} placeholderTextColor={R.faint} style={u.searchInput} autoCorrect={false} />
            </View>
          ) : null}
          <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
            {filtered.map((o, i) => {
              const on = o.value === value;
              return (
                <TouchableOpacity key={o.value || `opt-${i}`} style={[u.opt, on && u.optOn]} onPress={() => { tap(); onChange(o.value); setOpen(false); }} accessibilityRole="button" accessibilityState={{ selected: on }}>
                  {face && o.value !== '' ? <Face kind={face} name={o.label} image={o.image} size={30} /> : null}
                  <Text style={[u.optText, on && { color: R.xl, fontWeight: '800' }]} numberOfLines={1}>{o.label}</Text>
                  {o.hint ? <Text style={u.optHint}>{o.hint}</Text> : null}
                  {on ? <Check size={17} color={R.xl} strokeWidth={2.8} /> : <View style={{ width: 17 }} />}
                </TouchableOpacity>
              );
            })}
            {!filtered.length ? <Text style={u.optEmpty}>Nothing matches.</Text> : null}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

export function FilterGrid({ children }: { children: React.ReactNode }) {
  return <View style={u.filterGrid}>{children}</View>;
}

/* ── Visual cues ────────────────────────────────────────────────────────── */

/** On time / late / on the road / no times as one stacked bar, with its legend. */
export function OnTimeBar({ onTime, late, road, none }: { onTime: number; late: number; road: number; none: number }) {
  const total = onTime + late + road + none || 1;
  const parts = [
    { n: onTime, c: R.ok, label: 'On time' },
    { n: late, c: R.late, label: 'Late' },
    { n: road, c: R.road, label: 'On the road' },
    { n: none, c: '#C9C7C2', label: 'No times' },
  ];
  return (
    <View style={{ gap: 7 }}>
      <View style={u.stack}>
        {parts.filter((p) => p.n > 0).map((p) => <View key={p.label} style={{ flex: p.n / total, backgroundColor: p.c }} />)}
      </View>
      <View style={u.legend}>
        {parts.filter((p) => p.n > 0).map((p) => (
          <View key={p.label} style={u.legendItem}>
            <View style={[u.dot, { backgroundColor: p.c }]} />
            <Text style={u.legendText}><Text style={{ fontWeight: '800', color: R.ink }}>{p.n}</Text>{` ${p.label}`}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A ring filled to `pct` (0–100), the number in the middle. */
export function Ring({ pct, color, size = 68, stroke = 7 }: { pct: number | null; color: string; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const share = pct == null ? 0 : Math.max(0, Math.min(100, pct)) / 100;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={R.none} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${c * share} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      <Text style={{ fontSize: size * 0.25, fontWeight: '900', color, fontVariant: ['tabular-nums'] }}>{pct == null ? '—' : `${Math.round(pct)}%`}</Text>
    </View>
  );
}

/** Excel's data bar: a filled share of the cell behind the value. */
export function DataBar({ share, color, children }: { share: number; color: string; children: React.ReactNode }) {
  return (
    <View style={u.barCell}>
      <View style={[u.barFill, { width: `${Math.max(0, Math.min(1, share)) * 100}%`, backgroundColor: color }]} />
      {children}
    </View>
  );
}

/* ── The sheet ──────────────────────────────────────────────────────────── */

export interface Col<T> {
  key: string;
  title: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  render: (row: T, i: number) => React.ReactNode;
  /** Conditional formatting: the cell's fill. */
  fill?: (row: T) => string | undefined;
}

/**
 * A spreadsheet: column letters, a header row, row numbers, gridlines; the first column stays
 * put while the rest scroll sideways. `footer` is the totals row.
 */
export function Sheet<T>({ cols, rows, keyOf, onRow, footer, empty }: {
  cols: Col<T>[]; rows: T[]; keyOf: (r: T) => string; onRow?: (r: T) => void;
  footer?: Record<string, React.ReactNode>; empty?: string;
}) {
  const [first, ...rest] = cols;
  const letter = (i: number) => String.fromCharCode(66 + i); // B, C, … (A is the frozen column)
  const cell = (c: Col<T>, r: T, i: number) => (
    <View key={c.key} style={[u.td, { width: c.width, backgroundColor: c.fill?.(r) }, c.align === 'right' && { alignItems: 'flex-end' }, c.align === 'center' && { alignItems: 'center' }]}>
      {c.render(r, i)}
    </View>
  );
  if (!rows.length) {
    return <View style={u.sheetBox}><Text style={u.sheetEmpty}>{empty ?? 'No rows.'}</Text></View>;
  }
  return (
    <View style={u.sheetBox}>
      <View style={{ flexDirection: 'row' }}>
        {/* Frozen: row numbers + first column */}
        <View style={u.frozen}>
          <View style={u.letterRow}><View style={u.corner} /><View style={[u.letter, { width: first.width }]}><Text style={u.letterText}>A</Text></View></View>
          <View style={u.headRow}><View style={u.rowNoHead} /><View style={[u.th, { width: first.width }]}><Text style={u.thText}>{first.title}</Text></View></View>
          {rows.map((r, i) => (
            <TouchableOpacity key={keyOf(r)} activeOpacity={onRow ? 0.6 : 1} onPress={onRow ? () => { tap(); onRow(r); } : undefined} style={u.tr}>
              <View style={u.rowNo}><Text style={u.rowNoText}>{i + 1}</Text></View>
              {cell(first, r, i)}
            </TouchableOpacity>
          ))}
          {footer ? <View style={[u.tr, u.footRow]}><View style={[u.rowNo, u.footNo]}><Text style={u.rowNoText}>Σ</Text></View><View style={[u.td, { width: first.width }]}>{wrap(footer[first.key])}</View></View> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator bounces={false}>
          <View>
            <View style={u.letterRow}>{rest.map((c, i) => <View key={c.key} style={[u.letter, { width: c.width }]}><Text style={u.letterText}>{letter(i)}</Text></View>)}</View>
            <View style={u.headRow}>{rest.map((c) => <View key={c.key} style={[u.th, { width: c.width }, c.align === 'right' && { alignItems: 'flex-end' }, c.align === 'center' && { alignItems: 'center' }]}><Text style={u.thText}>{c.title}</Text></View>)}</View>
            {rows.map((r, i) => (
              <TouchableOpacity key={keyOf(r)} activeOpacity={onRow ? 0.6 : 1} onPress={onRow ? () => { tap(); onRow(r); } : undefined} style={u.tr}>
                {rest.map((c) => cell(c, r, i))}
              </TouchableOpacity>
            ))}
            {footer ? (
              <View style={[u.tr, u.footRow]}>
                {rest.map((c) => <View key={c.key} style={[u.td, { width: c.width }, c.align === 'right' && { alignItems: 'flex-end' }, c.align === 'center' && { alignItems: 'center' }]}>{wrap(footer[c.key])}</View>)}
              </View>
            ) : null}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const wrap = (v: React.ReactNode) => (v == null ? null : typeof v === 'string' || typeof v === 'number' ? <Text style={u.footText}>{v}</Text> : v);

/** Plain cell text. */
export function T({ children, strong, dim, small, color }: { children: React.ReactNode; strong?: boolean; dim?: boolean; small?: boolean; color?: string }) {
  return (
    <Text numberOfLines={1} style={[u.cellText, MONO, strong && { fontWeight: '800' }, dim && { color: R.faint }, small && { fontSize: 11 }, color ? { color } : null]}>
      {children}
    </Text>
  );
}

/* ── Workbook tabs + download ───────────────────────────────────────────── */

export function SheetTabs<K extends string>({ tabs, value, onChange }: { tabs: [K, string, number?][]; value: K; onChange: (k: K) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={u.tabs}>
      {tabs.map(([k, label, n]) => {
        const on = k === value;
        return (
          <TouchableOpacity key={k} onPress={() => { tap(); onChange(k); }} style={[u.tab, on && u.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
            <Text style={[u.tabText, on && u.tabTextOn]}>{label}</Text>
            {n != null ? <Text style={[u.tabCount, on && { color: R.xl }]}>{n}</Text> : null}
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

/** The green XLSX file mark. */
export function XlsxMark({ size = 34 }: { size?: number }) {
  return (
    <View style={[u.xmark, { width: size, height: size * 1.18, borderRadius: size * 0.16 }]}>
      <View style={u.xfold} />
      <Text style={[u.xmarkText, { fontSize: size * 0.26 }]}>XLSX</Text>
    </View>
  );
}

const u = StyleSheet.create({
  head: { backgroundColor: R.paper, borderRadius: 4, borderWidth: 1, borderColor: R.gridStrong, padding: 14, gap: 6, borderTopWidth: 4, borderTopColor: R.coral },
  headTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMark: { width: 20, height: 20, borderRadius: 4, backgroundColor: R.ink, alignItems: 'center', justifyContent: 'center' },
  brandMarkText: { color: '#fff', fontWeight: '900', fontSize: 12 },
  kicker: { fontSize: 10.5, fontWeight: '800', letterSpacing: 1.2, color: R.sub },
  title: { fontSize: 22, fontWeight: '900', color: R.ink, letterSpacing: -0.3 },
  headRule: { height: 1, backgroundColor: R.grid, marginVertical: 2 },
  headMeta: { flexDirection: 'row', gap: 10 },
  metaLabel: { fontSize: 9.5, fontWeight: '800', color: R.faint, letterSpacing: 1 },
  metaValue: { fontSize: 13, fontWeight: '700', color: R.ink, ...MONO },
  headNote: { fontSize: 11.5, color: R.sub, marginTop: 2 },

  filterGrid: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderColor: R.gridStrong, borderRadius: 4, backgroundColor: R.paper, overflow: 'hidden' },
  cell: { flexBasis: '50%', flexGrow: 1, paddingHorizontal: 10, paddingVertical: 8, borderRightWidth: 1, borderBottomWidth: 1, borderColor: R.grid, gap: 2, marginRight: -1, marginBottom: -1 },
  cellSet: { backgroundColor: R.xlSoft },
  cellLabel: { fontSize: 9.5, fontWeight: '800', color: R.faint, letterSpacing: 0.9, textTransform: 'uppercase' },
  cellRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cellValue: { flex: 1, fontSize: 14, fontWeight: '700', color: R.ink },
  caret: { width: 18, height: 18, borderRadius: 3, backgroundColor: R.none, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: R.gridStrong },

  scrim: { flex: 1, backgroundColor: 'rgba(20,20,20,0.35)' },
  sheet: { backgroundColor: R.paper, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 12, paddingTop: 8 },
  grab: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: R.gridStrong, marginBottom: 8 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6, paddingBottom: 8 },
  sheetTitle: { fontSize: 17, fontWeight: '900', color: R.ink },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: R.gridStrong, borderRadius: 8, paddingHorizontal: 10, marginBottom: 6 },
  searchInput: { flex: 1, paddingVertical: 9, fontSize: 14, color: R.ink },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: R.grid },
  optOn: { backgroundColor: R.xlSoft },
  optText: { flex: 1, fontSize: 15, fontWeight: '600', color: R.ink },
  optHint: { fontSize: 12, fontWeight: '700', color: R.faint, ...MONO },
  optEmpty: { textAlign: 'center', color: R.sub, padding: 20 },

  stack: { flexDirection: 'row', height: 12, borderRadius: 3, overflow: 'hidden', backgroundColor: R.none, gap: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 9, height: 9, borderRadius: 2 },
  legendText: { fontSize: 12, color: R.sub, ...MONO },

  truck: { borderRadius: 5, backgroundColor: R.none, borderWidth: 1, borderColor: R.grid, alignItems: 'center', justifyContent: 'center' },
  who: { flexDirection: 'row', alignItems: 'center', gap: 7, minWidth: 0 },
  barCell: { alignSelf: 'stretch', justifyContent: 'center', minHeight: 20 },
  barFill: { position: 'absolute', left: 0, top: 1, bottom: 1, borderRadius: 2, opacity: 0.22 },

  sheetBox: { backgroundColor: R.paper, borderWidth: 1, borderColor: R.gridStrong, borderRadius: 4, overflow: 'hidden' },
  sheetEmpty: { padding: 24, textAlign: 'center', color: R.sub, fontWeight: '600' },
  frozen: { borderRightWidth: 2, borderRightColor: R.gridStrong, backgroundColor: R.paper, zIndex: 1 },
  letterRow: { flexDirection: 'row', height: 18, backgroundColor: R.rowNo, borderBottomWidth: 1, borderBottomColor: R.grid },
  corner: { width: 28, borderRightWidth: 1, borderRightColor: R.grid },
  letter: { alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderRightColor: R.grid },
  letterText: { fontSize: 9.5, fontWeight: '700', color: R.faint },
  headRow: { flexDirection: 'row', height: 30, backgroundColor: R.head, borderBottomWidth: 1, borderBottomColor: R.gridStrong },
  rowNoHead: { width: 28, backgroundColor: R.rowNo, borderRightWidth: 1, borderRightColor: R.grid },
  th: { justifyContent: 'center', paddingHorizontal: 8, borderRightWidth: 1, borderRightColor: R.grid },
  thText: { fontSize: 10.5, fontWeight: '900', color: R.ink, letterSpacing: 0.3, textTransform: 'uppercase' },
  tr: { flexDirection: 'row', height: 40, borderBottomWidth: 1, borderBottomColor: R.grid },
  rowNo: { width: 28, backgroundColor: R.rowNo, alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderRightColor: R.grid },
  rowNoText: { fontSize: 10.5, fontWeight: '700', color: R.faint, ...MONO },
  td: { justifyContent: 'center', paddingHorizontal: 8, borderRightWidth: 1, borderRightColor: R.grid },
  cellText: { fontSize: 12.5, color: R.ink, fontWeight: '600' },
  footRow: { backgroundColor: R.head, borderTopWidth: 2, borderTopColor: R.ink, borderBottomWidth: 0 },
  footNo: { backgroundColor: R.head },
  footText: { fontSize: 12.5, fontWeight: '900', color: R.ink, ...MONO },

  tabs: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, paddingRight: 12 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: R.rowNo, borderWidth: 1, borderColor: R.grid, borderTopWidth: 0, borderBottomLeftRadius: 6, borderBottomRightRadius: 6 },
  tabOn: { backgroundColor: R.paper, borderColor: R.gridStrong, borderBottomWidth: 3, borderBottomColor: R.xl, paddingBottom: 6 },
  tabText: { fontSize: 13, fontWeight: '700', color: R.sub },
  tabTextOn: { color: R.xl, fontWeight: '900' },
  tabCount: { fontSize: 11, fontWeight: '800', color: R.faint, ...MONO },

  xmark: { backgroundColor: R.xl, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 4, overflow: 'hidden' },
  xfold: { position: 'absolute', top: 0, right: 0, width: 10, height: 10, backgroundColor: '#5FA97F', borderBottomLeftRadius: 3 },
  xmarkText: { color: '#fff', fontWeight: '900', letterSpacing: 0.4 },
});
