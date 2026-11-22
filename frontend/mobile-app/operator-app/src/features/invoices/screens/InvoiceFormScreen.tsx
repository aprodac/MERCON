/**
 * Route: /invoice-create — a new invoice (optionally ?customer=…&trips=id,id from "Ready to bill"),
 * or ?id=… to edit a draft. Laid out like Create trip: the customer (with what they already owe),
 * the dates — payment terms set the due date from the customer's own terms — and VAT; the
 * customer's completed trips not billed yet, ticked to add them (the price is always the trip's
 * billing amount, as on the web); extra lines of your own (description, quantity, rate); notes
 * and terms. The bottom bar shows subtotal, VAT and total; save as a draft, or save and issue.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, KeyboardAvoidingView, Platform, TouchableOpacity, ActivityIndicator, TextInput } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Check, FileText, ListPlus, Percent, Plus, Route as RouteIcon, SquareUserRound, StickyNote, Trash2 } from 'lucide-react-native';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { operatorService } from '../../../lib/operator';
import { tap, type PickerOption } from '../../trips/create/components/ui';
import { Face } from '../../reports/reportUi';
import { C, FormHeader, Label, NO_OUTLINE, PickField, Row, SaveBar, Section, TextField, f, sar } from '../../costs/formUi';
import { financeApi, type BillableTrip, type InvoiceDetail, type NewLine } from '../../finance/financeApi';
import { DateField, MONO, Segments, addDaysYmd, daysBetween, money, riyadhYmd, todayYmd, ymdText } from '../../finance/financeUi';

const TERMS: { value: string; label: string; days: number | null }[] = [
  { value: 'receipt', label: 'Due on receipt', days: 0 },
  { value: 'net15', label: 'Net 15', days: 15 },
  { value: 'net30', label: 'Net 30', days: 30 },
  { value: 'net45', label: 'Net 45', days: 45 },
  { value: 'net60', label: 'Net 60', days: 60 },
  { value: 'net90', label: 'Net 90', days: 90 },
  { value: 'custom', label: 'Pick a date', days: null },
];
/** The terms option for a customer's terms text ("Net 30", "Due on receipt"). */
function termsFor(text: string | null | undefined): string {
  if (!text) return 'net30';
  if (/receipt|immediate|cash/i.test(text)) return 'receipt';
  const m = text.match(/(\d{1,3})/);
  const hit = m ? TERMS.find((t) => t.days === Number(m[1])) : null;
  return hit?.value ?? 'net30';
}

interface ManualLine { key: string; description: string; quantity: string; rate: string }
const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
let lineKey = 0;
const newLine = (l?: Partial<ManualLine>): ManualLine => ({ key: `l${++lineKey}`, description: '', quantity: '1', rate: '', ...l });

export default function InvoiceFormScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; customer?: string; trips?: string }>();
  const editId = typeof params.id === 'string' && params.id ? params.id : null;
  const draft = useQuery({ queryKey: ['invoices', 'one', editId], queryFn: () => financeApi.invoice(editId!), enabled: !!editId });
  if (editId && !draft.data) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <FormHeader title="Edit draft" onBack={() => router.back()} />
        <View style={[s.page, { alignItems: 'center', justifyContent: 'center' }]}>{draft.isError ? <Text style={f.hint}>Couldn’t load this invoice.</Text> : <ActivityIndicator color={C.brand} />}</View>
      </SafeAreaView>
    );
  }
  return (
    <InvoiceForm
      key={editId ?? 'new'}
      editId={editId}
      draft={draft.data ?? null}
      startCustomer={typeof params.customer === 'string' ? params.customer : ''}
      startTrips={typeof params.trips === 'string' && params.trips ? params.trips.split(',') : []}
    />
  );
}

