/**
 * Charts for the financial reports (react-native-svg), drawn to the data-viz method:
 * thin marks, 4px rounded data ends, a 2px surface gap between parts, labels in ink colours
 * (never the series colour), one axis, colour by the job it does. Tap a mark to read its
 * exact figure (the phone's stand-in for hover).
 *
 *   Waterfall      — a start, steps up / down, and a total (P&L, cash flow, VAT)
 *   SegmentedBar   — one whole split into ≤ 6 parts (where the costs went, ageing buckets)
 *   ThinSegments   — the same split, 8px, no text, inside a list row
 *   RankedBars     — parts compared with each other, largest first, one hue
 *   MonthColumns   — one value per month around a zero line (profit / loss)
 *   BalanceColumns — what we own against what we owe + equity, side by side
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { C } from '../../costs/formUi';
import { tap } from '../../trips/create/components/ui';

/* ───────── Palette (reference categorical order, validated adjacent-pair safe) ───────── */
export const SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#6250d6'] as const;
export const OTHER = '#B4B2AC';
/** Revenue / money in, costs / money out, and the result. */
export const INK_UP = '#2a78d6';
export const INK_DOWN = '#eb6834';
/** The bottom line (profit, end cash, VAT to pay) in brand charcoal; a loss in red. */
export const RESULT_GOOD = '#3E3C3D';
export const RESULT_BAD = '#e34948';
/** Lateness, ordinal: one orange ramp, light (not due) to dark (90+ days). Validated --ordinal. */
export const AGE = ['#f09a6a', '#e57a45', '#cf5a24', '#a8441a', '#7a2f10'] as const;
const GRID = '#E7E6E2';

/* ───────── Numbers ───────── */
export const whole = (n: number) => Math.round(n).toLocaleString('en-US');
export const compact = (n: number) => {
  const a = Math.abs(n);
  const s = n < 0 ? '−' : '';
  if (a >= 1_000_000) return `${s}${(a / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 1)}M`;
  if (a >= 1000) return `${s}${(a / 1000).toFixed(a >= 100_000 ? 0 : 1).replace(/\.0$/, '')}k`;
  return `${s}${Math.round(a)}`;
};

function useWidth(): [number, (e: { nativeEvent: { layout: { width: number } } }) => void] {
  const [w, setW] = useState(0);
  return [w, (e) => { const nw = Math.round(e.nativeEvent.layout.width); if (nw !== w) setW(nw); }];
}

/** The line under a chart that reads out the tapped mark. */
function Readout({ text, hint }: { text: string | null; hint: string }) {
  return <Text style={[s.readout, !text && s.readoutHint]} numberOfLines={1}>{text ?? hint}</Text>;
}

/** Path of a bar with 4px rounded corners on one end only (the data end); the baseline end stays square. */
function barPath(x: number, y: number, w: number, h: number, roundTop: boolean, r = 4) {
  const rr = Math.min(r, w / 2, h);
  if (h <= 0 || w <= 0) return '';
  if (roundTop) {
    return `M${x},${y + h} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${y + h} Z`;
  }
  return `M${x},${y} L${x + w},${y} L${x + w},${y + h - rr} Q${x + w},${y + h} ${x + w - rr},${y + h} L${x + rr},${y + h} Q${x},${y + h} ${x},${y + h - rr} Z`;
}

/* ───────── Waterfall ───────── */

export interface Step { label: string; value: number; kind: 'start' | 'delta' | 'total' }

/**
 * Columns that walk from a start to a total: a start / total column stands on zero; a delta
 * floats from the running total. Up steps in INK_UP, down steps in INK_DOWN, the total in the
 * result colour (good or bad). Thin connector lines join the steps.
 */
