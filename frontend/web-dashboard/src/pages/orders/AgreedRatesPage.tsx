/**
 * Agreed rates (Multi-service round 2, phase 2; module job-orders, Admin + Operator): each
 * customer's price for an equipment or manpower type from the service catalogue — "Crane 50 TON at
 * SAR 450 an hour for Test Cement Co, this year" — the way a quotation is a customer's price for a
 * trip lane. New job order fills a line's price from the rate in force; the order line remembers
 * it. Two active rates for the same customer, type and unit can't share a day (the server says so).
 * ?customer=<id> filters to one customer.
 */
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BadgeCheck, CalendarClock, Handshake, ListChecks, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { agreedRateText, type AgreedRate, type AgreedRateState, type AgreedRateUnit, type Look } from '@mercon/shared-types';
import DashboardLayout from '@/components/layout/DashboardLayout';
import KpiCard from '@/components/ui/KpiCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { DatePicker } from '@/components/ui/date-picker';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { cn } from '@/lib/utils';
import { customerService } from '@/services/customerService';
import { serviceCatalogueService } from '@/services/serviceCatalogueService';
import { CueChip, ServiceIcons, apiError } from './orderUi';

const STATE_LOOK: Record<AgreedRateState, Look> = {
  in_force: { cue: 'good', label: 'In force', short: 'In force' },
  upcoming: { cue: 'info', label: 'Starts later', short: 'Later' },
  expired: { cue: 'quiet', label: 'Ended', short: 'Ended' },
  off: { cue: 'quiet', label: 'Switched off', short: 'Off' },
};
const UNIT_LABEL: Record<AgreedRateUnit, string> = { Hour: 'per hour', Day: 'per day', Job: 'per job' };
const dateText = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null);
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

interface Draft { customer_id: string; type_id: string; rate_unit: AgreedRateUnit; unit_price: string; unit_cost: string; valid_from: string; valid_to: string; notes: string; is_active: boolean }
const EMPTY: Draft = { customer_id: '', type_id: '', rate_unit: 'Hour', unit_price: '', unit_cost: '', valid_from: '', valid_to: '', notes: '', is_active: true };