function InvoiceForm({ editId, draft: d, startCustomer, startTrips }: { editId: string | null; draft: InvoiceDetail | null; startCustomer: string; startTrips: string[] }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  // Edit: the form starts from the saved draft.
  const [customerId, setCustomerId] = useState(d?.customerId ?? startCustomer);
  const [invoiceDate, setInvoiceDate] = useState(d ? riyadhYmd(d.invoice_date) : todayYmd());
  /** null = follow the customer's own payment terms. */
  const [termsPick, setTermsPick] = useState<string | null>(d ? 'custom' : null);
  const [customDue, setCustomDue] = useState(d?.due_date ? riyadhYmd(d.due_date) : '');
  const [vat, setVat] = useState<'15' | '0'>(d && d.tax_rate <= 0 ? '0' : '15');
  const [picked, setPicked] = useState<Set<string>>(() => new Set(d ? d.lines.filter((l) => l.tripId).map((l) => l.tripId!) : startTrips));
  const [lines, setLines] = useState<ManualLine[]>(() => (d ? d.lines.filter((l) => !l.tripId).map((l) => newLine({ description: l.description, quantity: String(l.quantity), rate: String(l.rate) })) : []));
  const [notes, setNotes] = useState(d?.notes ?? '');
  const [termsText, setTermsText] = useState(d?.terms ?? '');
  const [po, setPo] = useState(d?.po_number ?? '');
  const [busy, setBusy] = useState<null | 'draft' | 'issue'>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const customers = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup(), staleTime: 10 * 60_000 });
  const customer = customers.data?.find((c) => c.id === customerId) ?? null;
  const trips = useQuery({ queryKey: ['invoices', 'billable', customerId, editId], queryFn: () => financeApi.billableTrips(customerId, editId), enabled: !!customerId });
  const unbilled = useQuery({ queryKey: ['invoices', 'unbilled'], queryFn: () => financeApi.unbilled() });
  const summary = useQuery({ queryKey: ['invoices', 'customer-owes', customerId], queryFn: () => financeApi.invoices({ status: 'unpaid' }), enabled: !!customerId, select: (rows) => rows.filter((r) => r.customerId === customerId) });

  // Terms follow the customer until picked by hand; the due date follows the invoice date and terms.
  const terms = termsPick ?? termsFor(customer?.payment_terms);
  const termDays = TERMS.find((x) => x.value === terms)?.days ?? null;
  const dueDate = termDays === null ? customDue : addDaysYmd(invoiceDate, termDays);

  // Trips other drafts already hold are not billable here (the unbilled list leaves them out).
  const billable = useMemo(() => {
    const free = unbilled.data ? new Set(unbilled.data.customers.flatMap((c) => c.trip_ids)) : null;
    const mine = editId ? new Set(d?.lines.filter((l) => l.tripId).map((l) => l.tripId!) ?? []) : new Set<string>();
    return (trips.data ?? []).filter((t) => !free || free.has(t.id) || mine.has(t.id) || t.billing_amount <= 0)
      .sort((a, b) => (b.actual_end ?? b.planned_start ?? '').localeCompare(a.actual_end ?? a.planned_start ?? ''));
  }, [trips.data, unbilled.data, d, editId]);
  const rate = Number(vat);
  // Only this customer's priced, billable trips count (picks from another customer drop out).
  const tripLines = billable.filter((t) => picked.has(t.id) && t.billing_amount > 0);
  const manual = lines.map((l) => ({ ...l, q: Number(l.quantity) || 0, r: Number(l.rate) || 0 }));
  const subtotal = r2(tripLines.reduce((a, t) => a + t.billing_amount, 0) + manual.reduce((a, l) => a + r2(l.q * l.r), 0));
  const tax = r2(tripLines.reduce((a, t) => a + r2(t.billing_amount * rate / 100), 0) + manual.reduce((a, l) => a + r2(r2(l.q * l.r) * rate / 100), 0));
  const total = r2(subtotal + tax);
  const owes = (summary.data ?? []).reduce((a, i) => a + i.balance_due, 0);

  const badLine = manual.find((l) => (l.description.trim() || l.r) && (!l.description.trim() || !(l.q > 0)));
  const usedLines = manual.filter((l) => l.description.trim() && l.q > 0);
  const problems = [
    !customerId && 'Choose the customer',
    customerId && !tripLines.length && !usedLines.length && 'Tick a trip or add a line',
    badLine && 'Each line needs a description and a quantity',
    dueDate && dueDate < invoiceDate && 'Due date is before the invoice date',
  ].filter(Boolean) as string[];

  const toggle = (t: BillableTrip) => {
    if (t.billing_amount <= 0) return;
    tap();
    setPicked((p) => { const n = new Set(p); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; });
  };
  const pricedTrips = billable.filter((t) => t.billing_amount > 0);
  const allOn = pricedTrips.length > 0 && pricedTrips.every((t) => picked.has(t.id));

  const save = async (issue: boolean) => {
    if (problems.length || busy) return;
    setBusy(issue ? 'issue' : 'draft');
    const body = {
      invoice_date: `${invoiceDate}T12:00:00+03:00`,
      due_date: dueDate ? `${dueDate}T12:00:00+03:00` : null,
      tax_rate: rate,
      currency: 'SAR',
      tripIds: tripLines.map((t) => t.id),
      lines: usedLines.map<NewLine>((l) => ({ description: l.description.trim(), quantity: l.q, rate: l.r })),
      notes: notes.trim() || null,
      po_number: po.trim() || null,
      terms: termsText.trim() || null,
    };
    let id = editId;
    try {
      if (editId) await financeApi.updateDraft(editId, body);
      else id = (await financeApi.createDraft({ ...body, customerId })).id;
      if (issue) await financeApi.issue(id!);
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['dashboard', 'actions', 'invoices'] });
      router.replace({ pathname: '/invoice-details', params: { id: id!, saved: issue ? 'issued' : 'draft' } });
    } catch (e) {
      // A draft that saved but could not be issued is still there — open it rather than lose it.
      if (issue && id && !editId) {
        qc.invalidateQueries({ queryKey: ['invoices'] });
        router.replace({ pathname: '/invoice-details', params: { id, saved: 'issue-failed', reason: (e as Error).message } });
        return;
      }
      setToast({ text: (e as Error).message, error: true });
    } finally {
      setBusy(null);
    }
  };

  const customerOptions: PickerOption[] = (customers.data ?? []).filter((c) => c.isActive !== false || c.id === customerId).map((c) => ({
    value: c.id, label: c.name, sub: c.payment_terms ? `Terms: ${c.payment_terms}` : undefined,
    leading: <Face kind="customer" name={c.name} image={c.logo_url ?? null} size={30} />,
  }));
  const dueIn = dueDate ? daysBetween(invoiceDate, dueDate) : null;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title={editId ? `Edit ${d?.ref_id ?? 'draft'}` : 'New invoice'} sub={editId ? 'Draft — not sent yet' : 'Bill trips or your own lines'} onBack={() => router.back()} />
      <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 210 + insets.bottom }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <Section icon={SquareUserRound} tone="violet" title="Customer">
            {editId ? (
              <View style={[f.field, f.pick]}>
                <Face kind="customer" name={d?.customer?.name ?? ''} size={30} />
                <Text style={[f.pickText, { flex: 1 }]} numberOfLines={1}>{d?.customer?.name}</Text>
              </View>
            ) : (
              <PickField label="" title="Bill to" value={customerId} onChange={(v) => { setCustomerId(v); setTermsPick(null); }} options={customerOptions} placeholder={customers.isLoading ? 'Loading customers…' : 'Choose a customer'} />
            )}
            {customerId && owes > 0 ? <Text style={f.hint}>{`Already owes ${money(owes)} on ${summary.data?.length} unpaid invoice${summary.data?.length === 1 ? '' : 's'}.`}</Text> : null}
          </Section>

          <Section icon={CalendarClock} tone="blue" title="Dates & VAT">
            <Row>
              <DateField label="Invoice date" value={invoiceDate} onChange={setInvoiceDate} />
              <PickField label="Payment terms" title="Payment terms" value={terms} onChange={(v) => { if (v === 'custom') setCustomDue(dueDate); setTermsPick(v); }} options={TERMS.map((t) => ({ value: t.value, label: t.label }))} style={{ flex: 1, minWidth: 0 }} />
            </Row>
            <DateField
              label="Due date"
              value={dueDate}
              onChange={(v) => { setCustomDue(v); setTermsPick('custom'); }}
              hint={dueIn !== null ? (dueIn === 0 ? 'Due the same day' : `${dueIn} days after the invoice date`) : null}
            />
            <View>
              <Label>VAT</Label>
              <Segments<'15' | '0'> value={vat} onChange={setVat} options={[{ value: '15', label: '15% VAT', icon: Percent }, { value: '0', label: 'No VAT (0%)' }]} />
            </View>
          </Section>

          <Section
            icon={RouteIcon}
            tone="green"
            title={`Trips${tripLines.length ? ` · ${tripLines.length}` : ''}`}
            right={pricedTrips.length > 1 ? (
              <TouchableOpacity onPress={() => { tap(); setPicked(allOn ? new Set() : new Set(pricedTrips.map((t) => t.id))); }} hitSlop={8} accessibilityRole="button">
                <Text style={f.link}>{allOn ? 'Clear' : 'Select all'}</Text>
              </TouchableOpacity>
            ) : undefined}
          >
            {!customerId ? (
              <Text style={f.hint}>Choose the customer to see their completed trips not billed yet.</Text>
            ) : trips.isLoading ? (
              <ActivityIndicator color={C.brand} />
            ) : !billable.length ? (
              <Text style={f.hint}>No completed trips to bill for this customer. Add your own lines below.</Text>
            ) : (
              <View style={s.trips}>
                {billable.map((t, i) => {
                  const on = picked.has(t.id);
                  const noPrice = t.billing_amount <= 0;
                  return (
                    <TouchableOpacity key={t.id} style={[s.trip, i > 0 && s.tripLine, noPrice && { opacity: 0.5 }]} onPress={() => toggle(t)} disabled={noPrice} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: noPrice }}>
                      <View style={[s.check, on && s.checkOn]}>{on ? <Check size={13} color="#fff" strokeWidth={3} /> : null}</View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.tripRef} numberOfLines={1}>{`${t.ref_id ?? 'Trip'}${t.plate ? ` · ${t.plate}` : ''}`}</Text>
                        <Text style={s.tripSub} numberOfLines={1}>{[[t.origin, t.destination].filter(Boolean).join(' → '), ymdText(t.actual_end ?? t.planned_start, false)].filter(Boolean).join(' · ')}</Text>
                      </View>
                      <Text style={[s.tripAmount, MONO, noPrice && { color: C.warn, fontSize: 12 }]}>{noPrice ? 'No price' : sar(t.billing_amount)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </Section>

          <Section icon={ListPlus} tone="amber" title="Other lines">
            {lines.map((l) => {
              const amt = r2((Number(l.quantity) || 0) * (Number(l.rate) || 0));
              return (
                <View key={l.key} style={s.line}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TextInput
                      value={l.description}
                      onChangeText={(v) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, description: v } : x)))}
                      placeholder="Description (e.g. Waiting charge)"
                      placeholderTextColor={C.faint}
                      style={[s.lineDesc, NO_OUTLINE]}
                      accessibilityLabel="Line description"
                    />
                    <TouchableOpacity onPress={() => { tap(); setLines((ls) => ls.filter((x) => x.key !== l.key)); }} hitSlop={10} accessibilityLabel="Remove line"><Trash2 size={17} color={C.bad} /></TouchableOpacity>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <MiniNum label="Qty" value={l.quantity} onChange={(v) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: v } : x)))} />
                    <Text style={s.times}>×</Text>
                    <MiniNum label="Rate SAR" value={l.rate} onChange={(v) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, rate: v } : x)))} wide />
                    <Text style={[s.lineAmt, MONO]}>{`= ${sar(amt)}`}</Text>
                  </View>
                </View>
              );
            })}
            <TouchableOpacity style={s.addLine} onPress={() => { tap(); setLines((ls) => [...ls, newLine()]); }} accessibilityRole="button">
              <Plus size={16} color={C.brand} />
              <Text style={f.link}>Add a line</Text>
            </TouchableOpacity>
          </Section>

          <Section icon={StickyNote} tone="gray" title="PO, notes & terms">
            <TextField label="PO number (their purchase order)" value={po} onChange={setPo} placeholder="Optional — printed as “PO No”" />
            <TextField label="Note to the customer" value={notes} onChange={setNotes} placeholder="Optional — shows on the invoice" multiline />
            <TextField label="Terms and conditions" value={termsText} onChange={setTermsText} placeholder="Optional" multiline />
          </Section>

          <View style={s.foot}><FileText size={13} color={C.faint} /><Text style={s.footText}>A draft can still be changed. Issuing gives it its number for good and posts it to the ledger.</Text></View>
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveBar
        primary="Save & issue"
        onPrimary={() => save(true)}
        secondary="Save draft"
        onSecondary={() => save(false)}
        busy={busy !== null}
        disabled={problems.length > 0}
        note={problems.join(' · ') || null}
        figures={[
          { label: 'Subtotal', value: sar(subtotal) },
          { label: `VAT ${rate}%`, value: sar(tax) },
          { label: 'Total', value: `SAR ${sar(total)}` },
        ]}
        pill={{ text: `${tripLines.length + usedLines.length} line${tripLines.length + usedLines.length === 1 ? '' : 's'}`, tone: 'none' }}
      />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function MiniNum({ label, value, onChange, wide }: { label: string; value: string; onChange: (v: string) => void; wide?: boolean }) {
  return (
    <View style={[s.mini, wide && { flex: 1.4 }]}>
      <Text style={s.miniLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={(t) => onChange(t.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))}
        keyboardType="decimal-pad"
        placeholder="0"
        placeholderTextColor={C.faint}
        style={[s.miniInput, MONO, NO_OUTLINE]}
        accessibilityLabel={label}
      />
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: C.page },
  body: { padding: 12, gap: 10 },
  trips: { backgroundColor: C.field, borderRadius: 14 },
  trip: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11 },
  tripLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  check: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, borderColor: C.faint, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  checkOn: { backgroundColor: C.brand, borderColor: C.brand },
  tripRef: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  tripSub: { fontSize: 12, fontWeight: '600', color: C.sub, marginTop: 1 },
  tripAmount: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  line: { backgroundColor: C.field, borderRadius: 14, padding: 10, gap: 8 },
  lineDesc: { flex: 1, fontSize: 15, fontWeight: '600', color: C.ink, paddingVertical: 6, paddingHorizontal: 4, backgroundColor: '#fff', borderRadius: 10 },
  times: { fontSize: 15, color: C.sub, fontWeight: '700' },
  lineAmt: { fontSize: 14, fontWeight: '800', color: C.ink, minWidth: 70, textAlign: 'right' },
  mini: { flex: 1, backgroundColor: '#fff', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 },
  miniLabel: { fontSize: 10.5, fontWeight: '700', color: C.sub },
  miniInput: { fontSize: 15, fontWeight: '700', color: C.ink, paddingVertical: 2 },
  addLine: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 6 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6 },
  footText: { fontSize: 12, color: C.faint, fontWeight: '500', flex: 1 },
});
