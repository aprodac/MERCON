/** Reports hub: this month's profit at a glance, with a way straight into each list. */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Building2, ChevronRight, Package, Route as RouteIcon, Truck, UserRound } from 'lucide-react-native';
import { C } from '../costs/formUi';
import { rangeOf } from '../finance/reports/finReportUi';
import { tap } from '../trips/create/components/ui';
import { profitApi } from './profitApi';
import { BAD, Delta, GOOD, WARN, periodText, sar } from './profitUi';

const LISTS = [
  { tab: 'customers', label: 'Customers', icon: Building2 }, { tab: 'trucks', label: 'Trucks', icon: Truck }, { tab: 'trips', label: 'Trips', icon: Package },
  { tab: 'routes', label: 'Routes', icon: RouteIcon }, { tab: 'drivers', label: 'Drivers', icon: UserRound },
] as const;

export function ProfitCard() {
  const router = useRouter();
  const r = rangeOf('month');
  const q = useQuery({ queryKey: ['profit', 'overview', r.from, r.to], queryFn: () => profitApi.overview(r), staleTime: 5 * 60_000, retry: false });
  // Finance switched off or not allowed here: no card rather than an error on the hub.
  if (q.isError) return null;
  const m = q.data?.summary;
  const noCosts = m != null && m.revenue > 0 && m.revenue - m.after_all_costs <= 0;
  return (
    <View style={st.card}>
      <TouchableOpacity activeOpacity={0.75} onPress={() => { tap(); router.push('/profit'); }} accessibilityRole="button" accessibilityLabel="Open profit">
        <View style={st.head}><Text style={st.kicker}>{noCosts ? 'Billed this month' : 'Profit this month'}</Text><ChevronRight size={17} color={C.faint} /></View>
        <View style={st.main}>
          <Text style={[st.big, { color: !m || noCosts ? C.ink : m.after_all_costs < 0 ? BAD : GOOD }]} numberOfLines={1} adjustsFontSizeToFit>{m ? sar(noCosts ? m.revenue : m.after_all_costs) : 'SAR …'}</Text>
          {q.data && !noCosts ? <Delta now={m!.after_all_costs} before={q.data.previous?.after_all_costs ?? null} against={periodText(q.data.compared_with)} /> : null}
        </View>
        {noCosts ? <Text style={st.warn}>No costs entered yet</Text> : q.data?.actions.length ? <Text style={st.warn}>{`${q.data.actions.length} thing${q.data.actions.length === 1 ? '' : 's'} to look at`}</Text> : null}
      </TouchableOpacity>
      <View style={st.lists}>
        {LISTS.map((l) => (
          <TouchableOpacity key={l.tab} style={st.list} activeOpacity={0.7} onPress={() => { tap(); router.push({ pathname: '/profit', params: { tab: l.tab } }); }} accessibilityRole="button" accessibilityLabel={`Profit by ${l.label}`}>
            <View style={st.icon}><l.icon size={19} color={C.ink} strokeWidth={2.1} /></View>
            <Text style={st.label} numberOfLines={1}>{l.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 16, gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kicker: { fontSize: 13, fontWeight: '600', color: C.sub },
  main: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 6, marginTop: 2 },
  big: { fontSize: 30, fontWeight: '800', letterSpacing: -0.6 },
  warn: { fontSize: 13, fontWeight: '700', color: WARN, marginTop: 6 },
  lists: { flexDirection: 'row', justifyContent: 'space-between' },
  list: { flex: 1, alignItems: 'center', gap: 5 },
  icon: { width: 46, height: 46, borderRadius: 15, backgroundColor: '#F1F1F3', alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 12, fontWeight: '600', color: C.ink },
});
