/**
 * Route: /order-new — New job order (module `job-orders`), the phone version of the web's
 * Orders → New order. One customer, then services added as Transport (trips on a quotation's route
 * or between two of the customer's places), Equipment or Manpower (machines / crews by the hour,
 * day or job). Save as a draft, or confirm: the server then creates the trips and work, which are
 * given drivers on the order's page (OrderAssignSheet).
 *
 * Cues instead of words (controls in orderFormUi.tsx, no borders): Customer → Services → Ready strip;
 * every pick / field shows empty, filled (tinted ✓), open (lifted glow ▴) and missing (red !); each
 * service's icon carries a ✓ or ! and folds to one line when another is opened; the footer names
 * what's missing instead of a pop-up.
 *
 * Not here yet (still on the web): catalogue types with their custom fields, picking drivers per
 * trip while creating, multi-stop routes.
 *
 * The + button opens this for orders-first companies (lib/experience.ts).
 */
import React, { useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, KeyboardAvoidingView, Platform, Alert, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, AlertTriangle, ArrowLeft, BadgeCheck, Briefcase, CalendarDays, Check, ChevronDown, ChevronUp, CircleDot, Clock, FileText, Handshake, Layers, ListOrdered, MapPin, Tag as TagIcon, Truck, User, Users, Wrench } from 'lucide-react-native';
import { addDaysToDateStr, agreedRateText, dateInZone, zonedWallTimeToUtcIso, type AgreedPrice } from '@mercon/shared-types';
import { Tag } from '@/ui';
import { Colors, Spacing } from '@mercon/mobile-shared/theme/tokens';
import { CompanyAvatar, PickerSheet, SkeletonRows, fmtDay, fmtSar, tap, type PickerOption } from '../../trips/create/components/ui';
import { WhenSheet, type WhenValue } from '../../trips/create/components/WhenSheet';
import { getQuotationRoute, operatorService } from '../../../lib/operator';
import { ordersApi, type CatalogueService, type CatalogueType, type NewOrderLine, type OrderService } from '../ordersApi';
import { SpecFields, specProblem, specSummary, type SpecValues } from './SpecFields';
import { DriverPickSheet, useFleetLookups, type DriverPickContext } from './DriverPickSheet';
import { BRAND, Choice, CustomerCard, Field, GOOD, Note, Pick, ServiceAdder, ServiceCard, StepStrip, WARN, accentOf, type StepState } from './orderFormUi';

type Fulfil = 'OwnFleet' | 'ThirdParty';
type Unit = 'Hour' | 'Day' | 'Job';

interface LineDraft {
  key: string;
  service: OrderService;
  // Transport
  routeMode: 'quotation' | 'places';
  quotationId: string | null;
  fromId: string | null;
  toId: string | null;
  driverPay: string;
  interval: string;
  // Equipment / manpower
  resource: string;
  rateUnit: Unit;
  units: string;
  site: string;
  // All
  quantity: string;
  start: WhenValue;
  price: string;
  fulfilment: Fulfil;
  providerId: string | null;
  cost: string;
  // Catalogue type (Orders → Service catalogue) and its answers
  typeId: string | null;
  specs: SpecValues;
  // Own-fleet transport: who drives — later (on the order), the same for every trip, or each trip
  driverMode: DriverMode;
  same: TripPick;
  each: TripPick[];
}

type DriverMode = 'later' | 'same' | 'each';
interface TripPick { driver_id: string | null; vehicle_id: string | null }
const NO_PICK: TripPick = { driver_id: null, vehicle_id: null };

/** A catalogue type with the service it belongs to (kind, who may supply it). */
type TypeHit = { type: CatalogueType; service: CatalogueService };

type Picker =
  | { kind: 'customer' }
  | { kind: 'quotation' | 'from' | 'to' | 'provider' | 'resource' | 'type'; key: string };
type When = { kind: 'needed' } | { kind: 'start'; key: string };
/** The field a problem points at, so it is shown as missing. */
type FieldKey = 'quantity' | 'route' | 'resource' | 'units' | 'start' | 'price' | 'provider' | 'spec';

const MAX_TRIPS = 50;
const MAX_HEADCOUNT = 500;
const UNIT_WORD: Record<Unit, string> = { Hour: 'hour', Day: 'day', Job: 'job' };
const COUNT_WORD: Record<OrderService, [string, string]> = { Transport: ['trip', 'trips'], Equipment: ['machine', 'machines'], Manpower: ['worker', 'workers'] };

let seq = 0;
const newLine = (service: OrderService, start: WhenValue): LineDraft => ({
  key: `l${++seq}`, service, routeMode: 'quotation', quotationId: null, fromId: null, toId: null, driverPay: '', interval: '24',
  resource: '', rateUnit: service === 'Manpower' ? 'Day' : 'Hour', units: '', site: '',
  quantity: '1', start, price: '', fulfilment: 'OwnFleet', providerId: null, cost: '', typeId: null, specs: {},
  driverMode: 'later', same: NO_PICK, each: [],
});

const num = (s: string) => { const n = Number(String(s).replace(/,/g, '')); return Number.isFinite(n) ? n : NaN; };
const optNum = (s: string) => (s.trim() === '' ? null : num(s));
const whenText = (w: WhenValue) => (w.date && w.time ? `${fmtDay(w.date)} · ${w.time}` : '');
const plural = (n: number, [one, many]: [string, string]) => `${n} ${n === 1 ? one : many}`;

/** The picks to send, one per trip (null = nobody yet), or null when nobody is picked at all. Own-fleet transport only. */
function picksOf(l: LineDraft): (TripPick | null)[] | null {
  if (l.service !== 'Transport' || l.fulfilment !== 'OwnFleet') return null;
  const q = num(l.quantity);
  if (!Number.isInteger(q) || q < 1 || q > MAX_TRIPS) return null;
  const mode: DriverMode = q === 1 ? 'same' : l.driverMode;
  if (mode === 'later') return null;
  const list = Array.from({ length: q }, (_, i) => (mode === 'same' ? l.same : l.each[i] ?? NO_PICK));
  return list.some((p) => p.driver_id || p.vehicle_id) ? list.map((p) => (p.driver_id || p.vehicle_id ? { ...p } : null)) : null;
}

