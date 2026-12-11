import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertCircle, ArrowDown, ArrowLeft, ArrowUp, CalendarDays, Copy, EyeOff, Hash, Layers, List, ListChecks, MoreHorizontal,
  Pencil, Plus, Power, Receipt, Search, Sparkles, ToggleLeft, Trash2, Type as TypeIcon, X,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import {
  FIELD_TYPE_LABEL,
  serviceCatalogueService as api,
  type CatalogueService,
  type CatalogueType,
  type FieldType,
  type TypePayload,
} from '@/services/serviceCatalogueService';
import type { JobOrderService } from '@/services/jobOrderService';
import { ServiceBadge, SERVICE_META, apiError, sar } from './orderUi';
import { cur } from '@/lib/currency';

const KINDS: JobOrderService[] = ['Transport', 'Equipment', 'Manpower'];
const KIND_HELP: Record<JobOrderService, string> = {
  Transport: 'Run as trips: drivers, trucks, stops',
  Equipment: 'Machines started and finished on site',
  Manpower: 'Crews started and finished on site',
};
const FIELD_ICON: Record<FieldType, typeof Hash> = { text: TypeIcon, number: Hash, select: List, yesno: ToggleLeft, date: CalendarDays };
const FIELD_HELP: Record<FieldType, string> = {
  text: 'Free text',
  number: 'A number, with a unit if you like',
  select: 'Pick one from a list',
  yesno: 'A tick box',
  date: 'A day',
};

const card = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900';
const labelCls = 'text-[11px] font-semibold text-slate-500 dark:text-slate-400';
const selectCls = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

// ─── Editor draft ─────────────────────────────────────────────────────────────

interface QuestionDraft {
  uid: string;
  key?: string;
  label: string;
  type: FieldType;
  options: string[];
  /** The choice being typed, not yet a chip. */
  optionInput: string;
  unit: string;
  required: boolean;
  hint: string;
  on_invoice: boolean;
}
interface TypeDraft {
  id?: string;
  name: string;
  description: string;
  rate_unit: '' | 'Hour' | 'Day' | 'Job';
  planned_units: string;
  unit_price: string;
  unit_cost: string;
  is_active: boolean;
  questions: QuestionDraft[];
}

let uidSeq = 0;
const uid = () => `q${++uidSeq}`;
const num = (v: string) => (v.trim() === '' || isNaN(Number(v)) ? null : Number(v));

const toDraft = (t?: CatalogueType): TypeDraft => ({
  id: t?.id,
  name: t?.name ?? '',
  description: t?.description ?? '',
  rate_unit: (t?.rate_unit && t.rate_unit !== 'Trip' ? t.rate_unit : '') as TypeDraft['rate_unit'],
  planned_units: t?.planned_units != null ? String(t.planned_units) : '',
  unit_price: t?.unit_price != null ? String(t.unit_price) : '',
  unit_cost: t?.unit_cost != null ? String(t.unit_cost) : '',
  is_active: t?.is_active ?? true,
  questions: (t?.fields ?? []).map((f) => ({
    uid: uid(), key: f.key, label: f.label, type: f.type, options: f.options ?? [], optionInput: '',
    unit: f.unit ?? '', required: f.required, hint: f.hint ?? '', on_invoice: f.on_invoice !== false,
  })),
});
const newQuestion = (type: FieldType): QuestionDraft => ({ uid: uid(), label: '', type, options: [], optionInput: '', unit: '', required: false, hint: '', on_invoice: true });

/** Choices typed but not yet turned into chips still count. */
const choicesOf = (q: QuestionDraft) => [...new Set([...q.options, ...q.optionInput.split(',').map((o) => o.trim()).filter(Boolean)])];

/** Comparable form of a draft (uids and half-typed choices don't make it "changed"). */
const fingerprint = (d: TypeDraft) => JSON.stringify({ ...d, questions: d.questions.map((q) => ({ ...q, uid: undefined, optionInput: undefined, options: choicesOf(q) })) });

function draftProblems(d: TypeDraft): { name?: string; questions: Record<string, string> } {
  const out: { name?: string; questions: Record<string, string> } = { questions: {} };
  if (!d.name.trim()) out.name = 'Name the type';
  const seen = new Map<string, string>();
  for (const q of d.questions) {
    const label = q.label.trim().toLowerCase();
    if (!label) out.questions[q.uid] = 'Write the question';
    else if (seen.has(label)) out.questions[q.uid] = 'Another question has the same name';
    else if (q.type === 'select' && choicesOf(q).length === 0) out.questions[q.uid] = 'A dropdown needs at least one choice';
    if (label) seen.set(label, q.uid);
  }
  return out;
}

const toPayload = (d: TypeDraft, kind: JobOrderService): TypePayload => ({
  name: d.name.trim(),
  description: d.description.trim() || null,
  ...(kind !== 'Transport' ? { rate_unit: d.rate_unit || null, planned_units: d.rate_unit && d.rate_unit !== 'Job' ? num(d.planned_units) : null } : {}),
  unit_price: num(d.unit_price),
  unit_cost: num(d.unit_cost),
  is_active: d.is_active,
  fields: d.questions.map((q) => ({
    ...(q.key ? { key: q.key } : {}),
    label: q.label.trim(),
    type: q.type,
    ...(q.type === 'select' ? { options: choicesOf(q) } : {}),
    ...(q.type === 'number' && q.unit.trim() ? { unit: q.unit.trim() } : {}),
    required: q.type === 'yesno' ? false : q.required,
    ...(q.hint.trim() ? { hint: q.hint.trim() } : {}),
    on_invoice: q.on_invoice,
  })),
});

/** The same "Label: value · …" the server writes on invoice lines. */
function answerText(q: { label: string; type: FieldType; unit?: string }, v: string | boolean | undefined): string | null {
  if (v === undefined || v === '' || v === false) return null;
  if (q.type === 'yesno') return `${q.label}: Yes`;
  if (q.type === 'number') return isNaN(Number(v)) ? null : `${q.label}: ${Number(v).toLocaleString('en-US')}${q.unit ? ` ${q.unit}` : ''}`;
  return `${q.label}: ${v}`;
}
const sampleAnswer = (q: QuestionDraft): string | boolean => {
  if (q.type === 'number') return '12';
  if (q.type === 'select') return choicesOf(q)[0] ?? '';
  if (q.type === 'yesno') return true;
  if (q.type === 'date') return new Date().toISOString().slice(0, 10);
  return 'Sample';
};

