import { MoreHorizontal, Truck } from 'lucide-react';

import { CELL_CLASS, MARKS, dayCell, type Mark, type SheetPerson } from '@/lib/attendance';
import { cn } from '@/lib/utils';
import { Person } from './kit';

const QUICK = MARKS.slice(0, 3);
const SHORT: Record<string, string> = { work: 'At work', absent: 'Absent', half: 'Half day' };

/** One day, a line a person: tap what it was. The quick way on a phone. */
export function AttendanceDay({ people, day, today, locked, pending, onMark, onPick }: {
  people: SheetPerson[]; day: string; today: string; locked: boolean; pending: boolean; onMark: (p: SheetPerson, m: Mark) => void; onPick: (ids: string[], day: string, at: HTMLElement) => void;
}) {
  const rows = people.map((p) => ({ p, x: dayCell(p, day, today) })).filter(({ x }) => x.tone !== 'out');
  return (
    <ul className="divide-y divide-border/60 rounded-xl border bg-card text-xs shadow-xs">
      {rows.map(({ p, x }) => {
        const on = x.tone === 'work' || x.tone === 'offWorked' ? 'work' : x.leave?.type === 'Absent' ? (x.leave.pay_percent === 0 ? 'absent' : x.leave.pay_percent === 50 ? 'half' : '') : '';
        const trips = p.tripOn.get(day);
        return (
          <li key={p.employee_id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
            <span className={cn('flex size-7 shrink-0 items-center justify-center rounded', x.tone === 'ahead' ? 'border border-dashed' : CELL_CLASS[x.tone])} title={x.label}>{x.mark}</span>
            <Person name={p.name} photo={p.photo} sub={x.leave || x.tone === 'off' || x.tone === 'offWorked' ? x.label : p.job_title || p.ref_id} className="min-w-0 flex-1" />
            {trips && <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground" title="Has a trip this day"><Truck className="size-3.5" />{[...new Set(trips)][0]}</span>}
            <span className="flex gap-1 max-sm:w-full">
              {QUICK.map((m) => (
                <button key={m.id} type="button" aria-pressed={on === m.id} aria-label={`${p.name}: ${SHORT[m.id]}`} disabled={pending || locked || (m.type === null && x.tone === 'off' && day > today)} onClick={() => on !== m.id && onMark(p, m)}
                  className={cn('h-9 flex-1 whitespace-nowrap rounded-md border px-3 outline-none transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:h-8', on === m.id && cn(CELL_CLASS[m.tone], 'border-transparent font-semibold'))}>{SHORT[m.id]}</button>
              ))}
              <button type="button" aria-label={`${p.name}: leave and more`} title="Leave and more" onClick={(e) => onPick([p.employee_id], day, e.currentTarget)} className="flex h-9 items-center rounded-md border px-2.5 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:h-8"><MoreHorizontal className="size-4" /></button>
            </span>
          </li>
        );
      })}
      {rows.length === 0 && <li className="py-12 text-center text-muted-foreground">Nobody to show on this day.</li>}
    </ul>
  );
}