/** What's missing on a service, in the server's words (createJobOrderBody), and the field it is about. */
function lineProblem(l: LineDraft, hit?: TypeHit): { text: string; field: FieldKey; specKey?: string } | null {
  const q = num(l.quantity);
  if (!Number.isInteger(q) || q < 1) return { text: `How many ${COUNT_WORD[l.service][1]}?`, field: 'quantity' };
  if (l.service !== 'Manpower' && q > MAX_TRIPS) return { text: `At most ${MAX_TRIPS} ${COUNT_WORD[l.service][1]}`, field: 'quantity' };
  if (q > MAX_HEADCOUNT) return { text: `At most ${MAX_HEADCOUNT} workers`, field: 'quantity' };
  if (l.service === 'Transport') {
    if (l.routeMode === 'quotation' && !l.quotationId) return { text: 'Needs a route', field: 'route' };
    if (l.routeMode === 'places' && (!l.fromId || !l.toId)) return { text: l.fromId ? 'Where to?' : 'Where from?', field: 'route' };
  } else {
    if (!l.resource.trim()) return { text: l.service === 'Equipment' ? 'Which equipment?' : 'Which workers?', field: 'resource' };
    if (l.rateUnit !== 'Job' && !(num(l.units) > 0)) return { text: `How many ${l.rateUnit === 'Hour' ? 'hours' : 'days'}?`, field: 'units' };
  }
  const spec = hit ? specProblem(hit.type.fields, l.specs) : null;
  if (spec) return { text: spec.text, field: 'spec', specKey: spec.key };
  if (!l.start.date || !l.start.time) return { text: 'When does it start?', field: 'start' };
  for (const v of [l.price, l.cost, l.driverPay]) if (v.trim() && !(num(v) >= 0)) return { text: 'Check the amounts', field: 'price' };
  if (l.fulfilment === 'ThirdParty' && !l.providerId) return { text: 'Which partner?', field: 'provider' };
  return null;
}

/** Planned price and cost, the server's way (engine.plannedMoney). */
function lineMoney(l: LineDraft): { price: number; cost: number } {
  const q = Math.max(0, num(l.quantity) || 0);
  const price = num(l.price) || 0;
  if (l.service === 'Transport') {
    return { price: price * q, cost: (l.fulfilment === 'OwnFleet' ? num(l.driverPay) || 0 : num(l.cost) || 0) * q };
  }
  const units = (l.rateUnit === 'Job' ? 1 : num(l.units) || 0) * q;
  return { price: price * units, cost: (num(l.cost) || 0) * units };
}

