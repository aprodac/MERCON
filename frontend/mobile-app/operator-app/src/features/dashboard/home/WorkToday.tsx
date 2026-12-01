/**
 * Home "Working today" for orders-first companies (Multi-service, Equipment — packExperience().home
 * 'work'): the machines and crews of job orders, not the trucks (those stay in "Trucks on the
 * road"). Groups, most urgent first: Not started (planned start passed), On site now, Starting
 * today, Tomorrow. One row each: start time, the service's icon, what and which, order and
 * customer, the crew (lead first; double-booked amber, Iqama expired red), a partner tag and the
 * timesheet days waiting for a signature. Tap → the order. GET /job-orders/work (today, tomorrow).
 */
import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, Crown, HardHat, Handshake, PenLine, ShieldAlert } from 'lucide-react-native';
import { workLook, type WorkBoardItem } from '@mercon/shared-types';
import { SkeletonBlock } from '@mercon/mobile-shared/ui';
import { StatusPill, Tag, color } from '@/ui';
import { CUE_TONE } from '../../workers/workerBits';
import { ServiceDot } from '../../orders/orderBits';
import { ordersApi } from '../../orders/ordersApi';
import { tap } from '../../notifications/components/parts';
import { SectionHead } from './SectionHead';

export const WORK_TODAY_KEY = ['job-orders', 'work', 'home'] as const;
const SHOWN = 6;

type Group = 'late' | 'onsite' | 'today' | 'tomorrow';
const GROUP_TITLE: Record<Group, string> = { late: 'Not started', onsite: 'On site now', today: 'Starting today', tomorrow: 'Tomorrow' };

function groupOf(w: WorkBoardItem, today: string): Group | null {
  if (w.status === 'InProgress') return 'onsite';
  if (w.status !== 'Planned') return null;
  if (w.late) return 'late';
  if (w.days[0] === today) return 'today';
  if (w.days[0] && w.days[0] > today) return 'tomorrow';
  return null;
}

export function WorkToday({ tz, title, onOpenOrder, onAll }: {
  tz: string; title: string; onOpenOrder: (orderId: string) => void; onAll: () => void;
}) {
  const q = useQuery({ queryKey: WORK_TODAY_KEY, queryFn: () => ordersApi.workBoard(), refetchInterval: 60_000 });
  const rows = useMemo(() => {
    if (!q.data) return [];
    const order: Group[] = ['late', 'onsite', 'today', 'tomorrow'];
    return q.data.data
      .map((w) => ({ w, g: groupOf(w, q.data!.today) }))
      .filter((x): x is { w: WorkBoardItem; g: Group } => !!x.g)
      .sort((a, b) => order.indexOf(a.g) - order.indexOf(b.g) || (a.w.planned_start ?? '').localeCompare(b.w.planned_start ?? ''));
  }, [q.data]);
  const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });
  const onSite = rows.filter((r) => r.g === 'onsite').length;

  if (q.isError) return null;
  return (
    <View style={{ gap: 10 }}>
      <SectionHead title={title} icon={HardHat} tone="violet" count={onSite || null} link={rows.length > SHOWN ? `All ${rows.length}` : 'Orders'} onLink={onAll} />
      {q.isLoading ? <SkeletonBlock height={140} radius={16} />
        : !rows.length ? (
          <View style={s.card}><Text style={s.empty}>No machines or crews on site today or tomorrow.</Text></View>
        ) : (
          <View style={s.card}>
            {rows.slice(0, SHOWN).map(({ w, g }, i) => {
              const showHead = i === 0 || rows[i - 1].g !== g;
              const start = w.actual_start ?? w.planned_start;
              const look = workLook(w.status, w.late);
              const missing = w.service === 'Manpower' ? Math.max(0, w.headcount - w.crew.length) : 0;
              return (
                <View key={w.id}>
                  {showHead ? <Text style={[s.group, i > 0 && { marginTop: 6 }, g === 'late' && { color: '#8A5200' }]}>{GROUP_TITLE[g]}</Text> : null}
                  <TouchableOpacity style={[s.row, !showHead && s.line]} onPress={() => { tap(); onOpenOrder(w.order.id); }} accessibilityRole="button"
                    accessibilityLabel={`${w.what} ${w.work_no}, ${w.order.ref_id ?? 'order'}, ${look.label}`}>
                    <View style={s.time}>
                      <Text style={s.timeText}>{start ? hhmm.format(new Date(start)) : '—'}</Text>
                      <ServiceDot service={w.service} size={22} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                      <View style={s.titleRow}>
                        <Text style={s.title} numberOfLines={1}>{`${w.what}${w.resource_label ? ` · ${w.resource_label}` : ` ${w.work_no}`}`}</Text>
                        <StatusPill label={look.label} tone={CUE_TONE[look.cue]} size="sm" />
                      </View>
                      <Text style={s.sub} numberOfLines={1}>{[w.order.ref_id, w.order.customer, w.site_name].filter(Boolean).join(' · ')}</Text>
                      <View style={s.tags}>
                        {w.crew.slice(0, 3).map((c) => (
                          <Tag key={c.id} text={c.name.split(' ')[0]}
                            tone={c.iqama_status === 'expired' ? 'red' : c.clash ? 'amber' : w.partner ? 'violet' : 'gray'}
                            icon={c.iqama_status === 'expired' ? ShieldAlert : c.clash ? AlertTriangle : c.is_lead ? Crown : undefined} />
                        ))}
                        {w.crew.length > 3 ? <Tag text={`+${w.crew.length - 3}`} /> : null}
                        {missing ? <Tag tone="amber" text={`${missing} to name`} /> : null}
                        {w.partner ? <Tag tone="violet" icon={Handshake} text={w.partner} /> : null}
                        {w.days_to_sign ? <Tag tone="amber" icon={PenLine} text={`${w.days_to_sign} to sign`} /> : null}
                      </View>
                    </View>
                    <ChevronRight size={16} color={color.faint} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 },
  empty: { fontSize: 14, color: color.muted, paddingVertical: 8 },
  group: { fontSize: 11.5, fontWeight: '800', color: color.muted, letterSpacing: 0.5, textTransform: 'uppercase', paddingTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  time: { width: 46, alignItems: 'center', gap: 4 },
  timeText: { fontSize: 13, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flexShrink: 1, fontSize: 15, fontWeight: '800', color: color.ink },
  sub: { fontSize: 12.5, color: color.muted },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
});
