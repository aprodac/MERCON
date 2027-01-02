import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Lock, Truck } from 'lucide-react';
import { calendarDays, employedOn, nextMonth, weekdayOf } from '@mercon/shared-types';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { CELL_CLASS, DAY_OFF, MARKS, OFF_WORKED, dayCell, spanText, type Mark, type SheetPerson } from '@/lib/attendance';
import { changesFor, doneText, type MarkDays } from '@/lib/markDays';
import { monthLabel, plural } from '@/lib/payroll';
import { formatDate } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import type { Leave } from '@/services/payrollService';
import { fieldLabel } from './PaidFrom';

const payOf = (p: SheetPerson, m: Mark) => (m.type === null ? 100 : m.pay ?? p.sick_pay_percent);

export interface Picked { ids: string[]; day: string; at: HTMLElement }

/** What a day was, for one person or for everyone in the list. Opens beside the square that was clicked. */
export function MarkDay({ picked, people, today, approved, mark, onEdit, onClose }: {
  picked: Picked | null; people: SheetPerson[]; today: string; approved: string[]; mark: MarkDays; onEdit: (p: SheetPerson, leave: Leave | null, day: string) => void; onClose: (was: Picked | null) => void;
}) {
  const [to, setTo] = useState('');
  const day = picked?.day ?? '';
  useEffect(() => setTo(day), [day, picked?.ids]);
  const all = people.filter((p) => picked?.ids.includes(p.employee_id));
  const one = picked?.ids.length === 1 ? all[0] : null;
  // For everyone: only people who work that day
  const who = one ? [one] : all.filter((p) => employedOn(p, day) && !p.days_off.includes(weekdayOf(day)));
  const last = to >= day ? to : day;
  const tripsOn = one?.tripOn.get(day);
  const withTrip = one ? 0 : who.filter((p) => p.tripOn.has(day)).length;
  const now = one && day ? dayCell(one, day, today) : null;
  const locked = approved.filter((m) => m >= day.slice(0, 7) && m <= last.slice(0, 7));
  // An approved month keeps its pay, so there only a change that costs the same can be made
  const blocked = (m: Mark) => locked.length > 0 && !who.every((p) => payOf(p, m) === (dayCell(p, day, today).leave?.pay_percent ?? 100) && day === last);
  const dayOff = now?.tone === 'off' || now?.tone === 'offWorked';
  // A trip on the day off already says they worked
  const first = !dayOff || day !== last ? MARKS[0] : one?.off_worked.includes(day) ? DAY_OFF : OFF_WORKED;
  const marks = [first, ...MARKS.slice(1)];
  const save = (m: Mark) => mark.mutate({ changes: changesFor(who, day, last, m), done: doneText(who, day, last, m) }, { onSuccess: () => onClose(picked) });
  const maxTo = day ? `${nextMonth(day.slice(0, 7), 11)}-28` : undefined;

  return (
    <Popover open={picked !== null} onOpenChange={(o) => !o && onClose(picked)}>
      <PopoverAnchor virtualRef={{ current: picked?.at ?? null } as never} />
      <PopoverContent align="start" side="bottom" collisionPadding={8} onFocusOutside={(e) => e.preventDefault()} /* focus going back to the last square must not close this one */ className="w-72 p-3 text-xs">
        <p className="truncate text-sm font-semibold">{one ? one.name : `Everyone at work that day, ${plural(who.length, 'person', 'people')}`}</p>
        <p className="text-muted-foreground">{formatDate(day)}{now && ` · ${now.label}`}{now?.leave && now.leave.days > 1 && `, ${spanText(now.leave.start_date, now.leave.end_date)}`}</p>
        {now?.leave?.note && <p className="mt-1 text-muted-foreground">“{now.leave.note}”</p>}
        {(tripsOn || withTrip > 0) && (
          <p className={cn('mt-2 flex gap-1.5 rounded-md border p-2', TONE_CLASSES.warning.bg, TONE_CLASSES.warning.border)}><Truck className={cn('mt-px size-3.5 shrink-0', TONE_CLASSES.warning.fg)} /><span>{tripsOn ? `Has a trip this day (${[...new Set(tripsOn)].join(', ')}).` : `${plural(withTrip, 'person has', 'people have')} a trip this day.`} Check before marking an absence.</span></p>
        )}
        {locked.length > 0 && (
          <p className={cn('mt-2 flex gap-1.5 rounded-md border p-2', TONE_CLASSES.info.bg, TONE_CLASSES.info.border)}><Lock className={cn('mt-px size-3.5 shrink-0', TONE_CLASSES.info.fg)} /><span>The {locked.map(monthLabel).join(', ')} payroll is approved, so its pay can’t change here. <Link to="/payroll/runs" className="font-medium underline underline-offset-2">Reopen it first</Link>.</span></p>
        )}
        {dayOff && <p className="mt-2 text-muted-foreground">Work on a day off is not paid by itself: add the hours as overtime in the payroll.</p>}
        <div className="mt-2 grid grid-cols-1 gap-1">
          {marks.map((m) => {
            const pay = one && m.pay === undefined && m.type ? one.sick_pay_percent : null;
            return (
              <button key={m.id} type="button" disabled={mark.isPending || !who.length || blocked(m) || (m.id === 'work' && dayOff && day === last && (now?.tone === 'offWorked' || day > today))} onClick={() => save(m)}
                className="flex items-center gap-2 rounded-md px-1.5 py-1.5 text-left outline-none transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
                <span className={cn('flex size-6 items-center justify-center rounded text-[11px]', CELL_CLASS[m.tone])}>{m.mark}</span>
                <span className="flex-1">{m.label}{pay !== null && <span className="text-muted-foreground">, {pay === 100 ? 'full pay' : pay ? `${pay}% pay` : 'no pay'}</span>}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex items-center gap-2 border-t pt-2">
          <Label htmlFor="mark-to" className={cn(fieldLabel, 'shrink-0')}>Until</Label>
          <Input id="mark-to" type="date" min={day} max={maxTo} value={to} onChange={(e) => setTo(e.target.value)} className="h-8 text-xs" />
          <span className="shrink-0 text-muted-foreground">{day && plural(calendarDays(day, last), 'day')}</span>
          {mark.isPending && <Loader2 className="size-3.5 shrink-0 animate-spin" />}
        </div>
        {day !== last && <p className="mt-1.5 text-[11px] text-muted-foreground">Days off in between count too.</p>}
        {one && <button type="button" className="mt-2 font-medium underline underline-offset-2" onClick={() => { onClose(picked); onEdit(one, now?.leave ?? null, day); }}>{now?.leave ? 'Change or remove the whole leave' : 'Other leave, or add a note'}</button>}
      </PopoverContent>
    </Popover>
  );
}
