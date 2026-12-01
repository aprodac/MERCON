/**
 * Crew picker for one work entry of a job order (Multi-service phase 2): name the crew — or a
 * machine's operator — from the workers register. Only our own people on our own lines, only the
 * line's partner's people on a partner line (the server enforces the same). A manpower crew can't
 * name more people than it is for. Someone booked on another work entry the same day is shown in
 * amber; saving such a crew asks "Name anyway".
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Check, Crown, Handshake, HardHat, Plus, Search } from 'lucide-react';
import { crewLook, iqamaLook, memberLook, supplierLook, type CrewClash, type CrewOptions, type CrewPayload } from '@mercon/shared-types';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { jobOrderService, type JobOrder, type JobOrderLine, type JobOrderWork } from '@/services/jobOrderService';
import { CueChip, WorkerAvatar, apiError, clashText, daysText } from './orderUi';

type Pick = { worker_id: string; role: string; is_lead: boolean };

/** A picked person's row, tinted by their state (memberLook). */
const CARD_TONE: Record<string, string> = {
  bad: 'border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30',
  warn: 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30',
  partner: 'border-violet-100 bg-violet-50/60 dark:border-violet-900 dark:bg-violet-950/20',
  quiet: 'border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/60',
};


export default function CrewSheet({ order, line, work, onClose, onSaved }: {
  order: JobOrder; line: JobOrderLine; work: JobOrderWork | null;
  onClose: () => void; onSaved: (o: JobOrder, msg: string) => void;
}) {
  return (
    <Sheet open={!!work} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="w-full sm:max-w-lg p-0 flex flex-col">
        {work && <CrewForm key={work.id} order={order} line={line} work={work} onClose={onClose} onSaved={onSaved} />}
      </SheetContent>
    </Sheet>
  );
}

