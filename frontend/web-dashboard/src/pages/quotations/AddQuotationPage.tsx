import { DatePicker } from '@/components/ui/date-picker';
import { formatQuotationRef, lineMoney, pricingChecks, routeChecks, TRIP_FREQUENCY_PRESETS, type PricingCheck, type RouteBuilderStop } from '@mercon/shared-types';
import { resolveTaxonomyOption } from '@/utils/taxonomyRegistry';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Building2,
  Calculator,
  MapPin,
  Plus,
  Trash2,
  Copy,
  Calendar,
  Banknote,
  Loader2,
  Sparkles,
  AlertCircle,
  Hash,
  CheckCircle2,
  Layers,
  X,
  FileCheck2,
  TrendingUp,
  Receipt,
  Printer,
  Coins,
  Clock,
  Truck,
  ChevronDown
} from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import RouteBuilder, { reverseOf, type RouteRow } from '@/components/quotations/RouteBuilder';
import { CustomerSelectionCard } from '@/components/quotations/CustomerSelectionCard';
import { QuotationPrintModal } from '@/components/quotations/QuotationPrintModal';
import { QuotationReviewDialog } from '@/components/quotations/QuotationReviewDialog';
import { TaxonomySelect } from '@/components/common/TaxonomySelect';
import { PriceClashDialog, type PriceClash } from '@/components/quotations/PriceClashDialog';
import { findSameRates, rateOf } from '@/components/quotations/priceTable';
import { quotationService, surchargeRuleService, CreateQuotationPayload, type Quotation } from '@/services/quotationService';
import { customerService } from '@/services/customerService';
import { locationService } from '@/services/locationService';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { RouteTTBoxes, saveTypedTT, useSavedTT, type TTPlaces } from '@/components/transit/RouteTTBoxes';
import { parseTT } from '@/components/transit/transitUi';
import { cn } from '@/lib/utils';
import { appCurrency, cur } from '@/lib/currency';

export interface QuotationLineItem {
  id: string;
  originLocationId: string;
  destinationLocationId: string;
  originName?: string;
  destinationName?: string;
  vehicleClass: string;
  lineType: string;
  pricingBasis: 'PER_TRIP' | 'PER_MONTH' | 'NULL';
  rate: string;
  driverPayout: string;
  currency: string;
  sourceVehicleLabel: string;
  viaStops: Array<{ id: string; locationId: string; locationName?: string; kind?: 'Pickup' | 'Dropoff' }>;
  /** Round trips: the return leg stop by stop. null/absent: the way out backwards (far end → start). */
  returnStops?: RouteRow[] | null;
  /** Monthly lines: trucks on the contract (blank = 1). */
  trucks?: string;
  /** Monthly lines: trips one truck does a month (blank = 30). */
  tripsPerTruck?: string;
  /**
   * More vehicle classes on the same route (owner, 16 Dec: "under route 1 itself … a 10 TON and a
   * 40 FEET quotation … only the vehicle class changing"). Everything else — origin, destination,
   * stops, line type — is the route's. Each one is saved as its own quotation, like a route line.
   */
  extraClasses?: ClassRate[];
  /** Transit time typed for the route, one for every truck size; undefined = left as it is saved. */
  tt?: string;
  backTt?: string;
}

/** One more vehicle class on a route: its own class, rate and driver payout. */
export interface ClassRate {
  id: string;
  vehicleClass: string;
  rate: string;
  driverPayout: string;
  pricingBasis: QuotationLineItem['pricingBasis'];
}

/** Every quotation the form will save: each route, then each extra vehicle class on it as a copy of the route. */
export function expandLines(lines: QuotationLineItem[]): QuotationLineItem[] {
  return lines.flatMap((line) => [
    { ...line, extraClasses: [] },
    ...(line.extraClasses ?? []).map((c) => ({
      ...line,
      id: c.id,
      vehicleClass: c.vehicleClass,
      rate: c.rate,
      driverPayout: c.driverPayout,
      pricingBasis: c.pricingBasis,
      sourceVehicleLabel: '',
      extraClasses: [],
    })),
  ]);
}

export interface QuotationSurchargeRule {
  id: string;
  name: string;
  amount: string;
  unit: string;
}

const COMMON_SURCHARGE_PRESETS = [
  { name: 'Within City Same Day Delivery', amount: '75', unit: 'Per Delivery', label: `+ Same Day (75 ${cur()})` },
  { name: 'Labor Charges', amount: '125', unit: 'Per Person', label: `+ Labor (125 ${cur()})` },
  { name: 'Jack Trolley', amount: '100', unit: 'Per Trip', label: `+ Jack Trolley (100 ${cur()})` },
  { name: 'Waiting Hour Charge', amount: '50', unit: 'Per Hour', label: `+ Waiting Hour (50 ${cur()})` },
];

const VEHICLE_CLASSES = ['3-4 TON', '5 TON', '10 TON', '20 TON', '40 FEET'];

