/**
 * Route: /order-details?id= — one job order: who asked, its services and how far each has got,
 * with price, cost and margin. Transport lines list their trips (tap to open). Equipment and
 * manpower lines list each machine / crew with Start and Finish for the person on site; finishing
 * bills the hours or days between start and finish (exact hours can be corrected on the web).
 * A draft can be confirmed here; a confirmed order whose trips failed can create the missing ones.
 * Trips not started yet can be given a driver / truck here (one trip, or one driver for all the
 * line's trips without one); a double booking is shown with "Assign anyway". Each machine / crew
 * shows its named people (lead crowned, double-booked in amber) and Crew / Operator opens the picker.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronRight, ClipboardCheck, Crown, FileText, Handshake, PenLine, Play, ReceiptText, RefreshCw, RotateCcw, ShieldAlert, Square, Truck, UserPlus, Users, X } from 'lucide-react-native';
import { memberLook, partnerBillLook, workSheetLook } from '@mercon/shared-types';
import { Tag as UiTag, tone as uiTone } from '@/ui';
import { CUE_TONE, CuePill } from '../workers/workerBits';
import { formatDay, formatDayTime } from '@mercon/mobile-shared/lib/dates';
import { tap } from '../trips/create/components/ui';
import { C, FormHeader } from '../costs/formUi';
import { BigButton, Card, Heading, InfoRow, MONO, Tag, money, shadow } from '../finance/financeUi';
import {
  canAssignTrip, financeEnabled, invoicesEnabled, lineWhat, ordersApi, STATUS_TEXT, STATUS_TONE, unitsText, WORK_TEXT, WORK_TONE,
  type AssignSkip, type Order, type OrderLine, type OrderTrip, type OrderWork,
} from './ordersApi';
import { ServiceLabel } from './orderBits';
import { OrderAssignSheet, type AssignTarget } from './OrderAssignSheet';

const TRIP_TONE: Record<string, 'good' | 'warn' | 'bad' | 'muted' | 'info'> = {
  Draft: 'muted', Scheduled: 'muted', Loading: 'info', InTransit: 'info', Delayed: 'warn', Completed: 'good', Invoiced: 'good', Cancelled: 'bad',
};
const TRIP_TEXT: Record<string, string> = { InTransit: 'In transit' };

type WorkAction = 'start' | 'finish' | 'cancel' | 'reopen';
const ACTION_DONE: Record<WorkAction, string> = { start: 'Started', finish: 'Marked done', cancel: 'Cancelled', reopen: 'Reopened' };

export default function OrderDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [target, setTarget] = useState<AssignTarget | null>(null);
  /** Trips the server wouldn't book because of a clash, with the pick, for "Assign anyway". */
  const [clash, setClash] = useState<{ pick: { driver_id?: string; vehicle_id?: string }; skipped: AssignSkip[]; target: AssignTarget } | null>(null);
  const q = useQuery({ queryKey: ['job-orders', 'one', id], queryFn: () => ordersApi.get(String(id)), enabled: !!id });
  const invoicesOn = useQuery({ queryKey: ['settings', 'invoices-on'], queryFn: invoicesEnabled, staleTime: 5 * 60_000 });
  const financeOn = useQuery({ queryKey: ['settings', 'finance-on'], queryFn: financeEnabled, staleTime: 5 * 60_000 });
  const [partnerVat, setPartnerVat] = useState<15 | 0>(15);
  const [vat, setVat] = useState<15 | 0>(15);
  const o = q.data;

  const store = (order: Order) => {
    queryClient.setQueryData(['job-orders', 'one', id], order);
    queryClient.invalidateQueries({ queryKey: ['job-orders', 'list'] });
  };

  const confirm = async () => {
    if (!o) return;
    setBusy('confirm');
    setNote(null);
    try {
      const r = await ordersApi.confirm(o.id);
      store(r.order);
      setNote(r.failed.length
        ? { text: `${r.created} created. Service ${r.failed[0].line_no}: ${r.failed[0].message}`, error: true }
        : { text: r.created ? `Confirmed: ${r.created} created` : 'Everything already exists' });
    } catch (e) {
      setNote({ text: (e as Error).message, error: true });
    } finally {
      setBusy(null);
    }
  };

  const workAction = async (w: OrderWork, action: WorkAction) => {
    if (!o) return;
    setBusy(w.id);
    setNote(null);
    try {
      store(await ordersApi.work(o.id, w.id, { action }));
      setNote({ text: ACTION_DONE[action] });
    } catch (e) {
      setNote({ text: (e as Error).message, error: true });
    } finally {
      setBusy(null);
    }
  };

  /** Draft what we owe partners for their finished equipment / crews (one bill per partner). */
  const billPartners = async () => {
    if (!o) return;
    setBusy('partners');
    setNote(null);
    try {
      const r = await ordersApi.billPartners(o.id, partnerVat);
      store(r.order);
      queryClient.invalidateQueries({ queryKey: ['bills'] });
      const parts = r.bills.map((b) => (b.updated ? `${b.added} added to ${b.ref_id} (${b.provider})` : `${b.ref_id} drafted for ${b.provider} · ${money(b.total_amount)}`));
      if (r.noCost.length) parts.push(`${r.noCost.join(', ')}: no partner cost`);
      if (r.needsAccount) parts.push('set the default expense account before approving');
      setNote({ text: parts.join(' · ') });
    } catch (e) {
      setNote({ text: (e as Error).message, error: true });
    } finally {
      setBusy(null);
    }
  };

  const bill = async () => {
    if (!o) return;
    setBusy('bill');
    setNote(null);
    try {
      const r = await ordersApi.invoice(o.id, o.billing.draft_invoice ? undefined : vat);
      store(r.order);
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      const ref = r.invoice.ref_id ?? 'The invoice';
      setNote({ text: !r.invoice.updated ? `${ref} made as a draft · ${money(r.invoice.total_amount)}` : r.added ? `${r.added} added to ${ref}` : `${ref} is already up to date` });
    } catch (e) {
      setNote({ text: (e as Error).message, error: true });
    } finally {
      setBusy(null);
    }
  };

  const assign = async (t: AssignTarget, pick: { driver_id?: string; vehicle_id?: string }, tripIds: string[], allowClash: boolean) => {
    if (!o) return;
    setBusy('assign');
    setNote(null);
    setClash(null);
    try {
      const r = await ordersApi.assign(o.id, { trip_ids: tripIds, ...pick, allow_clash: allowClash });
      store(r.order);
      const clashes = r.skipped.filter((x) => x.code === 'SCHEDULE_CLASH');
      const other = r.skipped.filter((x) => x.code !== 'SCHEDULE_CLASH');
      if (clashes.length) setClash({ pick, skipped: clashes, target: t });
      const parts = [
        r.assigned.length ? `${r.assigned.map((a) => a.ref_id ?? 'trip').join(', ')} assigned` : '',
        ...other.map((x) => `${x.ref_id ?? 'Trip'}: ${x.message}`),
      ].filter(Boolean);
      if (parts.length) setNote({ text: parts.join(' · '), error: other.length > 0 && !r.assigned.length });
    } catch (e) {
      setNote({ text: (e as Error).message, error: true });
    } finally {
      setBusy(null);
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
  const running = o.stored_status === 'Confirmed';
  const m = o.money;
  const costBits = [
    m.driver_pay ? `Drivers ${money(m.driver_pay)}` : '',
    m.subcontract ? `Partners ${money(m.subcontract)}` : '',
    m.operating ? `Own equipment & crews ${money(m.operating)}` : '',
    m.expenses ? `Expenses ${money(m.expenses)}` : '',
  ].filter(Boolean);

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
            <Figure label={draft ? 'Expected cost' : 'Cost'} value={money(m.cost)} />
            <Figure label="Margin" value={money(m.margin)} tone={m.margin < 0 ? C.bad : C.ok} />
          </View>
          {costBits.length ? <Text style={s.muted}>{costBits.join(' · ')}</Text> : null}
          {running ? (
            <>
              <View style={s.bar}>
                <View style={{ flex: o.progress.done / Math.max(1, o.progress.wanted), backgroundColor: C.ok }} />
                <View style={{ flex: Math.max(0, o.progress.started - o.progress.done) / Math.max(1, o.progress.wanted), backgroundColor: '#378ADD' }} />
                <View style={{ flex: Math.max(0, 1 - o.progress.started / Math.max(1, o.progress.wanted)) }} />
              </View>
              <Text style={s.muted}>{`${o.progress.done} of ${o.progress.wanted} done${o.progress.missing ? ` · ${o.progress.missing} not created yet` : ''}`}</Text>
            </>
          ) : null}
        </Card>

        {running && (o.needs_attention || !!o.attention.crew_clashes || !!o.attention.unsigned_days) ? (
          <View style={s.warn}>
            <AlertTriangle size={16} color="#854F0B" />
            <Text style={s.warnText}>
              {[o.attention.needs_driver ? `${o.attention.needs_driver} trip${o.attention.needs_driver === 1 ? ' needs' : 's need'} a driver` : '', o.attention.missing ? `${o.attention.missing} not created` : '', o.attention.overdue ? 'past the needed-by date' : '', o.attention.crew_clashes ? `${o.attention.crew_clashes} double-booked` : '', o.attention.unsigned_days ? `${o.attention.unsigned_days} timesheet day${o.attention.unsigned_days === 1 ? '' : 's'} to sign` : ''].filter(Boolean).join(' · ')}
            </Text>
          </View>
        ) : null}

        {draft || (running && o.progress.missing > 0) ? (
          <View style={{ flexDirection: 'row' }}>
            <BigButton
              icon={draft ? CheckCircle2 : RefreshCw}
              label={draft ? 'Confirm order' : `Create the ${o.progress.missing} missing`}
              busy={busy === 'confirm'}
              onPress={confirm}
            />
          </View>
        ) : null}
        {note ? <Text style={[s.note, note.error && { color: C.bad }]}>{note.text}</Text> : null}
        {clash ? (
          <View style={s.clash}>
            {clash.skipped.map((x) => (
              <View key={x.trip_id} style={{ flexDirection: 'row', gap: 6 }}>
                <AlertTriangle size={15} color="#854F0B" style={{ marginTop: 1 }} />
                <Text style={s.clashText}><Text style={{ fontWeight: '800' }}>{x.ref_id ?? 'Trip'}</Text>{`: ${x.message}`}</Text>
              </View>
            ))}
            <View style={s.actions}>
              {busy === 'assign' ? <ActivityIndicator color={C.brand} /> : (
                <>
                  <SmallButton label="Assign anyway" icon={UserPlus} kind="main" onPress={() => assign(clash.target, clash.pick, clash.skipped.map((x) => x.trip_id), true)} />
                  <SmallButton label="Pick someone else" icon={RefreshCw} onPress={() => { setTarget({ ...clash.target, trips: clash.target.trips.filter((t) => clash.skipped.some((x) => x.trip_id === t.id)) }); setClash(null); }} />
                  <SmallButton label="Leave it" icon={X} onPress={() => setClash(null)} />
                </>
              )}
            </View>
          </View>
        ) : null}

        {invoicesOn.data && !draft ? (
          <>
            <Heading title="Billing" />
            <Card>
              <View style={s.figures}>
                <Figure label="Ready to bill" value={money(o.billing.to_bill_amount)} tone={o.billing.to_bill_count ? C.brand : undefined} />
                <Figure label="Invoiced" value={money(o.billing.invoiced_amount)} />
                <Figure label="Still owed" value={money(o.billing.outstanding)} tone={o.billing.outstanding > 0 ? '#854F0B' : undefined} />
              </View>
              <Text style={s.muted}>
                {o.billing.to_bill_count
                  ? `${o.billing.to_bill_count} done and not on an invoice · before VAT`
                  : o.billing.invoices.length ? 'Everything done so far is on an invoice' : 'Nothing done to bill yet'}
                {o.billing.no_price_count ? ` · ${o.billing.no_price_count} trip${o.billing.no_price_count === 1 ? '' : 's'} with no price` : ''}
              </Text>
              {o.billing.to_bill_count > 0 && !o.billing.draft_invoice ? (
                <View style={[s.actions, { marginTop: 10 }]}>
                  <SmallButton label="VAT 15%" icon={ReceiptText} kind={vat === 15 ? 'main' : 'ghost'} onPress={() => setVat(15)} />
                  <SmallButton label="VAT 0%" icon={ReceiptText} kind={vat === 0 ? 'main' : 'ghost'} onPress={() => setVat(0)} />
                </View>
              ) : null}
              {o.billing.to_bill_count > 0 ? (
                <View style={{ flexDirection: 'row', marginTop: 10 }}>
                  <BigButton icon={ReceiptText} busy={busy === 'bill'}
                    label={o.billing.draft_invoice ? `Add to ${o.billing.draft_invoice.ref_id}` : 'Make draft invoice'} onPress={bill} />
                </View>
              ) : null}
              {o.billing.invoices.map((inv) => (
                <TouchableOpacity key={inv.id} style={s.row} onPress={() => { tap(); router.push({ pathname: '/invoice-details', params: { id: inv.id } }); }} accessibilityRole="button" accessibilityLabel={`Invoice ${inv.ref_id ?? ''}`}>
                  <FileText size={16} color={C.sub} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.rowRef}>{inv.ref_id ?? 'Invoice'}</Text>
                    <Text style={s.rowSub}>{`${formatDay(inv.invoice_date)} · ${money(inv.total_amount)}${inv.status !== 'Draft' && inv.balance_due > 0 ? ` · owes ${money(inv.balance_due)}` : ''}`}</Text>
                  </View>
                  <Tag text={inv.status === 'PartiallyPaid' ? 'Part paid' : inv.status} tone={inv.status === 'Paid' ? 'good' : inv.status === 'Draft' ? 'muted' : inv.status === 'PartiallyPaid' ? 'warn' : 'info'} />
                  <ChevronRight size={15} color={C.faint} />
                </TouchableOpacity>
              ))}
            </Card>
          </>
        ) : null}

        {financeOn.data && !draft && o.partner_billing && (o.partner_billing.to_bill_count > 0 || o.partner_billing.bills.length > 0) ? (
          <>
            <Heading title="Partners' bills" />
            <Card>
              <View style={s.figures}>
                <Figure label="Owed, not billed" value={money(o.partner_billing.to_bill_amount)} tone={o.partner_billing.to_bill_count ? uiTone.violet.fg : undefined} />
              </View>
              <Text style={s.muted}>
                {o.partner_billing.to_bill_count
                  ? `${o.partner_billing.to_bill_count} finished, at the partner cost · before VAT`
                  : 'Everything finished is on a partner\'s bill'}
                {o.partner_billing.no_cost_count ? ` · ${o.partner_billing.no_cost_count} with no cost` : ''}
              </Text>
              {o.partner_billing.to_bill_count > 0 ? (
                <>
                  <View style={[s.actions, { marginTop: 10 }]}>
                    <SmallButton label="VAT 15%" icon={ReceiptText} kind={partnerVat === 15 ? 'main' : 'ghost'} onPress={() => setPartnerVat(15)} />
                    <SmallButton label="VAT 0%" icon={ReceiptText} kind={partnerVat === 0 ? 'main' : 'ghost'} onPress={() => setPartnerVat(0)} />
                  </View>
                  <View style={{ flexDirection: 'row', marginTop: 10 }}>
                    <BigButton icon={Handshake} busy={busy === 'partners'} label="Bill the partners" onPress={billPartners} color={uiTone.violet.dot} />
                  </View>
                </>
              ) : null}
              {o.partner_billing.bills.map((b) => (
                <TouchableOpacity key={b.id} style={s.row} onPress={() => { tap(); router.push({ pathname: '/bill-details', params: { id: b.id } } as any); }} accessibilityRole="button" accessibilityLabel={`Bill ${b.ref_id ?? ''}`}>
                  <Handshake size={16} color={uiTone.violet.dot} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.rowRef}>{b.ref_id ?? 'Bill'}</Text>
                    <Text style={s.rowSub} numberOfLines={1}>{b.provider ?? 'Partner'}</Text>
                  </View>
                  <CuePill look={partnerBillLook(b.status)} />
                  <ChevronRight size={15} color={C.faint} />
                </TouchableOpacity>
              ))}
            </Card>
          </>
        ) : null}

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

        {o.lines.map((l) => (
          <LineCard key={l.id} l={l} draft={draft} running={running} busy={busy}
            onTrip={(t) => router.push({ pathname: '/trip-details', params: { id: t.id } })}
            onWork={workAction}
            onCrew={(w) => router.push({ pathname: '/work-crew', params: { order: o.id, work: w.id } } as any)}
            onHours={(w) => router.push({ pathname: '/work-timesheet', params: { order: o.id, work: w.id } } as any)}
            onAssign={(trips, kind) => { setClash(null); setTarget({ line: l, trips, kind }); }} />
        ))}
        {draft ? <Text style={s.muted}>Nothing goes out until the order is confirmed. Trips are created without a driver; assign them as usual.</Text> : null}
      </ScrollView>
      <OrderAssignSheet
        order={o}
        target={target}
        onClose={() => setTarget(null)}
        onPick={(pick) => { const t = target!; setTarget(null); void assign(t, pick, t.trips.map((x) => x.id), false); }}
      />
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

