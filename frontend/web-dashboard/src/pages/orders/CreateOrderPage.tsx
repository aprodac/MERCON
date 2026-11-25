import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { cn } from '@/lib/utils';
import { formatInDeploymentTz, localDateTimeToUtcIso, useDeploymentTimezone } from '@/lib/datetime';
import { customerService } from '@/services/customerService';
import { quotationService } from '@/services/quotationService';
import { locationService } from '@/services/locationService';
import { thirdPartyService } from '@/services/thirdPartyService';
import { jobOrderService, type JobOrder, type JobOrderFulfilment, type JobOrderPayload } from '@/services/jobOrderService';
import { MarginText, apiError, sar } from './orderUi';

interface LineDraft {
  key: string;
  routeMode: 'quotation' | 'places';
  quotation_id: string;
  origin_location_id: string;
  destination_location_id: string;
  vehicle_type: string;
  line_type: string;
  quantity: string;
  unit_price: string;
  driver_payout: string;
  fulfilment: JobOrderFulfilment;
  provider_id: string;
  unit_cost: string;
  date: string;
  time: string;
  interval_hours: string;
  duration_hours: string;
}

const INTERVALS = [
  { value: '0', label: 'All at the same time' },
  { value: '24', label: 'One a day' },
  { value: '12', label: 'Every 12 hours' },
  { value: '168', label: 'One a week' },
];

let keySeq = 0;
const newKey = () => `l${++keySeq}`;

const today = (tz: string) => formatInDeploymentTz(new Date(), tz, 'yyyy-MM-dd');

function blankLine(tz: string): LineDraft {
  return {
    key: newKey(), routeMode: 'quotation', quotation_id: '', origin_location_id: '', destination_location_id: '',
    vehicle_type: '', line_type: '', quantity: '1', unit_price: '', driver_payout: '', fulfilment: 'OwnFleet',
    provider_id: '', unit_cost: '', date: today(tz), time: '08:00', interval_hours: '0', duration_hours: '',
  };
}

const n = (v: string) => (v.trim() === '' || isNaN(Number(v)) ? null : Number(v));

const selectCls = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring';
const labelCls = 'text-[11px] font-semibold text-slate-500 dark:text-slate-400';

function Field({ label, htmlFor, children, className }: { label: string; htmlFor?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <label htmlFor={htmlFor} className={labelCls}>{label}</label>
      {children}
    </div>
  );
}

