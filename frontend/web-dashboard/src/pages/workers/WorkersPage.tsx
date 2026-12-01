/**
 * Workers (module job-orders, Admin + Operator): manpower for job orders — our own staff and
 * partners' people (third-party manpower). Records only: a worker never signs in. Iqama expiry is
 * tracked here and in the dashboard's Documents alerts (Update opens ?edit=<id>). ?new=1 opens the
 * add form (with &partner=<id>, for that partner). Each row shows the job a worker is on today; the
 * edit panel lists their jobs (crews on job order work). Deleted workers go to the recycle bin.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CalendarClock, Crown, Download, HardHat, Handshake, IdCard, Pencil, Plus, Search, ShieldAlert, Trash2, Users, X } from 'lucide-react';
import { IQAMA_WARN_DAYS, iqamaLook, supplierLook, workLook, type WorkerRecord } from '@mercon/shared-types';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { DatePicker } from '@/components/ui/date-picker';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { Switch } from '@/components/ui/switch';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import ConfirmModal from '@/components/ui/ConfirmModal';
import KpiCard from '@/components/ui/KpiCard';
import { Chip } from '@/components/ui/chip';
import { cn } from '@/lib/utils';
import { downloadCSVTable } from '@/utils/exportUtils';
import { workerService, type WorkerListParams, type WorkerPayload } from '@/services/workerService';
import { thirdPartyService } from '@/services/thirdPartyService';
import { CueChip, WorkerAvatar, apiError } from '@/pages/orders/orderUi';

type Supplier = 'all' | 'own' | 'partner';
type IqamaFilter = NonNullable<WorkerListParams['iqama']>;

const sar = (n: number | null) => (n === null ? null : `SAR ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`);

interface Draft {
  name: string; trade: string; phone: string; nationality: string; iqama_number: string; iqama_expiry: string;
  cost_per_hour: string; cost_per_day: string; provider_id: string; notes: string; is_active: boolean;
}
const EMPTY: Draft = { name: '', trade: '', phone: '', nationality: '', iqama_number: '', iqama_expiry: '', cost_per_hour: '', cost_per_day: '', provider_id: '', notes: '', is_active: true };
const draftOf = (w: WorkerRecord): Draft => ({
  name: w.name, trade: w.trade ?? '', phone: w.phone ?? '', nationality: w.nationality ?? '', iqama_number: w.iqama_number ?? '',
  iqama_expiry: w.iqama_expiry ? w.iqama_expiry.slice(0, 10) : '', cost_per_hour: w.cost_per_hour?.toString() ?? '', cost_per_day: w.cost_per_day?.toString() ?? '',
  provider_id: w.provider?.id ?? '', notes: w.notes ?? '', is_active: w.is_active,
});
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function WorkersPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [supplier, setSupplier] = useState<Supplier>('all');
  const [partner, setPartner] = useState('');
  const [trade, setTrade] = useState('');
  const [iqama, setIqama] = useState<IqamaFilter>('all');
  const [showInactive, setShowInactive] = useState(false);
  const [today, setToday] = useState<'' | 'busy' | 'free'>('');
  const [editing, setEditing] = useState<WorkerRecord | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [deleting, setDeleting] = useState<WorkerRecord | null>(null);

  const query: WorkerListParams = {
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(partner ? { provider: partner } : supplier !== 'all' ? { provider: supplier } : {}),
    ...(trade ? { trade } : {}),
    ...(iqama !== 'all' ? { iqama } : {}),
    active: showInactive ? 'all' : 'true',
    ...(today ? { today } : {}),
  };
  const { data, isLoading, isError, isFetching } = useQuery({ queryKey: ['workers', query], queryFn: () => workerService.list(query), placeholderData: keepPreviousData });
  const { data: partners } = useQuery({ queryKey: ['third-party', 'worker-picker'], queryFn: () => thirdPartyService.getAll({ per_page: 500 }), staleTime: 60_000 });
  const partnerOptions: ComboboxOption[] = useMemo(() => ((partners?.data as any)?.data ?? []).map((p: { id: string; name: string }) => ({ value: p.id, label: p.name })), [partners]);
  const tradeOptions: ComboboxOption[] = useMemo(() => (data?.trades ?? []).map((t) => ({ value: t, label: t })), [data?.trades]);
  const workers = data?.data ?? [];
  const s = data?.summary;

  // ?new=1 / ?edit=<id> (the dashboard's Iqama alert) open the form; ?partner=<id> (a partner's
  // Workers button) filters to that partner's people.
  useEffect(() => {
    const edit = params.get('edit');
    const fromPartner = params.get('partner');
    if (params.get('new') === '1') { setDraft({ ...EMPTY, provider_id: fromPartner ?? '' }); setEditing('new'); }
    else if (edit) workerService.get(edit).then((w) => { setDraft(draftOf(w)); setEditing(w); }).catch(() => toast.error('That worker is no longer in the register'));
    if (fromPartner) { setPartner(fromPartner); setSupplier('partner'); }
    if (params.get('new') || edit || fromPartner) { params.delete('new'); params.delete('edit'); params.delete('partner'); setParams(params, { replace: true }); }
  }, [params, setParams]);

  const open = (w: WorkerRecord | 'new') => { setDraft(w === 'new' ? EMPTY : draftOf(w)); setEditing(w); };
  const close = () => setEditing(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const payload = (): WorkerPayload => ({
    name: draft.name.trim(), trade: draft.trade.trim() || null, phone: draft.phone.trim() || null, nationality: draft.nationality.trim() || null,
    iqama_number: draft.iqama_number.trim() || null, iqama_expiry: draft.iqama_expiry || null,
    cost_per_hour: draft.cost_per_hour.trim() ? Number(draft.cost_per_hour) : null,
    cost_per_day: draft.cost_per_day.trim() ? Number(draft.cost_per_day) : null,
    provider_id: draft.provider_id || null, notes: draft.notes.trim() || null, is_active: draft.is_active,
  });
  const problem = draft.name.trim().length < 2 ? 'Name: at least 2 letters'
    : [draft.cost_per_hour, draft.cost_per_day].some((v) => v.trim() && !(Number(v) >= 0)) ? 'Costs must be numbers'
      : null;

  const save = useMutation({
    mutationFn: () => (editing === 'new' ? workerService.create(payload()) : workerService.update((editing as WorkerRecord).id, payload())),
    onSuccess: (w) => { qc.invalidateQueries({ queryKey: ['workers'] }); qc.invalidateQueries({ queryKey: ['operator-inbox', 'document-expiries'] }); toast.success(editing === 'new' ? `${w.name} added (${w.ref_id})` : 'Saved'); close(); },
    onError: (err) => toast.error(apiError(err, 'Could not save the worker')),
  });
  const remove = useMutation({
    mutationFn: (w: WorkerRecord) => workerService.remove(w.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['workers'] }); toast.success('Moved to the recycle bin'); setDeleting(null); close(); },
    onError: (err) => toast.error(apiError(err, 'Could not delete the worker')),
  });

  const filtered = !!(search.trim() || supplier !== 'all' || partner || trade || iqama !== 'all' || showInactive || today);
  const reset = () => { setSearch(''); setSupplier('all'); setPartner(''); setTrade(''); setIqama('all'); setShowInactive(false); setToday(''); };
  const exportCsv = () => downloadCSVTable(
    ['Ref', 'Name', 'Trade', 'Supplied by', 'Phone', 'Nationality', 'Iqama / ID', 'Iqama expiry', 'Cost per hour', 'Cost per day', 'Active'],
    workers.map((w) => [w.ref_id, w.name, w.trade, w.provider?.name ?? 'Own', w.phone, w.nationality, w.iqama_number, w.iqama_expiry?.slice(0, 10), w.cost_per_hour, w.cost_per_day, w.is_active ? 'Yes' : 'No']),
    'workers.csv',
  );

  // Which tile is the current filter, so the tile shows as selected.
  const onlyFilter = (k: 'partner' | 'busy' | 'due' | 'expired' | 'all') =>
    k === 'all' ? !filtered
      : k === 'partner' ? supplier === 'partner' && !partner && !today && iqama === 'all' && !trade && !search.trim()
        : k === 'busy' ? today === 'busy' && iqama === 'all' && supplier === 'all'
          : iqama === k && !today && supplier === 'all';
  const kpis = s ? [
    {
      key: 'all' as const, title: 'WORKERS', icon: Users, variant: 'slate' as const, value: s.total, description: `${s.own} our own · ${s.partner} from partners`,
      segments: s.total ? [{ label: 'Our own', value: s.own, count: s.own, color: '#64748B' }, { label: 'Partners', value: s.partner, count: s.partner, color: '#7C3AED' }] : undefined,
      onClick: reset,
    },
    { key: 'partner' as const, title: "PARTNERS' WORKERS", icon: Handshake, variant: 'purple' as const, value: s.partner, description: 'Third-party manpower', onClick: () => { reset(); setSupplier('partner'); } },
    { key: 'busy' as const, title: 'ON A JOB TODAY', icon: CalendarClock, variant: 'blue' as const, value: s.on_job_today, description: `${Math.max(0, s.total - s.on_job_today)} free today`, onClick: () => { reset(); setToday('busy'); } },
    { key: 'due' as const, title: `IQAMA DUE IN ${IQAMA_WARN_DAYS} DAYS`, icon: IdCard, variant: (s.iqama_due ? 'amber' : 'slate') as 'amber' | 'slate', value: s.iqama_due, description: s.iqama_due ? 'Renew soon' : 'None due', onClick: () => { reset(); setIqama('due'); } },
    { key: 'expired' as const, title: 'IQAMA EXPIRED', icon: ShieldAlert, variant: (s.iqama_expired ? 'rose' : 'slate') as 'rose' | 'slate', value: s.iqama_expired, description: s.iqama_expired ? 'Cannot work legally' : 'None expired', onClick: () => { reset(); setIqama('expired'); } },
  ] : [];

  return (
    <DashboardLayout active="/workers" title="Workers">
      <div className="px-4 sm:px-6 pb-8 w-full flex flex-col gap-5 animate-fade-in">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">Workers</h1>
            <p className="text-sm text-slate-500">Manpower for job orders: our own crew and partners' people.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="gap-1.5" onClick={exportCsv} disabled={!workers.length}><Download className="h-4 w-4" /> Export</Button>
            <Button className="gap-1.5" onClick={() => { open('new'); if (partner) setDraft({ ...EMPTY, provider_id: partner }); }}><Plus className="h-4 w-4" /> Add worker</Button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {!s ? Array.from({ length: 5 }, (_, i) => <div key={i} className="h-[118px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />)
            : kpis.map((k) => (
              <KpiCard key={k.key} title={k.title} icon={k.icon} variant={k.variant} value={k.value} description={k.description}
                trend="neutral" trendValue={k.description} progressSegments={k.segments} isActive={onlyFilter(k.key)} onClick={k.onClick} role="button" aria-label={`${k.title.toLowerCase()}: ${k.value}`} />
            ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, Iqama, phone, trade or partner" className="pl-9" aria-label="Search workers" />
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden" role="group" aria-label="Supplied by">
            {(['all', 'own', 'partner'] as Supplier[]).map((v) => (
              <button key={v} type="button" aria-pressed={supplier === v && !partner} onClick={() => { setSupplier(v); setPartner(''); }}
                className={cn('px-3 py-2 text-xs font-semibold', supplier === v && !partner ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800')}>
                {v === 'all' ? 'All' : v === 'own' ? 'Our own' : 'Partners'}
              </button>
            ))}
          </div>
          <Combobox options={partnerOptions} value={partner} onChange={(v) => { setPartner(v); if (v) setSupplier('partner'); }} placeholder="Any partner" triggerClassName="w-44" />
          <Combobox options={tradeOptions} value={trade} onChange={setTrade} placeholder="Any trade" triggerClassName="w-40" />
          <select aria-label="Iqama" value={iqama} onChange={(e) => setIqama(e.target.value as IqamaFilter)}
            className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-sm">
            <option value="all">Any Iqama</option><option value="due">Due in {IQAMA_WARN_DAYS} days</option><option value="expired">Expired</option><option value="missing">No expiry date</option>
          </select>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300"><Switch checked={showInactive} onCheckedChange={setShowInactive} /> Show inactive</label>
          {today && (
            <Chip tone="info" icon={CalendarClock} trailing={<X className="h-3.5 w-3.5" />} onClick={() => setToday('')} role="button" aria-label="Clear the today filter">
              {today === 'busy' ? 'On a job today' : 'Free today'}
            </Chip>
          )}
          {filtered && <Button variant="ghost" size="sm" className="gap-1" onClick={reset}><X className="h-3.5 w-3.5" /> Clear</Button>}
        </div>

        <div className={cn('rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto transition-opacity', isFetching && !isLoading && 'opacity-70')}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="px-3 py-2.5 font-bold">Worker</th>
                <th className="px-3 py-2.5 font-bold">Supplied by</th>
                <th className="px-3 py-2.5 font-bold">Phone</th>
                <th className="px-3 py-2.5 font-bold">Iqama / ID</th>
                <th className="px-3 py-2.5 font-bold text-right">Cost</th>
                <th className="px-3 py-2.5" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={6} className="px-3 py-10 text-center text-slate-500">Loading workers…</td></tr>
              ) : isError ? (
                <tr><td colSpan={6} className="px-3 py-10 text-center text-rose-600">Could not load the workers.</td></tr>
              ) : !workers.length ? (
                <tr><td colSpan={6} className="px-3 py-12 text-center">
                  <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800"><HardHat className="h-6 w-6 text-slate-500" /></div>
                  <p className="mt-3 font-semibold text-slate-800 dark:text-slate-100">{filtered ? 'No worker matches these filters' : 'No workers yet'}</p>
                  <p className="mt-1 text-xs text-slate-500">{filtered ? 'Try fewer filters, or clear them to see everyone.' : 'Add your own crew and the people partners supply, then name them on job orders.'}</p>
                  {filtered
                    ? <Button className="mt-3 gap-1.5" size="sm" variant="outline" onClick={reset}><X className="h-4 w-4" /> Clear filters</Button>
                    : <Button className="mt-3 gap-1.5" size="sm" onClick={() => open('new')}><Plus className="h-4 w-4" /> Add worker</Button>}
                </td></tr>
              ) : workers.map((w) => (
                <tr key={w.id} className={cn('border-b border-slate-100 dark:border-slate-800 last:border-0 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer', !w.is_active && 'opacity-60',
                  w.is_active && w.iqama_status === 'expired' && 'shadow-[inset_3px_0_0_#E11D48]', w.is_active && w.iqama_status === 'due' && 'shadow-[inset_3px_0_0_#D97706]')} onClick={() => open(w)}>
                  <td className="px-3 py-2.5">
                    <div className="flex items-start gap-3">
                    <WorkerAvatar name={w.name} partner={!!w.provider} iqama={w.is_active ? w.iqama_status : undefined} />
                    <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{w.name}{!w.is_active && <Chip size="sm" className="ml-2 align-middle">Inactive</Chip>}</div>
                    <div className="text-xs text-slate-500">{[w.ref_id, w.trade, w.nationality].filter(Boolean).join(' · ')}</div>
                    {w.today && (
                      <Chip asChild tone="info" size="sm" icon={CalendarClock} className="mt-1">
                        <Link to={`/orders/${w.today.order_id}`} onClick={(e) => e.stopPropagation()}>Today: {w.today.order_ref ?? 'order'} · {w.today.what}</Link>
                      </Chip>
                    )}
                    </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <CueChip look={supplierLook(w.provider?.name)} icon={w.provider ? Handshake : HardHat} size="md" />
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300">{w.phone ?? '—'}</td>
                  <td className="px-3 py-2.5">
                    <div className="tabular-nums text-slate-700 dark:text-slate-300">{w.iqama_number ?? '—'}</div>
                    <CueChip look={iqamaLook(w)} className="mt-0.5" />
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300">
                    {[sar(w.cost_per_hour) && `${sar(w.cost_per_hour)}/h`, sar(w.cost_per_day) && `${sar(w.cost_per_day)}/day`].filter(Boolean).join(' · ') || '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <Button variant="ghost" size="icon" aria-label={`Edit ${w.name}`} onClick={() => open(w)}><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" aria-label={`Delete ${w.name}`} onClick={() => setDeleting(w)}><Trash2 className="h-4 w-4 text-slate-500" /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Sheet open={!!editing} onOpenChange={(o) => { if (!o) close(); }}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto p-6">
          <SheetHeader>
            <SheetTitle>{editing === 'new' ? 'Add worker' : (editing as WorkerRecord | null)?.name}</SheetTitle>
            <SheetDescription>{editing === 'new' ? 'Our own crew, or a person a partner supplies.' : (editing as WorkerRecord | null)?.ref_id}</SheetDescription>
          </SheetHeader>
          <form className="flex flex-col gap-4 py-4 pb-20" onSubmit={(e) => { e.preventDefault(); if (!problem) save.mutate(); }}>
            <Field label="Name" htmlFor="w-name"><Input id="w-name" value={draft.name} onChange={(e) => set({ name: e.target.value })} autoFocus /></Field>
            <Field label="Trade" htmlFor="w-trade" hint="Pick or type, e.g. Rigger, Crane operator">
              <Input id="w-trade" list="w-trades" value={draft.trade} onChange={(e) => set({ trade: e.target.value })} />
              <datalist id="w-trades">{(data?.trades ?? []).map((t) => <option key={t} value={t} />)}</datalist>
            </Field>
            <Field label="Supplied by" htmlFor="w-supplier">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden w-fit" role="group" id="w-supplier">
                <button type="button" aria-pressed={!draft.provider_id} onClick={() => set({ provider_id: '' })} className={cn('px-3 py-2 text-xs font-semibold', !draft.provider_id ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 dark:text-slate-300')}>Our own</button>
                <button type="button" aria-pressed={!!draft.provider_id} onClick={() => set({ provider_id: draft.provider_id || partnerOptions[0]?.value || '' })} className={cn('px-3 py-2 text-xs font-semibold', draft.provider_id ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 dark:text-slate-300')}>A partner</button>
              </div>
              {!!draft.provider_id && <Combobox options={partnerOptions} value={draft.provider_id} onChange={(v) => set({ provider_id: v })} placeholder="Pick the partner" className="mt-2" />}
              {!partnerOptions.length && <p className="text-xs text-slate-500 mt-1">Add partners on Third-party fleet first.</p>}
            </Field>
            <Field label="Phone" htmlFor="w-phone"><PhoneInput id="w-phone" value={draft.phone} onChange={(v) => set({ phone: v })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Iqama / ID number" htmlFor="w-iqama"><Input id="w-iqama" inputMode="numeric" value={draft.iqama_number} onChange={(e) => set({ iqama_number: e.target.value })} /></Field>
              <Field label="Iqama expiry" htmlFor="w-expiry"><DatePicker id="w-expiry" value={draft.iqama_expiry || null} onChange={(d) => set({ iqama_expiry: d ? ymd(d) : '' })} clearable /></Field>
            </div>
            <Field label="Nationality" htmlFor="w-nat"><Input id="w-nat" value={draft.nationality} onChange={(e) => set({ nationality: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Cost per hour (SAR)" htmlFor="w-ch"><Input id="w-ch" inputMode="decimal" value={draft.cost_per_hour} onChange={(e) => set({ cost_per_hour: e.target.value })} /></Field>
              <Field label="Cost per day (SAR)" htmlFor="w-cd"><Input id="w-cd" inputMode="decimal" value={draft.cost_per_day} onChange={(e) => set({ cost_per_day: e.target.value })} /></Field>
            </div>
            {!!draft.provider_id && <p className="-mt-2 text-xs text-slate-500">A partner's worker is paid through the partner's cost on the order; these are for reference.</p>}
            <Field label="Notes" htmlFor="w-notes"><textarea id="w-notes" rows={3} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" /></Field>
            <label className="inline-flex items-center gap-2 text-sm font-medium"><Switch checked={draft.is_active} onCheckedChange={(v) => set({ is_active: v })} /> Active (can be put on jobs)</label>
            {problem && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">{problem}</p>}
            {editing && editing !== 'new' && <WorkerJobs id={editing.id} />}
            <SheetFooter className="flex-row gap-2 sm:justify-between">
              {editing !== 'new' && editing && <Button type="button" variant="ghost" className="gap-1.5 text-rose-600" onClick={() => setDeleting(editing as WorkerRecord)}><Trash2 className="h-4 w-4" /> Delete</Button>}
              <div className="flex gap-2 ml-auto">
                <Button type="button" variant="outline" onClick={close}>Cancel</Button>
                <Button type="submit" disabled={!!problem || save.isPending}>{save.isPending ? 'Saving…' : editing === 'new' ? 'Add worker' : 'Save'}</Button>
              </div>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      <ConfirmModal
        isOpen={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting)}
        title={`Delete ${deleting?.name ?? 'worker'}?`}
        message="They move to the recycle bin and can be restored from there."
        confirmLabel="Delete"
        isDestructive
        isLoading={remove.isPending}
      />
    </DashboardLayout>
  );
}

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-xs font-semibold text-slate-700 dark:text-slate-300">{label}</label>
      {children}
      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

/** The work entries a worker is named on, latest first (crews on job orders). */
function WorkerJobs({ id }: { id: string }) {
  const { data, isLoading } = useQuery({ queryKey: ['workers', 'one', id], queryFn: () => workerService.get(id) });
  const jobs = data?.jobs ?? [];
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return (
    <div className="flex flex-col gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
      <div className="text-sm font-semibold">Jobs</div>
      {isLoading ? <p className="text-xs text-slate-500">Loading…</p>
        : !jobs.length ? <p className="text-xs text-slate-500">Not named on any job order yet. Name crews from an order's work list.</p>
          : (
            <ul className="flex flex-col gap-1.5">
              {jobs.slice(0, 12).map((j) => (
                <li key={j.work_id}>
                  <Link to={`/orders/${j.order_id}`} className={cn('flex items-center gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs hover:bg-slate-100 dark:hover:bg-slate-800', j.status === 'Cancelled' && 'opacity-60')}>
                    {j.is_lead && <Crown className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-slate-800 dark:text-slate-100 truncate">{j.order_ref ?? 'Order'} · {j.what} {j.work_no}{j.role ? ` · ${j.role}` : ''}</span>
                      <span className="block text-slate-500 truncate">{[j.customer, j.first_day ? `${day(j.first_day)}${j.last_day && j.last_day !== j.first_day ? ` – ${day(j.last_day)}` : ''}` : 'No date yet'].filter(Boolean).join(' · ')}</span>
                    </span>
                    <CueChip look={workLook(j.status)} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
    </div>
  );
}
