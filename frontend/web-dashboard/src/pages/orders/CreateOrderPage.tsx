import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, ArrowLeft, ArrowRight, BadgeCheck, ChevronDown, ChevronUp, Copy, Trash2 } from 'lucide-react';
import { agreedRateText, type AgreedPrice } from '@mercon/shared-types';
import { Chip } from '@/components/ui/chip';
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
import { vehicleService } from '@/services/vehicleService';
import { serviceCatalogueService, type CatalogueField, type CatalogueService, type CatalogueType } from '@/services/serviceCatalogueService';
import {
  jobOrderService,
  RATE_UNIT_LABEL,
  type JobOrder,
  type JobOrderFulfilment,
  type JobOrderLinePayload,
  type JobOrderPayload,
  type JobOrderService,
  type AssignmentCheckLine,
  type TripSyncResult,
} from '@/services/jobOrderService';
import { MarginText, ServiceBadge, SERVICE_META, apiError, sar } from './orderUi';
import DriverPicks, { emptyPick, picksPayload, type DriverMode, type Pick, type VehicleLite } from './DriverPicks';

type UnitChoice = 'Hour' | 'Day' | 'Job';

interface LineDraft {
  key: string;
  service: JobOrderService;
  open: boolean;
  /** Catalogue type and the answers to its questions. */
  service_type_id: string;
  spec_values: Record<string, string | boolean>;
  /** Equipment / manpower: the customer's agreed rate that filled the price ('' = none). */
  service_rate_id: string;
  // transport
  routeMode: 'quotation' | 'places';
  quotation_id: string;
  origin_location_id: string;
  destination_location_id: string;
  vehicle_type: string;
  line_type: string;
  driver_payout: string;
  driverMode: DriverMode;
  same: Pick;
  each: Pick[];
  // equipment / manpower
  resource_type: string;
  site_name: string;
  rate_unit: UnitChoice;
  planned_units: string;
  // all
  quantity: string;
  unit_price: string;
  fulfilment: JobOrderFulfilment;
  provider_id: string;
  unit_cost: string;
  date: string;
  time: string;
  interval_hours: string;
  duration_hours: string;
  notes: string;
}

const INTERVALS = [
  { value: '0', label: 'All at the same time' },
  { value: '24', label: 'One a day' },
  { value: '12', label: 'Every 12 hours' },
  { value: '168', label: 'One a week' },
];

/** Starting suggestions; anything typed is fine. Past orders' values are added from the server. */
const EQUIPMENT_PRESETS = ['Crane 25 TON', 'Crane 50 TON', 'Forklift 3 TON', 'Forklift 5 TON', 'Boom lift', 'Low-bed trailer', 'Generator'];
const MANPOWER_PRESETS = ['Labourer', 'Helper', 'Packer', 'Rigger', 'Forklift operator', 'Supervisor'];

let keySeq = 0;
const newKey = () => `l${++keySeq}`;
const today = (tz: string) => formatInDeploymentTz(new Date(), tz, 'yyyy-MM-dd');
const n = (v: string) => (v.trim() === '' || isNaN(Number(v)) ? null : Number(v));
const plural = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

function blankLine(tz: string, service: JobOrderService): LineDraft {
  return {
    key: newKey(), service, open: true, service_type_id: '', spec_values: {}, service_rate_id: '',
    routeMode: 'quotation', quotation_id: '', origin_location_id: '', destination_location_id: '',
    vehicle_type: '', line_type: '', driver_payout: '',
    driverMode: 'later', same: emptyPick(), each: [],
    resource_type: '', site_name: '', rate_unit: service === 'Manpower' ? 'Day' : 'Hour', planned_units: service === 'Manpower' ? '1' : '8',
    quantity: service === 'Manpower' ? '5' : '1', unit_price: '', fulfilment: 'OwnFleet', provider_id: '', unit_cost: '',
    date: today(tz), time: '08:00', interval_hours: '0', duration_hours: '', notes: '',
  };
}

/** Expected price / cost of one line from the form. */
function lineFigures(l: LineDraft) {
  const q = Math.max(0, n(l.quantity) ?? 0);
  if (l.service === 'Transport') {
    const price = (n(l.unit_price) ?? 0) * q;
    const cost = (l.fulfilment === 'OwnFleet' ? (n(l.driver_payout) ?? 0) : (n(l.unit_cost) ?? 0)) * q;
    return { price, cost, units: 1 };
  }
  const units = l.rate_unit === 'Job' ? 1 : Math.max(0, n(l.planned_units) ?? 0);
  return { price: (n(l.unit_price) ?? 0) * units * q, cost: (n(l.unit_cost) ?? 0) * units * q, units };
}

function lineTitle(l: LineDraft, routeText: string | null) {
  const q = n(l.quantity) ?? 0;
  if (l.service === 'Transport') return `${plural(q, 'trip')}${l.vehicle_type ? ` · ${l.vehicle_type}` : ''}${routeText ? ` · ${routeText}` : ''}`;
  const what = l.resource_type || (l.service === 'Equipment' ? 'equipment' : 'workers');
  const units = l.rate_unit === 'Job' ? 'whole job' : `${l.planned_units || 0} ${l.rate_unit === 'Hour' ? 'h' : 'day(s)'}`;
  return `${q} × ${what} · ${units}${l.site_name ? ` · ${l.site_name}` : ''}`;
}

const selectCls = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50';
const labelCls = 'text-[11px] font-semibold text-slate-500 dark:text-slate-400';

function Field({ label, htmlFor, children, className, hint }: { label: string; htmlFor?: string; children: React.ReactNode; className?: string; hint?: string }) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <label htmlFor={htmlFor} className={labelCls}>{label}</label>
      {children}
      {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
    </div>
  );
}