const createEmptyLine = (overrides?: Partial<QuotationLineItem>): QuotationLineItem => ({
  id: `line-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
  originLocationId: '',
  destinationLocationId: '',
  vehicleClass: '10 TON',
  lineType: 'SINGLE_TRIP',
  pricingBasis: 'PER_TRIP',
  rate: '',
  driverPayout: '',
  currency: appCurrency(),
  sourceVehicleLabel: '',
  viaStops: [],
  ...overrides,
});

/** The going leg as one ordered list: start, the stops between, the end. */
function goingRows(line: QuotationLineItem): RouteRow[] {
  return [
    { id: 'going-start', locationId: line.originLocationId, locationName: line.originName, kind: 'Pickup' },
    ...line.viaStops,
    { id: 'going-end', locationId: line.destinationLocationId, locationName: line.destinationName, kind: 'Dropoff' },
  ];
}

/** Back from the ordered list into the line's start, stops between and end. */
function fromGoingRows(rows: RouteRow[]): Pick<QuotationLineItem, 'originLocationId' | 'originName' | 'destinationLocationId' | 'destinationName' | 'viaStops'> {
  const first = rows[0];
  const last = rows[rows.length - 1];
  return {
    originLocationId: first?.locationId ?? '',
    originName: first?.locationName,
    destinationLocationId: last?.locationId ?? '',
    destinationName: last?.locationName,
    viaStops: rows.slice(1, -1).map((r) => ({ id: r.id.startsWith('going-') ? `via-${Math.random().toString(36).slice(2, 8)}` : r.id, locationId: r.locationId, locationName: r.locationName, kind: r.kind ?? 'Dropoff' })),
  };
}

const isRoundTrip = (line: QuotationLineItem) => line.lineType === 'ROUND_TRIP';

/** The saved place names a line's TT is kept under. */
export function linePlaces(line: QuotationLineItem, names: Map<string, string>): TTPlaces {
  const name = (r?: { locationId: string; locationName?: string }) => (r ? names.get(r.locationId) || r.locationName : undefined);
  const going = goingRows(line);
  const back = isRoundTrip(line) ? line.returnStops ?? reverseOf(going) : null;
  return {
    from: name(going[0]), to: name(going[going.length - 1]),
    back: back && back.length > 1 ? { from: name(back[0]), to: name(back[back.length - 1]) } : null,
  };
}

/** The line's stops as the shared checks read them. */
function builderStops(line: QuotationLineItem): RouteBuilderStop[] {
  const toStop = (r: RouteRow, i: number, n: number, leg: 0 | 1): RouteBuilderStop => ({
    locationId: r.locationId || null,
    name: r.locationName || null,
    kind: i === 0 ? 'Pickup' : i === n - 1 ? 'Dropoff' : r.kind ?? 'Dropoff',
    leg,
  });
  const going = goingRows(line);
  const ret = isRoundTrip(line) ? line.returnStops ?? reverseOf(going) : [];
  return [...going.map((r, i) => toStop(r, i, going.length, 0)), ...ret.map((r, i) => toStop(r, i, ret.length, 1))];
}

/** Everything the form says about a line before saving: errors block, warnings don't. */
function lineChecks(line: QuotationLineItem): PricingCheck[] {
  const rows = [
    { rate: line.rate, driverPayout: line.driverPayout, pricingBasis: line.pricingBasis },
    ...(line.extraClasses ?? []),
  ];
  return [
    ...routeChecks(builderStops(line), isRoundTrip(line)),
    ...rows.flatMap((r) => pricingChecks({ rate: r.rate, driver_payout: r.driverPayout, pricing_basis: r.pricingBasis, trucks_committed: line.trucks, trips_per_truck_month: line.tripsPerTruck })),
  ];
}

/** Start-from shapes for a route line; everything stays editable after. */
const ROUTE_TEMPLATES: Array<{ key: string; label: string; apply: (l: QuotationLineItem) => Partial<QuotationLineItem> }> = [
  { key: 'one-way', label: 'One-way', apply: () => ({ lineType: 'SINGLE_TRIP', returnStops: null }) },
  { key: 'round', label: 'Round trip', apply: () => ({ lineType: 'ROUND_TRIP', returnStops: null }) },
  {
    key: 'multi-drop',
    label: 'Multi-drop',
    apply: (l) => ({
      lineType: 'SINGLE_TRIP',
      viaStops: l.viaStops.length ? l.viaStops : [{ id: `via-${Math.random().toString(36).slice(2, 8)}`, locationId: '', kind: 'Dropoff' }],
    }),
  },
  {
    key: 'return-elsewhere',
    label: 'Return load from another city',
    apply: (l) => ({
      lineType: 'ROUND_TRIP',
      returnStops: [
        { id: `ret-${Math.random().toString(36).slice(2, 8)}`, locationId: '', kind: 'Pickup' },
        { id: `ret-${Math.random().toString(36).slice(2, 8)}`, locationId: l.originLocationId, locationName: l.originName, kind: 'Dropoff' },
      ],
    }),
  },
  {
    key: 'monthly',
    label: 'Monthly dedicated truck',
    apply: (l) => ({ pricingBasis: 'PER_MONTH', trucks: l.trucks || '1', tripsPerTruck: l.tripsPerTruck || '' }),
  },
];

const fmtMoney = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/**
 * Under a route's rates: the monthly terms (trucks, trips a truck does a month) and what each rate
 * comes to — per trip, a month for all trucks, the driver and the margin — before anything is saved.
 */
function LineTermsAndPreview({ line, onChange }: { line: QuotationLineItem; onChange: (key: 'trucks' | 'tripsPerTruck', value: string) => void }) {
  const rows = [
    { id: 'main', vehicleClass: line.vehicleClass, rate: line.rate, driverPayout: line.driverPayout, pricingBasis: line.pricingBasis },
    ...(line.extraClasses ?? []),
  ];
  const monthly = rows.some((r) => r.pricingBasis === 'PER_MONTH');
  const checks = lineChecks(line);
  const priced = rows.filter((r) => parseFloat(r.rate) > 0);
  const [open, setOpen] = useState(false);
  const t = lineMoney({ trucks_committed: line.trucks, trips_per_truck_month: line.tripsPerTruck });
  return (
    <div className="space-y-2">
      {/* What each rate bills, one line per vehicle class (Mercon, 19 Dec: "no separate big section"). */}
      {priced.length > 0 && (
        <div className="space-y-0.5 px-1">
          {priced.map((r) => {
            const m = lineMoney({ rate: r.rate, driver_payout: r.driverPayout, pricing_basis: r.pricingBasis, trucks_committed: line.trucks, trips_per_truck_month: line.tripsPerTruck });
            const pay = parseFloat(r.driverPayout) > 0;
            return (
              <div key={r.id} className="flex flex-wrap items-baseline gap-x-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                {rows.length > 1 && <span className="font-bold text-slate-600 dark:text-slate-300">{r.vehicleClass || 'Vehicle'}:</span>}
                <span><b className="tabular-nums text-slate-800 dark:text-slate-100">{fmtMoney(m.perTrip)}</b> {cur()} a trip</span>
                {m.basis === 'PER_MONTH' && (
                  <span>· <b className="tabular-nums text-slate-800 dark:text-slate-100">{fmtMoney(m.monthTotal ?? 0)}</b> {cur()} a month{m.trucks > 1 ? ` (${m.trucks} trucks)` : ''}</span>
                )}
                {pay && (
                  <span className={m.marginPerTrip < 0 ? 'text-rose-600 font-bold' : ''}>· left after driver {fmtMoney(m.marginPerTrip)} a trip{m.marginMonth != null ? `, ${fmtMoney(m.marginMonth)} a month` : ''}</span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Trucks and trips a month: folded under an arrow, opened only when needed. */}
      {monthly && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="w-full flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-left hover:border-sky-400 transition-colors"
        >
          <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Trucks and trips a month
            <span className="ml-1.5 font-semibold text-slate-400">· {t.trucks} truck{t.trucks > 1 ? 's' : ''}, {t.tripsPerTruck} trips each</span>
          </span>
          <ChevronDown className={cn('h-4 w-4 text-slate-400 transition-transform', open && 'rotate-180')} />
        </button>
      )}
      {monthly && open && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/30 p-3 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Trucks</Label>
              <Input
                type="number"
                min={1}
                value={line.trucks ?? ''}
                onChange={(e) => onChange('trucks', e.target.value)}
                placeholder="1"
                aria-label="Trucks on the contract"
                className="h-8.5 text-xs font-extrabold rounded-xl bg-white dark:bg-[#2D2B2C]"
              />
              <p className="text-[10px] text-slate-500">The rate is per truck; the month is the rate × trucks.</p>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Trips per truck per month</Label>
              <Input
                type="number"
                min={1}
                value={line.tripsPerTruck ?? ''}
                onChange={(e) => onChange('tripsPerTruck', e.target.value)}
                placeholder="30"
                aria-label="Trips per truck per month"
                className="h-8.5 text-xs font-extrabold rounded-xl bg-white dark:bg-[#2D2B2C]"
              />
              <div className="flex flex-wrap gap-1">
                {TRIP_FREQUENCY_PRESETS.map((p) => (
                  <button
                    key={p.trips}
                    type="button"
                    onClick={() => onChange('tripsPerTruck', String(p.trips))}
                    className={cn(
                      'rounded-full border px-2 py-0.5 text-[10px] font-bold transition-colors',
                      Number(line.tripsPerTruck || 30) === p.trips
                        ? 'border-sky-600 bg-sky-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-sky-500 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300',
                    )}
                  >
                    {p.label} · {p.trips}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {checks.length > 0 && (
        <ul className="space-y-1">
          {checks.map((c, i) => (
            <li
              key={i}
              className={cn(
                'flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold',
                c.level === 'error' ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
              )}
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-px" /> {c.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AddQuotationPage({ isEdit = false }: { isEdit?: boolean }) {
  const navigate = useNavigate();
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const prefilledCustomerId = searchParams.get('customer_id') || '';

  // Master Agreement Form State
  const [customerId, setCustomerId] = useState(prefilledCustomerId);
  const [operationType, setOperationType] = useState<'MONTHLY' | 'EXTRA'>('EXTRA');
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');

  const applyValidityPreset = (months: number) => {
    if (months === 0) {
      setValidFrom('');
      setValidTo('');
      return;
    }
    const today = new Date();
    const fromStr = today.toISOString().split('T')[0];
    const targetDate = new Date(today);
    targetDate.setMonth(targetDate.getMonth() + months);
    const toStr = targetDate.toISOString().split('T')[0];

    setValidFrom(fromStr);
    setValidTo(toStr);
    const labelText = months >= 12 ? `${months / 12} Year${months > 12 ? 's' : ''}` : `${months} Months`;
    toast.success(`Set contract term: Today → +${labelText}`);
  };

  const activePresetMonths = useMemo(() => {
    if (!validFrom || !validTo) return null;
    const d1 = new Date(validFrom);
    const d2 = new Date(validTo);
    const diffDays = Math.round((d2.getTime() - d1.getTime()) / (1000 * 3600 * 24));
    if (diffDays >= 85 && diffDays <= 95) return 3;
    if (diffDays >= 175 && diffDays <= 186) return 6;
    if (diffDays >= 360 && diffDays <= 366) return 12;
    if (diffDays >= 725 && diffDays <= 732) return 24;
    return null;
  }, [validFrom, validTo]);

  // Multi-Line Rate Items Array
  const [lineItems, setLineItems] = useState<QuotationLineItem[]>([]);

  // Commercial Surcharge Rules Array
  const [surchargeRules, setSurchargeRules] = useState<QuotationSurchargeRule[]>([]);

  const handleAddSurchargeRule = () => {
    setSurchargeRules((prev) => [
      ...prev,
      {
        id: `sur-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        name: '',
        amount: '',
        unit: 'Per Delivery',
      },
    ]);
  };

  const handleUpdateSurchargeRule = (id: string, field: keyof QuotationSurchargeRule, value: string) => {
    setSurchargeRules((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveSurchargeRule = (id: string) => {
    setSurchargeRules((prev) => prev.filter((item) => item.id !== id));
  };

  const [formError, setFormError] = useState<string | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  // Fetch Customers lookup
  const { data: customersRes } = useQuery({
    queryKey: ['customers-select'],
    queryFn: () => customerService.getAll({ per_page: 200, mode: 'lookup' }),
  });
  const customers = customersRes?.data || [];
  const selectedCustomerObj = customers.find((c) => c.id === customerId);

  // Fetch Locations lookup for route labels
  const { data: locationsRes } = useQuery({
    queryKey: ['locations-lookup-all'],
    queryFn: () => locationService.getAll(),
  });

  const locationNameMap = useMemo(() => {
    const map = new Map<string, string>();
    (locationsRes?.data || []).forEach((l) => map.set(l.id, l.name));
    return map;
  }, [locationsRes?.data]);

  const savedTT = useSavedTT(customerId);

  const locationMap = useMemo(() => {
    const map = new Map<string, string>();
    (locationsRes?.data || []).forEach((l) => {
      map.set(l.id, `${l.code} — ${l.name}`);
    });
    return map;
  }, [locationsRes?.data]);

  // Formatted line items for official document print preview
  // Each extra vehicle class on a route is its own quotation everywhere past the form.
  const allLines = useMemo(() => expandLines(lineItems), [lineItems]);

  const printLineItems = useMemo(() => {
    return allLines.map((line) => {
      const rawOrigin = locationMap.get(line.originLocationId) || '';
      const rawDest = locationMap.get(line.destinationLocationId) || '';
      const originName = rawOrigin.includes('—') ? rawOrigin.split('—')[1].trim() : rawOrigin || 'Origin';
      const destinationName = rawDest.includes('—') ? rawDest.split('—')[1].trim() : rawDest || 'Destination';
      return {
        originName,
        destinationName,
        vehicleClass: line.vehicleClass,
        rate: line.rate,
        driverPayout: line.driverPayout,
        lineType: line.lineType,
      };
    });
  }, [allLines, locationMap]);

  // Fetch existing quotation if editing
  const { data: existingQuotation } = useQuery({
    queryKey: ['quotation', id],
    queryFn: () => quotationService.getById(id!),
    enabled: isEdit && !!id,
  });

  // Quotation Reference ID (Auto-generated or existing)
  const quotationRefId = useMemo(() => {
    if (isEdit && existingQuotation) {
      const no = (existingQuotation as any).quotation_number;
      return formatQuotationRef(no) ?? (existingQuotation.agreement_ref || `QT-${existingQuotation.id.substring(0, 8).toUpperCase()}`);
    }
    // The number is given when it's saved (QT-526 …); a made-up one here
    // (QT-2026-5527) never matched the saved quotation.
    return 'New';
  }, [isEdit, existingQuotation]);

  // Populate state from existing quotation when editing
  useEffect(() => {
    if (!isEdit || !existingQuotation) return;
    setCustomerId(existingQuotation.customerId || '');
    setOperationType(((existingQuotation.operation_type || existingQuotation.billing_type) as 'MONTHLY' | 'EXTRA') || 'EXTRA');
    setValidFrom(existingQuotation.valid_from ? existingQuotation.valid_from.substring(0, 10) : '');
    setValidTo(existingQuotation.valid_to ? existingQuotation.valid_to.substring(0, 10) : '');

    const allStops = [...(existingQuotation.stops || [])].sort((a: any, b: any) => (a.leg_index ?? 0) - (b.leg_index ?? 0) || (a.sequence ?? 0) - (b.sequence ?? 0));
    // The return leg is its own list; only the going leg gives start, stops between and end.
    const stopsArr = allStops.filter((s: any) => (s.leg_index ?? 0) === 0);
    const returnArr = allStops.filter((s: any) => (s.leg_index ?? 0) === 1);
    const pickupStop = stopsArr.find((s: any) => s.stop_type === 'Pickup' || s.sequence === 1) || stopsArr[0];
    const dropoffStops = stopsArr.filter((s: any) => s.stop_type === 'Dropoff');
    const dropoffStop = dropoffStops.length > 0 ? dropoffStops[dropoffStops.length - 1] : (stopsArr.length > 1 ? stopsArr[stopsArr.length - 1] : null);

    const originId = pickupStop?.locationId || (pickupStop as any)?.location_id || existingQuotation.originLocationId || (existingQuotation as any).origin_location_id || '';
    const destId = dropoffStop?.locationId || (dropoffStop as any)?.location_id || existingQuotation.destinationLocationId || (existingQuotation as any).destination_location_id || '';

    const origName = pickupStop?.source_label || (pickupStop as any)?.location?.name || existingQuotation.origin_name || existingQuotation.route_origin || '';
    const destName = dropoffStop?.source_label || (dropoffStop as any)?.location?.name || existingQuotation.destination_name || existingQuotation.route_destination || '';

    // Extract intermediate stops
    const restStops = stopsArr
      .filter((s: any) => s !== pickupStop && s !== dropoffStop)
      .map((s: any, idx: number) => ({
        id: `via-${idx}`,
        locationId: s.locationId || (s as any).location_id || '',
        locationName: s.source_label || s.location?.name || '',
        kind: s.stop_type === 'Pickup' ? ('Pickup' as const) : ('Dropoff' as const),
      }));
    const returnStops: RouteRow[] | null = returnArr.length >= 2
      ? returnArr.map((s: any, idx: number) => ({
          id: `ret-${idx}`,
          locationId: s.locationId || s.location_id || '',
          locationName: s.source_label || s.location?.name || '',
          kind: s.stop_type === 'Pickup' ? 'Pickup' : 'Dropoff',
        }))
      : null;
    const eq = existingQuotation as any;

    setLineItems([
      {
        id: `edit-${existingQuotation.id}`,
        originLocationId: originId,
        destinationLocationId: destId,
        originName: origName,
        destinationName: destName,
        vehicleClass: existingQuotation.vehicle_class || '10 TON',
        lineType: existingQuotation.line_type || 'SINGLE_TRIP',
        pricingBasis: (existingQuotation.pricing_basis as any) || 'NULL',
        rate: String(existingQuotation.rate || ''),
        driverPayout: existingQuotation.driver_payout != null ? String(existingQuotation.driver_payout) : '',
        currency: existingQuotation.currency || appCurrency(),
        sourceVehicleLabel: existingQuotation.source_vehicle_label || '',
        viaStops: restStops,
        returnStops,
        trucks: eq.trucks_committed != null ? String(eq.trucks_committed) : '',
        tripsPerTruck: eq.trips_per_truck_month != null ? String(eq.trips_per_truck_month) : '',
      },
    ]);
  }, [isEdit, existingQuotation]);

  const isReturnToTrip = searchParams.get('return_to_trip') === 'true';
  const hasInitializedRef = useRef(false);

  // Populate state from search params if passed from /trips/new or /quotations
  useEffect(() => {
    if (isEdit || hasInitializedRef.current) return;
    hasInitializedRef.current = true;

    const custId = searchParams.get('customer_id');
    const origId = searchParams.get('origin_id');
    const destId = searchParams.get('destination_id');
    const origName = searchParams.get('origin_name');
    const destName = searchParams.get('destination_name');
    const vClass = searchParams.get('vehicle_class');
    const lType = searchParams.get('line_type');
    const bType = searchParams.get('billing_type');
    const priceVal = searchParams.get('price');

    if (custId) setCustomerId(custId);
    if (bType) {
      const normB = bType.toUpperCase().includes('MONTHLY') ? 'MONTHLY' : 'EXTRA';
      setOperationType(normB);
    }

    if (origId || destId || origName || destName || vClass || lType || priceVal) {
      setLineItems([
        createEmptyLine({
          originLocationId: origId || '',
          destinationLocationId: destId || '',
          originName: origName || '',
          destinationName: destName || '',
          vehicleClass: vClass || '10 TON',
          lineType: lType || 'SINGLE_TRIP',
          rate: priceVal || '',
        }),
      ]);
    }
  }, [isEdit, searchParams]);

  // Line Item Handlers
  const handleAddLine = () => {
    setLineItems((prev) => [...prev, createEmptyLine()]);
  };

  const handleDuplicateLine = (index: number) => {
    const lineToCopy = lineItems[index];
    const duplicatedLine = createEmptyLine({
      ...lineToCopy,
      // The copy usually goes to another place, which has its own TT.
      tt: undefined,
      backTt: undefined,
      id: `line-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      viaStops: lineToCopy.viaStops.map((v) => ({ ...v, id: `via-${Date.now()}-${Math.random()}` })),
      returnStops: lineToCopy.returnStops ? lineToCopy.returnStops.map((r) => ({ ...r, id: `ret-${Date.now()}-${Math.random()}` })) : null,
      extraClasses: (lineToCopy.extraClasses ?? []).map((c) => ({ ...c, id: `class-${Date.now()}-${Math.random()}` })),
    });
    setLineItems((prev) => [...prev.slice(0, index + 1), duplicatedLine, ...prev.slice(index + 1)]);
    toast.success(`Duplicated Line #${index + 1}`);
  };

  // More vehicle classes on one route.
  const handleAddClass = (index: number) => {
    setLineItems((prev) => prev.map((line, i) => {
      if (i !== index) return line;
      // Empty: the operator picks the truck (a guessed class is easy to save by mistake).
      const added: ClassRate = { id: `class-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`, vehicleClass: '', rate: '', driverPayout: '', pricingBasis: line.pricingBasis || 'PER_TRIP' };
      return { ...line, extraClasses: [...(line.extraClasses ?? []), added] };
    }));
  };
  const handleUpdateClass = (index: number, classId: string, key: keyof ClassRate, value: string) => {
    setLineItems((prev) => prev.map((line, i) => (i !== index ? line : {
      ...line,
      extraClasses: (line.extraClasses ?? []).map((c) => (c.id === classId ? { ...c, [key]: value } : c)),
    })));
  };
  const handleRemoveClass = (index: number, classId: string) => {
    setLineItems((prev) => prev.map((line, i) => (i !== index ? line : { ...line, extraClasses: (line.extraClasses ?? []).filter((c) => c.id !== classId) })));
  };

  const handleRemoveLine = (index: number) => {
    setLineItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateLine = (index: number, key: keyof QuotationLineItem, value: any) => {
    setLineItems((prev) =>
      prev.map((line, i) => (i === index ? { ...line, [key]: value } : line))
    );
  };

  // Intermediate Via-Stop Handlers per Line (Strictly Immutable to prevent double-adds)
  const handleAddViaStop = (lineIndex: number) => {
    setLineItems((prev) =>
      prev.map((line, idx) =>
        idx === lineIndex
          ? {
              ...line,
              viaStops: [
                ...line.viaStops,
                { id: `via-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`, locationId: '', kind: 'Dropoff' as const },
              ],
            }
          : line
      )
    );
  };

  // Financial Metrics Calculation across all lines
  const financialTotals = useMemo(() => {
    let totalRate = 0;
    let totalPayout = 0;
    let validLinesCount = 0;

    allLines.forEach((item) => {
      const r = parseFloat(item.rate) || 0;
      const p = parseFloat(item.driverPayout) || 0;
      if (r > 0) validLinesCount++;
      totalRate += r;
      totalPayout += p;
    });

    const netMargin = totalRate - totalPayout;
    const avgRate = allLines.length > 0 ? totalRate / allLines.length : 0;

    return { totalRate, totalPayout, netMargin, avgRate, validLinesCount };
  }, [allLines]);

  // Commercial Agreement Setup Metrics
  const agreementSummaryMetrics = useMemo(() => {
    const lineTypeLabels: Record<string, string> = {
      SINGLE_TRIP: 'Single Trip',
      ROUND_TRIP: 'Round Trip',
      SHIFT_10H: '10h Shift',
      SHIFT_12H: '12h Shift',
    };

    const vehicleClassesList = Array.from(new Set(allLines.map((l) => l.vehicleClass).filter(Boolean)));
    const lineTypesList = Array.from(new Set(lineItems.map((l) => lineTypeLabels[l.lineType] || l.lineType).filter(Boolean)));

    let validityText = 'Immediate / Open';
    if (validFrom && validTo) {
      const d1 = new Date(validFrom);
      const d2 = new Date(validTo);
      const diffDays = Math.ceil((d2.getTime() - d1.getTime()) / (1000 * 3600 * 24));
      if (diffDays > 0) validityText = `${diffDays} Days Term`;
      else validityText = 'Custom Dates';
    } else if (validFrom) {
      validityText = `From ${validFrom}`;
    } else if (validTo) {
      validityText = `Until ${validTo}`;
    }

    return {
      routesCount: lineItems.length,
      vehicleClassesCount: vehicleClassesList.length,
      vehicleClassesLabel: vehicleClassesList.length > 0 ? vehicleClassesList.join(', ') : 'None selected',
      lineTypesCount: lineTypesList.length,
      lineTypesLabel: lineTypesList.length > 0 ? lineTypesList.join(', ') : 'Single Trip',
      validityText,
    };
  }, [lineItems, allLines, validFrom, validTo]);

  // Form Validation
  const validateForm = () => {
    if (!customerId) {
      setFormError('Please select a customer for this agreement.');
      return false;
    }

    if (lineItems.length === 0 && surchargeRules.length === 0) {
      setFormError('Add at least one route or one surcharge.');
      return false;
    }

    for (let i = 0; i < lineItems.length; i++) {
      const item = lineItems[i];
      const blocking = lineChecks(item).find((c) => c.level === 'error');
      if (blocking) {
        setFormError(`Route #${i + 1}: ${blocking.text}`);
        return false;
      }
      for (const [key, word] of [['trucks', 'Trucks'], ['tripsPerTruck', 'Trips per truck per month']] as const) {
        const v = item[key];
        if (v && (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 1000)) {
          setFormError(`Route #${i + 1}: ${word} must be a whole number from 1 to 1000.`);
          return false;
        }
      }
      if (Number.isNaN(parseTT(item.tt)) || (isRoundTrip(item) && Number.isNaN(parseTT(item.backTt)))) {
        setFormError(`Route #${i + 1}: type the TT as hours, like 1.75 or 1:45.`);
        return false;
      }
      const numRate = parseFloat(item.rate);
      if (isNaN(numRate) || !isFinite(numRate) || numRate <= 0 || numRate > 999999999.99) {
        setFormError(`Line #${i + 1}: Enter a valid agreed rate between 0 and 999,999,999.`);
        return false;
      }
      if (item.driverPayout) {
        const numPayout = parseFloat(item.driverPayout);
        if (isNaN(numPayout) || !isFinite(numPayout) || numPayout < 0 || numPayout > 999999999.99) {
          setFormError(`Line #${i + 1}: Enter a valid driver payout amount.`);
          return false;
        }
      }
      const seen = new Set([item.vehicleClass]);
      for (const c of item.extraClasses ?? []) {
        const where = `Route #${i + 1} · ${c.vehicleClass || 'vehicle class'}`;
        if (!c.vehicleClass) {
          setFormError(`Route #${i + 1}: pick a vehicle class for every rate.`);
          return false;
        }
        if (seen.has(c.vehicleClass)) {
          setFormError(`Route #${i + 1}: ${c.vehicleClass} is there twice — each vehicle class once per route.`);
          return false;
        }
        seen.add(c.vehicleClass);
        const r = parseFloat(c.rate);
        if (isNaN(r) || !isFinite(r) || r <= 0 || r > 999999999.99) {
          setFormError(`${where}: enter a valid agreed rate.`);
          return false;
        }
        if (c.driverPayout) {
          const pay = parseFloat(c.driverPayout);
          if (isNaN(pay) || !isFinite(pay) || pay < 0 || pay > 999999999.99) {
            setFormError(`${where}: enter a valid driver payout amount.`);
            return false;
          }
        }
      }
    }

    for (let i = 0; i < surchargeRules.length; i++) {
      const rule = surchargeRules[i];
      if (!rule.name.trim()) {
        setFormError(`Surcharge #${i + 1}: Surcharge title / charge type is required.`);
        return false;
      }
      const numAmt = parseFloat(rule.amount);
      if (isNaN(numAmt) || !isFinite(numAmt) || numAmt <= 0 || numAmt > 999999999.99) {
        setFormError(`Surcharge #${i + 1}: Enter a valid amount greater than 0.`);
        return false;
      }
    }

    setFormError(null);
    return true;
  };

  // Batch Save Mutation
  // Lines already saved when another one failed: saving again updates them instead of adding them twice.
  const savedLines = useRef(new Map<string, any>());
  const [clashing, setClashing] = useState<Array<{ lineId: string; oldId: string; clash: PriceClash }>>([]);

  const saveMutation = useMutation({
    // `replace`: line id → the customer's existing quotation that takes the new price.
    mutationFn: async (replace: Map<string, string>) => {
      const parseSafeDecimal = (val?: string | number | null): number | null => {
        if (val === null || val === undefined || val === '' || val === 'NULL') return null;
        const num = typeof val === 'number' ? val : parseFloat(String(val));
        if (isNaN(num) || !isFinite(num) || num < 0) return null;
        return Math.min(num, 999999999.99);
      };

      let createdQuotations: any[] = [];

      const payloadOf = (line: QuotationLineItem): CreateQuotationPayload => {
        const rawOrigin = locationMap.get(line.originLocationId) || '';
        const rawDest = locationMap.get(line.destinationLocationId) || '';
        const origName = line.originName || (rawOrigin.includes('—') ? rawOrigin.split('—')[1].trim() : rawOrigin) || undefined;
        const destName = line.destinationName || (rawDest.includes('—') ? rawDest.split('—')[1].trim() : rawDest) || undefined;
        return {
          customerId,
          origin_location_id: line.originLocationId || null,
          destination_location_id: line.destinationLocationId || null,
          origin_name: origName,
          destination_name: destName,
          vehicle_class: line.vehicleClass,
          operation_type: operationType,
          billing_type: operationType,
          line_type: line.lineType,
          pricing_basis: line.pricingBasis !== 'NULL' ? line.pricingBasis : undefined,
          rate: parseSafeDecimal(line.rate) ?? 0,
          driver_payout: parseSafeDecimal(line.driverPayout),
          currency: line.currency,
          source_vehicle_label: line.sourceVehicleLabel || line.vehicleClass,
          valid_from: validFrom || undefined,
          valid_to: validTo || undefined,
          trucks_committed: line.pricingBasis === 'PER_MONTH' && line.trucks ? Number(line.trucks) : null,
          trips_per_truck_month: line.pricingBasis === 'PER_MONTH' && line.tripsPerTruck ? Number(line.tripsPerTruck) : null,
          stops: (() => {
            // Going, then (round trips set by hand) the return; one sequence across both legs.
            const going = [
              ...(line.originLocationId || origName ? [{ locationId: line.originLocationId || null, label: origName || null, kind: 'Pickup' as const }] : []),
              ...line.viaStops.map((v) => ({ locationId: v.locationId || null, label: v.locationName || null, kind: v.kind ?? ('Dropoff' as const) })),
              ...(line.destinationLocationId || destName ? [{ locationId: line.destinationLocationId || null, label: destName || null, kind: 'Dropoff' as const }] : []),
            ];
            const ret = isRoundTrip(line) && line.returnStops
              ? line.returnStops.map((r, i, all) => ({ locationId: r.locationId || null, label: r.locationName || null, kind: i === 0 ? ('Pickup' as const) : i === all.length - 1 ? ('Dropoff' as const) : r.kind ?? ('Dropoff' as const) }))
              : [];
            return [
              ...going.map((g) => ({ ...g, leg: 0 })),
              ...ret.map((g) => ({ ...g, leg: 1 })),
            ].map((g, i) => ({ sequence: i + 1, leg_index: g.leg, locationId: g.locationId, location_id: g.locationId, source_label: g.label, stop_type: g.kind }));
          })(),
        };
      };

      const saveLines = async (lines: QuotationLineItem[]) => {
        const results = await Promise.allSettled(lines.map(async (line) => {
          const oldId = savedLines.current.get(line.id)?.id ?? replace.get(line.id);
          const q = oldId ? await quotationService.update(oldId, payloadOf(line)) : await quotationService.create(payloadOf(line));
          savedLines.current.set(line.id, q);
          return q;
        }));
        const bad = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        if (bad) throw bad.reason;
        return results.map((r) => (r as PromiseFulfilledResult<any>).value);
      };

      if (allLines.length > 0) {
        if (isEdit && id) {
          // The quotation being edited is the first line; vehicle classes added to its route become new quotations.
          const [first, ...added] = allLines;
          const updated = await quotationService.update(id, payloadOf(first));
          const created = await saveLines(added);
          createdQuotations = [updated, ...created];
        } else {
          createdQuotations = await saveLines(allLines);
        }
      }

      // One TT per route, whatever the trucks on it. The prices are saved by now, so a miss here is only told.
      const noTT: string[] = [];
      for (const line of lineItems) {
        const lane = linePlaces(line, locationNameMap);
        try { await saveTypedTT(customerId, savedTT ?? [], lane, line); } catch { noTT.push(`${lane.from} → ${lane.to}`); }
      }

      if (surchargeRules.length > 0) {
        const targetQuotationId = createdQuotations.length === 1 ? createdQuotations[0].id : undefined;
        const surchargeRequests = surchargeRules.map((rule) => {
          return surchargeRuleService.create({
            customerId,
            quotationId: targetQuotationId,
            charge_type: rule.name.trim(),
            rate: parseFloat(rule.amount) || 0,
            unit: rule.unit || 'Per Delivery',
            currency: appCurrency(),
            is_active: true,
          });
        });
        await Promise.all(surchargeRequests);
      }

      return { createdQuotationsCount: createdQuotations.length, surchargesCount: surchargeRules.length, noTT };
    },
    onSuccess: (data) => {
      // Invalidate and reset all quotation queries so unmounted list pages fetch fresh data on navigate
      queryClient.invalidateQueries({ queryKey: ['quotations'], refetchType: 'all' });
      queryClient.resetQueries({ queryKey: ['quotations'] });
      queryClient.invalidateQueries({ queryKey: ['rate-cards'], refetchType: 'all' });
      queryClient.invalidateQueries({ queryKey: ['quotations-select'], refetchType: 'all' });
      queryClient.invalidateQueries({ queryKey: ['quotations-select-all'], refetchType: 'all' });
      queryClient.invalidateQueries({ queryKey: ['quotations-all'], refetchType: 'all' });
      queryClient.invalidateQueries({ queryKey: ['quotation-lookup'], refetchType: 'all' });
      queryClient.invalidateQueries({ queryKey: ['surcharge-rules'], refetchType: 'all' });
      queryClient.invalidateQueries({ queryKey: ['transit'], refetchType: 'all' });
      if (data.noTT.length) toast.error(`TT not saved for ${data.noTT.join(', ')}. Set it with + TT on the Quotations page.`);
      setIsPreviewOpen(false);

      if (isReturnToTrip) {
        const returnStep = searchParams.get('return_step') || '3';
        toast.success('Quotation saved. Back to the trip…');
        setTimeout(() => {
          navigate(`/trips/new?step=${returnStep}`);
        }, 500);
      } else {
        const parts: string[] = [];
        if (data.createdQuotationsCount > 0) {
          parts.push(`${data.createdQuotationsCount} route line${data.createdQuotationsCount > 1 ? 's' : ''}`);
        }
        if (data.surchargesCount > 0) {
          parts.push(`${data.surchargesCount} surcharge rule${data.surchargesCount > 1 ? 's' : ''}`);
        }
        const successMsg = isEdit
          ? data.createdQuotationsCount > 1
            ? `Quotation updated · ${data.createdQuotationsCount - 1} more vehicle class${data.createdQuotationsCount > 2 ? 'es' : ''} added`
            : 'Quotation updated successfully'
          : `Successfully saved ${parts.length > 0 ? parts.join(' and ') : 'commercial agreement'}`;
        toast.success(successMsg);
        // Delay navigation slightly so refetch can populate the cache before the list page mounts
        setTimeout(() => {
          navigate(customerId ? `/quotations?customer_id=${customerId}` : '/quotations');
        }, 400);
      }
    },
    onError: (err: any) => {
      console.error('❌ [AddQuotationPage] Save failed:', {
        status: err.response?.status,
        errorData: err.response?.data,
        message: err.message,
      });
      const errData = err.response?.data?.error;
      const msg = errData?.message || err.message || 'Failed to save agreement rates';
      const detail = errData?.code ? ` (${errData.code})` : '';
      setFormError(msg + detail);
      toast.error(msg);
    },
  });

  /** Asks first when a truck already has a price on the same route (owner, 22 Dec: "two rates in one quote"). */
  const saveOrAsk = async () => {
    const future = !!validFrom && new Date(validFrom) > new Date(); // a price for later sits next to today's on purpose
    let found: typeof clashing = [];
    if (!future) {
      const all = await quotationService.getAll({ customerId, per_page: 'all' }).then((r) => r.data ?? []).catch(() => [] as Quotation[]);
      const mine = new Set([...(id ? [id] : []), ...[...savedLines.current.values()].map((q) => q.id)]);
      const others = all.filter((q) => !mine.has(q.id));
      const lines = (isEdit ? allLines.slice(1) : allLines).filter((l) => !savedLines.current.has(l.id));
      found = lines.flatMap((line) => {
        const end = (placeId: string, name?: string) => ({ id: placeId, name: name || locationNameMap.get(placeId) });
        const going = [end(line.originLocationId, line.originName), ...line.viaStops.map((v) => end(v.locationId, v.locationName)), end(line.destinationLocationId, line.destinationName)];
        const back = isRoundTrip(line) ? (line.returnStops ?? []).map((r) => end(r.locationId, r.locationName)) : [];
        const same = findSameRates(others, { going, back, lineType: line.lineType, monthly: line.pricingBasis === 'PER_MONTH' || (line.pricingBasis === 'NULL' && operationType === 'MONTHLY'), vehicleClass: line.vehicleClass });
        return same.length
          ? [{ lineId: line.id, oldId: same[0].id, clash: { id: line.id, label: `${going.map((g) => g.name || '?').join(' → ')} · ${line.vehicleClass}`, oldRates: same.map(rateOf), newRate: Number(line.rate) } }]
          : [];
      });
    }
    if (!found.length) { saveMutation.mutate(new Map()); return; }
    setIsPreviewOpen(false);
    setClashing(found);
  };
  const clashes = useMemo(() => clashing.map((c) => c.clash), [clashing]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;
    setIsPreviewOpen(true);
  };

  // Keyboard shortcut Ctrl + Enter to open preview
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (validateForm()) {
          setIsPreviewOpen(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [customerId, operationType, lineItems, surchargeRules, validFrom, validTo]);

  return (
    <DashboardLayout active="Quotations" title={isEdit ? 'Edit quotation' : 'New quotation'} hideBackButton={true}>
      <form onSubmit={handleSubmit} className="px-3 sm:px-6 pb-10 w-full max-w-[1600px] mx-auto animate-fade-in space-y-3.5">
        
        {/* Page Top Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100 tracking-tight flex items-center gap-2">
              <Calculator className="w-6 h-6 text-[#FA634E] shrink-0" />
              <span>{isEdit ? 'Edit quotation' : 'New quotation'}</span>
            </h1>

            <div className="flex items-center gap-1.5 px-2.5 py-0.5 bg-[#2D2B2C] text-white dark:bg-slate-100 dark:text-slate-900 rounded-lg font-mono font-black text-xs shadow-2xs">
              <Hash className="w-3.5 h-3.5 text-[#FA634E]" />
              <span>{quotationRefId}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate(isEdit && id ? `/quotations/${id}` : '/quotations')}
              className="h-8.5 text-xs font-bold border-slate-200 dark:border-slate-800 rounded-xl px-4"
            >
              Cancel
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsPrintModalOpen(true)}
              className="h-8.5 text-xs font-bold border-slate-200 dark:border-slate-800 rounded-xl px-3.5 gap-1.5 cursor-pointer bg-white dark:bg-slate-900 text-[#3E3C3D] hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5 text-[#FA634E]" />
              <span>Print / PDF Document</span>
            </Button>
            
            <Button
              type="submit"
              size="sm"
              className="h-8.5 px-4.5 text-xs font-black text-white bg-[#FA634E] hover:bg-[#DF4834] shadow-md shadow-[#FA634E]/20 rounded-xl transition-all hover:scale-[1.01] active:scale-95 gap-1.5 cursor-pointer border-0"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                {isReturnToTrip ? 'Save quotation & back to trip →' : 'Save quotation'}
              </span>
            </Button>
          </div>
        </div>

        {isReturnToTrip && (
          <div className="p-3.5 rounded-xl bg-orange-50/90 border border-[#FA634E]/30 flex items-center justify-between gap-3 text-xs font-bold text-[#3E3C3D] animate-fade-in shadow-2xs">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4.5 h-4.5 text-[#FA634E] shrink-0" />
              <span>Creating commercial quotation to apply to your current trip creation workflow.</span>
            </div>
            <Badge className="bg-[#FA634E] text-white font-extrabold text-[10px] uppercase px-2.5 py-0.5 rounded-md">
              Trip Creation Context
            </Badge>
          </div>
        )}

        {formError && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-semibold rounded-xl border border-rose-200 dark:border-rose-900/60 flex items-center gap-2 shadow-2xs">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {/* Split View Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          
          {/* LEFT PANEL (5 Columns): Master Contract Setup & Integrated Financial Summary */}
          <div className="lg:col-span-5 space-y-3 lg:sticky lg:top-4">
            
            <Card className="rounded-2xl border-slate-200/80 dark:border-slate-800 shadow-2xs overflow-hidden bg-white dark:bg-[#2D2B2C] p-0 gap-0">
              <CardContent className="p-3.5 space-y-3">
                
                {/* Customer Selection Component */}
                <CustomerSelectionCard
                  value={customerId}
                  onChange={setCustomerId}
                  customers={customers as any}
                  label=""
                  required={false}
                />

                {/* Contract Parameters Row: Operation Type + Valid From + Valid Until */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-slate-900 dark:text-slate-100">Operation Type *</Label>
                    <TaxonomySelect
                      category="OPERATION_TYPE"
                      value={operationType}
                      onValueChange={(val: string) => setOperationType(val as any)}
                      placeholder="Select Operation Type"
                      size="sm"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Valid From</Label>
                    <DatePicker value={validFrom || null} onChange={(_, str) => setValidFrom(str)} clearable placeholder="Today" formatString="d MMM yyyy" />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Valid Until</Label>
                    <DatePicker value={validTo || null} onChange={(_, str) => setValidTo(str)} clearable placeholder="No end date" formatString="d MMM yyyy" />
                  </div>
                </div>

                {/* Term Validity Presets Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mr-0.5 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-[#FA634E]" /> Term Presets:
                    </span>
                    {[
                      { label: '+3 Months', months: 3 },
                      { label: '+6 Months', months: 6 },
                      { label: '+1 Year', months: 12 },
                      { label: '+2 Years', months: 24 },
                    ].map((p) => {
                      const isActive = activePresetMonths === p.months;
                      return (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => applyValidityPreset(p.months)}
                          className={cn(
                            'h-7 px-2.5 rounded-lg text-xs font-bold transition-all duration-150 flex items-center gap-1 cursor-pointer border shadow-2xs',
                            isActive
                              ? 'bg-[#FA634E] text-white border-[#FA634E] shadow-sm shadow-[#FA634E]/20 scale-[1.02]'
                              : 'bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#FA634E]/60 hover:text-[#FA634E] hover:bg-orange-50/50'
                          )}
                        >
                          {isActive && <CheckCircle2 className="w-3 h-3 text-white shrink-0" />}
                          <span>{p.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {(validFrom || validTo) && (
                    <button
                      type="button"
                      onClick={() => applyValidityPreset(0)}
                      className="h-7 px-2 rounded-lg text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-all cursor-pointer flex items-center gap-1"
                      title="Clear validity dates"
                    >
                      <X className="w-3 h-3" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                {/* Executive Summary Panel */}
                <div className="pt-2">
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/60 space-y-3">
                    <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      <span className="flex items-center gap-1.5 text-[#3E3C3D] dark:text-slate-300 font-bold">
                        <Receipt className="w-3.5 h-3.5 text-[#FA634E]" />
                        Summary
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {/* 1. Routes Defined */}
                      <div className="p-2.5 bg-white dark:bg-[#2D2B2C] rounded-lg border border-slate-200/60 dark:border-slate-800 space-y-0.5">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">Routes</div>
                        <div className="text-xs font-bold text-[#3E3C3D] dark:text-white">
                          {agreementSummaryMetrics.routesCount} {agreementSummaryMetrics.routesCount === 1 ? 'Route' : 'Routes'}
                        </div>
                      </div>

                      {/* 2. Vehicle Classes */}
                      <div className="p-2.5 bg-white dark:bg-[#2D2B2C] rounded-lg border border-slate-200/60 dark:border-slate-800 space-y-0.5">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">Vehicle Classes</div>
                        <div className="text-xs font-bold text-indigo-600 dark:text-indigo-400 truncate">
                          {agreementSummaryMetrics.vehicleClassesLabel}
                        </div>
                      </div>

                      {/* 3. Line Types */}
                      <div className="p-2.5 bg-white dark:bg-[#2D2B2C] rounded-lg border border-slate-200/60 dark:border-slate-800 space-y-0.5">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">Line Types</div>
                        <div className="text-xs font-bold text-blue-600 dark:text-blue-400 truncate">
                          {agreementSummaryMetrics.lineTypesLabel}
                        </div>
                      </div>

                      {/* 4. Contract Term / Validity */}
                      <div className="p-2.5 bg-white dark:bg-[#2D2B2C] rounded-lg border border-slate-200/60 dark:border-slate-800 space-y-0.5">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">Validity</div>
                        <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 truncate">
                          {agreementSummaryMetrics.validityText}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

              </CardContent>
            </Card>

          </div>

          {/* RIGHT PANEL (7 Columns): Commercial Rate Lines Matrix Builder */}
          <div className="lg:col-span-7 space-y-3">
            
            <Card className="rounded-2xl border-slate-200/80 dark:border-slate-800 shadow-2xs overflow-hidden bg-white dark:bg-[#2D2B2C] p-0 gap-0">
              <CardHeader className="bg-slate-50/70 dark:bg-slate-800/40 py-2.5 px-4 border-b border-slate-100 dark:border-slate-800 flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5 text-[#FA634E]" />
                  Route Lines ({lineItems.length})
                </CardTitle>
                
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddLine}
                  className="h-7.5 px-3 text-xs font-bold text-[#FA634E] bg-[#FA634E]/10 hover:bg-[#FA634E]/20 border border-[#FA634E]/30 rounded-xl gap-1 cursor-pointer transition-all"
                >
                  <Plus size={13} /> Add Route
                </Button>
              </CardHeader>

              <CardContent className="p-3.5 space-y-3">

            {/* Rate Line Cards Stack */}
            {lineItems.length === 0 ? (
              <div className="p-5 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-900/30 text-xs text-slate-400 space-y-2">
                <p className="font-bold text-slate-600 dark:text-slate-300">No Route Lines Added</p>
                <div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleAddLine}
                    className="h-8 px-3.5 text-xs font-bold text-[#FA634E] bg-[#FA634E]/10 hover:bg-[#FA634E]/20 border border-[#FA634E]/30 rounded-xl gap-1 cursor-pointer"
                  >
                    <Plus size={13} /> Add Route Line
                  </Button>
                </div>
              </div>
            ) : (
              lineItems.map((line, index) => {
                const numRate = parseFloat(line.rate) || 0;

                return (
                  <div
                    key={line.id}
                    className="p-3.5 bg-white dark:bg-[#2D2B2C] rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-3 transition-all hover:border-[#FA634E]/30"
                  >
                    {/* Line Item Header Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-[#3E3C3D] text-white text-[11px] font-mono font-black">
                          #{index + 1}
                        </span>
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          Route #{index + 1}
                        </span>
                        {(line.extraClasses?.length ?? 0) > 0 && (
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            · {[line.vehicleClass, ...(line.extraClasses ?? []).map((c) => c.vehicleClass)].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleAddViaStop(index)}
                          className="h-7 text-xs font-bold border-dashed border-[#FA634E]/40 text-[#FA634E] hover:bg-[#FA634E]/10 px-2.5 rounded-lg gap-1 cursor-pointer"
                        >
                          <Plus size={12} /> Add Stop
                        </Button>

                        <button
                          type="button"
                          onClick={() => handleDuplicateLine(index)}
                          title="Duplicate Line"
                          className="px-2.5 py-1 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg flex items-center gap-1 transition-all"
                        >
                          <Copy size={12} />
                          <span>Duplicate</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRemoveLine(index)}
                          title="Remove Line"
                          className="p-1 text-slate-400 hover:text-rose-600 transition-colors rounded-lg cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                  {/* Start from a common shape; every stop and price stays editable after. */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400 mr-1">Start from</span>
                    {ROUTE_TEMPLATES.map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setLineItems((prev) => prev.map((l, i) => (i === index ? { ...l, ...t.apply(l) } : l)))}
                        className="rounded-full border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:border-[#FA634E] hover:text-[#FA634E] transition-colors"
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {/* Line type: the route's, the same for every vehicle class below. */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-2.5 pt-1">
                    <div className="space-y-1 xl:col-span-4">
                      <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Line Type *</Label>
                      <TaxonomySelect
                        category="LINE_TYPE"
                        value={line.lineType}
                        onValueChange={(val: string) => handleUpdateLine(index, 'lineType', val)}
                        size="sm"
                        placeholder="Select Line Type"
                      />
                    </div>
                    <div className="space-y-1 xl:col-span-8">
                      <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Transit time <span className="font-medium text-slate-500">· same for every truck size, new trips plan with it</span></Label>
                      <RouteTTBoxes customerId={customerId} places={linePlaces(line, locationNameMap)} typed={line}
                        onChange={(patch) => setLineItems((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)))} />
                    </div>
                  </div>

                  {/* The route: one ordered list per leg, each stop a load or an offload. */}
                  <RouteBuilder
                    going={goingRows(line)}
                    returnRows={line.returnStops ?? null}
                    roundTrip={isRoundTrip(line)}
                    customerId={customerId}
                    onGoing={(rows) => setLineItems((prev) => prev.map((l, i) => (i === index ? { ...l, ...fromGoingRows(rows) } : l)))}
                    onReturn={(rows) => handleUpdateLine(index, 'returnStops', rows)}
                    onCustomer={(cid) => { if (!customerId) setCustomerId(cid); }}
                  />

                  {/* Vehicle classes & rates: one row per class on this route; each row is saved as its own quotation. */}
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800">
                      <span className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                        <Truck className="h-3.5 w-3.5 text-[#FA634E]" /> Vehicle classes &amp; rates
                        <span className="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-1.5 text-[10px] text-slate-500 tabular-nums">{1 + (line.extraClasses?.length ?? 0)}</span>
                      </span>
                      <span className="hidden sm:block text-[10px] font-semibold text-slate-400">Same route, stops and line type · only the truck and price change</span>
                    </div>
                    <div className="hidden xl:grid grid-cols-12 gap-2.5 px-3 pt-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                      <span className="col-span-3">Vehicle class *</span>
                      <span className="col-span-5 flex justify-between"><span>Agreed rate *</span><span>{cur()}</span></span>
                      <span className="col-span-3 flex justify-between"><span>Driver pay</span><span>{cur()}</span></span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {[
                        { id: null as string | null, vehicleClass: line.vehicleClass, rate: line.rate, driverPayout: line.driverPayout, pricingBasis: line.pricingBasis },
                        ...(line.extraClasses ?? []),
                      ].map((row, rowIdx) => {
                        const set = (key: 'vehicleClass' | 'rate' | 'driverPayout' | 'pricingBasis', value: string) =>
                          row.id ? handleUpdateClass(index, row.id, key, value) : handleUpdateLine(index, key, value);
                        return (
                          <div key={row.id ?? 'main'} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-2.5 px-3 py-2.5 items-center">
                            <div className="xl:col-span-3 space-y-1">
                              <Label className="xl:hidden text-[11px] font-bold text-slate-800 dark:text-slate-200">Vehicle Class *</Label>
                              <TaxonomySelect
                                category="VEHICLE_CLASS"
                                value={row.vehicleClass}
                                onValueChange={(val: string) => set('vehicleClass', val)}
                                size="sm"
                                allowClear={false}
                                placeholder="Select Vehicle Class"
                              />
                            </div>
                            <div className="xl:col-span-5 space-y-1">
                              <Label className="xl:hidden text-[11px] font-bold text-slate-900 dark:text-slate-100">Agreed Rate * ({cur()})</Label>
                              <div className="relative flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#2D2B2C] focus-within:ring-2 focus-within:ring-[#FA634E] overflow-hidden h-8.5 shadow-2xs">
                                <Banknote className="ml-2.5 h-3.5 w-3.5 shrink-0 text-[#FA634E]" />
                                <Input
                                  type="number"
                                  step="0.01"
                                  value={row.rate}
                                  onChange={(e) => set('rate', e.target.value)}
                                  placeholder={rowIdx === 0 ? 'Enter rate...' : `Rate for ${row.vehicleClass || 'this truck'}...`}
                                  aria-label={`Agreed rate for ${row.vehicleClass || 'vehicle class'}`}
                                  className="h-full text-xs font-black border-0 bg-transparent focus-visible:ring-0 focus-visible:outline-none shadow-none flex-1 px-2 min-w-0"
                                />
                                <div className="h-full border-l border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 flex items-center shrink-0">
                                  <Select value={row.pricingBasis || 'PER_TRIP'} onValueChange={(val) => set('pricingBasis', val)}>
                                    <SelectTrigger className="h-full text-[11px] font-bold text-slate-800 dark:text-slate-200 border-0 bg-transparent focus:ring-0 focus:outline-none shadow-none px-2 rounded-none whitespace-nowrap">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent className="z-[9999] min-w-[115px]">
                                      <SelectItem value="PER_TRIP" className="text-xs font-semibold whitespace-nowrap">Per Trip</SelectItem>
                                      <SelectItem value="PER_MONTH" className="text-xs font-semibold whitespace-nowrap">Per Month</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                              </div>
                            </div>
                            <div className="xl:col-span-3 space-y-1">
                              <Label className="xl:hidden text-[11px] font-bold text-slate-800 dark:text-slate-200">Driver pay ({cur()})</Label>
                              <Input
                                type="number"
                                step="0.01"
                                value={row.driverPayout}
                                onChange={(e) => set('driverPayout', e.target.value)}
                                placeholder="Driver pay..."
                                aria-label={`Driver pay for ${row.vehicleClass || 'vehicle class'}`}
                                className="h-8.5 text-xs bg-white dark:bg-[#2D2B2C] font-extrabold rounded-xl border-slate-200 dark:border-slate-800"
                              />
                            </div>
                            <div className="xl:col-span-1 flex justify-end">
                              {row.id ? (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveClass(index, row.id!)}
                                  title={`Remove ${row.vehicleClass || 'this vehicle class'}`}
                                  aria-label={`Remove ${row.vehicleClass || 'this vehicle class'}`}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors rounded-lg cursor-pointer"
                                >
                                  <X size={14} />
                                </button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddClass(index)}
                      className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-bold text-[#FA634E] border-t border-dashed border-[#FA634E]/30 bg-[#FA634E]/[0.03] hover:bg-[#FA634E]/10 transition-colors cursor-pointer"
                    >
                      <Plus size={13} /> Add another vehicle class for this route
                    </button>
                  </div>

                  <LineTermsAndPreview line={line} onChange={(key, value) => handleUpdateLine(index, key, value)} />

                </div>
              );
            })
          )}

            {/* Bottom Keyboard Shortcut Bar */}
            <div className="pt-1 flex items-center justify-end">
              <div className="text-[11px] text-slate-400 font-semibold flex items-center gap-1">
                <span>Press</span>
                <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded font-mono font-bold border border-slate-200 dark:border-slate-700">Ctrl + Enter</kbd>
                <span>to preview agreement</span>
              </div>
            </div>

            {/* 3. COMMERCIAL SURCHARGES CARD */}
            <div className="bg-white dark:bg-[#2D2B2C] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3 shadow-2xs mt-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Coins className="w-4 h-4 text-amber-500 shrink-0" />
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Surcharges
                  </h3>
                  <Badge variant="outline" className="text-[10px] font-mono font-bold px-1.5 py-0 text-slate-600 dark:text-slate-300">
                    {surchargeRules.length}
                  </Badge>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddSurchargeRule}
                  className="h-7.5 text-xs font-bold border-dashed border-[#FA634E]/50 text-[#FA634E] hover:bg-[#FA634E]/10 rounded-xl gap-1.5 cursor-pointer shadow-2xs"
                >
                  <Plus size={13} /> Add Surcharge Rule
                </Button>
              </div>

              {/* Quick Add Presets Bar */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 mr-1">
                  Quick Presets:
                </span>
                {COMMON_SURCHARGE_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() =>
                      setSurchargeRules((prev) => [
                        ...prev,
                        {
                          id: `sur-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                          name: preset.name,
                          amount: preset.amount,
                          unit: preset.unit,
                        },
                      ])
                    }
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-[#FA634E]/10 hover:text-[#FA634E] text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 transition-all cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {surchargeRules.length === 0 ? (
                <div className="p-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-900/30 text-xs text-slate-400">
                  <p className="font-bold text-slate-600 dark:text-slate-300">No surcharges configured</p>
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  {surchargeRules.map((rule, idx) => (
                    <div key={rule.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center p-3 bg-slate-50/80 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs hover:border-slate-300 transition-all">
                      
                      <div className="sm:col-span-5 space-y-1">
                        <Label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                          <span>Surcharge Title</span>
                        </Label>
                        <Input
                          value={rule.name}
                          onChange={(e) => handleUpdateSurchargeRule(rule.id, 'name', e.target.value)}
                          placeholder="e.g. Within City Same Day Delivery"
                          className="h-8.5 text-xs bg-white dark:bg-[#2D2B2C] font-extrabold rounded-xl border-slate-200 dark:border-slate-800 focus-visible:ring-1 focus-visible:ring-[#FA634E]"
                        />
                      </div>

                      <div className="sm:col-span-3 space-y-1">
                        <Label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          Amount ({cur()})
                        </Label>
                        <div className="relative">
                          <Input
                            type="number"
                            step="0.01"
                            value={rule.amount}
                            onChange={(e) => handleUpdateSurchargeRule(rule.id, 'amount', e.target.value)}
                            placeholder="75"
                            className="h-8.5 text-xs bg-white dark:bg-[#2D2B2C] font-black rounded-xl border-slate-200 dark:border-slate-800 pr-12 focus-visible:ring-1 focus-visible:ring-[#FA634E]"
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 pointer-events-none">
                            {cur()}
                          </span>
                        </div>
                      </div>

                      <div className="sm:col-span-3 space-y-1">
                        <Label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          Unit / Frequency
                        </Label>
                        <Select
                          value={rule.unit}
                          onValueChange={(val) => handleUpdateSurchargeRule(rule.id, 'unit', val)}
                        >
                          <SelectTrigger className="h-8.5 text-xs bg-white dark:bg-[#2D2B2C] font-bold border-slate-200 dark:border-slate-800 rounded-xl">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="z-[9999]">
                            <SelectItem value="Per Delivery" className="text-xs font-semibold">Per Delivery</SelectItem>
                            <SelectItem value="Per Person" className="text-xs font-semibold">Per Person</SelectItem>
                            <SelectItem value="Per Trip" className="text-xs font-semibold">Per Trip</SelectItem>
                            <SelectItem value="Fixed" className="text-xs font-semibold">Fixed Fee</SelectItem>
                            <SelectItem value="Per Hour" className="text-xs font-semibold">Per Hour</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="sm:col-span-1 flex justify-end pt-2 sm:pt-4">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveSurchargeRule(rule.id)}
                          className="h-8.5 w-8.5 p-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl cursor-pointer"
                          title="Remove surcharge"
                        >
                          <X size={15} />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

              </CardContent>
            </Card>

          </div>

        </div>

      </form>

      <QuotationReviewDialog
        open={isPreviewOpen}
        onOpenChange={setIsPreviewOpen}
        customerId={customerId}
        customerName={selectedCustomerObj?.name || ''}
        operationType={operationType}
        validFrom={validFrom}
        validTo={validTo}
        lineItems={allLines}
        surchargeRules={surchargeRules}
        locationNames={locationNameMap}
        editingId={isEdit ? id : undefined}
        saving={saveMutation.isPending}
        onSave={() => void saveOrAsk()}
      />
      <PriceClashDialog clashes={clashes} onBack={() => setClashing([])}
        onSave={(keep) => { setClashing([]); saveMutation.mutate(new Map(clashing.filter((c) => !keep.has(c.lineId)).map((c) => [c.lineId, c.oldId]))); }} />

      {/* Official MERCON Commercial Quotation Printable Document Modal */}
      <QuotationPrintModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        customerName={selectedCustomerObj?.name || 'Valued Customer'}
        customerAddress={(selectedCustomerObj as any)?.address || (selectedCustomerObj as any)?.city || 'Riyadh, Saudi Arabia'}
        attnName={(selectedCustomerObj as any)?.contact_person || (selectedCustomerObj as any)?.contact_phone || 'Procurement Department'}
        quoteNo={quotationRefId}
        validFromDate={validFrom ? new Date(validFrom).toLocaleDateString('en-GB') : new Date().toLocaleDateString('en-GB')}
        validToDate={validTo ? new Date(validTo).toLocaleDateString('en-GB') : '30/04/2026'}
        lineItems={printLineItems}
        surchargeRules={surchargeRules.map((s) => ({ name: s.name, amount: Number(s.amount) || 0, unit: s.unit }))}
      />
    </DashboardLayout>
  );
}
