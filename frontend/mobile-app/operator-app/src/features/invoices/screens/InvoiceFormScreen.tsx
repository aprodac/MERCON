/**
 * Route: /invoice-create — a new invoice (optionally ?customer=…&trips=id,id from "Ready to bill"),
 * or ?id=… to edit a draft.
 *
 * Top to bottom:
 *   Customer — picked from a list with logos; then a card with their payment terms and where they
 *     stand: what they owe, how much of it is overdue, and their last invoice.
 *   Dates & VAT — invoice date, payment terms (default: the customer's own) → due date; VAT 15% / 0%.
 *   Trips — a short card: what is ready to bill, one-tap picks (all of them, or one month), and the
 *     trips ticked so far (remove with ×). "Choose trips" opens a full-screen picker (TripPickerSheet:
 *     search, month / ticked filters, sticky month headers) so the form itself stays short. The price
 *     is always the trip's billing amount, as on the web.
 *   Other charges — one-tap common charges (waiting, detention, loading…) or your own line, each
 *     with quantity × rate, an optional discount % and its own VAT (the invoice's, or 0%).
 *   PO, notes & terms.
 *   Invoice summary — subtotal, discounts, VAT, total, and what the customer will owe after it.
 * Save as a draft, or save and issue — issuing is held back (with the reason) while the ledger
 * accounts it posts to are not set up.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, KeyboardAvoidingView, Platform, TouchableOpacity, ActivityIndicator, TextInput } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, CalendarClock, Check, ChevronRight, FileText, ListChecks, ListPlus, Percent, Plus, Receipt, Route as RouteIcon, SquareUserRound, StickyNote, Trash2, X,
} from 'lucide-react-native';
import { Toast } from '@mercon/mobile-shared/components/Toast';
import { operatorService } from '../../../lib/operator';
import { niceName, tap, type PickerOption } from '../../trips/create/components/ui';
import { Face } from '../../reports/reportUi';
import { C, FormHeader, Label, NO_OUTLINE, PickField, Row, SaveBar, Section, TextField, f, sar } from '../../costs/formUi';
import { financeApi, type BillableTrip, type InvoiceDetail, type InvoiceStyle, type NewLine } from '../../finance/financeApi';
import { DateField, MONO, Segments, addDaysYmd, daysBetween, money, riyadhYmd, todayYmd, ymdText } from '../../finance/financeUi';
import { TripPickerSheet, monthLabel, tripMonth, tripRoute } from '../components/TripPickerSheet';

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

/** Charges a trucking invoice often carries besides the trips — one tap adds the line. */
const QUICK_CHARGES = ['Waiting charge', 'Detention', 'Loading / offloading', 'Extra stop', 'Fuel surcharge', 'Toll recharge'];