function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; disabled?: boolean }[]; label: string }) {
  return (
    <div className="inline-flex h-10 w-full rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-sm" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)} aria-pressed={value === o.value} disabled={o.disabled}
          className={cn('flex-1 px-2 font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed', value === o.value ? 'bg-brand text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** New order (and editing a draft at /orders/:id/edit): fill in, then review and confirm. */
export default function CreateOrderPage() {
  const { id: editId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const tz = useDeploymentTimezone();

  const [step, setStep] = useState<'edit' | 'review'>('edit');
  const [customerId, setCustomerId] = useState('');
  const [requestedBy, setRequestedBy] = useState('');
  const [division, setDivision] = useState('');
  const [customerRef, setCustomerRef] = useState('');
  const [neededBy, setNeededBy] = useState('');
  const [notes, setNotes] = useState('');
  // ?service=Equipment (the Equipment rental pack's New) starts with that service instead of Transport.
  const [startParams] = useSearchParams();
  const [lines, setLines] = useState<LineDraft[]>(() => {
    const sv = startParams.get('service');
    return [blankLine(tz, sv === 'Equipment' || sv === 'Manpower' ? sv : 'Transport')];
  });
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const { data: existing } = useQuery({ queryKey: ['job-order', editId], queryFn: () => jobOrderService.get(editId!), enabled: !!editId });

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
      const picks: Pick[] = (l.assignments ?? []).map((a) => ({ driver_id: a.driver_id ?? '', vehicle_id: a.vehicle_id ?? '', co_driver_id: a.co_driver_id ?? '' }));
      const anyPick = picks.some((x) => x.driver_id || x.vehicle_id);
      const allSame = anyPick && picks.length === l.quantity && l.quantity > 1 && picks.every((x) => JSON.stringify(x) === JSON.stringify(picks[0]));
      return {
        ...blankLine(tz, l.service),
        driverMode: !anyPick ? 'later' : allSame || l.quantity === 1 ? 'same' : 'each',
        service_type_id: l.catalogue?.type_id ?? '',
        service_rate_id: l.service_rate_id ?? '',
        spec_values: Object.fromEntries((l.specs ?? []).filter((x) => x.value !== null).map((x) => [x.key, typeof x.value === 'boolean' ? x.value : String(x.value)])),
        same: anyPick ? picks[0] : emptyPick(),
        each: picks,
        open: false,
        routeMode: l.service === 'Transport' && !l.quotation ? 'places' : 'quotation',
        quotation_id: l.quotation?.id ?? '',
        origin_location_id: pickup?.location_id ?? '',
        destination_location_id: drop?.location_id ?? '',
        vehicle_type: l.vehicle_type ?? '',
        line_type: l.line_type ?? '',
        driver_payout: l.driver_payout != null ? String(l.driver_payout) : '',
        resource_type: l.resource_type ?? '',
        site_name: l.site_name ?? '',
        rate_unit: (l.rate_unit === 'Trip' ? 'Hour' : l.rate_unit) as UnitChoice,
        planned_units: l.planned_units != null ? String(l.planned_units) : '',
        quantity: String(l.quantity),
        unit_price: l.unit_price != null ? String(l.unit_price) : '',
        fulfilment: l.fulfilment,
        provider_id: l.provider?.id ?? '',
        unit_cost: l.unit_cost != null ? String(l.unit_cost) : '',
        date: l.planned_start ? formatInDeploymentTz(l.planned_start, tz, 'yyyy-MM-dd') : today(tz),
        time: l.planned_start ? formatInDeploymentTz(l.planned_start, tz, 'HH:mm') : '08:00',
        interval_hours: String(l.interval_hours ?? 0),
        duration_hours: l.duration_hours != null ? String(l.duration_hours) : '',
        notes: l.notes ?? '',
      };
    }));
  }, [existing, loadedId, tz]);

  const { data: customers } = useQuery({ queryKey: ['customers', 'order-picker'], queryFn: () => customerService.getAll({ per_page: 500 } as any), staleTime: 60_000 });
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
  const { data: vehiclesRes } = useQuery({
    queryKey: ['vehicles', 'order-picker'],
    queryFn: () => vehicleService.getAll({ per_page: 500 }),
    staleTime: 60_000,
  });
  const vehicles: VehicleLite[] = useMemo(() => ((vehiclesRes as any)?.data ?? []).map((v: any) => ({ id: v.id, plate_number: v.plate_number, asset_type: v.asset_type, status: v.status })), [vehiclesRes]);
  // With the customer: each type carries their agreed rate in force (equipment / manpower prices).
  const { data: catalogue = [] } = useQuery({ queryKey: ['service-catalogue', 'active', customerId || null], queryFn: () => serviceCatalogueService.list(false, customerId || null), staleTime: 60_000 });
  const typeById = useMemo(() => {
    const m = new Map<string, { type: CatalogueType; service: CatalogueService }>();
    for (const sv of catalogue) for (const t of sv.types) m.set(t.id, { type: t, service: sv });
    return m;
  }, [catalogue]);
  const { data: suggestions } = useQuery({
    queryKey: ['job-orders', 'suggestions', customerId],
    queryFn: () => jobOrderService.suggestions(customerId || undefined),
    staleTime: 60_000,
  });

  const customerOptions: ComboboxOption[] = useMemo(() => (customers?.data ?? []).map((c) => ({ value: c.id, label: c.name })), [customers]);
  const customerName = customerOptions.find((c) => c.value === customerId)?.label as string | undefined;
  const quotationList = useMemo(() => quotations?.data ?? [], [quotations]);
  const quotationRoute = (q: any) => {
    const names = ((q?.stops ?? []) as any[]).map((s) => s.location?.name || s.source_label).filter(Boolean);
    return names.length >= 2 ? `${names[0]} → ${names[names.length - 1]}` : '';
  };
  const quotationOptions: ComboboxOption[] = useMemo(() => quotationList.map((q: any) => {
    const route = quotationRoute(q);
    return {
      value: q.id,
      label: `${q.quotation_number != null ? `#${q.quotation_number} · ` : ''}${q.name}${route ? ` · ${route}` : ''} · SAR ${Number(q.rate).toLocaleString()}`,
      keywords: `${q.quotation_number ?? ''} ${q.name} ${route} ${q.vehicle_class ?? ''}`,
    };
  }), [quotationList]);
  const locationList = useMemo(() => locations?.data ?? [], [locations]);
  const locationOptions: ComboboxOption[] = useMemo(() => locationList.map((l: any) => ({ value: l.id, label: l.name, keywords: `${l.name} ${l.city ?? ''} ${l.code ?? ''}` })), [locationList]);
  const providerList = useMemo(() => ((providers as any)?.data ?? []) as { id: string; name: string }[], [providers]);
  const providerOptions: ComboboxOption[] = useMemo(() => providerList.map((p) => ({ value: p.id, label: p.name })), [providerList]);

  const routeText = (l: LineDraft): string | null => {
    if (l.service !== 'Transport') return l.site_name || null;
    if (l.routeMode === 'quotation') return quotationRoute(quotationList.find((q: any) => q.id === l.quotation_id)) || null;
    const name = (id: string) => (locationList as any[]).find((x) => x.id === id)?.name;
    return l.origin_location_id && l.destination_location_id ? `${name(l.origin_location_id)} → ${name(l.destination_location_id)}` : null;
  };

  /** The lane endpoints of a transport line, for ranking drivers who know the route. */
  const endpointsOf = (l: LineDraft): { origin: string | null; destination: string | null } => {
    if (l.routeMode === 'places') return { origin: l.origin_location_id || null, destination: l.destination_location_id || null };
    const stops = ((quotationList.find((q: any) => q.id === l.quotation_id) as any)?.stops ?? []) as any[];
    const id = (st: any) => st?.locationId ?? st?.location?.id ?? null;
    return { origin: id(stops.find((st) => st.stop_type === 'Pickup') ?? stops[0]), destination: id([...stops].reverse().find((st) => st.stop_type === 'Dropoff') ?? stops[stops.length - 1]) };
  };
  const startIso = (l: LineDraft) => (l.date && l.time ? localDateTimeToUtcIso(l.date, l.time, tz) : null);

  // Would any picked driver or truck be double-booked? Checked as picks change.
  const checkLines: AssignmentCheckLine[] = useMemo(() => lines.flatMap((l, i) => {
    if (l.service !== 'Transport' || l.fulfilment !== 'OwnFleet') return [];
    const q = n(l.quantity) ?? 0;
    const picks = picksPayload(l.driverMode, l.same, l.each, q);
    const start = l.date && l.time ? localDateTimeToUtcIso(l.date, l.time, tz) : null;
    if (!picks || !start || q < 1 || q > 50) return [];
    return [{ line_no: i + 1, planned_start: start, interval_hours: Number(l.interval_hours) || 0, duration_hours: n(l.duration_hours), quantity: q, assignments: picks }];
  }), [lines, tz]);
  const { data: clashList } = useQuery({
    queryKey: ['job-orders', 'check-assignments', checkLines],
    queryFn: () => jobOrderService.checkAssignments(checkLines),
    enabled: checkLines.length > 0,
    staleTime: 15_000,
  });
  const clashes = checkLines.length ? (clashList ?? []) : [];
  const clashesFor = (lineNo: number) => Object.fromEntries(clashes.filter((c) => c.line_no === lineNo).map((c) => [c.trip_number, c.message]));

  /** Picking a catalogue type fills what it knows (name, unit, prices, who may supply); answers start empty. */
  const pickType = (key: string, typeId: string) => setLines((prev) => prev.map((l) => {
    if (l.key !== key) return l;
    if (!typeId) return { ...l, service_type_id: '', spec_values: {}, service_rate_id: '' };
    const hit = typeById.get(typeId);
    if (!hit) return l;
    const { type: t, service: sv } = hit;
    const oldName = l.service_type_id ? typeById.get(l.service_type_id)?.type.name : undefined;
    const named = (cur: string) => (!cur.trim() || cur === oldName ? t.name : cur);
    const fulfilment: JobOrderFulfilment = !sv.own_allowed ? 'ThirdParty' : !sv.partner_allowed ? 'OwnFleet' : l.fulfilment;
    return {
      ...l,
      service_type_id: typeId,
      spec_values: {},
      fulfilment,
      ...(l.service === 'Transport'
        ? { vehicle_type: named(l.vehicle_type), ...(t.unit_price != null && !l.quotation_id ? { unit_price: String(t.unit_price) } : {}) }
        : {
          resource_type: named(l.resource_type),
          ...(t.rate_unit && t.rate_unit !== 'Trip' ? { rate_unit: t.rate_unit } : {}),
          ...(t.planned_units != null ? { planned_units: String(t.planned_units) } : {}),
          ...(t.unit_price != null ? { unit_price: String(t.unit_price) } : {}),
        }),
      ...(t.unit_cost != null && (l.service !== 'Transport' || fulfilment === 'ThirdParty') ? { unit_cost: String(t.unit_cost) } : {}),
      // The customer's agreed rate wins over the catalogue's default price.
      ...(l.service !== 'Transport' ? agreedPatch(t.agreed ?? null) : {}),
    };
  }));
  /** What an agreed rate puts on a line (or clears the link when there is none). */
  const agreedPatch = (a: AgreedPrice | null): Partial<LineDraft> => (a
    ? { service_rate_id: a.id, rate_unit: a.rate_unit, unit_price: String(a.unit_price), ...(a.unit_cost != null ? { unit_cost: String(a.unit_cost) } : {}) }
    : { service_rate_id: '' });
  const agreedOf = (l: LineDraft) => (l.service !== 'Transport' && l.service_type_id ? typeById.get(l.service_type_id)?.type.agreed ?? null : null);
  // A new customer (or the catalogue loading) brings their own agreed rates to the lines already typed.
  useEffect(() => {
    setLines((prev) => {
      let changed = false;
      const next = prev.map((l) => {
        const a = agreedOf(l);
        if (a && l.service_rate_id !== a.id) { changed = true; return { ...l, ...agreedPatch(a) }; }
        if (!a && l.service_rate_id && typeById.size) { changed = true; return { ...l, service_rate_id: '' }; }
        return l;
      });
      return changed ? next : prev;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeById]);
  const fieldsOf = (l: LineDraft): CatalogueField[] => (l.service_type_id ? typeById.get(l.service_type_id)?.type.fields ?? [] : []);
  /** "Weight: 1,200 kg · Fragile: Yes" from the form. */
  const answersText = (l: LineDraft) => fieldsOf(l)
    .map((f) => {
      const v = l.spec_values[f.key];
      if (v === undefined || v === '' || v === false) return null;
      return `${f.label}: ${v === true ? 'Yes' : `${v}${f.unit ? ` ${f.unit}` : ''}`}`;
    })
    .filter(Boolean).join(' · ');

  const setLine = (key: string, patch: Partial<LineDraft>) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLine = (service: JobOrderService) => setLines((prev) => [...prev.map((l) => ({ ...l, open: false })), blankLine(tz, service)]);
  const duplicateLine = (key: string) => setLines((prev) => {
    const i = prev.findIndex((l) => l.key === key);
    const copy = { ...prev[i], key: newKey(), open: true };
    return [...prev.slice(0, i + 1).map((l) => ({ ...l, open: false })), copy, ...prev.slice(i + 1)];
  });
  const moveLine = (key: string, dir: -1 | 1) => setLines((prev) => {
    const i = prev.findIndex((l) => l.key === key);
    const j = i + dir;
    if (j < 0 || j >= prev.length) return prev;
    const next = [...prev];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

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

  const summary = useMemo(() => {
    const by: Record<JobOrderService, { price: number; cost: number; count: number; people: number }> = {
      Transport: { price: 0, cost: 0, count: 0, people: 0 },
      Equipment: { price: 0, cost: 0, count: 0, people: 0 },
      Manpower: { price: 0, cost: 0, count: 0, people: 0 },
    };
    for (const l of lines) {
      const f = lineFigures(l);
      const q = Math.max(0, n(l.quantity) ?? 0);
      by[l.service].price += f.price;
      by[l.service].cost += f.cost;
      if (l.service === 'Manpower') { by.Manpower.count += 1; by.Manpower.people += q; } else by[l.service].count += q;
    }
    const price = by.Transport.price + by.Equipment.price + by.Manpower.price;
    const cost = by.Transport.cost + by.Equipment.cost + by.Manpower.cost;
    const margin = Math.round((price - cost) * 100) / 100;
    const creates = [
      by.Transport.count ? plural(by.Transport.count, 'trip') : '',
      by.Equipment.count ? plural(by.Equipment.count, 'machine') : '',
      by.Manpower.count ? `${plural(by.Manpower.count, 'crew')} (${by.Manpower.people} people)` : '',
    ].filter(Boolean).join(', ');
    return { by, price, cost, margin, pct: price > 0 ? Math.round((margin / price) * 1000) / 10 : null, creates };
  }, [lines]);

  const problems = useMemo(() => {
    const out: string[] = [];
    if (!customerId) out.push('Pick the customer.');
    lines.forEach((l, i) => {
      const s = `Service ${i + 1}`;
      if (l.service === 'Transport') {
        if (l.routeMode === 'quotation' && !l.quotation_id) out.push(`${s}: pick a quotation, or switch to From → To.`);
        if (l.routeMode === 'places' && (!l.origin_location_id || !l.destination_location_id)) out.push(`${s}: pick where it loads and where it goes.`);
      } else {
        if (!l.resource_type.trim()) out.push(`${s}: say which ${l.service === 'Equipment' ? 'equipment' : 'workers'}.`);
        if (l.rate_unit !== 'Job' && !(n(l.planned_units) && (n(l.planned_units) ?? 0) > 0)) out.push(`${s}: how many ${l.rate_unit === 'Hour' ? 'hours' : 'days'}?`);
        if (n(l.unit_price) == null) out.push(`${s}: the price per ${RATE_UNIT_LABEL[l.rate_unit]}.`);
      }
      if (!n(l.quantity) || (n(l.quantity) ?? 0) < 1) out.push(`${s}: how many?`);
      for (const f of fieldsOf(l)) {
        const v = l.spec_values[f.key];
        if (f.required && f.type !== 'yesno' && (v === undefined || String(v).trim() === '')) out.push(`${s}: answer “${f.label}”.`);
        if (f.type === 'number' && v !== undefined && String(v).trim() !== '' && isNaN(Number(String(v).replace(/,/g, '')))) out.push(`${s}: ${f.label} must be a number.`);
      }
      if (!l.date || !l.time) out.push(`${s}: when does it start?`);
    });
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, lines, typeById]);

  const linePayload = (l: LineDraft): JobOrderLinePayload => {
    const base = {
      service: l.service,
      service_type_id: l.service_type_id || null,
      spec_values: l.service_type_id ? l.spec_values : null,
      quantity: n(l.quantity) ?? 1,
      unit_price: n(l.unit_price),
      fulfilment: l.fulfilment,
      provider_id: l.fulfilment === 'ThirdParty' ? (l.provider_id || null) : null,
      planned_start: localDateTimeToUtcIso(l.date, l.time, tz),
      interval_hours: Number(l.interval_hours) || 0,
      duration_hours: n(l.duration_hours),
      notes: l.notes.trim() || null,
    };
    if (l.service !== 'Transport') {
      return {
        ...base,
        resource_type: l.resource_type.trim() || null,
        site_name: l.site_name.trim() || null,
        // Linked to the agreed rate only while the line still has its price and unit.
        service_rate_id: (() => { const a = agreedOf(l); return a && l.service_rate_id === a.id && n(l.unit_price) === a.unit_price && l.rate_unit === a.rate_unit ? a.id : null; })(),
        rate_unit: l.rate_unit,
        planned_units: l.rate_unit === 'Job' ? null : n(l.planned_units),
        unit_cost: n(l.unit_cost),
      };
    }
    return {
      ...base,
      ...(l.routeMode === 'quotation'
        ? { quotation_id: l.quotation_id }
        : { origin_location_id: l.origin_location_id, destination_location_id: l.destination_location_id }),
      vehicle_type: l.vehicle_type.trim() || null,
      line_type: l.line_type.trim() || null,
      driver_payout: l.fulfilment === 'OwnFleet' ? n(l.driver_payout) : null,
      assignments: l.fulfilment === 'OwnFleet' ? picksPayload(l.driverMode, l.same, l.each, n(l.quantity) ?? 0) : null,
      unit_cost: l.fulfilment === 'ThirdParty' ? n(l.unit_cost) : null,
    };
  };

  const payload = (confirm: boolean): JobOrderPayload => ({
    customer_id: customerId,
    requested_by: requestedBy.trim() || null,
    division: division.trim() || null,
    customer_reference: customerRef.trim() || null,
    needed_by: neededBy ? localDateTimeToUtcIso(neededBy, '23:59', tz) : null,
    notes: notes.trim() || null,
    confirm,
    lines: lines.map(linePayload),
  });

  const afterSave = (order: JobOrder, sync?: TripSyncResult) => {
    queryClient.invalidateQueries({ queryKey: ['job-orders'] });
    queryClient.invalidateQueries({ queryKey: ['job-order'] });
    if (sync) {
      const made = [sync.created.length ? plural(sync.created.length, 'trip') : '', sync.work_created?.length ? plural(sync.work_created.length, 'work entry', 'work entries') : ''].filter(Boolean).join(' and ');
      const unassigned = sync.unassigned ?? [];
      if (unassigned.length) {
        toast.warning(`${unassigned.map((u) => u.ref_id ?? `Trip ${u.trip_number}`).join(', ')} created without the picked driver: ${unassigned[0].message}`, { duration: 10_000 });
      }
      if (sync.failed.length) {
        const f = sync.failed[0];
        toast.warning(`${order.ref_id} confirmed${made ? `, ${made} created` : ''}. Service ${f.line_no}, trip ${f.trip_number}: ${f.message}`);
      } else {
        toast.success(`${order.ref_id} confirmed${made ? `: ${made} created` : ''}.`);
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
  const busy = save.isPending;

  return (
    <DashboardLayout active="/orders" title={editId ? 'Edit order' : 'New order'}>
      <datalist id="dl-requested-by">{(suggestions?.requested_by ?? []).map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="dl-division">{(suggestions?.division ?? []).map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="dl-equipment">{[...new Set([...(suggestions?.equipment ?? []), ...EQUIPMENT_PRESETS])].map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="dl-manpower">{[...new Set([...(suggestions?.manpower ?? []), ...MANPOWER_PRESETS])].map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="dl-sites">{(suggestions?.sites ?? []).map((v) => <option key={v} value={v} />)}</datalist>

      <div className="px-4 sm:px-6 pb-10 w-full flex flex-col gap-5 animate-fade-in">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <Link to={editId ? `/orders/${editId}` : '/orders'} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-brand">
              <ArrowLeft className="h-3.5 w-3.5" /> {editId ? existing?.ref_id ?? 'Order' : 'Orders'}
            </Link>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">{editId ? `Edit ${existing?.ref_id ?? 'order'}` : 'New order'}</h1>
          </div>
          <ol className="flex items-center gap-2 text-sm" aria-label="Steps">
            {(['edit', 'review'] as const).map((s, i) => (
              <li key={s} className="flex items-center gap-2">
                {i > 0 && <span className="h-px w-6 bg-slate-300 dark:bg-slate-700" />}
                <span className={cn('grid h-6 w-6 place-items-center rounded-full text-xs font-bold', step === s ? 'bg-brand text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500')}>{i + 1}</span>
                <span className={cn('font-semibold', step === s ? 'text-slate-900 dark:text-slate-100' : 'text-slate-500')}>{s === 'edit' ? 'Order' : 'Review & confirm'}</span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy || !customerId || editingConfirmed} onClick={() => save.mutate(false)}>Save draft</Button>
            {step === 'edit' ? (
              <Button className="gap-1.5" disabled={problems.length > 0 || editingConfirmed} onClick={() => { setStep('review'); window.scrollTo({ top: 0 }); }}>
                Review <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button disabled={busy || problems.length > 0 || editingConfirmed} onClick={() => save.mutate(true)}>
                {busy ? 'Saving…' : 'Confirm order'}
              </Button>
            )}
          </div>
        </div>

        {editingConfirmed && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            This order is already confirmed. Change quantities and work on the order page; its services can't be replaced here.
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
          {step === 'edit' ? (
            <div className="flex flex-col gap-5 min-w-0">
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Order</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <Field label="Customer *" htmlFor="order-customer">
                    <Combobox id="order-customer" options={customerOptions} value={customerId} disabled={!!editId}
                      onChange={(v) => { setCustomerId(v); setLines((prev) => prev.map((l) => ({ ...l, quotation_id: '', origin_location_id: '', destination_location_id: '' }))); }}
                      placeholder="Pick a customer" />
                  </Field>
                  <Field label="Requested by" htmlFor="order-requested-by">
                    <Input id="order-requested-by" list="dl-requested-by" value={requestedBy} onChange={(e) => setRequestedBy(e.target.value)} placeholder="Their person" autoComplete="off" />
                  </Field>
                  <Field label="Division" htmlFor="order-division">
                    <Input id="order-division" list="dl-division" value={division} onChange={(e) => setDivision(e.target.value)} placeholder="e.g. Central warehouse" autoComplete="off" />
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

              <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Services in this order</h2>
                  <span className="text-xs text-slate-500">Transport runs as trips. Equipment and manpower are started and finished on the order page.</span>
                </div>

                {lines.map((l, i) => {
                  const f = lineFigures(l);
                  const title = lineTitle(l, routeText(l));
                  return (
                    <div key={l.key} className={cn('rounded-xl border bg-white dark:bg-slate-900 overflow-hidden', l.open ? 'border-slate-300 dark:border-slate-600 shadow-sm' : 'border-slate-200 dark:border-slate-800')}>
                      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                        <button type="button" className="flex flex-1 min-w-0 items-center gap-3 text-left" onClick={() => setLine(l.key, { open: !l.open })} aria-expanded={l.open}>
                          <span className="text-sm font-bold tabular-nums text-slate-400">{i + 1}</span>
                          <ServiceBadge service={l.service} />
                          <span className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</span>
                        </button>
                        <span className="text-sm font-bold tabular-nums">{sar(f.price)}</span>
                        <MarginText margin={Math.round((f.price - f.cost) * 100) / 100} pct={f.price > 0 ? Math.round(((f.price - f.cost) / f.price) * 1000) / 10 : null} className="text-xs" />
                        <div className="flex items-center">
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Move service ${i + 1} up`} disabled={i === 0} onClick={() => moveLine(l.key, -1)}><ChevronUp className="h-4 w-4" /></Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Move service ${i + 1} down`} disabled={i === lines.length - 1} onClick={() => moveLine(l.key, 1)}><ChevronDown className="h-4 w-4" /></Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Copy service ${i + 1}`} onClick={() => duplicateLine(l.key)}><Copy className="h-4 w-4" /></Button>
                          {lines.length > 1 && (
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-rose-600" aria-label={`Remove service ${i + 1}`} onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}><Trash2 className="h-4 w-4" /></Button>
                          )}
                        </div>
                      </div>

                      {l.open && (
                        <div className="border-t border-slate-100 dark:border-slate-800 px-4 py-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          {catalogue.some((sv) => sv.kind === l.service && sv.types.length) && (
                            <Field label="From the catalogue" htmlFor={`cat-${l.key}`} className="sm:col-span-2 lg:col-span-4">
                              <Combobox id={`cat-${l.key}`} value={l.service_type_id} onChange={(v) => pickType(l.key, v)} placeholder="Pick a service type (optional)"
                                options={[
                                  { value: '', label: 'No catalogue type' },
                                  ...catalogue.filter((sv) => sv.kind === l.service).flatMap((sv) => sv.types.map((t) => ({
                                    value: t.id,
                                    label: `${t.name}${t.unit_price != null ? ` · ${sar(t.unit_price)}${t.rate_unit && t.rate_unit !== 'Trip' ? ` / ${t.rate_unit.toLowerCase()}` : ''}` : ''}${t.fields.length ? ` · ${t.fields.length} question${t.fields.length === 1 ? '' : 's'}` : ''}`,
                                    keywords: `${sv.name} ${t.name}`,
                                    group: sv.name,
                                  }))),
                                ]} />
                            </Field>
                          )}
                          {fieldsOf(l).length > 0 && (
                            <div className="sm:col-span-2 lg:col-span-4 rounded-lg bg-slate-50 dark:bg-slate-800/50 p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                              <span className="sm:col-span-2 lg:col-span-4 text-xs font-bold text-slate-700 dark:text-slate-200">{typeById.get(l.service_type_id)?.type.name}: details</span>
                              {fieldsOf(l).map((f) => {
                                const id = `spec-${l.key}-${f.key}`;
                                const v = l.spec_values[f.key];
                                const set = (val: string | boolean) => setLine(l.key, { spec_values: { ...l.spec_values, [f.key]: val } });
                                return f.type === 'yesno' ? (
                                  <label key={f.key} htmlFor={id} className="inline-flex items-center gap-2 text-sm self-end pb-2">
                                    <input id={id} type="checkbox" checked={v === true} onChange={(e) => set(e.target.checked)} />
                                    <span>{f.label}{f.hint && <span className="block text-[11px] text-slate-500">{f.hint}</span>}</span>
                                  </label>
                                ) : (
                                  <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}${f.type === 'number' && f.unit ? ` (${f.unit})` : ''}`} htmlFor={id}>
                                    {f.type === 'select' ? (
                                      <select id={id} className={selectCls} value={typeof v === 'string' ? v : ''} onChange={(e) => set(e.target.value)}>
                                        <option value="">Choose…</option>
                                        {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                                      </select>
                                    ) : (
                                      <Input id={id} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} value={typeof v === 'string' ? v : ''} onChange={(e) => set(e.target.value)} />
                                    )}
                                    {f.hint && <span className="text-[11px] text-slate-500">{f.hint}</span>}
                                  </Field>
                                );
                              })}
                            </div>
                          )}
                          {l.service === 'Transport' ? (
                            <>
                              <Field label="Route from" className="sm:col-span-2 lg:col-span-1">
                                <Segmented label="Route from" value={l.routeMode} onChange={(v) => setLine(l.key, { routeMode: v })} options={[{ value: 'quotation', label: 'Quotation' }, { value: 'places', label: 'From → To' }]} />
                              </Field>
                              {l.routeMode === 'quotation' ? (
                                <Field label="Quotation" htmlFor={`q-${l.key}`} className="sm:col-span-2 lg:col-span-3">
                                  <Combobox id={`q-${l.key}`} options={quotationOptions} value={l.quotation_id} onChange={(v) => pickQuotation(l.key, v)}
                                    disabled={!customerId} placeholder={customerId ? 'Pick a quotation' : 'Pick the customer first'} emptyText="No active quotations for this customer" />
                                </Field>
                              ) : (
                                <>
                                  <Field label="Loads at" htmlFor={`from-${l.key}`} className="lg:col-span-1">
                                    <Combobox id={`from-${l.key}`} options={locationOptions} value={l.origin_location_id} onChange={(v) => setLine(l.key, { origin_location_id: v })} disabled={!customerId} placeholder="Pick a place" emptyText="No places saved for this customer" />
                                  </Field>
                                  <Field label="Goes to" htmlFor={`to-${l.key}`} className="lg:col-span-2">
                                    <Combobox id={`to-${l.key}`} options={locationOptions} value={l.destination_location_id} onChange={(v) => setLine(l.key, { destination_location_id: v })} disabled={!customerId} placeholder="Pick a place" emptyText="No places saved for this customer" />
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
                              <Field label="Hours per trip" htmlFor={`dur-${l.key}`} hint="Optional · sets the planned end">
                                <Input id={`dur-${l.key}`} type="number" min={0} step="0.5" value={l.duration_hours} onChange={(e) => setLine(l.key, { duration_hours: e.target.value })} />
                              </Field>
                            </>
                          ) : (
                            <>
                              <Field label={l.service === 'Equipment' ? 'Equipment *' : 'Workers *'} htmlFor={`rt-${l.key}`} className="sm:col-span-2">
                                <Input id={`rt-${l.key}`} list={l.service === 'Equipment' ? 'dl-equipment' : 'dl-manpower'} value={l.resource_type} onChange={(e) => setLine(l.key, { resource_type: e.target.value })}
                                  placeholder={l.service === 'Equipment' ? 'e.g. Crane 50 TON' : 'e.g. Labourer'} autoComplete="off" />
                              </Field>
                              <Field label="Site" htmlFor={`site-${l.key}`} className="sm:col-span-2">
                                <Input id={`site-${l.key}`} list="dl-sites" value={l.site_name} onChange={(e) => setLine(l.key, { site_name: e.target.value })} placeholder="e.g. Jeddah – Site A" autoComplete="off" />
                              </Field>
                              <Field label={l.service === 'Equipment' ? 'How many machines' : 'Headcount'} htmlFor={`qty-${l.key}`}>
                                <Input id={`qty-${l.key}`} type="number" min={1} max={l.service === 'Equipment' ? 50 : 500} value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} />
                              </Field>
                              <Field label="Priced per">
                                <Segmented label="Priced per" value={l.rate_unit} onChange={(v) => setLine(l.key, { rate_unit: v })} options={[{ value: 'Hour', label: 'Hour' }, { value: 'Day', label: 'Day' }, { value: 'Job', label: 'Job' }]} />
                              </Field>
                              {l.rate_unit !== 'Job' ? (
                                <Field label={`${l.rate_unit === 'Hour' ? 'Hours' : 'Days'} ${l.service === 'Equipment' ? 'per machine' : 'per person'}`} htmlFor={`units-${l.key}`}>
                                  <Input id={`units-${l.key}`} type="number" min={0} step={l.rate_unit === 'Hour' ? '0.5' : '1'} value={l.planned_units} onChange={(e) => setLine(l.key, { planned_units: e.target.value })} />
                                </Field>
                              ) : (
                                <Field label="Hours on site" htmlFor={`dur-${l.key}`} hint="Optional · sets the planned end">
                                  <Input id={`dur-${l.key}`} type="number" min={0} step="0.5" value={l.duration_hours} onChange={(e) => setLine(l.key, { duration_hours: e.target.value })} />
                                </Field>
                              )}
                              <div className="hidden lg:block" />
                            </>
                          )}

                          <Field label={l.service === 'Transport' ? 'First trip date' : 'Start date'} htmlFor={`date-${l.key}`}>
                            <Input id={`date-${l.key}`} type="date" value={l.date} onChange={(e) => setLine(l.key, { date: e.target.value })} />
                          </Field>
                          <Field label="Start time" htmlFor={`time-${l.key}`}>
                            <Input id={`time-${l.key}`} type="time" value={l.time} onChange={(e) => setLine(l.key, { time: e.target.value })} />
                          </Field>
                          {l.service !== 'Manpower' ? (
                            <Field label={l.service === 'Transport' ? 'Next trips' : 'Next machines'} htmlFor={`int-${l.key}`}>
                              <select id={`int-${l.key}`} className={selectCls} value={l.interval_hours} onChange={(e) => setLine(l.key, { interval_hours: e.target.value })} disabled={(n(l.quantity) ?? 1) <= 1}>
                                {INTERVALS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                              </select>
                            </Field>
                          ) : <div className="hidden lg:block" />}
                          <Field label={l.service === 'Transport' ? 'Who drives' : 'Who supplies'}>
                            <Segmented label="Who supplies" value={l.fulfilment} onChange={(v) => setLine(l.key, { fulfilment: v })}
                              options={[
                                { value: 'OwnFleet', label: l.service === 'Transport' ? 'Own fleet' : 'Our own', disabled: l.service_type_id ? typeById.get(l.service_type_id)?.service.own_allowed === false : false },
                                { value: 'ThirdParty', label: 'Partner', disabled: l.service_type_id ? typeById.get(l.service_type_id)?.service.partner_allowed === false : false },
                              ]} />
                          </Field>

                          <Field label={`Price per ${l.service === 'Manpower' ? 'person per ' : l.service === 'Equipment' ? 'machine per ' : ''}${RATE_UNIT_LABEL[l.service === 'Transport' ? 'Trip' : l.rate_unit]} (SAR)`} htmlFor={`price-${l.key}`}>
                            <Input id={`price-${l.key}`} type="number" min={0} step="0.01" value={l.unit_price} onChange={(e) => setLine(l.key, { unit_price: e.target.value })} placeholder={l.service === 'Transport' ? 'From the quotation' : ''} />
                            <AgreedHint agreed={agreedOf(l)} price={n(l.unit_price)} unit={l.rate_unit} onUse={(a) => setLine(l.key, agreedPatch(a))} />
                          </Field>
                          {l.service === 'Transport' && l.fulfilment === 'OwnFleet' ? (
                            <Field label="Driver pay per trip (SAR)" htmlFor={`pay-${l.key}`}>
                              <Input id={`pay-${l.key}`} type="number" min={0} step="0.01" value={l.driver_payout} onChange={(e) => setLine(l.key, { driver_payout: e.target.value })} />
                            </Field>
                          ) : (
                            <Field label={`${l.fulfilment === 'ThirdParty' ? 'Partner cost' : 'Our running cost'} per ${RATE_UNIT_LABEL[l.service === 'Transport' ? 'Trip' : l.rate_unit]} (SAR)`} htmlFor={`cost-${l.key}`}
                              hint={l.fulfilment === 'OwnFleet' ? 'Fuel, operator pay, wear' : undefined}>
                              <Input id={`cost-${l.key}`} type="number" min={0} step="0.01" value={l.unit_cost} onChange={(e) => setLine(l.key, { unit_cost: e.target.value })} />
                            </Field>
                          )}
                          {l.fulfilment === 'ThirdParty' && (
                            <Field label="Partner" htmlFor={`prov-${l.key}`}>
                              <Combobox id={`prov-${l.key}`} options={providerOptions} value={l.provider_id} onChange={(v) => setLine(l.key, { provider_id: v })} placeholder="Pick a partner" emptyText="No partners yet" />
                            </Field>
                          )}
                          {l.service === 'Transport' && l.fulfilment === 'OwnFleet' && (
                            <div className="sm:col-span-2 lg:col-span-4">
                              <DriverPicks
                                idPrefix={l.key}
                                tz={tz}
                                customerId={customerId}
                                originLocationId={endpointsOf(l).origin}
                                destinationLocationId={endpointsOf(l).destination}
                                vehicleClass={l.vehicle_type || null}
                                firstStart={startIso(l)}
                                intervalHours={Number(l.interval_hours) || 0}
                                durationHours={n(l.duration_hours)}
                                quantity={Math.min(50, Math.max(1, n(l.quantity) ?? 1))}
                                vehicles={vehicles}
                                mode={l.driverMode}
                                same={l.same}
                                each={l.each}
                                problems={clashesFor(i + 1)}
                                onChange={({ mode, ...rest }) => setLine(l.key, { ...rest, ...(mode ? { driverMode: mode } : {}) })}
                              />
                            </div>
                          )}
                          <Field label="Note for this service" htmlFor={`note-${l.key}`} className={l.fulfilment === 'ThirdParty' ? '' : 'lg:col-span-2'}>
                            <Input id={`note-${l.key}`} value={l.notes} onChange={(e) => setLine(l.key, { notes: e.target.value })} placeholder="Optional" />
                          </Field>

                          {l.service !== 'Transport' && n(l.unit_price) != null && (
                            <p className="sm:col-span-2 lg:col-span-4 rounded-md bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                              {n(l.quantity) ?? 0} {l.service === 'Manpower' ? 'people' : 'machine(s)'} × {l.rate_unit === 'Job' ? 'the whole job' : `${f.units} ${l.rate_unit === 'Hour' ? 'h' : 'day(s)'}`} × {sar(n(l.unit_price))} = <b>{sar(f.price)}</b>
                              {n(l.unit_cost) != null && <> · cost {sar(f.cost)}</>}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(['Transport', 'Equipment', 'Manpower'] as const).map((s) => {
                    const M = SERVICE_META[s];
                    return (
                      <button key={s} type="button" onClick={() => addLine(s)} disabled={lines.length >= 20}
                        className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/60 px-4 py-3 text-left hover:border-brand hover:bg-brand/5 transition-colors disabled:opacity-50">
                        <span className={cn('grid h-9 w-9 place-items-center rounded-lg', M.tile)}><M.Icon className="h-4.5 w-4.5" /></span>
                        <span className="flex flex-col">
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100">+ {s}</span>
                          <span className="text-xs text-slate-500">{M.hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          ) : (
            <ReviewStep
              customerName={customerName ?? existing?.customer.name ?? '—'}
              requestedBy={requestedBy} division={division} customerRef={customerRef} neededBy={neededBy} notes={notes}
              lines={lines} routeText={routeText}
              providerName={(id) => providerList.find((p) => p.id === id)?.name}
              vehiclePlate={(id) => vehicles.find((v) => v.id === id)?.plate_number}
              clashes={clashes}
              answersText={answersText}
              onBack={() => setStep('edit')}
            />
          )}

          <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3 xl:sticky xl:top-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Order summary</h2>
            <dl className="flex flex-col gap-2 text-sm">
              {(['Transport', 'Equipment', 'Manpower'] as const).filter((s) => lines.some((l) => l.service === s)).map((s) => (
                <div key={s} className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-2 text-slate-600 dark:text-slate-300"><ServiceBadge service={s} compact /></dt>
                  <dd className="text-right tabular-nums"><span className="font-semibold">{sar(summary.by[s].price)}</span><span className="block text-[11px] text-slate-500">cost {sar(summary.by[s].cost)}</span></dd>
                </div>
              ))}
              <div className="flex justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-2"><dt className="text-slate-500">Customer price</dt><dd className="font-semibold tabular-nums">{sar(summary.price)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Expected cost</dt><dd className="font-semibold tabular-nums">{sar(summary.cost)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="font-bold">Expected margin</dt><dd><MarginText margin={summary.margin} pct={summary.pct} /></dd></div>
            </dl>
            {summary.creates && <p className="text-xs text-slate-600 dark:text-slate-300">Confirming creates <b>{summary.creates}</b>.</p>}
            <p className="rounded-md bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs text-slate-500">
              Expected only. Once work runs, the order shows real trip prices, extra charges, driver pay, expenses and the hours actually worked.
            </p>
            {problems.length > 0 && (
              <ul className="flex flex-col gap-1 text-xs text-amber-700 dark:text-amber-300" aria-live="polite">
                {problems.slice(0, 5).map((p) => <li key={p}>• {p}</li>)}
                {problems.length > 5 && <li>• and {problems.length - 5} more</li>}
              </ul>
            )}
            <p className="text-xs text-slate-500">Trips with no driver picked are left for dispatch to assign.</p>
          </aside>
        </div>
      </div>
    </DashboardLayout>
  );
}

function ReviewStep({ customerName, requestedBy, division, customerRef, neededBy, notes, lines, routeText, providerName, vehiclePlate, clashes, answersText, onBack }: {
  customerName: string; requestedBy: string; division: string; customerRef: string; neededBy: string; notes: string;
  lines: LineDraft[]; routeText: (l: LineDraft) => string | null; providerName: (id: string) => string | undefined;
  vehiclePlate: (id: string) => string | undefined; clashes: { line_no: number; trip_number: number; message: string }[];
  answersText: (l: LineDraft) => string; onBack: () => void;
}) {
  /** "2 of 3 trips: ZZQA-7064, ZZQA-6984" — names come from the picker, so plates are what we know here. */
  const driversText = (l: LineDraft) => {
    if (l.service !== 'Transport') return '—';
    if (l.fulfilment === 'ThirdParty') return 'Partner';
    const q = n(l.quantity) ?? 0;
    const picks = picksPayload(l.driverMode, l.same, l.each, q) ?? [];
    const picked = picks.filter((x) => x.driver_id).length;
    if (!picked) return 'Dispatch picks later';
    const plates = [...new Set(picks.map((x) => (x.vehicle_id ? vehiclePlate(x.vehicle_id) : null)).filter(Boolean))];
    return `${picked} of ${q} trip${q === 1 ? '' : 's'} picked${plates.length ? ` · ${plates.join(', ')}` : ''}`;
  };
  return (
    <div className="flex flex-col gap-5 min-w-0">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Check before you confirm</h2>
          <Button variant="ghost" size="sm" className="gap-1" onClick={onBack}><ArrowLeft className="h-4 w-4" /> Change</Button>
        </div>
        <dl className="grid grid-cols-2 lg:grid-cols-5 gap-x-6 gap-y-2 text-sm">
          {[['Customer', customerName], ['Requested by', requestedBy], ['Division', division], ['Their reference', customerRef], ['Needed by', neededBy]].map(([k, v]) => (
            <div key={k} className="min-w-0"><dt className="text-[11px] font-semibold text-slate-500">{k}</dt><dd className="font-semibold truncate">{v || '—'}</dd></div>
          ))}
        </dl>
        {notes && <p className="text-sm text-slate-600 dark:text-slate-300">{notes}</p>}
      </section>
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <th className="px-3 py-2.5 font-bold">#</th>
              <th className="px-3 py-2.5 font-bold">Service</th>
              <th className="px-3 py-2.5 font-bold">What</th>
              <th className="px-3 py-2.5 font-bold">Where</th>
              <th className="px-3 py-2.5 font-bold">Starts</th>
              <th className="px-3 py-2.5 font-bold">Supplied by</th>
              <th className="px-3 py-2.5 font-bold">Drivers</th>
              <th className="px-3 py-2.5 font-bold text-right">Price</th>
              <th className="px-3 py-2.5 font-bold text-right">Cost</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const f = lineFigures(l);
              const q = n(l.quantity) ?? 0;
              const what = l.service === 'Transport'
                ? `${q} × ${l.vehicle_type || 'truck'}${l.line_type ? ` · ${l.line_type}` : ''}`
                : `${q} × ${l.resource_type} · ${l.rate_unit === 'Job' ? 'whole job' : `${l.planned_units} ${l.rate_unit === 'Hour' ? 'h' : 'day(s)'}`}`;
              return (
                <tr key={l.key} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="px-3 py-2.5 tabular-nums text-slate-400">{i + 1}</td>
                  <td className="px-3 py-2.5"><ServiceBadge service={l.service} compact /></td>
                  <td className="px-3 py-2.5">{what}{answersText(l) && <span className="block text-xs text-slate-500">{answersText(l)}</span>}</td>
                  <td className="px-3 py-2.5">{routeText(l) ?? '—'}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">{l.date} {l.time}</td>
                  <td className="px-3 py-2.5">{l.fulfilment === 'ThirdParty' ? `Partner${providerName(l.provider_id) ? `: ${providerName(l.provider_id)}` : ''}` : l.service === 'Transport' ? 'Own fleet' : 'Our own'}</td>
                  <td className="px-3 py-2.5">
                    {driversText(l)}
                    {clashes.filter((c) => c.line_no === i + 1).map((c) => (
                      <span key={c.trip_number} className="block text-xs text-rose-600 dark:text-rose-400">Trip {c.trip_number}: {c.message}</span>
                    ))}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{sar(f.price)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{sar(f.cost)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      {clashes.length > 0 && (
        <p className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
          {clashes.length} trip{clashes.length === 1 ? '' : 's'} would double-book a driver or truck. If you confirm anyway, {clashes.length === 1 ? 'it is' : 'they are'} created without the driver and truck, for dispatch to assign. Go back to change the picks.
        </p>
      )}
      <p className="text-xs text-slate-500">Confirming sends the transport trips to dispatch (picked drivers are told at once, as with Create trip) and lists the equipment and crews on the order page, ready to start.</p>
    </div>
  );
}

/** Under an equipment / manpower price: the customer's agreed rate, and whether the line still uses it. */
function AgreedHint({ agreed, price, unit, onUse }: { agreed: AgreedPrice | null; price: number | null; unit: string; onUse: (a: AgreedPrice) => void }) {
  if (!agreed) return null;
  const same = price === agreed.unit_price && unit === agreed.rate_unit;
  const until = agreed.valid_to ? ` · to ${new Date(`${agreed.valid_to}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : '';
  return same
    ? <Chip tone="positive" size="sm" icon={BadgeCheck} className="mt-1.5" title={agreed.notes ?? undefined}>Agreed rate · {agreedRateText(agreed)}{until}</Chip>
    : (
      <Chip tone="warning" size="sm" icon={AlertTriangle} className="mt-1.5" onClick={() => onUse(agreed)} role="button" title="Use the agreed rate">
        Agreed {agreedRateText(agreed)} · use it
      </Chip>
    );
}
