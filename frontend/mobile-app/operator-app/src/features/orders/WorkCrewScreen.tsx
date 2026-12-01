/**
 * Route: /work-crew?order=<id>&work=<id> — name the crew (or a machine's operator) of one work
 * entry of a job order, from the workers register (Multi-service phase 2). Our own people on our
 * own lines, the line's partner's people on a partner line (the server checks the same). A crew
 * can't name more people than it is for. Picked people sit at the top: tap the crown to make the
 * lead, type a role if it differs from their trade. Someone booked elsewhere the same day shows in
 * amber; saving such a crew asks "Name anyway".
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, TextInput, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Check, Crown, Handshake, HardHat, Plus, X } from 'lucide-react-native';
import type { CrewClash, CrewWorker } from '@mercon/shared-types';
import { matchesSearch } from '@mercon/mobile-shared/lib/search';
import { Colors, Spacing } from '@mercon/mobile-shared/theme/tokens';
import { ListSearch } from '@/components/ListSearch';
import { SkeletonRows, tap } from '../trips/create/components/ui';
import { Note } from './create/orderFormUi';
import { IQAMA_LOOK } from '../workers/WorkersScreen';
import { WORKERS_KEY } from '../workers/workersApi';
import { ordersApi, type Order } from './ordersApi';

const VIOLET = { bg: '#EFEAFD', fg: '#6D28D9' };
const AMBER = { bg: '#FAEEDA', fg: '#854F0B' };

type Pick = { worker_id: string; role: string; is_lead: boolean };

const dayText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const daysText = (days: string[]) => (!days.length ? 'No start yet' : days.length === 1 ? dayText(days[0]) : `${dayText(days[0])} – ${dayText(days[days.length - 1])}`);
const clashText = (c: CrewClash) => `${c.order_ref ?? 'Another order'} · ${c.what} ${c.work_no} · ${c.days.map(dayText).join(', ')}`;

export default function WorkCrewScreen() {
  const { order: orderId, work: workId } = useLocalSearchParams<{ order: string; work: string }>();
  const qc = useQueryClient();
  const orderKey = ['job-orders', 'one', orderId];
  const order = qc.getQueryData<Order>(orderKey);
  const line = order?.lines.find((l) => (l.works ?? []).some((w) => w.id === workId));
  const work = line?.works?.find((w) => w.id === workId);
  const opts = useQuery({ queryKey: ['job-orders', 'crew-options', workId], queryFn: () => ordersApi.crewOptions(String(orderId), String(workId)), enabled: !!orderId && !!workId });
  if (!work || !line || !order) return <Shell title="Crew" sub={null}><Note tone="bad" text="Open this from the order." /></Shell>;
  return <CrewForm key={work.id} orderId={order.id} orderRef={order.ref_id} lineWhat={line.resource_type ?? line.service} isCrew={line.service === 'Manpower'} work={work} opts={opts} />;
}

function Shell({ title, sub, children }: { title: string; sub: string | null; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/orders' as any))} hitSlop={10} style={({ pressed }) => [s.round, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel="Back">
          <ArrowLeft size={20} color={Colors.charcoal} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} numberOfLines={1}>{title}</Text>
          {sub ? <Text style={s.sub} numberOfLines={1}>{sub}</Text> : null}
        </View>
      </View>
      {children}
    </SafeAreaView>
  );
}

function CrewForm({ orderId, orderRef, lineWhat, isCrew, work, opts }: {
  orderId: string; orderRef: string | null; lineWhat: string; isCrew: boolean;
  work: NonNullable<Order['lines'][number]['works']>[number];
  opts: ReturnType<typeof useQuery<Awaited<ReturnType<typeof ordersApi.crewOptions>>>>;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const [picks, setPicks] = useState<Pick[]>(() => (work.members ?? []).map((m) => ({ worker_id: m.id, role: m.role ?? '', is_lead: m.is_lead })));
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clashes, setClashes] = useState<{ name: string; with: CrewClash[] }[] | null>(null);
  const limit = isCrew ? work.headcount : null;
  const full = limit != null && picks.length >= limit;
  const data = opts.data;
  const partner = data?.supplier.kind === 'partner';

  const byId = useMemo(() => {
    const m = new Map<string, CrewWorker>((work.members ?? []).map((x) => [x.id, x]));
    for (const w of data?.workers ?? []) m.set(w.id, w);
    return m;
  }, [data, work.members]);
  const rest = useMemo(() => (data?.workers ?? [])
    .filter((w) => !w.unavailable && !picks.some((p) => p.worker_id === w.id))
    .filter((w) => matchesSearch(search, [w.name, w.trade ?? '', w.ref_id ?? '', w.phone ?? '']))
    .sort((a, b) => Number(a.clashes.length > 0) - Number(b.clashes.length > 0) || a.name.localeCompare(b.name)), [data, picks, search]);

  const add = (id: string) => { if (full) return; tap(); setClashes(null); setPicks((p) => [...p, { worker_id: id, role: '', is_lead: p.length === 0 }]); };
  const drop = (id: string) => { tap(); setClashes(null); setPicks((p) => p.filter((x) => x.worker_id !== id)); };
  const lead = (id: string) => { tap(); setPicks((p) => p.map((x) => ({ ...x, is_lead: x.worker_id === id ? !x.is_lead : false }))); };
  const role = (id: string, v: string) => setPicks((p) => p.map((x) => (x.worker_id === id ? { ...x, role: v } : x)));

  const save = async (allow: boolean) => {
    setSaving(true);
    setError(null);
    try {
      const r = await ordersApi.setCrew(orderId, work.id, { members: picks.map((p) => ({ worker_id: p.worker_id, role: p.role.trim() || null, is_lead: p.is_lead })), allow_clash: allow });
      if (r.clashes) { setClashes(r.clashes); return; }
      qc.setQueryData(['job-orders', 'one', orderId], r.order);
      qc.invalidateQueries({ queryKey: ['job-orders', 'list'] });
      qc.invalidateQueries({ queryKey: WORKERS_KEY });
      router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const name = work.resource_label || `${isCrew ? 'Crew' : lineWhat} ${work.work_no}`;
  return (
    <Shell title={isCrew ? 'Crew' : 'Operator'} sub={`${name} · ${lineWhat} · ${orderRef ?? 'Order'}`}>
      <View style={s.body}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <View style={s.strip}>
            <View style={[s.chip, { backgroundColor: partner ? VIOLET.bg : Colors.gray100 }]}>
              {partner ? <Handshake size={13} color={VIOLET.fg} /> : <HardHat size={13} color={Colors.gray600} />}
              <Text style={[s.chipText, { color: partner ? VIOLET.fg : Colors.gray600 }]} numberOfLines={1}>{data ? (partner ? data.supplier.partner?.name ?? 'Partner' : 'Our own people') : '…'}</Text>
            </View>
            {data ? <Text style={s.days}>{daysText(data.days)}</Text> : null}
            {limit != null ? (
              <View style={[s.count, picks.length === limit && { backgroundColor: '#EAF3DE' }]}>
                <Text style={[s.countText, picks.length === limit && { color: '#27500A' }]}>{`${picks.length} of ${limit}`}</Text>
              </View>
            ) : null}
          </View>

          {picks.length ? (
            <View style={s.card}>
              {picks.map((p, i) => {
                const w = byId.get(p.worker_id);
                if (!w) return null;
                const clash = w.clashes[0];
                return (
                  <View key={p.worker_id} style={[s.picked, i > 0 && s.sep]}>
                    <Pressable onPress={() => lead(p.worker_id)} hitSlop={6} accessibilityRole="button" accessibilityLabel={p.is_lead ? `${w.name} leads` : `Make ${w.name} the lead`}
                      style={[s.crown, p.is_lead && { backgroundColor: '#F5B400' }]}>
                      <Crown size={15} color={p.is_lead ? Colors.white : Colors.gray400} strokeWidth={2.4} />
                    </Pressable>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={s.name} numberOfLines={1}>{w.name}{w.unavailable ? '  · no longer available' : ''}</Text>
                      <TextInput value={p.role} onChangeText={(v) => role(p.worker_id, v)} placeholder={w.trade ?? 'Role on this job'} placeholderTextColor={Colors.gray400}
                        style={s.role} accessibilityLabel={`${w.name}'s role`} />
                      {clash ? <Text style={s.clash} numberOfLines={1}>{`Also on ${clashText(clash)}`}</Text> : null}
                      {w.iqama_status === 'expired' || w.iqama_status === 'due' ? (
                        <Text style={[s.clash, { color: IQAMA_LOOK[w.iqama_status].fg }]}>{w.iqama_status === 'expired' ? 'Iqama expired' : 'Iqama due soon'}</Text>
                      ) : null}
                    </View>
                    <Pressable onPress={() => drop(p.worker_id)} hitSlop={8} style={s.x} accessibilityRole="button" accessibilityLabel={`Take ${w.name} off`}>
                      <X size={16} color={Colors.gray500} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ) : null}

          <ListSearch value={search} onChangeText={setSearch} placeholder="Search name, trade, phone" />
          {full ? <Text style={s.hint}>{`This crew is for ${limit} ${limit === 1 ? 'person' : 'people'}. Change the number of people to name more.`}</Text> : null}

          {opts.isLoading ? <SkeletonRows rows={4} height={60} />
            : opts.isError ? <Note tone="bad" text={(opts.error as Error).message} />
              : !rest.length ? (
                <View style={s.empty}>
                  <HardHat size={22} color={Colors.gray400} />
                  <Text style={s.emptyText}>{search ? 'No worker matches' : picks.length ? 'Everyone available is on the crew' : partner ? `No workers from ${data?.supplier.partner?.name ?? 'this partner'} yet` : 'No workers yet'}</Text>
                  {!search && !picks.length ? (
                    <Pressable onPress={() => { tap(); router.push('/worker-edit' as any); }} style={s.addBtn} accessibilityRole="button">
                      <Plus size={15} color={VIOLET.fg} strokeWidth={2.6} /><Text style={s.addText}>Add worker</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : (
                <View style={s.card}>
                  {rest.map((w, i) => {
                    const look = w.iqama_status === 'expired' || w.iqama_status === 'due' ? IQAMA_LOOK[w.iqama_status] : null;
                    return (
                      <Pressable key={w.id} onPress={() => add(w.id)} disabled={full} accessibilityRole="button" accessibilityLabel={`Add ${w.name}`}
                        style={({ pressed }) => [s.option, i > 0 && s.sep, full && { opacity: 0.45 }, pressed && { opacity: 0.7 }]}>
                        <View style={s.tick}><Plus size={14} color={Colors.gray500} strokeWidth={2.6} /></View>
                        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <Text style={s.name} numberOfLines={1}>{w.name}</Text>
                          <Text style={s.meta} numberOfLines={1}>{[w.trade, w.ref_id].filter(Boolean).join(' · ') || 'No trade yet'}</Text>
                          {w.clashes.length ? (
                            <View style={s.clashRow}><AlertTriangle size={12} color={AMBER.fg} /><Text style={s.clash} numberOfLines={1}>{`Booked: ${clashText(w.clashes[0])}`}</Text></View>
                          ) : null}
                        </View>
                        {look ? <View style={[s.iq, { backgroundColor: look.bg }]}><Text style={[s.iqText, { color: look.fg }]}>{w.iqama_status === 'expired' ? 'Iqama expired' : 'Iqama due'}</Text></View> : null}
                      </Pressable>
                    );
                  })}
                </View>
              )}
        </ScrollView>

        <View style={s.bar}>
          {clashes?.length ? (
            <View style={s.warn}>
              <View style={s.clashRow}><AlertTriangle size={14} color={AMBER.fg} /><Text style={s.warnTitle}>Double booking</Text></View>
              {clashes.map((c) => <Text key={c.name} style={s.warnText} numberOfLines={2}>{`${c.name}: ${clashText(c.with[0])}`}</Text>)}
            </View>
          ) : null}
          {error ? <Note tone="bad" text={error} /> : null}
          <Pressable onPress={() => { tap(); void save(!!clashes?.length); }} disabled={saving || !data} accessibilityRole="button"
            style={({ pressed }) => [s.save, clashes?.length ? { backgroundColor: '#B45309' } : null, (saving || !data) && { opacity: 0.6 }, pressed && { opacity: 0.85 }]}>
            {saving ? <ActivityIndicator color={Colors.white} /> : (
              <><Check size={18} color={Colors.white} strokeWidth={3} /><Text style={s.saveText}>{clashes?.length ? 'Name anyway' : picks.length ? `Save ${isCrew ? 'crew' : 'operator'}` : 'Clear'}</Text></>
            )}
          </Pressable>
        </View>
      </View>
    </Shell>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.white },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Spacing.base, paddingTop: Spacing.sm, paddingBottom: 12, backgroundColor: Colors.white },
  round: { width: 36, height: 36, borderRadius: 12, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 19, fontWeight: '800', color: Colors.charcoal },
  sub: { fontSize: 12.5, fontWeight: '600', color: Colors.gray500, marginTop: 1 },
  body: { flex: 1, backgroundColor: Colors.coolGray },
  scroll: { padding: Spacing.md, paddingBottom: Spacing['2xl'], gap: 12 },
  strip: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 14, maxWidth: 220 },
  chipText: { fontSize: 12.5, fontWeight: '800' },
  days: { fontSize: 12.5, fontWeight: '700', color: Colors.gray600 },
  count: { marginLeft: 'auto', paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: Colors.white, justifyContent: 'center' },
  countText: { fontSize: 12.5, fontWeight: '800', color: Colors.charcoal },
  card: { backgroundColor: Colors.white, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 4 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.gray200 },
  picked: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  crown: { width: 34, height: 34, borderRadius: 17, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  role: { fontSize: 13, color: Colors.charcoal, paddingVertical: 2, paddingHorizontal: 0 },
  x: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gray100 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  tick: { width: 30, height: 30, borderRadius: 15, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 15, fontWeight: '800', color: Colors.charcoal },
  meta: { fontSize: 12.5, color: Colors.gray500 },
  clashRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  clash: { fontSize: 12, fontWeight: '700', color: AMBER.fg, flexShrink: 1 },
  iq: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  iqText: { fontSize: 11, fontWeight: '800' },
  hint: { fontSize: 12.5, color: Colors.gray500, paddingHorizontal: 4 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 28 },
  emptyText: { fontSize: 14.5, fontWeight: '700', color: Colors.gray600 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 14, borderRadius: 12, backgroundColor: VIOLET.bg },
  addText: { fontSize: 14, fontWeight: '800', color: VIOLET.fg },
  bar: { backgroundColor: Colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: Spacing.base, paddingTop: 12, paddingBottom: 10, gap: 8,
    shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 14, shadowOffset: { width: 0, height: -3 }, elevation: 8 },
  warn: { backgroundColor: AMBER.bg, borderRadius: 14, padding: 10, gap: 3 },
  warnTitle: { fontSize: 13.5, fontWeight: '800', color: AMBER.fg },
  warnText: { fontSize: 12.5, color: AMBER.fg },
  save: { flexDirection: 'row', gap: 8, borderRadius: 14, height: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary },
  saveText: { color: Colors.white, fontSize: 15.5, fontWeight: '800' },
});