/** vat: 'inv' = the invoice's rate; '0' = no VAT on this line. */
interface ManualLine { key: string; description: string; quantity: string; rate: string; discount: string; vat: 'inv' | '0'; /** Job-order work this line bills; kept so it isn't billed twice. */ jobOrderWorkId?: string }
const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
let lineKey = 0;
const newLine = (l?: Partial<ManualLine>): ManualLine => ({ key: `l${++lineKey}`, description: '', quantity: '1', rate: '', discount: '', vat: 'inv', ...l });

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
  const [lines, setLines] = useState<ManualLine[]>(() => (d ? d.lines.filter((l) => !l.tripId).map((l) => newLine({
    description: l.description, quantity: String(l.quantity), rate: String(l.rate),
    ...((l as { jobOrderWorkId?: string | null }).jobOrderWorkId ? { jobOrderWorkId: (l as { jobOrderWorkId?: string | null }).jobOrderWorkId! } : {}),
    discount: l.discount_pct ? String(l.discount_pct) : '', vat: l.tax_rate === 0 && d.tax_rate > 0 ? '0' : 'inv',
  })) : []));
  // Extra charges of the ticked trips are billed unless left off here. A saved draft starts with
  // the ones it billed ticked; a charge tapped on/off is remembered by its id.
  const draftTrips = useMemo(() => new Set(d?.lines.map((l) => l.tripId).filter((x): x is string => !!x) ?? []), [d]);
  const draftBilled = useMemo(() => new Set(d?.lines.map((l) => l.tripChargeId).filter((x): x is string => !!x) ?? []), [d]);
  const [chargeOn, setChargeOn] = useState<Map<string, boolean>>(() => new Map());
  const [notes, setNotes] = useState(d?.notes ?? '');
  /** Price per trip × trips, or the quotation's monthly price; null = the customer's own way. */
  const [style, setStyle] = useState<InvoiceStyle | null>(d?.line_style ?? null);
  // Bill one period (TestFlight 15 Dec: "Date of the invoice included, eg Nov 1 to Nov 30 / Nov 5 to Nov 30"):
  // the trips finished in it are ticked, and the period goes in the note while the note is empty.
  const [tripFrom, setTripFrom] = useState('');
  const [tripTo, setTripTo] = useState('');
  const [autoNote, setAutoNote] = useState('');
  const [termsText, setTermsText] = useState(d?.terms ?? '');
  const [po, setPo] = useState(d?.po_number ?? '');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState<null | 'draft' | 'issue'>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const customers = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup(), staleTime: 10 * 60_000 });
  const customer = customers.data?.find((c) => c.id === customerId) ?? null;
  const trips = useQuery({ queryKey: ['invoices', 'billable', customerId, editId], queryFn: () => financeApi.billableTrips(customerId, editId), enabled: !!customerId });
  const unbilled = useQuery({ queryKey: ['invoices', 'unbilled'], queryFn: () => financeApi.unbilled() });
  const history = useQuery({ queryKey: ['invoices', 'customer-history', customerId], queryFn: () => financeApi.invoices({ status: 'all' }), enabled: !!customerId, select: (rows) => rows.filter((r) => r.customerId === customerId && r.id !== editId) });
  const ledger = useQuery({ queryKey: ['invoices', 'ledger-setup'], queryFn: () => financeApi.invoiceLedgerSetup(), staleTime: 5 * 60_000, retry: false });

  // Terms follow the customer until picked by hand; the due date follows the invoice date and terms.
  const terms = termsPick ?? termsFor(customer?.payment_terms);
  const termDays = TERMS.find((x) => x.value === terms)?.days ?? null;
  const dueDate = termDays === null ? customDue : addDaysYmd(invoiceDate, termDays);

  /* ── Where the customer stands ── */
  const today = todayYmd();
  const open = (history.data ?? []).filter((i) => i.balance_due > 0.004 && i.status !== 'Draft' && i.status !== 'Void');
  const owes = open.reduce((a, i) => a + i.balance_due, 0);
  const overdue = open.filter((i) => i.due_date && riyadhYmd(i.due_date) < today).reduce((a, i) => a + i.balance_due, 0);
  const lastInvoice = (history.data ?? []).filter((i) => i.status !== 'Draft' && i.status !== 'Void').sort((a, b) => b.invoice_date.localeCompare(a.invoice_date))[0] ?? null;

  /* ── Trips ── */
  // Trips other drafts already hold are not billable here (the unbilled list leaves them out).
  const billable = useMemo(() => {
    const free = unbilled.data ? new Set(unbilled.data.customers.flatMap((c) => c.trip_ids)) : null;
    const mine = editId ? new Set(d?.lines.filter((l) => l.tripId).map((l) => l.tripId!) ?? []) : new Set<string>();
    return (trips.data ?? []).filter((t) => !free || free.has(t.id) || mine.has(t.id) || t.billing_amount <= 0)
      .sort((a, b) => (b.actual_end ?? b.planned_start ?? '').localeCompare(a.actual_end ?? a.planned_start ?? ''));
  }, [trips.data, unbilled.data, d, editId]);
  const ready = useMemo(() => billable.filter((t) => t.billing_amount > 0), [billable]);
  // One-tap picks for the latest months that have priced trips (newest first).
  const monthPicks = useMemo(() => {
    const g = new Map<string, BillableTrip[]>();
    for (const t of ready) g.set(tripMonth(t), [...(g.get(tripMonth(t)) ?? []), t]);
    return [...g.entries()].slice(0, 3);
  }, [ready]);

  const tripDay = (t: BillableTrip) => { const at = t.actual_end ?? t.planned_start; return at && !Number.isNaN(Date.parse(at)) ? riyadhYmd(at) : ''; };
  const inPeriod = (t: BillableTrip, from: string, to: string) => { const day = tripDay(t); return !!day && (!from || day >= from) && (!to || day <= to); };
  const periodTrips = tripFrom || tripTo ? ready.filter((t) => inPeriod(t, tripFrom, tripTo)) : [];
  const applyPeriod = (from: string, to: string) => {
    tap();
    setTripFrom(from);
    setTripTo(to);
    if (from && to && from > to) return;
    if (from || to) setPicked(new Set(ready.filter((t) => inPeriod(t, from, to)).map((t) => t.id)));
    const yr = (v: string) => v.slice(0, 4) !== todayYmd().slice(0, 4);
    const text = from && to ? `Trips ${ymdText(from, yr(from))} – ${ymdText(to, yr(to))}` : '';
    if (!notes.trim() || notes === autoNote) { setNotes(text); setAutoNote(text); }
  };

  const rate = Number(vat);
  // Only this customer's priced, billable trips count (picks from another customer drop out).
  const tripLines = billable.filter((t) => picked.has(t.id) && t.billing_amount > 0);
  const manual = lines.map((l) => {
    const q = Number(l.quantity) || 0;
    const r = Number(l.rate) || 0;
    const disc = Math.min(100, Math.max(0, Number(l.discount) || 0));
    const gross = r2(q * r);
    const net = r2(gross * (1 - disc / 100));
    const lineRate = l.vat === '0' ? 0 : rate;
    return { ...l, q, r, disc, gross, net, lineRate, tax: r2((net * lineRate) / 100) };
  });
  // The server lays the trips out as invoice rows: the totals here are what gets saved and printed.
  const layoutIds = tripLines.map((t) => t.id);
  const layoutQuery = useQuery({
    queryKey: ['invoices', 'layout', customerId, editId, rate, style, layoutIds.join(), tripLines.map((t) => t.billing_amount).join()],
    queryFn: () => financeApi.layout({ customerId, ...(editId ? { invoiceId: editId } : {}), tripIds: layoutIds, tax_rate: rate, ...(style ? { line_style: style } : {}) }),
    enabled: !!customerId && layoutIds.length > 0,
    placeholderData: keepPreviousData,
  });
  const layout = layoutIds.length ? layoutQuery.data : undefined;
  const layoutPending = layoutIds.length > 0 && (layoutQuery.isFetching || !layout);
  const shownStyle: InvoiceStyle = style ?? layout?.style ?? 'TRIPS';
  const tripsSum = layout?.totals.subtotal ?? r2(tripLines.reduce((a, t) => a + t.billing_amount, 0));
  const extras = tripLines.flatMap((t) => t.charges.map((c) => ({
    ...c, tripId: t.id, tripRef: t.ref_id ?? 'Trip',
    on: chargeOn.get(c.id) ?? (editId && draftTrips.has(t.id) ? draftBilled.has(c.id) : true),
  })));
  const billedExtras = extras.filter((c) => c.on);
  const extrasSum = r2(billedExtras.reduce((a, c) => a + c.amount, 0));
  const grossSum = r2(tripsSum + extrasSum + manual.reduce((a, l) => a + l.gross, 0));
  const discount = r2(manual.reduce((a, l) => a + (l.gross - l.net), 0));
  const subtotal = r2(grossSum - discount);
  // Each trip and each billed extra charge is its own line on the invoice, VAT rounded per line
  const tax = r2(
    (layout?.totals.tax_amount ?? tripLines.reduce((a, t) => a + r2((t.billing_amount * rate) / 100), 0))
    + billedExtras.reduce((a, c) => a + r2((c.amount * rate) / 100), 0)
    + manual.reduce((a, l) => a + l.tax, 0),
  );
  const total = r2(subtotal + tax);

  const badLine = manual.find((l) => (l.description.trim() || l.r) && (!l.description.trim() || !(l.q > 0)));
  const usedLines = manual.filter((l) => l.description.trim() && l.q > 0);
  const problems = [
    !customerId && 'Choose the customer',
    customerId && !tripLines.length && !usedLines.length && 'Tick a trip or add a charge',
    badLine && 'Each charge needs a description and a quantity',
    dueDate && dueDate < invoiceDate && 'Due date is before the invoice date',
  ].filter(Boolean) as string[];
  // Issuing posts to the ledger: receivable + revenue (and VAT output when there is VAT) must be set.
  const ledgerGap = ledger.data && (!ledger.data.receivable_account_id || !ledger.data.revenue_account_id || (tax > 0 && !ledger.data.vat_output_account_id))
    ? 'The ledger accounts for invoices aren’t set yet — save a draft; an admin sets them on the web (Invoices → Ledger setup).' : null;

  const unpick = (id: string) => { tap(); setPicked((p) => { const n = new Set(p); n.delete(id); return n; }); };
  const pickMany = (list: BillableTrip[]) => { tap(); setPicked((p) => new Set([...p, ...list.map((t) => t.id)])); };
  const setLine = (key: string, patch: Partial<ManualLine>) => setLines((ls) => ls.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const toggleCharge = (id: string, on: boolean) => { tap(); setChargeOn((m) => new Map(m).set(id, !on)); };
  // The server bills every charge of a ticked trip unless it is listed as left off
  const tripOptions: Record<string, { exclude_charges: string[] }> = {};
  extras.filter((c) => !c.on).forEach((c) => { (tripOptions[c.tripId] ??= { exclude_charges: [] }).exclude_charges.push(c.id); });

  const save = async (issue: boolean) => {
    if (problems.length || busy || (issue && ledgerGap)) return;
    // Never approve an amount that isn't on the screen yet
    if (layoutPending) { if (layoutQuery.isError) layoutQuery.refetch(); setToast({ text: layoutQuery.isError ? 'The invoice rows could not be worked out. Trying again…' : 'Still working out the invoice rows. Try again in a moment.', error: layoutQuery.isError }); return; }
    setBusy(issue ? 'issue' : 'draft');
    const body = {
      invoice_date: `${invoiceDate}T12:00:00+03:00`,
      due_date: dueDate ? `${dueDate}T12:00:00+03:00` : null,
      tax_rate: rate,
      currency: 'SAR',
      tripIds: tripLines.map((t) => t.id),
      ...(Object.keys(tripOptions).length ? { tripOptions } : {}),
      ...(layoutIds.length ? { line_style: shownStyle } : {}),
      lines: usedLines.map<NewLine>((l) => ({
        ...(l.jobOrderWorkId ? { jobOrderWorkId: l.jobOrderWorkId } : {}),
        description: l.description.trim(), quantity: l.q, rate: l.r,
        ...(l.disc ? { discount_pct: l.disc } : {}),
        ...(l.vat === '0' ? { tax_rate: 0 } : {}),
      })),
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
  const custName = editId ? d?.customer?.name ?? '' : customer?.name ?? '';
  const pickedCount = tripLines.length;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title={editId ? `Edit ${d?.ref_id ?? 'draft'}` : 'New invoice'} sub={editId ? 'Draft — not sent yet' : 'Bill trips and other charges'} onBack={() => router.back()} />
      <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 210 + insets.bottom }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <Section icon={SquareUserRound} tone="violet" title="Customer">
            {!editId ? (
              <PickField label="" title="Bill to" value={customerId} onChange={(v) => { setCustomerId(v); setStyle(null); setTermsPick(null); setPicked(new Set()); }} options={customerOptions} placeholder={customers.isLoading ? 'Loading customers…' : 'Choose a customer'} />
            ) : null}
            {customerId ? (
              <View style={s.custCard}>
                <View style={s.custHead}>
                  <Face kind="customer" name={custName} image={customer?.logo_url ?? null} size={40} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.custName} numberOfLines={1}>{niceName(custName)}</Text>
                    <Text style={s.custSub} numberOfLines={1}>{customer?.payment_terms ? `Pays ${customer.payment_terms}` : 'No payment terms set · Net 30 used'}</Text>
                  </View>
                </View>
                <View style={s.custStats}>
                  <Stat label="Owes now" value={history.isLoading ? '…' : owes > 0 ? sar(owes, 0) : 'Nothing'} />
                  <Stat label="Overdue" value={history.isLoading ? '…' : overdue > 0 ? sar(overdue, 0) : 'None'} bad={overdue > 0} />
                  <Stat label="Last invoice" value={lastInvoice ? ymdText(riyadhYmd(lastInvoice.invoice_date), false) : '—'} sub={lastInvoice ? sar(lastInvoice.total_amount, 0) : null} />
                </View>
                {overdue > 0 ? (
                  <View style={s.custWarn}><AlertTriangle size={13} color="#A15C07" /><Text style={s.custWarnText}>{`${money(overdue)} is past due on ${open.filter((i) => i.due_date && riyadhYmd(i.due_date) < today).length} invoice(s).`}</Text></View>
                ) : null}
              </View>
            ) : null}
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
            title={`Trips${pickedCount ? ` · ${pickedCount} ticked` : ''}`}
            right={customerId && billable.length && pickedCount ? (
              <TouchableOpacity onPress={() => { tap(); setPicked(new Set()); }} hitSlop={8} accessibilityRole="button"><Text style={s.clearAll}>Clear</Text></TouchableOpacity>
            ) : undefined}
          >
            {!customerId ? (
              <Text style={f.hint}>Choose the customer to see their completed trips not billed yet.</Text>
            ) : trips.isLoading ? (
              <ActivityIndicator color={C.brand} />
            ) : !billable.length ? (
              <Text style={f.hint}>No completed trips to bill for this customer. Add charges below.</Text>
            ) : (
              <>
                {/* Bill one period: ticks the priced trips finished between these days. */}
                <View style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <DateField label="Trips from" value={tripFrom} onChange={(v) => applyPeriod(v, tripTo)} placeholder="First day" clearable />
                    <DateField label="Trips to" value={tripTo} onChange={(v) => applyPeriod(tripFrom, v)} placeholder="Last day" clearable />
                  </View>
                  {tripFrom && tripTo && tripFrom > tripTo ? (
                    <Text style={s.readyWarn}>“Trips from” is after “Trips to”</Text>
                  ) : tripFrom || tripTo ? (
                    <Text style={f.hint}>{periodTrips.length ? `${periodTrips.length} trip${periodTrips.length === 1 ? '' : 's'} in this period · SAR ${sar(periodTrips.reduce((a, t) => a + t.billing_amount, 0), 0)} — ticked` : 'No priced trips finished in this period'}</Text>
                  ) : null}
                </View>

                {pickedCount ? (
                  <View style={s.trips}>
                    {tripLines.slice(0, 4).map((t, i) => (
                      <View key={t.id} style={[s.trip, i > 0 && s.tripLine]}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.tripRef} numberOfLines={1}>{`${t.ref_id ?? 'Trip'}${t.plate ? ` · ${t.plate}` : ''}`}</Text>
                          <Text style={s.tripSub} numberOfLines={1}>{[tripRoute(t), ymdText(t.actual_end ?? t.planned_start, false)].filter(Boolean).join(' · ')}</Text>
                        </View>
                        <Text style={[s.tripAmount, MONO]}>{sar(t.billing_amount, 0)}</Text>
                        <TouchableOpacity onPress={() => unpick(t.id)} hitSlop={10} style={s.unpick} accessibilityRole="button" accessibilityLabel={`Remove ${t.ref_id ?? 'trip'}`}>
                          <X size={14} color={C.sub} strokeWidth={2.6} />
                        </TouchableOpacity>
                      </View>
                    ))}
                    {pickedCount > 4 ? (
                      <TouchableOpacity style={[s.trip, s.tripLine]} onPress={() => { tap(); setPickerOpen(true); }} accessibilityRole="button">
                        <Text style={[f.link, { flex: 1 }]}>{`+ ${pickedCount - 4} more ticked`}</Text>
                        <ChevronRight size={16} color={C.brand} />
                      </TouchableOpacity>
                    ) : null}
                    <View style={s.tripTotal}>
                      <Text style={s.tripTotalLabel}>{`${pickedCount} of ${ready.length} trips`}</Text>
                      <Text style={[s.tripTotalValue, MONO]}>{`SAR ${sar(tripsSum)}`}</Text>
                    </View>
                  </View>
                ) : null}

                {pickedCount && extras.length ? (
                  <View style={s.trips}>
                    <View style={s.extraHead}>
                      <Text style={s.extraTitle}>{`Extra charges · ${billedExtras.length} of ${extras.length} billed`}</Text>
                      <Text style={s.extraHint}>Tap to leave one off</Text>
                    </View>
                    {extras.map((c) => (
                      <TouchableOpacity
                        key={c.id}
                        style={[s.trip, s.tripLine]}
                        onPress={() => toggleCharge(c.id, c.on)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: c.on }}
                        accessibilityLabel={`Bill ${c.charge_type} for ${c.tripRef}`}
                      >
                        <View style={[s.check, c.on && s.checkOn]}>{c.on ? <Check size={13} color="#fff" strokeWidth={3} /> : null}</View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={[s.tripRef, !c.on && s.extraOff]} numberOfLines={1}>{c.charge_type}</Text>
                          <Text style={s.tripSub} numberOfLines={1}>{[c.tripRef, c.unit, c.on ? null : 'not billed'].filter(Boolean).join(' · ')}</Text>
                        </View>
                        <Text style={[s.tripAmount, MONO, !c.on && s.extraOff]}>{sar(c.amount, 0)}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}

                {pickedCount ? null : (
                  <View style={s.readyCard}>
                    <Text style={s.readyBig}>{`${ready.length} trip${ready.length === 1 ? '' : 's'} ready to bill`}</Text>
                    <Text style={[s.readySum, MONO]}>{`SAR ${sar(ready.reduce((a, t) => a + t.billing_amount, 0), 0)}`}</Text>
                    {billable.length > ready.length ? <Text style={s.readyWarn}>{`${billable.length - ready.length} more ha${billable.length - ready.length === 1 ? 's' : 've'} no price yet`}</Text> : null}
                  </View>
                )}

                {ready.length > pickedCount ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    <TouchableOpacity style={s.quickPick} onPress={() => pickMany(ready)} accessibilityRole="button">
                      <Plus size={13} color={C.brandDark} />
                      <Text style={s.quickText}>{pickedCount ? `Add the other ${ready.length - pickedCount}` : `All ${ready.length}`}</Text>
                    </TouchableOpacity>
                    {monthPicks.length > 1 ? monthPicks.map(([m, list]) => {
                      const left = list.filter((t) => !picked.has(t.id));
                      if (!left.length) return null;
                      return (
                        <TouchableOpacity key={m} style={s.quickPick} onPress={() => pickMany(list)} accessibilityRole="button" accessibilityLabel={`Tick ${monthLabel(m)} trips`}>
                          <Plus size={13} color={C.brandDark} />
                          <Text style={s.quickText}>{`${monthLabel(m, true)} · ${left.length}`}</Text>
                        </TouchableOpacity>
                      );
                    }) : null}
                  </ScrollView>
                ) : null}

                <TouchableOpacity style={s.chooseBtn} onPress={() => { tap(); setPickerOpen(true); }} accessibilityRole="button">
                  <ListChecks size={18} color={C.ink} />
                  <Text style={s.chooseText}>{pickedCount ? 'Change trips' : 'Choose trips'}</Text>
                  <Text style={s.chooseSub}>{`${billable.length} to pick from`}</Text>
                  <ChevronRight size={17} color={C.sub} />
                </TouchableOpacity>
              </>
            )}
          </Section>

          <Section icon={ListPlus} tone="amber" title={`Other charges${usedLines.length ? ` · ${usedLines.length}` : ''}`}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {QUICK_CHARGES.map((q) => (
                <TouchableOpacity key={q} style={s.quick} onPress={() => { tap(); setLines((ls) => [...ls, newLine({ description: q })]); }} accessibilityRole="button" accessibilityLabel={`Add ${q}`}>
                  <Plus size={13} color={C.brandDark} /><Text style={s.quickText}>{q}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {manual.map((l) => (
              <View key={l.key} style={s.line}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TextInput
                    value={l.description}
                    onChangeText={(v) => setLine(l.key, { description: v })}
                    placeholder="Description (e.g. Waiting charge)"
                    placeholderTextColor={C.faint}
                    style={[s.lineDesc, NO_OUTLINE]}
                    accessibilityLabel="Charge description"
                  />
                  <TouchableOpacity onPress={() => { tap(); setLines((ls) => ls.filter((x) => x.key !== l.key)); }} hitSlop={10} accessibilityLabel="Remove charge"><Trash2 size={17} color={C.bad} /></TouchableOpacity>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <MiniNum label="Qty" value={l.quantity} onChange={(v) => setLine(l.key, { quantity: v })} />
                  <Text style={s.times}>×</Text>
                  <MiniNum label="Rate SAR" value={l.rate} onChange={(v) => setLine(l.key, { rate: v })} wide />
                  <MiniNum label="Disc. %" value={l.discount} onChange={(v) => setLine(l.key, { discount: v })} />
                </View>
                <View style={s.lineFoot}>
                  <View style={s.vatPills}>
                    {([['inv', `VAT ${rate}%`], ['0', 'No VAT']] as ['inv' | '0', string][]).map(([k, lbl]) => (
                      <TouchableOpacity key={k} style={[s.vatPill, l.vat === k && s.vatPillOn]} onPress={() => { tap(); setLine(l.key, { vat: k }); }} disabled={rate === 0}>
                        <Text style={[s.vatPillText, l.vat === k && s.vatPillTextOn]}>{lbl}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[s.lineAmt, MONO]}>{`SAR ${sar(l.net)}`}</Text>
                    {l.disc > 0 ? <Text style={s.lineDisc}>{`${sar(l.gross)} − ${l.disc}%`}</Text> : null}
                  </View>
                </View>
              </View>
            ))}
            <TouchableOpacity style={s.addLine} onPress={() => { tap(); setLines((ls) => [...ls, newLine()]); }} accessibilityRole="button">
              <Plus size={16} color={C.brand} />
              <Text style={f.link}>Add your own charge</Text>
            </TouchableOpacity>
          </Section>

          {pickedCount ? (
            <Section icon={FileText} tone="blue" title="On the invoice" right={layoutQuery.isFetching ? <ActivityIndicator size="small" color={C.brand} /> : undefined}>
              <Segments<InvoiceStyle> value={shownStyle} onChange={(v) => { tap(); setStyle(v); }} options={[{ value: 'TRIPS', label: 'Per trip' }, { value: 'MONTHLY', label: 'Monthly' }, { value: 'EACH', label: 'Each trip' }]} />
              {(layout?.rows ?? []).slice(0, 8).map((r, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.custName} numberOfLines={2}>{r.description}</Text>
                    <Text style={s.custSub}>{`${r.quantity} × ${sar(r.rate)}`}</Text>
                  </View>
                  <Text style={[s.lineAmt, MONO]}>{sar(r.amount)}</Text>
                </View>
              ))}
              {(layout?.rows.length ?? 0) > 8 ? <Text style={f.hint}>{`and ${layout!.rows.length - 8} more rows`}</Text> : null}
              {(layout?.groups ?? []).some((g) => g.billed > 0) ? <Text style={f.hint}>Part of a month is already on another invoice, so only the rest is billed.</Text> : null}
              {shownStyle === 'MONTHLY' && layout?.groups.length ? <Text style={f.hint}>To change the trucks or the monthly price, open the draft on the web.</Text> : null}
            </Section>
          ) : null}

          <Section icon={StickyNote} tone="gray" title="PO, notes & terms">
            <TextField label="PO number (their purchase order)" value={po} onChange={setPo} placeholder="Optional — printed as “PO No”" />
            <TextField label="Note to the customer" value={notes} onChange={setNotes} placeholder="Optional — shows on the invoice" multiline />
            <TextField label="Terms and conditions" value={termsText} onChange={setTermsText} placeholder="Optional" multiline />
          </Section>

          <Section icon={Receipt} tone="violet" title="Invoice summary">
            <View style={s.sum}>
              <SumRow label={`Trips (${pickedCount})`} value={tripsSum} />
              {extras.length ? <SumRow label={`Extra charges (${billedExtras.length})`} value={extrasSum} /> : null}
              <SumRow label={`Other charges (${usedLines.length})`} value={r2(grossSum - tripsSum - extrasSum)} />
              {discount > 0 ? <SumRow label="Discounts" value={-discount} /> : null}
              <SumRow label="Subtotal" value={subtotal} strong />
              <SumRow label={`VAT${rate ? ` ${rate}%` : ''}`} value={tax} />
              <View style={s.sumTotal}>
                <Text style={s.sumTotalLabel}>Total</Text>
                <Text style={[s.sumTotalValue, MONO]}>{`SAR ${sar(total)}`}</Text>
              </View>
              {customerId && total > 0 ? (
                <Text style={s.sumAfter}>{`${niceName(custName)} will owe ${money(owes + total)} after this invoice${dueDate ? `, due ${ymdText(dueDate, false)}` : ''}.`}</Text>
              ) : null}
            </View>
          </Section>

          {ledgerGap ? (
            <View style={s.gap}><AlertTriangle size={15} color="#A15C07" /><Text style={s.gapText}>{ledgerGap}</Text></View>
          ) : (
            <View style={s.foot}><FileText size={13} color={C.faint} /><Text style={s.footText}>A draft can still be changed. Approving makes the QR invoice, fixes its number and posts it to the ledger.</Text></View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <SaveBar
        primary={ledgerGap ? 'Save draft' : 'Save & approve'}
        onPrimary={() => save(!ledgerGap)}
        secondary={ledgerGap ? undefined : 'Save draft'}
        onSecondary={ledgerGap ? undefined : () => save(false)}
        busy={busy !== null}
        disabled={problems.length > 0}
        note={problems.join(' · ') || null}
        figures={[
          // Whole riyals once the total is large, so the bar never cuts the figures off.
          { label: 'Subtotal', value: sar(subtotal, total >= 10000 ? 0 : 2) },
          { label: `VAT ${rate}%`, value: sar(tax, total >= 10000 ? 0 : 2) },
          { label: 'Total', value: `SAR ${sar(total, total >= 10000 ? 0 : 2)}` },
        ]}
        pill={{ text: `${pickedCount + usedLines.length} line${pickedCount + usedLines.length === 1 ? '' : 's'}`, tone: 'none' }}
      />
      <TripPickerSheet
        visible={pickerOpen}
        trips={billable}
        picked={picked}
        customerName={custName}
        onClose={() => setPickerOpen(false)}
        onDone={(ids) => { setPicked(ids); setPickerOpen(false); }}
      />
      <Toast visible={Boolean(toast)} message={toast?.text ?? ''} type={toast?.error ? 'error' : 'success'} onDismiss={() => setToast(null)} />
    </SafeAreaView>
  );
}

function Stat({ label, value, sub, bad }: { label: string; value: string; sub?: string | null; bad?: boolean }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={s.statLabel} numberOfLines={1}>{label}</Text>
      <Text style={[s.statValue, MONO, bad && { color: '#B42318' }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {sub ? <Text style={s.statSub} numberOfLines={1}>{`SAR ${sub}`}</Text> : null}
    </View>
  );
}

function SumRow({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <View style={s.sumRow}>
      <Text style={[s.sumLabel, strong && { color: C.ink, fontWeight: '700' }]}>{label}</Text>
      <Text style={[s.sumValue, MONO, strong && { fontWeight: '800' }, value < 0 && { color: '#B42318' }]}>{value < 0 ? `− ${sar(-value)}` : sar(value)}</Text>
    </View>
  );
}

function MiniNum({ label, value, onChange, wide }: { label: string; value: string; onChange: (v: string) => void; wide?: boolean }) {
  return (
    <View style={[s.mini, wide && { flex: 1.5 }]}>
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
  custCard: { backgroundColor: C.field, borderRadius: 14, padding: 12, gap: 12 },
  custHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  custName: { fontSize: 16, fontWeight: '800', color: C.ink },
  custSub: { fontSize: 12.5, color: C.sub, fontWeight: '600', marginTop: 1 },
  custStats: { flexDirection: 'row', gap: 8, backgroundColor: '#fff', borderRadius: 12, padding: 10 },
  statLabel: { fontSize: 11.5, fontWeight: '700', color: C.sub },
  statValue: { fontSize: 15.5, fontWeight: '800', color: C.ink, marginTop: 2 },
  statSub: { fontSize: 11.5, color: C.sub, fontWeight: '600' },
  custWarn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  custWarnText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#A15C07' },
  clearAll: { fontSize: 13, fontWeight: '700', color: C.bad },
  readyCard: { backgroundColor: C.field, borderRadius: 14, padding: 14, gap: 2 },
  readyBig: { fontSize: 13.5, fontWeight: '700', color: C.sub },
  readySum: { fontSize: 22, fontWeight: '900', color: C.ink },
  readyWarn: { fontSize: 12, fontWeight: '700', color: C.warn, marginTop: 2 },
  quickPick: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: C.brandSoft },
  chooseBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, borderRadius: 14, borderWidth: 1.5, borderColor: C.line, backgroundColor: '#fff', paddingHorizontal: 14 },
  chooseText: { fontSize: 15, fontWeight: '800', color: C.ink },
  chooseSub: { flex: 1, textAlign: 'right', fontSize: 12.5, fontWeight: '600', color: C.sub },
  trips: { backgroundColor: C.field, borderRadius: 14, overflow: 'hidden' },
  trip: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  tripLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  unpick: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  tripTotal: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#FFF4F1' },
  tripTotalLabel: { fontSize: 13, fontWeight: '700', color: C.sub },
  tripTotalValue: { fontSize: 16, fontWeight: '900', color: C.ink },
  tripRef: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  tripSub: { fontSize: 12, fontWeight: '600', color: C.sub, marginTop: 1 },
  extraHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 9 },
  extraTitle: { fontSize: 13, fontWeight: '800', color: C.ink },
  extraHint: { fontSize: 11.5, fontWeight: '600', color: C.faint },
  extraOff: { color: C.faint, textDecorationLine: 'line-through' },
  check: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: C.brand, borderColor: C.brand },
  tripAmount: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  quick: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, height: 32, borderRadius: 16, backgroundColor: C.brandSoft },
  quickText: { fontSize: 12.5, fontWeight: '700', color: C.brandDark },
  line: { backgroundColor: C.field, borderRadius: 14, padding: 10, gap: 8 },
  lineDesc: { flex: 1, fontSize: 15, fontWeight: '600', color: C.ink, paddingVertical: 6, paddingHorizontal: 8, backgroundColor: '#fff', borderRadius: 10 },
  times: { fontSize: 15, color: C.sub, fontWeight: '700' },
  lineFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  vatPills: { flexDirection: 'row', gap: 4, backgroundColor: '#fff', borderRadius: 10, padding: 3 },
  vatPill: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8 },
  vatPillOn: { backgroundColor: C.ink },
  vatPillText: { fontSize: 12, fontWeight: '700', color: C.sub },
  vatPillTextOn: { color: '#fff' },
  lineAmt: { fontSize: 15, fontWeight: '800', color: C.ink },
  lineDisc: { fontSize: 11.5, color: C.sub, fontWeight: '600' },
  mini: { flex: 1, backgroundColor: '#fff', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 },
  miniLabel: { fontSize: 10.5, fontWeight: '700', color: C.sub },
  miniInput: { fontSize: 15, fontWeight: '700', color: C.ink, paddingVertical: 2 },
  addLine: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 6 },
  sum: { backgroundColor: C.field, borderRadius: 14, padding: 12, gap: 6 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between' },
  sumLabel: { fontSize: 13.5, color: C.sub, fontWeight: '600' },
  sumValue: { fontSize: 13.5, color: C.ink, fontWeight: '600' },
  sumTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, paddingTop: 8, marginTop: 2 },
  sumTotalLabel: { fontSize: 15, fontWeight: '800', color: C.ink },
  sumTotalValue: { fontSize: 20, fontWeight: '900', color: C.ink },
  sumAfter: { fontSize: 12.5, color: C.sub, marginTop: 2 },
  gap: { flexDirection: 'row', gap: 8, backgroundColor: '#FFF7E6', borderRadius: 12, padding: 11, borderWidth: 1, borderColor: '#F5D9A6' },
  gapText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#7A4A06' },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6 },
  footText: { fontSize: 12, color: C.faint, fontWeight: '500', flex: 1 },
});
