/**
 * Home "Orders" for orders-first companies (business pack Multi-service / Equipment with job orders
 * on — lib/experience.ts), right under "Needs you". Four tiles, each opening Orders on its tab:
 * Open · Need attention · Drafts · Open value (+ margin). Same list query and sums as the Orders
 * screen (ordersApi.summarize), so the numbers always agree. Same cues as the web's strip:
 * attention is amber when something waits, a green ✓ when nothing does. No borders.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Check, ClipboardList, FilePen, Wallet, type LucideIcon } from 'lucide-react-native';
import { tone as TONES } from '@/ui/tokens';
import { SkeletonBlock } from '@mercon/mobile-shared/ui';
import { ordersApi, ORDERS_LIST_KEY, summarize } from '../../orders/ordersApi';
import { INK, MUTED, tap } from '../../notifications/components/parts';
import { SectionHead } from './SectionHead';

/** "25,800" — the tile's label carries "SAR" so the number and margin fit half the screen. */
const amount = (n: number) => Math.round(n).toLocaleString('en-US');

function Tile({ icon: Icon, label, value, sub, cue = 'plain', onPress }: {
  icon: LucideIcon; label: string; value: string; sub?: string | null; cue?: 'plain' | 'warn' | 'good'; onPress: () => void;
}) {
  const warn = cue === 'warn';
  return (
    <Pressable onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`${label} ${value}${sub ? ` ${sub}` : ''}`}
      style={({ pressed }) => [s.tile, warn && { backgroundColor: TONES.amber.bg }, pressed && s.pressed]}>
      <View style={[s.icon, warn && { backgroundColor: '#FFFFFF' }]}>
        <Icon size={16} color={warn ? TONES.amber.dot : MUTED} strokeWidth={2.3} />
        {cue === 'good' ? <View style={s.tick}><Check size={9} color="#FFFFFF" strokeWidth={3.6} /></View> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.label, warn && { color: TONES.amber.fg }]} numberOfLines={1}>{label}</Text>
        <Text style={s.value} numberOfLines={1}>
          {value}{sub ? <Text style={s.sub}>{`  ${sub}`}</Text> : null}
        </Text>
      </View>
    </Pressable>
  );
}

export function OrdersStrip({ onOpen }: { onOpen: (tab?: 'attention' | 'Draft') => void }) {
  const q = useQuery({ queryKey: ORDERS_LIST_KEY, queryFn: () => ordersApi.list(), staleTime: 30_000 });
  const sum = q.data ? summarize(q.data.rows) : null;

  return (
    <View style={{ gap: 10 }}>
      <SectionHead title="Orders" icon={ClipboardList} tone="violet" count={sum?.open ?? null} link="All" onLink={() => onOpen()} />
      {q.isLoading ? (
        <View style={s.grid}>{[0, 1, 2, 3].map((i) => <View key={i} style={s.cell}><SkeletonBlock height={64} radius={16} /></View>)}</View>
      ) : q.isError || !sum ? null : (
        <View style={s.grid}>
          <View style={s.cell}><Tile icon={ClipboardList} label="Open" value={String(sum.open)} onPress={() => onOpen()} /></View>
          <View style={s.cell}>
            <Tile icon={AlertTriangle} label="Need attention" value={String(sum.attention)} cue={sum.attention > 0 ? 'warn' : 'good'} onPress={() => onOpen('attention')} />
          </View>
          <View style={s.cell}><Tile icon={FilePen} label="Drafts" value={String(sum.drafts)} onPress={() => onOpen('Draft')} /></View>
          <View style={s.cell}>
            <Tile icon={Wallet} label="Open value · SAR" value={amount(sum.openValue)} sub={sum.marginPct != null ? `${sum.marginPct}%` : null} onPress={() => onOpen()} />
          </View>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  cell: { width: '50%', padding: 4 },
  tile: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 16, backgroundColor: '#FFFFFF' },
  pressed: { opacity: 0.75, transform: [{ scale: 0.985 }] },
  icon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F1F3' },
  tick: { position: 'absolute', right: -3, top: -3, width: 15, height: 15, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: TONES.green.dot },
  label: { fontSize: 11.5, fontWeight: '700', color: MUTED },
  value: { fontSize: 17, fontWeight: '800', color: INK, marginTop: 1, fontVariant: ['tabular-nums'] },
  sub: { fontSize: 12, fontWeight: '700', color: MUTED },
});
