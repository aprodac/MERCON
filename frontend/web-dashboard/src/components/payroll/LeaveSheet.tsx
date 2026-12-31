import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { LEAVE_PAY, calendarDays, leaveOverlap, monthEnd, nextMonth, payR2, type LeaveType } from '@mercon/shared-types';

import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { LEAVE_KINDS, fail, leaveColor, monthLabel, plural, usePayrollInvalidation } from '@/lib/payroll';
import { cn } from '@/lib/utils';
import { payrollService, type Leave, type LeavePerson } from '@/services/payrollService';
import { Dot, Person } from './kit';
import { fieldLabel } from './PaidFrom';

export interface LeaveDraft { person: LeavePerson | null; leave: Leave | null; start: string }

/** Put someone on leave, change it, or take it away. Shows what it does to their leave and their pay. */
export function LeaveSheet({ open, people, approved, onClose }: { open: LeaveDraft | null; people: LeavePerson[]; approved: string[]; onClose: () => void }) {
  const invalidate = usePayrollInvalidation();
  const [who, setWho] = useState('');
  const [type, setType] = useState<LeaveType>('Annual');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [pay, setPay] = useState('100');
  const [note, setNote] = useState('');
  const leave = open?.leave ?? null;
  const key = open && `${open.person?.employee_id}|${leave?.id}|${open.start}`;
  useEffect(() => {
    if (!open) return;
    setWho(open.person?.employee_id ?? ''); setType(leave?.type ?? 'Annual'); setStart(leave?.start_date ?? open.start); setEnd(leave?.end_date ?? open.start);
    setPay(String(leave?.pay_percent ?? 100)); setNote(leave?.note ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const person = people.find((p) => p.employee_id === who);
  const chooseType = (t: LeaveType) => { setType(t); setPay(String(t === 'Sick' ? person?.sick_pay_percent ?? 100 : LEAVE_PAY[t])); };
  const days = start && end ? calendarDays(start, end) : 0;
  const lost = 100 - Number(pay);
  const months: string[] = [];
  if (days > 0 && days <= 366) for (let m = start.slice(0, 7); m <= end.slice(0, 7); m = nextMonth(m)) months.push(m);
  const cuts = lost > 0 ? months.map((m) => ({ m, days: payR2((leaveOverlap({ start_date: start, end_date: end }, `${m}-01`, monthEnd(m)) * lost) / 100) })) : [];
  const locked = cuts.find((c) => approved.includes(c.m));
  const b = person?.balance;
  const before = b ? payR2(b.left - b.booked + (leave?.type === 'Annual' && leave.employee_id === who ? leave.days : 0)) : null;
  const after = before !== null && type === 'Annual' ? payR2(before - days) : null;

  const save = useMutation({
    mutationFn: () => payrollService.saveLeave(who, leave?.id ?? null, { type, start_date: start, end_date: end, pay_percent: Number(pay), note: note.trim() || null }),
    onSuccess: () => { invalidate(); toast.success(leave ? 'Leave changed' : `${person?.name} is away for ${plural(days, 'day')}`); onClose(); },
    onError: fail,
  });
  const remove = useMutation({ mutationFn: () => payrollService.deleteLeave(who, leave!.id), onSuccess: () => { invalidate(); toast.success('Leave removed'); onClose(); }, onError: fail });
  const busy = save.isPending || remove.isPending;

  return (
    <Sheet open={open !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">{leave ? 'Change leave' : 'Add leave'}</SheetTitle>
          <SheetDescription className="text-xs">Paid leave keeps the salary. Unpaid days come off that month&apos;s payroll by themselves.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {open?.person ? <Person name={open.person.name} photo={open.person.photo} sub={open.person.job_title || open.person.ref_id} size="md" /> : (
            <div className="space-y-1"><Label className={fieldLabel}>Who</Label><Combobox value={who} onChange={setWho} placeholder="Choose a person…" searchPlaceholder="Search name…" options={people.map((p) => ({ value: p.employee_id, label: p.name, keywords: `${p.ref_id} ${p.job_title}` }))} /></div>
          )}
          <div className="space-y-1.5">
            <p className={fieldLabel}>Kind of leave</p>
            <div className="grid grid-cols-2 gap-2">
              {LEAVE_KINDS.map((k) => (
                <button key={k.type} type="button" aria-pressed={type === k.type} onClick={() => chooseType(k.type)} className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs outline-none transition hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring', type === k.type && 'border-ring bg-muted/50 font-semibold ring-1 ring-ring')}><Dot color={k.color} className="size-2.5" />{k.label}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label htmlFor="leave-first" className={fieldLabel}>First day away</Label><Input id="leave-first" type="date" value={start} onChange={(e) => { setStart(e.target.value); if (!end || end < e.target.value) setEnd(e.target.value); }} className="h-9 text-sm" /></div>
            <div className="space-y-1"><Label htmlFor="leave-last" className={fieldLabel}>Last day away</Label><Input id="leave-last" type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} className="h-9 text-sm" /></div>
          </div>
          <div className="space-y-1.5">
            <p className={fieldLabel}>Salary on these days</p>
            <SegmentedControl aria-label="Salary on these days" value={pay} onChange={setPay} options={[{ value: '100', label: 'Full' }, ...(['100', '75', '0'].includes(pay) ? [] : [{ value: pay, label: `${pay}%` }]), { value: '75', label: '75%' }, { value: '0', label: 'No pay' }]} />
            {type === 'Sick' && person && <p className="text-[11px] text-muted-foreground">{plural(person.sick_days_this_year, 'sick day')} this year. By law the first 30 are paid in full, the next 60 at 75%, the next 30 not at all.</p>}
          </div>
          <div className="space-y-1"><Label htmlFor="leave-note" className={fieldLabel}>Note</Label><Input id="leave-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Optional" className="h-9 text-sm" /></div>

          {days > 0 && person && (
            <div className="overflow-hidden rounded-xl border text-xs">
              <p className="flex items-center gap-2 border-b bg-muted/40 px-3.5 py-2.5"><span className="h-6 w-1 rounded-full" style={{ background: leaveColor(type) }} /><span className="text-xl font-semibold">{days}</span>{days === 1 ? 'day' : 'days'} away, weekends counted</p>
              <div className="space-y-1.5 px-3.5 py-2.5 text-muted-foreground">
                {after !== null && <p className="flex justify-between"><span>Annual leave left after it</span><span className={cn('fin-num font-semibold', after < 0 ? TONE_CLASSES.warning.fg : 'text-foreground')}>{after} of {before} days</span></p>}
                {after !== null && after < 0 && <p className={TONE_CLASSES.warning.fg}>More than they have earned so far. You can still save it.</p>}
                {cuts.map((c) => <p key={c.m} className="flex justify-between"><span>Comes off {monthLabel(c.m)}</span><span className={cn('fin-num font-semibold', TONE_CLASSES.negative.fg)}>{plural(c.days, 'day')} of pay</span></p>)}
                {lost === 0 && <p className="flex justify-between"><span>Salary</span><span className={cn('font-semibold', TONE_CLASSES.positive.fg)}>Stays the same</span></p>}
              </div>
            </div>
          )}
          {locked && <p className={cn('text-xs', TONE_CLASSES.negative.fg)}>The {monthLabel(locked.m)} payroll is approved. Reopen it first, so the days can come off.</p>}
        </div>
        <SheetFooter className="flex-row items-center gap-2 border-t p-4">
          {leave && <Button variant="ghost" size="sm" className="mr-auto h-8 gap-1.5 text-xs text-chip-negative-fg" disabled={busy} onClick={() => remove.mutate()}><Trash2 className="size-3.5" />Remove</Button>}
          <Button variant="ghost" size="sm" className={cn('h-8 text-xs', !leave && 'ml-auto')} onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!who || days < 1 || busy} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="size-3.5 animate-spin" />} Save leave</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
