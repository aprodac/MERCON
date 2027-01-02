import { memo, type KeyboardEvent } from 'react';
import { daysWorked, weekdayOf } from '@mercon/shared-types';

import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { CELL_CLASS, SHEET_LEGEND, dayCell, type SheetPerson } from '@/lib/attendance';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { plural } from '@/lib/payroll';
import { cn } from '@/lib/utils';
import { Person } from './kit';

const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
type Pick = (ids: string[], day: string, at: HTMLElement) => void;

const Row = memo(function Row({ p, r, days, today, onPick }: { p: SheetPerson; r: number; days: string[]; today: string; onPick: Pick }) {
  const cut = (p.pay?.days ?? 0) + (p.pay?.typed_days ?? 0);
  return (
    <tr className="group border-b border-border/60 last:border-0">
      <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-1 text-left font-normal group-hover:bg-muted"><Person name={p.name} photo={p.photo} sub={p.job_title || p.ref_id} className="w-28 max-md:[&>div]:hidden md:w-44" /></th>
      {days.map((d, c) => {
        const x = dayCell(p, d, today);
        const trip = p.tripOn.has(d);
        return (
          <td key={d} className={cn('p-px', d === today && 'bg-brand/15')}>
            <button type="button" data-cell={`${r}-${c}`} tabIndex={d === today || (c === 0 && !days.includes(today)) ? 0 : -1} disabled={x.tone === 'out'} onClick={(e) => onPick([p.employee_id], d, e.currentTarget)}
              aria-label={`${p.name}, ${formatDate(d)}: ${x.label}${trip ? ', has a trip' : ''}`} title={`${formatDate(d)}: ${x.label}${trip ? `\nTrip ${[...new Set(p.tripOn.get(d))].join(', ')}` : ''}`}
              className={cn('relative flex h-8 w-full min-w-6 items-center justify-center rounded text-[11px] outline-none transition enabled:hover:ring-2 enabled:hover:ring-ring/50 focus-visible:ring-2 focus-visible:ring-ring', CELL_CLASS[x.tone])}>
              {x.mark}
              {trip && <span className="absolute inset-x-1 bottom-0.5 h-0.5 rounded-full bg-foreground/60" />}
            </button>
          </td>
        );
      })}
      <td className="fin-num px-2 text-right font-medium">{daysWorked(p, days, today)}</td>
      <td className="whitespace-nowrap px-3 text-right">
        {cut > 0 ? <><span className={cn('fin-num block font-semibold', TONE_CLASSES.negative.fg)}>{p.pay?.amount ? `−${formatMoney(p.pay.amount)}` : plural(cut, 'day')}</span><span className="block text-[11px] text-muted-foreground">{p.pay?.amount ? plural(cut, 'day') : p.pay?.amount === null ? 'no salary set' : ''}{p.pay && p.pay.typed_days > 0 && `, ${p.pay.typed_days} typed in payroll`}</span></> : <span className="text-muted-foreground">—</span>}
      </td>
    </tr>
  );
});

/** The month as a sheet: a row a person, a square a day. Arrow keys move between squares. */
export function AttendanceMonth({ people, days, today, onPick, busy }: { people: SheetPerson[]; days: string[]; today: string; onPick: Pick; busy?: boolean }) {
  const move = (e: KeyboardEvent<HTMLElement>) => {
    const step = ({ ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] } as Record<string, number[]>)[e.key];
    const at = (e.target as HTMLElement).dataset.cell?.split('-').map(Number);
    if (!step || !at) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLElement>(`[data-cell="${at[0] + step[0]}-${at[1] + step[1]}"]`)?.focus();
  };
  return (
    <section className={cn('rounded-xl border bg-card shadow-xs transition-opacity', busy && 'opacity-60')}>
      <div className="overflow-x-auto rounded-t-xl">
        <table className="w-full min-w-max border-separate border-spacing-0 text-xs" onKeyDown={move}>
          <thead>
            <tr className="text-[10px] text-muted-foreground">
              <th className="sticky left-0 z-10 border-b bg-card px-3 pb-1.5 text-left align-bottom text-[11px] font-normal">{plural(people.length, 'person', 'people')}</th>
              {days.map((d) => (
                <th key={d} className="border-b p-px font-normal">
                  <button type="button" onClick={(e) => onPick(people.map((p) => p.employee_id), d, e.currentTarget)} disabled={!people.length} title="Mark everyone on this day" aria-label={`Mark everyone on ${formatDate(d)}`} className="flex w-full flex-col items-center gap-0.5 rounded py-1 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                    {WEEK[weekdayOf(d)]}
                    <span className={cn('fin-num flex size-5 items-center justify-center rounded-full text-[11px] font-medium text-foreground', d === today && 'bg-brand font-bold text-white')}>{Number(d.slice(8))}</span>
                  </button>
                </th>
              ))}
              <th className="border-b px-2 pb-1.5 text-right align-bottom text-[11px] font-normal">Worked</th>
              <th className="border-b px-3 pb-1.5 text-right align-bottom text-[11px] font-normal">Pay cut</th>
            </tr>
          </thead>
          <tbody>{people.map((p, r) => <Row key={p.employee_id} p={p} r={r} days={days} today={today} onPick={onPick} />)}</tbody>
        </table>
        {people.length === 0 && <p className="py-12 text-center text-xs text-muted-foreground">Nobody by that name.</p>}
      </div>
      <SheetLegend />
    </section>
  );
}

export const SheetLegend = () => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t px-4 py-2.5 text-[11px] text-muted-foreground">
    {SHEET_LEGEND.map((l) => <span key={l.label} className="inline-flex items-center gap-1.5"><span className={cn('flex size-5 items-center justify-center rounded text-[10px]', CELL_CLASS[l.tone])}>{l.mark}</span>{l.label}</span>)}
    <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 rounded-full bg-foreground/60" />Has a trip</span>
  </div>
);
