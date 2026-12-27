import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ClipboardPaste, Copy, Loader2, Percent, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';

import { TaxonomySelect } from '@/components/common/TaxonomySelect';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { appCurrency } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { locationService } from '@/services/locationService';
import { quotationService, type CreateQuotationPayload, type Quotation } from '@/services/quotationService';
import { getAllTaxonomyOptions, normalizeCode } from '@/utils/taxonomyRegistry';
import { RouteTTBoxes, saveTypedTT, useSavedTT } from '@/components/transit/RouteTTBoxes';
import LocationCombobox from './LocationCombobox';
import { TripsAMonth } from './TripsAMonth';
import { PriceClashDialog } from './PriceClashDialog';
import {
  blankRoute, buildPriceRows, changeAllPrices, classOf, dropSaved, editId, emptyDraft, mergePasted, newId, parseAmount, pastedAmounts, pastedRoutes,
  payOf, planSave, quotationOffLabel, rateOf, replaceInstead, routeCellId, routesOf, routeTouched, rowInDraft, sortClasses, tripsId, tripsOf, ttPlaces, typeId,
  type Draft, type Field, type NewRoute, type PlanItem, type QuotationSort, type RouteStart,
} from './priceTable';

const money = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 2 });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* What was typed survives leaving the page (sidebar, back, refresh) until it is saved or discarded. */
const storeKey = (customerId: string) => `mercon-price-draft:${customerId}`;
const readDraft = (customerId: string): Draft | null => {
  try {
    const d = JSON.parse(sessionStorage.getItem(storeKey(customerId)) || 'null');
    return d && typeof d.cells === 'object' && Array.isArray(d.routes) ? d : null;
  } catch { return null; }
};
const writeDraft = (customerId: string, d: Draft) => {
  try {
    if (Object.keys(d.cells).length || d.routes.length) sessionStorage.setItem(storeKey(customerId), JSON.stringify(d));
    else sessionStorage.removeItem(storeKey(customerId));
  } catch { /* private window: the draft just isn't kept */ }
};
export const hasPriceDraft = (customerId: string) => readDraft(customerId) !== null;

/**
 * The price table of one customer: every price is a box to type in, an empty box adds that truck to
 * the route, "Add route" adds a row, a block copied from Excel fills it — and one Save does it all.
 */
