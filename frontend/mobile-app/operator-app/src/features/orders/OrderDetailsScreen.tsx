/**
 * Route: /order-details?id= — one job order: who asked, its services and the trips running
 * them, with price, cost and margin. A draft can be confirmed here (creates its trips); a
 * confirmed order whose trips failed to create can create the missing ones. Tap a trip to open it.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight, RefreshCw } from 'lucide-react-native';
import { formatDay, formatDayTime } from '@mercon/mobile-shared/lib/dates';
import { tap } from '../trips/create/components/ui';
import { C, FormHeader } from '../costs/formUi';
import { BigButton, Card, Heading, InfoRow, MONO, Tag, money, shadow } from '../finance/financeUi';
import { ordersApi, STATUS_TEXT, STATUS_TONE, type OrderLine, type OrderTrip } from './ordersApi';

const TRIP_TONE: Record<string, 'good' | 'warn' | 'bad' | 'muted' | 'info'> = {
  Draft: 'muted', Scheduled: 'muted', Loading: 'info', InTransit: 'info', Delayed: 'warn', Completed: 'good', Invoiced: 'good', Cancelled: 'bad',
};
const TRIP_TEXT: Record<string, string> = { InTransit: 'In transit' };

export default function OrderDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const q = useQuery({ queryKey: ['job-orders', 'one', id], queryFn: () => ordersApi.get(String(id)), enabled: !!id });
  const o = q.data;

  const confirm = async () => {
    if (!o) return;
    setBusy(true);
    setNote(null);
    try {
      const r = await ordersApi.confirm(o.id);
      queryClient.setQueryData(['job-orders', 'one', id], r.order);
      queryClient.invalidateQueries({ queryKey: ['job-orders', 'list'] });
      setNote(r.failed.length
        ? { text: `${r.created} trip${r.created === 1 ? '' : 's'} created. Service ${r.failed[0].line_no}: ${r.failed[0].message}`, error: true }
        : { text: r.created ? `${r.created} trip${r.created === 1 ? '' : 's'} created` : 'All trips already exist' });
    } catch (e) {
      setNote({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  if (!o) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <FormHeader title="Order" onBack={() => router.back()} />
        <View style={[s.page, s.center]}>{q.isError ? <Text style={s.muted}>{(q.error as Error).message}</Text> : <ActivityIndicator color={C.brand} />}</View>
      </SafeAreaView>
    );
  }

  const draft = o.stored_status === 'Draft';
  const m = o.money;
  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title={o.ref_id} sub={o.customer.name} onBack={() => router.back()} right={<Tag text={STATUS_TEXT[o.status]} tone={STATUS_TONE[o.status]} />} />
      <ScrollView
        style={s.page}
        contentContainerStyle={[s.body, { paddingBottom: 60 + insets.bottom }]}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
      >
        <Card>
          <View style={s.figures}>
            <Figure label={draft ? 'Expected price' : 'Price'} value={money(m.price)} />
            <Figure label={draft ? 'Expected cost' : 'Cost so far'} value={money(m.cost)} />
            <Figure label="Margin" value={money(m.margin)} tone={m.margin < 0 ? C.bad : C.ok} />
          </View>
          {!draft && o.stored_status !== 'Cancelled' ? (
            <Text style={s.muted}>{`${o.progress.done} of ${o.progress.wanted} trips done${o.progress.missing ? ` · ${o.progress.missing} not created yet` : ''}`}</Text>
          ) : null}
        </Card>

        {draft || (o.stored_status === 'Confirmed' && o.progress.missing > 0) ? (
          <View style={{ flexDirection: 'row' }}>
            <BigButton
              icon={draft ? CheckCircle2 : RefreshCw}
              label={draft ? `Confirm and create ${o.progress.wanted} trips` : `Create the ${o.progress.missing} missing trip${o.progress.missing === 1 ? '' : 's'}`}
              busy={busy}
              onPress={confirm}
            />
          </View>
        ) : null}
        {note ? <Text style={[s.note, note.error && { color: C.bad }]}>{note.text}</Text> : null}

        <Heading title="Order" />
        <Card>
          <InfoRow label="Customer" value={o.customer.name} />
          <InfoRow label="Requested by" value={o.requested_by || '—'} />
          <InfoRow label="Division" value={o.division || '—'} />
          <InfoRow label="Their reference" value={o.customer_reference || '—'} />
          <InfoRow label="Order date" value={formatDay(o.order_date)} />
          <InfoRow label="Needed by" value={o.needed_by ? formatDay(o.needed_by) : '—'} last={!o.notes && !o.cancel_reason} />
          {o.notes ? <InfoRow label="Notes" value={o.notes} last={!o.cancel_reason} /> : null}
          {o.cancel_reason ? <InfoRow label="Cancelled" value={o.cancel_reason} last /> : null}
        </Card>

        {o.lines.map((l) => <LineCard key={l.id} l={l} draft={draft} onTrip={(t) => router.push({ pathname: '/trip-details', params: { id: t.id } })} />)}
        {draft ? <Text style={s.muted}>Nothing goes to dispatch until the order is confirmed. Trips are created without a driver; assign them as usual.</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={s.figLabel}>{label}</Text>
      <Text style={[s.figValue, MONO, tone ? { color: tone } : null]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

function LineCard({ l, draft, onTrip }: { l: OrderLine; draft: boolean; onTrip: (t: OrderTrip) => void }) {
  const lm = draft ? l.planned : l.actual;
  return (
    <View style={{ gap: 8 }}>
      <Heading title={`${l.line_no} · Transport`} right={<Text style={[s.lineMoney, MONO]}>{money(lm.margin)}</Text>} />
      <View style={s.card}>
        <Text style={s.lineTitle}>{`${l.quantity} × ${l.vehicle_type || 'truck'}${l.line_type ? ` · ${l.line_type}` : ''}`}</Text>
        <Text style={s.lineSub}>{`${l.route ?? '—'} · ${l.fulfilment === 'ThirdParty' ? `Partner${l.provider ? `: ${l.provider.name}` : ''}` : 'Own fleet'}${l.unit_price != null ? ` · ${money(l.unit_price)} a trip` : ''}`}</Text>
        {(l.trips ?? []).map((t) => (
          <TouchableOpacity key={t.id} style={s.trip} onPress={() => { tap(); onTrip(t); }} accessibilityRole="button" accessibilityLabel={`Trip ${t.ref_id ?? ''}`}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.tripRef}>{t.ref_id ?? 'Trip'}</Text>
              <Text style={s.tripSub} numberOfLines={1}>
                {t.is_third_party
                  ? (t.partner?.name ?? 'Partner')
                  : t.driver ? `${t.driver.name}${t.vehicle ? ` · ${t.vehicle.plate}` : ''}` : 'Needs a driver'}
                {` · ${formatDayTime(t.planned_start)}`}
              </Text>
            </View>
            <Tag text={TRIP_TEXT[t.status] ?? t.status} tone={TRIP_TONE[t.status] ?? 'muted'} />
            <ChevronRight size={15} color={C.faint} />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.page },
  page: { flex: 1, backgroundColor: C.page },
  center: { alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 14, paddingTop: 8, gap: 12 },
  muted: { fontSize: 12.5, fontWeight: '600', color: C.sub, marginTop: 8 },
  note: { fontSize: 13, fontWeight: '700', color: C.ok, textAlign: 'center' },
  figures: { flexDirection: 'row', gap: 12 },
  figLabel: { fontSize: 11.5, fontWeight: '700', color: C.sub },
  figValue: { fontSize: 17, fontWeight: '800', color: C.ink, marginTop: 2 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 6, ...shadow },
  lineTitle: { fontSize: 15, fontWeight: '800', color: C.ink },
  lineSub: { fontSize: 12.5, fontWeight: '600', color: C.sub, marginBottom: 4 },
  lineMoney: { fontSize: 13, fontWeight: '800', color: C.ok },
  trip: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  tripRef: { fontSize: 14, fontWeight: '800', color: C.ink },
  tripSub: { fontSize: 12.5, fontWeight: '600', color: C.sub, marginTop: 1 },
});
