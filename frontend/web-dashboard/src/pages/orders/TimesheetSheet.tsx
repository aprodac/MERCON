/**
 * Daily timesheets of one work entry (Multi-service phase 3): pick a day, fill each crew member's
 * start, finish and break (hours work themselves out; type hours to override), save, then the
 * client signs that day. A signed day is read-only and shows the signature; taking it off needs a
 * reason. Only signed days are billed: hours on hour lines, person-days on day lines.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CalendarPlus, Check, CircleDot, Lock, PenLine, Plus, Save, Trash2, Undo2 } from 'lucide-react';
import { sheetHours, timesheetDayLook, type Cue, type TimesheetDay, type TimesheetView } from '@mercon/shared-types';
import { Chip } from '@/components/ui/chip';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { jobOrderService, type JobOrder, type JobOrderWork } from '@/services/jobOrderService';
import SignaturePad from './SignaturePad';
import { apiError } from './orderUi';

/** Day tabs and the day's status line, by timesheetDayLook: signed green, to sign amber, not filled grey. */
const DAY_TAB: Partial<Record<Cue, { tab: string; on: string; icon: string }>> = {
  good: { tab: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900', on: 'ring-2 ring-emerald-600 dark:ring-emerald-400', icon: 'text-emerald-600' },
  warn: { tab: 'bg-amber-50 text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900', on: 'ring-2 ring-amber-500', icon: 'text-amber-500' },
  quiet: { tab: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700', on: 'ring-2 ring-slate-700 dark:ring-slate-300', icon: 'text-slate-400' },
};

type Row = { key: string; worker_id: string | null; name: string; label: string; start_time: string; end_time: string; break_minutes: string; hours: string; notes: string };

const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
let seq = 0;
const k = () => `r${++seq}`;

export default function TimesheetSheet({ order, work, onClose, onChange }: {
  order: JobOrder; work: JobOrderWork | null; onClose: () => void; onChange: (o: JobOrder, msg: string) => void;
}) {
  return (
    <Sheet open={!!work} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="w-full sm:max-w-3xl p-0 flex flex-col">
        {work && <Timesheets key={work.id} order={order} workId={work.id} onChange={onChange} />}
      </SheetContent>
    </Sheet>
  );
}

function Timesheets({ order, workId, onChange }: { order: JobOrder; workId: string; onChange: (o: JobOrder, msg: string) => void }) {
  const qc = useQueryClient();
  const key = ['job-orders', 'timesheets', workId];
  const q = useQuery({ queryKey: key, queryFn: () => jobOrderService.timesheets(order.id, workId) });
  const [picked, setPicked] = useState<string | null>(null);
  const [extraDay, setExtraDay] = useState<string | null>(null);
  const v = q.data;

  const days = useMemo(() => {
    if (!v) return [] as TimesheetDay[];
    const list = [...v.days];
    if (extraDay && !list.some((d) => d.day === extraDay)) list.push({ day: extraDay, rows: [], signoff: null, total_hours: 0 });
    return list.sort((a, b) => a.day.localeCompare(b.day));
  }, [v, extraDay]);
  // Open on the first day still to do (filled not signed, else empty), else the last day.
  const current = picked ?? (days.find((d) => d.rows.length && !d.signoff) ?? days.find((d) => !d.rows.length) ?? days[days.length - 1])?.day ?? null;
  const day = days.find((d) => d.day === current) ?? null;

  const done = (o: JobOrder, msg: string) => { qc.invalidateQueries({ queryKey: key }); onChange(o, msg); };
  const unit = v?.work.rate_unit === 'Hour' ? 'h' : v?.work.rate_unit === 'Day' ? 'person-days' : '';

  return (
    <>
      <SheetHeader className="px-6 pt-6 pb-4 border-b border-slate-100 dark:border-slate-800">
        <SheetTitle>Timesheets · {v ? `${v.work.resource_label || `${v.work.service === 'Manpower' ? 'Crew' : v.work.what} ${v.work.work_no}`} · ${v.work.what}` : '…'}</SheetTitle>
        <SheetDescription asChild>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {v?.summary
              ? <Chip tone="positive" size="sm" icon={Check}>{v.summary.units} {unit} signed · {v.summary.days_signed} day{v.summary.days_signed === 1 ? '' : 's'}</Chip>
              : <span className="text-slate-500">Nothing signed yet{v?.work.rate_unit === 'Job' ? ' (billed as a whole job)' : ''}</span>}
            {v && v.days.filter((d) => d.rows.length && !d.signoff).length > 0 && (
              <Chip tone="warning" size="sm" icon={PenLine}>{v.days.filter((d) => d.rows.length && !d.signoff).length} to sign</Chip>
            )}
            {v?.locked && <Chip tone="neutral" size="sm" icon={Lock}>{v.locked}</Chip>}
          </div>
        </SheetDescription>
      </SheetHeader>

      {q.isLoading ? <p className="px-6 py-6 text-sm text-slate-500">Loading…</p>
        : q.isError || !v ? <p className="px-6 py-6 text-sm text-rose-600">{apiError(q.error, 'Could not load the timesheets')}</p>
          : (
            <div className="flex-1 overflow-y-auto px-6 py-4 flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Days">
                {days.map((d) => {
                  const look = timesheetDayLook(d);
                  const t = DAY_TAB[look.cue] ?? DAY_TAB.quiet!;
                  return (
                    <button key={d.day} type="button" role="tab" aria-selected={d.day === current} onClick={() => setPicked(d.day)} title={look.label}
                      className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors', t.tab, d.day === current && t.on)}>
                      {look.cue === 'good' ? <Check className={cn('h-3.5 w-3.5', t.icon)} /> : look.cue === 'warn' ? <PenLine className={cn('h-3 w-3', t.icon)} /> : <CircleDot className={cn('h-3 w-3', t.icon)} />}
                      {dayLabel(d.day)}
                      {d.total_hours > 0 && <span className="opacity-70 tabular-nums">{d.total_hours} h</span>}
                    </button>
                  );
                })}
                {!v.locked && (
                  <label className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                    <CalendarPlus className="h-3.5 w-3.5" /> Other day
                    <input type="date" max={v.today} className="sr-only" aria-label="Other day"
                      onChange={(e) => { if (e.target.value) { setExtraDay(e.target.value); setPicked(e.target.value); } }} />
                  </label>
                )}
              </div>

              {!days.length ? <p className="text-sm text-slate-500">No days yet: the work hasn't reached its first day. Pick another day if it started early.</p>
                : day && (day.signoff
                  ? <SignedDay key={day.day} order={order} workId={workId} view={v} day={day} onDone={done} />
                  : <OpenDay key={day.day} order={order} workId={workId} view={v} day={day} allDays={days} onDone={done} />)}
            </div>
          )}
    </>
  );
}

function OpenDay({ order, workId, view, day, allDays, onDone }: {
  order: JobOrder; workId: string; view: TimesheetView; day: TimesheetDay; allDays: TimesheetDay[]; onDone: (o: JobOrder, msg: string) => void;
}) {
  const locked = !!view.locked;
  // An empty day starts with the crew, on the times of the last filled day (or blank).
  const initial = (): Row[] => {
    if (day.rows.length) {
      return day.rows.map((r) => ({ key: k(), worker_id: r.worker?.id ?? null, name: r.worker?.name ?? '', label: r.label ?? '', start_time: r.start_time ?? '', end_time: r.end_time ?? '',
        break_minutes: String(r.break_minutes || ''), hours: r.start_time && r.end_time ? '' : String(r.hours), notes: r.notes ?? '' }));
    }
    const prev = [...allDays].reverse().find((d) => d.day < day.day && d.rows.length);
    const timesOf = (wid: string | null, label: string) => prev?.rows.find((r) => (wid ? r.worker?.id === wid : r.label === label));
    const people = view.crew.length ? view.crew.map((c) => ({ worker_id: c.id as string | null, name: c.name, label: '' }))
      : view.work.service === 'Equipment' ? [{ worker_id: null, name: '', label: view.work.resource_label || view.work.what }] : [];
    return people.map((p) => {
      const t = timesOf(p.worker_id, p.label);
      return { key: k(), ...p, start_time: t?.start_time ?? '', end_time: t?.end_time ?? '', break_minutes: t?.break_minutes ? String(t.break_minutes) : '', hours: '', notes: '' };
    });
  };
  const [rows, setRows] = useState<Row[]>(initial);
  const [dirty, setDirty] = useState(!day.rows.length && rows.length > 0);
  const set = (key: string, p: Partial<Row>) => { setDirty(true); setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r))); };
  const unused = view.crew.filter((c) => !rows.some((r) => r.worker_id === c.id));
  const hoursOf = (r: Row) => (r.hours.trim() !== '' ? Number(r.hours) : sheetHours(r.start_time, r.end_time, Number(r.break_minutes || 0)));
  const total = rows.reduce((a, r) => a + (hoursOf(r) ?? 0), 0);
  const problem = rows.map((r, i) => (!r.worker_id && !r.label.trim() ? `Row ${i + 1}: who or which machine?` : hoursOf(r) == null ? `${r.name || r.label || `Row ${i + 1}`}: start and finish, or hours` : null)).find(Boolean) ?? null;

  const save = useMutation({
    mutationFn: () => jobOrderService.saveTimesheetDay(order.id, workId, day.day, {
      rows: rows.map((r) => ({
        worker_id: r.worker_id, label: r.worker_id ? null : r.label.trim(), start_time: r.start_time || null, end_time: r.end_time || null,
        break_minutes: Number(r.break_minutes || 0), hours: r.hours.trim() !== '' ? Number(r.hours) : null, notes: r.notes.trim() || null,
      })),
    }),
    onSuccess: (o) => { setDirty(false); onDone(o, rows.length ? `${dayLabel(day.day)} saved` : `${dayLabel(day.day)} cleared`); },
    onError: (e) => toast.error(apiError(e, 'Could not save the day')),
  });

  const [signer, setSigner] = useState('');
  const [role, setRole] = useState('');
  const [signature, setSignature] = useState<string | null>(null);
  const sign = useMutation({
    mutationFn: () => jobOrderService.signTimesheetDay(order.id, workId, day.day, { signer_name: signer.trim(), signer_role: role.trim() || null, signature: signature! }),
    onSuccess: (o) => onDone(o, `${dayLabel(day.day)} signed by ${signer.trim()}`),
    onError: (e) => toast.error(apiError(e, 'Could not sign')),
  });
  const saved = day.rows.length > 0 && !dirty;

  const cell = 'h-8 text-xs px-2';
  return (
    <div className="flex flex-col gap-4">
      <DayStatus cue={saved ? 'warn' : 'quiet'} text={saved ? `${dayLabel(day.day)} · ${day.total_hours} h saved, waiting for the client's signature` : day.rows.length ? `${dayLabel(day.day)} · changes not saved yet` : `${dayLabel(day.day)} · not filled yet${locked ? '' : ': fill the hours and save, then the client signs'}`} />
      <div className="overflow-x-auto rounded-lg ring-1 ring-slate-200 dark:ring-slate-800">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50 dark:bg-slate-800/60">
              <th className="px-2 py-2 font-bold">Who</th><th className="px-2 py-2 font-bold">Start</th><th className="px-2 py-2 font-bold">Finish</th>
              <th className="px-2 py-2 font-bold">Break (min)</th><th className="px-2 py-2 font-bold text-right">Hours</th><th className="px-2 py-2 font-bold">Note</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const h = sheetHours(r.start_time, r.end_time, Number(r.break_minutes || 0));
              return (
                <tr key={r.key} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="px-2 py-1.5 min-w-[140px]">
                    {r.worker_id ? <span className="font-semibold text-slate-800 dark:text-slate-100">{r.name}</span>
                      : <Input aria-label="Who or which machine" value={r.label} disabled={locked} onChange={(e) => set(r.key, { label: e.target.value })} placeholder="Machine / name" className={cell} />}
                  </td>
                  <td className="px-2 py-1.5"><Input type="time" aria-label={`${r.name || r.label} start`} value={r.start_time} disabled={locked} onChange={(e) => set(r.key, { start_time: e.target.value })} className={cn(cell, 'w-24')} /></td>
                  <td className="px-2 py-1.5"><Input type="time" aria-label={`${r.name || r.label} finish`} value={r.end_time} disabled={locked} onChange={(e) => set(r.key, { end_time: e.target.value })} className={cn(cell, 'w-24')} /></td>
                  <td className="px-2 py-1.5"><Input type="number" min={0} step={15} aria-label={`${r.name || r.label} break`} value={r.break_minutes} disabled={locked} onChange={(e) => set(r.key, { break_minutes: e.target.value })} className={cn(cell, 'w-20')} /></td>
                  <td className="px-2 py-1.5 text-right"><Input type="number" min={0} max={24} step={0.25} aria-label={`${r.name || r.label} hours`} value={r.hours} placeholder={h != null ? String(h) : '—'} disabled={locked} onChange={(e) => set(r.key, { hours: e.target.value })} className={cn(cell, 'w-20 ml-auto text-right tabular-nums')} /></td>
                  <td className="px-2 py-1.5"><Input aria-label="Note" value={r.notes} disabled={locked} onChange={(e) => set(r.key, { notes: e.target.value })} className={cell} /></td>
                  <td className="px-1 py-1.5">{!locked && <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-slate-400" aria-label="Remove row" onClick={() => { setDirty(true); setRows((rs) => rs.filter((x) => x.key !== r.key)); }}><Trash2 className="h-3.5 w-3.5" /></Button>}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">{view.crew.length ? 'No one on this day yet.' : 'Name the crew first, or add a row.'}</td></tr>}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40">
              <td colSpan={4} className="px-2 py-2">
                {!locked && (
                  <div className="flex flex-wrap gap-1">
                    {unused.map((c) => <Button key={c.id} size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => { setDirty(true); setRows((rs) => [...rs, { key: k(), worker_id: c.id, name: c.name, label: '', start_time: '', end_time: '', break_minutes: '', hours: '', notes: '' }]); }}><Plus className="h-3 w-3" />{c.name}</Button>)}
                    <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => { setDirty(true); setRows((rs) => [...rs, { key: k(), worker_id: null, name: '', label: view.work.service === 'Equipment' ? (view.work.resource_label || view.work.what) : '', start_time: '', end_time: '', break_minutes: '', hours: '', notes: '' }]); }}><Plus className="h-3 w-3" />{view.work.service === 'Equipment' ? 'Machine hours' : 'Someone else'}</Button>
                  </div>
                )}
              </td>
              <td className="px-2 py-2 text-right font-bold tabular-nums">{Math.round(total * 100) / 100} h</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>

      {!locked && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {problem && dirty && <span className="mr-auto text-xs font-semibold text-amber-700 dark:text-amber-300">{problem}</span>}
          <Button className="gap-1.5" variant={saved ? 'outline' : 'default'} disabled={save.isPending || !!problem || (!dirty && day.rows.length > 0)} onClick={() => save.mutate()}>
            <Save className="h-4 w-4" />{save.isPending ? 'Saving…' : 'Save day'}
          </Button>
        </div>
      )}

      {!locked && (
        <section className={cn('rounded-xl border p-4 flex flex-col gap-3 transition-opacity', saved ? 'border-amber-300 bg-amber-50/40 dark:border-amber-800 dark:bg-amber-950/20' : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-800/30 opacity-60')} aria-label="Client sign-off">
          <div className="flex items-center gap-2 text-sm font-semibold"><PenLine className="h-4 w-4" /> Client sign-off · {dayLabel(day.day)}</div>
          {!saved && <p className="text-xs text-slate-500">Save the day first; the client signs what's saved.</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Input aria-label="Signer's name" placeholder="Signer's name" value={signer} disabled={!saved} onChange={(e) => setSigner(e.target.value)} />
            <Input aria-label="Signer's role" placeholder="Role (site engineer, foreman…)" value={role} disabled={!saved} onChange={(e) => setRole(e.target.value)} />
          </div>
          {saved && <SignaturePad onChange={setSignature} />}
          <div className="flex justify-end">
            <Button className="gap-1.5" disabled={!saved || signer.trim().length < 2 || !signature || sign.isPending} onClick={() => sign.mutate()}>
              <Check className="h-4 w-4" />{sign.isPending ? 'Signing…' : `Sign ${day.total_hours} h`}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

function SignedDay({ order, workId, view, day, onDone }: {
  order: JobOrder; workId: string; view: TimesheetView; day: TimesheetDay; onDone: (o: JobOrder, msg: string) => void;
}) {
  const s = day.signoff!;
  const [reason, setReason] = useState<string | null>(null);
  const unsign = useMutation({
    mutationFn: () => jobOrderService.unsignTimesheetDay(order.id, workId, day.day, reason!.trim()),
    onSuccess: (o) => onDone(o, `Signature taken off ${dayLabel(day.day)}`),
    onError: (e) => toast.error(apiError(e, 'Could not take the signature off')),
  });
  return (
    <div className="flex flex-col gap-4">
      <DayStatus cue="good" text={`${dayLabel(day.day)} · ${day.total_hours} h signed by ${s.signer_name}: locked and billed`} />
      <div className="overflow-x-auto rounded-lg ring-1 ring-emerald-200 dark:ring-emerald-900">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40">
              <th className="px-3 py-2 font-bold">Who</th><th className="px-3 py-2 font-bold">Start</th><th className="px-3 py-2 font-bold">Finish</th><th className="px-3 py-2 font-bold">Break</th><th className="px-3 py-2 font-bold text-right">Hours</th><th className="px-3 py-2 font-bold">Note</th>
            </tr>
          </thead>
          <tbody>
            {day.rows.map((r) => (
              <tr key={r.id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="px-3 py-2 font-semibold">{r.worker?.name ?? r.label}</td>
                <td className="px-3 py-2 tabular-nums">{r.start_time ?? '—'}</td>
                <td className="px-3 py-2 tabular-nums">{r.end_time ?? '—'}</td>
                <td className="px-3 py-2 tabular-nums">{r.break_minutes ? `${r.break_minutes} min` : '—'}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.hours}</td>
                <td className="px-3 py-2 text-slate-500">{r.notes ?? ''}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t border-slate-200 dark:border-slate-700"><td colSpan={4} /><td className="px-3 py-2 text-right font-bold tabular-nums">{day.total_hours} h</td><td /></tr></tfoot>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 p-4">
        <img src={s.signature} alt={`Signature of ${s.signer_name}`} className="h-20 max-w-[260px] rounded-md bg-white p-1 ring-1 ring-emerald-100 object-contain" />
        <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-col gap-0.5">
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-800 dark:text-emerald-300"><Check className="h-3.5 w-3.5" /> Signed by {s.signer_name}{s.signer_role ? ` · ${s.signer_role}` : ''}</span>
          <span>{new Date(s.signed_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{s.signed_by ? ` · taken by ${s.signed_by}` : ''}</span>
        </div>
        {!view.locked && (reason == null
          ? <Button size="sm" variant="ghost" className="ml-auto gap-1 text-slate-500" onClick={() => setReason('')}><Undo2 className="h-3.5 w-3.5" /> Take signature off</Button>
          : (
            <div className="ml-auto flex items-center gap-2">
              <Input autoFocus aria-label="Why take the signature off" placeholder="Why? (kept in the log)" value={reason} onChange={(e) => setReason(e.target.value)} className="h-8 w-56 text-xs" />
              <Button size="sm" variant="outline" disabled={reason.trim().length < 3 || unsign.isPending} onClick={() => unsign.mutate()}>Take off</Button>
              <Button size="sm" variant="ghost" onClick={() => setReason(null)}>Keep</Button>
            </div>
          ))}
      </div>
    </div>
  );
}

/** One line on what state the day is in, in its cue's colour. */
function DayStatus({ cue, text }: { cue: Cue; text: string }) {
  const Icon = cue === 'good' ? Check : cue === 'warn' ? PenLine : CircleDot;
  return (
    <div role="status" className={cn('flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold',
      cue === 'good' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
        : cue === 'warn' ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300')}>
      <Icon className="h-3.5 w-3.5 shrink-0" />{text}
    </div>
  );
}
