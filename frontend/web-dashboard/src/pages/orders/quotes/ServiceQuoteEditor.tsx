/**
 * New / edit service quote (Multi-service round 2, phase 3): the customer, subject, contact,
 * valid-until date and VAT, then one card per service — transport (lane quotation or from → to,
 * per trip), equipment or manpower (catalogue type with its questions, per hour / day / job) — with
 * price and cost. A catalogue type fills the customer's agreed rate by itself (as New job order),
 * a lane quotation its rate. Totals (shared-types quoteTotals) on the right with our cost and margin,
 * which never reach the PDF. /orders/quotes/new · /orders/quotes/:id/edit
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, ArrowLeft, BadgeCheck, Copy, Plus, Trash2 } from 'lucide-react';
import { agreedRateText, quoteLineAmount, quoteTotals, type AgreedPrice, type QuoteRateUnit, type QuoteService, type ServiceQuotePayload } from '@mercon/shared-types';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Chip } from '@/components/ui/chip';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { cn } from '@/lib/utils';
import { localDateTimeToUtcIso, formatInDeploymentTz, useDeploymentTimezone } from '@/lib/datetime';
import { customerService } from '@/services/customerService';
import { quotationService } from '@/services/quotationService';
import { locationService } from '@/services/locationService';
import { serviceCatalogueService, type CatalogueField } from '@/services/serviceCatalogueService';
import { serviceQuoteService } from '@/services/serviceQuoteService';
import { MarginText, SERVICE_META, ServiceBadge, apiError, sar } from '../orderUi';

interface LineDraft {
  key: string; service: QuoteService; service_type_id: string; spec_values: Record<string, string | boolean>; service_rate_id: string;
  routeMode: 'quotation' | 'places'; quotation_id: string; origin_location_id: string; destination_location_id: string; vehicle_type: string;
  description: string; quantity: string; rate_unit: QuoteRateUnit; planned_units: string; unit_price: string; unit_cost: string;
  fulfilment: 'OwnFleet' | 'ThirdParty'; site_name: string; date: string; time: string; notes: string;
}
let seq = 0;
const newKey = () => `q${++seq}`;
const blank = (service: QuoteService): LineDraft => ({
  key: newKey(), service, service_type_id: '', spec_values: {}, service_rate_id: '', routeMode: 'quotation', quotation_id: '', origin_location_id: '', destination_location_id: '',
  vehicle_type: '', description: '', quantity: service === 'Manpower' ? '5' : '1', rate_unit: service === 'Transport' ? 'Trip' : service === 'Manpower' ? 'Day' : 'Hour',
  planned_units: service === 'Transport' ? '' : service === 'Manpower' ? '1' : '8', unit_price: '', unit_cost: '', fulfilment: 'OwnFleet', site_name: '', date: '', time: '08:00', notes: '',
});
const n = (s: string) => (s.trim() === '' ? null : Number(s));
const UNIT_WORD: Record<QuoteRateUnit, string> = { Trip: 'trip', Hour: 'hour', Day: 'day', Job: 'job' };
const selectCls = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring';
const addDays = (d: number) => { const x = new Date(Date.now() + d * 86_400_000); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

export default function ServiceQuoteEditor() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const tz = useDeploymentTimezone();
  const existing = useQuery({ queryKey: ['service-quotes', 'one', id], queryFn: () => serviceQuoteService.get(id!), enabled: !!id });
  const [customerId, setCustomerId] = useState('');
  const [subject, setSubject] = useState('');
  const [contact, setContact] = useState('');
  const [validUntil, setValidUntil] = useState(addDays(14));
  const [vat, setVat] = useState<15 | 0>(15);
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [loaded, setLoaded] = useState<string | null>(null);

  // Edit: fill the form once from the saved quote.
  useEffect(() => {
    const q = existing.data;
    if (!q || loaded === q.id) return;
    setLoaded(q.id);
    setCustomerId(q.customer.id); setSubject(q.subject ?? ''); setContact(q.contact_name ?? ''); setValidUntil(q.valid_until ?? ''); setVat(q.tax_rate === 0 ? 0 : 15);
    setNotes(q.notes ?? ''); setTerms(q.terms ?? '');
    setLines(q.lines.map((l) => ({
      ...blank(l.service), service_type_id: l.service_type_id ?? '', spec_values: l.spec_values ?? {}, service_rate_id: l.service_rate_id ?? '',
      routeMode: l.quotation_id || !l.origin_location_id ? 'quotation' : 'places', quotation_id: l.quotation_id ?? '', origin_location_id: l.origin_location_id ?? '', destination_location_id: l.destination_location_id ?? '',
      vehicle_type: l.vehicle_type ?? '', description: l.description, quantity: String(l.quantity), rate_unit: l.rate_unit, planned_units: l.planned_units != null ? String(l.planned_units) : '',
      unit_price: String(l.unit_price), unit_cost: l.unit_cost != null ? String(l.unit_cost) : '', fulfilment: l.fulfilment, site_name: l.site_name ?? '',
      date: l.planned_start ? formatInDeploymentTz(l.planned_start, tz, 'yyyy-MM-dd') : '', time: l.planned_start ? formatInDeploymentTz(l.planned_start, tz, 'HH:mm') : '08:00', notes: l.notes ?? '',
    })));
  }, [existing.data, loaded, tz]);

  const { data: customers } = useQuery({ queryKey: ['customers', 'order-picker'], queryFn: () => customerService.getAll({ per_page: 500 } as any), staleTime: 60_000 });
  const { data: quotations } = useQuery({ queryKey: ['quotations', 'order-picker', customerId], queryFn: () => quotationService.getAll({ customerId, active_only: true, per_page: 'all' }), enabled: !!customerId });
  const { data: locations } = useQuery({ queryKey: ['locations', 'order-picker', customerId], queryFn: () => locationService.getAll({ customerId, active_only: true }), enabled: !!customerId });
  const { data: catalogue = [] } = useQuery({ queryKey: ['service-catalogue', 'active', customerId || null], queryFn: () => serviceCatalogueService.list(false, customerId || null), staleTime: 60_000 });
  const customerOptions: ComboboxOption[] = useMemo(() => ((customers as any)?.data ?? []).map((c: { id: string; name: string }) => ({ value: c.id, label: c.name })), [customers]);
  const quotationList = useMemo(() => ((quotations as any)?.data ?? []) as any[], [quotations]);
  const routeOf = (q: any) => { const names = ((q?.stops ?? []) as any[]).map((s) => s.location?.name || s.source_label).filter(Boolean); return names.length >= 2 ? `${names[0]} › ${names[names.length - 1]}` : q?.name ?? ''; };
  const quotationOptions: ComboboxOption[] = useMemo(() => quotationList.map((q) => ({ value: q.id, label: `${q.name}${routeOf(q) ? ` · ${routeOf(q)}` : ''} · SAR ${Number(q.rate).toLocaleString()}` })), [quotationList]);
  const locationList = useMemo(() => ((locations as any)?.data ?? []) as any[], [locations]);
  const locationOptions: ComboboxOption[] = useMemo(() => locationList.map((l) => ({ value: l.id, label: l.name })), [locationList]);
  const typeById = useMemo(() => new Map(catalogue.flatMap((s) => s.types.map((t) => [t.id, { t, s }] as const))), [catalogue]);

  const setLine = (key: string, p: Partial<LineDraft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const agreedOf = (l: LineDraft): AgreedPrice | null => (l.service !== 'Transport' && l.service_type_id ? typeById.get(l.service_type_id)?.t.agreed ?? null : null);
  const usesAgreed = (l: LineDraft) => { const a = agreedOf(l); return !!a && n(l.unit_price) === a.unit_price && l.rate_unit === a.rate_unit; };
  const agreedPatch = (a: AgreedPrice): Partial<LineDraft> => ({ service_rate_id: a.id, rate_unit: a.rate_unit, unit_price: String(a.unit_price), ...(a.unit_cost != null ? { unit_cost: String(a.unit_cost) } : {}) });
  const pickType = (l: LineDraft, typeId: string) => {
    if (!typeId) return setLine(l.key, { service_type_id: '', spec_values: {}, service_rate_id: '' });
    const hit = typeById.get(typeId); if (!hit) return;
    const { t, s } = hit;
    const old = l.service_type_id ? typeById.get(l.service_type_id)?.t.name : undefined;
    const p: Partial<LineDraft> = {
      service_type_id: typeId, spec_values: {}, description: !l.description.trim() || l.description === old ? t.name : l.description,
      fulfilment: !s.own_allowed ? 'ThirdParty' : !s.partner_allowed ? 'OwnFleet' : l.fulfilment,
      ...(t.rate_unit && t.rate_unit !== 'Trip' ? { rate_unit: t.rate_unit } : {}), ...(t.planned_units != null ? { planned_units: String(t.planned_units) } : {}),
      ...(t.unit_price != null ? { unit_price: String(t.unit_price) } : {}), ...(t.unit_cost != null ? { unit_cost: String(t.unit_cost) } : {}),
    };
    setLine(l.key, { ...p, ...(t.agreed ? agreedPatch(t.agreed) : { service_rate_id: '' }) });
  };
  const pickLane = (l: LineDraft, qid: string) => {
    const q = quotationList.find((x) => x.id === qid);
    setLine(l.key, { quotation_id: qid, ...(q ? { unit_price: String(Number(q.rate)), vehicle_type: q.source_vehicle_label || q.vehicle_class || l.vehicle_type, description: l.description.trim() ? l.description : `Transport · ${routeOf(q)}` } : {}) });
  };
  const add = (s: QuoteService) => setLines((ls) => [...ls, blank(s)]);

  const shape = (l: LineDraft) => ({ quantity: Math.max(0, Math.trunc(n(l.quantity) ?? 0)), rate_unit: l.rate_unit, planned_units: l.rate_unit === 'Trip' || l.rate_unit === 'Job' ? null : n(l.planned_units), unit_price: n(l.unit_price) ?? 0, unit_cost: n(l.unit_cost) });
  const totals = quoteTotals(lines.map(shape), vat);
  const fieldsOf = (l: LineDraft): CatalogueField[] => (l.service_type_id ? typeById.get(l.service_type_id)?.t.fields ?? [] : []);
  const problems = lines.map((l, i) => {
    const s = `Service ${i + 1}`;
    if (l.description.trim().length < 2) return `${s}: say what it is`;
    if (!(Number(l.quantity) >= 1)) return `${s}: how many`;
    if ((l.rate_unit === 'Hour' || l.rate_unit === 'Day') && !(Number(l.planned_units) > 0)) return `${s}: how many ${l.rate_unit === 'Hour' ? 'hours' : 'days'}`;
    if (!(Number(l.unit_price) >= 0) || l.unit_price.trim() === '') return `${s}: the price`;
    if (l.service === 'Transport' && (l.routeMode === 'quotation' ? !l.quotation_id : !(l.origin_location_id && l.destination_location_id))) return `${s}: the route`;
    const missing = fieldsOf(l).find((f) => f.required && (l.spec_values[f.key] === undefined || l.spec_values[f.key] === ''));
    if (missing) return `${s}: ${missing.label}`;
    return null;
  }).filter(Boolean) as string[];
  const problem = !customerId ? 'Pick the customer' : !lines.length ? 'Add a service' : problems[0] ?? null;

  const payload = (): ServiceQuotePayload => ({
    customer_id: customerId, valid_until: validUntil || null, subject: subject.trim() || null, contact_name: contact.trim() || null,
    notes: notes.trim() || null, terms: terms.trim() || null, tax_rate: vat,
    lines: lines.map((l) => ({
      service: l.service, service_type_id: l.service === 'Transport' ? null : l.service_type_id || null, spec_values: l.service_type_id ? l.spec_values : null,
      service_rate_id: usesAgreed(l) ? agreedOf(l)!.id : null,
      quotation_id: l.service === 'Transport' && l.routeMode === 'quotation' ? l.quotation_id || null : null,
      origin_location_id: l.service === 'Transport' && l.routeMode === 'places' ? l.origin_location_id || null : null,
      destination_location_id: l.service === 'Transport' && l.routeMode === 'places' ? l.destination_location_id || null : null,
      vehicle_type: l.service === 'Transport' ? l.vehicle_type.trim() || null : null,
      description: l.description.trim(), ...shape(l), fulfilment: l.fulfilment, site_name: l.service === 'Transport' ? null : l.site_name.trim() || null,
      planned_start: l.date ? localDateTimeToUtcIso(l.date, l.time || '08:00', tz) : null, notes: l.notes.trim() || null,
    })),
  });
  const save = useMutation({
    mutationFn: () => (id ? serviceQuoteService.update(id, payload()) : serviceQuoteService.create(payload())),
    onSuccess: (q) => { qc.invalidateQueries({ queryKey: ['service-quotes'] }); toast.success(`${q.ref_id} saved`); navigate(`/orders/quotes/${q.id}`); },
    onError: (e) => toast.error(apiError(e, 'Could not save the quote')),
  });

  return (
    <DashboardLayout active="/orders/quotes" title={id ? `Edit ${existing.data?.ref_id ?? 'quote'}` : 'New quote'}>
      <div className="px-4 sm:px-6 pb-10 w-full flex flex-col gap-5 animate-fade-in">
        <div className="flex flex-wrap items-center gap-3">
          <Link to={id ? `/orders/quotes/${id}` : '/orders/quotes'} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:underline"><ArrowLeft className="h-4 w-4" /> {id ? existing.data?.ref_id ?? 'Quote' : 'Quotes'}</Link>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">{id ? `Edit ${existing.data?.ref_id ?? ''}` : 'New quote'}</h1>
          {id && existing.data?.status === 'Sent' && <Chip tone="warning" size="sm" icon={AlertTriangle}>Saving puts it back to draft; send it again</Chip>}
        </div>
        <div className="grid gap-5 lg:grid-cols-[1fr_320px] items-start">
          <div className="flex flex-col gap-4 min-w-0">
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Customer *"><Combobox options={customerOptions} value={customerId} onChange={(v) => { if (!id) { setCustomerId(v); setLines((ls) => ls.map((l) => ({ ...l, quotation_id: '', origin_location_id: '', destination_location_id: '' }))); } }} placeholder="Pick a customer" disabled={!!id} /></Field>
              <Field label="Attention of"><Input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Their person" /></Field>
              <Field label="Valid until"><Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></Field>
              <Field label="VAT">
                <div className="inline-flex h-10 w-full rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-sm" role="group" aria-label="VAT">
                  {([15, 0] as const).map((v) => <button key={v} type="button" aria-pressed={vat === v} onClick={() => setVat(v)} className={cn('flex-1 font-semibold', vat === v ? 'bg-brand text-white' : 'text-slate-600 dark:text-slate-300')}>{v}%</button>)}
                </div>
              </Field>
              <Field label="Subject" className="sm:col-span-2 lg:col-span-4"><Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Plant shutdown, Jubail — lifting and crews" /></Field>
            </section>

            {lines.map((l, i) => {
              const amount = quoteLineAmount(shape(l));
              const a = agreedOf(l);
              const fields = fieldsOf(l);
              return (
                <section key={l.key} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" aria-label={`Service ${i + 1}`}>
                  <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-sm font-bold text-slate-400">{i + 1}</span><ServiceBadge service={l.service} compact />
                    <span className="truncate text-sm font-semibold">{l.description || '—'}</span>
                    <span className="ml-auto font-bold tabular-nums">{sar(amount)}</span>
                    <Button size="icon" variant="ghost" aria-label="Copy service" onClick={() => setLines((ls) => [...ls.slice(0, i + 1), { ...l, key: newKey() }, ...ls.slice(i + 1)])}><Copy className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" aria-label="Remove service" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 className="h-4 w-4 text-slate-500" /></Button>
                  </div>
                  <div className="p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {l.service !== 'Transport' && (
                      <Field label="From the catalogue" className="sm:col-span-2">
                        <Combobox value={l.service_type_id} onChange={(v) => pickType(l, v)} placeholder="Pick a type (optional)"
                          options={[{ value: '', label: 'No catalogue type' }, ...catalogue.filter((s) => s.kind === l.service).flatMap((s) => s.types.map((t) => ({ value: t.id, label: `${t.name}${t.agreed ? ` · agreed ${agreedRateText(t.agreed)}` : t.unit_price != null ? ` · SAR ${t.unit_price}` : ''}`, group: s.name })))]} />
                      </Field>
                    )}
                    <Field label="Service as printed" className={l.service === 'Transport' ? 'sm:col-span-2 lg:col-span-4' : 'sm:col-span-2'}>
                      <Input value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} placeholder={l.service === 'Transport' ? 'Equipment transport' : l.service === 'Equipment' ? 'Crane 50 TON' : 'Riggers'} />
                    </Field>
                    {fields.length > 0 && (
                      <div className="sm:col-span-2 lg:col-span-4 rounded-lg bg-slate-50 dark:bg-slate-800/50 p-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {fields.map((f) => {
                          const v = l.spec_values[f.key];
                          const set = (val: string | boolean) => setLine(l.key, { spec_values: { ...l.spec_values, [f.key]: val } });
                          return f.type === 'yesno'
                            ? <label key={f.key} className="inline-flex items-center gap-2 text-sm self-end pb-2"><input type="checkbox" checked={v === true} onChange={(e) => set(e.target.checked)} />{f.label}</label>
                            : (
                              <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}${f.unit ? ` (${f.unit})` : ''}`}>
                                {f.type === 'select'
                                  ? <select className={selectCls} value={typeof v === 'string' ? v : ''} onChange={(e) => set(e.target.value)}><option value="">Choose…</option>{(f.options ?? []).map((o) => <option key={o}>{o}</option>)}</select>
                                  : <Input type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} value={typeof v === 'string' ? v : ''} onChange={(e) => set(e.target.value)} />}
                              </Field>
                            );
                        })}
                      </div>
                    )}
                    {l.service === 'Transport' ? (
                      <>
                        <Field label="Route from">
                          <div className="inline-flex h-10 w-full rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-sm" role="group" aria-label="Route from">
                            {(['quotation', 'places'] as const).map((m) => <button key={m} type="button" aria-pressed={l.routeMode === m} onClick={() => setLine(l.key, { routeMode: m })} className={cn('flex-1 font-semibold', l.routeMode === m ? 'bg-brand text-white' : 'text-slate-600 dark:text-slate-300')}>{m === 'quotation' ? 'Quotation' : 'From → To'}</button>)}
                          </div>
                        </Field>
                        {l.routeMode === 'quotation'
                          ? <Field label="Lane quotation" className="sm:col-span-1 lg:col-span-3"><Combobox options={quotationOptions} value={l.quotation_id} onChange={(v) => pickLane(l, v)} disabled={!customerId} placeholder={customerId ? 'Pick a quotation' : 'Pick the customer first'} emptyText="No active quotations for this customer" /></Field>
                          : (
                            <>
                              <Field label="Loads at"><Combobox options={locationOptions} value={l.origin_location_id} onChange={(v) => setLine(l.key, { origin_location_id: v })} disabled={!customerId} placeholder="Pick a place" emptyText="No places for this customer" /></Field>
                              <Field label="Delivers to"><Combobox options={locationOptions} value={l.destination_location_id} onChange={(v) => setLine(l.key, { destination_location_id: v })} disabled={!customerId} placeholder="Pick a place" emptyText="No places for this customer" /></Field>
                              <Field label="Truck type"><Input value={l.vehicle_type} onChange={(e) => setLine(l.key, { vehicle_type: e.target.value })} placeholder="e.g. Low-bed" /></Field>
                            </>
                          )}
                      </>
                    ) : (
                      <Field label="Site" className="sm:col-span-2"><Input value={l.site_name} onChange={(e) => setLine(l.key, { site_name: e.target.value })} placeholder="e.g. Jubail plant" /></Field>
                    )}
                    <Field label={l.service === 'Transport' ? 'Trips' : l.service === 'Equipment' ? 'Machines' : 'People'}><Input type="number" min={1} value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} /></Field>
                    {l.service !== 'Transport' && (
                      <Field label="Priced per">
                        <div className="inline-flex h-10 w-full rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-sm" role="group" aria-label="Priced per">
                          {(['Hour', 'Day', 'Job'] as const).map((u) => <button key={u} type="button" aria-pressed={l.rate_unit === u} onClick={() => setLine(l.key, { rate_unit: u })} className={cn('flex-1 font-semibold', l.rate_unit === u ? 'bg-brand text-white' : 'text-slate-600 dark:text-slate-300')}>{u}</button>)}
                        </div>
                      </Field>
                    )}
                    {(l.rate_unit === 'Hour' || l.rate_unit === 'Day') && <Field label={`${l.rate_unit === 'Hour' ? 'Hours' : 'Days'} each`}><Input type="number" min={0} step="0.5" value={l.planned_units} onChange={(e) => setLine(l.key, { planned_units: e.target.value })} /></Field>}
                    <Field label={`Price per ${UNIT_WORD[l.rate_unit]} (SAR)`}>
                      <Input type="number" min={0} step="0.01" value={l.unit_price} onChange={(e) => setLine(l.key, { unit_price: e.target.value })} />
                      {a && (usesAgreed(l)
                        ? <Chip tone="positive" size="sm" icon={BadgeCheck} className="mt-1.5">Agreed rate · {agreedRateText(a)}</Chip>
                        : <Chip tone="warning" size="sm" icon={AlertTriangle} className="mt-1.5" onClick={() => setLine(l.key, agreedPatch(a))} role="button">Agreed {agreedRateText(a)} · use it</Chip>)}
                    </Field>
                    <Field label={`Our cost per ${UNIT_WORD[l.rate_unit]} (SAR)`} hint="Not printed"><Input type="number" min={0} step="0.01" value={l.unit_cost} onChange={(e) => setLine(l.key, { unit_cost: e.target.value })} /></Field>
                    <Field label="Who supplies">
                      <div className="inline-flex h-10 w-full rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-sm" role="group" aria-label="Who supplies">
                        {(['OwnFleet', 'ThirdParty'] as const).map((f) => <button key={f} type="button" aria-pressed={l.fulfilment === f} onClick={() => setLine(l.key, { fulfilment: f })} className={cn('flex-1 font-semibold', l.fulfilment === f ? 'bg-brand text-white' : 'text-slate-600 dark:text-slate-300')}>{f === 'OwnFleet' ? 'Our own' : 'Partner'}</button>)}
                      </div>
                    </Field>
                    <Field label="Wanted from (optional)"><Input type="date" value={l.date} onChange={(e) => setLine(l.key, { date: e.target.value })} /></Field>
                    <Field label="Note on this service" className="sm:col-span-2 lg:col-span-4"><Input value={l.notes} onChange={(e) => setLine(l.key, { notes: e.target.value })} placeholder="Printed under the service" /></Field>
                  </div>
                </section>
              );
            })}

            <div className="grid gap-3 sm:grid-cols-3">
              {(['Transport', 'Equipment', 'Manpower'] as const).map((s) => {
                const M = SERVICE_META[s];
                return (
                  <button key={s} type="button" onClick={() => add(s)} className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-left hover:border-slate-400">
                    <span className={cn('grid h-9 w-9 place-items-center rounded-lg', M.tile)}><M.Icon className="h-4 w-4" /></span>
                    <span><span className="block font-bold text-slate-900 dark:text-slate-100"><Plus className="inline h-3.5 w-3.5" /> {s}</span><span className="block text-xs text-slate-500">{M.hint}</span></span>
                  </button>
                );
              })}
            </div>

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid gap-3 sm:grid-cols-2">
              <Field label="Notes (printed)"><textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" placeholder="What the prices include" /></Field>
              <Field label="Terms (printed)"><textarea rows={3} value={terms} onChange={(e) => setTerms(e.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" placeholder="Payment, minimum hours, mobilisation…" /></Field>
            </section>
          </div>

          <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-2 lg:sticky lg:top-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Quote total</h2>
            {lines.map((l, i) => (
              <div key={l.key} className="flex items-center gap-2 text-xs"><ServiceBadge service={l.service} compact /><span className="truncate flex-1">{l.description || `Service ${i + 1}`}</span><span className="tabular-nums">{sar(quoteLineAmount(shape(l)))}</span></div>
            ))}
            <div className="border-t border-slate-100 dark:border-slate-800 mt-1 pt-2 flex flex-col gap-1 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="tabular-nums">{sar(totals.subtotal)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">VAT {vat}%</span><span className="tabular-nums">{sar(totals.tax_amount)}</span></div>
              <div className="flex justify-between font-extrabold text-base"><span>Total</span><span className="tabular-nums">{sar(totals.total_amount)}</span></div>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2.5 text-xs flex flex-col gap-1">
              <div className="flex justify-between"><span className="text-slate-500">Our cost</span><span className="tabular-nums">{sar(totals.cost)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Margin</span><MarginText margin={totals.subtotal - totals.cost} pct={totals.margin_pct} /></div>
              <span className="text-[11px] text-slate-400">Cost and margin stay in the office; the PDF shows prices only.</span>
            </div>
            {problem && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">{problem}</p>}
            <Button disabled={!!problem || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : id ? 'Save quote' : 'Save as draft'}</Button>
          </aside>
        </div>
      </div>
    </DashboardLayout>
  );
}

function Field({ label, children, className, hint }: { label: string; children: React.ReactNode; className?: string; hint?: string }) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
    </div>
  );
}
