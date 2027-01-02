import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CalendarCheck, Pencil, Plus, ReceiptText, Users, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { fail, monthLabel, plural, usePayrollInvalidation } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { whole } from '@/lib/finance/overview';
import { payrollService, type Charge } from '@/services/payrollService';
import { ChargeSheet, type NewCharge } from './ChargeSheet';
import { Empty, Faces, Person, SearchBox, Tile, Tiles } from './kit';

/** Fines and other costs that come off salaries. */
export function ChargesView() {
  const invalidate = usePayrollInvalidation();
  const q = useQuery({ queryKey: ['payroll', 'charges'], queryFn: payrollService.charges });
  const [show, setShow] = useState<'open' | 'done'>('open');
  const [search, setSearch] = useState('');
  const [sheet, setSheet] = useState<Charge | NewCharge | null>(null);
  const [stop, setStop] = useState<Charge | null>(null);
  const all = q.data?.charges ?? [];
  const open = all.filter((c) => c.remaining > 0);
  const term = search.trim().toLowerCase();
  const rows = (show === 'open' ? open : all.filter((c) => c.remaining <= 0)).filter((c) => !term || [c.name, c.ref_id, c.reason, c.expense?.ref_id].some((v) => v?.toLowerCase().includes(term)));
  const people = [...new Map(open.map((c) => [c.employee_id, c])).values()];
  const next = open.map((c) => c.next_month!).sort()[0];
  const coming = open.filter((c) => c.next_month === next);
  const drop = useMutation({ mutationFn: () => payrollService.stopCharge(stop!.id), onSuccess: (r) => { invalidate(); toast.success(r.removed ? 'Charge removed' : 'Nothing more is taken'); setStop(null); }, onError: fail });
  return (
    <>
      <Tiles>
        <Tile icon={ReceiptText} tone="orange" label="Still to take" unit={cur()} value={whole(open.reduce((t, c) => t + c.remaining, 0))} loading={!q.data} foot={open.length ? plural(open.length, 'fine or charge', 'fines and charges') : 'Nothing open'} />
        <Tile icon={CalendarCheck} tone="positive" label={next ? `Comes off in ${monthLabel(next)}` : 'Comes off next'} unit={cur()} value={whole(coming.reduce((t, c) => t + Math.min(c.installment, c.remaining), 0))} loading={!q.data} foot={coming.length ? 'The payroll fills it in' : 'Nothing planned'} />
        <Tile icon={Users} tone="violet" label="People" value={people.length} loading={!q.data}>{people.length > 0 ? <Faces people={people} /> : null}</Tile>
      </Tiles>
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl aria-label="Show" value={show} onChange={setShow} options={[{ value: 'open', label: `Open (${open.length})` }, { value: 'done', label: `Finished (${all.length - open.length})` }]} />
        <SearchBox value={search} onChange={setSearch} placeholder="Name or reason…" className="w-48" />
        <span className="flex-1" />
        <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!q.data} onClick={() => setSheet({ date: q.data!.today, next_pay: q.data!.next_pay })}><Plus className="size-3.5" /> Add a fine or charge</Button>
      </div>
      <section className="rounded-xl border bg-card text-xs shadow-xs">
        {q.data && rows.length === 0 && <Empty icon={ReceiptText} tone="info" title={all.length ? 'Nothing here' : 'No fines or charges'} text={all.length ? undefined : 'Add one here, or open the expense the company paid and click “Take this from a salary”.'} />}
        <ul className="divide-y divide-border/60">
          {rows.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <Person name={c.name} photo={c.photo} sub={c.job_title || c.ref_id} className="w-52" />
              <div className="min-w-40 flex-1">
                <p className="font-medium">{c.reason}</p>
                <p className="text-[11px] text-muted-foreground">{formatDate(c.date)}{c.expense && <> · <Link to={`/expenses/${c.expense.id}`} className="underline underline-offset-2">{c.expense.ref_id ?? 'Expense'}</Link></>}</p>
              </div>
              <div className="w-44">
                <p className="mb-1 flex justify-between"><span className="fin-num font-semibold">{formatMoney(c.taken)}</span><span className="text-muted-foreground">of {formatMoney(c.amount)}</span></p>
                <span className="block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-chip-positive-dot" style={{ width: `${(c.taken / c.amount) * 100}%` }} /></span>
              </div>
              <p className="w-40 text-[11px] text-muted-foreground">{c.stopped ? <Chip tone="neutral" size="sm">Stopped</Chip> : c.remaining <= 0 ? <Chip tone="positive" size="sm">All taken</Chip> : <><span className="block text-xs font-medium text-foreground">{formatMoney(Math.min(c.installment, c.remaining))} in {monthLabel(c.next_month!)}</span>{c.ends !== c.next_month && `done in ${monthLabel(c.ends!)}`}</>}</p>
              <span className="flex w-16 justify-end gap-1">
                {c.remaining > 0 && <><Button variant="ghost" size="icon" className="size-7" aria-label={`Change ${c.reason} of ${c.name}`} title="Change" onClick={() => setSheet(c)}><Pencil className="size-3.5" /></Button>
                  <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-chip-negative-fg" aria-label={`Stop ${c.reason} of ${c.name}`} title={c.taken ? 'Stop' : 'Remove'} onClick={() => setStop(c)}><X className="size-3.5" /></Button></>}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <ChargeSheet open={sheet} onClose={() => setSheet(null)} />
      <ConfirmModal isOpen={!!stop} onClose={() => setStop(null)} onConfirm={() => drop.mutate()} isLoading={drop.isPending} variant="destructive" title={stop?.taken ? 'Stop taking this?' : 'Remove this charge?'} confirmLabel={stop?.taken ? 'Stop' : 'Remove'} cancelLabel="Keep it" description={stop?.taken ? `${cur()} ${formatMoney(stop.taken)} is already taken and stays so. The other ${formatMoney(stop.remaining)} is not taken.` : 'Nothing was taken yet. It comes out of the open payroll.'} />
    </>
  );
}