export function Waterfall({ steps, height = 190, hint = 'Tap a column for its amount' }: { steps: Step[]; height?: number; hint?: string }) {
  const [width, onLayout] = useWidth();
  const [sel, setSel] = useState<number | null>(null);
  // Running total: a delta floats from where the previous step ended; a start / total stands on zero.
  const bars: (Step & { from: number; to: number })[] = [];
  for (const st of steps) {
    const prev = bars.length ? bars[bars.length - 1].to : 0;
    bars.push(st.kind === 'delta' ? { ...st, from: prev, to: prev + st.value } : { ...st, from: 0, to: st.value });
  }
  const lo = Math.min(0, ...bars.map((b) => Math.min(b.from, b.to)));
  const hi = Math.max(0, ...bars.map((b) => Math.max(b.from, b.to)));
  const top = 18;
  const bottom = 34;
  const plotH = height - top - bottom;
  const y = (v: number) => top + (hi === lo ? plotH : ((hi - v) / (hi - lo)) * plotH);
  const n = bars.length;
  const slot = width / Math.max(1, n);
  const bw = Math.min(46, slot * 0.62);
  const color = (b: (typeof bars)[number]) => (b.kind === 'delta' ? (b.value >= 0 ? INK_UP : INK_DOWN) : b.kind === 'total' ? (b.to >= 0 ? RESULT_GOOD : RESULT_BAD) : INK_UP);
  const picked = sel != null ? bars[sel] : null;
  return (
    <View onLayout={onLayout}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          <Line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="#C9C7C1" strokeWidth={1} />
          {bars.map((b, i) => {
            const x = i * slot + (slot - bw) / 2;
            const y1 = y(Math.max(b.from, b.to));
            const y2 = y(Math.min(b.from, b.to));
            const up = b.to >= b.from;
            const dim = sel != null && sel !== i;
            return (
              <React.Fragment key={i}>
                {i < n - 1 ? <Line x1={x + bw} x2={(i + 1) * slot + (slot - bw) / 2} y1={y(b.to)} y2={y(b.to)} stroke="#A9A79F" strokeWidth={1} strokeDasharray="3,3" /> : null}
                <Path d={barPath(x, y1, bw, Math.max(2, y2 - y1), up)} fill={color(b)} opacity={dim ? 0.35 : 1} />
                <SvgText x={x + bw / 2} y={y1 - 5} fontSize={11} fontWeight="600" fill={C.ink} textAnchor="middle">
                  {b.kind === 'delta' && b.value > 0 ? '+' : ''}{compact(b.kind === 'delta' ? b.value : b.to)}
                </SvgText>
                <SvgText x={i * slot + slot / 2} y={height - 18} fontSize={11} fill={C.sub} textAnchor="middle">{short(b.label, slot)}</SvgText>
              </React.Fragment>
            );
          })}
        </Svg>
      ) : <View style={{ height }} />}
      {/* Tap targets: the whole slot, taller than the mark */}
      <View style={[StyleSheet.absoluteFill, { flexDirection: 'row', height }]}>
        {bars.map((b, i) => (
          <TouchableOpacity key={i} style={{ flex: 1 }} onPress={() => { tap(); setSel(sel === i ? null : i); }}
            accessibilityRole="button" accessibilityLabel={`${b.label}: SAR ${whole(b.kind === 'delta' ? b.value : b.to)}`} />
        ))}
      </View>
      <Readout hint={hint} text={picked ? `${picked.label} · SAR ${whole(picked.kind === 'delta' ? picked.value : picked.to)}` : null} />
    </View>
  );
}

const short = (label: string, room: number) => {
  const max = Math.max(4, Math.floor(room / 6.2));
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
};

/* ───────── Segmented bars ───────── */

export interface Part { key: string; label: string; value: number; color: string }

/** Keep the biggest parts and fold the rest into "Other" (≤ max blocks). */
export function topParts(rows: { key: string; label: string; value: number }[], max = 5): Part[] {
  const sorted = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const head: Part[] = sorted.slice(0, sorted.length > max ? max - 1 : max).map((r, i) => ({ ...r, color: SERIES[i] as string }));
  const tail = sorted.slice(head.length);
  if (tail.length) head.push({ key: 'other', label: `Other (${tail.length})`, value: tail.reduce((a, r) => a + r.value, 0), color: OTHER });
  return head;
}