export default function AgreedRatesPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const customer = params.get('customer') ?? '';
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<AgreedRate | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [deleting, setDeleting] = useState<AgreedRate | null>(null);

  const query = { ...(customer ? { customer_id: customer } : {}), ...(search.trim() ? { search: search.trim() } : {}), all: showAll };
  const { data, isLoading, isError } = useQuery({ queryKey: ['agreed-rates', query], queryFn: () => serviceCatalogueService.rates(query), placeholderData: keepPreviousData });
  const { data: customers } = useQuery({ queryKey: ['customers', 'order-picker'], queryFn: () => customerService.getAll({ per_page: 500 } as any), staleTime: 60_000 });
  const { data: catalogue = [] } = useQuery({ queryKey: ['service-catalogue', 'active', null], queryFn: () => serviceCatalogueService.list(false), staleTime: 60_000 });
  const customerOptions: ComboboxOption[] = useMemo(() => ((customers as any)?.data ?? []).map((c: { id: string; name: string }) => ({ value: c.id, label: c.name })), [customers]);
  const typeOptions: ComboboxOption[] = useMemo(() => catalogue.filter((s) => s.kind !== 'Transport').flatMap((s) => s.types.map((t) => ({ value: t.id, label: `${t.name} · ${s.name}` }))), [catalogue]);
  const typeById = useMemo(() => new Map(catalogue.flatMap((s) => s.types.map((t) => [t.id, { t, s }] as const))), [catalogue]);
  const rates = useMemo(() => data?.data ?? [], [data]);
  const sum = data?.summary;

  // Grouped by customer, for reading a customer's whole price list at once.
  const groups = useMemo(() => {
    const m = new Map<string, { name: string; rows: AgreedRate[] }>();
    for (const r of rates) { const g = m.get(r.customer.id) ?? { name: r.customer.name, rows: [] }; g.rows.push(r); m.set(r.customer.id, g); }
    return [...m.entries()];
  }, [rates]);

  const open = (r: AgreedRate | 'new') => {
    setDraft(r === 'new' ? { ...EMPTY, customer_id: customer } : {
      customer_id: r.customer.id, type_id: r.type.id, rate_unit: r.rate_unit, unit_price: String(r.unit_price), unit_cost: r.unit_cost?.toString() ?? '',
      valid_from: r.valid_from ?? '', valid_to: r.valid_to ?? '', notes: r.notes ?? '', is_active: r.is_active,
    });
    setEditing(r);
  };
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const pickType = (id: string) => {
    const t = typeById.get(id)?.t;
    set({ type_id: id, ...(t?.rate_unit && t.rate_unit !== 'Trip' && editing === 'new' ? { rate_unit: t.rate_unit } : {}), ...(editing === 'new' && t?.unit_cost != null && !draft.unit_cost ? { unit_cost: String(t.unit_cost) } : {}) });
  };
  const problem = !draft.customer_id ? 'Pick the customer' : !draft.type_id ? 'Pick the equipment or manpower type'
    : !(Number(draft.unit_price) > 0) ? 'The agreed price' : draft.unit_cost.trim() && !(Number(draft.unit_cost) >= 0) ? 'The cost must be a number'
      : draft.valid_from && draft.valid_to && draft.valid_from > draft.valid_to ? 'The end is before the start' : null;

  const save = useMutation({
    mutationFn: () => {
      const common = { rate_unit: draft.rate_unit, unit_price: Number(draft.unit_price), unit_cost: draft.unit_cost.trim() ? Number(draft.unit_cost) : null,
        valid_from: draft.valid_from || null, valid_to: draft.valid_to || null, notes: draft.notes.trim() || null, is_active: draft.is_active };
      return editing === 'new' ? serviceCatalogueService.createRate({ customer_id: draft.customer_id, type_id: draft.type_id, ...common }) : serviceCatalogueService.updateRate((editing as AgreedRate).id, common);
    },
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['agreed-rates'] }); qc.invalidateQueries({ queryKey: ['service-catalogue'] }); toast.success(`${r.type.name} for ${r.customer.name}: ${agreedRateText(r)}`); setEditing(null); },
    onError: (e) => toast.error(apiError(e, 'Could not save the rate')),
  });
  const remove = useMutation({
    mutationFn: (r: AgreedRate) => serviceCatalogueService.deleteRate(r.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['agreed-rates'] }); qc.invalidateQueries({ queryKey: ['service-catalogue'] }); toast.success('Rate deleted; orders keep their prices'); setDeleting(null); setEditing(null); },
    onError: (e) => toast.error(apiError(e, 'Could not delete the rate')),
  });
  const filtered = !!(customer || search.trim() || showAll);

  return (
    <DashboardLayout active="/orders/rates" title="Agreed rates">
      <div className="px-4 sm:px-6 pb-8 w-full flex flex-col gap-5 animate-fade-in">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">Agreed rates</h1>
            <p className="text-sm text-slate-500">Each customer's price for equipment and manpower. New job orders use it by themselves; trips use <Link to="/quotations" className="underline">quotations</Link>.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" asChild className="gap-1.5"><Link to="/orders/services"><ListChecks className="h-4 w-4" /> Service catalogue</Link></Button>
            <Button className="gap-1.5" onClick={() => open('new')}><Plus className="h-4 w-4" /> Add rate</Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <KpiCard title="RATES IN FORCE" icon={BadgeCheck} variant="emerald" value={sum?.in_force ?? '—'} trend="neutral" trendValue="Used on new orders today" />
          <KpiCard title="CUSTOMERS WITH RATES" icon={Users} variant="purple" value={sum?.customers ?? '—'} trend="neutral" trendValue="Equipment and manpower" />
          <KpiCard title="ENDING IN 30 DAYS" icon={CalendarClock} variant={sum?.ending_soon ? 'amber' : 'slate'} value={sum?.ending_soon ?? '—'} trend="neutral" trendValue={sum?.ending_soon ? 'Agree the next price' : 'None ending soon'} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customer, type or note" className="pl-9" aria-label="Search rates" />
          </div>
          <Combobox options={customerOptions} value={customer} onChange={(v) => { if (v) params.set('customer', v); else params.delete('customer'); setParams(params, { replace: true }); }} placeholder="Any customer" triggerClassName="w-56" />
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300"><Switch checked={showAll} onCheckedChange={setShowAll} /> Show ended and switched off</label>
          {filtered && <Button variant="ghost" size="sm" className="gap-1" onClick={() => { setSearch(''); setShowAll(false); params.delete('customer'); setParams(params, { replace: true }); }}><X className="h-3.5 w-3.5" /> Clear</Button>}
        </div>

        {isLoading ? <div className="h-40 rounded-xl bg-white dark:bg-slate-900 animate-pulse" />
          : isError ? <p className="text-sm text-rose-600">Could not load the rates.</p>
            : !groups.length ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-12 text-center">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-emerald-50 dark:bg-emerald-950/40"><BadgeCheck className="h-6 w-6 text-emerald-600" /></div>
                <p className="mt-3 font-semibold text-slate-800 dark:text-slate-100">{filtered ? 'No rate matches' : 'No agreed rates yet'}</p>
                <p className="mt-1 text-xs text-slate-500">{filtered ? 'Try another customer or clear the filters.' : 'Add what each customer pays for a crane, a forklift or a rigger, and new orders will price themselves.'}</p>
                {!filtered && <Button className="mt-3 gap-1.5" size="sm" onClick={() => open('new')}><Plus className="h-4 w-4" /> Add rate</Button>}
              </div>
            ) : groups.map(([cid, g]) => (
              <section key={cid} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto" aria-label={g.name}>
                <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="font-bold text-slate-900 dark:text-slate-100">{g.name}</span>
                  <span className="text-xs text-slate-500">{g.rows.length} rate{g.rows.length === 1 ? '' : 's'}</span>
                  <Button size="sm" variant="ghost" className="ml-auto gap-1 h-7" onClick={() => { setDraft({ ...EMPTY, customer_id: cid }); setEditing('new'); }}><Plus className="h-3.5 w-3.5" /> Add</Button>
                </div>
                <table className="w-full text-sm">
                  <tbody>
                    {g.rows.map((r) => (
                      <tr key={r.id} className={cn('border-b border-slate-100 dark:border-slate-800 last:border-0 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer', r.state !== 'in_force' && 'opacity-75')} onClick={() => open(r)}>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <ServiceIcons services={[r.service.kind === 'Manpower' ? 'Manpower' : 'Equipment']} />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">{r.type.name}</div>
                              <div className="text-xs text-slate-500">{[r.service.name, r.notes].filter(Boolean).join(' · ')}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <div className="font-bold tabular-nums text-slate-900 dark:text-slate-100">{agreedRateText(r)}</div>
                          {r.unit_cost != null && <div className="text-xs text-slate-500 tabular-nums">Cost SAR {r.unit_cost.toLocaleString('en-US')} · margin {Math.round(((r.unit_price - r.unit_cost) / r.unit_price) * 100)}%</div>}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-xs text-slate-600 dark:text-slate-300">
                          {r.valid_from || r.valid_to ? `${dateText(r.valid_from) ?? 'Any time'} – ${dateText(r.valid_to) ?? 'no end'}` : 'No end date'}
                        </td>
                        <td className="px-4 py-2.5"><CueChip look={STATE_LOOK[r.state]} /></td>
                        <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">{r.used_on ? `On ${r.used_on} order line${r.used_on === 1 ? '' : 's'}` : 'Not used yet'}</td>
                        <td className="px-2 py-2.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <Button variant="ghost" size="icon" aria-label={`Edit ${r.type.name}`} onClick={() => open(r)}><Pencil className="h-4 w-4" /></Button>
                          <Button variant="ghost" size="icon" aria-label={`Delete ${r.type.name}`} onClick={() => setDeleting(r)}><Trash2 className="h-4 w-4 text-slate-500" /></Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}
      </div>

      <Sheet open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null); }}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto p-6">
          <SheetHeader>
            <SheetTitle>{editing === 'new' ? 'Add agreed rate' : `${(editing as AgreedRate | null)?.type.name ?? ''} · ${(editing as AgreedRate | null)?.customer.name ?? ''}`}</SheetTitle>
            <SheetDescription>What this customer pays for one machine or one person; new job orders use it while it is in force.</SheetDescription>
          </SheetHeader>
          <form className="flex flex-col gap-4 py-4 pb-20" onSubmit={(e) => { e.preventDefault(); if (!problem) save.mutate(); }}>
            <Field label="Customer"><Combobox options={customerOptions} value={draft.customer_id} onChange={(v) => set({ customer_id: v })} placeholder="Pick the customer" disabled={editing !== 'new'} /></Field>
            <Field label="Equipment or manpower type" hint={typeOptions.length ? undefined : 'Add equipment and manpower types in the Service catalogue first.'}>
              <Combobox options={typeOptions} value={draft.type_id} onChange={pickType} placeholder="Crane 50 TON, Rigger…" disabled={editing !== 'new'} />
            </Field>
            <Field label="Priced">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden w-fit" role="group" aria-label="Priced">
                {(['Hour', 'Day', 'Job'] as const).map((u) => (
                  <button key={u} type="button" aria-pressed={draft.rate_unit === u} onClick={() => set({ rate_unit: u })}
                    className={cn('px-3 py-2 text-xs font-semibold', draft.rate_unit === u ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 dark:text-slate-300')}>{UNIT_LABEL[u]}</button>
                ))}
              </div>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={`Price ${UNIT_LABEL[draft.rate_unit]} (SAR)`}><Input inputMode="decimal" value={draft.unit_price} onChange={(e) => set({ unit_price: e.target.value })} aria-label="Agreed price" /></Field>
              <Field label={`Cost ${UNIT_LABEL[draft.rate_unit]} (SAR)`} hint="Ours or the partner's; optional"><Input inputMode="decimal" value={draft.unit_cost} onChange={(e) => set({ unit_cost: e.target.value })} aria-label="Cost" /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From"><DatePicker value={draft.valid_from || null} onChange={(d) => set({ valid_from: d ? ymd(d) : '' })} clearable placeholder="Any time" /></Field>
              <Field label="To"><DatePicker value={draft.valid_to || null} onChange={(d) => set({ valid_to: d ? ymd(d) : '' })} clearable placeholder="No end" /></Field>
            </div>
            <Field label="Note"><Input value={draft.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Contract no., minimum hours…" aria-label="Note" /></Field>
            <label className="inline-flex items-center gap-2 text-sm font-medium"><Switch checked={draft.is_active} onCheckedChange={(v) => set({ is_active: v })} /> In use</label>
            {draft.type_id && typeById.get(draft.type_id)?.s.partner_allowed && <p className="text-xs text-slate-500 inline-flex items-center gap-1"><Handshake className="h-3.5 w-3.5" /> For a partner's machine or crew, the cost is what the partner charges.</p>}
            {problem && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">{problem}</p>}
            <SheetFooter className="flex-row gap-2 sm:justify-between">
              {editing !== 'new' && editing && <Button type="button" variant="ghost" className="gap-1.5 text-rose-600" onClick={() => setDeleting(editing as AgreedRate)}><Trash2 className="h-4 w-4" /> Delete</Button>}
              <div className="flex gap-2 ml-auto">
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                <Button type="submit" disabled={!!problem || save.isPending}>{save.isPending ? 'Saving…' : editing === 'new' ? 'Add rate' : 'Save'}</Button>
              </div>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      <ConfirmModal isOpen={!!deleting} onClose={() => setDeleting(null)} onConfirm={() => deleting && remove.mutate(deleting)}
        title={`Delete the rate for ${deleting?.type.name ?? ''}?`} message="Orders already priced from it keep their prices." confirmLabel="Delete" isDestructive isLoading={remove.isPending} />
    </DashboardLayout>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">{label}</span>
      {children}
      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}
