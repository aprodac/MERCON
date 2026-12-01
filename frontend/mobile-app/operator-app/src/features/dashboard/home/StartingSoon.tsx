/**
 * Home: "Starting soon" — trips loading in the next 2 hours that haven't started (owner, 22 Nov).
 * One row each: loading time + "in 25 min", the driver's face with the customer's logo, trip and
 * route, the truck. Tap → the trip. Hidden when nothing starts soon. Rule: startingSoon.ts.
 */
import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronRight, Hourglass } from 'lucide-react-native';
import type { LiveUnit } from '../../../lib/operator';
import { color, tone } from '@/ui/tokens';
import { CompanyAvatar, initialsOf, niceName } from '../../trips/create/components/ui';
import { DriverAvatar } from '../../drivers/components/DriverAvatar';
import { tap } from '../../notifications/components/parts';
import { SectionHead } from './SectionHead';
import { inText, startingSoon } from './startingSoon';

const SHOWN = 5;

export function StartingSoon({ units, tz, now, onOpenTrip, onAll, title = 'Starting soon' }: {
  units: LiveUnit[]; tz: string; now: number; onOpenTrip: (id: string) => void; onAll: () => void;
  /** The heading, per kind of company (packExperience().words). */
  title?: string;
}) {
  const soon = useMemo(() => startingSoon(units, now), [units, now]);
  if (!soon.length) return null;
  const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });

  return (
    <View style={{ gap: 10 }}>
      <SectionHead title={title} icon={Hourglass} tone="sky" count={soon.length} link={soon.length > SHOWN ? 'Schedule' : undefined} onLink={onAll} />
      <View style={s.card}>
        {soon.slice(0, SHOWN).map((x, i) => {
          const u = x.unit;
          const t = u.trip!;
          const stops = t.stops;
          const route = stops.length >= 2 ? `${niceName(stops[0].name ?? '')} → ${niceName(stops[stops.length - 1].name ?? '')}` : niceName(t.customer_name) || '—';
          const name = u.driver ? niceName(u.driver.name) : '';
          const near = x.inMin <= 30;
          return (
            <TouchableOpacity key={x.tripId} style={[s.row, i > 0 && s.line]} onPress={() => { tap(); onOpenTrip(x.tripId); }}
              accessibilityRole="button" accessibilityLabel={`${t.ref_id ?? 'Trip'} loads ${inText(x.inMin)}`}>
              <View style={[s.time, near && { backgroundColor: tone.sky.dot }]}>
                <Text style={[s.timeText, near && { color: '#fff' }]}>{hhmm.format(new Date(x.at))}</Text>
                <Text style={[s.inText, near && { color: 'rgba(255,255,255,0.85)' }]}>{inText(x.inMin)}</Text>
              </View>
              <View>
                <DriverAvatar initials={u.driver ? initialsOf(name) : '?'} avatarUrl={u.driver?.avatar_url} size={38} />
                <View style={s.badge}><CompanyAvatar name={t.customer_name} url={t.customer_logo_url} size={18} /></View>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.route} numberOfLines={1}>{route}</Text>
                <Text style={s.sub} numberOfLines={1}>{[t.ref_id, u.vehicle?.plate_number, name || 'No driver'].filter(Boolean).join(' · ')}</Text>
              </View>
              <ChevronRight size={16} color={color.faint} />
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: color.surface, borderRadius: 22, borderWidth: 1, borderColor: color.line, paddingHorizontal: 14, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 10 },
  line: { borderTopWidth: 1, borderTopColor: color.hair },
  time: { width: 64, paddingVertical: 6, borderRadius: 12, alignItems: 'center', backgroundColor: tone.sky.bg },
  timeText: { fontSize: 15, fontWeight: '800', color: tone.sky.fg, fontVariant: ['tabular-nums'] },
  inText: { fontSize: 10.5, fontWeight: '700', color: tone.sky.fg, marginTop: 1 },
  badge: { position: 'absolute', right: -5, bottom: -4, borderRadius: 11, borderWidth: 2, borderColor: color.surface, backgroundColor: color.surface },
  route: { fontSize: 14, fontWeight: '700', color: color.ink },
  sub: { fontSize: 12, color: color.muted, marginTop: 1 },
});