function SmallButton({ label, icon: Icon, onPress, kind = 'ghost', disabled }: { label: string; icon: typeof Play; onPress: () => void; kind?: 'main' | 'ghost' | 'bad'; disabled?: boolean }) {
  const fg = kind === 'main' ? '#fff' : kind === 'bad' ? C.bad : C.ink;
  return (
    <TouchableOpacity
      style={[s.sBtn, kind === 'main' ? { backgroundColor: C.brand, borderColor: C.brand } : null, disabled && { opacity: 0.5 }]}
      onPress={() => { tap(); onPress(); }} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}>
      <Icon size={14} color={fg} strokeWidth={2.4} />
      <Text style={[s.sBtnText, { color: fg }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function LineCard({ l, draft, running, busy, onTrip, onWork, onCrew, onHours, onAssign }: {
  l: OrderLine; draft: boolean; running: boolean; busy: string | null;
  onTrip: (t: OrderTrip) => void; onWork: (w: OrderWork, a: WorkAction) => void; onCrew: (w: OrderWork) => void; onHours: (w: OrderWork) => void;
  onAssign: (trips: OrderTrip[], kind: 'driver' | 'truck') => void;
}) {
  const waiting = (l.trips ?? []).filter((t) => canAssignTrip(t, running) && !t.driver);
  const lm = draft ? l.planned : l.actual;
  const crew = l.service === 'Manpower';
  const supplied = l.fulfilment === 'ThirdParty' ? `Partner${l.provider ? `: ${l.provider.name}` : ''}` : l.service === 'Transport' ? 'Own fleet' : 'Our own';
  return (
    <View style={{ gap: 8 }}>
      <Heading title={`Service ${l.line_no}`} right={<Text style={[s.lineMoney, MONO, lm.margin < 0 && { color: C.bad }]}>{money(lm.margin)}</Text>} />
      <View style={s.card}>
        <ServiceLabel service={l.service} />
        <Text style={s.lineTitle}>{lineWhat(l)}{l.line_type ? ` · ${l.line_type}` : ''}</Text>
        <Text style={s.lineSub}>{`${l.route ?? '—'} · ${supplied}${l.unit_price != null ? ` · ${money(l.unit_price)} a ${crew ? 'person a ' : ''}${l.rate_unit.toLowerCase()}` : ''}`}</Text>
        {l.catalogue || l.specs_text ? (
          <Text style={s.specs}>{[l.catalogue ? `${l.catalogue.service} · ${l.catalogue.type}` : null, l.specs_text || null].filter(Boolean).join('  ·  ')}</Text>
        ) : null}
        <View style={s.lineFigs}>
          <Text style={s.lineFig}>{`Price ${money(lm.price)}`}</Text>
          <Text style={s.lineFig}>{`Cost ${money(lm.cost)}`}</Text>
          {running ? <Text style={s.lineFig}>{`${l.progress.done} of ${l.progress.wanted} done`}</Text> : null}
        </View>

        {waiting.length > 1 ? (
          <View style={[s.actions, { marginTop: 2 }]}>
            {busy === 'assign' ? <ActivityIndicator color={C.brand} /> : (
              <SmallButton label={`One driver for the ${waiting.length} trips without one`} icon={UserPlus} kind="main" onPress={() => onAssign(waiting, 'driver')} />
            )}
          </View>
        ) : null}
        {(l.trips ?? []).map((t) => {
          const assignable = canAssignTrip(t, running);
          return (
            <View key={t.id} style={s.tripBlock}>
              <TouchableOpacity style={[s.row, { borderTopWidth: 0, paddingTop: 0 }]} onPress={() => { tap(); onTrip(t); }} accessibilityRole="button" accessibilityLabel={`Trip ${t.ref_id ?? ''}`}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.rowRef}>{t.ref_id ?? 'Trip'}</Text>
                  <Text style={[s.rowSub, !t.is_third_party && !t.driver && running && { color: '#854F0B', fontWeight: '800' }]} numberOfLines={1}>
                    {t.is_third_party ? (t.partner?.name ?? 'Partner') : t.driver ? `${t.driver.name}${t.vehicle ? ` · ${t.vehicle.plate}` : ''}` : `Needs a driver${t.vehicle ? ` · ${t.vehicle.plate}` : ''}`}
                    {` · ${formatDayTime(t.planned_start)}`}
                  </Text>
                </View>
                <Tag text={TRIP_TEXT[t.status] ?? t.status} tone={TRIP_TONE[t.status] ?? 'muted'} />
                <ChevronRight size={15} color={C.faint} />
              </TouchableOpacity>
              {assignable ? (
                <View style={s.actions}>
                  <SmallButton label={t.driver ? 'Change driver' : 'Assign driver'} icon={UserPlus} kind={t.driver ? 'ghost' : 'main'} disabled={busy === 'assign'} onPress={() => onAssign([t], 'driver')} />
                  <SmallButton label={t.vehicle ? 'Change truck' : 'Truck'} icon={Truck} disabled={busy === 'assign'} onPress={() => onAssign([t], 'truck')} />
                </View>
              ) : null}
            </View>
          );
        })}

        {(l.works ?? []).map((w) => {
          const working = busy === w.id;
          return (
            <View key={w.id} style={[s.row, { flexDirection: 'column', alignItems: 'stretch', gap: 8 }, w.status === 'Cancelled' && { opacity: 0.55 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.rowRef}>{w.resource_label || `${crew ? 'Crew' : l.resource_type ?? 'Machine'} ${w.work_no}`}</Text>
                  <Text style={s.rowSub} numberOfLines={2}>
                    {[
                      crew ? `${w.headcount} people` : w.operator_name ? `Operator ${w.operator_name}` : '',
                      w.actual_start ? `Started ${formatDayTime(w.actual_start)}` : `Planned ${formatDayTime(w.planned_start)}`,
                      w.actual_end ? `Done ${formatDayTime(w.actual_end)}` : '',
                      w.timesheet?.units != null ? money(w.price) : `${unitsText(l.rate_unit, w.billed_units)} · ${money(w.price)}`,
                    ].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Tag text={w.late ? 'Not started' : WORK_TEXT[w.status]} tone={w.late ? 'warn' : WORK_TONE[w.status]} />
              </View>
              <CrewChips w={w} crew={crew} onName={() => onCrew(w)} />
              {w.timesheet?.units != null || w.timesheet?.days_open || w.partner_bill ? (
                <View style={s.crew}>
                  {w.timesheet?.units != null ? (
                    <UiTag tone="green" icon={ClipboardCheck} text={`${w.timesheet.units} ${l.rate_unit === 'Hour' ? 'h' : 'person-days'} signed`} />
                  ) : null}
                  {w.timesheet?.days_open && w.status !== 'Cancelled' ? (
                    <TouchableOpacity onPress={() => onHours(w)} accessibilityRole="button" accessibilityLabel="Open the hours to get the signature">
                      <UiTag tone="amber" icon={PenLine} text={workSheetLook({ ...w.timesheet, units: null }, l.rate_unit)!.label} />
                    </TouchableOpacity>
                  ) : null}
                  {w.partner_bill ? (() => {
                    const look = partnerBillLook(w.partner_bill.status);
                    return <UiTag tone={look.cue === 'quiet' ? 'violet' : CUE_TONE[look.cue]} icon={Handshake} text={`${w.partner_bill.ref_id ?? 'Partner bill'} · ${look.label}`} />;
                  })() : null}
                </View>
              ) : null}
              {running ? (
                <View style={s.actions}>
                  {working ? <ActivityIndicator color={C.brand} /> : (
                    <>
                      {w.status === 'Planned' ? <SmallButton label="Start" icon={Play} kind="main" onPress={() => onWork(w, 'start')} /> : null}
                      {w.status === 'InProgress' ? <SmallButton label="Finish" icon={Square} kind="main" onPress={() => onWork(w, 'finish')} /> : null}
                      {w.status === 'Planned' ? <SmallButton label="Finish" icon={Square} onPress={() => onWork(w, 'finish')} /> : null}
                      {w.invoice ? <Text style={s.rowSub}>{`On ${w.invoice.ref_id ?? 'an invoice'} · ${w.invoice.status === 'PartiallyPaid' ? 'part paid' : w.invoice.status.toLowerCase()}`}</Text> : null}
                      {w.status !== 'Cancelled' && l.rate_unit !== 'Job' ? <SmallButton label="Hours" icon={ClipboardCheck} kind={w.status === 'InProgress' ? 'main' : 'ghost'} onPress={() => onHours(w)} /> : null}
                      {w.status !== 'Cancelled' ? <SmallButton label={crew ? 'Crew' : 'Operator'} icon={Users} onPress={() => onCrew(w)} /> : null}
                      {w.status === 'Planned' || w.status === 'InProgress' ? <SmallButton label="Cancel" icon={X} kind="bad" onPress={() => onWork(w, 'cancel')} /> : null}
                      {(w.status === 'Done' || w.status === 'Cancelled') && !w.invoice ? <SmallButton label="Reopen" icon={RotateCcw} onPress={() => onWork(w, 'reopen')} /> : null}
                    </>
                  )}
                </View>
              ) : null}
            </View>
          );
        })}
        {draft && l.service !== 'Transport' ? <Text style={s.rowSub}>{crew ? `A crew of ${l.quantity}` : `${l.quantity} machine${l.quantity === 1 ? '' : 's'}`} will be listed once the order is confirmed.</Text> : null}
      </View>
    </View>
  );
}

/**
 * Named people on a machine / crew, each in their state's colour (memberLook — the same as the
 * web): Iqama expired red, double-booked amber, a partner's violet, our own grey; the lead crowned.
 * "+N to name" opens the crew picker.
 */
function CrewChips({ w, crew, onName }: { w: OrderWork; crew: boolean; onName: () => void }) {
  const members = w.members ?? [];
  const open = crew && w.status !== 'Cancelled' ? Math.max(0, w.headcount - members.length) : 0;
  if (!members.length && !open) return null;
  return (
    <View style={s.crew}>
      {members.map((m) => {
        const look = memberLook(m);
        const alert = look.cue === 'bad' || look.cue === 'warn';
        return (
          <View key={m.id} style={m.unavailable ? { opacity: 0.6 } : null}
            accessibilityLabel={`${m.name}${m.is_lead ? ', lead' : ''}${alert ? `, ${look.label}` : ''}`}>
            <UiTag tone={CUE_TONE[look.cue]} icon={look.cue === 'bad' ? ShieldAlert : look.cue === 'warn' ? AlertTriangle : m.is_lead ? Crown : undefined}
              text={`${m.name}${m.is_lead && alert ? ' · lead' : ''}`} />
          </View>
        );
      })}
      {open ? (
        <TouchableOpacity onPress={() => { tap(); onName(); }} accessibilityRole="button" style={s.toName}>
          <UserPlus size={12} color={uiTone.amber.fg} strokeWidth={2.4} />
          <Text style={s.toNameText}>{members.length ? `+${open} to name` : `${open} to name`}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  crew: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  toName: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: uiTone.amber.dot },
  toNameText: { fontSize: 12, fontWeight: '700', color: uiTone.amber.fg },
  safe: { flex: 1, backgroundColor: C.page },
  page: { flex: 1, backgroundColor: C.page },
  center: { alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 14, paddingTop: 8, gap: 12 },
  muted: { fontSize: 12.5, fontWeight: '600', color: C.sub, marginTop: 8 },
  note: { fontSize: 13, fontWeight: '700', color: C.ok, textAlign: 'center' },
  figures: { flexDirection: 'row', gap: 12 },
  figLabel: { fontSize: 11.5, fontWeight: '700', color: C.sub },
  figValue: { fontSize: 17, fontWeight: '800', color: C.ink, marginTop: 2 },
  bar: { flexDirection: 'row', height: 6, borderRadius: 3, backgroundColor: C.field, overflow: 'hidden', marginTop: 10 },
  warn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FAEEDA', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  warnText: { flex: 1, fontSize: 13, fontWeight: '700', color: '#854F0B' },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 6, ...shadow },
  lineTitle: { fontSize: 15, fontWeight: '800', color: C.ink, marginTop: 4 },
  lineSub: { fontSize: 12.5, fontWeight: '600', color: C.sub },
  specs: { fontSize: 12.5, fontWeight: '700', color: C.ink, backgroundColor: C.field, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, overflow: 'hidden' },
  lineFigs: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 4 },
  lineFig: { fontSize: 12.5, fontWeight: '700', color: C.ink },
  lineMoney: { fontSize: 13, fontWeight: '800', color: C.ok },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  rowRef: { fontSize: 14, fontWeight: '800', color: C.ink },
  rowSub: { fontSize: 12.5, fontWeight: '600', color: C.sub, marginTop: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tripBlock: { gap: 8, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  clash: { gap: 8, backgroundColor: '#FAEEDA', borderRadius: 14, padding: 12 },
  clashText: { flex: 1, fontSize: 13, fontWeight: '600', color: '#854F0B' },
  sBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, minHeight: 38 },
  sBtnText: { fontSize: 13, fontWeight: '800' },
});