/**
 * Tall segmented bar (28px): each part its own block, its share printed inside when it fits,
 * a legend of names (with amounts) under it. Tap a block or a legend row to read it.
 */
export function SegmentedBar({ parts, legend = true, hideEmpty = false }: { parts: Part[]; legend?: boolean; hideEmpty?: boolean }) {
  const [width, onLayout] = useWidth();
  const [sel, setSel] = useState<string | null>(null);
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  const visible = parts.filter((p) => p.value > 0);
  const gaps = Math.max(0, visible.length - 1) * 2;
  // Each block's left edge, worked out before drawing (blocks sit end to end with a 2px gap).
  const widths = visible.map((p) => (total ? ((width - gaps) * p.value) / total : 0));
  const lefts = widths.map((_, i) => widths.slice(0, i).reduce((a, w) => a + w + 2, 0));
  const picked = parts.find((p) => p.key === sel) ?? null;
  return (
    <View style={{ gap: 10 }}>
      <View onLayout={onLayout} style={{ height: 28 }}>
        {width > 0 && total > 0 ? (
          <Svg width={width} height={28}>
            {visible.map((p, i) => {
              const w = widths[i];
              const share = Math.round((p.value / total) * 100);
              const rx = lefts[i];
              const dim = sel != null && sel !== p.key;
              const label = `${share}%`;
              return (
                <React.Fragment key={p.key}>
                  <Rect x={rx} y={0} width={Math.max(1, w)} height={28} rx={4} fill={p.color} opacity={dim ? 0.35 : 1} />
                  {w > label.length * 7 + 10 ? (
                    <SvgText x={rx + 7} y={18.5} fontSize={11.5} fontWeight="700" fill={onColor(p.color)}>{label}</SvgText>
                  ) : null}
                </React.Fragment>
              );
            })}
          </Svg>
        ) : <View style={[s.empty28]} />}
        <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
          {visible.map((p) => (
            <TouchableOpacity key={p.key} style={{ flex: Math.max(p.value, total * 0.04) }} onPress={() => { tap(); setSel(sel === p.key ? null : p.key); }}
              accessibilityRole="button" accessibilityLabel={`${p.label}: SAR ${whole(p.value)}, ${total ? Math.round((p.value / total) * 100) : 0}%`} />
          ))}
        </View>
      </View>
      {legend ? (
        <View style={{ gap: 2 }}>
          {parts.filter((p) => !hideEmpty || p.value > 0).map((p) => {
            const on = sel === p.key;
            return (
              <TouchableOpacity key={p.key} style={[s.legendRow, on && s.legendOn]} activeOpacity={0.7} onPress={() => { tap(); setSel(on ? null : p.key); }}>
                <View style={[s.swatch, { backgroundColor: p.color }]} />
                <Text style={s.legendName} numberOfLines={1}>{p.label}</Text>
                <Text style={s.legendShare}>{total ? `${Math.round((p.value / total) * 100)}%` : ''}</Text>
                <Text style={s.legendValue}>{whole(p.value)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : picked ? <Readout hint="" text={`${picked.label} · SAR ${whole(picked.value)}`} /> : null}
    </View>
  );
}

/** White or near-black text on a block, whichever reads (YIQ). */
function onColor(hex: string) {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1F1D1E' : '#FFFFFF';
}

/** 8px segmented bar, no text — the figures sit beside it in the row. */
export function ThinSegments({ parts }: { parts: { value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  return (
    <View style={s.thin}>
      {total > 0 ? parts.filter((p) => p.value > 0).map((p, i) => <View key={i} style={{ flex: p.value, backgroundColor: p.color, borderRadius: 4 }} />) : null}
    </View>
  );
}

/* ───────── Ranked bars ───────── */

/**
 * Parts compared with each other: one hue, largest first, the bar under its name and the
 * figure on the right. Rows can open something (e.g. fold open the accounts).
 */
export function RankedBars({ rows, color = INK_UP, onPress }: {
  rows: { key: string; label: string; value: number; sub?: string | null }[];
  color?: string;
  onPress?: (key: string) => void;
}) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <View style={{ gap: 12 }}>
      {rows.map((r) => {
        const body = (
          <View style={{ gap: 5 }}>
            <View style={s.rankHead}>
              <Text style={s.rankName} numberOfLines={1}>{r.label}</Text>
              <Text style={s.rankValue}>{whole(r.value)}</Text>
            </View>
            <View style={s.rankTrack}>
              <View style={{ width: `${Math.max(1.5, (Math.abs(r.value) / max) * 100)}%`, height: 8, borderRadius: 4, backgroundColor: r.value < 0 ? RESULT_BAD : color }} />
            </View>
            {r.sub ? <Text style={s.rankSub} numberOfLines={1}>{r.sub}</Text> : null}
          </View>
        );
        return onPress ? <TouchableOpacity key={r.key} activeOpacity={0.7} onPress={() => { tap(); onPress(r.key); }}>{body}</TouchableOpacity> : <View key={r.key}>{body}</View>;
      })}
    </View>
  );
}

/* ───────── Month columns ───────── */

/** One value per month around a zero line: profit up in the result colour, a loss down in red. */
export function MonthColumns({ points, height = 150 }: { points: { label: string; value: number | null; current?: boolean }[]; height?: number }) {
  const [width, onLayout] = useWidth();
  const [sel, setSel] = useState<number | null>(null);
  const vals = points.map((p) => p.value ?? 0);
  const hi = Math.max(0, ...vals);
  const lo = Math.min(0, ...vals);
  const top = 16;
  const bottom = 22;
  const plotH = height - top - bottom;
  const y = (v: number) => top + (hi === lo ? plotH : ((hi - v) / (hi - lo)) * plotH);
  const slot = width / Math.max(1, points.length);
  const bw = Math.min(28, slot * 0.5);
  const picked = sel != null ? points[sel] : null;
  return (
    <View onLayout={onLayout}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {[hi, (hi + lo) / 2].map((g, i) => <Line key={i} x1={0} x2={width} y1={y(g)} y2={y(g)} stroke={GRID} strokeWidth={1} />)}
          <Line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="#C9C7C1" strokeWidth={1} />
          {points.map((p, i) => {
            const v = p.value ?? 0;
            const x = i * slot + (slot - bw) / 2;
            const y1 = y(Math.max(0, v));
            const h = Math.abs(y(v) - y(0));
            const dim = sel != null ? sel !== i : !p.current;
            return (
              <React.Fragment key={i}>
                {p.value ? <Path d={barPath(x, y1, bw, Math.max(2, h), v >= 0)} fill={v >= 0 ? RESULT_GOOD : RESULT_BAD} opacity={dim ? 0.45 : 1} /> : null}
                <SvgText x={i * slot + slot / 2} y={height - 5} fontSize={11} fill={p.current ? C.ink : C.sub} fontWeight={p.current ? '700' : '400'} textAnchor="middle">{p.label}</SvgText>
              </React.Fragment>
            );
          })}
        </Svg>
      ) : <View style={{ height }} />}
      <View style={[StyleSheet.absoluteFill, { flexDirection: 'row', height }]}>
        {points.map((p, i) => (
          <TouchableOpacity key={i} style={{ flex: 1 }} onPress={() => { tap(); setSel(sel === i ? null : i); }}
            accessibilityRole="button" accessibilityLabel={`${p.label}: ${p.value == null ? 'no data' : `SAR ${whole(p.value)}`}`} />
        ))}
      </View>
      <Readout hint="Tap a month for its profit" text={picked ? `${picked.label} · ${picked.value == null ? 'no data' : `${(picked.value ?? 0) < 0 ? 'loss' : 'profit'} SAR ${whole(Math.abs(picked.value ?? 0))}`}` : null} />
    </View>
  );
}

/* ───────── Balance columns ───────── */

/**
 * Two tall columns on one scale: what we own (assets) and what is owed + the owners' share
 * (liabilities + equity). Balanced books stand level. Each column is split into its groups.
 */
export function BalanceColumns({ left, right, height = 220 }: {
  left: { title: string; parts: Part[] };
  right: { title: string; parts: Part[] };
  height?: number;
}) {
  const [width, onLayout] = useWidth();
  const [sel, setSel] = useState<string | null>(null);
  const sum = (ps: Part[]) => ps.reduce((a, p) => a + Math.max(0, p.value), 0);
  const max = Math.max(1, sum(left.parts), sum(right.parts));
  const colW = Math.min(96, (width - 24) / 2 - 40);
  const plotH = height - 26;
  const all = [...left.parts, ...right.parts];
  const picked = all.find((p) => `${p.key}` === sel) ?? null;
  const column = (ps: Part[], cx: number) => {
    let yTop = 26 + plotH;
    return ps.filter((p) => p.value > 0).map((p) => {
      const h = Math.max(2, (p.value / max) * plotH - 2);
      yTop -= h + 2;
      const dim = sel != null && sel !== p.key;
      return <Rect key={p.key} x={cx - colW / 2} y={yTop + 2} width={colW} height={h} rx={4} fill={p.color} opacity={dim ? 0.35 : 1} />;
    });
  };
  const lx = width * 0.27;
  const rx = width * 0.73;
  return (
    <View onLayout={onLayout} style={{ gap: 6 }}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          <SvgText x={lx} y={14} fontSize={12} fontWeight="700" fill={C.sub} textAnchor="middle">{left.title}</SvgText>
          <SvgText x={rx} y={14} fontSize={12} fontWeight="700" fill={C.sub} textAnchor="middle">{right.title}</SvgText>
          {column(left.parts, lx)}
          {column(right.parts, rx)}
          <Line x1={8} x2={width - 8} y1={26 + plotH} y2={26 + plotH} stroke="#C9C7C1" strokeWidth={1} />
        </Svg>
      ) : <View style={{ height }} />}
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {[left.parts, right.parts].map((ps, k) => (
          <View key={k} style={{ flex: 1, gap: 2 }}>
            {ps.filter((p) => p.value > 0).slice().reverse().map((p) => (
              <TouchableOpacity key={p.key} style={[s.legendRow, sel === p.key && s.legendOn]} activeOpacity={0.7} onPress={() => { tap(); setSel(sel === p.key ? null : p.key); }}>
                <View style={[s.swatch, { backgroundColor: p.color }]} />
                <Text style={[s.legendName, { fontSize: 12.5 }]} numberOfLines={1}>{p.label}</Text>
                <Text style={[s.legendValue, { minWidth: 0, fontSize: 12.5 }]}>{compact(p.value)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ))}
      </View>
      <Readout hint="Tap a block for its amount" text={picked ? `${picked.label} · SAR ${whole(picked.value)}` : null} />
    </View>
  );
}

const s = StyleSheet.create({
  readout: { fontSize: 12.5, fontWeight: '600', color: C.ink, textAlign: 'center', marginTop: 2 },
  readoutHint: { color: C.faint, fontWeight: '500' },
  empty28: { height: 28, borderRadius: 4, backgroundColor: '#F1F0EC' },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 6, paddingHorizontal: 6, borderRadius: 8 },
  legendOn: { backgroundColor: '#F4F3EF' },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  legendName: { flex: 1, fontSize: 13.5, color: C.ink },
  legendShare: { fontSize: 12.5, color: C.sub, width: 38, textAlign: 'right', fontVariant: ['tabular-nums'] },
  legendValue: { fontSize: 13.5, fontWeight: '700', color: C.ink, minWidth: 78, textAlign: 'right', fontVariant: ['tabular-nums'] },
  thin: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: '#F1F0EC', gap: 2 },
  rankHead: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  rankName: { flex: 1, fontSize: 14, color: C.ink },
  rankValue: { fontSize: 14, fontWeight: '700', color: C.ink, fontVariant: ['tabular-nums'] },
  rankTrack: { height: 8, borderRadius: 4, backgroundColor: '#F1F0EC', overflow: 'hidden' },
  rankSub: { fontSize: 12, color: C.sub },
});