const pricedPer = (kind: JobOrderService, t: Pick<CatalogueType, 'rate_unit' | 'planned_units'>) =>
  kind === 'Transport' ? 'Per trip'
    : t.rate_unit === 'Job' ? 'Whole job'
      : t.rate_unit ? `Per ${t.rate_unit.toLowerCase()}${t.planned_units ? ` · usually ${t.planned_units}` : ''}`
        : null;

const marginPct = (price: number | null, cost: number | null) => (price && cost != null ? Math.round(((price - cost) / price) * 100) : null);

/** Swap item i with its neighbour, then renumber `sort` 0..n for anything that moved. */
async function reorder<T extends { id: string; sort: number }>(all: T[], ids: string[], save: (id: string, sort: number) => Promise<CatalogueService[]>) {
  const byId = new Map(all.map((x) => [x.id, x]));
  let last: CatalogueService[] | null = null;
  for (let k = 0; k < ids.length; k++) if (byId.get(ids[k])!.sort !== k) last = await save(ids[k], k);
  return last;
}
const swapped = (ids: string[], i: number, dir: -1 | 1) => { const a = [...ids]; [a[i], a[i + dir]] = [a[i + dir], a[i]]; return a; };

// ─── Page ─────────────────────────────────────────────────────────────────────

/** Orders → Service catalogue: what the company sells, its types and the questions each type asks on an order. */
export default function ServiceCataloguePage() {
  const queryClient = useQueryClient();
  const { data: services = [], isLoading } = useQuery({ queryKey: ['service-catalogue', 'all'], queryFn: () => api.list(true) });
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [editor, setEditor] = useState<{ draft: TypeDraft; initial: string } | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; message: string; label: string; go: () => void } | null>(null);

  const run = useMutation({
    mutationFn: async (job: { do: () => Promise<CatalogueService[] | null>; msg: string; after?: (l: CatalogueService[]) => void }) => ({ list: await job.do(), job }),
    onSuccess: ({ list, job }) => {
      if (list) queryClient.setQueryData(['service-catalogue', 'all'], list);
      queryClient.invalidateQueries({ queryKey: ['service-catalogue'] });
      toast.success(job.msg);
      if (list) job.after?.(list);
    },
    onError: (err) => toast.error(apiError(err, 'Could not save')),
  });

  // Search matches a service, any of its types, or any question they ask.
  const q = search.trim().toLowerCase();
  const matchesType = (t: CatalogueType) => !q || t.name.toLowerCase().includes(q) || (t.description ?? '').toLowerCase().includes(q) || t.fields.some((f) => f.label.toLowerCase().includes(q));
  const matchesService = (s: CatalogueService) => !q || s.name.toLowerCase().includes(q) || (s.description ?? '').toLowerCase().includes(q) || s.types.some(matchesType);
  const visible = services.filter(matchesService);

  const service = visible.find((s) => s.id === serviceId) ?? visible[0] ?? null;
  useEffect(() => { if (service && service.id !== serviceId) setServiceId(service.id); }, [service, serviceId]);
  const shownTypes = service ? (q && !service.name.toLowerCase().includes(q) ? service.types.filter(matchesType) : service.types) : [];

  const stats = useMemo(() => {
    const types = services.flatMap((s) => s.types);
    return {
      services: services.length,
      servicesOn: services.filter((s) => s.is_active).length,
      types: types.length,
      typesOn: types.filter((t) => t.is_active).length,
      questions: types.reduce((a, t) => a + t.fields.length, 0),
      used: types.reduce((a, t) => a + t.used_on, 0),
    };
  }, [services]);

  const openEditor = (t?: CatalogueType) => { const d = toDraft(t); setEditor({ draft: d, initial: fingerprint(d) }); };

  const moveService = (s: CatalogueService, dir: -1 | 1) => {
    // Services show grouped by kind: move within the group, keep the rest in place.
    const group = services.filter((x) => x.kind === s.kind).map((x) => x.id);
    const i = group.indexOf(s.id);
    const newGroup = swapped(group, i, dir);
    let g = 0;
    const ids = services.map((x) => (x.kind === s.kind ? newGroup[g++] : x.id));
    run.mutate({ do: () => reorder(services, ids, (id, sort) => api.updateService(id, { sort })), msg: 'Order saved.' });
  };
  const moveType = (svc: CatalogueService, t: CatalogueType, dir: -1 | 1) => {
    const ids = svc.types.map((x) => x.id);
    run.mutate({ do: () => reorder(svc.types, swapped(ids, ids.indexOf(t.id), dir), (id, sort) => api.updateType(id, { sort })), msg: 'Order saved.' });
  };
  const duplicateType = (svc: CatalogueService, t: CatalogueType) => {
    const names = new Set(svc.types.map((x) => x.name.toLowerCase()));
    let name = `${t.name} (copy)`;
    for (let i = 2; names.has(name.toLowerCase()); i++) name = `${t.name} (copy ${i})`;
    run.mutate({
      do: () => api.createType(svc.id, {
        name, description: t.description, rate_unit: t.rate_unit, planned_units: t.planned_units, unit_price: t.unit_price, unit_cost: t.unit_cost,
        is_active: t.is_active, sort: svc.types.length, fields: t.fields.map(({ key: _key, ...f }) => f),
      }),
      msg: `${name} made. Rename it and change what differs.`,
      after: (list) => { const made = list.find((s) => s.id === svc.id)?.types.find((x) => x.name === name); if (made) openEditor(made); },
    });
  };

  return (
    <DashboardLayout active="/orders" title="Service catalogue">
      <div className="px-4 sm:px-6 pb-10 w-full flex flex-col gap-5 animate-fade-in">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            <Link to="/orders" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-brand"><ArrowLeft className="h-3.5 w-3.5" /> Orders</Link>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">Service catalogue</h1>
            <p className="text-sm text-slate-500">What you sell, its types and usual prices, and the questions each type asks on an order.</p>
          </div>
          {services.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input id="catalogue-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search services, types, questions" className="pl-8 pr-8" />
                {search && <button type="button" aria-label="Clear search" onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"><X className="h-4 w-4" /></button>}
              </div>
              <Button className="gap-1.5" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add service</Button>
            </div>
          )}
        </div>

        {services.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="Services" value={stats.services} sub={stats.servicesOn === stats.services ? 'all offered' : `${stats.servicesOn} offered`} />
            <Stat label="Types" value={stats.types} sub={stats.typesOn === stats.types ? 'all offered' : `${stats.typesOn} offered`} />
            <Stat label="Questions" value={stats.questions} sub="asked on orders" />
            <Stat label="Order lines" value={stats.used} sub="made from the catalogue" />
          </div>
        )}

        {isLoading && <div className={cn(card, 'h-64 animate-pulse')} />}

        {!isLoading && services.length === 0 && (
          <div className={cn(card, 'border-dashed p-10 text-center flex flex-col items-center gap-3')}>
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand/10 text-brand"><ListChecks className="h-6 w-6" /></span>
            <p className="text-lg font-bold text-slate-900 dark:text-slate-50">Build your service catalogue</p>
            <p className="text-sm text-slate-500 max-w-lg">List what you sell once: each service has types with usual prices and the questions an order should answer (weight, shift, package type…). Orders then pick from it.</p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <Button className="gap-1.5" disabled={run.isPending} onClick={() => run.mutate({ do: api.starter, msg: 'Usual services added. Change anything you like.' })}><Sparkles className="h-4 w-4" /> Start from the usual list</Button>
              <Button variant="outline" className="gap-1.5" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add my own</Button>
            </div>
            <p className="text-xs text-slate-400">Usual list: Transport, Crane, Forklift, Manpower, Packaging, Loading / unloading.</p>
          </div>
        )}

        {services.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)] gap-5 items-start">
            {/* Services, grouped by kind */}
            <aside className={cn(card, 'p-2 flex flex-col gap-3 lg:sticky lg:top-4')} aria-label="Services">
              {visible.length === 0 && <p className="px-3 py-6 text-center text-sm text-slate-500">Nothing matches “{search}”.</p>}
              {KINDS.map((kind) => {
                const list = visible.filter((s) => s.kind === kind);
                if (!list.length) return null;
                const M = SERVICE_META[kind];
                return (
                  <div key={kind} className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-1.5 px-3 pt-1 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      <span className={cn('h-1.5 w-1.5 rounded-full', M.dot)} />{kind}<span className="ml-auto font-semibold tabular-nums">{list.length}</span>
                    </div>
                    {list.map((s) => {
                      const used = s.types.reduce((a, t) => a + t.used_on, 0);
                      const active = service?.id === s.id;
                      return (
                        <button key={s.id} type="button" onClick={() => setServiceId(s.id)} aria-current={active}
                          className={cn('group flex items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors', active ? 'bg-brand/10 ring-1 ring-brand/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800')}>
                          <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg', M.tile, !s.is_active && 'grayscale opacity-60')}><M.Icon className="h-4 w-4" /></span>
                          <span className="flex-1 min-w-0">
                            <span className={cn('flex items-center gap-1.5 text-sm font-semibold', s.is_active ? 'text-slate-900 dark:text-slate-100' : 'text-slate-500')}>
                              <span className="truncate">{s.name}</span>
                              {!s.is_active && <span className="shrink-0 rounded bg-slate-100 dark:bg-slate-800 px-1 py-px text-[10px] font-bold uppercase text-slate-500">off</span>}
                            </span>
                            <span className="block text-xs text-slate-500 tabular-nums">{s.types.length} type{s.types.length === 1 ? '' : 's'}{used ? ` · used ${used}×` : ''}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
              <Button variant="ghost" size="sm" className="justify-start gap-1.5 text-slate-600" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add a service</Button>
            </aside>

            {service && (
              <section className="flex flex-col gap-4 min-w-0">
                <ServiceHeader
                  key={service.id}
                  service={service}
                  busy={run.isPending}
                  canMove={{ up: services.filter((x) => x.kind === service.kind)[0]?.id !== service.id, down: services.filter((x) => x.kind === service.kind).slice(-1)[0]?.id !== service.id }}
                  onSave={(p, msg) => run.mutate({ do: () => api.updateService(service.id, p), msg })}
                  onMove={(dir) => moveService(service, dir)}
                  onDelete={() => setConfirm({
                    title: `Delete ${service.name}?`,
                    message: `${service.name} and its ${service.types.length} type${service.types.length === 1 ? '' : 's'} will be removed from the catalogue. No order uses them.`,
                    label: 'Delete service',
                    go: () => run.mutate({ do: () => api.deleteService(service.id), msg: `${service.name} deleted.`, after: () => setServiceId(null) }),
                  })}
                />

                <div className={cn(card, 'overflow-hidden')}>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-slate-50">Types <span className="font-semibold text-slate-400 tabular-nums">{service.types.length}</span></h2>
                      <p className="text-xs text-slate-500">Click a type to edit its price and questions.</p>
                    </div>
                    <Button size="sm" className="gap-1.5" onClick={() => openEditor()}><Plus className="h-4 w-4" /> Add type</Button>
                  </div>

                  {service.types.length === 0 ? (
                    <div className="p-8 text-center flex flex-col items-center gap-2">
                      <Layers className="h-7 w-7 text-slate-300" />
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">No types yet</p>
                      <p className="text-xs text-slate-500 max-w-sm">A type is what the customer actually orders, e.g. {service.kind === 'Equipment' ? '“Crane 50 TON”' : service.kind === 'Manpower' ? '“Wooden crating”' : '“Frozen / reefer”'}.</p>
                      <Button size="sm" variant="outline" className="mt-1 gap-1.5" onClick={() => openEditor()}><Plus className="h-4 w-4" /> Add the first type</Button>
                    </div>
                  ) : (
                    <>
                      <div className="hidden md:grid grid-cols-[minmax(0,1.5fr)_130px_150px_minmax(0,1.6fr)_80px_36px] gap-3 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800">
                        <span>Type</span><span>Priced</span><span className="text-right">Price / cost</span><span>Asks on the order</span><span>Used</span><span />
                      </div>
                      {shownTypes.length === 0 && <p className="px-4 py-6 text-center text-sm text-slate-500">No type of {service.name} matches “{search}”.</p>}
                      <ul>
                        {shownTypes.map((t) => {
                          const idx = service.types.findIndex((x) => x.id === t.id);
                          return (
                            <TypeRow key={t.id} kind={service.kind} t={t}
                              onOpen={() => openEditor(t)}
                              menu={
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`More for ${t.name}`} onClick={(e) => e.stopPropagation()}><MoreHorizontal className="h-4 w-4" /></Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-52" onClick={(e) => e.stopPropagation()}>
                                    <DropdownMenuItem onSelect={() => openEditor(t)}><Pencil className="mr-2 h-4 w-4" /> Edit</DropdownMenuItem>
                                    <DropdownMenuItem onSelect={() => duplicateType(service, t)}><Copy className="mr-2 h-4 w-4" /> Duplicate</DropdownMenuItem>
                                    <DropdownMenuItem onSelect={() => run.mutate({ do: () => api.updateType(t.id, { is_active: !t.is_active }), msg: t.is_active ? `${t.name} switched off: not offered on new orders.` : `${t.name} offered again.` })}>
                                      <Power className="mr-2 h-4 w-4" /> {t.is_active ? 'Stop offering' : 'Offer again'}
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem disabled={idx === 0 || !!q} onSelect={() => moveType(service, t, -1)}><ArrowUp className="mr-2 h-4 w-4" /> Move up</DropdownMenuItem>
                                    <DropdownMenuItem disabled={idx === service.types.length - 1 || !!q} onSelect={() => moveType(service, t, 1)}><ArrowDown className="mr-2 h-4 w-4" /> Move down</DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    {t.used_on > 0 ? (
                                      <DropdownMenuLabel className="text-xs font-normal text-slate-500">Used on {t.used_on} order line{t.used_on === 1 ? '' : 's'}: stop offering it instead of deleting.</DropdownMenuLabel>
                                    ) : (
                                      <DropdownMenuItem className="text-rose-600 focus:text-rose-700" onSelect={() => setConfirm({
                                        title: `Delete ${t.name}?`, message: 'No order uses it, so it can be removed from the catalogue.', label: 'Delete type',
                                        go: () => run.mutate({ do: () => api.deleteType(t.id), msg: `${t.name} deleted.` }),
                                      })}><Trash2 className="mr-2 h-4 w-4" /> Delete</DropdownMenuItem>
                                    )}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              }
                            />
                          );
                        })}
                      </ul>
                    </>
                  )}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      <AddServiceDialog open={adding} busy={run.isPending} onClose={() => setAdding(false)} existing={services}
        onAdd={(p) => run.mutate({
          do: () => api.createService({ ...p, own_allowed: true, partner_allowed: true, sort: services.length }),
          msg: `${p.name} added. Now add its types.`,
          after: (l) => { const s = l.find((x) => x.name === p.name); if (s) setServiceId(s.id); setSearch(''); setAdding(false); },
        })} />

      {service && (
        <TypeEditor
          service={service}
          editor={editor}
          busy={run.isPending}
          onChange={(draft) => setEditor((e) => e && { ...e, draft })}
          onClose={() => setEditor(null)}
          onSave={(draft) => {
            const payload = toPayload(draft, service.kind);
            run.mutate({
              do: () => (draft.id ? api.updateType(draft.id, payload) : api.createType(service.id, { ...payload, sort: service.types.length })),
              msg: `${payload.name} saved.`,
              after: () => setEditor(null),
            });
          }}
        />
      )}

      <ConfirmModal isOpen={!!confirm} onClose={() => setConfirm(null)} title={confirm?.title ?? ''} message={confirm?.message} confirmLabel={confirm?.label} isDestructive
        onConfirm={() => { confirm?.go(); setConfirm(null); }} />
    </DashboardLayout>
  );
}

function Stat({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div className={cn(card, 'px-4 py-3')}>
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-50">{value.toLocaleString('en-US')}</p>
      <p className="text-xs text-slate-500">{sub}</p>
    </div>
  );
}

// ─── Service header ───────────────────────────────────────────────────────────

function ServiceHeader({ service, busy, canMove, onSave, onMove, onDelete }: {
  service: CatalogueService;
  busy: boolean;
  canMove: { up: boolean; down: boolean };
  onSave: (p: Partial<{ name: string; description: string | null; kind: JobOrderService; own_allowed: boolean; partner_allowed: boolean; is_active: boolean }>, msg: string) => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(service.name);
  const [desc, setDesc] = useState(service.description ?? '');
  useEffect(() => setName(service.name), [service.name]);
  useEffect(() => setDesc(service.description ?? ''), [service.description]);
  const used = service.types.reduce((a, t) => a + t.used_on, 0);
  const M = SERVICE_META[service.kind];

  const saveName = () => {
    const v = name.trim();
    if (!v) { setName(service.name); return; }
    if (v !== service.name) onSave({ name: v }, 'Renamed.');
  };
  const saveDesc = () => { if (desc.trim() !== (service.description ?? '')) onSave({ description: desc.trim() || null }, 'Description saved.'); };
  const enterBlurs = (e: KeyboardEvent<HTMLInputElement>, reset: () => void) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    if (e.key === 'Escape') { reset(); setTimeout(() => (e.target as HTMLInputElement).blur()); }
  };
  const ownLabel = service.kind === 'Transport' ? 'Own fleet' : 'Our own team';

  return (
    <div className={cn(card, 'p-4 flex flex-col gap-4')}>
      <div className="flex items-start gap-3">
        <span className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-xl', M.tile)}><M.Icon className="h-5 w-5" /></span>
        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
          <input id="service-name" aria-label="Service name" value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={(e) => enterBlurs(e, () => setName(service.name))} maxLength={80}
            className="w-full rounded-md bg-transparent px-1 -mx-1 text-lg font-bold text-slate-900 dark:text-slate-50 hover:bg-slate-50 dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-ring" />
          <input id="service-desc" aria-label="Service description" value={desc} onChange={(e) => setDesc(e.target.value)} onBlur={saveDesc} onKeyDown={(e) => enterBlurs(e, () => setDesc(service.description ?? ''))} maxLength={300}
            placeholder="Add a short description" className="w-full rounded-md bg-transparent px-1 -mx-1 text-sm text-slate-500 placeholder:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-ring" />
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-500">
            {used === 0 ? (
              <select id="service-kind" aria-label="Kind of service" value={service.kind} disabled={busy} onChange={(e) => onSave({ kind: e.target.value as JobOrderService }, 'Kind changed.')}
                className={cn('h-6 rounded-md border-0 px-1.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-ring', M.tile)}>
                {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            ) : <ServiceBadge service={service.kind} compact />}
            <span>{KIND_HELP[service.kind]}</span>
            {used > 0 && <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-semibold tabular-nums">Used on {used} order line{used === 1 ? '' : 's'}</span>}
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`More for ${service.name}`}><MoreHorizontal className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem disabled={!canMove.up} onSelect={() => onMove(-1)}><ArrowUp className="mr-2 h-4 w-4" /> Move up</DropdownMenuItem>
            <DropdownMenuItem disabled={!canMove.down} onSelect={() => onMove(1)}><ArrowDown className="mr-2 h-4 w-4" /> Move down</DropdownMenuItem>
            <DropdownMenuSeparator />
            {used > 0 ? (
              <DropdownMenuLabel className="text-xs font-normal text-slate-500">Orders use it: switch “Offered” off instead of deleting.</DropdownMenuLabel>
            ) : (
              <DropdownMenuItem className="text-rose-600 focus:text-rose-700" onSelect={onDelete}><Trash2 className="mr-2 h-4 w-4" /> Delete service</DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <Toggle id="svc-own" label={ownLabel} help={service.kind === 'Transport' ? 'Our drivers and trucks' : 'Our machines or people'}
          checked={service.own_allowed} disabled={busy || (service.own_allowed && !service.partner_allowed)}
          onChange={(v) => onSave({ own_allowed: v }, 'Saved.')} />
        <Toggle id="svc-partner" label="Partner" help="Hired from a partner company"
          checked={service.partner_allowed} disabled={busy || (service.partner_allowed && !service.own_allowed)}
          onChange={(v) => onSave({ partner_allowed: v }, 'Saved.')} />
        <Toggle id="svc-active" label="Offered" help={service.is_active ? 'Shown on new orders' : 'Hidden from new orders'}
          checked={service.is_active} disabled={busy}
          onChange={(v) => onSave({ is_active: v }, v ? `${service.name} offered again.` : `${service.name} switched off: no longer offered on new orders.`)} />
      </div>
    </div>
  );
}

function Toggle({ id, label, help, checked, disabled, onChange }: { id: string; label: string; help?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className={cn('flex items-center justify-between gap-3 rounded-lg border px-3 py-2 transition-colors', checked ? 'border-brand/30 bg-brand/5' : 'border-slate-200 dark:border-slate-700', disabled ? 'cursor-default' : 'cursor-pointer')}>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">{label}</span>
        {help && <span className="block text-[11px] text-slate-500">{help}</span>}
      </span>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </label>
  );
}

// ─── Type row ─────────────────────────────────────────────────────────────────

function TypeRow({ kind, t, onOpen, menu }: { kind: JobOrderService; t: CatalogueType; onOpen: () => void; menu: ReactNode }) {
  const per = pricedPer(kind, t);
  const m = marginPct(t.unit_price, t.unit_cost);
  const shown = t.fields.slice(0, 3);
  return (
    <li onClick={onOpen}
      className={cn('grid grid-cols-[minmax(0,1fr)_36px] md:grid-cols-[minmax(0,1.5fr)_130px_150px_minmax(0,1.6fr)_80px_36px] gap-x-3 gap-y-1.5 items-center px-4 py-3 border-b last:border-b-0 border-slate-100 dark:border-slate-800 cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40 focus-within:bg-brand/5')}>
      <div className="min-w-0">
        <p className={cn('flex items-center gap-1.5 text-sm font-semibold', t.is_active ? 'text-slate-900 dark:text-slate-100' : 'text-slate-500')}>
          <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} className="truncate text-left hover:text-brand focus:outline-none focus-visible:underline">{t.name}</button>
          {!t.is_active && <span className="shrink-0 rounded bg-slate-100 dark:bg-slate-800 px-1 py-px text-[10px] font-bold uppercase text-slate-500">off</span>}
        </p>
        {t.description && <p className="truncate text-xs text-slate-500">{t.description}</p>}
      </div>
      <div className="text-xs text-slate-600 dark:text-slate-300">{per ?? <span className="italic text-slate-400">Set on the order</span>}</div>
      <div className="text-xs md:text-right tabular-nums">
        {t.unit_price != null ? <span className="font-semibold text-slate-800 dark:text-slate-100">{sar(t.unit_price)}</span> : <span className="italic text-slate-400">{kind === 'Transport' ? 'From the quotation' : 'Set on the order'}</span>}
        {t.unit_cost != null && <span className="block text-slate-500">cost {sar(t.unit_cost)}{m != null && <span className={cn('ml-1 font-semibold', m < 0 ? 'text-rose-600' : 'text-emerald-600')}>{m}%</span>}</span>}
      </div>
      <div className="flex flex-wrap gap-1 min-w-0">
        {t.fields.length === 0 && <span className="text-xs italic text-slate-400">No questions</span>}
        {shown.map((f) => {
          const I = FIELD_ICON[f.type];
          return (
            <span key={f.key} title={`${FIELD_TYPE_LABEL[f.type]}${f.required ? ', required' : ''}${f.on_invoice === false ? ', not on the invoice' : ''}`}
              className="inline-flex max-w-[150px] items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200">
              <I className="h-3 w-3 shrink-0 text-slate-400" /><span className="truncate">{f.label}</span>
              {f.required && <span className="text-rose-500">*</span>}
              {f.on_invoice === false && <EyeOff className="h-3 w-3 shrink-0 text-slate-400" />}
            </span>
          );
        })}
        {t.fields.length > shown.length && <span className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">+{t.fields.length - shown.length}</span>}
      </div>
      <div className="text-xs">
        {t.used_on > 0
          ? <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">{t.used_on} line{t.used_on === 1 ? '' : 's'}</span>
          : <span className="text-slate-400">Not yet</span>}
      </div>
      <div className="row-start-1 col-start-2 md:row-auto md:col-auto justify-self-end">{menu}</div>
    </li>
  );
}

// ─── Add service dialog ───────────────────────────────────────────────────────

function AddServiceDialog({ open, busy, existing, onClose, onAdd }: {
  open: boolean; busy: boolean; existing: CatalogueService[];
  onClose: () => void; onAdd: (p: { name: string; description: string | null; kind: JobOrderService }) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<JobOrderService>('Equipment');
  useEffect(() => { if (open) { setName(''); setDescription(''); setKind('Equipment'); } }, [open]);
  const clash = existing.some((s) => s.name.trim().toLowerCase() === name.trim().toLowerCase());
  const ok = !!name.trim() && !clash && !busy;
  const submit = () => ok && onAdd({ name: name.trim(), description: description.trim() || null, kind });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a service</DialogTitle>
          <DialogDescription>A service groups the types you sell, e.g. “Crane” with “Crane 25 TON” and “Crane 50 TON”.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label className="flex flex-col gap-1"><span className={labelCls}>Name *</span>
            <Input id="new-service-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Courier, Scaffolding, Crane" autoFocus maxLength={80} />
            {clash && <span className="text-xs text-rose-600">There is already a service with this name.</span>}
          </label>
          <fieldset className="flex flex-col gap-1.5">
            <legend className={cn(labelCls, 'mb-1.5')}>How is it run?</legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {KINDS.map((k) => {
                const M = SERVICE_META[k];
                return (
                  <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
                    className={cn('flex flex-col items-start gap-1.5 rounded-lg border p-3 text-left transition-colors', kind === k ? 'border-brand ring-2 ring-brand/20 bg-brand/5' : 'border-slate-200 dark:border-slate-700 hover:border-slate-300')}>
                    <span className={cn('grid h-7 w-7 place-items-center rounded-md', M.tile)}><M.Icon className="h-4 w-4" /></span>
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-50">{k}</span>
                    <span className="text-[11px] leading-snug text-slate-500">{KIND_HELP[k]}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          <label className="flex flex-col gap-1"><span className={labelCls}>Description</span>
            <Input id="new-service-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" maxLength={300} />
          </label>
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!ok}>{busy ? 'Adding…' : 'Add service'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Type editor (side sheet) ─────────────────────────────────────────────────

function TypeEditor({ service, editor, busy, onChange, onClose, onSave }: {
  service: CatalogueService;
  editor: { draft: TypeDraft; initial: string } | null;
  busy: boolean;
  onChange: (d: TypeDraft) => void;
  onClose: () => void;
  onSave: (d: TypeDraft) => void;
}) {
  const [askDiscard, setAskDiscard] = useState(false);
  const [tried, setTried] = useState(false);
  const [preview, setPreview] = useState<Record<string, string | boolean>>({});
  const lastAdded = useRef<string | null>(null);
  const open = !!editor;
  useEffect(() => { if (open) { setAskDiscard(false); setTried(false); setPreview({}); } }, [open, editor?.draft.id]);

  if (!editor) return <Sheet open={false} />;
  const d = editor.draft;
  const dirty = fingerprint(d) !== editor.initial;
  const problems = draftProblems(d);
  const problemCount = (problems.name ? 1 : 0) + Object.keys(problems.questions).length;
  const transport = service.kind === 'Transport';
  const unitWord = transport ? 'trip' : d.rate_unit === 'Job' ? 'job' : d.rate_unit ? d.rate_unit.toLowerCase() : 'unit';
  const m = marginPct(num(d.unit_price), num(d.unit_cost));

  const set = (patch: Partial<TypeDraft>) => { setAskDiscard(false); onChange({ ...d, ...patch }); };
  const setQ = (u: string, patch: Partial<QuestionDraft>) => set({ questions: d.questions.map((x) => (x.uid === u ? { ...x, ...patch } : x)) });
  const moveQ = (i: number, dir: -1 | 1) => { const a = [...d.questions]; [a[i], a[i + dir]] = [a[i + dir], a[i]]; set({ questions: a }); };
  const addQ = (type: FieldType) => { const q = newQuestion(type); lastAdded.current = q.uid; set({ questions: [...d.questions, q] }); };
  const requestClose = () => { if (dirty && !busy) setAskDiscard(true); else onClose(); };
  const save = () => { setTried(true); if (problemCount === 0 && !busy) onSave(d); };

  // Preview answers: what's typed in the preview, else a sample.
  const answerOf = (q: QuestionDraft) => (q.uid in preview ? preview[q.uid] : sampleAnswer(q));
  const named = d.questions.filter((q) => q.label.trim());
  const invoiceBits = named.filter((q) => q.on_invoice).map((q) => answerText({ label: q.label.trim(), type: q.type, unit: q.unit.trim() || undefined }, answerOf(q))).filter(Boolean) as string[];
  const internal = named.filter((q) => !q.on_invoice);
  const mainText = `${service.name} – ${d.name.trim() || 'New type'}`;
  const invoiceDetails = invoiceBits.join(' · ');
  const capped = invoiceDetails.length > 180 ? `${invoiceDetails.slice(0, 179)}…` : invoiceDetails;
  const price = num(d.unit_price);

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) requestClose(); }}>
      <SheetContent side="right" className="w-full sm:max-w-3xl xl:max-w-5xl p-0 flex flex-col gap-0"
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } }}>
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-slate-200 dark:border-slate-800 pr-14">
          <div className="flex items-center gap-2"><ServiceBadge service={service.kind} compact /><span className="text-xs font-semibold text-slate-500">{service.name}</span></div>
          <SheetTitle className="mt-1 text-xl font-extrabold">{d.id ? `Edit ${service.types.find((t) => t.id === d.id)?.name ?? 'type'}` : `New ${service.name} type`}</SheetTitle>
          <SheetDescription className="text-xs">Orders keep the answers as they were asked, so changing questions later never changes past orders.</SheetDescription>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex flex-col gap-6 p-5 sm:p-6 min-w-0">
              {/* Basics */}
              <Section title="Basics">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1"><span className={labelCls}>Name *</span>
                    <Input id="type-name" value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} autoFocus={!d.id}
                      aria-invalid={tried && !!problems.name} className={cn(tried && problems.name && 'border-rose-400 focus-visible:ring-rose-300')}
                      placeholder={service.kind === 'Equipment' ? 'e.g. Crane 50 TON' : service.kind === 'Manpower' ? 'e.g. Wooden crating' : 'e.g. Frozen / reefer'} />
                    {tried && problems.name && <span className="text-xs text-rose-600">{problems.name}</span>}
                  </label>
                  <label className="flex flex-col gap-1"><span className={labelCls}>Description</span>
                    <Input id="type-desc" value={d.description} onChange={(e) => set({ description: e.target.value })} maxLength={300} placeholder="Optional, for your team" /></label>
                </div>
                <Toggle id="type-active" label="Offered on new orders" help={d.is_active ? 'Shown in the order form' : 'Hidden; past orders keep it'} checked={d.is_active} onChange={(v) => set({ is_active: v })} />
              </Section>

              {/* Pricing */}
              <Section title="Pricing" sub="Filled in on new order lines; the order can still change it.">
                {!transport && (
                  <div className="flex flex-col gap-1">
                    <span className={labelCls}>Priced per</span>
                    <div role="radiogroup" aria-label="Priced per" className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 self-start">
                      {([['', 'Set on the order'], ['Hour', 'Hour'], ['Day', 'Day'], ['Job', 'Whole job']] as const).map(([v, l]) => (
                        <button key={v || 'none'} type="button" role="radio" aria-checked={d.rate_unit === v} onClick={() => set({ rate_unit: v })}
                          className={cn('rounded-md px-3 py-1.5 text-xs font-semibold transition-colors', d.rate_unit === v ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-50 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>{l}</button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {!transport && d.rate_unit && d.rate_unit !== 'Job' && (
                    <label className="flex flex-col gap-1"><span className={labelCls}>Usual {d.rate_unit === 'Hour' ? 'hours' : 'days'}</span>
                      <Input id="type-units" type="number" min={0} value={d.planned_units} onChange={(e) => set({ planned_units: e.target.value })} placeholder="e.g. 8" /></label>
                  )}
                  <label className="flex flex-col gap-1"><span className={labelCls}>Price per {unitWord} ({cur()})</span>
                    <Input id="type-price" type="number" min={0} step="0.01" value={d.unit_price} onChange={(e) => set({ unit_price: e.target.value })} placeholder={transport ? 'From the quotation' : 'Optional'} /></label>
                  <label className="flex flex-col gap-1"><span className={labelCls}>{transport ? 'Partner cost' : 'Cost'} per {unitWord} ({cur()})</span>
                    <Input id="type-cost" type="number" min={0} step="0.01" value={d.unit_cost} onChange={(e) => set({ unit_cost: e.target.value })} placeholder="Optional" /></label>
                </div>
                {m != null && (
                  <p className="text-xs text-slate-500">Margin <span className={cn('font-bold', m < 0 ? 'text-rose-600' : 'text-emerald-600')}>{m}%</span> · {sar((num(d.unit_price) ?? 0) - (num(d.unit_cost) ?? 0))} per {unitWord}</p>
                )}
              </Section>

              {/* Questions */}
              <Section title={`Questions on the order${d.questions.length ? ` (${d.questions.length})` : ''}`} sub="What the operator fills in when adding this type to an order.">
                {d.questions.length === 0 && (
                  <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center text-xs text-slate-500">
                    No questions: the order just records the type. Add one for anything you need to know, like weight, shift or package size.
                  </div>
                )}
                <ol className="flex flex-col gap-2">
                  {d.questions.map((q, i) => (
                    <QuestionCard key={q.uid} q={q} index={i} count={d.questions.length} error={tried || q.label ? problems.questions[q.uid] : undefined}
                      autoFocus={lastAdded.current === q.uid}
                      onChange={(p) => setQ(q.uid, p)} onMove={(dir) => moveQ(i, dir)}
                      onRemove={() => set({ questions: d.questions.filter((x) => x.uid !== q.uid) })} />
                  ))}
                </ol>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-500 mr-1">Add a question:</span>
                  {(Object.keys(FIELD_TYPE_LABEL) as FieldType[]).map((t) => {
                    const I = FIELD_ICON[t];
                    return (
                      <Button key={t} type="button" size="sm" variant="outline" className="h-8 gap-1.5 border-dashed" title={FIELD_HELP[t]} onClick={() => addQ(t)} disabled={d.questions.length >= 30}>
                        <I className="h-3.5 w-3.5" /> {FIELD_TYPE_LABEL[t]}
                      </Button>
                    );
                  })}
                </div>
              </Section>
            </div>

            {/* Live preview */}
            <aside className="border-t xl:border-t-0 xl:border-l border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-5 sm:p-6 flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">On the order form</p>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col gap-3">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{d.name.trim() || 'New type'}: details</p>
                  {named.length === 0 && <p className="text-xs italic text-slate-400">No questions to show.</p>}
                  {named.map((q) => {
                    const v = answerOf(q);
                    const setV = (val: string | boolean) => setPreview((p) => ({ ...p, [q.uid]: val }));
                    const pid = `preview-${q.uid}`;
                    return q.type === 'yesno' ? (
                      <label key={q.uid} htmlFor={pid} className="flex items-start gap-2 text-sm">
                        <input id={pid} type="checkbox" className="mt-0.5" checked={v === true} onChange={(e) => setV(e.target.checked)} />
                        <span>{q.label}{q.hint.trim() && <span className="block text-[11px] text-slate-500">{q.hint}</span>}</span>
                      </label>
                    ) : (
                      <label key={q.uid} htmlFor={pid} className="flex flex-col gap-1">
                        <span className={labelCls}>{q.label}{q.required ? ' *' : ''}{q.type === 'number' && q.unit.trim() ? ` (${q.unit.trim()})` : ''}</span>
                        {q.type === 'select' ? (
                          <select id={pid} className={selectCls} value={typeof v === 'string' ? v : ''} onChange={(e) => setV(e.target.value)}>
                            <option value="">Choose…</option>
                            {choicesOf(q).map((o) => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : (
                          <Input id={pid} className="h-9" type={q.type === 'number' ? 'number' : q.type === 'date' ? 'date' : 'text'} value={typeof v === 'string' ? v : ''} onChange={(e) => setV(e.target.value)} />
                        )}
                        {q.hint.trim() && <span className="text-[11px] text-slate-500">{q.hint}</span>}
                      </label>
                    );
                  })}
                </div>
                {named.length > 0 && <p className="text-[11px] text-slate-400">Sample answers — try changing them.</p>}
              </div>

              <div className="flex flex-col gap-2">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400"><Receipt className="h-3.5 w-3.5" /> On the invoice</p>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[12px] font-bold uppercase tracking-wide text-slate-800 dark:text-slate-100 break-words">{mainText}</p>
                      {capped && <p className="mt-0.5 text-[11px] leading-snug text-slate-500 break-words">{capped}</p>}
                    </div>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">{price != null ? sar(price) : '—'}</span>
                  </div>
                </div>
                {internal.length > 0 && (
                  <p className="flex items-start gap-1.5 text-[11px] text-slate-500"><EyeOff className="h-3.5 w-3.5 shrink-0 mt-px" /> Kept on the order only: {internal.map((x) => x.label.trim()).join(', ')}.</p>
                )}
              </div>
            </aside>
          </div>
        </div>

        {/* Footer */}
        {/* Right padding keeps Save clear of the floating help bubble. */}
        <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-5 sm:pl-6 pr-5 sm:pr-24 py-3">
          {askDiscard ? (
            <div className="flex flex-wrap items-center justify-between gap-2" role="alert">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-amber-700 dark:text-amber-300"><AlertCircle className="h-4 w-4" /> Discard your changes?</span>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setAskDiscard(false)}>Keep editing</Button>
                <Button variant="destructive" onClick={onClose}>Discard</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500">
                {tried && problemCount > 0
                  ? <span className="flex items-center gap-1 font-semibold text-rose-600"><AlertCircle className="h-3.5 w-3.5" /> Fix {problemCount} thing{problemCount === 1 ? '' : 's'} above</span>
                  : dirty ? 'Unsaved changes · Ctrl+S saves' : 'No changes yet'}
              </span>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={requestClose}>Cancel</Button>
                <Button onClick={save} disabled={busy || (!dirty && !!d.id)}>{busy ? 'Saving…' : d.id ? 'Save changes' : 'Add type'}</Button>
              </div>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">{title}</h3>
        {sub && <p className="text-xs text-slate-500">{sub}</p>}
      </div>
      {children}
    </section>
  );
}

function QuestionCard({ q, index, count, error, autoFocus, onChange, onMove, onRemove }: {
  q: QuestionDraft; index: number; count: number; error?: string; autoFocus?: boolean;
  onChange: (p: Partial<QuestionDraft>) => void; onMove: (dir: -1 | 1) => void; onRemove: () => void;
}) {
  const I = FIELD_ICON[q.type];
  const addChoices = () => {
    const more = q.optionInput.split(',').map((o) => o.trim()).filter(Boolean);
    if (more.length) onChange({ options: [...new Set([...q.options, ...more])], optionInput: '' });
  };
  return (
    <li className={cn('rounded-lg border bg-white dark:bg-slate-900 p-3 flex flex-col gap-3', error ? 'border-rose-300 dark:border-rose-800' : 'border-slate-200 dark:border-slate-700')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500" title={FIELD_TYPE_LABEL[q.type]}><I className="h-3.5 w-3.5" /></span>
        <Input id={`q-label-${index}`} aria-label={`Question ${index + 1}`} value={q.label} onChange={(e) => onChange({ label: e.target.value })} placeholder="Question, e.g. Weight" maxLength={80} autoFocus={autoFocus}
          className={cn('h-9 flex-1 min-w-[160px] font-semibold', error && 'border-rose-400')} />
        <select id={`q-type-${index}`} aria-label="Answer type" className={cn(selectCls, 'w-32')} value={q.type} onChange={(e) => onChange({ type: e.target.value as FieldType })}>
          {(Object.keys(FIELD_TYPE_LABEL) as FieldType[]).map((t) => <option key={t} value={t}>{FIELD_TYPE_LABEL[t]}</option>)}
        </select>
        <span className="inline-flex">
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Move up" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp className="h-4 w-4" /></Button>
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Move down" disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown className="h-4 w-4" /></Button>
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-rose-600" aria-label="Remove question" onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>
        </span>
      </div>

      {q.type === 'select' && (
        <div className="flex flex-col gap-1">
          <span className={labelCls}>Choices</span>
          <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring">
            {q.options.map((o, k) => (
              <span key={o} className="inline-flex items-center gap-1 rounded-md bg-brand/10 px-2 py-0.5 text-xs font-semibold text-brand">
                {o}
                <button type="button" aria-label={`Remove ${o}`} onClick={() => onChange({ options: q.options.filter((_, j) => j !== k) })} className="hover:text-rose-600"><X className="h-3 w-3" /></button>
              </span>
            ))}
            <input id={`q-opt-${index}`} aria-label="Add a choice" value={q.optionInput}
              onChange={(e) => { const v = e.target.value; if (v.includes(',')) { const parts = v.split(','); onChange({ options: [...new Set([...q.options, ...parts.slice(0, -1).map((o) => o.trim()).filter(Boolean)])], optionInput: parts[parts.length - 1] ?? '' }); } else onChange({ optionInput: v }); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); addChoices(); }
                if (e.key === 'Backspace' && !q.optionInput && q.options.length) onChange({ options: q.options.slice(0, -1) });
              }}
              onBlur={addChoices}
              placeholder={q.options.length ? 'Add another…' : 'Type a choice, press Enter'} className="flex-1 min-w-[120px] bg-transparent text-sm outline-none py-0.5" />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
        <div className={cn('grid gap-3', q.type === 'number' ? 'grid-cols-1 sm:grid-cols-[110px_minmax(0,1fr)]' : 'grid-cols-1')}>
          {q.type === 'number' && (
            <label className="flex flex-col gap-1"><span className={labelCls}>Unit</span>
              <Input id={`q-unit-${index}`} className="h-9" value={q.unit} onChange={(e) => onChange({ unit: e.target.value })} placeholder="kg, m³…" maxLength={20} /></label>
          )}
          <label className="flex flex-col gap-1"><span className={labelCls}>Hint for the operator</span>
            <Input id={`q-hint-${index}`} className="h-9" value={q.hint} onChange={(e) => onChange({ hint: e.target.value })} placeholder="Optional, e.g. Total for all pallets" maxLength={120} /></label>
        </div>
        <div className="flex flex-wrap gap-4 pb-1.5">
          {q.type !== 'yesno' && (
            <label htmlFor={`q-req-${index}`} className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
              <Switch id={`q-req-${index}`} checked={q.required} onCheckedChange={(v) => onChange({ required: v })} /> Required
            </label>
          )}
          <label htmlFor={`q-inv-${index}`} className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer" title="Off = kept on the order but not printed on the customer's invoice">
            <Switch id={`q-inv-${index}`} checked={q.on_invoice} onCheckedChange={(v) => onChange({ on_invoice: v })} /> On invoice
          </label>
        </div>
      </div>
      {error && <p className="flex items-center gap-1 text-xs font-semibold text-rose-600"><AlertCircle className="h-3.5 w-3.5" /> {error}</p>}
    </li>
  );
}
