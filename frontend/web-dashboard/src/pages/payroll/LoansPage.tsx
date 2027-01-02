import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarCheck, HandCoins, History, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { Skeleton } from '@/components/ui/skeleton';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { Empty, Faces, Person, Ring, SearchBox, Tile, Tiles } from '@/components/payroll/kit';
import { ChargesView } from '@/components/payroll/ChargesView';
import { LoanSheet } from '@/components/payroll/LoanSheet';
import { fail, monthLabel, plural, usePayrollInvalidation } from '@/lib/payroll';
import { cur } from '@/lib/currency';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { whole } from '@/lib/finance/overview';
import { cn } from '@/lib/utils';
import { payrollService, type Loan } from '@/services/payrollService';

/** One block an instalment: filled when it is back, empty when still to come. */
function Blocks({ loan }: { loan: Loan }) {
  const n = loan.plan ? Math.ceil(loan.amount / loan.plan.installment - 1e-9) : 0;
  if (!n || n > 24) return <span className="block h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-chip-positive-dot" style={{ width: `${(loan.paid_back / loan.amount) * 100}%` }} /></span>;
  return (
    <span className="flex gap-1">
      {Array.from({ length: n }, (_, i) => {
        const fill = Math.max(0, Math.min(1, (loan.paid_back - i * loan.plan!.installment) / Math.min(loan.plan!.installment, loan.amount - i * loan.plan!.installment)));
        return <span key={i} className="h-2 flex-1 overflow-hidden rounded-sm bg-muted"><span className="block h-full bg-chip-positive-dot" style={{ width: `${fill * 100}%` }} /></span>;
      })}
    </span>
  );
}

