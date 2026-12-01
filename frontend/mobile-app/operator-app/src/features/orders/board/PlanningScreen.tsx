/**
 * Route: /planning (module job-orders) — the planning board on the phone (Multi-service round 2,
 * phase 4), one day at a time: a strip of the next 7 days (a red dot on a day with a clash), then
 * Trucks · Drivers · Machines · Workers · Crews to name. Each row is who or what, with that day's
 * bookings (red when booked twice); the free ones fold into one line per group ("4 free: …") so a
 * free truck or worker for tomorrow is a glance. A booking opens its order or trip. Same data and
 * clash rules as the web's Planning board (GET /job-orders/board).
 */
import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarDays, Construction, HardHat, Truck, UserPlus, Users, type LucideIcon } from 'lucide-react-native';
import type { BoardBlock, BoardGroup, PlanningBoard } from '@mercon/shared-types';
import { api } from '@mercon/mobile-shared/lib/api';
import { AppTopBar } from '@/components/AppTopBar';
import { FilterChips } from '@/components/FilterChips';
import { Card, EmptyState, SectionLabel, Stat, Tag, color, tone } from '@/ui';
import { SkeletonRows, tap } from '../../trips/create/components/ui';

const GROUP_ICON: Record<BoardGroup['key'], LucideIcon> = { trucks: Truck, drivers: Users, machines: Construction, workers: HardHat, crews: UserPlus };
const dayShort = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
const dayNum = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDate();