export function QuotationPriceEditor({ customerId, quotations, visible, vehicleClass, routeStart, sort, focus, startNew, others, renderTT, onFullForm, onDelete, onClose }: {
  customerId: string;
  /** All of the customer's quotations — not the filtered ones, so an empty box really is empty. */
  quotations: Quotation[];
  /** The ones the page's filters leave; null = no filter. Routes with something typed stay in view. */
  visible?: Quotation[] | null;
  /** The truck size picked in the filters: the only price column. */
  vehicleClass?: string | null;
  /** What a new route starts as, from the filters: Monthly picked = everything added is monthly. */
  routeStart: RouteStart;
  sort: QuotationSort;
  /** The empty box that was clicked to get here. */
  focus?: { rowKey: string; vehicleClass: string } | null;
  /** Opened by "New quotation": an empty route is waiting. */
  startNew?: boolean;
  /** The other customers, to copy prices from. */
  others: Array<{ id: string; name: string; quotations: Quotation[] }>;
  /** The route's transit time, set there and then (it is not one of the prices Save writes). */
  renderTT?: (quotations: Quotation[]) => ReactNode;
  /** The form with validity dates, extra charges and return stops. */
  onFullForm: () => void;
  onDelete: (q: Quotation) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => {
    const d = readDraft(customerId) ?? emptyDraft();
    return startNew || (!quotations.length && !d.routes.length) ? { ...d, routes: [...d.routes, blankRoute(routeStart)] } : d;
  });
  const [extraClasses, setExtraClasses] = useState<string[]>([]);
  // On from the start: hidden behind the tick, nobody found it (owner, 23 Dec: "where is driver pay").
  const [showPay, setShowPay] = useState(true);
  const [checked, setChecked] = useState(false);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [clashing, setClashing] = useState<PlanItem[]>([]);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [percent, setPercent] = useState('5');
  const [roundTo, setRoundTo] = useState(10);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyFrom, setCopyFrom] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [pasteError, setPasteError] = useState('');
  const tableRef = useRef<HTMLTableElement>(null);
  const saving = progress !== null;

  const { data: placesRes } = useQuery({
    queryKey: ['locations', customerId],
    queryFn: () => locationService.getAll({ customerId, active_only: true }),
  });
  const places = placesRes?.data ?? [];
  const savedTT = useSavedTT(customerId);

  const { rows, classes: usedClasses } = useMemo(() => buildPriceRows(quotations, sort), [quotations, sort]);
  const lineTypes = useMemo(() => getAllTaxonomyOptions('LINE_TYPE').filter((o) => o.isActive), []);
  const known = useMemo(() => getAllTaxonomyOptions('VEHICLE_CLASS').filter((o) => o.isActive).map((o) => normalizeCode(o.code)), []);
  const onlyClass = vehicleClass ? normalizeCode(vehicleClass) : '';
  const classes = useMemo(() => sortClasses([
    ...(onlyClass ? [onlyClass] : usedClasses.length ? usedClasses : known),
    // A price being changed keeps its column, whatever the filter.
    ...quotations.filter((q) => editId('rate', q.id) in draft.cells || editId('pay', q.id) in draft.cells).map(classOf),
    ...extraClasses,
    ...draft.routes.flatMap((r) => Object.keys(r.prices)),
    ...Object.keys(draft.cells).flatMap((k) => { const m = k.match(/^(?:rate|pay)\+.*\+([^+]+)$/); return m ? [m[1]] : []; }),
  ]), [onlyClass, usedClasses, known, extraClasses, draft, quotations]);
  const shown = useMemo(() => {
    if (!visible) return rows;
    const ids = new Set(visible.map((q) => q.id));
    return rows.filter((r) => [...r.cells.values()].some((list) => list.some((q) => ids.has(q.id))) || rowInDraft(r, draft.cells));
  }, [rows, visible, draft.cells]);
  const filtered = !!visible;
  /** The prices "Change all" goes over: only the ones the filters leave. */
  const raiseRows = useMemo(() => (visible ? buildPriceRows(visible, sort).rows : rows), [visible, rows, sort]);

  // The filter picked after "New quotation": rows still empty follow it, typed ones stay as they are.
  const { lineType: startType, monthly: startMonthly } = routeStart;
  const firstStart = useRef(true);
  useEffect(() => {
    if (firstStart.current) { firstStart.current = false; return; }
    setDraft((d) => ({ ...d, routes: d.routes.map((r) => (routeTouched(r) ? r : { ...r, lineType: startType, monthly: startMonthly })) }));
  }, [startType, startMonthly]);

  const plan = useMemo(() => planSave({ rows, draft, all: quotations, customerId, currency: appCurrency() }), [rows, draft, quotations, customerId]);
  const errorCount = Object.keys(plan.errors).length;
  const dirty = plan.items.length > 0 || errorCount > 0;
  const errorOf = (id: string) => failed[id] ?? (checked ? plan.errors[id] : undefined);

  useEffect(() => writeDraft(customerId, dirty ? draft : emptyDraft()), [customerId, draft, dirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    if (startNew) [...(tableRef.current?.querySelectorAll('[data-testid="new-route"]') ?? [])].pop()?.scrollIntoView?.({ block: 'center' });
    if (!focus) return;
    const el = [...(tableRef.current?.querySelectorAll<HTMLInputElement>('input[data-box]') ?? [])].find((i) => i.dataset.box === newId('rate', focus.rowKey, focus.vehicleClass));
    el?.focus();
    el?.scrollIntoView?.({ block: 'center' });
  }, []);

  /** The new row goes under the last one and comes into view, from either Add route button. */
  const [added, setAdded] = useState(0);
  const addRoute = () => { setDraft((d) => ({ ...d, routes: [...d.routes, blankRoute(routeStart)] })); setAdded((n) => n + 1); };
  useEffect(() => {
    if (added) [...(tableRef.current?.querySelectorAll('[data-testid="new-route"]') ?? [])].pop()?.scrollIntoView?.({ block: 'center' });
  }, [added]);

  const touch = (id: string) => setFailed((p) => { if (!(id in p)) return p; const { [id]: _, ...rest } = p; return rest; });
  /** `saved`: the stored amount; typing it back (or emptying a new box) is no change. */
  const setCell = (id: string, value: string, saved?: number | null) => {
    touch(id);
    setDraft((d) => {
      const { [id]: _, ...rest } = d.cells;
      const same = saved === undefined ? !value.trim() : parseAmount(value) === saved && !(saved === null && value);
      return { ...d, cells: same ? rest : { ...rest, [id]: value } };
    });
  };
  const patchRoute = (id: string, patch: Partial<NewRoute> | ((r: NewRoute) => Partial<NewRoute>)) =>
    setDraft((d) => ({ ...d, routes: d.routes.map((r) => (r.id === id ? { ...r, ...(typeof patch === 'function' ? patch(r) : patch) } : r)) }));
  const setRoutePrice = (id: string, vc: string, f: Field, value: string) => {
    touch(routeCellId(f, id, vc));
    patchRoute(id, (r) => ({ prices: { ...r.prices, [vc]: { ...r.prices[vc], [f]: value } } }));
  };
  const pickPlace = (routeId: string, index: number, id: string, name: string) => setDraft((d) => {
    const text = d.routes.find((r) => r.id === routeId)?.places[index]?.text;
    return {
      ...d,
      routes: d.routes.map((r) => ({
        ...r,
        // The same unrecognised name on other pasted rows is the same place.
        places: r.places.map((p, i) => ((r.id === routeId && i === index) || (text && !p.id && p.text === text) ? { id, name } : p)),
      })),
    };
  });

  /** Driver pay belongs to a price: a truck without one shows a single empty box, so six truck sizes stay readable. */
  const fieldsOf = (rate?: string, pay?: string): Field[] => (showPay && ((rate ?? '').trim() || (pay ?? '').trim()) ? ['rate', 'pay'] : ['rate']);

  /** Enter / ↑ ↓ move within the column, like a spreadsheet. */
  const onKey = (e: KeyboardEvent<HTMLInputElement>, undo: () => void) => {
    if (e.key === 'Escape') { undo(); return; }
    const step = e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    const col = e.currentTarget.dataset.col;
    const list = [...(tableRef.current?.querySelectorAll<HTMLInputElement>('input[data-box]') ?? [])].filter((i) => i.dataset.col === col);
    const next = list[list.indexOf(e.currentTarget) + step];
    next?.focus();
    next?.select();
  };

  const typeOf = (r: (typeof rows)[number]) => { const q = [...r.cells.values()][0][0]; return normalizeCode(q.line_type || q.rate_category) || 'SINGLE_TRIP'; };

  const readRoutes = (text: string): boolean => {
    const read = pastedRoutes(text, known);
    if ('error' in read) { setPasteError(read.error); return false; }
    const merged = mergePasted(draft, read.routes.map((r) => ({ ...routeStart, ...r })), rows, places);
    setDraft(merged.draft);
    setExtraClasses((p) => [...new Set([...p, ...read.classes])]);
    const parts = [
      merged.added ? `${plural(merged.added, 'new route')}` : '',
      merged.changed ? `${plural(merged.changed, 'price')} filled in on routes you have` : '',
      merged.twoRates ? `${merged.twoRates} left alone (that truck has two rates — delete one first)` : '',
      read.skipped ? `${plural(read.skipped, 'row')} without a route or price skipped` : '',
    ].filter(Boolean);
    toast.success(parts.length ? `${parts.join(' · ')}. Check, then Save.` : 'Nothing new: these prices are already there');
    return true;
  };

  /** Copied price cells fill right and down from the box; a whole rate sheet adds its routes. */
  const onPaste = (e: ClipboardEvent<HTMLInputElement>, rowIndex: number, classIndex: number, field: Field) => {
    const text = e.clipboardData.getData('text/plain').replace(/[\r\n]+$/, '');
    if (!/[\t\n]/.test(text)) return;
    e.preventDefault();
    const amounts = pastedAmounts(text);
    if (!amounts) {
      if (!readRoutes(text)) { setPasteText(text); setPasteOpen(true); }
      return;
    }
    let left = 0;
    setDraft((d) => {
      left = 0;
      const cells = { ...d.cells };
      const routes = d.routes.map((r) => ({ ...r, prices: { ...r.prices } }));
      amounts.forEach((line, dy) => line.forEach((value, dx) => {
        if (parseAmount(value) == null) return;
        const vc = classes[classIndex + dx];
        const row = shown[rowIndex + dy];
        const route = routes[rowIndex + dy - shown.length];
        if (!vc || vc === 'Other' || (!row && !route)) { left++; return; }
        if (!row) { route.prices[vc] = { ...route.prices[vc], [field]: value }; return; }
        const list = row.cells.get(vc) ?? [];
        if (list.length > 1) { left++; return; }
        const id = list.length ? editId(field, list[0].id) : newId(field, row.key, vc);
        if (list.length && parseAmount(value) === (field === 'rate' ? rateOf(list[0]) : payOf(list[0]))) delete cells[id];
        else cells[id] = value;
      }));
      if (left) queueMicrotask(() => toast.warning(`${plural(left, 'pasted price')} had no box to go in`));
      return { cells, routes };
    });
  };

  const run = async (planned: PlanItem[]) => {
    let items = planned;
    setClashing([]);
    setFailed({});
    const saved: PlanItem[] = [];
    const unsaved: PlanItem[] = [];
    const errors: Record<string, string> = {};
    const fail = (item: PlanItem, why: string) => { errors[item.boxes[0]] = why; unsaved.push(item); };
    // Places copied from another customer are saved for this one first, once each, with their pin.
    const made = new Map<string, Promise<string>>();
    const placeId = (name: string, copy: { lat: number | null; lng: number | null }) => {
      const key = name.trim().toLowerCase();
      if (!made.has(key)) made.set(key, locationService.create({ customerId, name, ...(copy.lat != null && copy.lng != null ? copy : {}) }).then((l) => l.id));
      return made.get(key)!;
    };
    // New trucks on a route before its trip type changes: the boxes belong to the route as it is now.
    items = [...items.filter((i) => i.kind === 'create'), ...items.filter((i) => i.kind !== 'create')];
    // One at a time: a dropped connection leaves the rest typed in, not half-known.
    for (const [i, item] of items.entries()) {
      setProgress({ done: i, of: items.length });
      if (item.payload.line_type && item.kind === 'update' && unsaved.some((u) => u.rowKey === item.rowKey && u.kind === 'create')) { fail(item, 'Not saved yet'); continue; }
      try {
        const route = item.kind === 'create' && item.routeId ? draft.routes.find((r) => r.id === item.routeId) : undefined;
        if (route && item.payload.stops) {
          item.payload = { ...item.payload, stops: await Promise.all(item.payload.stops.map(async (s, x) => {
            const copy = route.places[x]?.copy;
            return !s.locationId && copy ? { ...s, locationId: await placeId(route.places[x].name, copy) } : s;
          })) };
        }
        if (item.kind === 'update') await quotationService.update(item.quotationId!, item.payload);
        else await quotationService.create(item.payload as CreateQuotationPayload);
        saved.push(item);
      } catch (err: any) {
        fail(item, err?.response?.data?.error?.message || 'Not saved — check the connection and save again');
      }
    }
    // The TT of each new route that got a price; it stays typed with the prices that didn't save.
    const noTT: string[] = [];
    for (const route of draft.routes.filter((r) => saved.some((i) => i.routeId === r.id))) {
      const lane = ttPlaces(route);
      try { await saveTypedTT(customerId, savedTT ?? [], lane, route); } catch { noTT.push(`${lane.from} → ${lane.to}`); }
    }
    if (noTT.length) toast.error(`TT not saved for ${noTT.join(', ')}. Set it with + TT under the route.`);
    // Fresh prices first, so a saved box shows its new price and never the old one.
    await queryClient.invalidateQueries({ queryKey: ['quotations'], refetchType: 'all' });
    for (const key of ['transit', 'locations', 'rate-cards', 'quotations-select', 'quotations-select-all', 'quotations-all', 'quotation-lookup', 'quotation']) {
      queryClient.invalidateQueries({ queryKey: [key], refetchType: 'all' });
    }
    setDraft((d) => dropSaved(d, saved, unsaved));
    setFailed(errors);
    setProgress(null);
    const bad = unsaved.length;
    if (bad) toast.error(`${saved.length} saved · ${bad} not saved. The ones in red are still here — save again.`);
    else {
      setChecked(false);
      toast.success(`${plural(saved.length, 'price')} saved`);
    }
  };

  const save = () => {
    if (saving) return;
    if (errorCount) {
      setChecked(true);
      toast.error(errorCount === 1 ? Object.values(plan.errors)[0] : `Fix the ${errorCount} boxes in red first`);
      return;
    }
    if (!plan.items.length) return;
    const clash = plan.items.filter((i) => i.clash?.length);
    if (clash.length) setClashing(clash);
    else void run(plan.items);
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onDown = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveRef.current(); }
    };
    window.addEventListener('keydown', onDown);
    return () => window.removeEventListener('keydown', onDown);
  }, []);
  const raiseOk = percent.trim() !== '' && Number(percent) !== 0 && Number(percent) > -100 && Number(percent) <= 500;
  const clashes = useMemo(() => clashing.map((i) => ({ id: i.boxes[0], label: i.label, oldRates: i.clash!.map(rateOf), newRate: Number(i.payload.rate) })), [clashing]);

  const box = ({ id, field, value, saved, label, rowIndex, classIndex, onChange, undo, placeholder }: {
    id: string; field: Field; value: string; saved?: number | null; label: string; rowIndex: number; classIndex: number;
    onChange: (v: string) => void; undo: () => void; placeholder?: string;
  }) => {
    const error = errorOf(id);
    const changed = id in draft.cells || (id.includes('@') && !!value.trim());
    return (
      <div key={id} className="relative flex flex-col items-end">
        {field === 'pay' && <span aria-hidden className="pointer-events-none absolute left-2 top-0 text-[10px] font-semibold leading-7 text-slate-500">Pay</span>}
        <input
          data-box={id} data-col={`${field}:${classes[classIndex]}`} inputMode="decimal" autoComplete="off" disabled={saving}
          aria-label={label} aria-invalid={!!error} title={error} placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => onKey(e, undo)}
          onPaste={(e) => onPaste(e, rowIndex, classIndex, field)}
          className={cn(
            'w-20 rounded-md border bg-white pr-2 text-right font-mono tabular-nums outline-none placeholder:font-sans placeholder:text-slate-300 focus:border-[#FA634E] focus:ring-2 focus:ring-[#FA634E]/20 dark:bg-slate-900 dark:placeholder:text-slate-600',
            field === 'rate' ? 'h-8 pl-2 text-xs font-bold text-[#3E3C3D] dark:text-slate-100' : 'h-7 pl-8 text-[11px] font-semibold text-slate-700 dark:text-slate-300',
            error ? 'border-rose-400 bg-rose-50 dark:bg-rose-950/30' : changed ? 'border-emerald-500/70 bg-emerald-50 dark:bg-emerald-950/30' : 'border-slate-200 dark:border-slate-700',
          )}
        />
        {error ? <span className="mt-0.5 max-w-20 text-right text-[10px] leading-tight text-rose-600">{error}</span>
          : changed && saved !== undefined ? <span className="mt-0.5 text-[10px] tabular-nums text-slate-500">was {saved === null ? '—' : money(saved)}</span> : null}
      </div>
    );
  };

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
        <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs font-semibold" disabled={saving}
          onClick={addRoute}>
          <Plus className="h-3.5 w-3.5" /> Add route
        </Button>
        <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs font-semibold" disabled={saving}
          onClick={() => { setPasteText(''); setPasteError(''); setPasteOpen(true); }}>
          <ClipboardPaste className="h-3.5 w-3.5" /> Paste from Excel
        </Button>
        <div className="w-40">
          <TaxonomySelect category="VEHICLE_CLASS" value="" allowClear={false} placeholder="+ Truck size" size="sm" disabled={saving}
            onValueChange={(v) => { const vc = normalizeCode(v); if (vc) setExtraClasses((p) => [...new Set([...p, vc])]); }} />
        </div>
        {raiseRows.length > 0 && (
          <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs font-semibold" disabled={saving} onClick={() => setRaiseOpen(true)}>
            <Percent className="h-3.5 w-3.5" /> {filtered ? 'Change shown' : 'Change all'}
          </Button>
        )}
        {others.some((o) => o.quotations.length) && (
          <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs font-semibold" disabled={saving} onClick={() => { setCopyFrom(''); setCopyOpen(true); }}>
            <Copy className="h-3.5 w-3.5" /> Copy from customer
          </Button>
        )}
        <label className="flex h-8 cursor-pointer items-center gap-1.5 px-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <input type="checkbox" checked={showPay} onChange={(e) => setShowPay(e.target.checked)} className="accent-[#FA634E]" /> Driver pay
        </label>
        <button type="button" disabled={saving} onClick={onFullForm} className="px-1 text-xs font-semibold text-slate-500 underline-offset-2 hover:text-[#C43D29] hover:underline">
          Dates or extra charges? Full form
        </button>
      </div>

      <div className="flex-1 overflow-x-auto">
        <table ref={tableRef} className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/50 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/20">
              <th className="min-w-56 px-4 py-2.5">Route</th>
              {classes.map((c) => <th key={c} className="whitespace-nowrap px-2 py-2.5 text-right">{c}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {shown.map((r, rowIndex) => (
              <tr key={r.key} className="align-top">
                <td className="px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-1 font-semibold text-[#3E3C3D] dark:text-slate-100">
                    {r.names.map((n, i) => (
                      <span key={i} className="inline-flex items-center gap-1">{i > 0 && <ArrowRight className="h-3 w-3 text-slate-400" />}{n}</span>
                    ))}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                    {r.monthly ? 'Monthly' : 'Per trip'} ·
                    <select aria-label={`Trip type, ${r.names.join(' to ')}`} disabled={saving}
                      value={draft.cells[typeId(r.key)] ?? typeOf(r)}
                      onChange={(e) => { const v = e.target.value; touch(typeId(r.key)); setDraft((d) => { const { [typeId(r.key)]: _, ...rest } = d.cells; return { ...d, cells: v === typeOf(r) ? rest : { ...rest, [typeId(r.key)]: v } }; }); }}
                      className={cn('h-6 cursor-pointer rounded-md border bg-transparent px-1 text-[11px] font-semibold outline-none hover:border-slate-300 focus:border-[#FA634E]',
                        errorOf(typeId(r.key)) ? 'border-rose-400 text-rose-600' : typeId(r.key) in draft.cells ? 'border-emerald-500/70 bg-emerald-50 dark:bg-emerald-950/30' : 'border-slate-200 dark:border-slate-700')}>
                      {!lineTypes.some((o) => normalizeCode(o.code) === typeOf(r)) && <option value={typeOf(r)}>{r.lineType}</option>}
                      {lineTypes.map((o) => <option key={o.code} value={normalizeCode(o.code)}>{o.label}</option>)}
                    </select>
                    {r.monthly && (() => {
                      const id = tripsId(r.key);
                      const saved = tripsOf([...r.cells.values()].flat());
                      return (
                        <TripsAMonth label={r.names.join(' to ')} disabled={saving} mixed={saved === 'mixed' && !(id in draft.cells)} changed={id in draft.cells} error={plan.errors[id] ?? errorOf(id)}
                          value={draft.cells[id] ?? (typeof saved === 'number' ? String(saved) : '')}
                          onChange={(v) => { touch(id); setDraft((d) => {
                            const { [id]: _, ...rest } = d.cells;
                            // 30 is what an empty number means.
                            const same = saved !== 'mixed' && (parseAmount(v) ?? 30) === (saved ?? 30);
                            return { ...d, cells: same ? rest : { ...rest, [id]: v } };
                          }); }} />
                      );
                    })()}
                  </div>
                  {renderTT?.([...r.cells.values()].flat())}
                  {errorOf(typeId(r.key)) && <p className="mt-0.5 text-[11px] text-rose-600">{errorOf(typeId(r.key))}</p>}
                </td>
                {classes.map((vc, classIndex) => {
                  const list = r.cells.get(vc) ?? [];
                  const where = `${r.names.join(' to ')}, ${vc}`;
                  return (
                    <td key={vc} className="px-2 py-2">
                      <div className="flex flex-col items-end gap-1.5">
                        {list.length > 1 && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">{list.length} rates</span>}
                        {list.map((q) => {
                          const off = quotationOffLabel(q);
                          const rId = editId('rate', q.id);
                          const pId = editId('pay', q.id);
                          const pay = payOf(q);
                          return (
                            <div key={q.id} className="flex items-start gap-1">
                              {list.length > 1 && (
                                <button type="button" onClick={() => onDelete(q)} disabled={saving} aria-label={`Delete rate ${money(rateOf(q))}`} title={`Delete ${money(rateOf(q))}`}
                                  className="mt-1.5 rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
                              )}
                              <div className="flex flex-col items-end gap-1">
                                {box({ id: rId, field: 'rate', value: draft.cells[rId] ?? String(rateOf(q)), saved: rateOf(q), label: `Price, ${where}`, rowIndex, classIndex, onChange: (v) => setCell(rId, v, rateOf(q)), undo: () => setCell(rId, String(rateOf(q)), rateOf(q)) })}
                                {showPay && box({ id: pId, field: 'pay', value: draft.cells[pId] ?? (pay === null ? '' : String(pay)), saved: pay, label: `Driver pay, ${where}`, placeholder: '—', rowIndex, classIndex, onChange: (v) => setCell(pId, v, pay), undo: () => setCell(pId, pay === null ? '' : String(pay), pay) })}
                                {off && <span className="text-[10px] font-semibold text-slate-500">{off}</span>}
                              </div>
                            </div>
                          );
                        })}
                        {!list.length && vc !== 'Other' && fieldsOf(draft.cells[newId('rate', r.key, vc)], draft.cells[newId('pay', r.key, vc)]).map((f) => {
                          const id = newId(f, r.key, vc);
                          return box({ id, field: f, value: draft.cells[id] ?? '', label: `${f === 'rate' ? 'New price' : 'Driver pay'}, ${where}`, placeholder: f === 'rate' ? '+' : '—', rowIndex, classIndex, onChange: (v) => setCell(id, v), undo: () => setCell(id, '') });
                        })}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}

            {draft.routes.map((r, i) => (
              <tr key={r.id} className="bg-slate-50/60 align-top dark:bg-slate-800/20" data-testid="new-route">
                <td className="px-4 py-2.5">
                  <div className="flex items-start gap-1.5">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      {r.places.map((p, pi) => (
                        <div key={pi} className="flex items-center gap-1">
                          <span className="w-8 shrink-0 text-[10px] font-semibold text-slate-500">{pi === 0 ? 'From' : pi === r.places.length - 1 ? 'To' : 'Stop'}</span>
                          <div className="min-w-0 flex-1">
                            <LocationCombobox customerId={customerId} value={p.id} disabled={saving}
                              placeholder={p.copy ? p.name : p.text ? `“${p.text}” — pick the place` : 'Pick a place'}
                              hasError={!p.id && !p.copy && (!!p.text || !!errorOf(`places@${r.id}`))}
                              onChange={(id, loc) => pickPlace(r.id, pi, id, loc?.name ?? '')} />
                          </div>
                          {r.places.length > 2 && pi > 0 && pi < r.places.length - 1 && (
                            <button type="button" aria-label="Remove stop" disabled={saving} onClick={() => patchRoute(r.id, { places: r.places.filter((_, x) => x !== pi) })} className="p-1 text-slate-400 hover:text-rose-600"><X className="h-3.5 w-3.5" /></button>
                          )}
                        </div>
                      ))}
                      <div className="flex flex-wrap items-center gap-1.5 pl-9">
                        <select value={r.monthly ? 'm' : 't'} disabled={saving} onChange={(e) => patchRoute(r.id, { monthly: e.target.value === 'm' })} aria-label="Per trip or monthly"
                          className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                          <option value="t">Per trip</option>
                          <option value="m">Monthly</option>
                        </select>
                        <div className="w-32"><TaxonomySelect category="LINE_TYPE" value={r.lineType} allowClear={false} size="sm" disabled={saving} onValueChange={(v) => patchRoute(r.id, { lineType: v })} /></div>
                        {r.monthly && <TripsAMonth label={`new route ${i + 1}`} disabled={saving} value={r.trips ?? ''} error={plan.errors[tripsId(r.id)]} onChange={(v) => patchRoute(r.id, { trips: v })} />}
                        <button type="button" disabled={saving} onClick={() => patchRoute(r.id, { places: [...r.places.slice(0, -1), { id: '', name: '' }, r.places[r.places.length - 1]] })} className="text-[11px] font-semibold text-slate-500 hover:text-[#C43D29]">+ Stop</button>
                      </div>
                      <div className="pl-9">
                        <RouteTTBoxes customerId={customerId} places={ttPlaces(r)} typed={r} disabled={saving} onChange={(patch) => patchRoute(r.id, patch)} />
                      </div>
                      {(errorOf(`places@${r.id}`) || errorOf(`prices@${r.id}`)) && (
                        <p className="pl-9 text-[11px] text-rose-600">{errorOf(`places@${r.id}`) || errorOf(`prices@${r.id}`)}</p>
                      )}
                    </div>
                    <button type="button" disabled={saving} aria-label="Remove this new route" title="Remove this row" onClick={() => setDraft((d) => ({ ...d, routes: d.routes.filter((x) => x.id !== r.id) }))}
                      className="mt-1 rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </td>
                {classes.map((vc, classIndex) => (
                  <td key={vc} className="px-2 py-2.5">
                    <div className="flex flex-col items-end gap-1.5">
                      {vc !== 'Other' && fieldsOf(r.prices[vc]?.rate, r.prices[vc]?.pay).map((f) => box({
                        id: routeCellId(f, r.id, vc), field: f, value: r.prices[vc]?.[f] ?? '', label: `${f === 'rate' ? 'Price' : 'Driver pay'}, new route ${i + 1}, ${vc}`, placeholder: f === 'rate' ? '+' : '—',
                        rowIndex: shown.length + i, classIndex, onChange: (v) => setRoutePrice(r.id, vc, f, v), undo: () => setRoutePrice(r.id, vc, f, ''),
                      }))}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
            {!shown.length && !draft.routes.length && (
              <tr><td colSpan={classes.length + 1} className="p-8 text-center text-slate-500">{filtered && rows.length ? 'No route matches the filters.' : 'Add a route or paste from Excel.'}</td></tr>
            )}
            {/* Also at the end: with 20 routes the one on top is a long scroll away (customer, 23 Dec). */}
            <tr>
              <td colSpan={classes.length + 1} className="px-4 py-2.5">
                <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs font-semibold" disabled={saving} onClick={addRoute}>
                  <Plus className="h-3.5 w-3.5" /> Add route
                </Button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Buttons on the left: messages and the helper sit bottom right. */}
      <div className="sticky bottom-0 z-10 flex flex-row-reverse flex-wrap items-center justify-end gap-3 border-t border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
        <span className="text-slate-500" aria-live="polite">
          {progress ? `Saving ${progress.done + 1} of ${progress.of}…`
            : dirty ? <span className="font-semibold text-[#3E3C3D] dark:text-slate-100">{plural(plan.items.length, 'price')} to save{errorCount ? ` · ${errorCount} to finish` : ''}</span>
            : 'Click a price to change it, or an empty box to add one. Enter goes down, Esc undoes.'}
        </span>
        <div className="flex flex-row-reverse items-center gap-2">
          {dirty ? (
            <Button size="sm" variant="outline" className="h-8 text-xs" disabled={saving} onClick={() => {
              const before = draft;
              setDraft(emptyDraft()); setFailed({}); setChecked(false);
              toast('Changes discarded', { action: { label: 'Undo', onClick: () => setDraft(before) } });
            }}>Discard</Button>
          ) : (
            <Button size="sm" variant="outline" className="h-8 text-xs" disabled={saving} onClick={onClose}>Done</Button>
          )}
          <Button size="sm" className="h-8 min-w-28 gap-1.5 border-0 bg-[#FA634E] text-xs font-bold text-white hover:bg-[#DF4834]" disabled={!dirty || saving} onClick={save}>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>

      <PriceClashDialog clashes={clashes} onBack={() => setClashing([])}
        onSave={(keep) => void run(plan.items.map((i) => (i.clash?.length && !keep.has(i.boxes[0]) ? replaceInstead(i) : i)))} />

      <Dialog open={raiseOpen} onOpenChange={setRaiseOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-[#3E3C3D] dark:text-slate-100">{filtered ? 'Change the prices shown' : 'Change all prices'}</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">{filtered && 'Only the prices your filters show. '}The new prices go into the table so you can check them. Nothing is saved until you press Save.</DialogDescription>
          </DialogHeader>
          <div className="flex items-end gap-3">
            <label className="flex-1 text-xs font-semibold text-slate-600 dark:text-slate-300">Percent (− to lower)
              <input autoFocus value={percent} onChange={(e) => setPercent(e.target.value)} inputMode="decimal"
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-right font-mono text-sm font-bold outline-none focus:border-[#FA634E] dark:border-slate-700 dark:bg-slate-900" />
            </label>
            <label className="flex-1 text-xs font-semibold text-slate-600 dark:text-slate-300">Round to
              <select value={roundTo} onChange={(e) => setRoundTo(Number(e.target.value))} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900">
                {[1, 5, 10, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setRaiseOpen(false)}>Cancel</Button>
            <Button size="sm" disabled={!raiseOk} className="border-0 bg-[#FA634E] font-bold text-white hover:bg-[#DF4834]" onClick={() => {
              const r = changeAllPrices(draft, raiseRows, Number(percent), roundTo);
              setDraft(r.draft); setRaiseOpen(false);
              toast.success(r.changed ? `${plural(r.changed, 'price')} changed in the table. Check, then Save.` : 'No price changes with that rounding');
            }}>Put in the table</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={copyOpen} onOpenChange={setCopyOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-[#3E3C3D] dark:text-slate-100">Copy prices from a customer</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">Adds the routes and trucks missing here. Prices already here stay as they are. Driver pay and TT are not copied.</DialogDescription>
          </DialogHeader>
          <select autoFocus value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} aria-label="Customer to copy from"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900">
            <option value="">Choose a customer</option>
            {others.filter((o) => o.quotations.length).map((o) => <option key={o.id} value={o.id}>{o.name} ({plural(o.quotations.length, 'price')})</option>)}
          </select>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setCopyOpen(false)}>Cancel</Button>
            <Button size="sm" disabled={!copyFrom} className="border-0 bg-[#FA634E] font-bold text-white hover:bg-[#DF4834]" onClick={() => {
              const { routes, skipped } = routesOf(others.find((o) => o.id === copyFrom)?.quotations ?? []);
              const m = mergePasted(draft, routes, rows, places, true);
              setDraft(m.draft); setCopyOpen(false);
              const parts = [m.added ? plural(m.added, 'new route') : '', m.changed ? `${plural(m.changed, 'price')} added on routes you have` : '', skipped ? `${plural(skipped, 'route')} with its own return stops left out` : ''].filter(Boolean);
              toast.success(m.added || m.changed ? `${parts.join(' · ')}. Check, then Save.` : ['Nothing new to copy', ...parts].join(' · '));
            }}>Put in the table</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-[#3E3C3D] dark:text-slate-100">Paste from Excel</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              In Excel, select the routes and prices together with the heading row (5 TON, 10 TON…), copy, and paste here. Nothing is saved until you press Save.
            </DialogDescription>
          </DialogHeader>
          <textarea autoFocus value={pasteText} onChange={(e) => { setPasteText(e.target.value); setPasteError(''); }} rows={9} aria-label="Paste here"
            placeholder={'Route\t5 TON\t10 TON\nRiyadh → Dammam\t900\t1200\nRiyadh → Jeddah\t1800\t2400'}
            className="w-full rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs outline-none focus:border-[#FA634E] dark:border-slate-700 dark:bg-slate-900" />
          {pasteError && <p className="text-xs text-rose-600">{pasteError}</p>}
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setPasteOpen(false)}>Cancel</Button>
            <Button size="sm" disabled={!pasteText.trim()} className="border-0 bg-[#FA634E] font-bold text-white hover:bg-[#DF4834]"
              onClick={() => { if (readRoutes(pasteText)) setPasteOpen(false); }}>Put in the table</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