/** Money that comes back out of salaries: loans and advances, and fines and other charges. */
export default function LoansPage() {
  const invalidate = usePayrollInvalidation();
  const [params, setParams] = useSearchParams();
  const charges = params.get('show') === 'charges';
  const q = useQuery({ queryKey: ['payroll', 'loans'], queryFn: payrollService.loans, enabled: !charges });
  const [show, setShow] = useState<'open' | 'done'>('open');
  const [search, setSearch] = useState('');
  const [sheet, setSheet] = useState<Loan | 'new' | null>(null);
  const [cancel, setCancel] = useState<Loan | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const loans = q.data?.loans ?? [];
  const open = loans.filter((l) => l.remaining > 0.005);
  const term = search.trim().toLowerCase();
  const rows = (show === 'open' ? open : loans.filter((l) => l.remaining <= 0.005)).filter((l) => !term || [l.name, l.ref_id, l.job_title].some((v) => v?.toLowerCase().includes(term)));
  const owed = open.reduce((t, l) => t + l.remaining, 0);
  const given = open.reduce((t, l) => t + l.amount, 0);
  const people = [...new Map(open.map((l) => [l.employee_id, l])).values()];
  const loose = open.filter((l) => !l.plan);
  const next = open.map((l) => l.next_month).filter((m): m is string => !!m).sort()[0];
  const coming = open.filter((l) => l.plan && l.next_month === next);
  const comingBack = coming.reduce((t, l) => t + Math.min(l.plan!.installment, l.remaining), 0);
  const last = open.map((l) => l.ends).filter((m): m is string => !!m).sort().pop();
  const drop = useMutation({ mutationFn: () => payrollService.cancelLoan(cancel!.id), onSuccess: () => { invalidate(); toast.success('Loan cancelled'); setCancel(null); }, onError: fail });

  return (
    <DashboardLayout active="payroll" title={charges ? 'Fines & charges' : 'Loans & advances'}>
      <div className="mx-auto text-foreground flex w-full max-w-7xl flex-col gap-4 p-4">
        <SegmentedControl aria-label="What" className="self-start" value={charges ? 'charges' : 'loans'} onChange={(v) => setParams(v === 'charges' ? { show: 'charges' } : {}, { replace: true })} options={[{ value: 'loans', label: 'Loans & advances' }, { value: 'charges', label: 'Fines & charges' }]} />
        {charges ? <ChargesView /> : <>
        {q.data && !q.data.account_ready && (
          <p className={cn('flex flex-wrap items-center gap-2 rounded-xl border px-4 py-2.5 text-xs', TONE_CLASSES.warning.bg, TONE_CLASSES.warning.border)}><AlertTriangle className={cn('size-4', TONE_CLASSES.warning.fg)} />Choose the Employee advances account before giving a loan. <Link to="/settings#advance-accounts" className="font-semibold underline underline-offset-2">Choose it</Link></p>
        )}
        <Tiles>
          <Tile icon={HandCoins} tone="info" label="Staff still owe" unit={cur()} value={whole(owed)} loading={!q.data} foot={given > 0 ? `${whole(given - owed)} of ${whole(given)} is back` : 'No open loans'}>
            <span className="block h-2 w-full overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-chip-positive-dot" style={{ width: `${given ? ((given - owed) / given) * 100 : 0}%` }} /></span>
          </Tile>
          <Tile icon={CalendarCheck} tone="positive" label={next ? `Comes back in ${monthLabel(next)}` : 'Comes back next'} unit={cur()} value={whole(comingBack)} loading={!q.data} foot={coming.length ? `From ${plural(coming.length, 'salary', 'salaries')}` : 'Nothing planned'}>{coming.length > 0 ? <Faces people={coming} /> : null}</Tile>
          <Tile icon={Users} tone="violet" label="People with a loan" value={people.length} loading={!q.data} foot={last ? `Last one is paid off in ${monthLabel(last)}` : undefined}>{people.length > 0 ? <Faces people={people} /> : null}</Tile>
          <Tile icon={AlertTriangle} tone={loose.length ? 'warning' : 'positive'} label="Without a plan" value={loose.length} loading={!q.data} foot={loose.length ? 'Nothing is taken from these by itself' : 'Every loan comes back by itself'}>{loose.length > 0 ? <Faces people={loose} /> : null}</Tile>
        </Tiles>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl aria-label="Show" value={show} onChange={setShow} options={[{ value: 'open', label: `Open (${open.length})` }, { value: 'done', label: `Paid back (${loans.length - open.length})` }]} />
          <SearchBox value={search} onChange={setSearch} placeholder="Search name…" className="w-48" />
          <span className="flex-1" />
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => setSheet('new')}><Plus className="size-3.5" /> Give a loan</Button>
        </div>
        {!q.data && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-48 rounded-xl" />)}</div>}
        {q.data && rows.length === 0 && (
          <div className="rounded-xl border bg-card shadow-xs"><Empty icon={HandCoins} tone="info" title={loans.length ? 'Nothing here' : 'No loans'} text={loans.length ? undefined : 'Give someone money early or as a loan, and choose how much comes off each salary.'} /></div>
        )}
        <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((l) => {
            const done = l.remaining <= 0.005;
            return (
              <article key={l.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-xs shadow-xs">
                <div className="flex items-start gap-3">
                  <Person name={l.name} photo={l.photo} size="md" sub={l.job_title || l.ref_id} className="flex-1 text-sm" />
                  <Ring value={l.paid_back / l.amount} size={48} label={`${Math.round((l.paid_back / l.amount) * 100)}% paid back`} />
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span><span className="block text-[11px] text-muted-foreground">{done ? 'Paid back' : 'Still owes'}</span><span className="mr-1 text-[11px] text-muted-foreground">{cur()}</span><span className="fin-num text-xl font-semibold">{formatMoney(done ? l.amount : l.remaining)}</span></span>
                  <span className="text-right text-[11px] text-muted-foreground">of {formatMoney(l.amount)}<br />given {formatDate(l.date)}</span>
                </div>
                <Blocks loan={l} />
                {!done && (l.plan ? (
                  <dl className="grid grid-cols-3 gap-2 rounded-lg bg-muted/50 px-3 py-2">
                    {[['Each month', formatMoney(l.plan.installment)], ['Next', l.next_month ? monthLabel(l.next_month).replace(/ \d+$/, '') : '—'], ['Paid off', l.ends ? monthLabel(l.ends) : '—']].map(([k, v]) => <div key={k}><dt className="text-[11px] text-muted-foreground">{k}</dt><dd className="font-semibold text-foreground">{v}</dd></div>)}
                  </dl>
                ) : <button type="button" onClick={() => setSheet(l)} className={cn('rounded-lg border px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring', TONE_CLASSES.warning.bg, TONE_CLASSES.warning.border)}><span className="font-semibold">No plan.</span> Choose how much comes off each salary.</button>)}
                {l.memo && !l.memo.startsWith('Loan to ') && <p className="truncate text-[11px] text-muted-foreground" title={l.memo}>{l.memo}</p>}
                <div className="-mx-1.5 -mb-1.5 flex items-center gap-1 border-t pt-2">
                  {l.history.length > 0 ? <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" aria-expanded={opened === l.id} onClick={() => setOpened(opened === l.id ? null : l.id)}><History className="size-3.5" />{plural(l.history.length, 'payment')} back</Button> : <Chip tone="neutral" size="sm" className="ml-1.5">Nothing back yet</Chip>}
                  <span className="flex-1" />
                  {!done && <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setSheet(l)}><Pencil className="size-3.5" />Plan</Button>}
                  {!l.history.length && <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-chip-negative-fg" aria-label={`Cancel the loan of ${l.name}`} onClick={() => setCancel(l)}><Trash2 className="size-3.5" /></Button>}
                </div>
                {opened === l.id && <ul className="space-y-1 border-t pt-2">{l.history.map((h) => <li key={h.id} className="flex justify-between gap-2 text-muted-foreground"><span>{formatDate(h.date)} · {h.from}</span><span className="fin-num font-medium text-foreground">{formatMoney(h.amount)}</span></li>)}</ul>}
              </article>
            );
          })}
        </div>
        </>}
      </div>
      <LoanSheet open={sheet} thisMonth={q.data?.today.slice(0, 7) ?? ''} onClose={() => setSheet(null)} />
      <ConfirmModal isOpen={!!cancel} onClose={() => setCancel(null)} onConfirm={() => drop.mutate()} isLoading={drop.isPending} variant="destructive" title="Cancel this loan?" confirmLabel="Cancel loan" cancelLabel="Keep it" description="Its entry in the ledger is reversed and the money goes back to the account it came from. Use this only if it was never given." />
    </DashboardLayout>
  );
}