export default function PlanningScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const q = useQuery({ queryKey: ['job-orders', 'board', 'week'], queryFn: () => api.get('/job-orders/board').then((r) => r.data as PlanningBoard), refetchInterval: 60_000 });
  const b = q.data;
  const [picked, setPicked] = useState<string | null>(null);
  const [group, setGroup] = useState<BoardGroup['key'] | 'all'>('all');
  const day = picked ?? b?.summary.free_on ?? b?.today ?? '';
  const clashDays = useMemo(() => new Set((b?.groups ?? []).flatMap((g) => g.rows.flatMap((r) => r.blocks.flatMap((x) => x.clash_days)))), [b]);
  const groups = (b?.groups ?? []).filter((g) => group === 'all' || g.key === group);
  const open = (x: BoardBlock) => { tap(); if (x.order_id) router.push({ pathname: '/order-details', params: { id: x.order_id } } as any); else if (x.trip_id) router.push({ pathname: '/trip-details', params: { id: x.trip_id } } as any); };
  // A booking's start time on the day it starts (in the company's time zone), else none.
  const timeOf = (x: BoardBlock) => {
    if (!x.start || !b) return null;
    const at = new Date(x.start);
    return at.toLocaleDateString('en-CA', { timeZone: b.tz }) === day ? at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: b.tz }) : null;
  };

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Planning" />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
        {q.isLoading ? <SkeletonRows rows={5} height={64} />
          : q.isError || !b ? <EmptyState icon={CalendarDays} tone="red" title="Couldn’t load the board" text={(q.error as Error)?.message} action="Try again" onAction={() => q.refetch()} />
            : (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.days}>
                  {b.days.map((d) => {
                    const on = d === day;
                    return (
                      <Pressable key={d} onPress={() => { tap(); setPicked(d); }} style={[s.day, on && s.dayOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}
                        accessibilityLabel={`${dayShort(d)} ${dayNum(d)}${clashDays.has(d) ? ', has clashes' : ''}`}>
                        <Text style={[s.dayW, on && { color: '#fff' }]}>{d === b.today ? 'Today' : dayShort(d)}</Text>
                        <Text style={[s.dayN, on && { color: '#fff' }]}>{dayNum(d)}</Text>
                        {clashDays.has(d) ? <View style={s.clashDot} /> : null}
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <Card style={s.stats}>
                  {b.trips_on ? <Stat value={countFree(b, 'trucks', day)} label="Trucks free" tone="blue" /> : null}
                  <Stat value={countFree(b, 'workers', day)} label="Workers free" tone="violet" />
                  <Stat value={countClash(b, day)} label="Booked twice" tone={countClash(b, day) ? 'red' : undefined} />
                </Card>
                <FilterChips<BoardGroup['key'] | 'all'> value={group} onChange={setGroup}
                  items={[{ key: 'all', label: 'All' }, ...b.groups.map((g) => ({ key: g.key, label: g.title, count: g.rows.filter((r) => r.blocks.some((x) => x.days.includes(day))).length }))]} />

                {groups.map((g) => {
                  const busy = g.rows.filter((r) => r.blocks.some((x) => x.days.includes(day)));
                  const free = g.rows.filter((r) => !r.blocks.some((x) => x.days.includes(day)));
                  if (!busy.length && (!free.length || g.key === 'crews')) return null;
                  const Icon = GROUP_ICON[g.key];
                  return (
                    <View key={g.key} style={{ gap: 8 }}>
                      <SectionLabel title={g.title} count={busy.length} />
                      {busy.length ? (
                        <Card padded={false}>
                          {busy.map((r, i) => {
                            const here = r.blocks.filter((x) => x.days.includes(day));
                            const clash = here.some((x) => x.clash_days.includes(day));
                            return (
                              <View key={r.id} style={[s.row, i > 0 && s.sep, clash && { borderLeftWidth: 4, borderLeftColor: tone.red.dot }]}>
                                <View style={[s.icon, { backgroundColor: clash ? tone.red.bg : color.fill }]}><Icon size={16} color={clash ? tone.red.fg : color.muted} /></View>
                                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                                  <Text style={s.label} numberOfLines={1}>{r.label}{r.sub ? <Text style={s.sub}>{`  ${r.sub}`}</Text> : null}</Text>
                                  {here.map((x) => (
                                    <Pressable key={x.id} onPress={() => open(x)} accessibilityRole="button" style={({ pressed }) => [pressed && { opacity: 0.7 }]}>
                                      <Tag tone={x.clash_days.includes(day) ? 'red' : x.kind === 'trip' ? 'blue' : 'violet'} icon={x.clash_days.includes(day) ? AlertTriangle : x.kind === 'trip' ? Truck : HardHat}
                                        text={`${timeOf(x) ? `${timeOf(x)} ` : ''}${x.ref}${x.title ? ` · ${x.title}` : ''}`} />
                                    </Pressable>
                                  ))}
                                </View>
                              </View>
                            );
                          })}
                        </Card>
                      ) : null}
                      {free.length && g.key !== 'crews' ? (
                        <View style={s.free}>
                          <Text style={s.freeText} numberOfLines={3}>{`${free.length} free: ${free.map((r) => r.label).join(', ')}`}</Text>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </>
            )}
      </ScrollView>
    </SafeAreaView>
  );
}

const countFree = (b: PlanningBoard, key: BoardGroup['key'], day: string) => (b.groups.find((g) => g.key === key)?.rows ?? []).filter((r) => !r.blocks.some((x) => x.days.includes(day))).length;
const countClash = (b: PlanningBoard, day: string) => b.groups.reduce((a, g) => a + g.rows.filter((r) => r.blocks.some((x) => x.clash_days.includes(day))).length, 0);

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.page },
  body: { paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  days: { gap: 6, paddingVertical: 2 },
  day: { width: 52, height: 62, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', gap: 2 },
  dayOn: { backgroundColor: color.ink },
  dayW: { fontSize: 11.5, fontWeight: '700', color: color.muted },
  dayN: { fontSize: 18, fontWeight: '800', color: color.ink },
  clashDot: { position: 'absolute', top: 6, right: 8, width: 7, height: 7, borderRadius: 4, backgroundColor: tone.red.dot },
  stats: { flexDirection: 'row', gap: 8, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  icon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 15, fontWeight: '800', color: color.ink },
  sub: { fontSize: 12.5, fontWeight: '500', color: color.muted },
  free: { backgroundColor: tone.green.bg, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  freeText: { fontSize: 13, fontWeight: '600', color: tone.green.fg },
});