export default function CreateOrderScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  // ?service=Equipment (the Equipment rental pack's +) opens with that service already added.
  const params = useLocalSearchParams<{ customerId?: string; service?: string }>();
  const scrollRef = useRef<ScrollView>(null);

  const tzQ = useQuery({ queryKey: ['settings', 'timezone'], queryFn: () => operatorService.deploymentTimezone(), staleTime: Infinity });
  const tz = tzQ.data ?? 'Asia/Riyadh';
  const [openedAt] = useState(() => Date.now());
  const today = dateInZone(openedAt, tz);
  const tomorrow = addDaysToDateStr(today, 1);

  const [customerId, setCustomerId] = useState<string | null>(params.customerId ?? null);
  const [requestedBy, setRequestedBy] = useState('');
  const [reference, setReference] = useState('');
  const [neededBy, setNeededBy] = useState<WhenValue>({ date: '', time: '' });
  const [notes, setNotes] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [lines, setLines] = useState<LineDraft[]>(() => (
    params.service === 'Transport' || params.service === 'Equipment' || params.service === 'Manpower' ? [newLine(params.service, { date: '', time: '' })] : []
  ));
  const [openKey, setOpenKey] = useState<string | null>(() => lines[0]?.key ?? null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [when, setWhen] = useState<When | null>(null);
  /** The driver / truck sheet: which service, what, and for which trip ('same' = all of them). */
  const [drv, setDrv] = useState<{ key: string; kind: 'driver' | 'truck'; trip: number | 'same' } | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState<'draft' | 'confirm' | null>(null);

  const customersQ = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup(), staleTime: 5 * 60_000 });
  const quotationsQ = useQuery({ queryKey: ['quotations', 'customer', customerId], queryFn: () => operatorService.getQuotationsForCustomer(customerId!), enabled: !!customerId });
  const locationsQ = useQuery({ queryKey: ['locations', 'customer', customerId], queryFn: () => operatorService.locations(customerId!), enabled: !!customerId });
  const needPartners = lines.some((l) => l.fulfilment === 'ThirdParty');
  const providersQ = useQuery({ queryKey: ['third-party', 'providers'], queryFn: () => operatorService.thirdPartyProviders(), enabled: needPartners, staleTime: 5 * 60_000 });
  const suggestQ = useQuery({ queryKey: ['job-orders', 'suggestions', customerId], queryFn: () => ordersApi.suggestions(customerId ?? undefined), staleTime: 5 * 60_000 });

  const customer = customersQ.data?.find((c) => c.id === customerId) ?? null;
  const quotationById = useMemo(() => new Map((quotationsQ.data ?? []).map((q) => [q.id, q])), [quotationsQ.data]);
  const locationById = useMemo(() => new Map((locationsQ.data ?? []).map((l) => [l.id, l])), [locationsQ.data]);
  const providerById = useMemo(() => new Map((providersQ.data ?? []).map((p) => [p.id, p])), [providersQ.data]);
  // With the customer: each type carries their agreed rate in force (equipment / manpower prices).
  const catalogueQ = useQuery({ queryKey: ['job-orders', 'catalogue', customerId], queryFn: () => ordersApi.catalogue(customerId), staleTime: 5 * 60_000 });
  const typeById = useMemo(() => {
    const m = new Map<string, TypeHit>();
    for (const sv of catalogueQ.data ?? []) for (const t of sv.types) m.set(t.id, { type: t, service: sv });
    return m;
  }, [catalogueQ.data]);
  const hasTypes = (kind: OrderService) => (catalogueQ.data ?? []).some((sv) => sv.kind === kind && sv.types.length > 0);

  // Drivers and trucks (names on the form) and the live double-booking check, as on the web.
  const ownTransport = lines.some((l) => l.service === 'Transport' && l.fulfilment === 'OwnFleet');
  const fleet = useFleetLookups(ownTransport);
  const tripStartIso = (l: LineDraft, i: number) => {
    if (!l.start.date || !l.start.time) return null;
    const first = Date.parse(zonedWallTimeToUtcIso(l.start.date, l.start.time, tz));
    return new Date(first + i * Math.max(0, num(l.interval) || 0) * 3_600_000).toISOString();
  };
  const tripTime = (l: LineDraft, i: number) => {
    const iso = tripStartIso(l, i);
    return iso ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) : '';
  };
  const checkLines = useMemo(() => lines.flatMap((l, i) => {
    const picks = picksOf(l);
    if (!picks || !l.start.date || !l.start.time) return [];
    return [{
      line_no: i + 1,
      planned_start: zonedWallTimeToUtcIso(l.start.date, l.start.time, tz),
      interval_hours: num(l.quantity) > 1 ? Math.max(0, Math.round(num(l.interval) || 0)) : 0,
      quantity: num(l.quantity),
      assignments: picks,
    }];
  }), [lines, tz]);
  const clashQ = useQuery({
    queryKey: ['job-orders', 'check-new-order', JSON.stringify(checkLines)],
    queryFn: () => ordersApi.checkAssignments(checkLines),
    enabled: checkLines.length > 0,
    staleTime: 30_000,
  });
  /** Clash messages for a service (index in `lines`), optionally one trip (1-based). */
  const clashesOf = (lineIdx: number, trip?: number) => [...new Set((checkLines.length ? clashQ.data ?? [] : [])
    .filter((c) => c.line_no === lineIdx + 1 && (trip === undefined || c.trip_number === trip))
    .map((c) => c.message))];

  /** The sheet's context: the service's lane and the trip's time rank the drivers. */
  const drvCtx: DriverPickContext | null = (() => {
    if (!drv || !customerId) return null;
    const l = lines.find((x) => x.key === drv.key);
    if (!l) return null;
    const q = l.routeMode === 'quotation' && l.quotationId ? quotationById.get(l.quotationId) : undefined;
    const r = q ? getQuotationRoute(q) : null;
    const from = l.routeMode === 'places' ? l.fromId : q?.originLocationId ?? q?.originLocation?.id ?? null;
    const to = l.routeMode === 'places' ? l.toId : q?.destinationLocationId ?? q?.destinationLocation?.id ?? null;
    const pick = drv.trip === 'same' ? l.same : l.each[drv.trip] ?? NO_PICK;
    return {
      kind: drv.kind,
      title: drv.kind === 'truck' ? 'Truck' : drv.trip === 'same' ? (num(l.quantity) > 1 ? `Driver for all ${num(l.quantity)} trips` : 'Driver') : `Driver for trip ${drv.trip + 1}`,
      customerId,
      originLocationId: from,
      destinationLocationId: to,
      originName: r?.origin ?? (from ? locationById.get(from)?.name : undefined),
      destinationName: r?.dest ?? (to ? locationById.get(to)?.name : undefined),
      vehicleClass: q?.vehicle_class ?? null,
      plannedStart: tripStartIso(l, drv.trip === 'same' ? 0 : drv.trip),
      value: drv.kind === 'driver' ? pick.driver_id : pick.vehicle_id,
    };
  })();
  const applyPick = (pick: { driver_id?: string | null; vehicle_id?: string | null }) => {
    if (!drv) return;
    const l = lineOf(drv.key);
    if (!l) return;
    const cur = drv.trip === 'same' ? l.same : l.each[drv.trip] ?? NO_PICK;
    const next: TripPick = { ...cur };
    if (pick.driver_id !== undefined) next.driver_id = pick.driver_id;
    // A driver brings their usual truck when the trip has none yet; a truck picked by hand stays.
    if (pick.vehicle_id !== undefined && (drv.kind === 'truck' || !cur.vehicle_id)) next.vehicle_id = pick.vehicle_id;
    if (drv.trip === 'same') update(l.key, { same: next });
    else {
      const each = Array.from({ length: Math.max(l.each.length, drv.trip + 1) }, (_, i) => l.each[i] ?? NO_PICK);
      each[drv.trip] = next;
      update(l.key, { each });
    }
    setDrv(null);
  };

  /** Picking a catalogue type fills what it knows (name, unit, prices, who may supply), as on the web; answers start empty. */
  const pickType = (key: string, typeId: string | null) => {
    const l = lineOf(key);
    if (!l) return;
    if (!typeId) { update(key, { typeId: null, specs: {} }); return; }
    const hit = typeById.get(typeId);
    if (!hit) return;
    const { type: t, service: sv } = hit;
    const oldName = l.typeId ? typeById.get(l.typeId)?.type.name : undefined;
    const fulfilment: Fulfil = !sv.own_allowed ? 'ThirdParty' : !sv.partner_allowed ? 'OwnFleet' : l.fulfilment;
    const patch: Partial<LineDraft> = { typeId, specs: {}, fulfilment };
    if (l.service === 'Transport') {
      if (t.unit_price != null && !l.quotationId) patch.price = String(t.unit_price);
      if (t.unit_cost != null && fulfilment === 'ThirdParty') patch.cost = String(t.unit_cost);
    } else {
      if (!l.resource.trim() || l.resource === oldName) patch.resource = t.name;
      if (t.rate_unit && t.rate_unit !== 'Trip') patch.rateUnit = t.rate_unit;
      if (t.planned_units != null) patch.units = String(t.planned_units);
      if (t.unit_price != null) patch.price = String(t.unit_price);
      if (t.unit_cost != null) patch.cost = String(t.unit_cost);
      // The customer's agreed rate wins over the catalogue's default price.
      if (t.agreed) Object.assign(patch, agreedPatch(t.agreed));
    }
    update(key, patch);
  };
  /** What an agreed rate puts on a line. */
  const agreedPatch = (a: AgreedPrice): Partial<LineDraft> => ({ rateUnit: a.rate_unit, price: String(a.unit_price), ...(a.unit_cost != null ? { cost: String(a.unit_cost) } : {}) });
  const agreedOf = (l: LineDraft) => (l.service !== 'Transport' && l.typeId ? typeById.get(l.typeId)?.type.agreed ?? null : null);
  /** Linked to the agreed rate only while the line still has its price and unit. */
  const usesAgreed = (l: LineDraft) => { const a = agreedOf(l); return !!a && optNum(l.price) === a.unit_price && l.rateUnit === a.rate_unit; };
  // A customer picked after the types: the line shows "Agreed … · use it" (below the price) to take it.

  const update = (key: string, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const lineOf = (key: string) => lines.find((l) => l.key === key);

  const addLine = (service: OrderService) => {
    tap();
    // A new service starts when the one before it does; the first one tomorrow (time still to pick).
    const prev = lines[lines.length - 1];
    const line = newLine(service, prev ? prev.start : { date: tomorrow, time: '' });
    setLines((ls) => [...ls, line]);
    setOpenKey(line.key); // the others fold into their summaries
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120);
  };

  const pickCustomer = (id: string) => {
    if (id === customerId) return;
    setCustomerId(id);
    // Quotations and places belong to the customer.
    setLines((ls) => ls.map((l) => ({ ...l, quotationId: null, fromId: null, toId: null })));
  };

  const pickQuotation = (key: string, id: string) => {
    const q = quotationById.get(id);
    const l = lineOf(key);
    if (!q || !l) return;
    update(key, {
      quotationId: id,
      price: l.price.trim() ? l.price : q.rate ? String(q.rate) : '',
      driverPay: l.driverPay.trim() ? l.driverPay : q.driver_payout != null ? String(q.driver_payout) : '',
    });
  };

  const problems = useMemo(() => new Map(lines.map((l) => [l.key, lineProblem(l, l.typeId ? typeById.get(l.typeId) : undefined)])), [lines, typeById]);
  const firstBad = lines.findIndex((l) => problems.get(l.key));
  const formProblem = !customerId ? 'Pick the customer' : !lines.length ? 'Add a service' : firstBad >= 0 ? `${lines[firstBad].service} #${firstBad + 1}: ${problems.get(lines[firstBad].key)!.text.toLowerCase()}` : null;
  const totals = lines.reduce((t, l) => { const m = lineMoney(l); return { price: t.price + m.price, cost: t.cost + m.cost }; }, { price: 0, cost: 0 });
  const margin = totals.price - totals.cost;
  const marginPct = totals.price > 0 ? Math.round((margin / totals.price) * 100) : null;

  const steps: { label: string; state: StepState }[] = [
    { label: 'Customer', state: customerId ? 'done' : 'now' },
    { label: 'Services', state: lines.length && firstBad < 0 ? 'done' : customerId ? 'now' : 'todo' },
    { label: 'Ready', state: !formProblem ? 'done' : 'todo' },
  ];

  /** "2 trips · 1 machine · 6 workers". */
  const contents = (['Transport', 'Equipment', 'Manpower'] as OrderService[])
    .map((sv) => [sv, lines.filter((l) => l.service === sv).reduce((n, l) => n + (num(l.quantity) || 0), 0)] as const)
    .filter(([, n]) => n > 0)
    .map(([sv, n]) => plural(n, COUNT_WORD[sv]))
    .join(' · ');

  const submit = async (confirm: boolean) => {
    setShowErrors(true);
    if (formProblem) {
      // Open and show the service that needs something, instead of a pop-up.
      if (firstBad >= 0) {
        setOpenKey(lines[firstBad].key);
      } else if (!customerId) {
        scrollRef.current?.scrollTo({ y: 0, animated: true });
      }
      return;
    }
    const body = {
      customer_id: customerId!,
      requested_by: requestedBy.trim() || null,
      customer_reference: reference.trim() || null,
      needed_by: neededBy.date && neededBy.time ? zonedWallTimeToUtcIso(neededBy.date, neededBy.time, tz) : null,
      notes: notes.trim() || null,
      confirm,
      lines: lines.map((l): NewOrderLine => {
        const common = {
          service: l.service,
          quantity: num(l.quantity),
          unit_price: optNum(l.price),
          fulfilment: l.fulfilment,
          provider_id: l.fulfilment === 'ThirdParty' ? l.providerId : null,
          unit_cost: l.fulfilment === 'ThirdParty' || l.service !== 'Transport' ? optNum(l.cost) : null,
          planned_start: zonedWallTimeToUtcIso(l.start.date, l.start.time, tz),
          service_type_id: l.typeId,
          spec_values: l.typeId ? l.specs : null,
          service_rate_id: usesAgreed(l) ? agreedOf(l)!.id : null,
        };
        if (l.service === 'Transport') {
          return {
            ...common,
            quotation_id: l.routeMode === 'quotation' ? l.quotationId : null,
            origin_location_id: l.routeMode === 'places' ? l.fromId : null,
            destination_location_id: l.routeMode === 'places' ? l.toId : null,
            driver_payout: l.fulfilment === 'OwnFleet' ? optNum(l.driverPay) : null,
            interval_hours: num(l.quantity) > 1 ? Math.max(0, Math.round(num(l.interval) || 0)) : 0,
            assignments: picksOf(l),
          };
        }
        return {
          ...common,
          resource_type: l.resource.trim(),
          rate_unit: l.rateUnit,
          planned_units: l.rateUnit === 'Job' ? null : num(l.units),
          site_name: l.site.trim() || null,
        };
      }),
    };
    setSaving(confirm ? 'confirm' : 'draft');
    try {
      const r = await ordersApi.create(body);
      qc.invalidateQueries({ queryKey: ['job-orders'] });
      router.replace({ pathname: '/order-details', params: { id: r.order.ref_id } } as any);
      if (confirm && r.failed.length) {
        Alert.alert(
          `${r.order.ref_id} confirmed — ${r.failed.length} not created`,
          r.failed.slice(0, 5).map((f) => `Service ${f.line_no}, trip ${f.trip_number}: ${f.message}`).join('\n') + '\n\nCreate them from the order’s page (“Create the missing”).',
        );
      }
    } catch (e: any) {
      Alert.alert('Couldn’t save the order', e?.message ?? 'Try again.');
    } finally {
      setSaving(null);
    }
  };

  // ── Picker sheet options ──
  const pickerProps = (): { title: string; options: PickerOption[]; value?: string | null; onSelect: (v: string) => void; onCreate?: (t: string) => void; emptyText?: string } | null => {
    if (!picker) return null;
    if (picker.kind === 'customer') {
      return {
        title: 'Customer', value: customerId, onSelect: pickCustomer,
        options: (customersQ.data ?? []).map((c) => ({ value: c.id, label: c.name, leading: <CompanyAvatar name={c.name} url={c.logo_url} /> })),
      };
    }
    const l = lineOf(picker.key);
    if (!l) return null;
    if (picker.kind === 'quotation') {
      return {
        title: 'Quotation', value: l.quotationId, onSelect: (v) => pickQuotation(l.key, v),
        emptyText: quotationsQ.isLoading ? 'Loading…' : 'This customer has no active quotations — choose places instead',
        options: (quotationsQ.data ?? []).map((q) => {
          const r = getQuotationRoute(q);
          return { value: q.id, label: q.name, sub: [r.origin, r.dest].filter(Boolean).join(' → ') || undefined, badge: q.rate ? { label: `SAR ${fmtSar(q.rate)}` } : undefined };
        }),
      };
    }
    if (picker.kind === 'from' || picker.kind === 'to') {
      return {
        title: picker.kind === 'from' ? 'From' : 'To', value: picker.kind === 'from' ? l.fromId : l.toId,
        onSelect: (v) => update(l.key, picker.kind === 'from' ? { fromId: v } : { toId: v }),
        emptyText: locationsQ.isLoading ? 'Loading…' : 'No places saved for this customer yet (add them on the customer’s page)',
        options: (locationsQ.data ?? []).map((p) => ({ value: p.id, label: p.name, sub: p.city || p.address || undefined })),
      };
    }
    if (picker.kind === 'type') {
      return {
        title: `${l.service} type`, value: l.typeId ?? '__none', onSelect: (v) => pickType(l.key, v === '__none' ? null : v),
        options: [
          { value: '__none', label: 'No type', sub: 'Describe it yourself' },
          ...(catalogueQ.data ?? []).filter((sv) => sv.kind === l.service).flatMap((sv) => sv.types.map((t) => ({
            value: t.id, label: t.name, group: sv.name,
            sub: [t.fields.length ? `${t.fields.length} question${t.fields.length === 1 ? '' : 's'}` : '', t.unit_price != null ? `SAR ${fmtSar(t.unit_price)}` : ''].filter(Boolean).join(' · ') || undefined,
          }))),
        ],
      };
    }
    if (picker.kind === 'provider') {
      return {
        title: 'Partner', value: l.providerId, onSelect: (v) => update(l.key, { providerId: v }),
        emptyText: providersQ.isLoading ? 'Loading…' : 'No partners yet (3rd party fleet)',
        options: (providersQ.data ?? []).map((p) => ({ value: p.id, label: p.name, sub: p.contact_person || undefined })),
      };
    }
    const known = (l.service === 'Equipment' ? suggestQ.data?.equipment : suggestQ.data?.manpower) ?? [];
    return {
      title: l.service === 'Equipment' ? 'Which equipment' : 'Which workers', value: l.resource,
      onSelect: (v) => update(l.key, { resource: v }), onCreate: (t) => update(l.key, { resource: t.trim() }),
      emptyText: 'Type what it is, then “Use”',
      options: known.map((k) => ({ value: k, label: k, group: 'Used before' })),
    };
  };
  const pp = pickerProps();

  const whenValue: WhenValue = when?.kind === 'needed'
    ? { date: neededBy.date || tomorrow, time: neededBy.time }
    : when ? (() => { const st = lineOf(when.key)?.start; return { date: st?.date || tomorrow, time: st?.time ?? '' }; })() : { date: tomorrow, time: '' };

  const detailsSummary = [requestedBy && `Requested by ${requestedBy}`, reference && reference, neededBy.date && neededBy.time && `needed by ${fmtDay(neededBy.date)}`, notes && 'notes']
    .filter(Boolean).join(' · ');

  /** Is a start in the past (company time)? */
  const isPast = (w: WhenValue) => !!(w.date && w.time) && Date.parse(zonedWallTimeToUtcIso(w.date, w.time, tz)) < openedAt;

  const pickOpen = (kind: Picker['kind'], key?: string) => !!picker && picker.kind === kind && (kind === 'customer' || (picker as any).key === key);
  const whenOpen = (key?: string) => !!when && (key ? when.kind === 'start' && when.key === key : when.kind === 'needed');

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <View style={s.headRow}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={({ pressed }) => [s.back, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel="Back">
            <ArrowLeft size={20} color={Colors.charcoal} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>New job order</Text>
            {contents ? <Text style={s.sub} numberOfLines={1}>{contents}</Text> : null}
          </View>
        </View>
        <StepStrip steps={steps} />
      </View>

      {customersQ.isLoading ? (
        <View style={[s.body, s.scroll]}><SkeletonRows rows={3} height={96} /></View>
      ) : (
        <KeyboardAvoidingView style={s.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView ref={scrollRef} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
            {customersQ.isError ? <Note tone="bad" text="Couldn’t load customers" /> : null}

            <CustomerCard name={customer?.name} logo={customer?.logo_url} open={pickOpen('customer')} error={showErrors && !customerId} onPress={() => setPicker({ kind: 'customer' })} />

            {/* Order details — folded; shows what's filled */}
            <View style={s.details}>
              <Pressable onPress={() => { tap(); setDetailsOpen((o) => !o); }} accessibilityRole="button" accessibilityState={{ expanded: detailsOpen }} accessibilityLabel="Order details"
                style={({ pressed }) => [s.detailsHead, detailsOpen && { backgroundColor: Colors.gray50 }, pressed && { opacity: 0.8 }]}>
                <View style={[s.detailsIcon, detailsSummary ? { backgroundColor: BRAND.bg } : null]}>
                  <FileText size={16} color={detailsSummary ? BRAND.fg : Colors.gray500} />
                </View>
                <Text style={s.detailsTitle} numberOfLines={1}>{detailsSummary || 'Details'}</Text>
                {detailsOpen ? <ChevronUp size={18} color={Colors.gray500} /> : <ChevronDown size={18} color={Colors.gray400} />}
              </Pressable>
              {detailsOpen ? (
                <View style={s.detailsBody}>
                  <Field caption="Requested by" value={requestedBy} onChangeText={setRequestedBy} placeholder="Name" />
                  {!requestedBy && suggestQ.data?.requested_by.length ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.quick}>
                      {suggestQ.data.requested_by.slice(0, 8).map((n) => (
                        <Pressable key={n} style={({ pressed }) => [s.quickChip, pressed && { backgroundColor: BRAND.bg }]} onPress={() => { tap(); setRequestedBy(n); }}>
                          <Text style={s.quickText}>{n}</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  ) : null}
                  <View style={s.row}>
                    <Field style={s.half} caption="Their ref" value={reference} onChangeText={setReference} placeholder="PO" />
                    <Pick style={s.half} icon={CalendarDays} caption="Needed by" value={whenText(neededBy)} placeholder="Any time" open={whenOpen()} onPress={() => setWhen({ kind: 'needed' })} />
                  </View>
                  <Field caption="Notes" value={notes} onChangeText={setNotes} placeholder="—" />
                </View>
              ) : null}
            </View>

            <View style={s.sectionHead}>
              <Text style={s.sectionTitle}>Services</Text>
              {lines.length ? <View style={s.count}><Text style={s.countText}>{lines.length}</Text></View> : null}
            </View>

            {!lines.length ? <ServiceAdder error={showErrors} onAdd={addLine} /> : null}

            {lines.map((l, i) => {
              const A = accentOf(l.service);
              const pr = problems.get(l.key) ?? null;
              const bad = (f: FieldKey) => showErrors && pr?.field === f;
              const q = l.quotationId ? quotationById.get(l.quotationId) : undefined;
              const route = q ? getQuotationRoute(q) : null;
              const routeText = l.service === 'Transport'
                ? (l.routeMode === 'quotation' ? (q ? `${route?.origin || q.name}${route?.dest ? ` → ${route.dest}` : ''}` : '') : [l.fromId && locationById.get(l.fromId)?.name, l.toId && locationById.get(l.toId)?.name].filter(Boolean).join(' → '))
                : '';
              const per = l.service === 'Transport' ? 'trip' : UNIT_WORD[l.rateUnit];
              const m = lineMoney(l);
              const qty = num(l.quantity) || 0;
              const what = l.service === 'Transport'
                ? `${plural(qty, COUNT_WORD.Transport)}${routeText ? ` · ${routeText}` : ''}`
                : `${qty} × ${l.resource || l.service}${l.rateUnit === 'Job' ? ' · job' : l.units ? ` · ${l.units} ${l.rateUnit === 'Hour' ? 'h' : 'd'}` : ''}`;
              const hit = l.typeId ? typeById.get(l.typeId) : undefined;
              const answers = hit ? specSummary(hit.type.fields, l.specs) : '';
              const picked = picksOf(l);
              const pickedNames = [...new Set((picked ?? []).map((p) => fleet.driverName(p?.driver_id)).filter(Boolean))];
              const who = l.fulfilment === 'ThirdParty' ? (l.providerId ? providerById.get(l.providerId)?.name ?? 'Partner' : 'Partner')
                : pickedNames.length ? pickedNames.slice(0, 2).join(', ') + (pickedNames.length > 2 ? ` +${pickedNames.length - 2}` : '')
                : l.service === 'Manpower' ? 'Our crew' : 'Our fleet';
              return (
                <ServiceCard key={l.key} service={l.service} index={i + 1} problem={pr?.text ?? null} open={openKey === l.key}
                  money={m.price > 0 ? `SAR ${fmtSar(m.price)}` : null}
                  summary={[`${hit && l.service === 'Transport' ? `${hit.type.name} · ` : ''}${what}`, [answers, whenText(l.start), who].filter(Boolean).join(' · ')]}
                  onToggle={() => setOpenKey((k) => (k === l.key ? null : l.key))}
                  onRemove={() => { tap(); setLines((ls) => ls.filter((x) => x.key !== l.key)); setOpenKey(null); }}>

                  {/* Catalogue type first: it fills the rest and brings its own questions. */}
                  {hasTypes(l.service) ? (
                    <Pick accent={A} icon={Layers} caption="Type" open={pickOpen('type', l.key)}
                      value={hit?.type.name ?? null} placeholder="From the catalogue" onPress={() => setPicker({ kind: 'type', key: l.key })} />
                  ) : null}
                  {hit && hit.type.fields.length ? (
                    <SpecFields fields={hit.type.fields} values={l.specs} accent={A}
                      missing={new Set(showErrors && pr?.field === 'spec' && pr.specKey ? [pr.specKey] : [])}
                      onChange={(k, v) => update(l.key, { specs: { ...l.specs, [k]: v } })} />
                  ) : null}

                  {l.service === 'Transport' ? (
                    <>
                      <Choice accent={A} value={l.routeMode} onChange={(v) => update(l.key, { routeMode: v })}
                        options={[{ value: 'quotation', label: 'Quotation', icon: TagIcon }, { value: 'places', label: 'Places', icon: MapPin }]} />
                      {l.routeMode === 'quotation' ? (
                        <Pick accent={A} icon={TagIcon} caption="Quotation" error={bad('route')} open={pickOpen('quotation', l.key)}
                          value={q ? `${route?.origin ? `${route.origin} → ${route.dest}` : q.name}` : null} placeholder="Pick a quotation"
                          onPress={() => setPicker(customerId ? { kind: 'quotation', key: l.key } : { kind: 'customer' })} />
                      ) : (
                        <View style={s.row}>
                          <Pick style={s.half} accent={A} icon={CircleDot} caption="From" error={bad('route') && !l.fromId} open={pickOpen('from', l.key)}
                            value={l.fromId ? locationById.get(l.fromId)?.name : null} placeholder="Pick"
                            onPress={() => setPicker(customerId ? { kind: 'from', key: l.key } : { kind: 'customer' })} />
                          <Pick style={s.half} accent={A} icon={MapPin} caption="To" error={bad('route') && !l.toId} open={pickOpen('to', l.key)}
                            value={l.toId ? locationById.get(l.toId)?.name : null} placeholder="Pick"
                            onPress={() => setPicker(customerId ? { kind: 'to', key: l.key } : { kind: 'customer' })} />
                        </View>
                      )}
                    </>
                  ) : (
                    <>
                      <Pick accent={A} icon={l.service === 'Equipment' ? Wrench : Users} caption={l.service === 'Equipment' ? 'Equipment' : 'Workers'} error={bad('resource')} open={pickOpen('resource', l.key)}
                        value={l.resource || null} placeholder={l.service === 'Equipment' ? 'Crane, forklift…' : 'Labourers, riggers…'}
                        onPress={() => setPicker({ kind: 'resource', key: l.key })} />
                      <Choice accent={A} value={l.rateUnit} onChange={(v) => update(l.key, { rateUnit: v })}
                        options={[{ value: 'Hour', label: 'Hour', icon: Clock }, { value: 'Day', label: 'Day', icon: CalendarDays }, { value: 'Job', label: 'Job', icon: Briefcase }]} />
                    </>
                  )}

                  <View style={s.row}>
                    <Field style={s.half} accent={A} caption={l.service === 'Transport' ? 'Trips' : l.service === 'Equipment' ? 'Machines' : 'Workers'} error={bad('quantity')}
                      value={l.quantity} onChangeText={(v) => update(l.key, { quantity: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" />
                    {l.service === 'Transport'
                      ? (qty > 1
                        ? <Field style={s.half} accent={A} caption="Every (hours)" value={l.interval} onChangeText={(v) => update(l.key, { interval: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" />
                        : <View style={s.half} />)
                      : (l.rateUnit !== 'Job'
                        ? <Field style={s.half} accent={A} caption={l.rateUnit === 'Hour' ? 'Hours each' : 'Days each'} error={bad('units')} value={l.units} onChangeText={(v) => update(l.key, { units: v.replace(/[^0-9.]/g, '') })} keyboardType="decimal-pad" />
                        : <View style={s.half} />)}
                  </View>

                  <Pick accent={A} icon={CalendarDays} caption={l.service === 'Transport' ? 'Pickup' : 'Starts'} error={bad('start')} open={whenOpen(l.key)}
                    value={whenText(l.start)} placeholder="Pick day and time" onPress={() => setWhen({ kind: 'start', key: l.key })} />
                  {isPast(l.start) ? <Note text="In the past" /> : null}
                  {l.service !== 'Transport' ? <Field accent={A} caption="Site" value={l.site} onChangeText={(v) => update(l.key, { site: v })} placeholder="—" /> : null}

                  <Choice accent={A} value={l.fulfilment} onChange={(v) => update(l.key, { fulfilment: v })}
                    options={[
                      { value: 'OwnFleet', label: l.service === 'Manpower' ? 'Our crew' : 'Our fleet', icon: l.service === 'Manpower' ? Users : Truck, disabled: hit ? !hit.service.own_allowed : false },
                      { value: 'ThirdParty', label: 'Partner', icon: Handshake, disabled: hit ? !hit.service.partner_allowed : false },
                    ]} />
                  {l.fulfilment === 'ThirdParty' ? (
                    <Pick accent={A} icon={Handshake} caption="Partner" error={bad('provider')} open={pickOpen('provider', l.key)}
                      value={l.providerId ? providerById.get(l.providerId)?.name : null} placeholder="Pick a partner" onPress={() => setPicker({ kind: 'provider', key: l.key })} />
                  ) : null}

                  {/* Who drives: own-fleet transport. A clash (busy, on leave, twice in this order) is an amber note, not a block. */}
                  {l.service === 'Transport' && l.fulfilment === 'OwnFleet' ? (
                    <>
                      {qty > 1 ? (
                        <Choice accent={A} value={l.driverMode} onChange={(v) => update(l.key, { driverMode: v })}
                          options={[{ value: 'later', label: 'Later', icon: Clock }, { value: 'same', label: 'Same driver', icon: User }, { value: 'each', label: 'Each trip', icon: ListOrdered }]} />
                      ) : null}
                      {qty <= 1 || l.driverMode === 'same' ? (
                        <View style={s.row}>
                          <Pick style={s.half} accent={A} icon={User} caption="Driver" open={drv?.key === l.key && drv.kind === 'driver' && drv.trip === 'same'}
                            value={fleet.driverName(l.same.driver_id)} placeholder="Later" onPress={() => setDrv({ key: l.key, kind: 'driver', trip: 'same' })} />
                          <Pick style={s.half} accent={A} icon={Truck} caption="Truck" open={drv?.key === l.key && drv.kind === 'truck' && drv.trip === 'same'}
                            value={fleet.plate(l.same.vehicle_id)} placeholder="Later" onPress={() => setDrv({ key: l.key, kind: 'truck', trip: 'same' })} />
                        </View>
                      ) : null}
                      {qty > 1 && l.driverMode === 'each' ? Array.from({ length: Math.min(qty, MAX_TRIPS) }, (_, t) => {
                        const p = l.each[t] ?? NO_PICK;
                        const label = [fleet.driverName(p.driver_id), fleet.plate(p.vehicle_id)].filter(Boolean).join(' · ');
                        const clash = clashesOf(i, t + 1);
                        return (
                          <View key={t} style={{ gap: 4 }}>
                            <Pick accent={A} icon={User} caption={`Trip ${t + 1}${tripTime(l, t) ? ` · ${tripTime(l, t)}` : ''}`} open={drv?.key === l.key && drv.trip === t}
                              value={label || null} placeholder="Later" onPress={() => setDrv({ key: l.key, kind: 'driver', trip: t })} />
                            {clash.map((c) => <Note key={c} text={c} />)}
                          </View>
                        );
                      }) : null}
                      {qty <= 1 || l.driverMode === 'same' ? clashesOf(i).slice(0, 3).map((c) => <Note key={c} text={c} />) : null}
                    </>
                  ) : null}

                  <View style={s.row}>
                    <Field style={s.half} accent={A} caption={`Price / ${per}`} prefix="SAR" error={bad('price')} value={l.price} onChangeText={(v) => update(l.key, { price: v })} keyboardType="decimal-pad" />
                    {l.service === 'Transport' && l.fulfilment === 'OwnFleet'
                      ? <Field style={s.half} accent={A} caption="Driver pay / trip" prefix="SAR" value={l.driverPay} onChangeText={(v) => update(l.key, { driverPay: v })} keyboardType="decimal-pad" />
                      : <Field style={s.half} accent={A} caption={`Cost / ${per}`} prefix="SAR" value={l.cost} onChangeText={(v) => update(l.key, { cost: v })} keyboardType="decimal-pad" />}
                  </View>
                  {agreedOf(l) ? (usesAgreed(l)
                    ? <View style={{ alignSelf: 'flex-start' }}><Tag tone="green" icon={BadgeCheck} text={`Agreed rate · ${agreedRateText(agreedOf(l)!)}`} /></View>
                    : (
                      <Pressable onPress={() => { tap(); update(l.key, agreedPatch(agreedOf(l)!)); }} style={{ alignSelf: 'flex-start' }} accessibilityRole="button" accessibilityLabel="Use the agreed rate">
                        <Tag tone="amber" icon={AlertTriangle} text={`Agreed ${agreedRateText(agreedOf(l)!)} · use it`} />
                      </Pressable>
                    )) : null}

                  {m.price > 0 || m.cost > 0 ? (
                    <View style={[s.lineMoney, { backgroundColor: A.bg }]}>
                      {([['Total', m.price, A.fg], ['Cost', m.cost, Colors.gray600], ['Margin', m.price - m.cost, m.price - m.cost < 0 ? Colors.danger : GOOD.fg]] as const).map(([label, v, color]) => (
                        <View key={label} style={s.lineCell}>
                          <Text style={s.lineLabel}>{label}</Text>
                          <Text style={[s.lineValue, { color }]} numberOfLines={1}>{fmtSar(v)}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </ServiceCard>
              );
            })}

            {lines.length ? <ServiceAdder compact onAdd={addLine} /> : null}
          </ScrollView>

          <View style={s.bar}>
            <View style={s.moneyRow}>
              <Money label="Value" value={totals.price > 0 ? `SAR ${fmtSar(totals.price)}` : '—'} />
              <Money label="Cost" value={totals.cost > 0 ? `SAR ${fmtSar(totals.cost)}` : '—'} />
              <View style={[s.pill, { backgroundColor: marginPct === null ? Colors.gray100 : margin < 0 ? '#FCEBEB' : GOOD.bg }]}>
                <Text style={[s.pillText, { color: marginPct === null ? Colors.gray500 : margin < 0 ? '#A32D2D' : GOOD.fg }]}>{marginPct === null ? '—' : `${marginPct}%`}</Text>
              </View>
            </View>
            {formProblem ? (
              <View style={s.hint}>
                <AlertCircle size={13} color={WARN.fg} />
                <Text style={s.hintText} numberOfLines={1}>{formProblem}</Text>
              </View>
            ) : null}
            <View style={s.buttons}>
              <Pressable style={({ pressed }) => [s.draft, pressed && { opacity: 0.7 }]} onPress={() => submit(false)} disabled={!!saving} accessibilityRole="button">
                {saving === 'draft' ? <ActivityIndicator color={Colors.charcoal} /> : <Text style={s.draftText}>Save draft</Text>}
              </Pressable>
              <Pressable style={({ pressed }) => [s.confirm, formProblem ? s.confirmWaiting : null, pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]} onPress={() => submit(true)} disabled={!!saving}
                accessibilityRole="button" accessibilityHint={formProblem ?? undefined}>
                {saving === 'confirm' ? <ActivityIndicator color={Colors.white} /> : (
                  <>
                    {!formProblem ? <Check size={18} color={Colors.white} strokeWidth={3} /> : null}
                    <Text style={s.confirmText}>Confirm order</Text>
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      )}

      {pp ? (
        <PickerSheet visible title={pp.title} options={pp.options} value={pp.value} emptyText={pp.emptyText}
          onCreate={pp.onCreate} createLabel="Use"
          onSelect={(v) => { pp.onSelect(v); setPicker(null); }} onClose={() => setPicker(null)} />
      ) : null}
      <DriverPickSheet ctx={drvCtx} onPick={applyPick} onClose={() => setDrv(null)} />
      <WhenSheet
        visible={!!when}
        title={when?.kind === 'needed' ? 'Needed by' : 'Starts'}
        mode="datetime"
        value={whenValue}
        today={today}
        tz={tz}
        onDone={(v) => {
          const w = when;
          setWhen(null);
          if (!w || !v.date || !v.time) return;
          if (w.kind === 'needed') setNeededBy(v);
          else update(w.key, { start: { date: v.date, time: v.time } });
        }}
        onClose={() => setWhen(null)}
      />
    </SafeAreaView>
  );
}

function Money({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexShrink: 1 }}>
      <Text style={s.moneyLabel}>{label}</Text>
      <Text style={s.moneyValue} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.white },
  header: { backgroundColor: Colors.white, paddingHorizontal: Spacing.base, paddingTop: Spacing.sm, paddingBottom: 12 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  back: { width: 36, height: 36, borderRadius: 12, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 19, fontWeight: '800', color: Colors.charcoal },
  sub: { fontSize: 12.5, fontWeight: '600', color: Colors.gray500, marginTop: 1 },
  body: { flex: 1, backgroundColor: Colors.coolGray },
  scroll: { padding: Spacing.md, paddingBottom: Spacing['2xl'], gap: 12 },
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1, minWidth: 0 },

  details: { backgroundColor: Colors.white, borderRadius: 18, overflow: 'hidden' },
  detailsHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  detailsIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: Colors.gray100, alignItems: 'center', justifyContent: 'center' },
  detailsTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: Colors.charcoal },
  detailsBody: { paddingHorizontal: 14, paddingBottom: 14, paddingTop: 4, gap: 8 },
  quick: { gap: 6 },
  quickChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: Colors.gray100 },
  quickText: { fontSize: 12.5, fontWeight: '700', color: Colors.charcoal },

  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, paddingHorizontal: 4 },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: Colors.gray500, letterSpacing: 0.8, textTransform: 'uppercase' },
  count: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: Colors.charcoal, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  countText: { fontSize: 12, fontWeight: '800', color: Colors.white },

  lineMoney: { flexDirection: 'row', gap: 8, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, marginTop: 2 },
  lineCell: { flex: 1, minWidth: 0 },
  lineLabel: { fontSize: 11, fontWeight: '700', color: Colors.gray500 },
  lineValue: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: 1 },

  bar: {
    backgroundColor: Colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: Spacing.base, paddingTop: 14, paddingBottom: 10,
    shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 14, shadowOffset: { width: 0, height: -3 }, elevation: 8,
  },
  moneyRow: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  moneyLabel: { fontSize: 11, fontWeight: '700', color: Colors.gray500 },
  moneyValue: { fontSize: 16, fontWeight: '800', color: Colors.charcoal, marginTop: 1, fontVariant: ['tabular-nums'] },
  pill: { marginLeft: 'auto', minWidth: 54, alignItems: 'center', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
  pillText: { fontSize: 14, fontWeight: '800' },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  hintText: { fontSize: 12.5, fontWeight: '700', color: WARN.fg, flexShrink: 1 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 10 },
  draft: { flex: 1, borderRadius: 14, height: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gray100 },
  draftText: { color: Colors.charcoal, fontSize: 15.5, fontWeight: '800' },
  confirm: { flex: 1.5, flexDirection: 'row', gap: 8, borderRadius: 14, height: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary },
  confirmWaiting: { opacity: 0.5 },
  confirmText: { color: Colors.white, fontSize: 15.5, fontWeight: '800' },
});