/** New order (and editing a draft at /orders/:id/edit). */
export default function CreateOrderPage() {
  const { id: editId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const tz = useDeploymentTimezone();

  const [customerId, setCustomerId] = useState('');
  const [requestedBy, setRequestedBy] = useState('');
  const [division, setDivision] = useState('');
  const [customerRef, setCustomerRef] = useState('');
  const [neededBy, setNeededBy] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineDraft[]>(() => [blankLine(tz)]);
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const { data: existing } = useQuery({
    queryKey: ['job-order', editId],
    queryFn: () => jobOrderService.get(editId!),
    enabled: !!editId,
  });

  // Fill the form once from the draft being edited
  useEffect(() => {
    if (!existing || loadedId === existing.id) return;
    setLoadedId(existing.id);
    setCustomerId(existing.customer.id);
    setRequestedBy(existing.requested_by ?? '');
    setDivision(existing.division ?? '');
    setCustomerRef(existing.customer_reference ?? '');
    setNeededBy(existing.needed_by ? formatInDeploymentTz(existing.needed_by, tz, 'yyyy-MM-dd') : '');
    setNotes(existing.notes ?? '');
    setLines(existing.lines.map((l) => {
      const pickup = l.stops.find((s) => s.stop_type === 'Pickup');
      const drop = [...l.stops].reverse().find((s) => s.stop_type === 'Dropoff');
      return {
        key: newKey(),
        routeMode: l.quotation ? 'quotation' : 'places',
        quotation_id: l.quotation?.id ?? '',
        origin_location_id: pickup?.location_id ?? '',
        destination_location_id: drop?.location_id ?? '',
        vehicle_type: l.vehicle_type ?? '',
        line_type: l.line_type ?? '',
        quantity: String(l.quantity),
        unit_price: l.unit_price != null ? String(l.unit_price) : '',
        driver_payout: l.driver_payout != null ? String(l.driver_payout) : '',
        fulfilment: l.fulfilment,
        provider_id: l.provider?.id ?? '',
        unit_cost: l.unit_cost != null ? String(l.unit_cost) : '',
        date: l.planned_start ? formatInDeploymentTz(l.planned_start, tz, 'yyyy-MM-dd') : today(tz),
        time: l.planned_start ? formatInDeploymentTz(l.planned_start, tz, 'HH:mm') : '08:00',
        interval_hours: String(l.interval_hours ?? 0),
        duration_hours: l.duration_hours != null ? String(l.duration_hours) : '',
      };
    }));
  }, [existing, loadedId, tz]);

  const { data: customers } = useQuery({
    queryKey: ['customers', 'order-picker'],
    queryFn: () => customerService.getAll({ per_page: 500 } as any),
    staleTime: 60_000,
  });
  const { data: quotations } = useQuery({
    queryKey: ['quotations', 'order-picker', customerId],
    queryFn: () => quotationService.getAll({ customerId, active_only: true, per_page: 'all' }),
    enabled: !!customerId,
  });
  const { data: locations } = useQuery({
    queryKey: ['locations', 'order-picker', customerId],
    queryFn: () => locationService.getAll({ customerId, active_only: true }),
    enabled: !!customerId,
  });
  const { data: providers } = useQuery({
    queryKey: ['third-party', 'order-picker'],
    queryFn: async () => (await thirdPartyService.getAll({ is_active: true, per_page: 200 })).data,
    staleTime: 60_000,
  });

  const customerOptions: ComboboxOption[] = useMemo(
    () => (customers?.data ?? []).map((c) => ({ value: c.id, label: c.name })),
    [customers],
  );
  const quotationList = useMemo(() => quotations?.data ?? [], [quotations]);
  const quotationOptions: ComboboxOption[] = useMemo(() => quotationList.map((q: any) => {
    const stops = (q.stops ?? []) as any[];
    const names = stops.map((s) => s.location?.name || s.source_label).filter(Boolean);
    const route = names.length >= 2 ? `${names[0]} → ${names[names.length - 1]}` : '';
    return {
      value: q.id,
      label: `${q.quotation_number != null ? `#${q.quotation_number} · ` : ''}${q.name}${route ? ` · ${route}` : ''} · SAR ${Number(q.rate).toLocaleString()}`,
      keywords: `${q.quotation_number ?? ''} ${q.name} ${route} ${q.vehicle_class ?? ''}`,
    };
  }), [quotationList]);
  const locationOptions: ComboboxOption[] = useMemo(
    () => (locations?.data ?? []).map((l: any) => ({ value: l.id, label: l.name, keywords: `${l.name} ${l.city ?? ''} ${l.code ?? ''}` })),
    [locations],
  );
  const providerOptions: ComboboxOption[] = useMemo(
    () => ((providers as any)?.data ?? []).map((p: any) => ({ value: p.id, label: p.name })),
    [providers],
  );

  const setLine = (key: string, patch: Partial<LineDraft>) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  /** Picking a quotation fills type, price and driver pay — still editable. */
  const pickQuotation = (key: string, qid: string) => {
    const q: any = quotationList.find((x: any) => x.id === qid);
    if (!q) return setLine(key, { quotation_id: qid });
    const monthly = [q.billing_type, q.line_type, q.operation_type].some((v: string | null) => (v || '').toLowerCase().includes('monthly'));
    setLine(key, {
      quotation_id: qid,
      vehicle_type: q.source_vehicle_label || q.vehicle_class || '',
      line_type: q.line_type || '',
      unit_price: String(monthly ? Math.round((Number(q.rate) / 30) * 100) / 100 : Number(q.rate)),
      driver_payout: q.driver_payout != null ? String(q.driver_payout) : '',
    });
  };

  // What the order is expected to make
  const summary = useMemo(() => {
    let trips = 0, price = 0, driverPay = 0, partner = 0;
    for (const l of lines) {
      const q = Math.max(0, n(l.quantity) ?? 0);
      trips += q;
      price += (n(l.unit_price) ?? 0) * q;
      if (l.fulfilment === 'OwnFleet') driverPay += (n(l.driver_payout) ?? 0) * q;
      else partner += (n(l.unit_cost) ?? 0) * q;
    }
    const margin = Math.round((price - driverPay - partner) * 100) / 100;
    return { trips, price, driverPay, partner, margin, pct: price > 0 ? Math.round((margin / price) * 1000) / 10 : null };
  }, [lines]);

  const problems = useMemo(() => {
    const out: string[] = [];
    if (!customerId) out.push('Pick the customer.');
    lines.forEach((l, i) => {
      const s = `Service ${i + 1}`;
      if (l.routeMode === 'quotation' && !l.quotation_id) out.push(`${s}: pick a quotation, or switch to From → To.`);
      if (l.routeMode === 'places' && (!l.origin_location_id || !l.destination_location_id)) out.push(`${s}: pick where it loads and where it goes.`);
      if (!n(l.quantity) || (n(l.quantity) ?? 0) < 1) out.push(`${s}: how many trips?`);
      if (!l.date || !l.time) out.push(`${s}: when does the first trip start?`);
    });
    return out;
  }, [customerId, lines]);

  const payload = (confirm: boolean): JobOrderPayload => ({
    customer_id: customerId,
    requested_by: requestedBy.trim() || null,
    division: division.trim() || null,
    customer_reference: customerRef.trim() || null,
    needed_by: neededBy ? localDateTimeToUtcIso(neededBy, '23:59', tz) : null,
    notes: notes.trim() || null,
    confirm,
    lines: lines.map((l) => ({
      ...(l.routeMode === 'quotation'
        ? { quotation_id: l.quotation_id }
        : { origin_location_id: l.origin_location_id, destination_location_id: l.destination_location_id }),
      vehicle_type: l.vehicle_type.trim() || null,
      line_type: l.line_type.trim() || null,
      quantity: n(l.quantity) ?? 1,
      unit_price: n(l.unit_price),
      driver_payout: l.fulfilment === 'OwnFleet' ? n(l.driver_payout) : null,
      fulfilment: l.fulfilment,
      provider_id: l.fulfilment === 'ThirdParty' ? (l.provider_id || null) : null,
      unit_cost: l.fulfilment === 'ThirdParty' ? n(l.unit_cost) : null,
      planned_start: localDateTimeToUtcIso(l.date, l.time, tz),
      interval_hours: Number(l.interval_hours) || 0,
      duration_hours: n(l.duration_hours),
    })),
  });

  const afterSave = (order: JobOrder, sync?: { created: unknown[]; failed: { line_no: number; trip_number: number; message: string }[] }) => {
    queryClient.invalidateQueries({ queryKey: ['job-orders'] });
    queryClient.invalidateQueries({ queryKey: ['job-order'] });
    if (sync) {
      if (sync.failed.length) {
        const f = sync.failed[0];
        toast.warning(`${order.ref_id} confirmed. ${sync.created.length} trip${sync.created.length === 1 ? '' : 's'} created; service ${f.line_no}, trip ${f.trip_number}: ${f.message}`);
      } else {
        toast.success(`${order.ref_id} confirmed. ${sync.created.length} trip${sync.created.length === 1 ? '' : 's'} created.`);
      }
      queryClient.invalidateQueries({ queryKey: ['trips'] });
    } else {
      toast.success(`${order.ref_id} saved as a draft.`);
    }
    navigate(`/orders/${order.ref_id}`);
  };

  const save = useMutation({
    mutationFn: async (confirm: boolean) => {
      if (editId && existing) {
        const { customer_id: _c, confirm: _x, ...rest } = payload(confirm);
        const saved = await jobOrderService.update(existing.id, rest);
        if (!confirm) return { order: saved };
        const res = await jobOrderService.confirm(existing.id);
        return { order: res.data, sync: res.trips };
      }
      const res = await jobOrderService.create(payload(confirm));
      return { order: res.data, sync: res.trips };
    },
    onSuccess: ({ order, sync }) => afterSave(order, sync),
    onError: (err) => toast.error(apiError(err, 'Could not save the order')),
  });

  const editingConfirmed = !!existing && existing.stored_status !== 'Draft';

  return (
    <DashboardLayout active="/orders" title={editId ? 'Edit order' : 'New order'}>
      <div className="px-4 sm:px-6 pb-10 w-full flex flex-col gap-5 animate-fade-in">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Link to={editId ? `/orders/${editId}` : '/orders'} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-brand">
              <ArrowLeft className="h-3.5 w-3.5" /> {editId ? existing?.ref_id ?? 'Order' : 'Orders'}
            </Link>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">{editId ? `Edit ${existing?.ref_id ?? 'order'}` : 'New order'}</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={save.isPending || !customerId || editingConfirmed} onClick={() => save.mutate(false)}>Save draft</Button>
            <Button disabled={save.isPending || problems.length > 0 || editingConfirmed} onClick={() => save.mutate(true)}>
              {save.isPending ? 'Saving…' : `Confirm and create ${summary.trips} trip${summary.trips === 1 ? '' : 's'}`}
            </Button>
          </div>
        </div>

        {editingConfirmed && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            This order is already confirmed. Change the number of trips on the order page; its services can't be replaced here.
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] gap-5 items-start">
          <div className="flex flex-col gap-5 min-w-0">
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Order</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <Field label="Customer *" htmlFor="order-customer">
                  <Combobox
                    id="order-customer"
                    options={customerOptions}
                    value={customerId}
                    disabled={!!editId}
                    onChange={(v) => { setCustomerId(v); setLines((prev) => prev.map((l) => ({ ...l, quotation_id: '', origin_location_id: '', destination_location_id: '' }))); }}
                    placeholder="Pick a customer"
                  />
                </Field>
                <Field label="Requested by" htmlFor="order-requested-by">
                  <Input id="order-requested-by" value={requestedBy} onChange={(e) => setRequestedBy(e.target.value)} placeholder="Their person" />
                </Field>
                <Field label="Division" htmlFor="order-division">
                  <Input id="order-division" value={division} onChange={(e) => setDivision(e.target.value)} placeholder="e.g. Central warehouse" />
                </Field>
                <Field label="Their reference" htmlFor="order-ref">
                  <Input id="order-ref" value={customerRef} onChange={(e) => setCustomerRef(e.target.value)} placeholder="PO or reference no." className="font-mono" />
                </Field>
                <Field label="Needed by" htmlFor="order-needed-by">
                  <Input id="order-needed-by" type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
                </Field>
                <Field label="Notes" htmlFor="order-notes" className="sm:col-span-1 lg:col-span-3">
                  <Input id="order-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything dispatch should know" />
                </Field>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Services in this order</h2>
                <span className="text-xs text-slate-500">Each transport service becomes that many trips when you confirm.</span>
              </div>

              {lines.map((l, i) => (
                <div key={l.key} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <span className="text-slate-400 tabular-nums">{i + 1}</span>
                      <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-brand" />Transport</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-xs" role="group" aria-label="Route from">
                        {(['quotation', 'places'] as const).map((m) => (
                          <button key={m} type="button" onClick={() => setLine(l.key, { routeMode: m })}
                            className={cn('px-2.5 py-1 font-semibold', l.routeMode === m ? 'bg-brand text-white' : 'text-slate-600 dark:text-slate-300')}>
                            {m === 'quotation' ? 'Quotation' : 'From → To'}
                          </button>
                        ))}
                      </div>
                      {lines.length > 1 && (
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Remove service ${i + 1}`} onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {l.routeMode === 'quotation' ? (
                      <Field label="Quotation" htmlFor={`q-${l.key}`} className="sm:col-span-2">
                        <Combobox id={`q-${l.key}`} options={quotationOptions} value={l.quotation_id} onChange={(v) => pickQuotation(l.key, v)}
                          disabled={!customerId} placeholder={customerId ? 'Pick a quotation' : 'Pick the customer first'} emptyText="No active quotations for this customer" />
                      </Field>
                    ) : (
                      <>
                        <Field label="Loads at" htmlFor={`from-${l.key}`}>
                          <Combobox id={`from-${l.key}`} options={locationOptions} value={l.origin_location_id} onChange={(v) => setLine(l.key, { origin_location_id: v })}
                            disabled={!customerId} placeholder="Pick a place" emptyText="No places saved for this customer" />
                        </Field>
                        <Field label="Goes to" htmlFor={`to-${l.key}`}>
                          <Combobox id={`to-${l.key}`} options={locationOptions} value={l.destination_location_id} onChange={(v) => setLine(l.key, { destination_location_id: v })}
                            disabled={!customerId} placeholder="Pick a place" emptyText="No places saved for this customer" />
                        </Field>
                      </>
                    )}
                    <Field label="Truck type" htmlFor={`vt-${l.key}`}>
                      <Input id={`vt-${l.key}`} value={l.vehicle_type} onChange={(e) => setLine(l.key, { vehicle_type: e.target.value })} placeholder="e.g. 10 TON" />
                    </Field>
                    <Field label="Line type" htmlFor={`lt-${l.key}`}>
                      <Input id={`lt-${l.key}`} value={l.line_type} onChange={(e) => setLine(l.key, { line_type: e.target.value })} placeholder="e.g. Single Trip" />
                    </Field>

                    <Field label="Trips" htmlFor={`qty-${l.key}`}>
                      <Input id={`qty-${l.key}`} type="number" min={1} max={50} value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} />
                    </Field>
                    <Field label="First trip date" htmlFor={`date-${l.key}`}>
                      <Input id={`date-${l.key}`} type="date" value={l.date} onChange={(e) => setLine(l.key, { date: e.target.value })} />
                    </Field>
                    <Field label="Start time" htmlFor={`time-${l.key}`}>
                      <Input id={`time-${l.key}`} type="time" value={l.time} onChange={(e) => setLine(l.key, { time: e.target.value })} />
                    </Field>
                    <Field label="Next trips" htmlFor={`int-${l.key}`}>
                      <select id={`int-${l.key}`} className={selectCls} value={l.interval_hours} onChange={(e) => setLine(l.key, { interval_hours: e.target.value })} disabled={(n(l.quantity) ?? 1) <= 1}>
                        {INTERVALS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </Field>

                    <Field label="Who drives">
                      <div className="inline-flex h-10 rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-sm" role="group" aria-label="Who drives">
                        {(['OwnFleet', 'ThirdParty'] as const).map((f) => (
                          <button key={f} type="button" onClick={() => setLine(l.key, { fulfilment: f })}
                            className={cn('flex-1 px-3 font-semibold', l.fulfilment === f ? 'bg-brand text-white' : 'text-slate-600 dark:text-slate-300')}>
                            {f === 'OwnFleet' ? 'Own fleet' : 'Partner'}
                          </button>
                        ))}
                      </div>
                    </Field>
                    <Field label="Price per trip (SAR)" htmlFor={`price-${l.key}`}>
                      <Input id={`price-${l.key}`} type="number" min={0} step="0.01" value={l.unit_price} onChange={(e) => setLine(l.key, { unit_price: e.target.value })} placeholder="From the quotation" />
                    </Field>
                    {l.fulfilment === 'OwnFleet' ? (
                      <Field label="Driver pay per trip (SAR)" htmlFor={`pay-${l.key}`}>
                        <Input id={`pay-${l.key}`} type="number" min={0} step="0.01" value={l.driver_payout} onChange={(e) => setLine(l.key, { driver_payout: e.target.value })} />
                      </Field>
                    ) : (
                      <>
                        <Field label="Partner" htmlFor={`prov-${l.key}`}>
                          <Combobox id={`prov-${l.key}`} options={providerOptions} value={l.provider_id} onChange={(v) => setLine(l.key, { provider_id: v })} placeholder="Pick a partner" emptyText="No partners yet" />
                        </Field>
                        <Field label="Partner cost per trip (SAR)" htmlFor={`cost-${l.key}`}>
                          <Input id={`cost-${l.key}`} type="number" min={0} step="0.01" value={l.unit_cost} onChange={(e) => setLine(l.key, { unit_cost: e.target.value })} />
                        </Field>
                      </>
                    )}
                    <Field label="Hours per trip (optional)" htmlFor={`dur-${l.key}`}>
                      <Input id={`dur-${l.key}`} type="number" min={0} step="0.5" value={l.duration_hours} onChange={(e) => setLine(l.key, { duration_hours: e.target.value })} placeholder="Sets the planned end" />
                    </Field>
                  </div>
                </div>
              ))}

              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="border-dashed gap-1.5" onClick={() => setLines((prev) => [...prev, blankLine(tz)])} disabled={lines.length >= 20}>
                  <Plus className="h-4 w-4" /> Transport
                </Button>
                <span className="self-center text-xs text-slate-400">Equipment and manpower services come next.</span>
              </div>
            </section>
          </div>

          <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3 xl:sticky xl:top-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Order summary</h2>
            <dl className="flex flex-col gap-2 text-sm">
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Services</dt><dd className="font-semibold tabular-nums">{lines.length}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Trips to create</dt><dd className="font-semibold tabular-nums">{summary.trips}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Customer price</dt><dd className="font-semibold tabular-nums">{sar(summary.price)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Driver pay</dt><dd className="font-semibold tabular-nums">{sar(summary.driverPay)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Partner cost</dt><dd className="font-semibold tabular-nums">{sar(summary.partner)}</dd></div>
              <div className="flex justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-2"><dt className="font-bold">Expected margin</dt><dd><MarginText margin={summary.margin} pct={summary.pct} /></dd></div>
            </dl>
            <p className="rounded-md bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs text-slate-500">
              Expected only. Once the trips run, the order shows their real price, extra charges, driver pay and expenses.
            </p>
            {problems.length > 0 && (
              <ul className="flex flex-col gap-1 text-xs text-amber-700 dark:text-amber-300">
                {problems.slice(0, 4).map((p) => <li key={p}>• {p}</li>)}
              </ul>
            )}
            <p className="text-xs text-slate-500">Trips are created unassigned. Pick drivers and trucks on each trip, as usual.</p>
          </aside>
        </div>
      </div>
    </DashboardLayout>
  );
}
