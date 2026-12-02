/**
 * Route: /maintenance — the web's Maintenance hub on the phone (owner, 25 Nov: "pages from the web we
 * don't have here, great UI/UX"; it was a bare list, hidden since 26 Sep). A dark card: trucks in the
 * workshop, the longest one, what's due, this month's cost. Three tabs:
 *   Workshop — each truck in: days in (amber > 3, red > 7), expected back, workshop; Back in service.
 *   Due      — planned services by the service plans, overdue first: km / days left as a coloured
 *              chip; tap to book it (the Add service form with the truck and job filled in).
 *   History  — jobs by month: what, which truck, where, cost.
 * Tap a job for its details (items, cost, VAT, invoice, call the workshop). "+" adds a service.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl, Modal, ActivityIndicator, Linking } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertOctagon, CalendarClock, ClipboardCheck, Gauge, Hammer, Phone, Plus, RefreshCcw, Timer, Truck, Warehouse, Wrench, X, type LucideIcon } from 'lucide-react-native';
import { api } from '@mercon/mobile-shared/lib/api';
import { EmptyState, SkeletonBlock } from '@mercon/mobile-shared/ui';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { AppTopBar } from '@/components/AppTopBar';
import { niceName, tap } from '../../trips/create/components/ui';
import { Hero, HeroStat, MONO, Segments, Tag, daysBetween, money, shadow, todayYmd, u, ymdText } from '../../finance/financeUi';
import { C, ConfirmSheet, TONES } from '../../costs/formUi';
import { withRefreshHaptic } from '@mercon/mobile-shared/lib/haptics';

type Tab = 'workshop' | 'due' | 'history';
type Tone = keyof typeof TONES;

interface Job {
  id: string; ref_id: string | null; vehicleId: string; workshop_name: string | null; workshop_contact: string | null;
  maintenance_type: string; system: string | null; status: string; start_date: string; end_date: string | null; expected_end_date: string | null;
  service_date: string; work_done: string | null; odometer_reading: number; cost: number; vat_amount: number; invoice_number: string | null;
  items: { description: string; quantity: number; unit_price: number; amount: number }[];
  vehicle: { id: string; plate_number: string; asset_type: string | null } | null;
}
interface Due {
  vehicleId: string; plate: string; planId: string; task: string; status: 'overdue' | 'due_soon' | 'ok' | 'never' | 'booked';
  remainingKm: number | null; remainingDays: number | null; last: { date: string } | null;
}
interface Overview {
  in_workshop: { count: number; long: number; longest: { plate: string; days: number } | null; overdue_return: number };
  due: { overdue: number; due_soon: number; never: number; plans: number };
  scheduled: { count: number };
  cost: { this_month: number; last_month: number; downtime_days: number };
}

const TYPE: Record<string, { label: string; icon: LucideIcon; tone: Tone }> = {
  Routine: { label: 'Service', icon: Wrench, tone: 'blue' },
  Repair: { label: 'Repair', icon: Hammer, tone: 'coral' },
  Emergency: { label: 'Breakdown', icon: AlertOctagon, tone: 'amber' },
  Inspection: { label: 'Inspection', icon: ClipboardCheck, tone: 'green' },
  Renewal: { label: 'Renewal', icon: RefreshCcw, tone: 'violet' },
};
const typeOf = (t: string) => TYPE[t] ?? { label: t, icon: Wrench, tone: 'gray' as Tone };
const num = (v: unknown) => Number(v ?? 0) || 0;
const toJob = (r: any): Job => ({
  ...r,
  cost: num(r.cost), vat_amount: num(r.vat_amount), odometer_reading: num(r.odometer_reading),
  items: (r.items ?? []).map((i: any) => ({ description: i.description, quantity: num(i.quantity), unit_price: num(i.unit_price), amount: num(i.amount ?? num(i.quantity) * num(i.unit_price)) })),
});
const listOf = (data: any) => (Array.isArray(data?.data) ? data.data : data?.data?.data ?? []);

const mntApi = {
  overview: async (): Promise<Overview> => (await api.get('/maintenance/overview')).data.data,
  due: async (): Promise<Due[]> => (await api.get('/maintenance/due')).data.data ?? [],
  jobs: async (status?: string): Promise<Job[]> => listOf((await api.get('/maintenance', { params: { status, per_page: 200 } })).data).map(toJob),
  job: async (id: string): Promise<Job> => toJob((await api.get(`/maintenance/${id}`)).data.data),
  backInService: async (vehicleId: string) => { await api.post(`/maintenance/vehicles/${vehicleId}/return-to-service`); },
};

export default function MaintenanceScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('workshop');
  const [now] = useState(() => Date.now());
  const [viewId, setViewId] = useState<string | null>(null);
  const [backFor, setBackFor] = useState<Job | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const ov = useQuery({ queryKey: ['maintenance', 'overview'], queryFn: mntApi.overview });
  const inShop = useQuery({ queryKey: ['maintenance', 'list', 'In_Progress'], queryFn: () => mntApi.jobs('In_Progress') });
  const due = useQuery({ queryKey: ['maintenance', 'due'], queryFn: mntApi.due, enabled: tab === 'due' });
  const history = useQuery({ queryKey: ['maintenance', 'list', 'all'], queryFn: () => mntApi.jobs(), enabled: tab === 'history' });

  const shop = useMemo(() => [...(inShop.data ?? [])].sort((a, b) => a.start_date.localeCompare(b.start_date)), [inShop.data]);
  const dueRows = useMemo(() => (due.data ?? []).filter((d) => d.status !== 'ok'), [due.data]);
  const byMonth = useMemo(() => {
    const g = new Map<string, Job[]>();
    for (const j of history.data ?? []) { const k = (j.service_date || j.start_date).slice(0, 7); g.set(k, [...(g.get(k) ?? []), j]); }
    return [...g.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [history.data]);

  const o = ov.data;
  // Overdue, due soon and never done all need booking (only 'ok' rows are left out of the list).
  const dueCount = due.data ? dueRows.length : o ? o.due.overdue + o.due.due_soon + o.due.never : 0;
  const refresh = () => { ov.refetch(); inShop.refetch(); if (tab === 'due') due.refetch(); if (tab === 'history') history.refetch(); };
  const current = tab === 'workshop' ? inShop : tab === 'due' ? due : history;

  const doBack = async () => {
    const j = backFor;
    setBackFor(null);
    if (!j) return;
    try {
      await mntApi.backInService(j.vehicleId);
      ['maintenance', 'vehicles', 'fleet'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      setToast({ text: `${j.vehicle?.plate_number ?? 'Truck'} is back on the road` });
    } catch (e: any) {
      setToast({ text: e?.response?.data?.error?.message || 'Not saved.', error: true });
    }
  };

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <AppTopBar title="Maintenance" actions={[{ icon: Plus, label: 'Add a service', onPress: () => router.push('/maintenance-add') }]} />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]} refreshControl={<RefreshControl refreshing={ov.isRefetching} onRefresh={withRefreshHaptic(refresh)} tintColor={C.brand} />}>
        <Hero>
          <Text style={u.heroLabel}>In the workshop</Text>
          <View style={s.heroRow}>
            <Text style={[u.heroAmount, MONO]}>{ov.isLoading ? '…' : `${o?.in_workshop.count ?? 0}`}</Text>
            <Text style={s.heroUnit}>{o?.in_workshop.count === 1 ? 'truck' : 'trucks'}</Text>
          </View>
          {o?.in_workshop.longest ? (
            <Text style={u.heroFoot}>{`Longest: ${o.in_workshop.longest.plate} · ${o.in_workshop.longest.days} d`}</Text>
          ) : <Text style={u.heroFoot}>{o ? 'All trucks on the road' : ' '}</Text>}
          <View style={u.heroStats}>
            <HeroStat label="Overdue" value={String(o?.due.overdue ?? 0)} tone={o?.due.overdue ? 'bad' : undefined} />
            <HeroStat label="Due soon" value={String(o?.due.due_soon ?? 0)} tone={o?.due.due_soon ? 'warn' : undefined} />
            <HeroStat label="This month" value={money(o?.cost.this_month ?? 0)} />
          </View>
        </Hero>

        <Segments<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'workshop', label: `Workshop · ${o?.in_workshop.count ?? '–'}` },
            { value: 'due', label: `Due · ${o ? dueCount : '–'}` },
            { value: 'history', label: 'History' },
          ]}
        />

        {current.isLoading ? (
          <View style={{ gap: 10 }}><SkeletonBlock height={78} radius={18} /><SkeletonBlock height={78} radius={18} /></View>
        ) : current.isError ? (
          <EmptyState title="Couldn’t load maintenance" subtitle="Check the connection and pull to try again." Icon={Wrench} />
        ) : tab === 'workshop' ? (
          shop.length ? (
            <View style={{ gap: 10 }}>
              {shop.map((j) => <ShopCard key={j.id} j={j} now={now} onOpen={() => { tap(); setViewId(j.id); }} onBack={() => { tap(); setBackFor(j); }} />)}
            </View>
          ) : <EmptyState title="No truck in the workshop" subtitle="Trucks sent in show here with their days in." Icon={Warehouse} />
        ) : tab === 'due' ? (
          dueRows.length ? (
            <View style={s.group}>
              {dueRows.map((d, i) => (
                <DueLine key={`${d.vehicleId}-${d.planId}`} d={d} last={i === dueRows.length - 1}
                  onPress={() => { tap(); router.push({ pathname: '/maintenance-add', params: { vehicle_id: d.vehicleId, work: d.task } }); }} />
              ))}
            </View>
          ) : <EmptyState title="Nothing due" subtitle={o?.due.plans ? 'Every planned service is up to date.' : 'Service plans are set up on the web.'} Icon={CalendarClock} />
        ) : byMonth.length ? (
          byMonth.map(([m, jobs]) => (
            <View key={m} style={{ gap: 8 }}>
              <View style={s.dayHead}>
                <Text style={s.dayLabel}>{new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</Text>
                <Text style={[s.dayTotal, MONO]}>{money(jobs.reduce((t, j) => t + j.cost, 0))}</Text>
              </View>
              <View style={s.group}>
                {jobs.map((j, i) => <JobLine key={j.id} j={j} last={i === jobs.length - 1} onPress={() => { tap(); setViewId(j.id); }} />)}
              </View>
            </View>
          ))
        ) : <EmptyState title="No jobs yet" subtitle="Services, repairs and breakdowns you add show here." Icon={Wrench} />}
      </ScrollView>

      {viewId ? <JobSheet id={viewId} onClose={() => setViewId(null)} onBack={(j) => { setViewId(null); setBackFor(j); }} /> : null}
      <ConfirmSheet
        visible={Boolean(backFor)}
        title={`${backFor?.vehicle?.plate_number ?? 'Truck'} back on the road?`}
        text="It leaves the workshop and can be picked for trips again."
        yes="Back in service"
        onYes={doBack}
        onNo={() => setBackFor(null)}
      />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function TypeTile({ type, size = 40 }: { type: string; size?: number }) {
  const t = typeOf(type);
  return <View style={[s.tile, { width: size, height: size, borderRadius: size / 3, backgroundColor: TONES[t.tone].bg }]}><t.icon size={size * 0.45} color={TONES[t.tone].fg} strokeWidth={2.2} /></View>;
}

function ShopCard({ j, now, onOpen, onBack }: { j: Job; now: number; onOpen: () => void; onBack: () => void }) {
  const today = todayYmd();
  // Same count as the server's overview (started days, at least 1), so the card and the dark card agree.
  const days = Math.max(1, Math.ceil((now - new Date(j.start_date).getTime()) / 86_400_000));
  const late = j.expected_end_date ? daysBetween(j.expected_end_date.slice(0, 10), today) : null;
  const dayTone = days > 7 ? { bg: C.badSoft, fg: C.bad } : days > 3 ? { bg: C.warnSoft, fg: C.warn } : { bg: C.field, fg: C.text };
  return (
    <TouchableOpacity style={s.card} activeOpacity={0.8} onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${j.vehicle?.plate_number}, ${days} days in the workshop`}>
      <View style={s.cardTop}>
        <TypeTile type={j.maintenance_type} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={s.plate} numberOfLines={1}>{j.vehicle?.plate_number ?? 'Truck'}</Text>
          <Text style={s.meta} numberOfLines={1}>{[typeOf(j.maintenance_type).label, niceName(j.workshop_name)].filter(Boolean).join('  ·  ')}</Text>
        </View>
        <View style={[s.daysBox, { backgroundColor: dayTone.bg }]}>
          <Text style={[s.daysNum, MONO, { color: dayTone.fg }]}>{days}</Text>
          <Text style={[s.daysUnit, { color: dayTone.fg }]}>{days === 1 ? 'day' : 'days'}</Text>
        </View>
      </View>
      {j.work_done ? <Text style={s.work} numberOfLines={2}>{j.work_done}</Text> : null}
      <View style={s.cardFoot}>
        {j.expected_end_date ? (
          <View style={[s.chip, late != null && late > 0 && { backgroundColor: C.badSoft }]}>
            <Timer size={12} color={late != null && late > 0 ? C.bad : C.sub} strokeWidth={2.4} />
            <Text style={[s.chipText, late != null && late > 0 && { color: C.bad }]}>{late != null && late > 0 ? `${late} d past back date` : `Back ${ymdText(j.expected_end_date.slice(0, 10), false)}`}</Text>
          </View>
        ) : <View style={s.chip}><Timer size={12} color={C.sub} strokeWidth={2.4} /><Text style={s.chipText}>No back date</Text></View>}
        <TouchableOpacity style={s.backBtn} onPress={onBack} accessibilityRole="button" accessibilityLabel={`${j.vehicle?.plate_number} back in service`}>
          <Truck size={14} color="#fff" strokeWidth={2.4} />
          <Text style={s.backText}>Back on road</Text>
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
}

function DueLine({ d, last, onPress }: { d: Due; last: boolean; onPress: () => void }) {
  const bad = d.status === 'overdue';
  const tone = bad ? { bg: C.badSoft, fg: C.bad } : d.status === 'due_soon' ? { bg: C.warnSoft, fg: C.warn } : d.status === 'booked' ? { bg: '#EEEDFE', fg: '#534AB7' } : { bg: C.field, fg: C.sub };
  const left = d.status === 'booked' ? 'Booked'
    : d.status === 'never' ? 'Never done'
    : d.remainingKm != null && (d.remainingDays == null || Math.abs(d.remainingKm) / 300 < Math.abs(d.remainingDays))
      ? (d.remainingKm < 0 ? `${Math.abs(Math.round(d.remainingKm)).toLocaleString('en-US')} km over` : `${Math.round(d.remainingKm).toLocaleString('en-US')} km left`)
      : d.remainingDays != null ? (d.remainingDays < 0 ? `${Math.abs(d.remainingDays)} d over` : `in ${d.remainingDays} d`) : '—';
  const Icon = d.remainingKm != null && left.includes('km') ? Gauge : CalendarClock;
  return (
    <TouchableOpacity style={[s.row, !last && s.rowLine]} activeOpacity={0.75} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${d.plate}, ${d.task}, ${left}. Book it`}>
      <View style={[s.tile, { width: 40, height: 40, borderRadius: 13, backgroundColor: tone.bg }]}><Icon size={18} color={tone.fg} strokeWidth={2.2} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={s.rowTitle} numberOfLines={1}>{d.task}</Text>
        <Text style={s.meta} numberOfLines={1}>{[d.plate, d.last ? `last ${ymdText(d.last.date.slice(0, 10), false)}` : null].filter(Boolean).join('  ·  ')}</Text>
      </View>
      <View style={[s.leftPill, { backgroundColor: tone.bg }]}><Text style={[s.leftText, { color: tone.fg }]} numberOfLines={1}>{left}</Text></View>
    </TouchableOpacity>
  );
}

function JobLine({ j, last, onPress }: { j: Job; last: boolean; onPress: () => void }) {
  const open = j.status === 'In_Progress' || j.status === 'Scheduled';
  return (
    <TouchableOpacity style={[s.row, !last && s.rowLine]} activeOpacity={0.75} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${j.vehicle?.plate_number}, ${typeOf(j.maintenance_type).label}, ${money(j.cost)}`}>
      <TypeTile type={j.maintenance_type} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.rowTitle} numberOfLines={1}>{j.work_done || typeOf(j.maintenance_type).label}</Text>
        <View style={s.chips}>
          <View style={s.chip}><Truck size={11} color={C.sub} strokeWidth={2.4} /><Text style={s.chipText}>{j.vehicle?.plate_number ?? '—'}</Text></View>
          <Text style={s.meta}>{ymdText((j.service_date || j.start_date).slice(0, 10), false)}</Text>
          {open ? <Tag text={j.status === 'Scheduled' ? 'Booked' : 'In workshop'} tone={j.status === 'Scheduled' ? 'info' : 'warn'} /> : null}
          {j.status === 'Cancelled' ? <Tag text="Cancelled" tone="muted" /> : null}
        </View>
      </View>
      <Text style={[s.amount, MONO]}>{j.cost ? j.cost.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'}</Text>
    </TouchableOpacity>
  );
}

function JobSheet({ id, onClose, onBack }: { id: string; onClose: () => void; onBack: (j: Job) => void }) {
  const insets = useSafeAreaInsets();
  const q = useQuery({ queryKey: ['maintenance', 'one', id], queryFn: () => mntApi.job(id) });
  const j = q.data;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.sheetBack}>
        <View style={[s.sheet, { paddingBottom: 16 + insets.bottom }]}>
          <View style={s.sheetHead}>
            {j ? <TypeTile type={j.maintenance_type} /> : <View style={{ width: 40 }} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.sheetTitle} numberOfLines={1}>{j ? `${j.vehicle?.plate_number ?? 'Truck'} · ${typeOf(j.maintenance_type).label}` : '…'}</Text>
              <Text style={s.meta} numberOfLines={1}>{j ? [j.ref_id, j.status === 'In_Progress' ? `In since ${ymdText(j.start_date.slice(0, 10), false)}` : ymdText((j.service_date || j.start_date).slice(0, 10))].filter(Boolean).join('  ·  ') : ''}</Text>
            </View>
            <TouchableOpacity style={s.close} onPress={onClose} accessibilityLabel="Close"><X size={18} color={C.ink} /></TouchableOpacity>
          </View>
          {!j ? <ActivityIndicator style={{ margin: 24 }} color={C.brand} /> : (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
              <View style={s.figs}>
                <Fig label="Cost" value={j.cost ? money(j.cost) : '—'} strong />
                <Fig label="VAT" value={j.vat_amount ? money(j.vat_amount) : '—'} />
                <Fig label="Odometer" value={j.odometer_reading ? `${Math.round(j.odometer_reading).toLocaleString('en-US')}` : '—'} />
              </View>
              {j.work_done ? <View style={[s.group, { padding: 14 }]}><Text style={s.work}>{j.work_done}</Text></View> : null}
              {j.items.length ? (
                <View style={s.group}>
                  {j.items.map((it, i) => (
                    <View key={i} style={[s.itemRow, i < j.items.length - 1 && s.rowLine]}>
                      <Text style={[s.rowTitle, { flex: 1, fontSize: 14 }]} numberOfLines={2}>{it.description}</Text>
                      {it.quantity !== 1 ? <Text style={s.meta}>{`× ${it.quantity}`}</Text> : null}
                      <Text style={[s.amount, MONO, { fontSize: 14.5 }]}>{it.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
              {j.workshop_name ? (
                <View style={[s.group, s.itemRow]}>
                  <View style={[s.tile, { width: 36, height: 36, borderRadius: 12, backgroundColor: TONES.gray.bg }]}><Warehouse size={16} color={TONES.gray.fg} /></View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>{niceName(j.workshop_name)}</Text>
                    {j.invoice_number ? <Text style={s.meta}>{`Invoice ${j.invoice_number}`}</Text> : null}
                  </View>
                  {j.workshop_contact ? (
                    <TouchableOpacity style={s.call} onPress={() => Linking.openURL(`tel:${j.workshop_contact!.replace(/[^0-9+]/g, '')}`).catch(() => {})} accessibilityLabel="Call the workshop">
                      <Phone size={16} color="#15803D" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}
              {j.status === 'In_Progress' ? (
                <TouchableOpacity style={[s.backBtn, { height: 46, justifyContent: 'center', borderRadius: 14 }]} onPress={() => { tap(); onBack(j); }} accessibilityRole="button">
                  <Truck size={16} color="#fff" strokeWidth={2.4} /><Text style={[s.backText, { fontSize: 15 }]}>Back on the road</Text>
                </TouchableOpacity>
              ) : null}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

function Fig({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={s.figLabel}>{label}</Text>
      <Text style={[s.figValue, MONO, strong && { color: C.ink }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  body: { paddingHorizontal: 14, paddingTop: 6, gap: 14 },
  heroRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  heroUnit: { color: 'rgba(255,255,255,0.7)', fontSize: 16, fontWeight: '700' },
  group: { backgroundColor: '#fff', borderRadius: 18, ...shadow },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 10, ...shadow },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tile: { alignItems: 'center', justifyContent: 'center' },
  plate: { fontSize: 17, fontWeight: '800', color: C.ink, letterSpacing: 0.3 },
  daysBox: { minWidth: 54, alignItems: 'center', borderRadius: 14, paddingVertical: 6, paddingHorizontal: 8 },
  daysNum: { fontSize: 20, fontWeight: '800' },
  daysUnit: { fontSize: 10.5, fontWeight: '800', marginTop: -2 },
  work: { fontSize: 13.5, color: C.text, lineHeight: 19 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: '#15803D' },
  backText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  rowTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  chips: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, borderRadius: 12, paddingHorizontal: 8, backgroundColor: C.field },
  chipText: { fontSize: 12, fontWeight: '800', color: C.text },
  meta: { fontSize: 12.5, fontWeight: '600', color: C.sub },
  leftPill: { maxWidth: 130, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 5 },
  leftText: { fontSize: 12.5, fontWeight: '800' },
  amount: { fontSize: 15.5, fontWeight: '800', color: C.ink },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4 },
  dayLabel: { fontSize: 14, fontWeight: '800', color: C.ink },
  dayTotal: { fontSize: 13, fontWeight: '700', color: C.sub },
  sheetBack: { flex: 1, backgroundColor: 'rgba(20,20,20,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.page, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '85%', overflow: 'hidden' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: C.ink },
  close: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  figs: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', borderRadius: 16, padding: 14, ...shadow },
  figLabel: { fontSize: 11.5, fontWeight: '700', color: C.sub },
  figValue: { fontSize: 16, fontWeight: '800', color: C.text, marginTop: 2 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  call: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#ECFDF3', alignItems: 'center', justifyContent: 'center' },
});