function CrewForm({ order, line, work, onClose, onSaved }: {
  order: JobOrder; line: JobOrderLine; work: JobOrderWork; onClose: () => void; onSaved: (o: JobOrder, msg: string) => void;
}) {
  const isCrew = line.service === 'Manpower';
  const q = useQuery({ queryKey: ['job-orders', 'crew-options', work.id], queryFn: () => jobOrderService.crewOptions(order.id, work.id) });
  const [picks, setPicks] = useState<Pick[]>(() => (work.members ?? []).map((m) => ({ worker_id: m.id, role: m.role ?? '', is_lead: m.is_lead })));
  const [search, setSearch] = useState('');
  const [clashes, setClashes] = useState<{ name: string; with: CrewClash[] }[] | null>(null);
  const limit = isCrew ? work.headcount : null;
  const full = limit != null && picks.length >= limit;

  const opts: CrewOptions | undefined = q.data;
  const byId = useMemo(() => new Map((opts?.workers ?? []).map((w) => [w.id, w])), [opts]);
  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (opts?.workers ?? [])
      .filter((w) => !w.unavailable || picks.some((p) => p.worker_id === w.id))
      .filter((w) => !s || [w.name, w.trade, w.ref_id, w.phone].some((v) => (v ?? '').toLowerCase().includes(s)))
      // Free people first, then the double-booked, each by name
      .sort((a, b) => Number(a.clashes.length > 0) - Number(b.clashes.length > 0) || a.name.localeCompare(b.name));
  }, [opts, search, picks]);

  const toggle = (id: string) => {
    setClashes(null);
    setPicks((p) => (p.some((x) => x.worker_id === id) ? p.filter((x) => x.worker_id !== id)
      : full ? p : [...p, { worker_id: id, role: '', is_lead: p.length === 0 }]));
  };
  const setLead = (id: string) => setPicks((p) => p.map((x) => ({ ...x, is_lead: x.worker_id === id ? !x.is_lead : false })));
  const setRole = (id: string, role: string) => setPicks((p) => p.map((x) => (x.worker_id === id ? { ...x, role } : x)));

  const save = useMutation({
    mutationFn: (allow: boolean) => {
      const payload: CrewPayload = { members: picks.map((p) => ({ worker_id: p.worker_id, role: p.role.trim() || null, is_lead: p.is_lead })), allow_clash: allow };
      return jobOrderService.setCrew(order.id, work.id, payload);
    },
    onSuccess: (o) => onSaved(o, picks.length ? `${isCrew ? 'Crew' : 'Operator'} saved.` : `${isCrew ? 'Crew' : 'Operator'} cleared.`),
    onError: (err: any) => {
      const e = err?.response?.data?.error;
      if (e?.code === 'CREW_CLASH') setClashes(e.details?.clashes ?? []);
      else toast.error(apiError(err, 'Could not save the crew'));
    },
  });

  const title = `${work.resource_label || `${isCrew ? 'Crew' : line.resource_type ?? 'Machine'} ${work.work_no}`}`;
  const partner = opts?.supplier.kind === 'partner';
  return (
    <>
      <SheetHeader className="px-6 pt-6 pb-4 border-b border-slate-100 dark:border-slate-800">
        <SheetTitle>{isCrew ? 'Crew' : 'Operator'} · {title}</SheetTitle>
        <SheetDescription asChild>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {opts && <CueChip look={partner ? supplierLook(opts.supplier.partner?.name ?? 'Partner') : { ...supplierLook(null), label: 'Our own people' }} icon={partner ? Handshake : HardHat} />}
            {opts && <span className="text-slate-500">{daysText(opts.days)}</span>}
            {limit != null && <CueChip look={crewLook(picks.length, limit)} />}
          </div>
        </SheetDescription>
      </SheetHeader>

      <div className="flex-1 overflow-y-auto px-6 py-4 flex flex-col gap-4">
        {picks.length > 0 && (
          <div className="flex flex-col gap-2">
            {picks.map((p) => {
              const w = byId.get(p.worker_id) ?? work.members?.find((m) => m.id === p.worker_id);
              if (!w) return null;
              return (
                <div key={p.worker_id} className={cn('flex items-center gap-2 rounded-lg border px-3 py-2', CARD_TONE[memberLook(w).cue] ?? CARD_TONE.quiet)}>
                  <button type="button" onClick={() => setLead(p.worker_id)} aria-pressed={p.is_lead} aria-label={`${w.name} leads`}
                    title={p.is_lead ? 'Leads the crew' : 'Make lead'}
                    className={cn('grid place-items-center h-7 w-7 rounded-full shrink-0', p.is_lead ? 'bg-amber-400 text-white' : 'text-slate-400 hover:text-amber-500')}>
                    <Crown className="h-3.5 w-3.5" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{w.name}{w.unavailable ? <span className="ml-1 text-xs font-normal text-slate-500">(no longer available)</span> : null}</div>
                    {w.iqama_status === 'expired' && <div className="text-xs font-semibold text-rose-700 dark:text-rose-300 truncate">Iqama expired: can't work legally</div>}
                    {w.clashes.length > 0 && <div className="text-xs text-amber-800 dark:text-amber-300 truncate">Also on {clashText(w.clashes[0])}</div>}
                  </div>
                  <Input aria-label={`${w.name}'s role`} value={p.role} placeholder={w.trade ?? 'Role'} onChange={(e) => setRole(p.worker_id, e.target.value)} className="h-8 w-32 text-xs" />
                  <Button size="sm" variant="ghost" className="h-8 px-2 text-slate-500" onClick={() => toggle(p.worker_id)}>Remove</Button>
                </div>
              );
            })}
          </div>
        )}

        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, trade, phone" className="pl-8 h-9" aria-label="Search workers" />
        </div>

        {q.isLoading ? <p className="text-sm text-slate-500">Loading workers…</p>
          : q.isError ? <p className="text-sm text-rose-600">{apiError(q.error, 'Could not load the workers')}</p>
            : !shown.length ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center">
                <div className="grid h-11 w-11 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800"><HardHat className="h-5 w-5 text-slate-500" /></div>
                <p className="text-sm font-semibold">{search ? 'No worker matches' : partner ? `No workers from ${opts?.supplier.partner?.name ?? 'this partner'} yet` : 'No workers yet'}</p>
                <Button asChild size="sm" variant="outline" className="gap-1"><Link to={`/workers?new=1${partner && opts?.supplier.partner ? `&partner=${opts.supplier.partner.id}` : ''}`} target="_blank"><Plus className="h-3.5 w-3.5" /> Add worker</Link></Button>
              </div>
            ) : (
              <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
                {shown.map((w) => {
                  const on = picks.some((p) => p.worker_id === w.id);
                  const iq = w.iqama_status === 'expired' || w.iqama_status === 'due' ? iqamaLook(w) : null;
                  const blocked = !on && full;
                  return (
                    <li key={w.id}>
                      <button type="button" onClick={() => toggle(w.id)} disabled={blocked} aria-pressed={on}
                        className={cn('w-full flex items-center gap-3 py-2.5 text-left rounded-md px-1', blocked ? 'opacity-50 cursor-not-allowed' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50')}>
                        <span className={cn('grid place-items-center h-5 w-5 rounded-md border shrink-0', on ? 'bg-primary border-primary text-white' : 'border-slate-300 dark:border-slate-600')}>{on && <Check className="h-3.5 w-3.5" />}</span>
                        <WorkerAvatar name={w.name} partner={!!w.provider} iqama={w.iqama_status} size={34} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold truncate">{w.name}</span>
                          <span className="block text-xs text-slate-500 truncate">{[w.trade, w.ref_id].filter(Boolean).join(' · ')}</span>
                          {w.clashes.length > 0 && <span className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-amber-800 dark:text-amber-300"><AlertTriangle className="h-3 w-3 shrink-0" /><span className="truncate">Booked: {clashText(w.clashes[0])}{w.clashes.length > 1 ? ` +${w.clashes.length - 1}` : ''}</span></span>}
                        </span>
                        {iq && <CueChip look={iq} short />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
        {full && <p className="text-xs text-slate-500">This crew is for {limit} {limit === 1 ? 'person' : 'people'}. Change the number of people on the work to name more.</p>}
      </div>

      <div className="border-t border-slate-100 dark:border-slate-800 px-6 py-4 flex flex-col gap-3">
        {clashes && clashes.length > 0 && (
          <div role="alert" className="rounded-lg bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="h-4 w-4" /> Double booking</div>
            <ul className="mt-1 text-xs">{clashes.map((c) => <li key={c.name}>{c.name}: {clashText(c.with[0])}</li>)}</ul>
          </div>
        )}
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {clashes?.length
            ? <Button disabled={save.isPending} onClick={() => save.mutate(true)} className="bg-amber-600 hover:bg-amber-700">Name anyway</Button>
            : <Button disabled={save.isPending || !q.data} onClick={() => save.mutate(false)}>{save.isPending ? 'Saving…' : 'Save'}</Button>}
        </div>
      </div>
    </>
  );
}
